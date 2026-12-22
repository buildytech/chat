/**
 * Offline validation of additive ext.entity block bindings (ADR 0075).
 */
import { entityFingerprintV3 } from "./fingerprint.ts";
import { entityMutationIssues, siteGraphIssues } from "./site-graph.ts";
import {
	ENTITY_V3_SCHEMA_URI,
	ENTITY_V3_VERSION,
	NAME_RE,
	VALID_FIELD_TYPES,
	checkUnknownKeys,
	isPortableInt,
	isRecord,
	type BlockPropShape,
	type EntityCollection,
	type EntityField,
	type EntityFieldType,
	type EntityGateIssue,
	type EntityModelV3
} from "./types.ts";
import { entityModelV3Issues } from "./validate.ts";

const VALID_BINDING_MODES = new Set<string>(["singleton", "record", "collection"]);
const SYSTEM_ORDER_COLUMNS = new Set(["id", "created_at", "updated_at", "published_at"]);
const EXT_KEYS = new Set(["schemaVersion", "model", "fingerprint", "bindings", "siteGraph", "mutations"]);
const BINDING_KEYS = new Set(["mode", "collection", "query", "map"]);
const QUERY_KEYS = new Set(["status", "orderBy", "desc", "limit", "slugParam"]);

const MONEY_EXPR_RE = /^money\(([a-z][A-Za-z0-9]{0,39}),\s*([a-z][A-Za-z0-9]{0,39}|"[A-Z]{3}")\)$/;
const MEDIA_EXPR_RE = /^media\(([a-z][A-Za-z0-9]{0,39})\)\.(file|alt)$/;
const DATE_EXPR_RE = /^date\(([a-z][A-Za-z0-9]{0,39})\)$/;
const HREF_EXPR_RE = /^href\("([^"]*)",\s*([a-z][A-Za-z0-9]{0,39})\)$/;

function narrowFieldType(t: string): EntityFieldType {
	switch (t) {
		case "string": return "string";
		case "text": return "text";
		case "integer": return "integer";
		case "decimal": return "decimal";
		case "money": return "money";
		case "boolean": return "boolean";
		case "date": return "date";
		case "datetime": return "datetime";
		case "timestamp": return "timestamp";
		case "enum": return "enum";
		case "json": return "json";
		case "belongsTo": return "belongsTo";
		default: return "manyToMany";
	}
}

function extractField(f: Record<string, unknown>): EntityField | null {
	if (typeof f.name !== "string" || typeof f.type !== "string" || !VALID_FIELD_TYPES.has(f.type)) return null;
	const out: EntityField = { name: f.name, type: narrowFieldType(f.type) };
	if (typeof f.title === "string") out.title = f.title;
	if (typeof f.required === "boolean") out.required = f.required;
	if (typeof f.nullable === "boolean") out.nullable = f.nullable;
	if (typeof f.unique === "boolean") out.unique = f.unique;
	if (f.default !== undefined) out.default = f.default;
	if (
		f.format === "slug" || f.format === "email" || f.format === "url" ||
		f.format === "color" || f.format === "markdown" || f.format === "media" || f.format === "file"
	) out.format = f.format;
	if (typeof f.minLength === "number") out.minLength = f.minLength;
	if (typeof f.maxLength === "number") out.maxLength = f.maxLength;
	if (typeof f.minimum === "number") out.minimum = f.minimum;
	if (typeof f.maximum === "number") out.maximum = f.maximum;
	if (typeof f.precision === "number") out.precision = f.precision;
	if (typeof f.scale === "number") out.scale = f.scale;
	if (typeof f.currency === "string") out.currency = f.currency;
	if (typeof f.currencyField === "string") out.currencyField = f.currencyField;
	if (Array.isArray(f.options)) {
		out.options = f.options
			.filter((o): o is Record<string, unknown> => isRecord(o) && typeof o.value === "string")
			.map((o) => (typeof o.label === "string" ? { value: String(o.value), label: o.label } : { value: String(o.value) }));
	}
	if (isRecord(f.schema)) out.schema = f.schema;
	if (typeof f.target === "string") out.target = f.target;
	if (typeof f.foreignKey === "string") out.foreignKey = f.foreignKey;
	if (f.onDelete === "restrict" || f.onDelete === "cascade" || f.onDelete === "setNull") out.onDelete = f.onDelete;
	if (typeof f.through === "string") out.through = f.through;
	return out;
}

