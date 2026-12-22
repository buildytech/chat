/**
 * Pure template representations for the Code workspace view:
 * Go html/template (Starter / Laravel Go SSR) and Site Graph JSON.
 */
import type { EntityProjectExtension, SiteRoute } from "@buildytech/page-contract/entity";
import { blocksOf, type CreatorPage } from "$lib/page-store";
import { normalizeRoutePath, routeSlug } from "./site-pages.svelte";

function escapeGoComment(text: string): string {
	return text.replace(/\*\/|\/\*/g, "");
}

/** Render a clean Starter / Laravel Go html/template representation for the active route. */
export function renderGoTemplateForRoute(
	page: CreatorPage | null,
	routePath: string,
	entity: EntityProjectExtension | null
): string {
	const norm = normalizeRoutePath(routePath);
	const slug = routeSlug(norm);
	const blocks = page ? blocksOf(page) : [];
	const hasLeadForm = Boolean(entity?.mutations && Object.keys(entity.mutations).length > 0 && norm === "/contact");
	const lines: string[] = [
		"{{/* Route: " + escapeGoComment(norm) + " (" + escapeGoComment(page?.title || slug) + ") — Starter / Laravel Go SSR */}}",
		'{{ define "content" }}',
		'<main data-route="' + norm + '">'
	];

	if (blocks.length === 0) {
		lines.push('  <section class="section">');
		lines.push("    <h2>{{ .Page.Title }}</h2>");
		lines.push("  </section>");
	} else {
		for (const block of blocks) {
			lines.push("  {{/* Block " + escapeGoComment(block.id) + " (" + escapeGoComment(block.item) + ") */}}");
			lines.push('  <section class="section" data-block="' + block.id + '" data-item="' + block.item + '">');
			const props = block.props ?? {};
			if (typeof props.badge === "string" && props.badge) {
				lines.push('    <p class="badge">{{ .Block.' + block.id + ".Badge }}</p>");
			}
			if (typeof props.title === "string" && props.title) {
				lines.push("    <h2>{{ .Block." + block.id + ".Title }}</h2>");
			}
			if (typeof props.description === "string" && props.description) {
				lines.push('    <p class="desc">{{ .Block.' + block.id + ".Description }}</p>");
			}
			if (typeof props.ctaText === "string" && props.ctaText) {
				const href = typeof props.ctaHref === "string" && props.ctaHref ? props.ctaHref : "/";
				lines.push('    <a class="cta" href="' + href + '">{{ .Block.' + block.id + ".CtaText }}</a>");
			}
			lines.push("  </section>");
		}
	}

	if (hasLeadForm) {
		lines.push("  {{/* Bound lead-form-simple mutation */}}");
		lines.push('  <section class="section">');
		lines.push('    {{ template "lead-form" .LeadForm }}');
		lines.push("  </section>");
	}

	lines.push("</main>");
	lines.push("{{ end }}");
	lines.push("");
	return lines.join("\n");
}

/** Render a clean Site Graph JSON representation for the active project and route. */
export function renderSiteGraphJson(
	activeRoute: string,
	entity: EntityProjectExtension | null,
	storedRoutes: readonly string[]
): string {
	const routes: readonly SiteRoute[] = entity?.siteGraph?.routes ?? [
		{ path: "/", pageSlug: "home", title: "Home", kind: "static" }
	];
	const payload = {
		schemaVersion: 1,
		activeRoute: normalizeRoutePath(activeRoute),
		homePath: entity?.siteGraph?.homePath ?? "/",
		entityModel: entity?.model?.name ?? null,
		fingerprint: entity?.fingerprint ?? null,
		routes: routes.map((route) => ({
			path: route.path,
			title: route.title,
			pageSlug: route.pageSlug,
			kind: route.kind,
						collection: route.collection ?? null,
			hasCustomBlocks: storedRoutes.includes(normalizeRoutePath(route.path))
		})),
		bindings: entity?.bindings ?? [],
		mutations: entity?.mutations ?? {}
	};
	return JSON.stringify(payload, null, 2) + "\n";
}
