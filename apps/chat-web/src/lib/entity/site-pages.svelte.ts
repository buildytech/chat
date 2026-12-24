/**
 * Multi-page state and per-route persistence for BuildY Chat.
 * Stores per-route CreatorPage trees in project.ext.pages and per-route EditorY Markdown in project.ext.editory.
 */
import type { EntityProjectExtension, SiteRoute } from "@buildytech/page-contract/entity";
import { getCurrentPage, getPageRevision, parsePage, setCurrentPage, type CreatorPage } from "$lib/page-store";
import {
	getSelectedProject,
	setProjectEditoryExtension,
	setProjectEntityExtension,
	setProjectPagesExtension,
	type Project
} from "$lib/project";
import { addSiteRoute, readEditableEntityExt } from "./cms-store";
import { hasMeaningfulEditoryMarkdown, isEditoryArticlePage, isStarterStubPage, markdownFromPage, pageFromEditoryMarkdown } from "./editory-preview";
import { createLaravelStarterPreset } from "./starter-preset";

let activeRoutePath = $state("/");

function isRecord(v: unknown): v is Record<string, unknown> {
	return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function normalizeRoutePath(raw: string): string {
	const cleaned = raw.trim().replace(/^https?:\/\/[^/]+/i, "").split(/[?#]/)[0] ?? "/";
	if (!cleaned || cleaned === "/") return "/";
	const withSlash = cleaned.startsWith("/") ? cleaned : "/" + cleaned;
	return withSlash.replace(/\/+$/, "") || "/";
}

export function routeSlug(path: string): string {
	const norm = normalizeRoutePath(path);
	if (norm === "/") return "home";
	return norm.replace(/^\//, "").replace(/[^a-zA-Z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || "page";
}

export function getActiveRoute(): string {
	return activeRoutePath;
}

/** Reset active route to home (called when switching or creating a project so a previous project's route never leaks). */
export function resetActiveRoute(): void {
	activeRoutePath = "/";
}

export function getSiteRoutes(project: Project | null = getSelectedProject()): SiteRoute[] {
	const ext = readEditableEntityExt(project?.ext?.entity);
	const routes = ext?.siteGraph?.routes;
	if (routes && routes.length > 0) return [...routes];
	return [{ path: "/", pageSlug: "home", title: project?.title?.trim() || "Home", kind: "static" }];
}

function siteDisplayName(project: Project | null, stored: Record<string, CreatorPage>): string {
	const homeTitle = stored["/"]?.title?.trim();
	if (homeTitle) return homeTitle;
	const ext = readEditableEntityExt(project?.ext?.entity);
	const homeRouteTitle = ext?.siteGraph?.routes.find((r) => normalizeRoutePath(r.path) === "/")?.title?.trim();
	if (homeRouteTitle && homeRouteTitle.toLowerCase() !== "home") return homeRouteTitle;
	return "Site";
}

function starterCopyForRoute(route: SiteRoute, siteTitle: string): { badge: string; title: string; description: string; ctaText: string; ctaHref: string } {
	const p = normalizeRoutePath(route.path);
	if (p === "/contact") {
		return {
			badge: "Get in Touch",
			title: route.title || "Contact",
			description: "Send a message, request a quote, or schedule a conversation with our team.",
			ctaText: "Back to Home",
			ctaHref: "/"
		};
	}
	if (p === "/about") {
		return {
			badge: "About",
			title: route.title || "About",
			description: "Our story, craft, and the principles behind everything we build.",
			ctaText: "Contact Us",
			ctaHref: "/contact"
		};
	}
	if (p === "/posts" || p === "/blog") {
		return {
			badge: "Journal",
			title: route.title || "Blog",
			description: "Guides, stories, and updates published from our CMS.",
			ctaText: "Contact Us",
			ctaHref: "/contact"
		};
	}
	if (p === "/shop" || p === "/products" || p === "/catalog") {
		return {
			badge: "Catalog",
			title: route.title || "Catalog",
			description: "Explore our latest offerings, pricing, and featured packages.",
			ctaText: "Ask a Question",
			ctaHref: "/contact"
		};
	}
	return {
		badge: route.title || routeSlug(p),
		title: p === "/" ? siteTitle : route.title || routeSlug(p),
		description: route.title || siteTitle,
		ctaText: p === "/" ? "Contact Us" : "Back to Home",
		ctaHref: p === "/" ? "/contact" : "/"
	};
}

function starterPageForRoute(route: SiteRoute, siteTitle = "Site", locale = "en"): CreatorPage {
	const slug = routeSlug(route.path);
	const copy = starterCopyForRoute(route, siteTitle);
	return parsePage({
		version: 2,
		id: "page-" + slug,
		slug,
		title: route.title || siteTitle,
		locale,
		blocks: [
			{
				id: "hero-" + slug,
				item: "hero-simple",
				props: copy
			}
		]
	});
}

export function readStoredRoutePages(project: Project | null = getSelectedProject()): Record<string, CreatorPage> {
	const raw = project?.ext?.pages;
	if (!isRecord(raw)) return {};
	const out: Record<string, CreatorPage> = {};
	for (const [k, v] of Object.entries(raw)) {
		try {
			out[normalizeRoutePath(k)] = parsePage(v);
		} catch {
			// Skip malformed entries safely.
		}
	}
	return out;
}

function savePageForRoute(routePath: string, page: CreatorPage): void {
	const project = getSelectedProject();
	if (!project) return;
	const norm = normalizeRoutePath(routePath);
	const current = readStoredRoutePages(project);
	current[norm] = page;
	setProjectPagesExtension(current);
}

export function switchActiveRoute(rawPath: string): boolean {
	const project = getSelectedProject();
	const nextPath = normalizeRoutePath(rawPath);
	const prevPath = activeRoutePath;
	const currentPage = getCurrentPage();
	if (project && currentPage) {
		savePageForRoute(prevPath, currentPage);
	}
	activeRoutePath = nextPath;
	if (!project) return true;

	const stored = readStoredRoutePages(project);
	const route: SiteRoute = getSiteRoutes(project).find((r) => normalizeRoutePath(r.path) === nextPath) ?? {
		path: nextPath,
		pageSlug: routeSlug(nextPath),
		title: routeSlug(nextPath),
		kind: "static"
	};
	const editoryMap = readRouteMarkdownMap(project);
	const editoryMd = editoryMap[nextPath];
	const locale = stored["/"]?.locale || currentPage?.locale || "en";
	let nextPage = stored[nextPath];
	if (hasMeaningfulEditoryMarkdown(editoryMd) && (!nextPage || isEditoryArticlePage(nextPage) || isStarterStubPage(nextPage))) {
		nextPage = parsePage(pageFromEditoryMarkdown(nextPath, editoryMd, route.title || routeSlug(nextPath), locale));
		savePageForRoute(nextPath, nextPage);
	} else if (!nextPage) {
		nextPage = starterPageForRoute(route, siteDisplayName(project, stored), locale);
		savePageForRoute(nextPath, nextPage);
	}
	setCurrentPage(nextPage, getPageRevision());
	return true;
}

export function createNewRoutePage(label: string, rawPath: string, inNav = true): { ok: boolean; path: string } {
	const project = getSelectedProject();
	const fallbackSlug = label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "page";
	const cleanPath = normalizeRoutePath(rawPath.trim() ? rawPath : "/" + fallbackSlug);
	const cleanLabel = label.trim() || routeSlug(cleanPath);
	if (!project) return { ok: false, path: cleanPath };

	const stored = readStoredRoutePages(project);
	const siteName = siteDisplayName(project, stored);
	const locale = stored["/"]?.locale || getCurrentPage()?.locale || "en";
	const existingExt: EntityProjectExtension =
		readEditableEntityExt(project?.ext?.entity) ?? createLaravelStarterPreset(siteName);
	const already = existingExt.siteGraph?.routes.some((r) => normalizeRoutePath(r.path) === cleanPath);
	const nextExt = already
		? existingExt
		: addSiteRoute(existingExt, { path: cleanPath, pageSlug: routeSlug(cleanPath), title: cleanLabel, kind: "static" }, inNav);
	setProjectEntityExtension(nextExt);

	const starter = starterPageForRoute(
		{ path: cleanPath, pageSlug: routeSlug(cleanPath), title: cleanLabel, kind: "static" },
		siteName,
		locale
	);
	savePageForRoute(cleanPath, starter);
	switchActiveRoute(cleanPath);
	return { ok: true, path: cleanPath };
}

function readRouteMarkdownMap(project: Project | null = getSelectedProject()): Record<string, string> {
	const raw = project?.ext?.editory;
	const out: Record<string, string> = {};
	if (!isRecord(raw)) return out;
	if (isRecord(raw.pages)) {
		for (const [k, v] of Object.entries(raw.pages)) {
			if (typeof v === "string") out[normalizeRoutePath(k)] = v;
		}
	}
	if (typeof raw.markdown === "string" && !out["/"]) {
		out["/"] = raw.markdown;
	}
	return out;
}

export function getRouteMarkdown(routePath: string, project: Project | null = getSelectedProject()): string {
	const norm = normalizeRoutePath(routePath);
	const map = readRouteMarkdownMap(project);
	if (typeof map[norm] === "string") return map[norm];
	const stored = readStoredRoutePages(project);
	const page = stored[norm] ?? (norm === activeRoutePath ? getCurrentPage() : null);
	const route = getSiteRoutes(project).find((r) => normalizeRoutePath(r.path) === norm);
	return markdownFromPage(norm, page, route?.title || routeSlug(norm));
}

export function setRouteMarkdown(routePath: string, markdown: string): void {
	const project = getSelectedProject();
	if (!project) return;
	const norm = normalizeRoutePath(routePath);
	const pages = readRouteMarkdownMap(project);
	pages[norm] = markdown;
	setProjectEditoryExtension({
		format: "ui8kit/editory",
		markdown: pages["/"] ?? markdown,
		pages
	});
	const stored = readStoredRoutePages(project);
	const existing = stored[norm];
	if (hasMeaningfulEditoryMarkdown(markdown) && (!existing || isEditoryArticlePage(existing) || isStarterStubPage(existing))) {
		const route = getSiteRoutes(project).find((r) => normalizeRoutePath(r.path) === norm);
		const locale = stored["/"]?.locale || getCurrentPage()?.locale || "en";
		const articlePage = parsePage(pageFromEditoryMarkdown(norm, markdown, route?.title || routeSlug(norm), locale));
		savePageForRoute(norm, articlePage);
		if (norm === activeRoutePath) setCurrentPage(articlePage, getPageRevision());
	}
}

/** Intercept internal <a href> clicks inside the preview iframe; returns missing route path or null. */
export function handlePreviewLinkClick(event: Event): string | null {
	const target = event.target instanceof Element ? event.target.closest("a[href]") : null;
	if (!target) return null;
	const href = target.getAttribute("href")?.trim() ?? "";
	if (!href || href.startsWith("#") || /^(https?:|mailto:|tel:)/i.test(href)) return null;
	event.preventDefault();
	const norm = normalizeRoutePath(href);
	if (getSiteRoutes().some((r) => normalizeRoutePath(r.path) === norm)) {
		switchActiveRoute(norm);
		return null;
	}
	return norm;
}
