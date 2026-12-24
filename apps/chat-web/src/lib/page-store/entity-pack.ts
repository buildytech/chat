/**
 * Shared Entity v3 export preparation and Vite Svelte SPA exporter (ADR 0075, Phases 2–3).
 * Produces deterministic, byte-identical output for static pages, Entity-bound projects,
 * multi-page Site Graphs, and lead-form-simple mutations.
 */
import {
	ENTITY_V3_SCHEMA_URI,
	entityFingerprintV3,
	type EntityMutationBinding,
	type EntityProjectExtension,
	type SiteNavItem
} from "@buildytech/page-contract/entity";
import {
	resolvePageEntityBindings,
	resolveSiteNavigation,
	resolveSiteRoutes,
	validatePageEntityExtension,
	type EntitySeedData,
	type ResolvedSiteRoute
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
	routesJson: string | null;
	fingerprint: string | null;
	modelName: string | null;
	resolvedRoutes: ResolvedSiteRoute[];
	navigation: SiteNavItem[];
	mutations: Readonly<Record<string, EntityMutationBinding>>;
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
	return {
		schemaVersion: 1,
		model: JSON.parse(JSON.stringify(modelObj)),
		...(typeof raw.fingerprint === "string" ? { fingerprint: raw.fingerprint } : {}),
		bindings: JSON.parse(JSON.stringify(raw.bindings)),
		...(isRecord(raw.siteGraph) ? { siteGraph: JSON.parse(JSON.stringify(raw.siteGraph)) } : {}),
		...(isRecord(raw.mutations) ? { mutations: JSON.parse(JSON.stringify(raw.mutations)) } : {})
	};
}

function normalizeSeed(entity: EntityProjectExtension, seed?: EntitySeedData | null): EntitySeedData {
	const out: Record<string, readonly Readonly<Record<string, unknown>>[]> = {};
	const names = entity.model.collections.map((c) => c.name).sort();
	for (const name of names) out[name] = seed?.[name] ? seed[name] : [];
	return out;
}

/**
 * Validate ext.entity (fail closed), compute canonical fingerprint v3, normalize seed data,
 * resolve bound block props, and expand SiteGraphV1 routes identically for both export targets.
 */
export function prepareEntityExport(
	page: CreatorPage,
	entity?: EntityProjectExtension | null,
	seed?: EntitySeedData | null
): PreparedEntityExport {
	const plainPage = JSON.parse(JSON.stringify(page));
	const plainEntity: EntityProjectExtension | null | undefined = entity ? JSON.parse(JSON.stringify(entity)) : entity;
	const plainSeed: EntitySeedData | null | undefined = seed ? JSON.parse(JSON.stringify(seed)) : seed;
	const valid = parsePage(plainPage);
	if (!plainEntity) {
		return {
			resolvedPage: valid,
			entityJson: null,
			seedJson: null,
			routesJson: null,
			fingerprint: null,
			modelName: null,
			resolvedRoutes: [],
			navigation: [],
			mutations: {}
		};
	}
	const issues = validatePageEntityExtension(valid, plainEntity);
	if (issues.length > 0) {
		const first = issues[0]!;
		throw new Error(`Entity gate failed (${first.code} at ${first.path}): ${first.message}`);
	}
	const fingerprint = entityFingerprintV3(plainEntity.model);
	const normalizedSeed = normalizeSeed(plainEntity, plainSeed);
	const resolvedPage = resolvePageEntityBindings(valid, plainEntity, normalizedSeed, { locale: valid.locale });
	const resolvedRoutes = plainEntity.siteGraph ? resolveSiteRoutes(plainEntity.siteGraph, normalizedSeed) : [];
	const navigation = plainEntity.siteGraph ? resolveSiteNavigation(plainEntity.siteGraph) : [];
	const routesJson = plainEntity.siteGraph
		? `${JSON.stringify({ schemaVersion: 1, homePath: plainEntity.siteGraph.homePath, navigation, routes: resolvedRoutes }, null, 2)}\n`
		: null;
	return {
		resolvedPage,
		entityJson: `${JSON.stringify(plainEntity.model, null, 2)}\n`,
		seedJson: `${JSON.stringify(normalizedSeed, null, 2)}\n`,
		routesJson,
		fingerprint,
		modelName: plainEntity.model.name,
		resolvedRoutes,
		navigation,
		mutations: plainEntity.mutations ?? {}
	};
}

const META_ENV_EXPR = ["import", "meta", "env"].join(".");

const ENTITY_CLIENT_TS = `/**
 * Lightweight Entity v3 client for Vite Svelte SPA exports (ADR 0075).
 * Reads static src/data/seed.json by default; set VITE_ENTITY_API_URL to talk to a
 * fastygo/laravel-starter /api/v1/collections/{name} backend.
 */
import seedData from "../data/seed.json";

export type EntityRecord = Record<string, unknown>;

function isObj(v: unknown): v is EntityRecord {
	return typeof v === "object" && v !== null && !Array.isArray(v);
}

const apiBase = String(${META_ENV_EXPR}?.VITE_ENTITY_API_URL ?? "").replace(/\\/+$/, "");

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

export async function submitEntityMutation(
	collection: string,
	endpoint: string,
	payload: EntityRecord
): Promise<{ ok: boolean; mode: "remote" | "offline" }> {
	if (!apiBase) return { ok: true, mode: "offline" };
	const target = apiBase + (endpoint.startsWith("/api/") ? endpoint : "/api/v1/collections/" + encodeURIComponent(collection));
	const res = await fetch(target, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(payload)
	});
	return { ok: res.ok, mode: "remote" };
}
`;

