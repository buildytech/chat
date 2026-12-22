import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
	pageV2Issues,
	pageV2ProgramIssues,
	type PageV2
} from "../../packages/page-contract/src/index.ts";
import {
	entityFingerprintV3,
	type EntityModelV3,
	type EntityProjectExtension
} from "../../packages/page-contract/src/entity.ts";
import {
	emptyPage,
	installRenderProbe,
	probeFromModule,
	propsItems,
	propShapeFor,
	writePage
} from "../../packages/builder-core/src/index.ts";
import {
	formatEntityDate,
	formatEntityMoney,
	queryEntityRecords,
	resolveBlockEntityProps,
	resolvePageEntityBindings,
	summarizeBlockEntityBinding,
	validatePageEntityExtension,
	type EntitySeedData
} from "../../packages/builder-core/src/entity-gate.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const BUNDLE = join(ROOT, "api", "runtime", "_render", "blocks.mjs");
const NOW = "2026-12-22T05:00:00.000Z";

const starterModel: EntityModelV3 = JSON.parse(
	readFileSync(join(ROOT, "scripts/m4-api-tests/fixtures/starter-cms.entity.json"), "utf8")
);

const SEED: EntitySeedData = {
	media: [
		{ id: "m-logo", file: "logo.webp", alt: "Roastery mark", kind: "image", mimeType: "image/webp" },
		{ id: "m-post", file: "harvest.webp", alt: "Autumn harvest", kind: "image", mimeType: "image/webp" },
		{ id: "m-espresso", file: "espresso.webp", alt: "Espresso blend", kind: "image", mimeType: "image/webp" },
		{ id: "m-filter", file: "filter.webp", alt: "Filter roast", kind: "image", mimeType: "image/webp" }
	],
	siteSettings: [
		{
			id: "settings-1",
			siteName: "Nordic Roastery",
			tagline: "Small-batch beans roasted daily",
			logoId: "m-logo",
			currency: "EUR"
		}
	],
	posts: [
		{
			id: "post-1",
			title: "Autumn Harvest Notes",
			slug: "autumn-harvest",
			excerpt: "Washed Ethiopian lots arrive this week.",
			coverImageId: "m-post",
			status: "published",
			publishedAt: "2026-10-14T09:30:00Z"
		},
		{
			id: "post-2",
			title: "Draft Preview",
			slug: "draft-only",
			excerpt: "Should stay hidden when status=published.",
			coverImageId: "m-post",
			status: "draft",
			publishedAt: "2026-12-01T00:00:00Z"
		}
	],
	products: [
		{
			id: "prod-1",
			name: "House Espresso",
			slug: "house-espresso",
			coverImageId: "m-espresso",
			currency: "EUR",
			priceMinor: 1450,
			status: "active"
		},
		{
			id: "prod-2",
			name: "Single Origin Filter",
			slug: "single-origin-filter",
			coverImageId: "m-filter",
			currency: "EUR",
			priceMinor: 1900,
			status: "active"
		},
		{
			id: "prod-3",
			name: "Archived Blend",
			slug: "archived-blend",
			coverImageId: "m-espresso",
			currency: "EUR",
			priceMinor: 990,
			status: "archived"
		}
	]
};