function extractValidatedModel(raw: Record<string, unknown>): EntityModelV3 | null {
	if (raw.version !== ENTITY_V3_VERSION || typeof raw.name !== "string" || !Array.isArray(raw.collections)) return null;
	const collections: EntityCollection[] = [];
	for (const c of raw.collections) {
		if (!isRecord(c) || typeof c.name !== "string" || (c.idStrategy !== "integer" && c.idStrategy !== "ulid") || !Array.isArray(c.fields)) {
			return null;
		}
		const fields: EntityField[] = [];
		for (const f of c.fields) {
			if (!isRecord(f)) return null;
			const parsed = extractField(f);
			if (!parsed) return null;
			fields.push(parsed);
		}
		const colObj: EntityCollection = { name: c.name, idStrategy: c.idStrategy, fields };
		if (typeof c.title === "string") colObj.title = c.title;
		if (typeof c.timestamps === "boolean") colObj.timestamps = c.timestamps;
		if (typeof c.versioned === "boolean") colObj.versioned = c.versioned;
		if (typeof c.singleton === "boolean") colObj.singleton = c.singleton;
		if (Array.isArray(c.indexes)) {
			colObj.indexes = c.indexes
				.filter((ix): ix is Record<string, unknown> => isRecord(ix) && Array.isArray(ix.fields))
				.map((ix) => {
					const idxFields = Array.isArray(ix.fields) ? ix.fields.filter((s): s is string => typeof s === "string") : [];
					return typeof ix.unique === "boolean" ? { fields: idxFields, unique: ix.unique } : { fields: idxFields };
				});
		}
		collections.push(colObj);
	}
	const out: EntityModelV3 = { version: ENTITY_V3_VERSION, name: raw.name, collections };
	if (raw.$schema === ENTITY_V3_SCHEMA_URI) out.$schema = ENTITY_V3_SCHEMA_URI;
	return out;
}

function validateSourceExpr(
	expr: string,
	col: EntityCollection,
	collectionsByName: ReadonlyMap<string, EntityCollection>,
	path: string,
	issues: EntityGateIssue[]
): void {
	const fieldsByName = new Map(col.fields.map((f) => [f.name, f]));
	if (NAME_RE.test(expr)) {
		if (!fieldsByName.has(expr)) {
			issues.push({ code: "unknown_entity_field", path, message: `Field "${expr}" not found on "${col.name}"` });
		}
		return;
	}
	const moneyMatch = MONEY_EXPR_RE.exec(expr);
	if (moneyMatch) {
		const amountField = fieldsByName.get(moneyMatch[1] ?? "");
		if (!amountField || (amountField.type !== "money" && amountField.type !== "integer")) {
			issues.push({ code: "invalid_formatter_field", path, message: `money() amount must be money or integer on "${col.name}"` });
		}
		const curArg = moneyMatch[2] ?? "";
		if (!curArg.startsWith('"')) {
			const curField = fieldsByName.get(curArg);
			if (!curField || (curField.type !== "enum" && curField.type !== "string")) {
				issues.push({ code: "invalid_formatter_field", path, message: `money() currency "${curArg}" invalid` });
			}
		}
		return;
	}
	const mediaMatch = MEDIA_EXPR_RE.exec(expr);
	if (mediaMatch) {
		const relField = fieldsByName.get(mediaMatch[1] ?? "");
		const attr = mediaMatch[2] ?? "";
		if (!relField || relField.type !== "belongsTo" || !relField.target) {
			issues.push({ code: "invalid_formatter_field", path, message: `media() field must be belongsTo on "${col.name}"` });
			return;
		}
		const targetCol = collectionsByName.get(relField.target);
		if (!targetCol || !targetCol.fields.some((f) => f.name === attr)) {
			issues.push({ code: "invalid_formatter_field", path, message: `media() target "${relField.target}" lacks "${attr}"` });
		}
		return;
	}
	const dateMatch = DATE_EXPR_RE.exec(expr);
	if (dateMatch) {
		const f = fieldsByName.get(dateMatch[1] ?? "");
		if (!f || (f.type !== "date" && f.type !== "datetime" && f.type !== "timestamp")) {
			issues.push({ code: "invalid_formatter_field", path, message: `date() field must be date/datetime/timestamp on "${col.name}"` });
		}
		return;
	}
	const hrefMatch = HREF_EXPR_RE.exec(expr);
	if (hrefMatch) {
		const f = fieldsByName.get(hrefMatch[2] ?? "");
		if (!f || f.type !== "string") {
			issues.push({ code: "invalid_formatter_field", path, message: `href() field must be string on "${col.name}"` });
		}
		return;
	}
	issues.push({ code: "invalid_binding_expr", path, message: `Unsupported binding expression "${expr}"` });
}

