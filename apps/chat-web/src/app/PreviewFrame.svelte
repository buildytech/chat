<!--
  The page blocks inside the preview iframe, in page order. Mounted by PreviewPane into the iframe document, in the
  same JavaScript realm: page store, selection and targeted edits are shared with the chat; the layout of each block
  is its registry block's own, and the frame's CSS (breakpoints, kit theme) belongs to the iframe.
-->
<script lang="ts">
	import Box from "$registry/kit/ui/box/Box.svelte";
	import Button from "$registry/kit/ui/button/Button.svelte";
	import Input from "$registry/kit/ui/input/Input.svelte";
	import Stack from "$registry/compose/Stack.svelte";
	import Text from "$registry/kit/ui/text/Text.svelte";
	import { t } from "$lib/i18n/dictionary";
	import { blocksOf, getCurrentPage } from "$lib/page-store";
	import { getSelectedProject } from "$lib/project";
	import { readEditableEntityExt } from "$lib/entity/cms-store";
	import { hasMeaningfulEditoryMarkdown, isStarterStubPage, pageFromEditoryMarkdown, resolvePreviewContactForm, contactFormInsertIndex } from "$lib/entity/editory-preview";
	import { getActiveRoute, normalizeRoutePath } from "$lib/entity/site-pages.svelte";
	import PreviewBlock from "./PreviewBlock.svelte";
	import { previewSettings } from "$lib/browser/preview-settings.svelte";

	let { frame }: { frame: { reload: number } } = $props();

	const page = $derived(getCurrentPage());
	const activeRoute = $derived(normalizeRoutePath(getActiveRoute()));
	const blocks = $derived.by(() => {
		if (!page) return [];
		if (isStarterStubPage(page)) {
			const project = getSelectedProject();
			const rawEditory = project?.ext?.editory;
			const md = rawEditory && typeof rawEditory === "object" && !Array.isArray(rawEditory)
				? (typeof (rawEditory as { pages?: Record<string, unknown> }).pages?.[activeRoute] === "string"
					? String((rawEditory as { pages?: Record<string, unknown> }).pages?.[activeRoute])
					: activeRoute === "/" && typeof (rawEditory as { markdown?: unknown }).markdown === "string"
						? String((rawEditory as { markdown?: unknown }).markdown)
						: null)
				: null;
			if (hasMeaningfulEditoryMarkdown(md)) {
				return blocksOf(pageFromEditoryMarkdown(activeRoute, md, page.title || activeRoute, page.locale));
			}
		}
		return blocksOf(page);
	});
	const contactForm = $derived.by(() => {
		const ext = readEditableEntityExt(getSelectedProject()?.ext?.entity);
		return resolvePreviewContactForm(activeRoute, ext, page);
	});
	let formSubmitted = $state(false);
	$effect(() => {
		void activeRoute;
		formSubmitted = false;
	});

	// Place the form inside the page content, before the footer, so it is not hidden below the footer.
	const formIndex = $derived(contactFormInsertIndex(blocks));

	function onPreviewFormSubmit(event: SubmitEvent) {
		event.preventDefault();
		formSubmitted = true;
	}
</script>

	{#snippet contactFormSection()}
		{#if contactForm}
			<Box tag="section" class="mx-auto max-w-2xl px-6 py-12" data-slot="preview-contact-form">
				<Stack align="stretch" class="gap-4 rounded-xl border border-border bg-card p-6 text-card-foreground shadow-sm">
					<Stack align="stretch" class="gap-1">
						<Text tag="h2" class="text-xl font-semibold text-foreground">{t("preview.contactFormTitle")}</Text>
						{#if !previewSettings.hideServiceLabels}
							<Text tag="p" class="text-xs text-muted-foreground">{t("preview.contactFormPreviewNote").replace("{endpoint}", contactForm.endpoint)}</Text>
						{/if}
					</Stack>
					{#if formSubmitted}
						<Box class="rounded-lg border border-border bg-muted p-4" role="status" data-slot="preview-contact-form-success">
							<Text tag="p" class="text-sm font-medium text-foreground">{contactForm.successMessage}</Text>
						</Box>
					{:else}
						<form class="flex flex-col gap-4" onsubmit={onPreviewFormSubmit}>
							{#each contactForm.fields as field (field.name)}
								<label class="flex flex-col gap-1 text-sm font-medium text-foreground">
									<span>{field.label}{#if field.required}<span class="text-destructive"> *</span>{/if}</span>
									{#if field.inputType === "textarea"}
										<textarea
											name={field.name}
											required={Boolean(field.required)}
											rows={4}
											class="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground"
										></textarea>
									{:else}
										<Input
											type={field.inputType}
											name={field.name}
											required={Boolean(field.required)}
											class="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground"
										/>
									{/if}
								</label>
							{/each}
							<Button type="submit" class="w-fit rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90">
								{contactForm.submitLabel}
							</Button>
						</form>
					{/if}
				</Stack>
			</Box>
		{/if}
	{/snippet}

<Box class="min-h-screen bg-background text-foreground" data-slot="preview-frame">
	{#key frame.reload}
		{#if blocks.length === 0}
			<!-- Empty page (or none yet): the drop zone. Drag events land on the host drop layer over the frame; "+" adds too. -->
			<Box class="p-4" data-slot="preview-empty">
				<Box
					class="flex min-h-64 flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-border p-8 text-center"
					data-slot="preview-empty-drop"
				>
					<Text tag="p" class="text-base font-semibold text-foreground">{t("preview.emptyDrop")}</Text>
					<Text tag="p" class="max-w-md text-sm text-muted-foreground">{t("preview.emptyHint")}</Text>
				</Box>
			</Box>
			{#if contactForm}
				{@render contactFormSection()}
			{/if}
		{:else}
			{#each blocks as block, index (block.id)}
				{#if contactForm && index === formIndex}
					{@render contactFormSection()}
				{/if}
				<PreviewBlock {block} clean={previewSettings.hideServiceLabels} />
			{/each}
			{#if contactForm && formIndex >= blocks.length}
				{@render contactFormSection()}
			{/if}
		{/if}
	{/key}
</Box>