function samplePage(): PageV2 {
	return {
		version: 2,
		slug: "home",
		title: "Nordic Roastery",
		locale: "en",
		blocks: [
			{
				id: "hero-1",
				item: "hero-simple",
				props: {
					title: "Static Hero Title",
					description: "Static fallback copy",
					actionLabel: "Shop beans",
					actionHref: "/shop"
				}
			},
			{
				id: "lead-1",
				item: "article-lead",
				props: {
					title: "Static Article",
					description: "Static summary",
					date: "2026-01-01"
				}
			},
			{
				id: "products-1",
				item: "products-simple",
				props: {
					title: "Featured Coffees",
					description: "Roasted to order",
					items: [{ id: "static-1", title: "Fallback Coffee", price: "10.00 EUR", href: "/shop/fallback" }]
				}
			},
			{
				id: "cta-static",
				item: "cta-simple",
				props: {
					title: "Wholesale inquiries",
					description: "Reach out for cafe partnerships.",
					actionLabel: "Contact",
					actionHref: "/contact"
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
				map: {
					title: "siteName",
					description: "tagline",
					image: "media(logo).file",
					imageAlt: "media(logo).alt"
				}
			},
			"lead-1": {
				mode: "record",
				collection: "posts",
				query: { status: "published", slugParam: "slug" },
				map: {
					title: "title",
					description: "excerpt",
					image: "media(coverImage).file",
					imageAlt: "media(coverImage).alt",
					date: "date(publishedAt)"
				}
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

before(async () => {
	if (!existsSync(BUNDLE)) {
		spawnSync(process.execPath, [join(ROOT, "scripts/build-render-bundle.mjs")], { cwd: ROOT, stdio: "pipe" });
	}
	const mod: Parameters<typeof probeFromModule>[0] = await import(pathToFileURL(BUNDLE).href);
	installRenderProbe(probeFromModule(mod), { required: true });
});

after(() => installRenderProbe(null));

test("formatters and deterministic queryEntityRecords behave consistently", () => {
	assert.equal(formatEntityMoney(1450, "EUR"), "14.50 EUR");
	assert.equal(formatEntityMoney(1200, "JPY"), "1200 JPY");
	assert.equal(formatEntityDate("2026-10-14T09:30:00Z", "iso"), "2026-10-14");
	assert.equal(formatEntityDate("2026-10-14T09:30:00Z", "en-US"), "Oct 14, 2026");

	const queried = queryEntityRecords(SEED.products ?? [], { status: "active", orderBy: "priceMinor", desc: true, limit: 1 });
	assert.equal(queried.length, 1);
	assert.equal(queried[0]?.slug, "single-origin-filter");
});

test("resolvePageEntityBindings resolves singleton, record, and collection bindings and passes pageV2 + render probe", () => {
	const page = samplePage();
	const ext = sampleExt();
	assert.deepEqual(validatePageEntityExtension(page, ext), []);

	const resolved = resolvePageEntityBindings(page, ext, SEED, {
		locale: "iso",
		mediaBasePath: "/static/media",
		slugValues: { slug: "autumn-harvest" }
	});

	const hero = resolved.blocks[0]!.props!;
	assert.equal(hero.title, "Nordic Roastery");
	assert.equal(hero.description, "Small-batch beans roasted daily");
	assert.equal(hero.image, "/static/media/logo.webp");
	assert.equal(hero.imageAlt, "Roastery mark");
	// Unmapped static props are preserved
	assert.equal(hero.actionLabel, "Shop beans");
	assert.equal(hero.actionHref, "/shop");

	const lead = resolved.blocks[1]!.props!;
	assert.equal(lead.title, "Autumn Harvest Notes");
	assert.equal(lead.date, "2026-10-14");
	assert.equal(lead.image, "/static/media/harvest.webp");

	const products = resolved.blocks[2]!.props!;
	assert.equal(products.title, "Featured Coffees");
	assert.deepEqual(products.items, [
		{
			id: "prod-2",
			title: "Single Origin Filter",
			price: "19.00 EUR",
			image: "/static/media/filter.webp",
			href: "/shop/single-origin-filter"
		},
		{
			id: "prod-1",
			title: "House Espresso",
			price: "14.50 EUR",
			image: "/static/media/espresso.webp",
			href: "/shop/house-espresso"
		}
	]);

	// Unbound block stays untouched
	assert.deepEqual(resolved.blocks[3], page.blocks[3]);

	// Full gate check: page-spec/v2 schema + program + compiled Svelte render probe
	assert.deepEqual(pageV2Issues(resolved), []);
	assert.deepEqual(pageV2ProgramIssues(resolved), []);
	const written = writePage(emptyPage({ title: "x", now: NOW }), { page: resolved }, { now: NOW });
	assert.ok(written.ok, written.ok ? "" : JSON.stringify(written.issues));
});

test("empty seed collections fall back cleanly to static block props", () => {
	const page = samplePage();
	const ext = sampleExt();
	const resolved = resolvePageEntityBindings(page, ext, { siteSettings: [], posts: [], products: [] });
	assert.deepEqual(resolved.blocks, page.blocks);

	const singleFallback = resolveBlockEntityProps(page.blocks[2]!, ext, { products: [] });
	assert.deepEqual(singleFallback, page.blocks[2]);
});

test("all 52 pinned simple blocks expose valid scalar or collection shapes for Entity bindings", () => {
	const items = propsItems();
	assert.equal(items.length, 52);
	let directCount = 0;
	let collectionCount = 0;
	for (const item of items) {
		const shape = propShapeFor(item);
		assert.ok(shape, `missing propShape for ${item}`);
		const listNames = Object.keys(shape.lists);
		if (listNames.length === 0) directCount += 1;
		else collectionCount += 1;
	}
	assert.equal(directCount, 12);
	assert.equal(collectionCount, 40);
});

test("summarizeBlockEntityBinding returns read-only Inspector metadata for bound blocks and null when unbound", () => {
	const ext = sampleExt();
	assert.equal(summarizeBlockEntityBinding(undefined, "hero-1"), null);
	assert.equal(summarizeBlockEntityBinding(ext, "cta-static"), null);

	const summary = summarizeBlockEntityBinding(ext, "products-1");
	assert.ok(summary);
	assert.equal(summary.mode, "collection");
	assert.equal(summary.collection, "products");
	assert.equal(summary.querySummary, "status=active · order=priceMinor desc · limit=2");
	assert.deepEqual(summary.mappings, [
		{ target: "items[].title", source: "name", formatter: null },
		{ target: "items[].price", source: "money(priceMinor, currency)", formatter: "money" },
		{ target: "items[].image", source: "media(coverImage).file", formatter: "media" },
		{ target: "items[].href", source: 'href("/shop/", slug)', formatter: "href" }
	]);
});
