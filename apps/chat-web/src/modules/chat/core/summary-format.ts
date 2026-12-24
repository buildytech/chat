/**
 * Pure formatting helpers for plain-language Build summaries and provider 401 errors (Node-testable, zero Svelte imports).
 */
import type { DiffEntry } from "@buildytech/builder-core";
import { buildSummaryFacts, getChatModel, type RunTrace } from "@buildytech/chat-agent";
import type { PageV2 } from "@buildytech/page-contract";
import { firstReason, type RejectedIssue } from "./reason.ts";

type Translate = (key: string) => string;

export function collectProposalRoutes(input: {
	targetRoute?: string;
	sitePages?: Record<string, unknown>;
	editory?: Record<string, unknown>;
}): string[] {
	const routes = new Set<string>();
	routes.add(input.targetRoute?.trim() || "/");
	for (const route of Object.keys(input.sitePages ?? {})) routes.add(route);
	for (const route of Object.keys(input.editory ?? {})) routes.add(route);
	return [...routes];
}

function changes(diff: readonly DiffEntry[], translate: Translate): string {
	return diff
		.map((entry) => {
			const what = entry.scope === "page" ? translate("summary.page") : `${entry.item ?? entry.id ?? "?"}${entry.variant ? ` ${entry.variant}` : ""}`;
			return `${what}: ${translate(`summary.change.${entry.change}`)}`;
		})
		.join("; ");
}

export function formatBuildSummary(
	input: {
		page: PageV2;
		diff: readonly DiffEntry[];
		trace?: RunTrace;
		warnings: readonly string[];
		targetRoute?: string;
		sitePages?: Record<string, unknown>;
		editory?: Record<string, unknown>;
	},
	translate: Translate
): { text: string; technicalNotes: string[] } {
	const facts = buildSummaryFacts(input.page, input.trace);
	const routes = collectProposalRoutes(input);
	const lines: string[] = [];
	if (facts.editFields) lines.push(translate("summary.editFields"));
	lines.push(translate("summary.pagesUpdated").replace("{routes}", routes.join(", ")));
	// Block identifiers and per-block change lists are technical: they go to Details, the reply stays plain language.
	const technicalNotes: string[] = [
		translate("summary.written").replace("{title}", facts.title).replace("{count}", String(facts.blocks.length)).replace("{blocks}", facts.blocks.join(", ") || "—")
	];
	if (input.diff.length) technicalNotes.push(translate("summary.changed").replace("{changes}", changes(input.diff, translate)));
	technicalNotes.push(...input.warnings);
	if (facts.fixed.length) {
		technicalNotes.push(translate("summary.gateFixed").replace("{count}", String(facts.fixed.length)).replace("{issues}", facts.fixed.join("; ")));
	}
	return { text: lines.join("\n"), technicalNotes };
}

function providerDisplayName(providerId?: string | null): string {
	if (providerId === "openrouter") return "OpenRouter";
	if (providerId === "xai") return "xAI";
	return providerId ? providerId : "Provider";
}

