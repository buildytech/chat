<!--
  Rich content editor section inside the CMS panel, powered by ui8kit/editory (@ui8kit/editory-svelte).
  Persists Markdown + YAML frontmatter in project.ext.editory.markdown.
-->
<script lang="ts">
	import { EditorY } from "@ui8kit/editory-svelte";
	import "@ui8kit/editory-svelte/style.css";
	import Badge from "$registry/compose/Badge.svelte";
	import Disclosure from "$registry/compose/Disclosure.svelte";
	import Group from "$registry/compose/Group.svelte";
	import Stack from "$registry/compose/Stack.svelte";
	import Summary from "$registry/compose/Summary.svelte";
	import Text from "$registry/compose/Text.svelte";
	import { EDITORY_LABELS } from "$lib/entity/editory-labels";
	import { t } from "$lib/i18n/dictionary";
	import { getSelectedProject, setProjectEditoryExtension } from "$lib/project";

	const DEFAULT_MARKDOWN = "---\ndescription: Page rich content\nslug: home\n---\n\n## Content\n\nWrite structured copy, quotes, and figures with **EditorY**.";

	const project = $derived(getSelectedProject());
	const markdown = $derived.by(() => {
		const raw = project?.ext?.editory;
		if (raw && typeof raw === "object" && "markdown" in raw && typeof raw.markdown === "string") {
			return raw.markdown;
		}
		return DEFAULT_MARKDOWN;
	});
	const wordCount = $derived(markdown.trim() ? markdown.trim().split(/\s+/).length : 0);

	function handleMarkdown(next: string) {
		setProjectEditoryExtension({ format: "ui8kit/editory", markdown: next });
	}
</script>

<Disclosure variant="ghost" data-slot="cms-rich-content">
	<Summary size="sm">{t("cms.richContentTitle")}</Summary>
	<Stack align="stretch" gap="2" class="pt-2">
		<Group class="items-center justify-between gap-2">
			<Text tag="p" class="text-xs text-muted-foreground">{t("cms.richContentHint")}</Text>
			<Badge size="sm" variant="ghost">{t("cms.richContentWords").replace("{count}", String(wordCount))}</Badge>
		</Group>
		<Stack align="stretch" class="overflow-hidden rounded border border-border bg-background p-1" data-slot="editory-host">
			<EditorY {markdown} labels={EDITORY_LABELS} onMarkdown={handleMarkdown} />
		</Stack>
	</Stack>
</Disclosure>
