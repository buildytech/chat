import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import type { PageV2 } from "../../packages/page-contract/src/index.ts";
import {
	ENTITY_V3_SCHEMA_URI,
	entityFingerprintV3,
	type EntityModelV3,
	type EntityProjectExtension
} from "../../packages/page-contract/src/entity.ts";
import type { EntitySeedData } from "../../packages/builder-core/src/entity-gate.ts";
import { buildStoreZip, type PackEntry, type RegistryReader } from "../../apps/chat-web/src/lib/page-store/pack.ts";
import {
	packViteSvelteSpaFiles,
	readProjectEntityExtension
} from "../../apps/chat-web/src/lib/page-store/entity-pack.ts";
import { packLaravelGoSsrFiles } from "../../apps/chat-web/src/lib/page-store/laravel-go-pack.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const REGISTRY_ROOT = join(ROOT, "registry/svelte");
const STARTER_FINGERPRINT = "3:ce34d2f6db625210ab7b8acc4fdfc582e0b1d0e87eef3dd11f999340be3c8b7f";

const starterModel: EntityModelV3 = JSON.parse(
	readFileSync(join(ROOT, "scripts/m4-api-tests/fixtures/starter-cms.entity.json"), "utf8")
);

const readSnapshot: RegistryReader = async (paths) => {
	const out: Record<string, string> = {};
	for (const p of paths) out[p] = readFileSync(join(REGISTRY_ROOT, p), "utf8");
	return out;
};

const SEED: EntitySeedData = {
	media: [
		{ id: "m-logo", file: "logo.webp", alt: "Roastery mark", kind: "image", mimeType: "image/webp" },
		{ id: "m-espresso", file: "espresso.webp", alt: "Espresso blend", kind: "image", mimeType: "image/webp" },
		{ id: "m-filter", file: "filter.webp", alt: "Filter roast", kind: "image", mimeType: "image/webp" }
	],
	siteSettings: [
		{ id: "s-1", siteName: "Nordic Roastery", tagline: "Small-batch beans roasted daily", logoId: "m-logo", currency: "EUR" }
	],
	products: [
		{ id: "prod-1", name: "House Espresso", slug: "house-espresso", coverImageId: "m-espresso", currency: "EUR", priceMinor: 1450, status: "active" },
		{ id: "prod-2", name: "Single Origin Filter", slug: "single-origin-filter", coverImageId: "m-filter", currency: "EUR", priceMinor: 1900, status: "active" }
	]
};

function samplePage(): PageV2 {
	return {
		version: 2,
		slug: "roastery",
		title: "Nordic Roastery",
		locale: "en",
		blocks: [
			{
				id: "hero-1",
				item: "hero-simple",
				props: { title: "Static Hero", description: "Static copy", actionLabel: "Shop", actionHref: "/shop" }
			},
			{
				id: "products-1",
				item: "products-simple",
				props: {
					title: "Featured Coffees",
					description: "Roasted to order",
					items: [{ id: "p0", title: "Fallback", price: "10.00 EUR", href: "/shop/fallback" }]
				}
			}
		]
	};
}

function sampleExt(): EntityProjectExtension {
	return {
		schemaVersion: 1,
		model: starterModel,
		fingerprint: entityFingerprintV3(starterModel),
		bindings: {
			"hero-1": {
				mode: "singleton",
				collection: "siteSettings",
				map: { title: "siteName", description: "tagline", image: "media(logo).file", imageAlt: "media(logo).alt" }
			},
			"products-1": {
				mode: "collection",
				collection: "products",
				query: { status: "active", orderBy: "priceMinor", desc: true, limit: 2 },
				map: {
					"items[].title": "name",
					"items[].price": "money(priceMinor, currency)",
					"items[].image": "media(coverImage).file",
					"items[].href": 'href("/shop/", slug)'
				}
			}
		}
	};
}

function textOf(entries: readonly PackEntry[], path: string): string {
	const found = entries.find((e) => e.path === path);
	assert.ok(found && !("bytes" in found), `missing text entry ${path}`);
	return found.content;
}

function sha256Bytes(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex");
}

test("both vite-svelte-spa and laravel-go-ssr export cleanly for static pages without ext.entity", async () => {
	const page = samplePage();
	const spaEntries = await packViteSvelteSpaFiles(page, readSnapshot);
	const goEntries = await packLaravelGoSsrFiles(page, readSnapshot);

	const spaManifest = JSON.parse(textOf(spaEntries, "manifest.json")) as Record<string, unknown>;
	const goManifest = JSON.parse(textOf(goEntries, "manifest.json")) as Record<string, unknown>;

	assert.equal(spaManifest.format, "buildy.pack.v1");
	assert.equal(spaManifest.framework, "vite-svelte-spa");
	assert.equal(spaManifest.entity, undefined);
	assert.equal(spaEntries.some((e) => e.path === "src/data/entity.json"), false);

	assert.equal(goManifest.format, "buildy.pack.v1");
	assert.equal(goManifest.framework, "laravel-go-ssr");
	assert.equal(goManifest.entity, undefined);
	assert.equal(goEntries.some((e) => e.path.startsWith("entity/")), false);
	assert.ok(textOf(goEntries, "internal/web/web.go").includes("img-src 'self' data:"));
	assert.ok(textOf(goEntries, "internal/web/web.go").includes("style-src 'self'"));
});

