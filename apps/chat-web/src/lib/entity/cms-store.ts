/**
 * Pure Site Graph & Forms (lead-form-simple) state helpers for the CMS UI editor (ADR 0075).
 * Every operation returns a fresh EntityProjectExtension ready to persist in buildy:v1:*.
 */
import {
	entityExtensionIssues,
	type EntityGateIssue,
	type EntityMutationBinding,
	type EntityMutationField,
	type EntityProjectExtension,
	type SiteGraphV1,
	type SiteNavItem,
	type SiteRoute
} from "@buildytech/page-contract/entity";
import { defaultLeadFormBinding, defaultStarterSiteGraph } from "./starter-preset.ts";

const DEFAULT_FORM_ID = "contactForm";

function isRecord(v: unknown): v is Record<string, unknown> {
	return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Read project.ext.entity even when partially invalid so the editor can display & fix issues live. */
export function readEditableEntityExt(raw: unknown): EntityProjectExtension | null {
	if (!isRecord(raw) || raw.schemaVersion !== 1 || !isRecord(raw.model)) return null;
	if (raw.model.version !== 3 || typeof raw.model.name !== "string" || !Array.isArray(raw.model.collections)) return null;
	return JSON.parse(JSON.stringify(raw));
}

/** Run the full Entity v3 + Site Graph + Mutation gate live on the current extension. */
export function validateEntityExt(ext: EntityProjectExtension | null): EntityGateIssue[] {
	return ext ? entityExtensionIssues(ext) : [];
}

function ensureGraph(ext: EntityProjectExtension): SiteGraphV1 {
	return ext.siteGraph
		? JSON.parse(JSON.stringify(ext.siteGraph))
		: defaultStarterSiteGraph();
}

export function slugifyPath(path: string): string {
	const cleaned = path.replace(/^\/+/, "").replace(/:([a-zA-Z0-9_]+)/g, "$1").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase();
	return cleaned || "home";
}

export function addSiteRoute(ext: EntityProjectExtension, route: SiteRoute, inNav = true): EntityProjectExtension {
	const graph = ensureGraph(ext);
	const routes = [...graph.routes, route];
	const navigation: SiteNavItem[] =
		inNav && route.kind !== "collection-detail" && !graph.navigation.some((n) => n.path === route.path)
			? [...graph.navigation, { label: route.title, path: route.path }]
			: [...graph.navigation];
	return { ...ext, siteGraph: { ...graph, routes, navigation } };
}

export function updateSiteRoute(ext: EntityProjectExtension, index: number, patch: Partial<SiteRoute>): EntityProjectExtension {
	const graph = ensureGraph(ext);
	const current = graph.routes[index];
	if (!current) return ext;
	const nextRoute: SiteRoute = { ...current, ...patch };
	if (nextRoute.kind === "static") {
		delete nextRoute.collection;
		delete nextRoute.slugParam;
	} else if (nextRoute.kind === "collection-list") {
		delete nextRoute.slugParam;
		nextRoute.collection = nextRoute.collection || ext.model.collections[0]?.name;
	} else if (nextRoute.kind === "collection-detail") {
		nextRoute.collection = nextRoute.collection || ext.model.collections[0]?.name;
		nextRoute.slugParam = nextRoute.slugParam || "slug";
	}
	const routes = graph.routes.map((r, i) => (i === index ? nextRoute : r));
	const navigation = graph.navigation.map((n) =>
		n.path === current.path ? { ...n, path: nextRoute.path, label: patch.title ? nextRoute.title : n.label } : n
	);
	return { ...ext, siteGraph: { ...graph, routes, navigation } };
}

export function removeSiteRoute(ext: EntityProjectExtension, index: number): EntityProjectExtension {
	const graph = ensureGraph(ext);
	const target = graph.routes[index];
	if (!target || target.path === graph.homePath) return ext;
	const routes = graph.routes
		.filter((_, i) => i !== index)
		.map((r) => (r.parentPath === target.path ? { ...r, parentPath: graph.homePath } : r));
	const navigation = graph.navigation.filter((n) => n.path !== target.path);
	return { ...ext, siteGraph: { ...graph, routes, navigation } };
}

export function toggleRouteInNav(ext: EntityProjectExtension, path: string, label: string): EntityProjectExtension {
	const graph = ensureGraph(ext);
	const exists = graph.navigation.some((n) => n.path === path);
	const navigation = exists
		? graph.navigation.filter((n) => n.path !== path)
		: [...graph.navigation, { label: label || path, path }];
	return { ...ext, siteGraph: { ...graph, navigation } };
}

export function moveNavItem(ext: EntityProjectExtension, index: number, dir: -1 | 1): EntityProjectExtension {
	const graph = ensureGraph(ext);
	const target = index + dir;
	if (target < 0 || target >= graph.navigation.length) return ext;
	const navigation = [...graph.navigation];
	const item = navigation[index]!;
	navigation[index] = navigation[target]!;
	navigation[target] = item;
	return { ...ext, siteGraph: { ...graph, navigation } };
}

export function getLeadForm(ext: EntityProjectExtension | null): EntityMutationBinding | null {
	if (!ext?.mutations) return null;
	return ext.mutations[DEFAULT_FORM_ID] ?? Object.values(ext.mutations)[0] ?? null;
}

export function toggleLeadForm(ext: EntityProjectExtension, enabled: boolean): EntityProjectExtension {
	if (!enabled) {
		const next: EntityProjectExtension = { ...ext };
		delete next.mutations;
		return next;
	}
	const existing = getLeadForm(ext);
	return {
		...ext,
		mutations: { ...(ext.mutations ?? {}), [DEFAULT_FORM_ID]: existing ?? defaultLeadFormBinding() }
	};
}

export function updateLeadForm(ext: EntityProjectExtension, patch: Partial<EntityMutationBinding>): EntityProjectExtension {
	const current = getLeadForm(ext) ?? defaultLeadFormBinding();
	const formId = ext.mutations && DEFAULT_FORM_ID in ext.mutations ? DEFAULT_FORM_ID : (Object.keys(ext.mutations ?? {})[0] ?? DEFAULT_FORM_ID);
	return {
		...ext,
		mutations: { ...(ext.mutations ?? {}), [formId]: { ...current, ...patch } }
	};
}

export function addLeadFormField(ext: EntityProjectExtension, field: EntityMutationField): EntityProjectExtension {
	const current = getLeadForm(ext) ?? defaultLeadFormBinding();
	if (current.fields.some((f) => f.name === field.name)) return ext;
	return updateLeadForm(ext, { fields: [...current.fields, field] });
}

export function updateLeadFormField(
	ext: EntityProjectExtension,
	index: number,
	patch: Partial<EntityMutationField>
): EntityProjectExtension {
	const current = getLeadForm(ext);
	if (!current || !current.fields[index]) return ext;
	const fields = current.fields.map((f, i) => (i === index ? { ...f, ...patch } : f));
	return updateLeadForm(ext, { fields });
}

export function removeLeadFormField(ext: EntityProjectExtension, index: number): EntityProjectExtension {
	const current = getLeadForm(ext);
	if (!current || current.fields.length <= 1) return ext;
	return updateLeadForm(ext, { fields: current.fields.filter((_, i) => i !== index) });
}
