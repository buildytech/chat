/**
 * Laravel Go SSR exporter (ADR 0075, Phases 2–3; framework: "laravel-go-ssr").
 * Pure, deterministic, offline, browser-safe + Node-safe, zero Rust targets.
 */
import { registrySkin } from "@buildytech/builder-core";
import { ENTITY_V3_SCHEMA_URI } from "@buildytech/page-contract/entity";
import chatPackage from "../../../package.json" with { type: "json" };
import { configText, renderCustomSkin } from "../theme/custom-skin.ts";
import type { CreatorPage } from "./page.ts";
import { PACK_FORMAT, sha256Text, type PackEntry, type RegistryReader } from "./pack.ts";
import { imageFiles, imagesManifest } from "./pack-images.ts";
import { THEME_FILE } from "./pack-scaffold.ts";
import { prepareEntityExport, type DualExportOptions, type PreparedEntityExport } from "./entity-pack.ts";
import { APP_CSS, GO_MOD, HOME_HTML, LAYOUT_HTML, MAIN_GO, MAKEFILE, WEB_GO, WEB_TEST_GO } from "./laravel-go-templates.ts";
import { templImagePath, templSkinCss } from "./templ-code.ts";

const STATIC_IMAGES = "static/images";
const goImagePath = (rel: string): string => templImagePath(rel).replace(/^internal\/web\//, "");

function isRecord(v: unknown): v is Record<string, unknown> {
	return typeof v === "object" && v !== null && !Array.isArray(v);
}

function extractListItems(props: Record<string, unknown>): Array<Record<string, unknown>> {
	for (const val of Object.values(props)) {
		if (Array.isArray(val) && val.every((item) => isRecord(item))) return val;
	}
	return [];
}

function buildSiteJson(prepared: PreparedEntityExport): string {
	const valid = prepared.resolvedPage;
	const blocks = valid.blocks.map((block) => {
		const propsObj: Record<string, unknown> = block.props ? JSON.parse(JSON.stringify(block.props)) : {};
		const listItems = extractListItems(propsObj);
		return { id: block.id, item: block.item, props: propsObj, ...(listItems.length > 0 ? { listItems } : {}) };
	});
	const forms = Object.entries(prepared.mutations).map(([id, m]) => ({
		id,
		collection: m.collection,
		endpoint: m.endpoint,
		...(m.honeypotField ? { honeypotField: m.honeypotField } : {}),
		submitLabel: m.submitLabel,
		successMessage: m.successMessage,
		fields: m.fields
	}));
	return `${JSON.stringify({
		slug: valid.slug || "page",
		title: valid.title,
		locale: valid.locale,
		...(prepared.fingerprint ? { fingerprint: prepared.fingerprint } : {}),
		...(prepared.modelName ? { entityModel: prepared.modelName } : {}),
		blocks,
		...(prepared.navigation.length > 0 ? { navigation: prepared.navigation } : {}),
		...(prepared.resolvedRoutes.length > 0 ? { routes: prepared.resolvedRoutes } : {}),
		...(forms.length > 0 ? { forms } : {})
	}, null, 2)}\n`;
}

function buildMetadataEntries(
	valid: CreatorPage,
	entries: readonly PackEntry[],
	siteJson: string,
	skinId: string | null,
	prepared: PreparedEntityExport,
	entityPath: string | null,
	options: DualExportOptions
): PackEntry[] {
	const entityMeta =
		prepared.fingerprint && entityPath
			? { schemaUri: ENTITY_V3_SCHEMA_URI, model: prepared.modelName, fingerprint: prepared.fingerprint, file: entityPath, seedFile: "entity/seed.json" }
			: null;
	const graphMeta = prepared.routesJson
		? { routeCount: prepared.resolvedRoutes.length, navCount: prepared.navigation.length }
		: null;
	const mutMeta = Object.keys(prepared.mutations).length > 0 ? Object.keys(prepared.mutations) : null;

	const generator = {
		...PACK_FORMAT,
		framework: "laravel-go-ssr",
		name: "@buildytech/chat-web/laravel-go-ssr-pack",
		emitter: "packLaravelGoSsrFiles",
		packApi: "packLaravelGoSsrFiles",
		packageVersion: chatPackage.version,
		siteJsonSha256: sha256Text(siteJson),
		starterReference: { repo: "fastygo/laravel-starter", commit: "3c80530" },
		...(entityMeta ? { entity: entityMeta } : {}),
		...(graphMeta ? { siteGraph: graphMeta } : {}),
		...(mutMeta ? { mutations: mutMeta } : {}),
		contract: "Laravel Go SSR project aligned with fastygo/laravel-starter (html/template, Entity v3, multi-page routes, lead-form-simple, strict CSP, zero Rust targets)"
	};
	const pictures = imagesManifest(options.images ?? null, goImagePath, STATIC_IMAGES);
	const manifest = {
		...PACK_FORMAT,
		framework: "laravel-go-ssr",
		id: valid.id,
		slug: valid.slug,
		title: valid.title,
		status: valid.status,
		locale: valid.locale,
		seo: valid.seo,
		skin: skinId,
		...(options.theme ? { customSkin: { file: THEME_FILE, format: options.theme.format, version: options.theme.version } } : {}),
		...(entityMeta ? { entity: entityMeta } : {}),
		...(graphMeta ? { siteGraph: graphMeta } : {}),
		...(mutMeta ? { mutations: mutMeta } : {}),
		files: [...entries.map((e) => e.path), "GENERATOR.json", "manifest.json"],
		...(pictures ? { images: pictures } : {}),
		generator: { name: generator.name, emitter: generator.emitter, siteJsonSha256: generator.siteJsonSha256 }
	};
	return [
		{ path: "GENERATOR.json", content: `${JSON.stringify(generator, null, 2)}\n` },
		{ path: "manifest.json", content: `${JSON.stringify(manifest, null, 2)}\n` }
	];
}

/** Export a self-contained Laravel Go SSR ZIP (framework: "laravel-go-ssr"). */
export async function packLaravelGoSsrFiles(
	page: CreatorPage,
	readRegistry: RegistryReader,
	options: DualExportOptions = {}
): Promise<PackEntry[]> {
	const prepared = prepareEntityExport(page, options.entity, options.seed);
	const valid = prepared.resolvedPage;
	const custom = options.theme ? renderCustomSkin(options.theme) : null;
	const skin = registrySkin(custom ? custom.skin : options.skin);
	const skinCssRaw = skin ? ((await readRegistry([skin.file]))[skin.file] ?? null) : null;
	const themeCss = templSkinCss(skin, skinCssRaw, custom) || "/* default theme */\n";
	const siteJson = buildSiteJson(prepared);

	const entries: PackEntry[] = [
		{ path: "go.mod", content: GO_MOD },
		{ path: "Makefile", content: MAKEFILE },
		{ path: "main.go", content: MAIN_GO },
		{ path: "internal/web/web.go", content: WEB_GO },
		{ path: "internal/web/web_test.go", content: WEB_TEST_GO },
		{ path: "internal/web/assets/site.json", content: siteJson },
		{ path: "internal/web/assets/views/layout.html", content: LAYOUT_HTML },
		{ path: "internal/web/assets/views/home.html", content: HOME_HTML },
		{ path: "internal/web/assets/static/app.css", content: APP_CSS },
		{ path: "internal/web/assets/static/theme.css", content: themeCss },
		{ path: "resources/views/layout.html", content: LAYOUT_HTML },
		{ path: "resources/views/home.html", content: HOME_HTML }
	];

	const entityPath = prepared.modelName ? `entity/${prepared.modelName}.entity.json` : null;
	if (entityPath && prepared.entityJson && prepared.seedJson) {
		entries.push({ path: entityPath, content: prepared.entityJson });
		entries.push({ path: "entity/seed.json", content: prepared.seedJson });
	}
	if (options.theme) entries.push({ path: THEME_FILE, content: `${configText(options.theme)}\n` });
	for (const image of options.images?.local ?? []) {
		for (const file of imageFiles(image)) {
			entries.push({ path: `internal/web/assets/${goImagePath(file.path)}`, bytes: file.bytes });
		}
	}

	return [...entries, ...buildMetadataEntries(valid, entries, siteJson, skin?.id ?? null, prepared, entityPath, options)];
}
