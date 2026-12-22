import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
	entityMutationIssues,
	siteGraphIssues,
	type EntityModelV3,
	type EntityMutationBinding,
	type EntityProjectExtension,
	type SiteGraphV1
} from "../../packages/page-contract/src/entity.ts";
import { resolveSiteNavigation, resolveSiteRoutes } from "../../packages/builder-core/src/entity-gate.ts";
import type { CreatorPage } from "../../apps/chat-web/src/lib/page-store/page.ts";
import { buildStoreZip, type RegistryReader } from "../../apps/chat-web/src/lib/page-store/pack.ts";
import { packViteSvelteSpaFiles } from "../../apps/chat-web/src/lib/page-store/entity-pack.ts";
import { packLaravelGoSsrFiles } from "../../apps/chat-web/src/lib/page-store/laravel-go-pack.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const REGISTRY_ROOT = join(ROOT, "registry/svelte");

const readSnapshot: RegistryReader = async (paths) => {
	const out: Record<string, string> = {};
	for (const p of paths) out[p] = readFileSync(join(REGISTRY_ROOT, p), "utf8");
	return out;
};

const MODEL: EntityModelV3 = {
	version: 3,
	name: "coffeeShop",
	collections: [
		{
			name: "products",
			idStrategy: "ulid",
			fields: [
				{ name: "slug", type: "string", required: true },
				{ name: "title", type: "string", required: true },
				{ name: "price", type: "integer", required: true }
			]
		},
		{
			name: "leads",
			idStrategy: "ulid",
			fields: [
				{ name: "name", type: "string", required: true },
				{ name: "email", type: "string", required: true },
				{ name: "phone", type: "string" },
				{ name: "message", type: "text", required: true }
			]
		}
	]
};

const VALID_GRAPH: SiteGraphV1 = {
	schemaVersion: 1,
	homePath: "/",
	routes: [
		{ path: "/", pageSlug: "home", title: "Coffee Roasters", kind: "static" },
		{ path: "/about", pageSlug: "about", title: "About Us", kind: "static", parentPath: "/" },
		{ path: "/shop", pageSlug: "shop", title: "Shop", kind: "collection-list", collection: "products", parentPath: "/" },
		{
			path: "/shop/:slug",
			pageSlug: "product-detail",
			title: "Product",
			kind: "collection-detail",
			collection: "products",
			slugParam: "slug",
			parentPath: "/shop"
		},
		{ path: "/contact", pageSlug: "contact", title: "Contact", kind: "static", parentPath: "/" }
	],
	navigation: [
		{ label: "Home", path: "/" },
		{ label: "Shop", path: "/shop" },
		{ label: "About", path: "/about" },
		{ label: "Contact", path: "/contact" }
	]
};

const VALID_MUTATIONS: Record<string, EntityMutationBinding> = {
	contactForm: {
		kind: "lead-form-simple",
		collection: "leads",
		endpoint: "/contact",
		honeypotField: "website",
		submitLabel: "Send inquiry",
		successMessage: "Thanks! We received your message.",
		fields: [
			{ name: "name", label: "Name", inputType: "text", required: true },
			{ name: "email", label: "Email", inputType: "email", required: true },
			{ name: "phone", label: "Phone", inputType: "tel" },
			{ name: "message", label: "Message", inputType: "textarea", required: true }
		]
	}
};

const SEED = {
	products: [
		{ slug: "single-origin-filter", title: "Single Origin Filter", price: 18 },
		{ slug: "house-espresso", title: "House Espresso", price: 14 }
	],
	leads: []
};

const SAMPLE_PAGE: CreatorPage = {
	version: 2,
	id: "coffee-home",
	slug: "home",
	title: "Coffee Roasters",
	status: "draft",
	locale: "en",
	seo: { title: "Coffee Roasters", description: "Freshly roasted beans" },
	blocks: [
		{
			id: "hero-1",
			item: "hero-simple",
			props: { title: "Freshly Roasted Coffee", description: "Small-batch beans.", actionLabel: "Shop", actionHref: "/shop" }
		}
	]
};

const EXT: EntityProjectExtension = {
	schemaVersion: 1,
	model: MODEL,
	bindings: {},
	siteGraph: VALID_GRAPH,
	mutations: VALID_MUTATIONS
};

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

