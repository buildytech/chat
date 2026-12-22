import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createLaravelStarterPreset } from "../../apps/chat-web/src/lib/entity/starter-preset.ts";
import {
	addLeadFormField,
	addSiteRoute,
	getLeadForm,
	moveNavItem,
	readEditableEntityExt,
	removeLeadFormField,
	removeSiteRoute,
	slugifyPath,
	toggleLeadForm,
	toggleRouteInNav,
	updateLeadForm,
	updateLeadFormField,
	updateSiteRoute,
	validateEntityExt
} from "../../apps/chat-web/src/lib/entity/cms-store.ts";
import type { CreatorPage } from "../../apps/chat-web/src/lib/page-store/page.ts";
import { buildStoreZip, type RegistryReader } from "../../apps/chat-web/src/lib/page-store/pack.ts";
import { packViteSvelteSpaFiles } from "../../apps/chat-web/src/lib/page-store/entity-pack.ts";
import { packLaravelGoSsrFiles } from "../../apps/chat-web/src/lib/page-store/laravel-go-pack.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const REGISTRY_ROOT = join(ROOT, "registry/svelte");
const STARTER_FINGERPRINT = "3:ce34d2f6db625210ab7b8acc4fdfc582e0b1d0e87eef3dd11f999340be3c8b7f";

const readSnapshot: RegistryReader = async (paths) => {
	const out: Record<string, string> = {};
	for (const p of paths) out[p] = readFileSync(join(REGISTRY_ROOT, p), "utf8");
	return out;
};

const SAMPLE_PAGE: CreatorPage = {
	version: 2,
	id: "cms-home",
	slug: "home",
	title: "Starter CMS Site",
	status: "draft",
	locale: "en",
	seo: { title: "Starter CMS Site", description: "Multi-page CMS site" },
	blocks: [{ id: "hero-1", item: "hero-simple", props: { title: "Welcome", description: "Powered by Entity v3" } }]
};

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

test("createLaravelStarterPreset mirrors fastygo/laravel-starter (14 collections, valid Site Graph + lead-form-simple)", () => {
	const preset = createLaravelStarterPreset("My CMS");
	assert.equal(preset.model.collections.length, 14);
	assert.equal(preset.fingerprint, STARTER_FINGERPRINT);
	assert.equal(preset.siteGraph?.routes.length, 7);
	assert.equal(preset.siteGraph?.navigation.length, 5);
	assert.equal(getLeadForm(preset)?.endpoint, "/contact");
	assert.deepEqual(validateEntityExt(preset), []);
	assert.ok(readEditableEntityExt(preset));
	assert.equal(readEditableEntityExt({ invalid: true }), null);
});

test("Site Graph editor helpers add, update, reorder nav, protect home route, and surface live gate issues", () => {
	let ext = createLaravelStarterPreset("Demo");
	assert.equal(slugifyPath("/case-studies/:slug"), "case-studies-slug");

	ext = addSiteRoute(ext, { path: "/services", pageSlug: "services", title: "Services", kind: "static", parentPath: "/" }, true);
	assert.equal(ext.siteGraph?.routes.length, 8);
	assert.ok(ext.siteGraph?.navigation.some((n) => n.path === "/services"));
	assert.deepEqual(validateEntityExt(ext), []);

	// Update route path and verify nav stays in sync
	const svcIdx = ext.siteGraph!.routes.findIndex((r) => r.path === "/services");
	ext = updateSiteRoute(ext, svcIdx, { path: "/offerings", title: "Offerings" });
	assert.ok(ext.siteGraph?.navigation.some((n) => n.path === "/offerings" && n.label === "Offerings"));

	// Reorder nav item up
	const navBefore = ext.siteGraph!.navigation.map((n) => n.path);
	ext = moveNavItem(ext, navBefore.length - 1, -1);
	assert.equal(ext.siteGraph!.navigation[navBefore.length - 2]?.path, "/offerings");

	// Toggle nav off & delete route; home route "/" cannot be removed
	ext = toggleRouteInNav(ext, "/offerings", "Offerings");
	assert.ok(!ext.siteGraph?.navigation.some((n) => n.path === "/offerings"));
	ext = removeSiteRoute(ext, 0);
	assert.equal(ext.siteGraph?.routes[0]?.path, "/");
	ext = removeSiteRoute(ext, svcIdx);
	assert.equal(ext.siteGraph?.routes.length, 7);

	// Duplicate route triggers live Entity Gate issue
	const broken = addSiteRoute(ext, { path: "/about", pageSlug: "about2", title: "Dup", kind: "static" }, false);
	assert.ok(validateEntityExt(broken).some((i) => i.code === "duplicate_route"));
});

