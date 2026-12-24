/**
 * Site links inside the standalone preview window (/preview?session=..., /<slug>?preview&session=...; ADR 0073).
 * The site's menu links to its own routes (`/menu`, `/about`, `/`). In the app preview the iframe intercepts those
 * clicks (handlePreviewLinkClick); the standalone window did not, so a click loaded `/menu` without `preview` and
 * `session`, which the `[...path]` route answers with 404 "Preview session required" (`/` opened the chat instead).
 * Here a click stays in the window: the route goes into the `route` query of the same preview address, and the window
 * renders that saved route page, read-only, from the stored project (project.ext.pages, project.ext.editory).
 */
import { parsePage, type Page } from "../page-store/page.ts";
import {
	editoryMarkdownForRoute,
	hasMeaningfulEditoryMarkdown,
	isEditoryArticlePage,
	isStarterStubPage,
	pageFromEditoryMarkdown
} from "../entity/editory-preview.ts";

/** The query key that names the site route shown in the standalone preview. */
const PREVIEW_ROUTE_PARAM = "route";

type StoredProjectLike = { ext?: Readonly<Record<string, unknown>> } | null | undefined;

function isRecord(v: unknown): v is Record<string, unknown> {
	return typeof v === "object" && v !== null && !Array.isArray(v);
}