function validateQuery(query: unknown, col: EntityCollection, qPath: string, issues: EntityGateIssue[]): void {
	if (!isRecord(query)) {
		issues.push({ code: "invalid_query", path: qPath, message: "query must be an object" });
		return;
	}
	checkUnknownKeys(query, QUERY_KEYS, qPath, issues);
	if (query.status !== undefined && typeof query.status !== "string") {
		issues.push({ code: "invalid_query", path: `${qPath}/status`, message: "query.status must be a string" });
	}
	if (query.orderBy !== undefined) {
		const ok = typeof query.orderBy === "string" && (SYSTEM_ORDER_COLUMNS.has(query.orderBy) || col.fields.some((f) => f.name === query.orderBy));
		if (!ok) issues.push({ code: "invalid_query", path: `${qPath}/orderBy`, message: `Invalid orderBy "${String(query.orderBy)}"` });
	}
	if (query.desc !== undefined && typeof query.desc !== "boolean") {
		issues.push({ code: "invalid_query", path: `${qPath}/desc`, message: "query.desc must be a boolean" });
	}
	if (query.limit !== undefined && (!isPortableInt(query.limit) || query.limit < 1)) {
		issues.push({ code: "invalid_query", path: `${qPath}/limit`, message: "query.limit must be >= 1 portable int" });
	}
	if (query.slugParam !== undefined && (typeof query.slugParam !== "string" || query.slugParam.length === 0)) {
		issues.push({ code: "invalid_query", path: `${qPath}/slugParam`, message: "query.slugParam must be non-empty" });
	}
}

function validateTargetProp(target: string, shape: BlockPropShape, path: string, issues: EntityGateIssue[]): void {
	const arrIdx = target.indexOf("[].");
	if (arrIdx >= 0) {
		const arrName = target.slice(0, arrIdx);
		const subName = target.slice(arrIdx + 3);
		const subProps = shape.arrayProps.get(arrName);
		if (!subProps) issues.push({ code: "unknown_block_prop", path, message: `Block has no array prop "${arrName}"` });
		else if (!subProps.has(subName)) issues.push({ code: "unknown_block_prop", path, message: `Array "${arrName}" has no "${subName}"` });
		return;
	}
	if (!shape.scalarProps.has(target)) {
		issues.push({ code: "unknown_block_prop", path, message: `Block has no scalar prop "${target}"` });
	}
}

