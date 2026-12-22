import type { AgentFailure, AgentMode, AgentReply, RunUsage } from "@buildytech/chat-agent";
import type { PageV2 } from "@buildytech/page-contract";
import type { EntityProjectExtension } from "@buildytech/page-contract/entity";
import { appCandidate, appModelIds, contractFingerprint } from "@buildytech/chat-agent";
import { noteRuntimeFiles } from "../../../lib/runtime-files.ts";
import { noteRuntimeHost } from "../../../lib/runtime-host.ts";
import { noteRuntimePreview } from "./runtime-preview.ts";
import { noteRuntimeSave } from "./runtime-save.ts";
import { noteRuntimeSignIn } from "./runtime-sign-in.ts";

type XaiClientStatus = {
	runtime: string;
	ready: boolean;
	liveModel: boolean;
	code: string;
	key?: { present: boolean; source?: string | null };
	models?: {
		candidate: string | null;
		chatIds?: string[];
		imageIds?: string[];
		listed?: boolean;
		toolCallingProven?: boolean;
	};
	error?: { code: string; message: string };
	/** What the host runs (ADR 0065); web hosts send none (the runtime runs the loop). */
	capabilities?: { loop: "server" | "client"; files: boolean; saveFile: boolean; signIn?: string[]; keys?: string[]; settings?: string[] };
	/** Every provider of the desktop host and its state (contract/runtime-http/providers.schema.json, ADR 0068); web hosts send none. */
	providers?: Array<{ id: string; state: string; key: { present: boolean; source?: string | null }; roles: string[]; models: { chat: string[]; image: string[] }; pending?: boolean }>;
	/** The desktop's provider (contract/runtime-http/provider.schema.json, ADR 0067); web hosts send none (xAI). */
	provider?: { id: "xai" | "openrouter"; signedIn: boolean; pending: boolean };
	/** The desktop host's name, version and platform (contract/runtime-http/host.schema.json); web hosts send none. */
	host?: { kind: "desktop"; version: string; os: string; arch: string };
};

/** The last status read: a host that runs no loop (`capabilities.loop: "client"`) gets its turns run here (local-turn). */
let lastStatus: XaiClientStatus | null = null;

export type XaiRunResponse = (AgentReply | AgentFailure) & {
	modelId?: string;
	requestedModelId?: string;
	usage?: RunUsage;
	toolCallingProven?: boolean;
	liveXai?: boolean;
	liveModel?: boolean;
	path?: string;
	runId?: string;
	runTrace?: import("@buildytech/chat-agent").RunTrace;
	toolsUsed?: string[];
};

/** One agent turn (ADR 0034): the page document the agent edits, what the author sees, the selection, the dialogue. */
export type TurnRequest = {
	scenario?: import("@buildytech/chat-agent").ScenarioRef;
	modelId: string;
	brief: string;
	mode: AgentMode;
	screenId?: string | null;
	expectedRevision: number;
	currentPage: PageV2;
	shownPage?: PageV2 | null;
	scopeBlockIds?: string[];
	conversation?: Array<{ role: "user" | "assistant"; text: string }>;
	/** Prompt-cache routing key of the chat (hash of its session id): every turn of the chat goes to one xAI server. */
	cacheKey?: string;
	/** The author's date and time zone from this browser (ADR 0066). */
	today?: { date: string; timeZone: string };
	/** Active CMS ext.entity (Site Graph & forms) of the project, when attached (ADR 0075). */
	entity?: EntityProjectExtension;
	activeRoute?: string;
	sitePages?: Record<string, PageV2>;
	editory?: Record<string, string>;
};

/**
 * A desktop signed in with OpenRouter lists OpenRouter's model ids; the app keeps its own ids (selector, scenarios,
 * manifests), so the status is read in them: `x-ai/grok-4.20` serves both Grok 4.20 ids, `x-ai/grok-4.7` Grok 4.7.
 */
export function openRouterStatus(body: XaiClientStatus): XaiClientStatus {
	if (body?.provider?.id !== "openrouter" || !body.models) return body;
	const chatIds = appModelIds(body.models.chatIds ?? []);
	return { ...body, models: { ...body.models, chatIds, candidate: appCandidate(body.models.candidate) } };
}

function runtimeBase(): string {
	return "/runtime";
}

export async function fetchXaiStatus(signal?: AbortSignal): Promise<XaiClientStatus> {
	try {
		const res = await fetch(`${runtimeBase()}/v1/status`, {
			signal,
			credentials: "same-origin",
			cache: "no-store",
			headers: { Accept: "application/json" }
		});
		const body = openRouterStatus((await res.json()) as XaiClientStatus);
		const code =
			body.code ||
			(res.ok ? "ok" : res.status === 404 ? "xai_runtime_unreachable" : "xai_status_error");
		lastStatus = {
			...body,
			liveModel: Boolean(body.liveModel ?? body.ready),
			ready: Boolean(body.ready),
			code
		};
		noteRuntimeFiles(body.capabilities?.files === true);
		noteRuntimeSave(body.capabilities?.saveFile === true);
		noteRuntimeHost(body.host);
		noteRuntimePreview(body.host);
		noteRuntimeSignIn(body.capabilities?.signIn, body.provider);
		return lastStatus;
	} catch {
		lastStatus = null;
		noteRuntimeSave(false);
		noteRuntimeFiles(false);
		noteRuntimeHost(null);
		noteRuntimePreview(null);
		noteRuntimeSignIn(undefined, undefined);
		return {
			runtime: "xai-grok",
			ready: false,
			liveModel: false,
			code: "xai_runtime_unreachable"
		};
	}
}

