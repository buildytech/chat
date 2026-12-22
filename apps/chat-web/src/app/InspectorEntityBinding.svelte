<!--
  Read-only Entity v3 binding view for the selected block (ADR 0075, Phase 1).
  Renders nothing when the active project has no ext.entity binding for this block.
-->
<script lang="ts">
	import Badge from "$registry/compose/Badge.svelte";
	import Disclosure from "$registry/compose/Disclosure.svelte";
	import Group from "$registry/compose/Group.svelte";
	import Stack from "$registry/compose/Stack.svelte";
	import Summary from "$registry/compose/Summary.svelte";
	import Text from "$registry/compose/Text.svelte";
	import { summarizeBlockEntityBinding } from "@buildytech/builder-core/entity";
	import { t } from "$lib/i18n/dictionary";
	import { getSelectedProject } from "$lib/project";

	let { blockId }: { blockId: string } = $props();

	const summary = $derived.by(() => {
		const project = getSelectedProject();
		return summarizeBlockEntityBinding(project?.ext.entity, blockId);
	});
	const mappingsText = $derived(
		summary
			? summary.mappings
					.map((row) => `${row.target} <- ${row.source}${row.formatter ? ` [${row.formatter}]` : ""}`)
					.join("\n")
			: ""
	);
</script>

{#if summary}
	<Disclosure variant="ghost" open data-slot="inspector-entity-binding" data-entity-collection={summary.collection} data-entity-mode={summary.mode}>
		<Summary size="sm">{t("inspector.entity.title")}</Summary>
		<Stack align="stretch" gap="2" class="pt-2">
			<Group gap="2" class="flex-wrap">
				<Badge size="sm" variant="ghost">{summary.mode}</Badge>
				<Badge size="sm" variant="ghost">{summary.collection}</Badge>
			</Group>
			{#if summary.querySummary}
				<Text tag="p" class="text-xs text-muted-foreground">{t("inspector.entity.query")}: {summary.querySummary}</Text>
			{/if}
			<Text tag="p" class="whitespace-pre-line font-mono text-xs text-muted-foreground">{mappingsText}</Text>
		</Stack>
	</Disclosure>
{/if}