function validateOneBinding(
	blockId: string,
	rawBinding: unknown,
	collectionsByName: ReadonlyMap<string, EntityCollection>,
	resolveBlockProps: ((blockId: string) => BlockPropShape | null) | undefined,
	issues: EntityGateIssue[]
): void {
	const bPath = `/bindings/${blockId}`;
	if (!isRecord(rawBinding)) {
		issues.push({ code: "invalid_binding", path: bPath, message: "Binding must be an object" });
		return;
	}
	checkUnknownKeys(rawBinding, BINDING_KEYS, bPath, issues);
	if (typeof rawBinding.mode !== "string" || !VALID_BINDING_MODES.has(rawBinding.mode)) {
		issues.push({ code: "invalid_binding_mode", path: `${bPath}/mode`, message: 'mode must be "singleton", "record", or "collection"' });
	}
	const col = typeof rawBinding.collection === "string" ? collectionsByName.get(rawBinding.collection) : undefined;
	if (!col) {
		issues.push({ code: "unknown_collection", path: `${bPath}/collection`, message: `Unknown collection "${String(rawBinding.collection)}"` });
		return;
	}
	if (rawBinding.query !== undefined) validateQuery(rawBinding.query, col, `${bPath}/query`, issues);
	const blockShape = resolveBlockProps ? resolveBlockProps(blockId) : undefined;
	if (resolveBlockProps && blockShape === null) {
		issues.push({ code: "unknown_block", path: bPath, message: `Block "${blockId}" does not exist on page` });
		return;
	}
	if (!isRecord(rawBinding.map) || Object.keys(rawBinding.map).length === 0) {
		issues.push({ code: "invalid_map", path: `${bPath}/map`, message: "binding.map must be a non-empty object" });
		return;
	}
	for (const [targetProp, sourceExpr] of Object.entries(rawBinding.map)) {
		const mPath = `${bPath}/map/${targetProp}`;
		if (typeof sourceExpr !== "string" || sourceExpr.length === 0) {
			issues.push({ code: "invalid_binding_expr", path: mPath, message: "Source expression must be non-empty" });
			continue;
		}
		if (blockShape) validateTargetProp(targetProp, blockShape, mPath, issues);
		validateSourceExpr(sourceExpr, col, collectionsByName, mPath, issues);
	}
}

export function entityExtensionIssues(
	ext: unknown,
	resolveBlockProps?: (blockId: string) => BlockPropShape | null
): EntityGateIssue[] {
	if (!isRecord(ext)) return [{ code: "invalid_type", path: "", message: "ext.entity must be an object" }];
	const issues: EntityGateIssue[] = [];
	checkUnknownKeys(ext, EXT_KEYS, "", issues);
	if (ext.schemaVersion !== 1) {
		issues.push({ code: "invalid_schema_version", path: "/schemaVersion", message: "ext.entity schemaVersion must be 1" });
	}
	const modelIssues = entityModelV3Issues(ext.model);
	for (const mi of modelIssues) issues.push({ code: mi.code, path: `/model${mi.path}`, message: mi.message });
	const model = modelIssues.length === 0 && isRecord(ext.model) ? extractValidatedModel(ext.model) : null;

	if (ext.fingerprint !== undefined) {
		if (typeof ext.fingerprint !== "string" || !/^3:[0-9a-f]{64}$/.test(ext.fingerprint)) {
			issues.push({ code: "invalid_fingerprint", path: "/fingerprint", message: "fingerprint must match ^3:[0-9a-f]{64}$" });
		} else if (model) {
			const expected = entityFingerprintV3(model);
			if (ext.fingerprint !== expected) {
				issues.push({ code: "fingerprint_mismatch", path: "/fingerprint", message: `Expected ${expected}, got ${ext.fingerprint}` });
			}
		}
	}
	if (!isRecord(ext.bindings)) {
		issues.push({ code: "invalid_bindings", path: "/bindings", message: "bindings must be an object" });
		return issues;
	}
	if (!model) return issues;
	const collectionsByName = new Map(model.collections.map((c) => [c.name, c]));
	for (const [blockId, rawBinding] of Object.entries(ext.bindings)) {
		validateOneBinding(blockId, rawBinding, collectionsByName, resolveBlockProps, issues);
	}
	if (ext.siteGraph !== undefined && model) issues.push(...siteGraphIssues(ext.siteGraph, model));
	if (ext.mutations !== undefined && model) issues.push(...entityMutationIssues(ext.mutations, model));
	return issues;
}