export function formatLocalizedRunError(
	code: string | undefined,
	message: string,
	modelId: string,
	translate: Translate,
	issues?: readonly RejectedIssue[],
	providerId?: string | null
): string {
	const label = getChatModel(modelId)?.label ?? modelId;
	if (code === "runtime_timeout") return translate("runtime.timeout").replace("{code}", code);
	if (code === "runtime_platform_error") return translate("runtime.platformError").replace("{code}", code);
	if (code === "model_tools_unavailable" || code === "multi_agent_tools_unavailable") {
		return translate("runtime.modelToolsUnavailable").replace("{label}", label);
	}
	if (code === "client_outdated") return translate("runtime.clientOutdated");
	if (code === "model_too_slow") return translate("runtime.modelTooSlow").replace("{label}", label);
	if (code === "model_not_enabled_on_account") return translate("runtime.modelNotOnKey").replace("{label}", label).replace("{id}", modelId);
	if (code === "tools_unsupported") return translate("runtime.toolsUnsupported");
	if (code === "xai_runtime_unreachable") return translate("runtime.unreachable");
	if (code === "provider_unauthorized") {
		const provider = providerDisplayName(providerId);
		return translate("runtime.providerUnauthorized").replaceAll("{provider}", provider);
	}
	if (code === "provider_limit") return translate("runtime.providerLimit");
	if (code === "model_not_approved") return translate("runtime.modelNotApproved");
	if (code === "openrouter_key_missing") return translate("runtime.openRouterMissing");
	if (code === "aborted") return translate("runtime.cancelled");
	if (code === "write_invalid") return translate("run.writeInvalid").replace("{code}", code).replace("{reason}", firstReason(issues, translate)).replace(/\s{2,}/g, " ");
	if (code === "write_stuck") return translate("run.writeStuck").replace("{code}", code).replace("{reason}", firstReason(issues, translate)).replace(/\s{2,}/g, " ");
	if (code === "fields_external_error") return translate("run.fieldsExternal");
	if (code?.startsWith("fields_")) return translate("run.fieldsFailed");
	if (code === "build_no_proposal") return translate("run.buildNoProposal");
	if (code === "no_answer") return translate("run.noAnswer").replace("{code}", code);
	return message;
}

/** Summary lines with block identifiers or gate codes, in English and Russian, as written by older and current builds. */
const TECHNICAL_SUMMARY_LINE = /^(?:Gate:|Проверка:|Written:\s*["«]|Записано:\s*["«]|Changes:|Изменения:)/i;
const WRITTEN_TITLE = /^(?:Written|Записано):\s*["«](.+?)["»]/i;
const PAGES_LINE = /^(?:Pages updated:|Обновлены страницы:)/i;

export type SavedReplySummary = {
	cleanText: string;
	extractedNotes: string[];
	/** Title from a removed "Written" line, used to phrase a plain reply when nothing plain remains. */
	writtenTitle: string | null;
	hasPagesLine: boolean;
};

/**
 * Split a saved Build reply into plain text and technical notes. Works for replies saved by older builds
 * (inline "Written: ..., blocks: ...", "Changes: ...", "Gate: ...") and for newer ones. Display only: stored text is untouched.
 */
export function splitSavedReplySummary(text: string): SavedReplySummary {
	const extractedNotes: string[] = [];
	const kept: string[] = [];
	let writtenTitle: string | null = null;
	let hasPagesLine = false;
	for (const line of text.split("\n")) {
		const trimmed = line.trim();
		if (TECHNICAL_SUMMARY_LINE.test(trimmed)) {
			extractedNotes.push(trimmed);
			const title = WRITTEN_TITLE.exec(trimmed)?.[1]?.trim();
			if (title && !writtenTitle) writtenTitle = title;
		} else {
			if (PAGES_LINE.test(trimmed)) hasPagesLine = true;
			kept.push(line);
		}
	}
	return {
		cleanText: kept.join("\n").replace(/\n{3,}/g, "\n\n").trim(),
		extractedNotes,
		writtenTitle,
		hasPagesLine
	};
}

/** Move legacy inline gate-fix lines from older saved replies into Details so chat bubbles stay plain language. */
export function splitLegacyGateNotes(text: string): { cleanText: string; extractedNotes: string[] } {
	const { cleanText, extractedNotes } = splitSavedReplySummary(text);
	return { cleanText, extractedNotes };
}

/** Routes a saved proposal changed, from its stored target route, sitePages and EditorY pages. */
export function savedProposalRoutes(proposal: {
	targetRoute?: string;
	sitePages?: Record<string, unknown>;
	editory?: Record<string, unknown>;
} | null | undefined): string[] {
	if (!proposal) return [];
	const routes = new Set<string>();
	if (proposal.targetRoute?.trim()) routes.add(proposal.targetRoute.trim());
	const sitePages = Object.keys(proposal.sitePages ?? {});
	const editory = Object.keys(proposal.editory ?? {});
	if (sitePages.length || editory.length || proposal.targetRoute?.trim()) routes.add("/");
	for (const route of sitePages) routes.add(route);
	for (const route of editory) routes.add(route);
	return [...routes];
}
