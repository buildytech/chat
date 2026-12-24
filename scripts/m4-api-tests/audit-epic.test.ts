import assert from "node:assert/strict";
import { test } from "node:test";
import { emptyPage } from "../../packages/builder-core/src/index.ts";
import { SYSTEM_BUILD, buildStarterCmsExtension, summarizeEntityForPrompt } from "../../packages/chat-agent/src/index.ts";
import { sessionDefIssues } from "../../packages/page-contract/src/session.ts";
import { loadSessionsJson, restoreQuarantinedSession, useStorageForTests } from "../../apps/chat-web/src/lib/browser/persist.ts";
import { STORAGE_KEYS, quarantine, readQuarantine, type StorageLike } from "../../apps/chat-web/src/lib/browser/storage-v1.ts";
import { contactFormInsertIndex, extractEditoryTitle, hasMeaningfulEditoryMarkdown, isEditoryArticlePage, isStarterStubPage, markdownFromPage, pageFromEditoryMarkdown, parseEditoryMarkdown, resolvePreviewContactForm } from "../../apps/chat-web/src/lib/entity/editory-preview.ts";
import { collectProposalRoutes, formatBuildSummary, formatLocalizedRunError, savedProposalRoutes, splitLegacyGateNotes, splitSavedReplySummary } from "../../apps/chat-web/src/modules/chat/core/summary-format.ts";
import { prepareEntityExport } from "../../apps/chat-web/src/lib/page-store/entity-pack.ts";
import { classifyProviderFailure } from "../../packages/provider-xai/src/errors.ts";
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
	assert.doesNotMatch(out.text, /Written:|blocks:|header-simple|Changes:/);
	assert.ok(out.technicalNotes.some((note) => note.startsWith('Written: "Ceramix"')));
	assert.deepEqual(out.technicalNotes.filter((note) => !/^(Written|Changes):/.test(note)), ["entity_invalid: missing email"]);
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

test("Follow-up 1: prepareEntityExport handles Proxy-wrapped page and entity without DataCloneError", () => {
	const rawPage = emptyPage({ title: "Берёзка", locale: "ru", id: "p-proxy" });
	const rawExt = buildStarterCmsExtension("Берёзка");
	const proxiedPage = new Proxy(rawPage, {});
	const proxiedExt = new Proxy(rawExt, {});
	const prepared = prepareEntityExport(proxiedPage, proxiedExt);
	assert.equal(prepared.resolvedPage.title, "Берёзка");
	assert.ok(prepared.entityJson && prepared.entityJson.includes('"version": 3'));
	assert.ok(prepared.fingerprint);
});

test("Follow-up 2: isStarterStubPage detects legacy blog placeholder so Content article replaces it in Preview", () => {
	const legacyStub = {
		version: 2 as const,
		id: "page-blog-maslenitsa-2026",
		slug: "blog-maslenitsa-2026",
		title: "blog-maslenitsa-2026",
		locale: "en",
		blocks: [
			{
				id: "hero-blog-maslenitsa-2026",
				item: "hero-simple",
				props: {
					badge: "blog-maslenitsa-2026",
					title: "blog-maslenitsa-2026 — Сделай многостраничный сайт ресторана «Берёзка»:",
					description: "Editable blog-maslenitsa-2026 page ready for UI8Kit sections and rich EditorY content.",
					ctaText: "Back to Home",
					ctaHref: "/"
				}
			}
		]
	};
	assert.equal(isStarterStubPage(legacyStub), true);
	assert.equal(hasMeaningfulEditoryMarkdown("# Масленица\nБлины с икрой"), true);
	assert.equal(hasMeaningfulEditoryMarkdown("Write structured copy, quotes, and figures for /catalog with EditorY"), false);
});

test("Follow-up 3: resolvePreviewContactForm provides a fallback form on /contact for existing saved projects", () => {
	const ruPage = emptyPage({ title: "Контакты — Берёзка", locale: "ru", id: "p-contact" });
	const formRu = resolvePreviewContactForm("/contact", null, ruPage);
	assert.ok(formRu);
	assert.equal(formRu.endpoint, "/contact");
	assert.equal(formRu.fields.length, 3);
	assert.equal(formRu.submitLabel, "Отправить");
	assert.equal(resolvePreviewContactForm("/about", null, ruPage), null);

	const enPage = emptyPage({ title: "Contact", locale: "en", id: "p-contact-en" });
	const formEn = resolvePreviewContactForm("/contact", undefined, enPage);
	assert.ok(formEn);
	assert.equal(formEn.submitLabel, "Send message");
});

