/**
 * Build mode Entity v3 / Site Graph / lead-form-simple write normalizer & offline Entity Gate (ADR 0075).
 * Preserves existing project.ext.entity on visual-only writes and fails closed on any gate issue so
 * the Build mode repair loop can fix invalid routes, navigation, or mutation fields.
 */
import { emptyPage, writeInputFromModel, writePage, type DocIssue } from "@buildytech/builder-core";
import type { PageV2 } from "@buildytech/page-contract";
import {
	entityExtensionIssues,
	entityFingerprintV3,
	type EntityModelV3,
	type EntityMutationBinding,
	type EntityProjectExtension,
	type SiteGraphV1
} from "@buildytech/page-contract/entity";
import starterCmsJson from "./starter-cms.entity.json" with { type: "json" };

const STARTER_MODEL: EntityModelV3 = JSON.parse(JSON.stringify(starterCmsJson));

function isRecord(v: unknown): v is Record<string, unknown> {
	return typeof v === "object" && v !== null && !Array.isArray(v);
}

function defaultLeadForm(): EntityMutationBinding {
	return {
		kind: "lead-form-simple",
		collection: "leads",
		endpoint: "/contact",
		honeypotField: "website",
		submitLabel: "Send message",
		successMessage: "Thank you! We received your message.",
		fields: [
			{ name: "name", label: "Name", inputType: "text", required: true },
			{ name: "email", label: "Email", inputType: "email", required: true },
			{ name: "phone", label: "Phone", inputType: "tel" },
			{ name: "message", label: "Message", inputType: "textarea", required: true }
		]
	};
}

function defaultSiteGraph(homeTitle = "Home"): SiteGraphV1 {
	return {
		schemaVersion: 1,
		homePath: "/",
		routes: [
			{ path: "/", pageSlug: "home", title: homeTitle, kind: "static" },
			{ path: "/about", pageSlug: "about", title: "About", kind: "static", parentPath: "/" },
			{ path: "/posts", pageSlug: "posts", title: "Blog", kind: "collection-list", collection: "posts", parentPath: "/" },
			{ path: "/posts/:slug", pageSlug: "post-detail", title: "Post", kind: "collection-detail", collection: "posts", slugParam: "slug", parentPath: "/posts" },
			{ path: "/products", pageSlug: "products", title: "Shop", kind: "collection-list", collection: "products", parentPath: "/" },
			{ path: "/products/:slug", pageSlug: "product-detail", title: "Product", kind: "collection-detail", collection: "products", slugParam: "slug", parentPath: "/products" },
			{ path: "/contact", pageSlug: "contact", title: "Contact", kind: "static", parentPath: "/" }
		],
		navigation: [
			{ label: "Home", path: "/" },
			{ label: "Blog", path: "/posts" },
			{ label: "Shop", path: "/products" },
			{ label: "About", path: "/about" },
			{ label: "Contact", path: "/contact" }
		]
	};
}

/** Create a valid fastygo/laravel-starter EntityProjectExtension (14 collections + Site Graph + lead-form-simple). */
export function buildStarterCmsExtension(homeTitle?: string): EntityProjectExtension {
	const model: EntityModelV3 = JSON.parse(JSON.stringify(STARTER_MODEL));
	return {
		schemaVersion: 1,
		model,
		fingerprint: entityFingerprintV3(model),
		bindings: {},
		siteGraph: defaultSiteGraph(homeTitle?.trim() || "Home"),
		mutations: { contactForm: defaultLeadForm() }
	};
}

/** Narrow an incoming request's ext.entity payload (returns undefined when absent or malformed). */
export function parseEntityExtension(raw: unknown): EntityProjectExtension | undefined {
	if (!isRecord(raw) || raw.schemaVersion !== 1 || !isRecord(raw.model)) return undefined;
	if (raw.model.version !== 3 || typeof raw.model.name !== "string" || !Array.isArray(raw.model.collections)) return undefined;
	return JSON.parse(JSON.stringify(raw));
}

/** Compact JSON-ready CMS summary injected into userPrompt so the model sees current SiteGraph & forms. */
export function summarizeEntityForPrompt(entity: EntityProjectExtension | null | undefined): Record<string, unknown> | undefined {
	if (!entity) return undefined;
	const leads = entity.model.collections.find((c) => c.name === "leads");
	return {
		model: entity.model.name,
		fingerprint: entity.fingerprint ?? entityFingerprintV3(entity.model),
		collections: entity.model.collections.map((c) => c.name),
		...(leads ? { contactFormSchema: { collection: "leads", validInputTypes: ["text", "email", "tel", "textarea"], fields: leads.fields.map((f) => ({ name: f.name, required: Boolean(f.required && f.default === undefined) })) } } : {}),
		...(entity.siteGraph ? { siteGraph: entity.siteGraph } : {}),
		...(entity.mutations ? { mutations: entity.mutations } : {})
	};
}

export type EntityWriteResult =
	| { ok: true; entity: EntityProjectExtension | null; changed: boolean }
	| { ok: false; issues: DocIssue[] };

