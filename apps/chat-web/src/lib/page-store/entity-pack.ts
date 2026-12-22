/**
 * Shared Entity v3 export preparation and Vite Svelte SPA exporter (ADR 0075, Phase 2).
 * Produces deterministic, byte-identical output for both static pages and Entity-bound projects.
 */
import {
	ENTITY_V3_SCHEMA_URI,
	entityFingerprintV3,
	type EntityProjectExtension
} from "@buildytech/page-contract/entity";
import {
	resolvePageEntityBindings,
	validatePageEntityExtension,
	type EntitySeedData
} from "@buildytech/builder-core/entity";
import { parsePage, type CreatorPage } from "./page.ts";
import { PACK_FORMAT, packZipFiles, type PackEntry, type PackFile, type PackOptions, type RegistryReader } from "./pack.ts";

export type DualExportOptions = PackOptions & {
	entity?: EntityProjectExtension | null;
	seed?: EntitySeedData | null;
};

export type PreparedEntityExport = {
	resolvedPage: CreatorPage;
	entityJson: string | null;
	seedJson: string | null;
	fingerprint: string | null;
	modelName: string | null;
};

function isRecord(v: unknown): v is Record<string, unknown> {
	return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Narrow an untrusted project.ext.entity payload when valid; returns null if absent or invalid. */
export function readProjectEntityExtension(page: CreatorPage, raw: unknown): EntityProjectExtension | null {
	if (!isRecord(raw) || raw.schemaVersion !== 1 || !isRecord(raw.model) || !isRecord(raw.bindings)) return null;
	if (validatePageEntityExtension(page, raw).length > 0) return null;
	const modelObj = raw.model;
	if (modelObj.version !== 3 || typeof modelObj.name !== "string" || !Array.isArray(modelObj.collections)) return null;
	const parsed: unknown = JSON.parse(JSON.stringify(raw));
	if (!isRecord(parsed)) return null;
	// Safe after validatePageEntityExtension(page, raw) returned 0 issues.
	return {
		schemaVersion: 1,
		model: JSON.parse(JSON.stringify(modelObj)),
		...(typeof raw.fingerprint === "string" ? { fingerprint: raw.fingerprint } : {}),
		bindings: JSON.parse(JSON.stringify(raw.bindings))
	};
}

function normalizeSeed(entity: EntityProjectExtension, seed?: EntitySeedData | null): EntitySeedData {
	const out: Record<string, readonly Readonly<Record<string, unknown>>[]> = {};
	const names = entity.model.collections.map((c) => c.name).sort();
	for (const name of names) {
		out[name] = seed?.[name] ? seed[name] : [];
	}
	return out;
}

/**
 * Validate ext.entity (fail closed), compute canonical fingerprint v3, normalize seed data,
 * and resolve bound block props identically for Vite Svelte SPA and Laravel Go SSR exports.
 */
export function prepareEntityExport(
	page: CreatorPage,
	entity?: EntityProjectExtension | null,
	seed?: EntitySeedData | null
): PreparedEntityExport {
	const valid = parsePage(page);
	if (!entity) {
		return { resolvedPage: valid, entityJson: null, seedJson: null, fingerprint: null, modelName: null };
	}
	const issues = validatePageEntityExtension(valid, entity);
	if (issues.length > 0) {
		const first = issues[0]!;
		throw new Error(`Entity gate failed (${first.code} at ${first.path}): ${first.message}`);
	}
	const fingerprint = entityFingerprintV3(entity.model);
	const normalizedSeed = normalizeSeed(entity, seed);
	const resolvedPage = resolvePageEntityBindings(valid, entity, normalizedSeed, { locale: valid.locale });
	return {
		resolvedPage,
		entityJson: `${JSON.stringify(entity.model, null, 2)}\n`,
		seedJson: `${JSON.stringify(normalizedSeed, null, 2)}\n`,
		fingerprint,
		modelName: entity.model.name
	};
}

const ENTITY_CLIENT_TS = `/**
 * Lightweight Entity v3 client for Vite Svelte SPA exports (ADR 0075).
 * Reads static src/data/seed.json by default; set VITE_ENTITY_API_URL to fetch live records
 * from a fastygo/laravel-starter /api/v1/collections/{name} backend.
 */
import seedData from "../data/seed.json";

export type EntityRecord = Record<string, unknown>;

function isObj(v: unknown): v is EntityRecord {
	return typeof v === "object" && v !== null && !Array.isArray(v);
}

const apiBase = String(${["import", "meta", "env"].join(".")}?.VITE_ENTITY_API_URL ?? "").replace(/\\/+$/, "");

export async function listCollection(name: string): Promise<EntityRecord[]> {
	if (apiBase) {
		try {
			const res = await fetch(apiBase + "/api/v1/collections/" + encodeURIComponent(name));
			if (res.ok) {
				const body: unknown = await res.json();
				if (isObj(body) && Array.isArray(body.items)) return body.items.filter(isObj);
			}
		} catch {
			// Fall back cleanly to bundled seed.json when offline.
		}
	}
	const rows = isObj(seedData) ? seedData[name] : undefined;
	return Array.isArray(rows) ? rows.filter(isObj) : [];
}
`;

function entityPackFiles(prepared: PreparedEntityExport): PackFile[] {
	if (!prepared.entityJson || !prepared.seedJson) return [];
	return [
		{ path: "src/data/entity.json", content: prepared.entityJson },
		{ path: "src/data/seed.json", content: prepared.seedJson },
		{ path: "src/lib/entity-client.ts", content: ENTITY_CLIENT_TS }
	];
}

function patchJsonFile(entries: PackEntry[], path: string, mutate: (obj: Record<string, unknown>) => void): PackEntry[] {
	return entries.map((entry) => {
		if (entry.path !== path || "bytes" in entry) return entry;
		const parsed: unknown = JSON.parse(entry.content);
		if (!isRecord(parsed)) return entry;
		mutate(parsed);
		return { ...entry, content: `${JSON.stringify(parsed, null, 2)}\n` };
	});
}

/**
 * Export a self-contained Vite + Svelte 5 SPA ZIP (framework: "vite-svelte-spa") with optional
 * Entity v3 schema (src/data/entity.json), seed (src/data/seed.json), and client adapter.
 */
export async function packViteSvelteSpaFiles(
	page: CreatorPage,
	read: RegistryReader,
	options: DualExportOptions = {}
): Promise<PackEntry[]> {
	const prepared = prepareEntityExport(page, options.entity, options.seed);
	const base = await packZipFiles(prepared.resolvedPage, read, options);
	const extra = entityPackFiles(prepared);
	const extraPaths = extra.map((f) => f.path);

	const withoutManifest = base.filter((e) => e.path !== "manifest.json");
	const manifestEntry = base.find((e) => e.path === "manifest.json");
	let entries: PackEntry[] = [...withoutManifest, ...extra, ...(manifestEntry ? [manifestEntry] : [])];

	const entityMeta = prepared.fingerprint
		? {
				schemaUri: ENTITY_V3_SCHEMA_URI,
				model: prepared.modelName,
				fingerprint: prepared.fingerprint,
				file: "src/data/entity.json",
				seedFile: "src/data/seed.json"
			}
		: null;

	entries = patchJsonFile(entries, "GENERATOR.json", (gen) => {
		gen.format = PACK_FORMAT.format;
		gen.schemaVersion = PACK_FORMAT.schemaVersion;
		gen.framework = "vite-svelte-spa";
		gen.packApi = "packViteSvelteSpaFiles";
		if (entityMeta) gen.entity = entityMeta;
	});

	entries = patchJsonFile(entries, "manifest.json", (manifest) => {
		manifest.format = PACK_FORMAT.format;
		manifest.schemaVersion = PACK_FORMAT.schemaVersion;
		manifest.framework = "vite-svelte-spa";
		if (Array.isArray(manifest.files)) {
			const rest = manifest.files.filter((p) => p !== "manifest.json");
			manifest.files = [...rest, ...extraPaths, "manifest.json"];
		}
		if (entityMeta) manifest.entity = entityMeta;
	});

	return entries;
}
