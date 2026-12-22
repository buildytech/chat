<!--
  Full-width editorial content workspace powered by ui8kit/editory (@ui8kit/editory-svelte).
  Replaces Preview / Code in the main workspace and persists Markdown + YAML frontmatter per active route.
-->
<script lang="ts">
	import { EditorY } from "@ui8kit/editory-svelte";
	import "@ui8kit/editory-svelte/style.css";
	import Badge from "$registry/compose/Badge.svelte";
	import Block from "$registry/compose/Block.svelte";
	import Box from "$registry/kit/ui/box/Box.svelte";
	import Disclosure from "$registry/compose/Disclosure.svelte";
	import Group from "$registry/compose/Group.svelte";
	import Stack from "$registry/compose/Stack.svelte";
	import Summary from "$registry/compose/Summary.svelte";
	import Text from "$registry/compose/Text.svelte";
	import { EDITORY_LABELS } from "$lib/entity/editory-labels";
	import { getActiveRoute, getRouteMarkdown, setRouteMarkdown } from "$lib/entity/site-pages.svelte";
	import { t } from "$lib/i18n/dictionary";
	import { getSelectedProject } from "$lib/project";

	const project = $derived(getSelectedProject());
	const activeRoute = $derived(getActiveRoute());
	const markdown = $derived(getRouteMarkdown(activeRoute, project));
	const wordCount = $derived(markdown.trim() ? markdown.trim().split(/\s+/).length : 0);

	function handleMarkdown(next: string) {
		setRouteMarkdown(activeRoute, next);
	}
</script>

<Block
	tag="section"
	class="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-background"
	aria-label={t("workspace.content")}
	data-block="content-pane"
	data-route={activeRoute}
>
	<Box class="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 px-6 py-6">
		<Group class="flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
			<Stack align="stretch" gap="1">
				<Group class="items-center gap-2">
					<Text tag="h2" class="text-base font-semibold text-foreground">{t("content.title")}</Text>
					<Badge size="sm" variant="secondary">{activeRoute}</Badge>
				</Group>
				<Text tag="p" class="text-xs text-muted-foreground">{t("content.subtitle")}</Text>
			</Stack>
			<Group class="items-center gap-1">
				<Badge size="sm" variant="outline">{t("cms.richContentWords").replace("{count}", String(wordCount))}</Badge>
				<Badge size="sm" variant="ghost">{t("content.autosaved")}</Badge>
			</Group>
		</Group>

		<Disclosure variant="ghost" data-slot="content-seo-bar">
			<Summary size="sm">{t("content.seoToggle")}</Summary>
			<Text tag="p" class="pt-1 text-xs text-muted-foreground">{t("content.seoHint")}</Text>
		</Disclosure>

		<Stack align="stretch" class="min-h-64 flex-1 overflow-hidden rounded-lg border border-border bg-card p-4 shadow-xs" data-slot="editory-host">
			{#key activeRoute}
				<EditorY {markdown} labels={EDITORY_LABELS} onMarkdown={handleMarkdown} />
			{/key}
		</Stack>
	</Box>
</Block>
