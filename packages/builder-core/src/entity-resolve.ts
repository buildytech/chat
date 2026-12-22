/**
 * Declarative Entity v3 block-binding resolver and read-only Inspector summary (ADR 0075, Phase 1).
 * Pure, deterministic, browser-safe + Node-safe. Unmapped props or empty collections cleanly fall back
 * to the block's static props so preview and render probes never break.
 */
import type { BlockV2, PageV2, PropValueV2 } from "@buildytech/page-contract";
import type {
	EntityBindingMode,
	EntityBlockBinding,
	EntityCollection,
	EntityFormatterName,
	EntityListQuery,
	EntityProjectExtension
} from "@buildytech/page-contract/entity";
import { minorDigits } from "./catalog/money.ts";

export type EntityRecord = Readonly<Record<string, unknown>>;
export type EntitySeedData = Readonly<Record<string, readonly EntityRecord[]>>;

export type EntityResolveOptions = {
	locale?: string;
	mediaBasePath?: string;
	slugValues?: Readonly<Record<string, string>>;
};

export type EntityBindingMappingSummary = {
	target: string;
	source: string;
	formatter: EntityFormatterName | null;
};

export type EntityBindingSummary = {
	blockId: string;
	mode: EntityBindingMode;
	collection: string;
	querySummary: string | null;
	mappings: EntityBindingMappingSummary[];
};

const MONEY_EXPR_RE = /^money\(([a-z][A-Za-z0-9]{0,39}),\s*([a-z][A-Za-z0-9]{0,39}|"[A-Z]{3}")\)$/;
const MEDIA_EXPR_RE = /^media\(([a-z][A-Za-z0-9]{0,39})\)\.(file|alt)$/;
const DATE_EXPR_RE = /^date\(([a-z][A-Za-z0-9]{0,39})\)$/;
const HREF_EXPR_RE = /^href\("([^"]*)",\s*([a-z][A-Za-z0-9]{0,39})\)$/;

function isRecord(v: unknown): v is Record<string, unknown> {
	return typeof v === "object" && v !== null && !Array.isArray(v);
}

function snakeToCamel(name: string): string {
	return name.replace(/_([a-z])/g, (_, ch: string) => ch.toUpperCase());
}

function readField(rec: EntityRecord, path: string): unknown {
	const parts = path.split(".");
	let cur: unknown = rec;
	for (const part of parts) {
		if (!isRecord(cur)) return undefined;
		cur = cur[part] !== undefined ? cur[part] : cur[snakeToCamel(part)];
	}
	return cur;
}

/** Format minor-unit integer money identically to fastygo/laravel-starter web.Funcs["money"]. */
export function formatEntityMoney(minor: number, currency: string): string {
	const cur = currency || "USD";
	const digits = minorDigits(cur);
	return `${(minor / 10 ** digits).toFixed(digits)} ${cur}`;
}