/**
 * Normalize and validate an optional write_page `entity` argument against the offline Entity Gate.
 * - Omitted `entity`: preserves `current` untouched (changed: false).
 * - `{ attachStarterCms: true, siteGraph?, mutations? }` or partial `{ siteGraph?, mutations? }`:
 *   merges onto `current` (or the Laravel Starter preset when none is attached yet).
 * - Full `EntityProjectExtension`: validated directly.
 */
function slugFromPath(path: string): string {
	if (path === "/") return "home";
	if (path.includes(":")) {
		const base = path.split("/").filter((s) => s && !s.startsWith(":")).pop() ?? "item";
		return base.replace(/s$/, "") + "-detail";
	}
	return path.replace(/^\//, "").replace(/[^a-zA-Z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || "page";
}

function normPath(raw: string): string {
	const trimmed = raw.trim().replace(/^https?:\/\/[^/]+/i, "").split(/[?#]/)[0] ?? "";
	if (!trimmed) return "";
	if (trimmed === "/") return "/";
	const withSlash = trimmed.startsWith("/") ? trimmed : "/" + trimmed;
	return withSlash.replace(/\/+$/, "") || "/";
}

const LABEL_PATH_HINTS: Record<string, string> = {
	home: "/", main: "/",
	about: "/about",
	blog: "/posts", posts: "/posts", news: "/posts",
	shop: "/products", products: "/products", catalog: "/products",
	contact: "/contact", contacts: "/contact"
};

function normalizeSiteGraphInPlace(raw: unknown): void {
	if (!isRecord(raw)) return;
	if (raw.schemaVersion === undefined) raw.schemaVersion = 1;
	if (typeof raw.homePath !== "string" || !raw.homePath.trim()) raw.homePath = "/";
	else raw.homePath = normPath(raw.homePath);

	const routeByTitle = new Map<string, string>();
	const routePaths = new Set<string>();
	if (Array.isArray(raw.routes)) {
		for (const item of raw.routes) {
			if (!isRecord(item)) continue;
			for (const alias of ["href", "url", "to"] as const) {
				if ((typeof item.path !== "string" || !item.path.trim()) && typeof item[alias] === "string" && item[alias].trim()) {
					item.path = item[alias];
				}
				delete item[alias];
			}
			if (typeof item.path === "string" && item.path.trim()) item.path = normPath(item.path);
			for (const alias of ["label", "name"] as const) {
				if ((typeof item.title !== "string" || !item.title.trim()) && typeof item[alias] === "string" && item[alias].trim()) {
					item.title = item[alias];
				}
				delete item[alias];
			}
			delete item.inNav;
			if ((typeof item.pageSlug !== "string" || !item.pageSlug.trim()) && typeof item.path === "string" && item.path) {
				item.pageSlug = slugFromPath(item.path);
			}
			if (item.kind === undefined) item.kind = "static";
			if (item.kind === "collection-detail" && typeof item.path === "string" && !item.path.includes(":")) {
				item.kind = "static";
				delete item.slugParam;
				delete item.collection;
			} else if (item.kind === "collection-detail" && typeof item.path === "string" && item.path.includes(":slug") && !item.slugParam) {
				item.slugParam = "slug";
			}
			if (typeof item.path === "string" && item.path) {
				routePaths.add(item.path);
				if (typeof item.title === "string" && item.title.trim()) {
					routeByTitle.set(item.title.trim().toLowerCase(), item.path);
				}
			}
		}
	}

	if (Array.isArray(raw.navigation)) {
		for (const nav of raw.navigation) {
			if (!isRecord(nav)) continue;
			for (const alias of ["href", "url", "to"] as const) {
				if ((typeof nav.path !== "string" || !nav.path.trim()) && typeof nav[alias] === "string" && nav[alias].trim()) {
					nav.path = nav[alias];
				}
				delete nav[alias];
			}
			for (const alias of ["title", "name"] as const) {
				if ((typeof nav.label !== "string" || !nav.label.trim()) && typeof nav[alias] === "string" && nav[alias].trim()) {
					nav.label = nav[alias];
				}
				delete nav[alias];
			}
			if ((typeof nav.path !== "string" || !nav.path.trim()) && typeof nav.label === "string" && nav.label.trim()) {
				const key = nav.label.trim().toLowerCase();
				const matched = routeByTitle.get(key) ?? (LABEL_PATH_HINTS[key] && routePaths.has(LABEL_PATH_HINTS[key]) ? LABEL_PATH_HINTS[key] : undefined);
				if (matched) nav.path = matched;
			}
			if (typeof nav.path === "string" && nav.path.trim()) nav.path = normPath(nav.path);
		}
		// A menu item whose path cannot be resolved (e.g. a localized label with no route title match) is dropped, not fatal:
		// navigation is derived data, and one unresolvable label must not block the whole write (write_stuck).
		raw.navigation = raw.navigation.filter((nav) => !isRecord(nav) || (typeof nav.path === "string" && nav.path.trim() !== ""));
	}
}
export function applyEntityWrite(
	current: EntityProjectExtension | null | undefined,
	rawPatch: unknown,
	pageTitle?: string
): EntityWriteResult {
	if (rawPatch === undefined) return { ok: true, entity: current ?? null, changed: false };
	if (!isRecord(rawPatch)) {
		return { ok: false, issues: [{ path: "/entity", code: "invalid_entity", expected: "an object with attachStarterCms, siteGraph, mutations, or a full EntityProjectExtension", got: typeof rawPatch }] };
	}

	const isFullExt = rawPatch.schemaVersion === 1 && isRecord(rawPatch.model) && isRecord(rawPatch.bindings);
	let candidate: Record<string, unknown>;
	if (isFullExt) {
		candidate = JSON.parse(JSON.stringify(rawPatch));
	} else {
		const base = rawPatch.attachStarterCms === true || !current ? buildStarterCmsExtension(pageTitle) : JSON.parse(JSON.stringify(current));
		candidate = { ...base };
		if ("siteGraph" in rawPatch) candidate.siteGraph = JSON.parse(JSON.stringify(rawPatch.siteGraph));
		if ("mutations" in rawPatch) {
			if (rawPatch.mutations === null) delete candidate.mutations;
			else candidate.mutations = JSON.parse(JSON.stringify(rawPatch.mutations));
		}
		if ("bindings" in rawPatch && isRecord(rawPatch.bindings)) {
			candidate.bindings = JSON.parse(JSON.stringify(rawPatch.bindings));
		}
	}

	normalizeSiteGraphInPlace(candidate.siteGraph);
	const gateIssues = entityExtensionIssues(candidate);
	if (gateIssues.length > 0) {
		return {
			ok: false,
			issues: gateIssues.map((issue) => ({
				path: `/entity${issue.path}`,
				code: issue.code,
				expected: issue.path.includes("/navigation/") ? `${issue.message}. Navigation items MUST be { "label": "...", "path": "/..." } using "path" (NOT "href" or "url"), matching a route in siteGraph.routes.` : issue.message
			}))
		};
	}

	const valid: EntityProjectExtension = JSON.parse(JSON.stringify(candidate));
	if (!valid.fingerprint) valid.fingerprint = entityFingerprintV3(valid.model);
	return { ok: true, entity: valid, changed: true };
}

type SitePagesWriteResult =
	| { ok: true; sitePages: Record<string, PageV2> | undefined }
	| { ok: false; issues: DocIssue[] };

/** Validate optional write_page `sitePages` map: each route page goes through the same writePage gate. */
export function applySitePagesWrite(
	raw: unknown,
	defaultLocale = "en",
	options: { now?: string } = {}
): SitePagesWriteResult {
	if (raw === undefined) return { ok: true, sitePages: undefined };
	if (!isRecord(raw)) {
		return { ok: false, issues: [{ path: "/sitePages", code: "invalid_site_pages", expected: "an object mapping route paths (e.g. \"/about\", \"/contact\") to PageV2 documents", got: typeof raw }] };
	}
	const out: Record<string, PageV2> = {};
	for (const [rawRoute, rawPage] of Object.entries(raw)) {
		const route = normPath(rawRoute);
		if (!route) return { ok: false, issues: [{ path: "/sitePages/" + rawRoute, code: "invalid_route", expected: "non-empty route path starting with /" }] };
		const slug = slugFromPath(route);
		const base = emptyPage({ title: slug, locale: defaultLocale, id: "page-" + slug });
		const written = writePage(base, writeInputFromModel(base, { page: rawPage }), options);
		if (!written.ok) {
			return {
				ok: false,
				issues: written.issues.map((issue) => ({ ...issue, path: `/sitePages${route}${issue.path}` }))
			};
		}
		out[route] = { ...written.page, slug };
	}
	return { ok: true, sitePages: Object.keys(out).length ? out : undefined };
}

type EditoryWriteResult =
	| { ok: true; editory: Record<string, string> | undefined }
	| { ok: false; issues: DocIssue[] };

/** Validate optional write_page `editory` map of route path -> Markdown + YAML frontmatter. */
export function applyEditoryWrite(raw: unknown): EditoryWriteResult {
	if (raw === undefined) return { ok: true, editory: undefined };
	if (!isRecord(raw)) {
		return { ok: false, issues: [{ path: "/editory", code: "invalid_editory", expected: "an object mapping route paths (e.g. \"/posts/first-post\") to Markdown strings", got: typeof raw }] };
	}
	const out: Record<string, string> = {};
	for (const [rawRoute, val] of Object.entries(raw)) {
		const route = normPath(rawRoute);
		if (!route) return { ok: false, issues: [{ path: "/editory/" + rawRoute, code: "invalid_route", expected: "non-empty route path starting with /" }] };
		if (typeof val !== "string" || !val.trim()) {
			return { ok: false, issues: [{ path: `/editory${route}`, code: "invalid_markdown", expected: "non-empty Markdown string", got: typeof val }] };
		}
		out[route] = val;
	}
	return { ok: true, editory: Object.keys(out).length ? out : undefined };
}
