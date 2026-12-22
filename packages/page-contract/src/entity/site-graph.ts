/**
 * Offline SiteGraphV1 and EntityMutationBinding (lead-form-simple) validators (ADR 0075, Phase 3).
 * Pure, deterministic, browser-safe + Node-safe, zero external dependencies.
 */
import {
	checkUnknownKeys,
	isPortableInt,
	isRecord,
	type EntityCollection,
	type EntityGateIssue,
	type EntityModelV3
} from "./types.ts";

const GRAPH_KEYS = new Set(["schemaVersion", "homePath", "routes", "navigation"]);
const ROUTE_KEYS = new Set(["path", "pageSlug", "title", "kind", "collection", "slugParam", "parentPath"]);
const NAV_KEYS = new Set(["label", "path", "order"]);
const MUTATION_KEYS = new Set(["kind", "collection", "endpoint", "honeypotField", "submitLabel", "successMessage", "fields"]);
const MUTATION_FIELD_KEYS = new Set(["name", "label", "inputType", "required"]);

const VALID_ROUTE_KINDS = new Set(["static", "collection-list", "collection-detail"]);
const VALID_INPUT_TYPES = new Set(["text", "email", "tel", "textarea"]);
const ROUTE_PATH_RE = /^\/(?:[a-z0-9:_-]+(?:\/[a-z0-9:_-]+)*)?$/;

function detectParentCycles(parents: ReadonlyMap<string, string>, issues: EntityGateIssue[]): void {
	for (const start of parents.keys()) {
		const seen = new Set<string>([start]);
		let cur = parents.get(start);
		while (cur !== undefined) {
			if (seen.has(cur)) {
				issues.push({ code: "route_cycle", path: `/siteGraph/routes`, message: `Parent route cycle detected at "${start}"` });
				break;
			}
			seen.add(cur);
			cur = parents.get(cur);
		}
	}
}

function validateRoute(
	raw: unknown,
	idx: number,
	collectionsByName: ReadonlyMap<string, EntityCollection>,
	knownPageSlugs: ReadonlySet<string> | undefined,
	seenPaths: Set<string>,
	parents: Map<string, string>,
	issues: EntityGateIssue[]
): void {
	const rPath = `/siteGraph/routes/${idx}`;
	if (!isRecord(raw)) {
		issues.push({ code: "invalid_route", path: rPath, message: "Route must be an object" });
		return;
	}
	checkUnknownKeys(raw, ROUTE_KEYS, rPath, issues);
	if (typeof raw.path !== "string" || !ROUTE_PATH_RE.test(raw.path)) {
		issues.push({ code: "invalid_route_path", path: `${rPath}/path`, message: "Route path must start with / and use lowercase segments" });
	} else if (seenPaths.has(raw.path)) {
		issues.push({ code: "duplicate_route", path: `${rPath}/path`, message: `Duplicate route path "${raw.path}"` });
	} else {
		seenPaths.add(raw.path);
	}
	if (typeof raw.pageSlug !== "string" || raw.pageSlug.length === 0) {
		issues.push({ code: "invalid_page_slug", path: `${rPath}/pageSlug`, message: "pageSlug must be non-empty" });
	} else if (knownPageSlugs && !knownPageSlugs.has(raw.pageSlug)) {
		issues.push({ code: "unknown_page_slug", path: `${rPath}/pageSlug`, message: `Unknown pageSlug "${raw.pageSlug}"` });
	}
	if (typeof raw.title !== "string" || raw.title.length === 0) {
		issues.push({ code: "invalid_title", path: `${rPath}/title`, message: "Route title must be non-empty" });
	}
	const kind = typeof raw.kind === "string" && VALID_ROUTE_KINDS.has(raw.kind) ? raw.kind : null;
	if (!kind) {
		issues.push({ code: "invalid_route_kind", path: `${rPath}/kind`, message: 'kind must be "static", "collection-list", or "collection-detail"' });
	}
	if (kind === "collection-list" || kind === "collection-detail") {
		if (typeof raw.collection !== "string" || !collectionsByName.has(raw.collection)) {
			issues.push({ code: "unknown_collection", path: `${rPath}/collection`, message: `Route collection "${String(raw.collection)}" not found` });
		}
	}
	if (kind === "collection-detail") {
		if (typeof raw.slugParam !== "string" || raw.slugParam.length === 0) {
			issues.push({ code: "invalid_slug_param", path: `${rPath}/slugParam`, message: "collection-detail route requires slugParam" });
		} else if (typeof raw.path === "string" && !raw.path.includes(`:${raw.slugParam}`)) {
			issues.push({ code: "invalid_slug_param", path: `${rPath}/path`, message: `Route path must contain ":${raw.slugParam}"` });
		}
	}
	if (raw.parentPath !== undefined) {
		if (typeof raw.parentPath !== "string" || !ROUTE_PATH_RE.test(raw.parentPath)) {
			issues.push({ code: "invalid_parent_path", path: `${rPath}/parentPath`, message: "parentPath must be a valid route path" });
		} else if (typeof raw.path === "string") {
			parents.set(raw.path, raw.parentPath);
		}
	}
}

