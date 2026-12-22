/**
 * Deterministic multi-page Site Graph route and navigation resolver (ADR 0075, Phase 3).
 * Expands collection-detail routes from EntitySeedData identically for Laravel Go SSR and Vite Svelte SPA.
 */
import type { SiteGraphV1, SiteNavItem, SiteRouteKind } from "@buildytech/page-contract/entity";
import type { EntitySeedData } from "./entity-resolve.ts";

export type ResolvedSiteRoute = {
	path: string;
	pattern: string;
	pageSlug: string;
	title: string;
	kind: SiteRouteKind;
	collection?: string;
	slugValue?: string;
	recordId?: string;
};

/** Sort navigation items deterministically by optional numeric order, then original index. */
export function resolveSiteNavigation(graph: SiteGraphV1): SiteNavItem[] {
	return graph.navigation
		.map((item, index) => ({ item, index }))
		.sort((a, b) => (a.item.order ?? a.index) - (b.item.order ?? b.index) || a.index - b.index)
		.map((entry) => entry.item);
}

/** Expand static, collection-list, and collection-detail routes deterministically against seed records. */
export function resolveSiteRoutes(graph: SiteGraphV1, seed: EntitySeedData): ResolvedSiteRoute[] {
	const out: ResolvedSiteRoute[] = [];
	for (const route of graph.routes) {
		if (route.kind !== "collection-detail" || !route.collection || !route.slugParam) {
			out.push({
				path: route.path,
				pattern: route.path,
				pageSlug: route.pageSlug,
				title: route.title,
				kind: route.kind,
				...(route.collection ? { collection: route.collection } : {})
			});
			continue;
		}
		const rows = (seed[route.collection] ?? [])
			.filter((rec) => {
				const st = rec.status;
				return st === undefined || st === "active" || st === "published";
			})
			.slice()
			.sort((a, b) => String(a.slug ?? a.id ?? "").localeCompare(String(b.slug ?? b.id ?? ""), "en"));
		for (const rec of rows) {
			const slug = typeof rec.slug === "string" && rec.slug.length > 0 ? rec.slug : null;
			if (!slug) continue;
			const concrete = route.path.replace(`:${route.slugParam}`, slug);
			const recTitle = typeof rec.title === "string" ? rec.title : typeof rec.name === "string" ? rec.name : route.title;
			out.push({
				path: concrete,
				pattern: route.path,
				pageSlug: route.pageSlug,
				title: recTitle,
				kind: route.kind,
				collection: route.collection,
				slugValue: slug,
				...(rec.id !== undefined ? { recordId: String(rec.id) } : {})
			});
		}
	}
	return out;
}
