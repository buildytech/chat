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
	lines.push(translate("summary.written").replace("{title}", facts.title).replace("{count}", String(facts.blocks.length)).replace("{blocks}", facts.blocks.join(", ") || "—"));
	if (input.diff.length) lines.push(translate("summary.changed").replace("{changes}", changes(input.diff, translate)));
	const technicalNotes: string[] = [...input.warnings];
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

const LEGACY_GATE_LINE = /^(?:Gate:\s*errors fixed after a rejected write:|Проверка:\s*исправлено ошибок после отказа гейта:)/i;

/** Move legacy inline gate-fix lines from older saved replies into Details so chat bubbles stay plain language. */
export function splitLegacyGateNotes(text: string): { cleanText: string; extractedNotes: string[] } {
	const extractedNotes: string[] = [];
	const kept: string[] = [];
	for (const line of text.split("\n")) {
		if (LEGACY_GATE_LINE.test(line.trim())) {
			extractedNotes.push(line.trim());
		} else {
			kept.push(line);
		}
	}
	return {
		cleanText: kept.join("\n").replace(/\n{3,}/g, "\n\n").trim(),
		extractedNotes
	};
}
