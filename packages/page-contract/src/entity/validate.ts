/**
 * Offline Entity v3 model validator (urn:smarty-cab:entity:3, portable bounds, and semantic checks).
 */
import {
	ENTITY_V3_SCHEMA_URI,
	ENTITY_V3_VERSION,
	FORMAT_ALLOWED_TYPES,
	ISO_CURRENCY_RE,
	NAME_RE,
	VALID_FIELD_TYPES,
	checkUnknownKeys,
	isPortableInt,
	isRecord,
	type EntityGateIssue
} from "./types.ts";

const RESERVED_GLOBAL = new Set(["constructor", "prototype"]);
const RESERVED_FIELDS = new Set(["constructor", "prototype", "id", "createdat", "updatedat", "version"]);
const VALID_ID_STRATEGIES = new Set<string>(["integer", "ulid"]);
const VALID_ON_DELETE = new Set<string>(["restrict", "cascade", "setNull"]);
const TOP_KEYS = new Set(["$schema", "version", "name", "collections"]);
const COLLECTION_KEYS = new Set(["name", "title", "idStrategy", "timestamps", "versioned", "singleton", "fields", "indexes"]);
const INDEX_KEYS = new Set(["fields", "unique"]);

const TYPE_EXTRA_KEYS: Record<string, readonly string[]> = {
	string: ["format", "minLength", "maxLength"],
	text: ["format", "minLength", "maxLength"],
	decimal: ["precision", "scale"],
	integer: ["minimum", "maximum"],
	money: ["minimum", "maximum", "currency", "currencyField"],
	enum: ["options"],
	json: ["schema"],
	belongsTo: ["target", "foreignKey", "onDelete"],
	manyToMany: ["target", "through"]
};

function allowedFieldKeys(type: string): ReadonlySet<string> {
	const keys = new Set(["name", "title", "type", "required"]);
	if (type !== "manyToMany") { keys.add("nullable"); keys.add("unique"); }
	if (type !== "belongsTo" && type !== "manyToMany") keys.add("default");
	for (const k of TYPE_EXTRA_KEYS[type] ?? []) keys.add(k);
	return keys;
}

function validateNumericField(f: Record<string, unknown>, fPath: string, issues: EntityGateIssue[]): void {
	if (f.type === "integer" || f.type === "money") {
		if (f.minimum !== undefined && !isPortableInt(f.minimum)) issues.push({ code: "invalid_integer", path: `${fPath}/minimum`, message: "minimum must be a portable integer" });
		if (f.maximum !== undefined && !isPortableInt(f.maximum)) issues.push({ code: "invalid_integer", path: `${fPath}/maximum`, message: "maximum must be a portable integer" });
		if (isPortableInt(f.minimum) && isPortableInt(f.maximum) && f.minimum > f.maximum) issues.push({ code: "invalid_bounds", path: fPath, message: "minimum cannot exceed maximum" });
		if (f.default !== undefined && f.default !== null && !isPortableInt(f.default)) issues.push({ code: "invalid_default", path: `${fPath}/default`, message: `Default for ${String(f.type)} must be a portable integer` });
	}
	if (f.type === "decimal") {
		if (!isPortableInt(f.precision) || f.precision < 1 || f.precision > 38) issues.push({ code: "invalid_decimal", path: `${fPath}/precision`, message: "decimal precision must be 1..38" });
		if (!isPortableInt(f.scale) || f.scale < 0 || f.scale > 38) issues.push({ code: "invalid_decimal", path: `${fPath}/scale`, message: "decimal scale must be 0..38" });
		if (isPortableInt(f.precision) && isPortableInt(f.scale) && f.scale > f.precision) issues.push({ code: "invalid_decimal", path: fPath, message: "decimal scale cannot exceed precision" });
	}
	if (f.type === "money") {
		const hasCur = f.currency !== undefined;
		if (hasCur === (f.currencyField !== undefined)) issues.push({ code: "invalid_money_currency", path: fPath, message: "money must declare exactly one of currency or currencyField" });
		if (hasCur && (typeof f.currency !== "string" || !ISO_CURRENCY_RE.test(f.currency))) issues.push({ code: "invalid_money_currency", path: `${fPath}/currency`, message: "currency must be a 3-letter ISO 4217 code" });
	}
}

