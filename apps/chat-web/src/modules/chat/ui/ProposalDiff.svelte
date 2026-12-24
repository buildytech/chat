<!--
  A proposal as a per-block diff against the page the author sees (ADR 0034): added, removed, moved and changed blocks
  and page fields, one row each, with its status. Build proposals are applied or discarded here; Ask is read-only and has
  no actions (an Ask proposal of an older chat shows its rows only). The rows come from the diff, never from model text.
-->
<script lang="ts">
	import Button from "$registry/kit/ui/button/Button.svelte";
	import Group from "$registry/compose/Group.svelte";
	import Stack from "$registry/compose/Stack.svelte";
	import Text from "$registry/kit/ui/text/Text.svelte";
	import { t } from "$lib/i18n/dictionary";
	import { collectProposalRoutes } from "$modules/chat/core/build-summary";
	import { applyProposal, discardProposal, isPendingProposal, proposalStatus, type ChatMessage } from "$modules/chat/core";

	let { message, onApply, onDiscard }: { message: ChatMessage; onApply?: () => void; onDiscard?: () => void } = $props();

	const proposal = $derived(message.proposal);
	const status = $derived(proposal ? proposalStatus(proposal) : null);
	const pending = $derived(proposal ? isPendingProposal(proposal) : false);
	const ask = $derived(message.mode === "ask");
	const targetRoutes = $derived(proposal ? collectProposalRoutes({ targetRoute: proposal.targetRoute, sitePages: proposal.sitePages, editory: proposal.editory }) : []);
	const targetLabel = $derived(
		targetRoutes.length > 1
			? t("proposal.targetPages").replace("{routes}", targetRoutes.join(", "))
			: t("proposal.targetPage").replace("{route}", targetRoutes[0] ?? "/")
	);

	const statusLabel = $derived(
		status === "applied"
			? t("proposal.applied")
			: status === "discarded"
				? t("proposal.discarded")
				: status === "superseded"
					? t("proposal.superseded")
					: t("proposal.notApplied"),
	);
</script>

{#if proposal}
	<Stack align="stretch" class="gap-2" data-slot="proposal" data-status={status}>
		{#if !ask}
			<Text tag="p" class="text-xs font-medium text-muted-foreground" data-slot="proposal-target-route">{targetLabel}</Text>
		{/if}
		<!-- Block-by-block rows are listed in the message Details section, so the reply itself stays plain language. -->
		<Group class="flex-wrap items-center gap-2">
			<Text tag="span" class="text-xs text-muted-foreground">{statusLabel}</Text>
			{#if pending && !ask}
				<Button class="rounded bg-foreground px-3 py-1 text-sm text-background hover:bg-foreground/90" data-action="apply" onclick={() => (onApply ? onApply() : applyProposal())}>
					<Text tag="span">{t("proposal.apply")}</Text>
				</Button>
				<Button class="rounded border border-border px-3 py-1 text-sm text-foreground hover:bg-accent" data-action="discard" onclick={() => (onDiscard ? onDiscard() : discardProposal())}>
					<Text tag="span">{t("proposal.discard")}</Text>
				</Button>
			{/if}
		</Group>
	</Stack>
{/if}