/** Validate SiteGraphV1 routes, parent hierarchy acyclicity, and navigation targets. */
export function siteGraphIssues(
	graph: unknown,
	model: EntityModelV3,
	knownPageSlugs?: ReadonlySet<string>
): EntityGateIssue[] {
	if (!isRecord(graph)) return [{ code: "invalid_site_graph", path: "/siteGraph", message: "siteGraph must be an object" }];
	const issues: EntityGateIssue[] = [];
	checkUnknownKeys(graph, GRAPH_KEYS, "/siteGraph", issues);
	if (graph.schemaVersion !== 1) {
		issues.push({ code: "invalid_schema_version", path: "/siteGraph/schemaVersion", message: "siteGraph schemaVersion must be 1" });
	}
	if (graph.homePath !== "/") {
		issues.push({ code: "invalid_home_path", path: "/siteGraph/homePath", message: 'siteGraph homePath must be "/"' });
	}
	if (!Array.isArray(graph.routes) || graph.routes.length === 0) {
		issues.push({ code: "invalid_routes", path: "/siteGraph/routes", message: "siteGraph routes must be a non-empty array" });
		return issues;
	}
	const collectionsByName = new Map(model.collections.map((c) => [c.name, c]));
	const seenPaths = new Set<string>();
	const parents = new Map<string, string>();
	for (let i = 0; i < graph.routes.length; i++) {
		validateRoute(graph.routes[i], i, collectionsByName, knownPageSlugs, seenPaths, parents, issues);
	}
	if (!seenPaths.has("/")) {
		issues.push({ code: "missing_home_route", path: "/siteGraph/routes", message: 'siteGraph must define the "/" home route' });
	}
	for (const [child, parent] of parents.entries()) {
		if (!seenPaths.has(parent)) {
			issues.push({ code: "unknown_parent_route", path: "/siteGraph/routes", message: `Route "${child}" references unknown parent "${parent}"` });
		}
	}
	detectParentCycles(parents, issues);

	if (!Array.isArray(graph.navigation)) {
		issues.push({ code: "invalid_navigation", path: "/siteGraph/navigation", message: "navigation must be an array" });
		return issues;
	}
	for (let i = 0; i < graph.navigation.length; i++) {
		const nav = graph.navigation[i];
		const nPath = `/siteGraph/navigation/${i}`;
		if (!isRecord(nav)) {
			issues.push({ code: "invalid_nav_item", path: nPath, message: "Navigation item must be an object" });
			continue;
		}
		checkUnknownKeys(nav, NAV_KEYS, nPath, issues);
		if (typeof nav.label !== "string" || nav.label.length === 0) {
			issues.push({ code: "invalid_nav_label", path: `${nPath}/label`, message: "Navigation label must be non-empty" });
		}
		if (typeof nav.path !== "string" || !seenPaths.has(nav.path)) {
			issues.push({ code: "unknown_nav_target", path: `${nPath}/path`, message: `Navigation target "${String(nav.path)}" does not exist in routes` });
		}
		if (nav.order !== undefined && !isPortableInt(nav.order)) {
			issues.push({ code: "invalid_integer", path: `${nPath}/order`, message: "Navigation order must be a portable integer" });
		}
	}
	return issues;
}