/** Error codes this app's runtime emits itself (http.ts). Anything else is platform text. */
const OWN_RUNTIME_CODES = new Set([
	"model_too_slow",
	"client_outdated",
	"xai_api_key_missing",
	"openrouter_key_missing",
	"model_not_approved",
	"provider_limit",
	"xai_runtime_not_ready",
	"invalid_json",
	"too_large",
	"not_found",
	"basic_auth_required",
	"basic_auth_required_before_shared_bind",
	"unauthorized"
]);

type RuntimeBody = (XaiRunResponse | { error?: { code?: string; message?: string }; ok?: boolean }) | null;

async function readRuntimeBody(res: Response): Promise<RuntimeBody> {
	const text = await res.text().catch(() => "");
	if (!text) return null;
	try {
		const parsed: unknown = JSON.parse(text);
		return parsed && typeof parsed === "object" ? (parsed as RuntimeBody) : null;
	} catch {
		return null;
	}
}

/** Map a non-runtime failure to a stable code. 504 / FUNCTION_INVOCATION_TIMEOUT means the host timed out. */
function platformCode(status: number, code?: string): string {
	if (status === 504 || /TIMEOUT/i.test(code ?? "")) return "runtime_timeout";
	if (status === 404) return "xai_runtime_unreachable";
	return "runtime_platform_error";
}

/** The body of POST /v1/run; the desktop host's local turn reads the same object. */
export function runBody(ctx: TurnRequest): Record<string, unknown> {
	return {
		...(ctx.scenario ? { scenario: ctx.scenario } : {}),
		modelId: ctx.modelId,
		contract: contractFingerprint(),
		brief: ctx.brief,
		screenId: ctx.screenId ?? null,
		expectedRevision: ctx.expectedRevision,
		currentPage: ctx.currentPage,
		shownPage: ctx.shownPage ?? null,
		scopeBlockIds: ctx.scopeBlockIds?.length ? ctx.scopeBlockIds : undefined,
		conversation: ctx.conversation ?? [],
		mode: ctx.mode,
		...(ctx.cacheKey ? { cacheKey: ctx.cacheKey } : {}),
		...(ctx.today ? { today: ctx.today } : {})
	};
}

/** `roleStatus`: the status of the role's provider (ADR 0068); a local turn sends to that provider. */
async function sendRun(ctx: TurnRequest, signal?: AbortSignal, roleStatus?: XaiClientStatus): Promise<Response> {
	const status = roleStatus ?? lastStatus;
	if (status?.capabilities?.loop === "client") {
		const { runLocalTurn } = await import("./local-turn.ts");
		// the wire body (undefined fields dropped, a copy): what the runtime would read
		return runLocalTurn(JSON.parse(JSON.stringify(runBody(ctx))), status, signal);
	}
	return fetch(`${runtimeBase()}/v1/run`, {
		method: "POST",
		credentials: "same-origin",
		cache: "no-store",
		headers: { "Content-Type": "application/json", Accept: "application/json" },
		body: JSON.stringify(runBody(ctx)),
		signal
	});
}

export async function runXaiTurn(ctx: TurnRequest, signal?: AbortSignal, roleStatus?: XaiClientStatus): Promise<XaiRunResponse> {
	try {
		const res = await sendRun(ctx, signal, roleStatus);
		const body = await readRuntimeBody(res);
		if (body && "ok" in body && typeof body.ok === "boolean") return body as XaiRunResponse;
		const runtimeError = body && "error" in body ? body.error : undefined;
		// Only this app's runtime codes pass through. Platform errors (Vercel timeouts,
		// "An error occurred with your deployment") become a stable code, never raw text.
		const own = runtimeError?.code && OWN_RUNTIME_CODES.has(runtimeError.code);
		return {
			ok: false,
			code: own ? runtimeError!.code! : platformCode(res.status, runtimeError?.code),
			message: own ? runtimeError?.message || "The xAI run could not be completed." : "The app host returned an error.",
			modelId: ctx.modelId,
			requestedModelId: ctx.modelId
		};
	} catch (err) {
		if (err instanceof Error && err.name === "AbortError") {
			return {
				ok: false,
				code: "aborted",
				message: "The run was cancelled. Usage is unknown, not zero.",
				modelId: ctx.modelId,
				requestedModelId: ctx.modelId
			};
		}
		return {
			ok: false,
			code: "xai_runtime_unreachable",
			message: "Protected xAI runtime is not reachable from this app.",
			modelId: ctx.modelId,
			requestedModelId: ctx.modelId
		};
	}
}
