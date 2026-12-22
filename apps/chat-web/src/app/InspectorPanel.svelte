<!--
  Build inspector of the selected section (ADR 0014, ADR 0034): its registry item, variant and every prop of its
  published schema (registry/props.v0.json) with the value the preview renders. Every field is editable and writes
  straight into the block's props. A section without a registry block or schema gets an honest stub; no field is
  invented.
-->
<script lang="ts">
import { ArrowDown, ArrowUp, Copy, Redo2, RotateCcw, Trash2, SlidersHorizontal, Undo2 } from "$lib/shell-icons";
	import { onMount } from "svelte";
	import Alert from "$registry/compose/Alert.svelte";
	import Badge from "$registry/compose/Badge.svelte";
	import Button from "$registry/compose/Button.svelte";
	import Block from "$registry/compose/Block.svelte";
	import Disclosure from "$registry/compose/Disclosure.svelte";
	import Group from "$registry/compose/Group.svelte";
	import Select from "$registry/compose/Select.svelte";
	import SelectOption from "$registry/compose/SelectOption.svelte";
	import Field from "$registry/components/field.svelte";
		import Icon from "$registry/kit/ui/icon/Icon.svelte";
	import Stack from "$registry/compose/Stack.svelte";
	import Summary from "$registry/compose/Summary.svelte";
	import Text from "$registry/compose/Text.svelte";
	import { inspectorModel } from "@buildytech/builder-core";
	import { loadPropsGate } from "$lib/gates";
	import { t } from "$lib/i18n/dictionary";
	import { partitionFields, valueOf, type FieldHandlers } from "$lib/inspector/fields";
	import { inspector } from "$lib/inspector/inspector.svelte";
	import { topLevelBlockId } from "$lib/inspector/geometry";
	import { blocksOf, getCurrentPage, getSelectedBlockId } from "$lib/page-store";
	import InspectorEntityBinding from "./InspectorEntityBinding.svelte";
	import InspectorFields from "./InspectorFields.svelte";
	import ModuleSlot from "./ModuleSlot.svelte";

	const blocks = $derived.by(() => {
		const page = getCurrentPage();
		return page ? blocksOf(page) : [];
	});
	const block = $derived.by(() => {
		const id = topLevelBlockId(blocks, getSelectedBlockId());
		return blocks.find((node) => node.id === id) ?? null;
	});
	const model = $derived(block ? inspectorModel(block) : null);
	// Field groups stay put per selected block (see partitionFields); a new selection starts fresh.
	let placedFor: { blockId: string; placed: Map<string, "main" | "more"> } | null = null;
	const parts = $derived.by(() => {
		if (!model?.ok) return { main: [], more: [] };
		if (placedFor?.blockId !== model.blockId) placedFor = { blockId: model.blockId, placed: new Map() };
		return partitionFields(model.fields, placedFor.placed);
	});
	const issues = $derived(model ? inspector.issuesFor(model.blockId) : {});
	const index = $derived(model ? blocks.findIndex((node) => node.id === model.blockId) : -1);
	const opIssue = $derived(model ? inspector.opIssueFor(model.blockId) : null);
	// The header / footer position rules read the same here as in Sections and on drops (ADR 0024 step D).
	const SLOT_CODES = new Set(["index_out_of_range"]);
	const opMessage = $derived(opIssue ? (SLOT_CODES.has(opIssue.code) ? t(`dnd.why.${opIssue.code}`) : opIssue.message) : "");
	const handlers: FieldHandlers = {
		onedit: (field, value, typing) => {
			if (model) inspector.edit(model.blockId, field, value, typing);
		},
		onseal: () => inspector.seal(),
		onlist: (pointer, action, row) => {
			if (model) inspector.run({ op: "list_row", blockId: model.blockId, pointer, action, ...(row !== undefined ? { row } : {}) });
		},
		onmap: (pointer, action, key, to) => {
			if (model) inspector.run({ op: "map_entry", blockId: model.blockId, pointer, action, ...(key !== undefined ? { key } : {}), ...(to !== undefined ? { to } : {}) });
		}
	};

	function setVariant(event: Event) {
		if (!model) return;
		inspector.run({ op: "set_variant", blockId: model.blockId, variant: valueOf(event) });
	}

	// The props gate (Ajv over the pinned schemas) is a lazy chunk; edits fail closed until it is loaded.
	let ready = $state(false);
 let loadError = $state(false);
 onMount(() => {
  void loadPropsGate().then(()=>ready=true).catch(()=>loadError=true);
 });
</script>

<svelte:window onkeydown={inspector.onKey} />

<Block
	tag="section"
	class="p-2"
	aria-label={t("inspector.title")}
	data-slot="inspector"
	data-block-id={model?.blockId}
	data-registry-item={model?.ok ? model.item : undefined}
	data-variant={model?.ok ? model.variant : undefined}