test("dual-target Entity v3 parity: same PageV2 + ext.entity + seed produces matching content and canonical fingerprint", async () => {
	const page = samplePage();
	const ext = sampleExt();

	const t0 = performance.now();
	const spaEntries = await packViteSvelteSpaFiles(page, readSnapshot, { entity: ext, seed: SEED });
	const spaZip = buildStoreZip(spaEntries);
	const spaMs = performance.now() - t0;

	const t1 = performance.now();
	const goEntries = await packLaravelGoSsrFiles(page, readSnapshot, { entity: ext, seed: SEED });
	const goZip = buildStoreZip(goEntries);
	const goMs = performance.now() - t1;

	// SLO bounds (.project/slo/entity-export.md)
	assert.ok(spaMs <= 500, `Vite Svelte SPA ZIP took ${spaMs.toFixed(1)}ms (> 500ms SLO)`);
	assert.ok(spaZip.byteLength <= 2 * 1024 * 1024, `SPA ZIP ${spaZip.byteLength} bytes (> 2 MB SLO)`);
	assert.ok(goMs <= 1000, `Laravel Go SSR ZIP took ${goMs.toFixed(1)}ms (> 1000ms SLO)`);
	assert.ok(goZip.byteLength <= 6 * 1024 * 1024, `Go SSR ZIP ${goZip.byteLength} bytes (> 6 MB SLO)`);

	// Canonical fingerprint v3 parity across both targets
	const spaManifest = JSON.parse(textOf(spaEntries, "manifest.json")) as { entity: { schemaUri: string; fingerprint: string } };
	const goManifest = JSON.parse(textOf(goEntries, "manifest.json")) as { entity: { schemaUri: string; fingerprint: string } };
	assert.equal(spaManifest.entity.schemaUri, ENTITY_V3_SCHEMA_URI);
	assert.equal(goManifest.entity.schemaUri, ENTITY_V3_SCHEMA_URI);
	assert.equal(spaManifest.entity.fingerprint, STARTER_FINGERPRINT);
	assert.equal(goManifest.entity.fingerprint, STARTER_FINGERPRINT);

	// Semantic parity: resolved values appear in both SPA page.json and Go SSR site.json
	const spaPageJson = textOf(spaEntries, "page.json");
	const goSiteJson = textOf(goEntries, "internal/web/assets/site.json");
	for (const expected of ["Nordic Roastery", "Small-batch beans roasted daily", "Single Origin Filter", "19.00 EUR", "House Espresso", "14.50 EUR", "/static/media/filter.webp"]) {
		assert.ok(spaPageJson.includes(expected), `SPA page.json missing "${expected}"`);
		assert.ok(goSiteJson.includes(expected), `Go site.json missing "${expected}"`);
	}
	assert.ok(textOf(spaEntries, "src/lib/entity-client.ts").includes("VITE_ENTITY_API_URL"));
	assert.ok(textOf(spaEntries, "src/lib/entity-client.ts").includes("listCollection"));
	assert.equal(textOf(spaEntries, "src/data/entity.json"), textOf(goEntries, "entity/starterCms.entity.json"));
	assert.equal(textOf(spaEntries, "src/data/seed.json"), textOf(goEntries, "entity/seed.json"));
});

test("both export targets are 100% deterministic (byte-identical ZIP SHA-256 across runs)", async () => {
	const page = samplePage();
	const ext = sampleExt();

	const spaA = buildStoreZip(await packViteSvelteSpaFiles(page, readSnapshot, { entity: ext, seed: SEED }));
	const spaB = buildStoreZip(await packViteSvelteSpaFiles(page, readSnapshot, { entity: ext, seed: SEED }));
	assert.equal(sha256Bytes(spaA), sha256Bytes(spaB));

	const goA = buildStoreZip(await packLaravelGoSsrFiles(page, readSnapshot, { entity: ext, seed: SEED }));
	const goB = buildStoreZip(await packLaravelGoSsrFiles(page, readSnapshot, { entity: ext, seed: SEED }));
	assert.equal(sha256Bytes(goA), sha256Bytes(goB));
});

test("Entity Gate fails closed before ZIP export on invalid ext.entity, and readProjectEntityExtension guards safely", async () => {
	const page = samplePage();
	const badExt: EntityProjectExtension = { ...sampleExt(), fingerprint: "3:" + "0".repeat(64) };

	await assert.rejects(() => packViteSvelteSpaFiles(page, readSnapshot, { entity: badExt, seed: SEED }), /fingerprint_mismatch/);
	await assert.rejects(() => packLaravelGoSsrFiles(page, readSnapshot, { entity: badExt, seed: SEED }), /fingerprint_mismatch/);

	assert.equal(readProjectEntityExtension(page, undefined), null);
	assert.equal(readProjectEntityExtension(page, badExt), null);
	const validExt = readProjectEntityExtension(page, sampleExt());
	assert.ok(validExt);
	assert.equal(validExt.model.name, "starterCms");
});