test("siteGraphIssues accepts valid multi-page graph and catches duplicate, cycle, and unknown targets", () => {
	assert.deepEqual(siteGraphIssues(VALID_GRAPH, MODEL), []);
	assert.deepEqual(siteGraphIssues(VALID_GRAPH, MODEL, new Set(["home", "about", "shop", "product-detail", "contact"])), []);

	const unknownPage = siteGraphIssues(VALID_GRAPH, MODEL, new Set(["home"]));
	assert.ok(unknownPage.some((i) => i.code === "unknown_page_slug"));

	const badDup: SiteGraphV1 = {
		...VALID_GRAPH,
		routes: [...VALID_GRAPH.routes, { path: "/about", pageSlug: "about2", title: "Dup", kind: "static" }]
	};
	assert.ok(siteGraphIssues(badDup, MODEL).some((i) => i.code === "duplicate_route"));

	const badCycle: SiteGraphV1 = {
		schemaVersion: 1,
		homePath: "/",
		routes: [
			{ path: "/", pageSlug: "home", title: "Home", kind: "static" },
			{ path: "/a", pageSlug: "a", title: "A", kind: "static", parentPath: "/b" },
			{ path: "/b", pageSlug: "b", title: "B", kind: "static", parentPath: "/a" }
		],
		navigation: [{ label: "Home", path: "/" }, { label: "Missing", path: "/nope" }]
	};
	const cycleIssues = siteGraphIssues(badCycle, MODEL);
	assert.ok(cycleIssues.some((i) => i.code === "route_cycle"));
	assert.ok(cycleIssues.some((i) => i.code === "unknown_nav_target"));
});

test("entityMutationIssues validates lead-form-simple fields, required coverage, and honeypot safety", () => {
	assert.deepEqual(entityMutationIssues(VALID_MUTATIONS, MODEL), []);

	const missingReq: Record<string, EntityMutationBinding> = {
		f: {
			...VALID_MUTATIONS.contactForm!,
			honeypotField: "email",
			fields: [{ name: "name", label: "Name", inputType: "text", required: true }]
		}
	};
	const issues = entityMutationIssues(missingReq, MODEL);
	assert.ok(issues.some((i) => i.code === "missing_required_field"));
	assert.ok(issues.some((i) => i.code === "honeypot_collision"));
});

test("resolveSiteRoutes deterministically expands collection-detail routes from seed", () => {
	const nav = resolveSiteNavigation(VALID_GRAPH);
	assert.deepEqual(nav.map((n) => n.path), ["/", "/shop", "/about", "/contact"]);

	const routes = resolveSiteRoutes(VALID_GRAPH, SEED);
	assert.deepEqual(
		routes.map((r) => r.path),
		["/", "/about", "/shop", "/shop/house-espresso", "/shop/single-origin-filter", "/contact"]
	);
	const detail = routes.find((r) => r.path === "/shop/house-espresso");
	assert.equal(detail?.pattern, "/shop/:slug");
	assert.equal(detail?.title, "House Espresso");
});

test("dual export parity: Site Graph + lead-form-simple in both Vite Svelte SPA and Laravel Go SSR with deterministic SHA-256", async () => {
	const spa1 = await packViteSvelteSpaFiles(SAMPLE_PAGE, readSnapshot, { entity: EXT, seed: SEED });
	const spa2 = await packViteSvelteSpaFiles(SAMPLE_PAGE, readSnapshot, { entity: EXT, seed: SEED });
	assert.equal(sha256(buildStoreZip(spa1)), sha256(buildStoreZip(spa2)), "Vite Svelte SPA ZIP must be byte-deterministic");

	const spaRoutes = spa1.find((e) => e.path === "src/data/routes.json");
	const spaForm = spa1.find((e) => e.path === "src/lib/LeadFormSimple.svelte");
	const spaClient = spa1.find((e) => e.path === "src/lib/entity-client.ts");
	assert.ok(spaRoutes && !("bytes" in spaRoutes) && spaRoutes.content.includes("/shop/house-espresso"));
	assert.ok(spaForm && !("bytes" in spaForm) && spaForm.content.includes('data-mutation="lead-form-simple"'));
	assert.ok(spaClient && !("bytes" in spaClient) && spaClient.content.includes("submitEntityMutation"));

	const go1 = await packLaravelGoSsrFiles(SAMPLE_PAGE, readSnapshot, { entity: EXT, seed: SEED });
	const go2 = await packLaravelGoSsrFiles(SAMPLE_PAGE, readSnapshot, { entity: EXT, seed: SEED });
	assert.equal(sha256(buildStoreZip(go1)), sha256(buildStoreZip(go2)), "Laravel Go SSR ZIP must be byte-deterministic");

	const siteJson = go1.find((e) => e.path === "internal/web/assets/site.json");
	assert.ok(siteJson && !("bytes" in siteJson));
	const parsed = JSON.parse(siteJson.content);
	assert.equal(parsed.routes.length, 6);
	assert.equal(parsed.navigation.length, 4);
	assert.equal(parsed.forms.length, 1);
	assert.equal(parsed.forms[0].endpoint, "/contact");
	assert.equal(parsed.forms[0].collection, "leads");
});