function validateEnumAndRelations(
	f: Record<string, unknown>,
	fPath: string,
	targets: ReadonlySet<string>,
	tableNames: Set<string>,
	usedFieldNames: Set<string>,
	issues: EntityGateIssue[]
): void {
	if (f.type === "enum") {
		if (!Array.isArray(f.options) || f.options.length === 0) {
			issues.push({ code: "invalid_enum", path: `${fPath}/options`, message: "enum requires non-empty options" });
		} else {
			const vals = new Set<string>();
			for (let oi = 0; oi < f.options.length; oi++) {
				const opt = f.options[oi];
				const oPath = `${fPath}/options/${oi}`;
				if (!isRecord(opt) || typeof opt.value !== "string" || opt.value.length === 0 || opt.value.includes("\0")) {
					issues.push({ code: "invalid_enum_option", path: oPath, message: "enum option must have a non-empty value" });
					continue;
				}
				for (const ok of Object.keys(opt)) {
					if (ok !== "value" && ok !== "label") issues.push({ code: "unknown_property", path: `${oPath}/${ok}`, message: `Unknown enum option property "${ok}"` });
				}
				if (vals.has(opt.value)) issues.push({ code: "duplicate_enum_option", path: oPath, message: `Duplicate enum option "${opt.value}"` });
				vals.add(opt.value);
			}
		}
	}
	if (f.type === "belongsTo") {
		if (typeof f.target !== "string" || !targets.has(f.target)) issues.push({ code: "unknown_target", path: `${fPath}/target`, message: `belongsTo target "${String(f.target)}" does not exist` });
		if (typeof f.foreignKey !== "string" || !NAME_RE.test(f.foreignKey)) issues.push({ code: "invalid_foreign_key", path: `${fPath}/foreignKey`, message: "belongsTo requires a valid foreignKey" });
		else if (usedFieldNames.has(f.foreignKey.toLowerCase())) issues.push({ code: "duplicate_field", path: `${fPath}/foreignKey`, message: `foreignKey "${f.foreignKey}" collides` });
		else usedFieldNames.add(f.foreignKey.toLowerCase());
		if (typeof f.onDelete !== "string" || !VALID_ON_DELETE.has(f.onDelete)) issues.push({ code: "invalid_on_delete", path: `${fPath}/onDelete`, message: 'onDelete must be "restrict", "cascade", or "setNull"' });
		else if (f.onDelete === "setNull" && f.nullable !== true) issues.push({ code: "invalid_on_delete", path: `${fPath}/onDelete`, message: 'onDelete "setNull" requires nullable: true' });
	}
	if (f.type === "manyToMany") {
		if (typeof f.target !== "string" || !targets.has(f.target)) issues.push({ code: "unknown_target", path: `${fPath}/target`, message: `manyToMany target "${String(f.target)}" does not exist` });
		if (typeof f.through !== "string" || !NAME_RE.test(f.through)) issues.push({ code: "invalid_through", path: `${fPath}/through`, message: "manyToMany requires a valid through table" });
		else if (tableNames.has(f.through.toLowerCase())) issues.push({ code: "duplicate_collection", path: `${fPath}/through`, message: `through table "${f.through}" collides` });
		else tableNames.add(f.through.toLowerCase());
	}
}

