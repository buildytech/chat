import assert from "node:assert/strict";
import { test } from "node:test";
import { emptyPage } from "../../packages/builder-core/src/index.ts";
import {
	GROK_CHAT_MODELS,
	SYSTEM_BUILD,
	applyEntityWrite,
	buildStarterCmsExtension,
	mapChatRunRequest,
	runAgentLoop,
	runWriteTool,
	userPrompt,
	type TurnContext
} from "../../packages/chat-agent/src/index.ts";

const BASE_PAGE = emptyPage({ title: "Bakery", locale: "en", id: "bakery-1" });

function makeCtx(overrides: Partial<TurnContext> = {}): TurnContext {
	return {
		brief: "Build a multi-page bakery website with blog, shop, and contact form",
		mode: "build",
		page: BASE_PAGE,
		expectedRevision: 0,
		...overrides
	};
}

test("Build mode prompt & context include CMS rules and current ext.entity summary", () => {
	assert.ok(SYSTEM_BUILD.includes("attachStarterCms"), "SYSTEM_BUILD must teach attachStarterCms");
	assert.ok(SYSTEM_BUILD.includes("lead-form-simple"), "SYSTEM_BUILD must teach lead-form-simple");

	const ext = buildStarterCmsExtension("Bakery");
	const promptJson = JSON.parse(userPrompt(makeCtx({ entity: ext }), []));
	assert.equal(promptJson.cms.model, "starterCms");
	assert.equal(promptJson.cms.collections.length, 14);
	assert.equal(promptJson.cms.siteGraph.routes.length, 7);
	assert.equal(promptJson.cms.mutations.contactForm.endpoint, "/contact");

	// mapChatRunRequest passes valid entity through and drops malformed payloads
	const okMap = mapChatRunRequest({ modelId: GROK_CHAT_MODELS[0]!.id, brief: "hi", entity: ext }, { allowUnlistedTrial: true });
	assert.equal(okMap.ok, true);
	if (okMap.ok) assert.equal(okMap.request.entity?.model.name, "starterCms");

	const dropMap = mapChatRunRequest({ modelId: GROK_CHAT_MODELS[0]!.id, brief: "hi", entity: { broken: true } }, { allowUnlistedTrial: true });
	assert.equal(dropMap.ok, true);
	if (dropMap.ok) assert.equal(dropMap.request.entity, undefined);
});

test("visual-only Build write preserves existing ext.entity untouched", () => {
	const existing = buildStarterCmsExtension("Bakery");
	const res = runWriteTool(makeCtx({ entity: existing }), BASE_PAGE, {
		patch: [{ op: "replace", path: "/title", value: "Artisan Bakery" }]
	});
	assert.equal(res.ok, true);
	if (res.ok) {
		assert.equal(res.page.title, "Artisan Bakery");
		assert.equal(res.proposal.entity, undefined, "visual-only write must not emit an entity overwrite");
	}
	const preserved = applyEntityWrite(existing, undefined);
	assert.equal(preserved.ok, true);
	if (preserved.ok) {
		assert.equal(preserved.changed, false);
		assert.equal(preserved.entity?.fingerprint, existing.fingerprint);
	}
});

test("AI write_page can attach Laravel Starter CMS and update Site Graph + lead-form-simple", () => {
	const res = runWriteTool(makeCtx(), BASE_PAGE, {
		patch: [{ op: "replace", path: "/title", value: "Artisan Bakery" }],
		entity: {
			attachStarterCms: true,
			siteGraph: {
				schemaVersion: 1,
				homePath: "/",
				routes: [
					{ path: "/", pageSlug: "home", title: "Artisan Bakery", kind: "static" },
					{ path: "/menu", pageSlug: "menu", title: "Menu", kind: "collection-list", collection: "products", parentPath: "/" },
					{ path: "/menu/:slug", pageSlug: "item", title: "Item", kind: "collection-detail", collection: "products", slugParam: "slug", parentPath: "/menu" },
					{ path: "/contact", pageSlug: "contact", title: "Contact", kind: "static", parentPath: "/" }
				],
				navigation: [
					{ label: "Home", path: "/" },
					{ label: "Menu", path: "/menu" },
					{ label: "Contact", path: "/contact" }
				]
			},
			mutations: {
				contactForm: {
					kind: "lead-form-simple",
					collection: "leads",
					endpoint: "/contact",
					honeypotField: "website",
					submitLabel: "Order inquiry",
					successMessage: "We got your request!",
					fields: [
						{ name: "name", label: "Name", inputType: "text", required: true },
						{ name: "email", label: "Email", inputType: "email", required: true },
						{ name: "message", label: "Message", inputType: "textarea", required: true }
					]
				}
			}
		}
	});
	assert.equal(res.ok, true);
	if (res.ok) {
		assert.ok(res.proposal.entity);
		assert.equal(res.proposal.entity.model.collections.length, 14);
		assert.equal(res.proposal.entity.siteGraph?.routes.length, 4);
		assert.equal(res.proposal.entity.mutations?.contactForm?.submitLabel, "Order inquiry");
		assert.equal(res.payload.entityChanged, true);
	}
});

