import assert from "node:assert/strict";
import { test } from "node:test";
import { emptyPage } from "../../packages/builder-core/src/index.ts";
import { SYSTEM_BUILD, buildStarterCmsExtension, summarizeEntityForPrompt } from "../../packages/chat-agent/src/index.ts";
import { sessionDefIssues } from "../../packages/page-contract/src/session.ts";
import { loadSessionsJson, restoreQuarantinedSession, useStorageForTests } from "../../apps/chat-web/src/lib/browser/persist.ts";
import { STORAGE_KEYS, quarantine, readQuarantine, type StorageLike } from "../../apps/chat-web/src/lib/browser/storage-v1.ts";
import { extractEditoryTitle, isEditoryArticlePage, markdownFromPage, pageFromEditoryMarkdown, parseEditoryMarkdown } from "../../apps/chat-web/src/lib/entity/editory-preview.ts";
import { collectProposalRoutes, formatBuildSummary, formatLocalizedRunError } from "../../apps/chat-web/src/modules/chat/core/summary-format.ts";
import chatEn from "../../apps/chat-web/src/modules/chat/i18n/en.json" with { type: "json" };
import chatRu from "../../apps/chat-web/src/modules/chat/i18n/ru.json" with { type: "json" };

const tEn = (key: string) => (chatEn.messages as Record<string, string>)[key] ?? key;
const tRu = (key: string) => (chatRu.messages as Record<string, string>)[key] ?? key;

function memoryStorage(): StorageLike {
	const map = new Map<string, string>();
	return {
		getItem: (k) => map.get(k) ?? null,
		setItem: (k, v) => { map.set(k, v); },
		removeItem: (k) => { map.delete(k); }
	};
}

test("Item 2: session schema accepts proposal.entity, sitePages, editory, targetRoute and recovers quarantined sessions", () => {
	const ext = buildStarterCmsExtension("Berezka");
	const now = "2026-12-24T11:23:13.504Z";
	const session = {
		id: "session-restaurant-1",
		title: "Restaurant Berezka",
		updatedAt: now,
		ext: {
			chat: {
				mode: "build",
				messages: [
					{
						id: "msg-1",
						role: "assistant",
						text: "Updated",
						createdAt: now,
						proposal: {
							applied: true,
							status: "applied",
							targetRoute: "/",
							entity: ext,
							sitePages: { "/contact": emptyPage({ title: "Contact", locale: "ru", id: "page-contact" }) },
							editory: { "/blog/maslenitsa": "---\ntitle: Масленица\n---\n\n## Праздник\n\nБлины и чай." }
						}
					}
				]
			}
		}
	};
	assert.deepEqual(sessionDefIssues(session, "session"), []);

	const store = memoryStorage();
	useStorageForTests(store);
	store.setItem(STORAGE_KEYS.sessions, "[]");
	quarantine(store, {
		key: STORAGE_KEYS.sessions,
		reason: "session_invalid:additionalProperties",
		path: "$[0].ext.chat.messages[0].proposal.entity",
		raw: JSON.stringify(session)
	});
	const loaded = loadSessionsJson();
	assert.equal(loaded.length, 1);
	assert.equal((loaded[0] as { id: string }).id, "session-restaurant-1");
	assert.equal(readQuarantine(store).length, 0);

	const store2 = memoryStorage();
	useStorageForTests(store2);
	store2.setItem(STORAGE_KEYS.sessions, "[]");
	quarantine(store2, {
		key: STORAGE_KEYS.sessions,
		reason: "replaced_by_import",
		raw: JSON.stringify(session)
	});
	const res = restoreQuarantinedSession(0, store2);
	assert.deepEqual(res, { ok: true, id: "session-restaurant-1" });
	assert.equal(readQuarantine(store2).length, 0);
	useStorageForTests(null);
});