function validateField(
	f: unknown,
	fPath: string,
	targets: ReadonlySet<string>,
	tableNames: Set<string>,
	usedFieldNames: Set<string>,
	fieldsByName: Map<string, Record<string, unknown>>,
	issues: EntityGateIssue[]
): void {
	if (!isRecord(f)) { issues.push({ code: "invalid_field", path: fPath, message: "Field must be an object" }); return; }
	if (typeof f.name !== "string" || !NAME_RE.test(f.name)) issues.push({ code: "invalid_name", path: `${fPath}/name`, message: "Field name invalid" });
	else if (usedFieldNames.has(f.name.toLowerCase())) issues.push({ code: "duplicate_field", path: `${fPath}/name`, message: `Duplicate or reserved field "${f.name}"` });
	else { usedFieldNames.add(f.name.toLowerCase()); fieldsByName.set(f.name, f); }
	if (typeof f.type !== "string" || !VALID_FIELD_TYPES.has(f.type)) {
		issues.push({ code: "invalid_field_type", path: `${fPath}/type`, message: `Unknown field type "${String(f.type)}"` });
		return;
	}
	checkUnknownKeys(f, allowedFieldKeys(f.type), fPath, issues);
	if (f.title !== undefined && (typeof f.title !== "string" || f.title.length === 0)) issues.push({ code: "invalid_title", path: `${fPath}/title`, message: "Field title must be non-empty" });
	for (const bKey of ["required", "nullable", "unique"]) {
		if (f[bKey] !== undefined && typeof f[bKey] !== "boolean") issues.push({ code: "invalid_boolean", path: `${fPath}/${bKey}`, message: `${bKey} must be a boolean` });
	}
	if (f.required === true && f.default !== undefined) issues.push({ code: "required_with_default", path: fPath, message: "A required field cannot declare a default" });
	if (f.format !== undefined) {
		const allowedFor = typeof f.format === "string" ? FORMAT_ALLOWED_TYPES.get(f.format) : undefined;
		if (!allowedFor || !allowedFor.has(f.type)) issues.push({ code: "invalid_format", path: `${fPath}/format`, message: `Format "${String(f.format)}" invalid for "${f.type}"` });
	}
	if (f.minLength !== undefined && (!isPortableInt(f.minLength) || f.minLength < 0)) issues.push({ code: "invalid_integer", path: `${fPath}/minLength`, message: "minLength must be >= 0 portable int" });
	if (f.maxLength !== undefined && (!isPortableInt(f.maxLength) || f.maxLength < 1)) issues.push({ code: "invalid_integer", path: `${fPath}/maxLength`, message: "maxLength must be >= 1 portable int" });
	if (isPortableInt(f.minLength) && isPortableInt(f.maxLength) && f.minLength > f.maxLength) issues.push({ code: "invalid_bounds", path: fPath, message: "minLength cannot exceed maxLength" });
	validateNumericField(f, fPath, issues);
	validateEnumAndRelations(f, fPath, targets, tableNames, usedFieldNames, issues);
}

function validateIndexes(
	col: Record<string, unknown>,
	cPath: string,
	fieldsByName: ReadonlyMap<string, Record<string, unknown>>,
	issues: EntityGateIssue[]
): void {
	if (col.indexes === undefined) return;
	if (!Array.isArray(col.indexes)) { issues.push({ code: "invalid_indexes", path: `${cPath}/indexes`, message: "indexes must be an array" }); return; }
	const seenIdx = new Set<string>();
	for (let ii = 0; ii < col.indexes.length; ii++) {
		const idx = col.indexes[ii];
		const iPath = `${cPath}/indexes/${ii}`;
		if (!isRecord(idx)) { issues.push({ code: "invalid_index", path: iPath, message: "Index must be an object" }); continue; }
		checkUnknownKeys(idx, INDEX_KEYS, iPath, issues);
		if (!Array.isArray(idx.fields) || idx.fields.length === 0 || idx.fields.length > 32) {
			issues.push({ code: "invalid_index_fields", path: `${iPath}/fields`, message: "Index fields must have 1..32 items" });
			continue;
		}
		const keyParts: string[] = [];
		const localSet = new Set<string>();
		for (const fname of idx.fields) {
			if (typeof fname !== "string" || !fieldsByName.has(fname)) issues.push({ code: "unknown_index_field", path: `${iPath}/fields`, message: `Unknown index field "${String(fname)}"` });
			else {
				if (localSet.has(fname)) issues.push({ code: "duplicate_index_field", path: `${iPath}/fields`, message: `Duplicate index field "${fname}"` });
				localSet.add(fname);
				keyParts.push(fname);
			}
		}
		const idxKey = keyParts.join(",");
		if (seenIdx.has(idxKey)) issues.push({ code: "duplicate_index", path: iPath, message: `Duplicate index [${idxKey}]` });
		seenIdx.add(idxKey);
	}
}