test("Follow-up 4: splitLegacyGateNotes moves inline gate codes from old replies to Details and new errors stay plain", () => {
	const oldReply = [
		"Записано: «Берёзка», блоков: 3.",
		"Проверка: исправлено ошибок после отказа гейта: 2 (entity_invalid; props_invalid)."
	].join("\n");
	const split = splitLegacyGateNotes(oldReply);
	// The legacy "Written" line lists block identifiers, so it moves to Details as well.
	assert.equal(split.cleanText, "");
	assert.ok(split.extractedNotes.some((note) => note.startsWith("Записано: «Берёзка»")));
	assert.equal(split.extractedNotes.length, 2);
	assert.ok(split.extractedNotes.some((note) => /entity_invalid/.test(note)));

	const writeInvalid = formatLocalizedRunError("write_invalid", "invalid", "grok-4.20", tEn);
	assert.doesNotMatch(writeInvalid, /write_invalid/);
	const writeStuck = formatLocalizedRunError("write_stuck", "stuck", "grok-4.20", tRu);
	assert.doesNotMatch(writeStuck, /write_stuck/);
});

test("Follow-up 5: chat i18n does not override sidebar.newChat with New chat", () => {
	assert.equal((chatEn as { overrides?: Record<string, string> }).overrides?.["sidebar.newChat"], undefined);
	assert.equal((chatRu as { overrides?: Record<string, string> }).overrides?.["sidebar.newChat"], undefined);
});

test("Follow-up 6: classifyProviderFailure names the provider on 401 when providerName is passed", () => {
	const or401 = classifyProviderFailure(401, "invalid key", "OpenRouter");
	assert.equal(or401.code, "provider_unauthorized");
	assert.match(or401.message, /OpenRouter/);
	assert.match(or401.message, /API key/i);
	const xai401 = classifyProviderFailure(401, "invalid key", "xAI");
	assert.match(xai401.message, /xAI/);
});

test("Follow-up 7: saved replies with inline block identifiers show plain page text, technical lines go to Details", () => {
	const saved = [
		'Written: "Берёзка", blocks: 10 (header-simple inline, hero-simple mediaEnd, footer-simple brandLinks).',
		'Changes: page: changed (/title); header-simple inline: added.',
		"Gate: errors fixed after a rejected write: 3 (unknown_entity_field /entity/mutations/contactForm/fields/2/name)."
	].join("\n");
	const split = splitSavedReplySummary(saved);
	assert.equal(split.cleanText, "");
	assert.equal(split.extractedNotes.length, 3);
	assert.equal(split.writtenTitle, "Берёзка");
	assert.equal(split.hasPagesLine, false);

	const newer = 'Pages updated: /, /menu, /contact.\nWritten: "Зерно", blocks: 7 (header-simple inline).';
	const splitNewer = splitSavedReplySummary(newer);
	assert.equal(splitNewer.cleanText, "Pages updated: /, /menu, /contact.");
	assert.equal(splitNewer.hasPagesLine, true);
	assert.deepEqual(savedProposalRoutes({ sitePages: { "/menu": {}, "/contact": {} }, editory: { "/posts/a": "" } }), ["/", "/menu", "/contact", "/posts/a"]);
	assert.deepEqual(savedProposalRoutes({}), []);
});

test("Follow-up 8: contact form shows for a saved contact page kept under / and is placed before the footer", () => {
	const contact = { ...emptyPage({ title: "Контакты", locale: "ru", id: "p-contact" }), slug: "contact" };
	const form = resolvePreviewContactForm("/", null, contact);
	assert.ok(form);
	assert.equal(form.submitLabel, "Отправить");
	const home = { ...emptyPage({ title: "Берёзка", locale: "ru", id: "p-home" }), slug: "home" };
	assert.equal(resolvePreviewContactForm("/", null, home), null);
	const menu = { ...emptyPage({ title: "Меню", locale: "ru", id: "p-menu" }), slug: "contact" };
	assert.equal(resolvePreviewContactForm("/menu", null, menu), null);
	assert.equal(contactFormInsertIndex([{ item: "header-simple" }, { item: "cta-simple" }, { item: "footer-simple" }]), 2);
	assert.equal(contactFormInsertIndex([{ item: "header-simple" }]), 1);
});