/** Format ISO date/datetime/timestamp deterministically without host timezone drift. */
export function formatEntityDate(raw: string, locale?: string): string {
	const trimmed = raw.trim();
	const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
	if (!m) return trimmed;
	if (!locale || locale === "iso") return `${m[1]}-${m[2]}-${m[3]}`;
	const d = new Date(`${m[1]}-${m[2]}-${m[3]}T00:00:00Z`);
	if (Number.isNaN(d.getTime())) return `${m[1]}-${m[2]}-${m[3]}`;
	return new Intl.DateTimeFormat(locale, { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" }).format(d);
}

function compareValues(a: unknown, b: unknown): number {
	if (a === b) return 0;
	if (a === undefined || a === null) return 1;
	if (b === undefined || b === null) return -1;
	if (typeof a === "number" && typeof b === "number") return a - b;
	return String(a).localeCompare(String(b), "en");
}

/** Deterministically filter, sort, and slice records according to EntityListQuery. */
export function queryEntityRecords(
	records: readonly EntityRecord[],
	query?: EntityListQuery,
	slugValues?: Readonly<Record<string, string>>
): EntityRecord[] {
	let list = records.slice();
	if (query?.status !== undefined) {
		list = list.filter((rec) => rec.status === query.status);
	}
	if (query?.slugParam && slugValues && slugValues[query.slugParam] !== undefined) {
		const wanted = slugValues[query.slugParam];
		list = list.filter((rec) => rec.slug === wanted);
	}
	if (query?.orderBy) {
		const key = query.orderBy;
		const dir = query.desc ? -1 : 1;
		list = list
			.map((rec, index) => ({ rec, index }))
			.sort((x, y) => {
				const cmp = compareValues(readField(x.rec, key), readField(y.rec, key));
				if (cmp !== 0) return cmp * dir;
				const idCmp = compareValues(x.rec.id, y.rec.id);
				return idCmp !== 0 ? idCmp : x.index - y.index;
			})
			.map((entry) => entry.rec);
	}
	if (query?.limit !== undefined && query.limit > 0) {
		list = list.slice(0, query.limit);
	}
	return list;
}

function resolveMediaExpr(
	relName: string,
	attr: string,
	record: EntityRecord,
	col: EntityCollection,
	seed: EntitySeedData,
	mediaBasePath: string
): string | undefined {
	const field = col.fields.find((f) => f.name === relName);
	if (!field || field.type !== "belongsTo" || !field.target) return undefined;
	const refId = record[relName] ?? (field.foreignKey ? record[field.foreignKey] : undefined);
	if (refId === undefined || refId === null) return undefined;
	const targetRows = seed[field.target] ?? [];
	const targetRec = targetRows.find((r) => String(r.id) === String(refId));
	if (!targetRec) return undefined;
	const raw = targetRec[attr];
	if (typeof raw !== "string") return undefined;
	if (attr !== "file" || raw.length === 0) return raw;
	if (raw.startsWith("https://") || raw.startsWith("http://") || raw.startsWith("/")) return raw;
	return mediaBasePath.replace(/\/+$/, "") + "/" + raw.replace(/^\/+/, "");
}

function evaluateExpr(
	expr: string,
	record: EntityRecord,
	col: EntityCollection,
	seed: EntitySeedData,
	opts?: EntityResolveOptions
): string | undefined {
	const moneyMatch = MONEY_EXPR_RE.exec(expr);
	if (moneyMatch) {
		const amount = readField(record, moneyMatch[1] ?? "");
		const curArg = moneyMatch[2] ?? "";
		const cur = curArg.startsWith('"') ? curArg.slice(1, -1) : String(readField(record, curArg) ?? "USD");
		return typeof amount === "number" ? formatEntityMoney(amount, cur) : undefined;
	}
	const mediaMatch = MEDIA_EXPR_RE.exec(expr);
	if (mediaMatch) {
		return resolveMediaExpr(
			mediaMatch[1] ?? "",
			mediaMatch[2] ?? "",
			record,
			col,
			seed,
			opts?.mediaBasePath ?? "/static/media"
		);
	}
	const dateMatch = DATE_EXPR_RE.exec(expr);
	if (dateMatch) {
		const raw = readField(record, dateMatch[1] ?? "");
		return typeof raw === "string" && raw.length > 0 ? formatEntityDate(raw, opts?.locale) : undefined;
	}
	const hrefMatch = HREF_EXPR_RE.exec(expr);
	if (hrefMatch) {
		const slug = readField(record, hrefMatch[2] ?? "");
		return typeof slug === "string" && slug.length > 0 ? `${hrefMatch[1] ?? ""}${slug}` : undefined;
	}
	const direct = readField(record, expr);
	if (typeof direct === "string") return direct;
	if (typeof direct === "number" || typeof direct === "boolean") return String(direct);
	return undefined;
}

function applyCollectionBinding(
	baseProps: Record<string, PropValueV2>,
	binding: EntityBlockBinding,
	records: readonly EntityRecord[],
	col: EntityCollection,
	seed: EntitySeedData,
	opts?: EntityResolveOptions
): Record<string, PropValueV2> {
	const next: Record<string, PropValueV2> = structuredClone(baseProps);
	const arrayGroups = new Map<string, Array<[string, string]>>();
	for (const [target, expr] of Object.entries(binding.map)) {
		const arrIdx = target.indexOf("[].");
		if (arrIdx >= 0) {
			const arrName = target.slice(0, arrIdx);
			const subName = target.slice(arrIdx + 3);
			const list = arrayGroups.get(arrName) ?? [];
			list.push([subName, expr]);
			arrayGroups.set(arrName, list);
		} else if (records[0]) {
			const val = evaluateExpr(expr, records[0], col, seed, opts);
			if (val !== undefined && val.length > 0) next[target] = val;
		}
	}
	for (const [arrName, pairs] of arrayGroups.entries()) {
		const rows: Array<Record<string, PropValueV2>> = [];
		for (let i = 0; i < records.length; i++) {
			const rec = records[i]!;
			const row: Record<string, PropValueV2> = { id: String(rec.id ?? `row-${i + 1}`) };
			for (const [subName, expr] of pairs) {
				const val = evaluateExpr(expr, rec, col, seed, opts);
				if (val !== undefined) row[subName] = val;
			}
			rows.push(row);
		}
		if (rows.length > 0) next[arrName] = rows;
	}
	return next;
}

/** Resolve one block's props from Entity seed data, falling back cleanly to static block.props when empty/unmapped. */
export function resolveBlockEntityProps(
	block: BlockV2,
	ext: EntityProjectExtension,
	seed: EntitySeedData,
	opts?: EntityResolveOptions
): BlockV2 {
	const binding = ext.bindings[block.id];
	if (!binding) return block;
	const col = ext.model.collections.find((c) => c.name === binding.collection);
	if (!col) return block;
	const records = queryEntityRecords(seed[col.name] ?? [], binding.query, opts?.slugValues);
	if (records.length === 0) return block;

	const baseProps: Record<string, PropValueV2> = block.props ? structuredClone(block.props) : {};
	if (binding.mode === "collection") {
		return { ...block, props: applyCollectionBinding(baseProps, binding, records, col, seed, opts) };
	}
	const primary = records[0]!;
	for (const [target, expr] of Object.entries(binding.map)) {
		if (target.includes("[].")) continue;
		const val = evaluateExpr(expr, primary, col, seed, opts);
		if (val !== undefined && val.length > 0) baseProps[target] = val;
	}
	return { ...block, props: baseProps };
}

/** Resolve all bound blocks of a PageV2 document against Entity seed data. */
export function resolvePageEntityBindings(
	page: PageV2,
	ext: EntityProjectExtension | undefined,
	seed: EntitySeedData,
	opts?: EntityResolveOptions
): PageV2 {
	if (!ext) return page;
	const resolveOpts: EntityResolveOptions = { locale: opts?.locale ?? page.locale, ...opts };
	return {
		...page,
		blocks: page.blocks.map((block) => resolveBlockEntityProps(block, ext, seed, resolveOpts))
	};
}

function detectFormatter(expr: string): EntityFormatterName | null {
	if (MONEY_EXPR_RE.test(expr)) return "money";
	if (MEDIA_EXPR_RE.test(expr)) return "media";
	if (DATE_EXPR_RE.test(expr)) return "date";
	if (HREF_EXPR_RE.test(expr)) return "href";
	return null;
}

function formatQuerySummary(q: unknown): string | null {
	if (!isRecord(q)) return null;
	const parts: string[] = [];
	if (typeof q.status === "string" && q.status) parts.push(`status=${q.status}`);
	if (typeof q.slugParam === "string" && q.slugParam) parts.push(`slug=:${q.slugParam}`);
	if (typeof q.orderBy === "string" && q.orderBy) parts.push(`order=${q.orderBy}${q.desc ? " desc" : ""}`);
	if (typeof q.limit === "number") parts.push(`limit=${q.limit}`);
	return parts.length > 0 ? parts.join(" · ") : null;
}

/** Safe read-only binding summary for Inspector UI (returns null when no binding exists for blockId). */
export function summarizeBlockEntityBinding(extEntity: unknown, blockId: string): EntityBindingSummary | null {
	if (!isRecord(extEntity) || !isRecord(extEntity.bindings)) return null;
	const raw = extEntity.bindings[blockId];
	if (!isRecord(raw) || typeof raw.collection !== "string" || !isRecord(raw.map)) return null;
	const mode: EntityBindingMode | null =
		raw.mode === "singleton" || raw.mode === "record" || raw.mode === "collection" ? raw.mode : null;
	if (!mode) return null;
	const mappings: EntityBindingMappingSummary[] = Object.entries(raw.map)
		.filter((entry): entry is [string, string] => typeof entry[1] === "string")
		.map(([target, source]) => ({ target, source, formatter: detectFormatter(source) }));
	if (mappings.length === 0) return null;
	return {
		blockId,
		mode,
		collection: raw.collection,
		querySummary: formatQuerySummary(raw.query),
		mappings
	};
}