test("lead-form-simple editor helpers manage fields, toggle form, and surface live gate issues", () => {
	let ext = createLaravelStarterPreset("Demo");
	ext = addLeadFormField(ext, { name: "company", label: "Company", inputType: "text" });
	assert.equal(getLeadForm(ext)?.fields.length, 5);

	ext = updateLeadFormField(ext, 4, { label: "Organization", required: true });
	assert.equal(getLeadForm(ext)?.fields[4]?.label, "Organization");

	ext = removeLeadFormField(ext, 4);
	assert.equal(getLeadForm(ext)?.fields.length, 4);
	assert.deepEqual(validateEntityExt(ext), []);

	const broken = updateLeadForm(ext, { honeypotField: "email" });
	assert.ok(validateEntityExt(broken).some((i) => i.code === "honeypot_collision"));

	const disabled = toggleLeadForm(ext, false);
	assert.equal(getLeadForm(disabled), null);
	assert.deepEqual(validateEntityExt(disabled), []);
});

test("edited CMS preset round-trips cleanly into both Vite Svelte SPA and Laravel Go SSR ZIPs", async () => {
	let ext = createLaravelStarterPreset("Studio CMS");
	ext = addSiteRoute(ext, { path: "/pricing", pageSlug: "pricing", title: "Pricing", kind: "static", parentPath: "/" }, true);
	ext = updateLeadForm(ext, { endpoint: "/inquiry", submitLabel: "Request quote" });
	assert.deepEqual(validateEntityExt(ext), []);

	const seed = {
		posts: [{ slug: "launch-day", title: "Launch Day" }],
		products: [{ slug: "starter-kit", name: "Starter Kit" }]
	};

	const spa1 = await packViteSvelteSpaFiles(SAMPLE_PAGE, readSnapshot, { entity: ext, seed });
	const spa2 = await packViteSvelteSpaFiles(SAMPLE_PAGE, readSnapshot, { entity: ext, seed });
	assert.equal(sha256(buildStoreZip(spa1)), sha256(buildStoreZip(spa2)));
	const spaRoutes = spa1.find((e) => e.path === "src/data/routes.json");
	const spaForm = spa1.find((e) => e.path === "src/lib/LeadFormSimple.svelte");
	assert.ok(spaRoutes && !("bytes" in spaRoutes) && spaRoutes.content.includes("/pricing") && spaRoutes.content.includes("/posts/launch-day"));
	assert.ok(spaForm && !("bytes" in spaForm) && spaForm.content.includes("/inquiry") && spaForm.content.includes("Request quote"));

	const go1 = await packLaravelGoSsrFiles(SAMPLE_PAGE, readSnapshot, { entity: ext, seed });
	const go2 = await packLaravelGoSsrFiles(SAMPLE_PAGE, readSnapshot, { entity: ext, seed });
	assert.equal(sha256(buildStoreZip(go1)), sha256(buildStoreZip(go2)));
	const siteJson = go1.find((e) => e.path === "internal/web/assets/site.json");
	assert.ok(siteJson && !("bytes" in siteJson));
	const parsed = JSON.parse(siteJson.content);
	assert.ok(parsed.routes.some((r: { path: string }) => r.path === "/pricing"));
	assert.ok(parsed.routes.some((r: { path: string }) => r.path === "/posts/launch-day"));
	assert.equal(parsed.forms[0].endpoint, "/inquiry");
});
