<!--
  Inspector slide-over (ADR 0024 step D, ADR 0075 Phase 3 UI): a fixed-width panel over the right edge of the
  preview with two tabs — Block (selected section props) and CMS (multi-page Site Graph & lead-form-simple).
-->
<script lang="ts">
	import { X } from "$lib/shell-icons";
	import Block from "$registry/compose/Block.svelte";
	import Button from "$registry/compose/Button.svelte";
	import Group from "$registry/compose/Group.svelte";
	import Stack from "$registry/compose/Stack.svelte";
	import Text from "$registry/compose/Text.svelte";
	import Title from "$registry/compose/Title.svelte";
	import { itemInfo } from "@buildytech/builder-core";
	import { t } from "$lib/i18n/dictionary";
	import { topLevelBlockId } from "$lib/inspector/geometry";
	import { inspectorPanel } from "$lib/inspector/panel.svelte";
	import { blocksOf, getCurrentPage, getSelectedBlockId } from "$lib/page-store";
	import { cn } from "$registry/utils/cn";
	import CmsSiteEditor from "./CmsSiteEditor.svelte";
	import InspectorPanel from "./InspectorPanel.svelte";

	let tab = $state<"block" | "cms">("block");

	const block = $derived.by(() => {
		const page = getCurrentPage();
		const blocks = page ? blocksOf(page) : [];
		const id = topLevelBlockId(blocks, getSelectedBlockId());
		return blocks.find((node) => node.id === id) ?? null;
	});
</script>

<Block
	tag="aside"
	id="creator-inspector"
	class="absolute inset-y-0 right-0 z-30 flex w-80 max-w-full flex-col border-l border-border bg-popover shadow-lg"
	aria-labelledby="inspector-slideover-title"
	data-slot="inspector-slideover"
>
	<Group class="h-10 shrink-0 items-center justify-between gap-2 border-b border-border px-2">
		<Title as={2} id="inspector-slideover-title" class="min-w-0 truncate text-xs font-semibold text-foreground">
			{tab === "cms"
				? t("cms.title")
				: block
					? t("inspector.on").replace("{title}", itemInfo(block.item)?.title ?? block.item)
					: t("inspector.title")}
		</Title>
		<Group class="items-center gap-1" role="tablist" aria-label={t("inspector.title")}>
			<Button
				size="sm"
				variant="ghost"
				class={cn("h-6 px-2 text-xs", tab === "block" ? "bg-accent text-foreground" : "text-muted-foreground")}
				role="tab"
				aria-selected={tab === "block"}
				data-inspector-tab="block"
				onclick={() => (tab = "block")}
			>
				<Text tag="span">{t("inspector.tabBlock")}</Text>
			</Button>
			<Button
				size="sm"
				variant="ghost"
				class={cn("h-6 px-2 text-xs", tab === "cms" ? "bg-accent text-foreground" : "text-muted-foreground")}
				role="tab"
				aria-selected={tab === "cms"}
				data-inspector-tab="cms"
				onclick={() => (tab = "cms")}
			>
				<Text tag="span">{t("inspector.tabCms")}</Text>
			</Button>
			<Button size="sm" layout="icon" variant="ghost" class="size-6 px-0" aria-label={t("inspector.close")} title={t("inspector.close") + " (Esc)"} data-action="inspector-close" onclick={() => inspectorPanel.close()}>
				<X />
			</Button>
		</Group>
	</Group>
	<Stack align="stretch" id="inspector-properties" tabindex={-1} class="min-h-0 flex-1 overflow-y-auto" data-slot="inspector-properties">
		{#if tab === "cms"}
			<CmsSiteEditor />
		{:else}
			<InspectorPanel />
		{/if}
	</Stack>
</Block>