function normalizePreviewRoute(raw: string): string {
	const cleaned = raw.trim().replace(/^https?:\/\/[^/]+/i, "").split(/[?#]/)[0] ?? "/";
	if (!cleaned || cleaned === "/") return "/";
	const withSlash = cleaned.startsWith("/") ? cleaned : "/" + cleaned;
	return withSlash.replace(/\/+$/, "") || "/";
}

/**
 * The site route an anchor leads to, or null when the click is not an internal site link (hash, external, mail, phone,
 * download, new tab). `base` is the app base path (BUILDY_BASE).
 */
export function previewLinkRoute(
	anchor: { href: string | null; target?: string | null; download?: boolean },
	origin: string,
	base = ""
): string | null {
	const href = anchor.href?.trim() ?? "";
	if (!href || href.startsWith("#") || anchor.download) return null;
	if (anchor.target && anchor.target !== "_self") return null;
	if (/^(mailto:|tel:|sms:|javascript:|blob:|data:)/i.test(href) || href.startsWith("//")) return null;
	let path = href;
	if (/^https?:/i.test(href)) {
		let url: URL;
		try {
			url = new URL(href);
		} catch {
			return null;
		}
		if (url.origin !== origin) return null;
		path = url.pathname;
	}
	path = path.split(/[?#]/)[0] ?? "/";
	if (base && (path === base || path.startsWith(base + "/"))) path = path.slice(base.length) || "/";
	if (/^\/(runtime|api)(\/|$)/.test(path)) return null;
	return normalizePreviewRoute(path);
}

/** The route named by the preview address (`route` query), or null when the address names none. */
export function previewRouteFromSearch(search: string): string | null {
	const params = new URLSearchParams(search);
	if (!params.has(PREVIEW_ROUTE_PARAM)) return null;
	return normalizePreviewRoute(params.get(PREVIEW_ROUTE_PARAM) ?? "/");
}

/** The same preview address with `route` set: path and session kept, `preview` present so a reload stays a preview. */
export function previewSearchForRoute(search: string, route: string): string {
	const params = new URLSearchParams(search);
	params.set("preview", "");
	params.set(PREVIEW_ROUTE_PARAM, normalizePreviewRoute(route));
	return "?" + params.toString();
}

/** Saved route pages of a stored project (project.ext.pages), keyed by normalized route. */
export function storedPreviewRoutePages(project: StoredProjectLike): Record<string, Page> {
	const raw = project?.ext?.pages;
	if (!isRecord(raw)) return {};
	const out: Record<string, Page> = {};
	for (const [key, value] of Object.entries(raw)) {
		try {
			out[normalizePreviewRoute(key)] = parsePage(value);
		} catch {
			// Skip malformed entries, as the app does.
		}
	}
	return out;
}

function routePatterns(project: StoredProjectLike, stored: Record<string, Page>): string[] {
	const out = new Set(Object.keys(stored));
	const entity = project?.ext?.entity;
	const graph = isRecord(entity) ? entity.siteGraph : null;
	const routes = isRecord(graph) ? graph.routes : null;
	if (Array.isArray(routes)) {
		for (const route of routes) {
			if (isRecord(route) && typeof route.path === "string") out.add(normalizePreviewRoute(route.path));
		}
	}
	return [...out];
}

function patternMatches(pattern: string, route: string): boolean {
	if (!pattern.includes(":")) return false;
	const a = pattern.split("/").filter(Boolean);
	const b = route.split("/").filter(Boolean);
	return a.length === b.length && a.every((seg, i) => seg.startsWith(":") || seg === b[i]);
}

/** The stored key that serves a route: the route itself, else a dynamic pattern such as `/blog/:slug`. */
function storedKeyFor(route: string, project: StoredProjectLike, stored: Record<string, Page>): string | null {
	if (stored[route]) return route;
	return routePatterns(project, stored).find((pattern) => patternMatches(pattern, route) && stored[pattern]) ?? null;
}

function samePage(a: Page, b: Page): boolean {
	return a.id === b.id && a.slug === b.slug;
}

/** Routes whose saved page is the page the chat shows (the one the standalone window opens with). */
export function routesOfShownPage(shown: Page | null, stored: Record<string, Page>): string[] {
	if (!shown) return [];
	const byId = Object.entries(stored).filter(([, p]) => samePage(p, shown)).map(([route]) => route);
	if (byId.length) return byId;
	return Object.entries(stored).filter(([, p]) => p.slug === shown.slug).map(([route]) => route);
}

type DeclaredRoute = { path: string; title: string };

function declaredRoutes(project: StoredProjectLike): DeclaredRoute[] {
	const entity = project?.ext?.entity;
	const graph = isRecord(entity) ? entity.siteGraph : null;
	const routes = isRecord(graph) ? graph.routes : null;
	if (!Array.isArray(routes)) return [];
	return routes
		.filter((r): r is Record<string, unknown> => isRecord(r) && typeof r.path === "string")
		.map((r) => ({ path: normalizePreviewRoute(String(r.path)), title: typeof r.title === "string" ? r.title : "" }));
}

function routeSlugOf(route: string): string {
	if (route === "/") return "home";
	return route.replace(/^\//, "").replace(/[^a-zA-Z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || "page";
}

/**
 * A route of the Site Graph that has no saved page yet: the app preview creates and saves a starter page when the
 * route is opened (switchActiveRoute). The standalone window is read-only, so it shows the same starter page
 * without saving it. Null when the route is not declared.
 */
function starterPageForDeclaredRoute(
	route: string,
	project: StoredProjectLike,
	stored: Record<string, Page>,
	shown: Page | null
): Page | null {
	const routes = declaredRoutes(project);
	const declared =
		routes.find((r) => r.path === route) ?? routes.find((r) => patternMatches(r.path, route));
	if (!declared) return null;
	const slug = routeSlugOf(route);
	const homeTitle = stored["/"]?.title?.trim();
	const homeRouteTitle = routes.find((r) => r.path === "/")?.title?.trim();
	const siteTitle =
		homeTitle || (homeRouteTitle && homeRouteTitle.toLowerCase() !== "home" ? homeRouteTitle : "") || "Site";
	let copy: { badge: string; title: string; description: string; ctaText: string; ctaHref: string };
	if (route === "/contact") {
		copy = { badge: "Get in Touch", title: declared.title || "Contact", description: "Send a message, request a quote, or schedule a conversation with our team.", ctaText: "Back to Home", ctaHref: "/" };
	} else if (route === "/about") {
		copy = { badge: "About", title: declared.title || "About", description: "Our story, craft, and the principles behind everything we build.", ctaText: "Contact Us", ctaHref: "/contact" };
	} else if (route === "/posts" || route === "/blog") {
		copy = { badge: "Journal", title: declared.title || "Blog", description: "Guides, stories, and updates published from our CMS.", ctaText: "Contact Us", ctaHref: "/contact" };
	} else if (route === "/shop" || route === "/products" || route === "/catalog") {
		copy = { badge: "Catalog", title: declared.title || "Catalog", description: "Explore our latest offerings, pricing, and featured packages.", ctaText: "Ask a Question", ctaHref: "/contact" };
	} else {
		copy = { badge: declared.title || slug, title: route === "/" ? siteTitle : declared.title || slug, description: declared.title || siteTitle, ctaText: route === "/" ? "Contact Us" : "Back to Home", ctaHref: route === "/" ? "/contact" : "/" };
	}
	try {
		return parsePage({
			version: 2,
			id: "page-" + slug,
			slug,
			title: declared.title || siteTitle,
			locale: stored["/"]?.locale || shown?.locale || "en",
			blocks: [{ id: "hero-" + slug, item: "hero-simple", props: copy }]
		});
	} catch {
		return null;
	}
}

type PreviewRouteView = { kind: "page"; page: Page; route: string | null } | { kind: "missing"; route: string };

/**
 * What the standalone window shows for `route` (null: the address names no route, so the chat's shown page).
 * The chat's shown page (pending proposal, else applied) wins on its own route, so unsaved proposals stay visible.
 */
export function previewRouteView(
	route: string | null,
	shown: Page | null,
	project: StoredProjectLike
): PreviewRouteView {
	if (route === null) return shown ? { kind: "page", page: shown, route: null } : { kind: "missing", route: "/" };
	const stored = storedPreviewRoutePages(project);
	if (shown && routesOfShownPage(shown, stored).includes(route)) return { kind: "page", page: shown, route };
	if (shown && Object.keys(stored).length === 0 && route === "/" ) return { kind: "page", page: shown, route };
	const key = storedKeyFor(route, project, stored);
	let page = key ? stored[key] ?? null : null;
	const markdown = editoryMarkdownForRoute(project?.ext?.editory, route);
	if (hasMeaningfulEditoryMarkdown(markdown) && (!page || isEditoryArticlePage(page) || isStarterStubPage(page))) {
		const title = page?.title || route.split("/").filter(Boolean).pop() || "Article";
		try {
			page = parsePage(pageFromEditoryMarkdown(route, markdown, title, page?.locale || shown?.locale || "en"));
		} catch {
			// Keep the stored page.
		}
	}
	if (!page) page = starterPageForDeclaredRoute(route, project, stored, shown);
	if (page) return { kind: "page", page, route };
	if (shown && routesOfShownPage(shown, stored).length === 0 && shown.slug === route.replace(/^\//, "")) {
		return { kind: "page", page: shown, route };
	}
	return { kind: "missing", route };
}