>
	<Stack align="stretch" gap="2">
		<Group gap="2" justify="between">
			<Group gap="2">
				<Icon size="sm"><SlidersHorizontal /></Icon>
				<Text tag="span" class="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("inspector.title")}</Text>
			</Group>
			<Group gap="2" role="group" aria-label={t("inspector.history")}>
				<Button size="sm" layout="icon" variant="ghost" aria-label={t("inspector.undo")} title={t("inspector.undoKey")} disabled={!inspector.canUndo} onclick={() => inspector.undo()} data-action="undo">
					<Undo2 />
				</Button>
				<Button size="sm" layout="icon" variant="ghost" aria-label={t("inspector.redo")} title={t("inspector.redoKey")} disabled={!inspector.canRedo} onclick={() => inspector.redo()} data-action="redo">
					<Redo2 />
				</Button>
			</Group>
		</Group>
		{#if loadError}
 <Alert variant="destructive" role="alert">{t("inspector.loadFailed")}</Alert>
 {:else if !ready}
 <Text tag="p" role="status" class="text-sm text-muted-foreground">{t("inspector.loading")}</Text>
 {:else if !model}
			<Text tag="p" class="text-sm text-muted-foreground">{t("inspector.empty")}</Text>
		{:else}
			<Stack align="stretch" gap="2">
				<Text tag="p" class="truncate text-sm font-semibold text-foreground">{model.title}</Text>
				<Group gap="2" class="flex-wrap">
					{#if model.ok}
						<Badge size="sm" variant="ghost">{model.item}</Badge>
						<Badge size="sm" variant="ghost">{model.variant}</Badge>
					{/if}
				</Group>
			</Stack>
			<Group gap="2" class="flex-wrap" role="group" aria-label={t("inspector.actions")} data-slot="inspector-actions">
				<Button size="sm" layout="icon" variant="ghost" aria-label={t("inspector.moveUp")} title={t("inspector.moveUp")} disabled={index <= 0} data-action="move-up" onclick={() => inspector.run({ op: "move", blockId: model.blockId, to: index - 1 })}>
					<ArrowUp />
				</Button>
				<Button size="sm" layout="icon" variant="ghost" aria-label={t("inspector.moveDown")} title={t("inspector.moveDown")} disabled={index < 0 || index >= blocks.length - 1} data-action="move-down" onclick={() => inspector.run({ op: "move", blockId: model.blockId, to: index + 1 })}>
					<ArrowDown />
				</Button>
				<Button size="sm" layout="icon" variant="ghost" aria-label={t("inspector.duplicate")} title={t("inspector.duplicate")} data-action="duplicate" onclick={() => inspector.run({ op: "duplicate", blockId: model.blockId })}>
					<Copy />
				</Button>
				<Button size="sm" layout="icon" variant="ghost" aria-label={t("inspector.reset")} title={t("inspector.reset")} disabled={!model.ok} data-action="reset" onclick={() => inspector.run({ op: "reset", blockId: model.blockId })}>
					<RotateCcw />
				</Button>
				<Button size="sm" layout="icon" variant="ghost" aria-label={t("inspector.remove")} title={t("inspector.remove")} data-action="remove" onclick={() => inspector.run({ op: "remove", blockId: model.blockId })}>
					<Trash2 />
				</Button>
			</Group>
			{#if opIssue}
				<Alert variant="destructive" role="alert" data-slot="inspector-op-issue">{opMessage}</Alert>
			{/if}
			{#if !model.ok}
				<Alert variant="warning" data-slot="inspector-stub">{t(`inspector.stub.${model.reason}`)}</Alert>
			{:else}
				{#if model.variants.length > 1}
					<Field label={t("inspector.variant")} htmlFor={`insp-${model.blockId}-variant`}>
						<Select id={`insp-${model.blockId}-variant`} size="sm" value={model.variant} data-action="variant" onchange={setVariant}>
							{#each model.variants as option (option)}
								<SelectOption value={option}>{option}</SelectOption>
							{/each}
						</Select>
					</Field>
				{/if}
				<ModuleSlot name="inspector.block" props={{ blockId: model.blockId }} />
				<InspectorEntityBinding blockId={model.blockId} />
				<InspectorFields fields={parts.main} blockId={model.blockId} {issues} {handlers} />
				{#if parts.more.length}
					<Disclosure variant="ghost" data-slot="inspector-more">
						<Summary size="sm">{t("inspector.more").replace("{count}", String(parts.more.length))}</Summary>
						<Stack align="stretch" gap="2" class="pt-2">
							<InspectorFields fields={parts.more} blockId={model.blockId} {issues} {handlers} />
						</Stack>
					</Disclosure>
				{/if}
			{/if}
		{/if}
	</Stack>
</Block>
