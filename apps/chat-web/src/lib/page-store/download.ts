/**
 * Browser-only: ZIP download of the exported project. The registry files are read lazily from the pinned snapshot
 * (registry/svelte, raw text, bundled as separate chunks), so the main bundle does not carry them. Remote pictures are
 * downloaded into the project (ADR 0061): straight from the browser when the host allows it (CORS), else through the
 * sources a module offers (the chat proxies its own image hosts through its runtime). A module may save the archive
 * itself (the desktop host's save dialog, ADR 0065); when it cannot, the browser downloads it.
 */
import type { CreatorPage } from "./page.ts";
import { buildStoreZip, packZipFiles, type RegistryReader } from "./pack.ts";
import { packViteSvelteSpaFiles, type DualExportOptions } from "./entity-pack.ts";
import { imageExtension, localizeImages, type ImageEncode, type ImageFetch, type LocalImages } from "./pack-images.ts";
import type { TemplPreset, TemplSnapshot } from "./templ-code.ts";
import type { StarterReader } from "./templ-pack.ts";

/** Largest picture the export keeps (bytes); a larger one stays remote. */
const MAX_IMAGE_BYTES = 8_000_000;

async function fetchDirect(url: string): Promise<{ bytes: Uint8Array; type: string } | null> {
	try {
		const res = await fetch(url, { mode: "cors", credentials: "omit", redirect: "follow", signal: AbortSignal.timeout(20_000) });
		const type = res.headers.get("content-type") ?? "";
		if (!res.ok || !imageExtension(type)) return null;
		const bytes = new Uint8Array(await res.arrayBuffer());
		return bytes.length > 0 && bytes.length <= MAX_IMAGE_BYTES ? { bytes, type } : null;
	} catch {
		return null;
	}
}

/** A module's way to read pictures of hosts it knows (the chat's runtime proxy for its image hosts). */
export type ImageSource = { handles: (url: string) => boolean; fetch: ImageFetch };

/** The sources that know the host first (no doomed cross-origin attempt), then the browser directly. */
function chain(sources: readonly ImageSource[]): ImageFetch {
	return async (url) => {
		for (const source of sources.filter((s) => s.handles(url))) {
			const image = await source.fetch(url).catch(() => null);
			if (image && image.bytes.length > 0 && image.bytes.length <= MAX_IMAGE_BYTES) return image;
		}
		const direct = await fetchDirect(url);
		if (direct) return direct;
		throw new Error("not reachable from the browser (CORS or network)");
	};
}

const ROOT = "registry/svelte/";

const readSnapshot: RegistryReader = async (paths) => {
	const modules = import.meta.glob<string>(
		["../../../../../registry/svelte/ui8kit.*.json", "../../../../../registry/svelte/src/**/*"],
		{ query: "?raw", import: "default" }
	);
	const byPath = new Map(Object.entries(modules).map(([key, load]) => [key.slice(key.indexOf(ROOT) + ROOT.length), load]));
	const out: Record<string, string> = {};
	await Promise.all(
		paths.map(async (path) => {
			const load = byPath.get(path);
			if (load) out[path] = await load();
		})
	);
	return out;
};

const TEMPL_ROOT = "registry/templ/starter/";

/** Data URL (Vite `?inline`) -> bytes. */
function dataUrlBytes(url: string): Uint8Array {
	const binary = atob(url.slice(url.indexOf(",") + 1));
	return Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
}

/** The pinned Go templ starter (registry/templ/starter): text files raw, fonts as bytes; separate chunks, loaded on export. */
const readStarter: StarterReader = async (paths) => {
	const texts = import.meta.glob<string>(["../../../../../registry/templ/starter/**/*", "../../../../../registry/templ/starter/**/.*", "../../../../../registry/templ/starter/.cursor/**/*", "!**/*.woff2"], { query: "?raw", import: "default" });
	const fonts = import.meta.glob<string>("../../../../../registry/templ/starter/**/*.woff2", { query: "?inline", import: "default" });
	const at = (key: string) => key.slice(key.indexOf(TEMPL_ROOT) + TEMPL_ROOT.length);
	const byPath = new Map<string, () => Promise<string | Uint8Array>>([
		...Object.entries(texts).map(([key, load]) => [at(key), load] as const),
		...Object.entries(fonts).map(([key, load]) => [at(key), async () => dataUrlBytes(await load())] as const)
	]);
	const out: Record<string, string | Uint8Array> = {};
	await Promise.all(
		paths.map(async (path) => {
			const load = byPath.get(path);
			if (load) out[path] = await load();
		})
	);
	return out;
};

