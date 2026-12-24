<script lang="ts">
	// Slot preview.review: the pending proposal's Apply / Discard, or the line that the last one was applied.
	import Group from "$registry/compose/Group.svelte";
	import Button from "$registry/kit/ui/button/Button.svelte";
	import Text from "$registry/kit/ui/text/Text.svelte";
	import { t } from "$lib/i18n/dictionary";
	import { hasUnappliedProposal } from "$lib/page-store";
	import { previewSettings } from "$lib/browser/preview-settings.svelte";
	import { applyProposal, discardProposal, getSelectedSession, isPendingProposal, proposalStatus } from "../core";
	import { collectProposalRoutes } from "../core/build-summary";

	const unapplied = $derived(hasUnappliedProposal());
	const pendingTargetLabel = $derived.by(() => {
		const pending = getSelectedSession()?.messages.slice().reverse().find((m) => m.mode !== "ask" && m.proposal && isPendingProposal(m.proposal))?.proposal;
		const routes = collectProposalRoutes({ targetRoute: pending?.targetRoute, sitePages: pending?.sitePages, editory: pending?.editory });
		return routes.length > 1 ? t("proposal.targetPages").replace("{routes}", routes.join(", ")) : t("proposal.targetPage").replace("{route}", routes[0] ?? "/");
	});
	const clean = $derived(previewSettings.hideServiceLabels);
	const appliedLabel = $derived.by(() => {
		const last = getSelectedSession()
			?.messages.slice()
			.reverse()
			.find((message) => message.proposal);
		return last?.proposal && proposalStatus(last.proposal) === "applied" && !unapplied ? t("proposal.applied") : "";
	});
</script>

{#if unapplied}
	<Group class="items-center justify-between gap-2 rounded border border-border bg-muted px-2 py-2">
		<Text tag="span" class="text-xs text-muted-foreground" data-slot="proposal-review-target">{t("proposal.notApplied")} · {pendingTargetLabel}</Text>
		<Group class="gap-2">
			<Button class="rounded bg-foreground px-3 py-2 text-sm text-background hover:bg-foreground/90" onclick={() => applyProposal()}>
				<Text tag="span">{t("proposal.apply")}</Text>
			</Button>
			<Button class="rounded border border-border px-3 py-2 text-sm text-foreground hover:bg-accent" onclick={() => discardProposal()}>
				<Text tag="span">{t("proposal.discard")}</Text>
			</Button>
		</Group>
	</Group>
{:else if appliedLabel && !clean}
	<Group class="items-center justify-between gap-2 rounded border border-border bg-muted px-2 py-2">
		<Text tag="span" class="text-xs text-muted-foreground">{appliedLabel}</Text>
	</Group>
{/if}