/** Validate an Entity v3 model offline against vendored urn:smarty-cab:entity:3 rules and portable bounds. */
export function entityModelV3Issues(input: unknown): EntityGateIssue[] {
	const issues: EntityGateIssue[] = [];
	if (!isRecord(input)) return [{ code: "invalid_type", path: "", message: "Entity model must be a JSON object" }];
	checkUnknownKeys(input, TOP_KEYS, "", issues);
	if (input.$schema !== undefined && input.$schema !== ENTITY_V3_SCHEMA_URI) issues.push({ code: "invalid_schema_uri", path: "/$schema", message: `$schema must be "${ENTITY_V3_SCHEMA_URI}"` });
	if (input.version !== ENTITY_V3_VERSION) issues.push({ code: "invalid_version", path: "/version", message: "version must be 3" });
	if (typeof input.name !== "string" || !NAME_RE.test(input.name)) issues.push({ code: "invalid_name", path: "/name", message: "name invalid" });
	if (!Array.isArray(input.collections) || input.collections.length === 0) {
		issues.push({ code: "invalid_collections", path: "/collections", message: "collections must be a non-empty array" });
		return issues;
	}

	const tableNames = new Set<string>(RESERVED_GLOBAL);
	const targets = new Set<string>();
	const parsed: Array<{ idx: number; obj: Record<string, unknown> }> = [];
	for (let ci = 0; ci < input.collections.length; ci++) {
		const col = input.collections[ci];
		const cPath = `/collections/${ci}`;
		if (!isRecord(col)) { issues.push({ code: "invalid_collection", path: cPath, message: "Collection must be an object" }); continue; }
		checkUnknownKeys(col, COLLECTION_KEYS, cPath, issues);
		if (typeof col.name !== "string" || !NAME_RE.test(col.name)) issues.push({ code: "invalid_name", path: `${cPath}/name`, message: "Collection name invalid" });
		else if (tableNames.has(col.name.toLowerCase())) issues.push({ code: "duplicate_collection", path: `${cPath}/name`, message: `Duplicate or reserved table "${col.name}"` });
		else { tableNames.add(col.name.toLowerCase()); targets.add(col.name); }
		if (col.title !== undefined && (typeof col.title !== "string" || col.title.length === 0)) issues.push({ code: "invalid_title", path: `${cPath}/title`, message: "title must be non-empty" });
		if (typeof col.idStrategy !== "string" || !VALID_ID_STRATEGIES.has(col.idStrategy)) issues.push({ code: "invalid_id_strategy", path: `${cPath}/idStrategy`, message: 'idStrategy must be "integer" or "ulid"' });
		for (const flag of ["timestamps", "versioned", "singleton"]) {
			if (col[flag] !== undefined && typeof col[flag] !== "boolean") issues.push({ code: "invalid_boolean", path: `${cPath}/${flag}`, message: `${flag} must be a boolean` });
		}
		if (!Array.isArray(col.fields) || col.fields.length === 0) { issues.push({ code: "invalid_fields", path: `${cPath}/fields`, message: "fields must be a non-empty array" }); continue; }
		parsed.push({ idx: ci, obj: col });
	}

	for (const { idx: ci, obj: col } of parsed) {
		const cPath = `/collections/${ci}`;
		const fieldsArr = Array.isArray(col.fields) ? col.fields : [];
		const usedFieldNames = new Set<string>(RESERVED_FIELDS);
		const fieldsByName = new Map<string, Record<string, unknown>>();
		for (let fi = 0; fi < fieldsArr.length; fi++) validateField(fieldsArr[fi], `${cPath}/fields/${fi}`, targets, tableNames, usedFieldNames, fieldsByName, issues);
		for (let fi = 0; fi < fieldsArr.length; fi++) {
			const f = fieldsArr[fi];
			if (!isRecord(f) || f.type !== "money" || typeof f.currencyField !== "string") continue;
			const cur = fieldsByName.get(f.currencyField);
			if (!cur || (cur.type !== "enum" && cur.type !== "string")) issues.push({ code: "invalid_currency_field", path: `${cPath}/fields/${fi}/currencyField`, message: `Invalid currencyField "${f.currencyField}"` });
		}
		validateIndexes(col, cPath, fieldsByName, issues);
	}
	return issues;
}