/** What the ZIP holds: the Svelte project, or the Go templ starter with one of its presets. */
export type ExportChoice = { framework: "vite-svelte-spa" } | { framework: "laravel-go-ssr" } | { framework: "svelte" } | { framework: "templ"; preset: TemplPreset };

async function packFor(page: CreatorPage, options: DualExportOptions, choice: ExportChoice) {
	if (choice.framework === "vite-svelte-spa") return packViteSvelteSpaFiles(page, readSnapshot, options);
	if (choice.framework === "laravel-go-ssr") {
		const { packLaravelGoSsrFiles } = await import("./laravel-go-pack.ts");
		return packLaravelGoSsrFiles(page, readSnapshot, options);
	}
	if (choice.framework === "svelte") return packZipFiles(page, readSnapshot, options);
	const [{ packTemplZipFiles }, snapshot] = await Promise.all([import("./templ-pack.ts"), import("../../../../../registry/templ/snapshot.json")]);
	const pins: TemplSnapshot = snapshot.default;
	return packTemplZipFiles(page, pins, readStarter, readSnapshot, { ...options, preset: choice.preset });
}

/** A module's save of the archive: `saved`, `cancelled` by the person (nothing else happens), or a throw (the browser downloads it). */
export type ZipSaver = { available: (size: number) => boolean; save: (bytes: Uint8Array, name: string) => Promise<"saved" | "cancelled"> };

/** What one ZIP download did: the pictures report (null outside a browser), and `cancelled` when the person closed the module's save dialog, so nothing was written. */
export type ZipDownload = { images: LocalImages | null; cancelled: boolean };

/** Builds and saves the ZIP (pictures encoded by `encode` when a module offers one, ADR 0062; saved by `saver` when it can); answers the pictures report and whether the save was cancelled. */
export async function downloadPageZip(page: CreatorPage, options: DualExportOptions = {}, imageSources: readonly ImageSource[] = [], encode?: ImageEncode, saver?: ZipSaver, choice: ExportChoice = { framework: "vite-svelte-spa" }): Promise<ZipDownload> {
	if (typeof document === "undefined") return { images: null, cancelled: false };
	const plainPage: CreatorPage = JSON.parse(JSON.stringify(page));
	const plainOptions: DualExportOptions = {
		...options,
		...(options.entity ? { entity: JSON.parse(JSON.stringify(options.entity)) } : {}),
		...(options.seed ? { seed: JSON.parse(JSON.stringify(options.seed)) } : {})
	};
	const images = await localizeImages(plainPage, chain(imageSources), encode);
	const bytes = buildStoreZip(await packFor(plainPage, { ...plainOptions, images }, choice));
	const suffix = choice.framework === "laravel-go-ssr" ? "laravel-go-ssr" : choice.framework === "templ" ? `templ-${choice.preset}` : choice.framework === "vite-svelte-spa" ? "vite-svelte-spa" : "pack";
	const name = `${page.slug || "page"}-${suffix}.zip`;
	if (saver?.available(bytes.byteLength)) {
		const outcome = await saver.save(bytes, name);
		return { images, cancelled: outcome === "cancelled" };
	}
	const buffer = new ArrayBuffer(bytes.byteLength);
	new Uint8Array(buffer).set(bytes);
	const blob = new Blob([buffer], { type: "application/zip" });
	const href = URL.createObjectURL(blob);
	const anchor = document.createElement("a");
	anchor.href = href;
	anchor.download = name;
	document.body.appendChild(anchor);
	anchor.click();
	anchor.remove();
	URL.revokeObjectURL(href);
	return { images, cancelled: false };
}
