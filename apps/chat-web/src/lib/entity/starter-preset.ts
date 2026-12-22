/**
 * Built-in Laravel Starter CMS preset for BuildY Chat (ADR 0075, Phase 3 UI).
 * Aligned with fastygo/laravel-starter @ 3c80530 (14 collections, multi-page Site Graph,
 * and lead-form-simple bound to leads -> POST /contact).
 */
import {
	entityFingerprintV3,
	type EntityModelV3,
	type EntityMutationBinding,
	type EntityProjectExtension,
	type SiteGraphV1
} from "@buildytech/page-contract/entity";
import starterCmsJson from "./starter-cms.entity.json" with { type: "json" };

const LARAVEL_STARTER_MODEL: EntityModelV3 = JSON.parse(JSON.stringify(starterCmsJson));

export function defaultLeadFormBinding(): EntityMutationBinding {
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

export function defaultStarterSiteGraph(homeTitle = "Home"): SiteGraphV1 {
	return {
		schemaVersion: 1,
		homePath: "/",
		routes: [
			{ path: "/", pageSlug: "home", title: homeTitle, kind: "static" },
			{ path: "/about", pageSlug: "about", title: "About", kind: "static", parentPath: "/" },
			{ path: "/posts", pageSlug: "posts", title: "Blog", kind: "collection-list", collection: "posts", parentPath: "/" },
			{
				path: "/posts/:slug",
				pageSlug: "post-detail",
				title: "Post",
				kind: "collection-detail",
				collection: "posts",
				slugParam: "slug",
				parentPath: "/posts"
			},
			{ path: "/products", pageSlug: "products", title: "Shop", kind: "collection-list", collection: "products", parentPath: "/" },
			{
				path: "/products/:slug",
				pageSlug: "product-detail",
				title: "Product",
				kind: "collection-detail",
				collection: "products",
				slugParam: "slug",
				parentPath: "/products"
			},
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

/** Build a fresh, valid EntityProjectExtension matching fastygo/laravel-starter. */
export function createLaravelStarterPreset(homeTitle?: string): EntityProjectExtension {
	const model: EntityModelV3 = JSON.parse(JSON.stringify(LARAVEL_STARTER_MODEL));
	return {
		schemaVersion: 1,
		model,
		fingerprint: entityFingerprintV3(model),
		bindings: {},
		siteGraph: defaultStarterSiteGraph(homeTitle?.trim() || "Home"),
		mutations: {
			contactForm: defaultLeadFormBinding()
		}
	};
}