function leadFormSvelte(formId: string, mutation: EntityMutationBinding): string {
	const fieldsJson = JSON.stringify(mutation.fields);
	const honeypot = mutation.honeypotField ? JSON.stringify(mutation.honeypotField) : '""';
	return `<!-- Generated lead-form-simple mutation component (ADR 0075, Phase 3) -->
<script lang="ts">
	import { submitEntityMutation } from "./entity-client";

	const formId = ${JSON.stringify(formId)};
	const collection = ${JSON.stringify(mutation.collection)};
	const endpoint = ${JSON.stringify(mutation.endpoint)};
	const honeypotField = ${honeypot};
	const fields = ${fieldsJson};

	let values = $state<Record<string, string>>({});
	let status = $state<"idle" | "sent" | "error">("idle");

	async function onSubmit(event: SubmitEvent) {
		event.preventDefault();
		if (honeypotField && values[honeypotField]) { status = "sent"; return; }
		const payload: Record<string, unknown> = {};
		for (const f of fields) payload[f.name] = (values[f.name] ?? "").trim();
		const res = await submitEntityMutation(collection, endpoint, payload);
		status = res.ok ? "sent" : "error";
	}
</script>

<form id={formId} method="POST" action={endpoint} onsubmit={onSubmit} data-mutation="lead-form-simple">
	${"{#each fields " + "a" + "s field (field.name)}"}
		<label>
			<span>{field.label}</span>
			{#if field.inputType === "textarea"}
				<textarea name={field.name} required={field.required} bind:value={values[field.name]}></textarea>
			{:else}
				<input name={field.name} type={field.inputType} required={field.required} bind:value={values[field.name]} />
			{/if}
		</label>
	{/each}
	{#if honeypotField}
		<input name={honeypotField} type="text" tabindex="-1" autocomplete="off" hidden bind:value={values[honeypotField]} />
	{/if}
	<button type="submit">${mutation.submitLabel}</button>
	{#if status === "sent"}<p role="status">${mutation.successMessage}</p>{/if}
</form>
`;
}

function entityPackFiles(prepared: PreparedEntityExport): PackFile[] {
	if (!prepared.entityJson || !prepared.seedJson) return [];
	const files: PackFile[] = [
		{ path: "src/data/entity.json", content: prepared.entityJson },
		{ path: "src/data/seed.json", content: prepared.seedJson },
		{ path: "src/lib/entity-client.ts", content: ENTITY_CLIENT_TS }
	];
	if (prepared.routesJson) files.push({ path: "src/data/routes.json", content: prepared.routesJson });
	const mutEntries = Object.entries(prepared.mutations);
	if (mutEntries.length > 0) {
		const [firstId, firstMut] = mutEntries[0]!;
		files.push({ path: "src/lib/LeadFormSimple.svelte", content: leadFormSvelte(firstId, firstMut) });
	}
	return files;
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

/** Export a self-contained Vite + Svelte 5 SPA ZIP (framework: "vite-svelte-spa"). */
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
		? { schemaUri: ENTITY_V3_SCHEMA_URI, model: prepared.modelName, fingerprint: prepared.fingerprint, file: "src/data/entity.json", seedFile: "src/data/seed.json" }
		: null;
	const graphMeta = prepared.routesJson
		? { file: "src/data/routes.json", routeCount: prepared.resolvedRoutes.length, navCount: prepared.navigation.length }
		: null;
	const mutMeta = Object.keys(prepared.mutations).length > 0 ? Object.keys(prepared.mutations) : null;

	entries = patchJsonFile(entries, "GENERATOR.json", (gen) => {
		gen.format = PACK_FORMAT.format;
		gen.schemaVersion = PACK_FORMAT.schemaVersion;
		gen.framework = "vite-svelte-spa";
		gen.packApi = "packViteSvelteSpaFiles";
		if (entityMeta) gen.entity = entityMeta;
		if (graphMeta) gen.siteGraph = graphMeta;
		if (mutMeta) gen.mutations = mutMeta;
	});

	entries = patchJsonFile(entries, "manifest.json", (manifest) => {
		manifest.format = PACK_FORMAT.format;
		manifest.schemaVersion = PACK_FORMAT.schemaVersion;
		manifest.framework = "vite-svelte-spa";
		if (Array.isArray(manifest.files)) {
			manifest.files = [...manifest.files.filter((p) => p !== "manifest.json"), ...extraPaths, "manifest.json"];
		}
		if (entityMeta) manifest.entity = entityMeta;
		if (graphMeta) manifest.siteGraph = graphMeta;
		if (mutMeta) manifest.mutations = mutMeta;
	});

	return entries;
}
