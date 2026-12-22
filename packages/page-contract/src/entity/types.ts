/**
 * Entity v3 contract types and constants (ADR 0075).
 * Vendored from smarty-cab/entity (urn:smarty-cab:entity:3) and aligned 1:1 with fastygo/laravel-starter.
 */
import fieldTypesData from "../../entity/field-types.json" with { type: "json" };

export const ENTITY_V3_SCHEMA_URI = "urn:smarty-cab:entity:3" as const;
export const ENTITY_V3_VERSION = 3 as const;
export const ENTITY_PORTABLE_INT_MIN = -9007199254740991;
export const ENTITY_PORTABLE_INT_MAX = 9007199254740991;

export type EntityIdStrategy = "integer" | "ulid";
export type EntityOnDelete = "restrict" | "cascade" | "setNull";
export type EntityFieldType =
	| "string"
	| "text"
	| "integer"
	| "decimal"
	| "money"
	| "boolean"
	| "date"
	| "datetime"
	| "timestamp"
	| "enum"
	| "json"
	| "belongsTo"
	| "manyToMany";
export type EntityFieldFormat = "slug" | "email" | "url" | "color" | "markdown" | "media" | "file";

export type EntityEnumOption = { value: string; label?: string };
export type EntityIndex = { fields: string[]; unique?: boolean };

export type EntityField = {
	name: string;
	title?: string;
	type: EntityFieldType;
	required?: boolean;
	nullable?: boolean;
	unique?: boolean;
	default?: unknown;
	format?: EntityFieldFormat;
	minLength?: number;
	maxLength?: number;
	minimum?: number;
	maximum?: number;
	precision?: number;
	scale?: number;
	currency?: string;
	currencyField?: string;
	options?: EntityEnumOption[];
	schema?: Record<string, unknown>;
	target?: string;
	foreignKey?: string;
	onDelete?: EntityOnDelete;
	through?: string;
};

export type EntityCollection = {
	name: string;
	title?: string;
	idStrategy: EntityIdStrategy;
	timestamps?: boolean;
	versioned?: boolean;
	singleton?: boolean;
	fields: EntityField[];
	indexes?: EntityIndex[];
};

export type EntityModelV3 = {
	$schema?: typeof ENTITY_V3_SCHEMA_URI;
	version: typeof ENTITY_V3_VERSION;
	name: string;
	collections: EntityCollection[];
};

export type EntityBindingMode = "singleton" | "record" | "collection";
export type EntityFormatterName = "money" | "media" | "date" | "href";

/** 1:1 with fastygo/laravel-starter internal/entity/store.go ListParams plus route slug param. */
export type EntityListQuery = {
	status?: string;
	orderBy?: string;
	desc?: boolean;
	limit?: number;
	slugParam?: string;
};

export type EntityBlockBinding = {
	mode: EntityBindingMode;
	collection: string;
	query?: EntityListQuery;
	map: Record<string, string>;
};

export type SiteRouteKind = "static" | "collection-list" | "collection-detail";

export type SiteRoute = {
	path: string;
	pageSlug: string;
	title: string;
	kind: SiteRouteKind;
	collection?: string;
	slugParam?: string;
	parentPath?: string;
};

export type SiteNavItem = {
	label: string;
	path: string;
	order?: number;
};

export type SiteGraphV1 = {
	schemaVersion: 1;
	homePath: string;
	routes: SiteRoute[];
	navigation: SiteNavItem[];
};

export type EntityMutationInputType = "text" | "email" | "tel" | "textarea";

export type EntityMutationField = {
	name: string;
	label: string;
	inputType: EntityMutationInputType;
	required?: boolean;
};

export type EntityMutationBinding = {
	kind: "lead-form-simple";
	collection: string;
	endpoint: string;
	honeypotField?: string;
	submitLabel: string;
	successMessage: string;
	fields: EntityMutationField[];
};

export type EntityProjectExtension = {
	schemaVersion: 1;
	model: EntityModelV3;
	fingerprint?: string;
	bindings: Record<string, EntityBlockBinding>;
	siteGraph?: SiteGraphV1;
	mutations?: Record<string, EntityMutationBinding>;
};

export type EntityGateIssue = {
	code: string;
	path: string;
	message: string;
};

export type BlockPropShape = {
	scalarProps: ReadonlySet<string>;
	arrayProps: ReadonlyMap<string, ReadonlySet<string>>;
};

export const NAME_RE = /^[a-z][A-Za-z0-9]{0,39}$/;
export const ISO_CURRENCY_RE = /^[A-Z]{3}$/;
export const VALID_FIELD_TYPES = new Set<string>(Object.keys(fieldTypesData.types));
export const FORMAT_ALLOWED_TYPES = new Map<string, ReadonlySet<string>>(
	Object.entries(fieldTypesData.formats).map(([fmt, def]) => [fmt, new Set<string>(def.types)])
);

export function isRecord(v: unknown): v is Record<string, unknown> {
	return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function isPortableInt(v: unknown): v is number {
	return (
		typeof v === "number" &&
		Number.isInteger(v) &&
		!Object.is(v, -0) &&
		v >= ENTITY_PORTABLE_INT_MIN &&
		v <= ENTITY_PORTABLE_INT_MAX
	);
}

export function checkUnknownKeys(
	obj: Record<string, unknown>,
	allowed: ReadonlySet<string>,
	basePath: string,
	issues: EntityGateIssue[]
): void {
	for (const key of Object.keys(obj)) {
		if (!allowed.has(key)) {
			issues.push({ code: "unknown_property", path: `${basePath}/${key}`, message: `Unknown property "${key}"` });
		}
	}
}
