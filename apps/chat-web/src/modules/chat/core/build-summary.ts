import { t } from "../../../lib/i18n/dictionary";
import { collectProposalRoutes, formatBuildSummary } from "./summary-format.ts";

export { collectProposalRoutes };

export function buildSummary(input: Parameters<typeof formatBuildSummary>[0]): { text: string; technicalNotes: string[] } {
	return formatBuildSummary(input, t);
}
