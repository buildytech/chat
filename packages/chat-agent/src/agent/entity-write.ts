/**
 * Build mode Entity v3 / Site Graph / lead-form-simple write normalizer & offline Entity Gate (ADR 0075).
 * Preserves existing project.ext.entity on visual-only writes and fails closed on any gate issue so
 * the Build mode repair loop can fix invalid routes, navigation, or mutation fields.
 */
import type { DocIssue } from "@buildytech/builder-core";
import {
	entityExtensionIssues,
	entityFingerprintV3,
	type EntityModelV3,
	type EntityMutationBinding,
	type EntityProjectExtension,
	type SiteGraphV1
} from "@buildytech/page-contract/entity";
import starterCmsJson from "./starter-cms.entity.json" with { type: "json" };

const STARTER_MODEL: EntityModelV3 = JSON.parse(JSON.stringify(starterCmsJson));

function isRecord(v: unknown): v is Record<string, unknown> {
	return typeof v === "object" && v !== null && !Array.isArray(v);
}

function defaultLeadForm(): EntityMutationBinding {
	return {
		kind: "lead-form-simple",
		collection: "leads",
		endpoint: "/contact",
		honeypotField: "website",
		submitLabel: "Send message",
		successMessage: "Thank you! We received your message.",
		fields: [
			{ name: "name", label: "Name", inputType: "text", required: true },
			{ name: "email", label: "Email", inputType: "email", required: true },
			{ name: "phone", label: "Phone", inputType: "tel" },
			{ name: "message", label: "Message", inputType: "textarea", required: true }
		]
	};
}

function defaultSiteGraph(homeTitle = "Home"): SiteGraphV1 {
	return {
		schemaVersion: 1,
		homePath: "/",
		routes: [
			{ path: "/", pageSlug: "home", title: homeTitle, kind: "static" },
			{ path: "/about", pageSlug: "about", title: "About", kind: "static", parentPath: "/" },
			{ path: "/posts", pageSlug: "posts", title: "Blog", kind: "collection-list", collection: "posts", parentPath: "/" },
			{ path: "/posts/:slug", pageSlug: "post-detail", title: "Post", kind: "collection-detail", collection: "posts", slugParam: "slug", parentPath: "/posts" },
			{ path: "/products", pageSlug: "products", title: "Shop", kind: "collection-list", collection: "products", parentPath: "/" },
			{ path: "/products/:slug", pageSlug: "product-detail", title: "Product", kind: "collection-detail", collection: "products", slugParam: "slug", parentPath: "/products" },
			{ path: "/contact", pageSlug: "contact", title: "Contact", kind: "static", parentPath: "/" }
		],
		navigation: [
			{ label: "Home", path: "/" },
			{ label: "Blog", path: "/posts" },
			{ label: "Shop", path: "/products" },
			{ label: "About", path: "/about" },
			{ label: "Contact", path: "/contact" }
		]
	};
}

/** Create a valid fastygo/laravel-starter EntityProjectExtension (14 collections + Site Graph + lead-form-simple). */
export function buildStarterCmsExtension(homeTitle?: string): EntityProjectExtension {
	const model: EntityModelV3 = JSON.parse(JSON.stringify(STARTER_MODEL));
	return {
		schemaVersion: 1,
		model,
		fingerprint: entityFingerprintV3(model),
		bindings: {},
		siteGraph: defaultSiteGraph(homeTitle?.trim() || "Home"),
		mutations: { contactForm: defaultLeadForm() }
	};
}

/** Narrow an incoming request's ext.entity payload (returns undefined when absent or malformed). */
export function parseEntityExtension(raw: unknown): EntityProjectExtension | undefined {
	if (!isRecord(raw) || raw.schemaVersion !== 1 || !isRecord(raw.model)) return undefined;
	if (raw.model.version !== 3 || typeof raw.model.name !== "string" || !Array.isArray(raw.model.collections)) return undefined;
	return JSON.parse(JSON.stringify(raw));
}

/** Compact JSON-ready CMS summary injected into userPrompt so the model sees current SiteGraph & forms. */
export function summarizeEntityForPrompt(entity: EntityProjectExtension | null | undefined): Record<string, unknown> | undefined {
	if (!entity) return undefined;
	return {
		model: entity.model.name,
		fingerprint: entity.fingerprint ?? entityFingerprintV3(entity.model),
		collections: entity.model.collections.map((c) => c.name),
		...(entity.siteGraph ? { siteGraph: entity.siteGraph } : {}),
		...(entity.mutations ? { mutations: entity.mutations } : {})
	};
}

export type EntityWriteResult =
	| { ok: true; entity: EntityProjectExtension | null; changed: boolean }
	| { ok: false; issues: DocIssue[] };

/**
 * Normalize and validate an optional write_page `entity` argument against the offline Entity Gate.
 * - Omitted `entity`: preserves `current` untouched (changed: false).
 * - `{ attachStarterCms: true, siteGraph?, mutations? }` or partial `{ siteGraph?, mutations? }`:
 *   merges onto `current` (or the Laravel Starter preset when none is attached yet).
 * - Full `EntityProjectExtension`: validated directly.
 */
export function applyEntityWrite(
	current: EntityProjectExtension | null | undefined,
	rawPatch: unknown,
	pageTitle?: string
): EntityWriteResult {
	if (rawPatch === undefined) return { ok: true, entity: current ?? null, changed: false };
	if (!isRecord(rawPatch)) {
		return { ok: false, issues: [{ path: "/entity", code: "invalid_entity", expected: "an object with attachStarterCms, siteGraph, mutations, or a full EntityProjectExtension", got: typeof rawPatch }] };
	}

	const isFullExt = rawPatch.schemaVersion === 1 && isRecord(rawPatch.model) && isRecord(rawPatch.bindings);
	let candidate: Record<string, unknown>;
	if (isFullExt) {
		candidate = JSON.parse(JSON.stringify(rawPatch));
	} else {
		const base = rawPatch.attachStarterCms === true || !current ? buildStarterCmsExtension(pageTitle) : JSON.parse(JSON.stringify(current));
		candidate = { ...base };
		if ("siteGraph" in rawPatch) candidate.siteGraph = JSON.parse(JSON.stringify(rawPatch.siteGraph));
		if ("mutations" in rawPatch) {
			if (rawPatch.mutations === null) delete candidate.mutations;
			else candidate.mutations = JSON.parse(JSON.stringify(rawPatch.mutations));
		}
		if ("bindings" in rawPatch && isRecord(rawPatch.bindings)) {
			candidate.bindings = JSON.parse(JSON.stringify(rawPatch.bindings));
		}
	}

	const gateIssues = entityExtensionIssues(candidate);
	if (gateIssues.length > 0) {
		return {
			ok: false,
			issues: gateIssues.map((issue) => ({
				path: `/entity${issue.path}`,
				code: issue.code,
				expected: issue.message
			}))
		};
	}

	const valid: EntityProjectExtension = JSON.parse(JSON.stringify(candidate));
	if (!valid.fingerprint) valid.fingerprint = entityFingerprintV3(valid.model);
	return { ok: true, entity: valid, changed: true };
}