test("Item 3 & 7: EditorY Markdown builds real blog post Preview page without user prompt title or English stub", () => {
	const md = [
		"---",
		"title: Масленица 2026 в «Берёзке»",
		"description: Праздничное меню блинов и самоварный чай всю неделю.",
		"slug: maslenitsa-2026",
		"---",
		"",
		"## Меню блинов",
		"Подаём гречишные и пшеничные блины с икрой, мёдом и сметаной.",
		"",
		"## Живая музыка",
		"Каждый вечер с 19:00 играет ансамбль народных инструментов."
	].join("\n");

	assert.equal(extractEditoryTitle(md), "Масленица 2026 в «Берёзке»");
	const parsed = parseEditoryMarkdown(md);
	assert.equal(parsed.sections.length, 2);
	const page = pageFromEditoryMarkdown("/blog/maslenitsa-2026", md, "blog-maslenitsa-2026", "ru");
	assert.equal(page.title, "Масленица 2026 в «Берёзке»");
	assert.equal(isEditoryArticlePage(page), true);
	assert.equal(page.blocks[0]?.item, "article-simple");
	const props = page.blocks[0]?.props as { title: string; sections: Array<{ title: string; description: string }> };
	assert.equal(props.title, "Масленица 2026 в «Берёзке»");
	assert.match(props.sections[0]!.description, /гречишные/);

	const generatedMd = markdownFromPage("/catalog", emptyPage({ title: "Каталог Ceramix", locale: "ru", id: "page-catalog" }), "Каталог");
	assert.doesNotMatch(generatedMd, /Write structured copy, quotes, and figures/);
	assert.match(generatedMd, /Каталог Ceramix/);
});

test("Item 4 & 7: Build prompt teaches valid contactForm leads fields/inputTypes and first-turn multi-page sitePages", () => {
	assert.match(SYSTEM_BUILD, /name.*email.*phone.*company.*message.*source/i);
	assert.match(SYSTEM_BUILD, /"text".*"email".*"tel".*"textarea"/);
	assert.match(SYSTEM_BUILD, /first turn/i);
	const ext = buildStarterCmsExtension("Berezka");
	const summary = summarizeEntityForPrompt(ext) as { contactFormSchema?: { validInputTypes: string[]; fields: Array<{ name: string; required: boolean }> } };
	assert.ok(summary.contactFormSchema);
	assert.deepEqual(summary.contactFormSchema.validInputTypes, ["text", "email", "tel", "textarea"]);
	assert.ok(summary.contactFormSchema.fields.some((f) => f.name === "email" && f.required));
});

test("Item 5 & 6: buildSummary lists changed pages in plain language and keeps gate codes in technicalNotes", () => {
	const page = emptyPage({ title: "Ceramix", locale: "en", id: "p1" });
	const routes = collectProposalRoutes({ targetRoute: "/catalog", sitePages: { "/about": page }, editory: { "/blog/post-1": "# Post" } });
	assert.deepEqual(routes, ["/catalog", "/about", "/blog/post-1"]);
	const out = formatBuildSummary({
		page,
		diff: [{ scope: "page", change: "changed", paths: ["/title"] }],
		warnings: ["entity_invalid: missing email"],
		targetRoute: "/catalog",
		sitePages: { "/contact": page }
	}, tEn);
	assert.match(out.text, /\/catalog, \/contact/);
	assert.doesNotMatch(out.text, /entity_invalid|gateClean|gateFixed/i);
	assert.deepEqual(out.technicalNotes, ["entity_invalid: missing email"]);
});

test("Item 8: formatLocalizedRunError names the provider on 401 provider_unauthorized", () => {
	const enMsg = formatLocalizedRunError("provider_unauthorized", "The provider rejected authentication.", "grok-4.20", tEn, undefined, "openrouter");
	assert.match(enMsg, /OpenRouter/);
	assert.match(enMsg, /key|Settings/i);
	const ruMsg = formatLocalizedRunError("provider_unauthorized", "The provider rejected authentication.", "grok-4.20", tRu, undefined, "openrouter");
	assert.match(ruMsg, /OpenRouter/);
	assert.match(ruMsg, /ключ/i);
	const xaiMsg = formatLocalizedRunError("provider_unauthorized", "The provider rejected authentication.", "grok-4.20", tEn, undefined, "xai");
	assert.match(xaiMsg, /xAI/);
});