test("Entity Gate fails closed on invalid AI Site Graph / mutations and feeds repair loop", async () => {
	// 1. Direct write rejection on duplicate route + unknown collection + honeypot collision
	const bad = runWriteTool(makeCtx(), BASE_PAGE, {
		entity: {
			attachStarterCms: true,
			siteGraph: {
				schemaVersion: 1,
				homePath: "/",
				routes: [
					{ path: "/", pageSlug: "home", title: "Home", kind: "static" },
					{ path: "/shop", pageSlug: "shop", title: "Shop", kind: "collection-list", collection: "nonexistent" },
					{ path: "/shop", pageSlug: "shop2", title: "Dup", kind: "static" }
				],
				navigation: [{ label: "Home", path: "/" }]
			},
			mutations: {
				contactForm: {
					kind: "lead-form-simple",
					collection: "leads",
					endpoint: "/contact",
					honeypotField: "email",
					submitLabel: "Send",
					successMessage: "OK",
					fields: [{ name: "name", label: "Name", inputType: "text", required: true }]
				}
			}
		}
	});
	assert.equal(bad.ok, false);
	if (!bad.ok) {
		assert.equal(bad.code, "entity_invalid");
		assert.ok(bad.issues.some((i) => i.code === "unknown_collection"));
		assert.ok(bad.issues.some((i) => i.code === "duplicate_route"));
		assert.ok(bad.issues.some((i) => i.code === "honeypot_collision"));
	}

	// 2. End-to-end runAgentLoop repair: attempt 1 rejected by Entity Gate, attempt 2 succeeds
	let step = 0;
	const ac = new AbortController();
	const out = await runAgentLoop(
		GROK_CHAT_MODELS[0]!.id,
		makeCtx(),
		ac.signal,
		async ({ messages }) => {
			step += 1;
			if (step === 1) {
				return {
					ok: true,
					message: {
						role: "assistant",
						calls: [
							{
								id: "c1",
								name: "write_page",
								argumentsJson: JSON.stringify({
									entity: {
										attachStarterCms: true,
										siteGraph: {
											schemaVersion: 1,
											homePath: "/",
											routes: [{ path: "/about", pageSlug: "about", title: "About", kind: "static" }],
											navigation: [{ label: "About", path: "/about" }]
										}
									}
								})
							}
						]
					},
					usage: { inputTokens: 10, outputTokens: 10, totalTokens: 20 }
				};
			}
			if (step === 2) {
				// Confirm the host fed the Entity Gate error back in the tool reply
				const lastTool = messages.findLast((m) => m.role === "tool");
				assert.ok(lastTool?.text?.includes("missing_home_route"));
				return {
					ok: true,
					message: {
						role: "assistant",
						calls: [
							{
								id: "c2",
								name: "write_page",
								argumentsJson: JSON.stringify({
									entity: {
										attachStarterCms: true,
										siteGraph: {
											schemaVersion: 1,
											homePath: "/",
											routes: [
												{ path: "/", pageSlug: "home", title: "Bakery", kind: "static" },
												{ path: "/about", pageSlug: "about", title: "About", kind: "static", parentPath: "/" }
											],
											navigation: [
												{ label: "Home", path: "/" },
												{ label: "About", path: "/about" }
											]
										}
									}
								})
							}
						]
					},
					usage: { inputTokens: 10, outputTokens: 10, totalTokens: 20 }
				};
			}
			return {
				ok: true,
				message: { role: "assistant", text: "Attached Starter CMS with Home and About routes." },
				usage: { inputTokens: 10, outputTokens: 10, totalTokens: 20 }
			};
		},
		"test-run-cms-repair"
	);
	assert.equal(out.result.ok, true);
	if (out.result.ok) {
		assert.ok(out.result.proposal?.entity);
		assert.equal(out.result.proposal.entity.siteGraph?.routes.length, 2);
	}
});
