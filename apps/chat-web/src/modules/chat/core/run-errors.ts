import { t } from "../../../lib/i18n/dictionary";
import type { RejectedIssue } from "./reason.ts";
import { formatLocalizedRunError } from "./summary-format.ts";

export function localizedRunError(
	code: string | undefined,
	message: string,
	modelId: string,
	issues?: readonly RejectedIssue[],
	providerId?: string | null
): string {
	return formatLocalizedRunError(code, message, modelId, t, issues, providerId);
}