function validateOneMutation(
	id: string,
	raw: unknown,
	collectionsByName: ReadonlyMap<string, EntityCollection>,
	issues: EntityGateIssue[]
): void {
	const mPath = `/mutations/${id}`;
	if (!isRecord(raw)) {
		issues.push({ code: "invalid_mutation", path: mPath, message: "Mutation binding must be an object" });
		return;
	}
	checkUnknownKeys(raw, MUTATION_KEYS, mPath, issues);
	if (raw.kind !== "lead-form-simple") {
		issues.push({ code: "invalid_mutation_kind", path: `${mPath}/kind`, message: 'Unsupported mutation kind (expected "lead-form-simple")' });
	}
	const col = typeof raw.collection === "string" ? collectionsByName.get(raw.collection) : undefined;
	if (!col) {
		issues.push({ code: "unknown_collection", path: `${mPath}/collection`, message: `Mutation collection "${String(raw.collection)}" not found` });
		return;
	}
	if (typeof raw.endpoint !== "string" || !ROUTE_PATH_RE.test(raw.endpoint)) {
		issues.push({ code: "invalid_endpoint", path: `${mPath}/endpoint`, message: "Mutation endpoint must be a valid /path" });
	}
	if (typeof raw.submitLabel !== "string" || raw.submitLabel.length === 0) {
		issues.push({ code: "invalid_label", path: `${mPath}/submitLabel`, message: "submitLabel must be non-empty" });
	}
	if (typeof raw.successMessage !== "string" || raw.successMessage.length === 0) {
		issues.push({ code: "invalid_label", path: `${mPath}/successMessage`, message: "successMessage must be non-empty" });
	}
	const colFields = new Map(col.fields.map((f) => [f.name, f]));
	if (raw.honeypotField !== undefined) {
		if (typeof raw.honeypotField !== "string" || raw.honeypotField.length === 0) {
			issues.push({ code: "invalid_honeypot", path: `${mPath}/honeypotField`, message: "honeypotField must be non-empty" });
		} else if (colFields.has(raw.honeypotField)) {
			issues.push({ code: "honeypot_collision", path: `${mPath}/honeypotField`, message: `honeypotField "${raw.honeypotField}" collides with a collection field` });
		}
	}
	if (!Array.isArray(raw.fields) || raw.fields.length === 0) {
		issues.push({ code: "invalid_mutation_fields", path: `${mPath}/fields`, message: "Mutation fields must be a non-empty array" });
		return;
	}
	const covered = new Set<string>();
	for (let i = 0; i < raw.fields.length; i++) {
		const f = raw.fields[i];
		const fPath = `${mPath}/fields/${i}`;
		if (!isRecord(f)) {
			issues.push({ code: "invalid_mutation_field", path: fPath, message: "Mutation field must be an object" });
			continue;
		}
		checkUnknownKeys(f, MUTATION_FIELD_KEYS, fPath, issues);
		if (typeof f.name !== "string" || !colFields.has(f.name)) {
			issues.push({ code: "unknown_entity_field", path: `${fPath}/name`, message: `Field "${String(f.name)}" not found on "${col.name}"` });
		} else {
			covered.add(f.name);
		}
		if (typeof f.label !== "string" || f.label.length === 0) {
			issues.push({ code: "invalid_label", path: `${fPath}/label`, message: "Field label must be non-empty" });
		}
		if (typeof f.inputType !== "string" || !VALID_INPUT_TYPES.has(f.inputType)) {
			issues.push({ code: "invalid_input_type", path: `${fPath}/inputType`, message: "Invalid inputType" });
		}
		if (f.required !== undefined && typeof f.required !== "boolean") {
			issues.push({ code: "invalid_boolean", path: `${fPath}/required`, message: "required must be a boolean" });
		}
	}
	for (const cf of col.fields) {
		if (cf.required === true && cf.default === undefined && !covered.has(cf.name)) {
			issues.push({ code: "missing_required_field", path: `${mPath}/fields`, message: `Form for "${col.name}" must include required field "${cf.name}"` });
		}
	}
}

/** Validate ext.entity.mutations (e.g., lead-form-simple targeting leads). */
export function entityMutationIssues(mutations: unknown, model: EntityModelV3): EntityGateIssue[] {
	if (!isRecord(mutations)) return [{ code: "invalid_mutations", path: "/mutations", message: "mutations must be an object" }];
	const issues: EntityGateIssue[] = [];
	const collectionsByName = new Map(model.collections.map((c) => [c.name, c]));
	for (const [id, raw] of Object.entries(mutations)) {
		validateOneMutation(id, raw, collectionsByName, issues);
	}
	return issues;
}
