<!-- Template representations of the active page & site: Svelte, Go html/template, and Site Graph. -->
<script lang="ts">
	import { packSkinOptions } from "$lib/theme/custom-skin.svelte";
	import Badge from "$registry/compose/Badge.svelte";
	import { ChevronLeft, Copy, FileCode, Files, X } from "$lib/shell-icons";
	import Block from "$registry/compose/Block.svelte";
	import Group from "$registry/compose/Group.svelte";
	import Stack from "$registry/compose/Stack.svelte";
	import Button from "$registry/kit/ui/button/Button.svelte";
	import Icon from "$registry/kit/ui/icon/Icon.svelte";
	import Text from "$registry/kit/ui/text/Text.svelte";
	import { t } from "$lib/i18n/dictionary";
	import { cn } from "$registry/utils/cn";
	import { getProjectSkin, getSelectedProject } from "$lib/project";
	import {
		blocksOf,
		getCurrentPage,
		getPageRevision,
		packFilesFromPage,
		svelteFromPage
	} from "$lib/page-store";
	import { readEditableEntityExt } from "$lib/entity/cms-store";
	import { getActiveRoute, readStoredRoutePages, routeSlug } from "$lib/entity/site-pages.svelte";
	import { renderGoTemplateForRoute, renderSiteGraphJson } from "$lib/entity/template-views";
	import CodeEditor from "./editor/CodeEditor.svelte";
	import { creatorLayout } from "$lib/creator-layout.svelte";
	import CodeFilePane, { type CodeTreeEntry } from "./CodeFilePane.svelte";
	import PaneSplitter from "./PaneSplitter.svelte";

	type TemplateKind = "svelte" | "go-template" | "site-graph";
	const TEMPLATE_TABS: ReadonlyArray<readonly [TemplateKind, string]> = [["svelte", "code.tabSvelte"], ["go-template", "code.tabGoTemplate"], ["site-graph", "code.tabSiteGraph"]];
	type CodeTab = { label: string; path: string; active: boolean };

	const project = $derived(getSelectedProject());
	const entity = $derived(readEditableEntityExt(project?.ext?.entity));
	const activeRoute = $derived(getActiveRoute());
	const slug = $derived(routeSlug(activeRoute));
	const page = $derived(getCurrentPage());
	const savedRevision = $derived(getPageRevision());
	const pack = $derived(page ? packFilesFromPage(page, packSkinOptions(getProjectSkin())) : []);
	const storedRouteKeys = $derived(Object.keys(readStoredRoutePages(project)));

	let templateKind = $state<TemplateKind>("svelte");
	let openFolders = $state<Record<string, boolean>>({ "src/sections": true });
	let pane = $state<"files" | "search">("files");
	let copyNote = $state("");
	let tabs = $state<CodeTab[]>([{ label: "Page.svelte", path: "src/App.svelte", active: true }]);
	let selectedPath = $state("src/App.svelte");
	let stage = $state<"files" | "editor">("editor");

	const SVELTE_PATH = "src/App.svelte";
	const GO_PATH = $derived("views/" + slug + ".html");
	const GRAPH_PATH = "site-graph.json";

	const tree = $derived.by((): CodeTreeEntry[] => {
		const entries: CodeTreeEntry[] = [
			{ id: SVELTE_PATH, label: slug + ".svelte", kind: "file", path: SVELTE_PATH },
			{ id: GO_PATH, label: slug + ".html", kind: "file", path: GO_PATH },
			{ id: GRAPH_PATH, label: "site-graph.json", kind: "file", path: GRAPH_PATH }
		];
		if (page) {
			entries.push({ id: "src/sections", label: "sections", kind: "folder", path: "src/sections" });
			for (const block of blocksOf(page)) {
				entries.push({
					id: "src/sections/" + block.id + ".svelte",
					label: block.id + ".svelte",
					kind: "file",
					path: "src/sections/" + block.id + ".svelte"
				});
			}
		}
		return entries;
	});

	const visibleTree = $derived(
		tree.filter(
			(entry) =>
				entry.kind === "folder" ||
				!entry.path.startsWith("src/sections/") ||
				!!openFolders["src/sections"]
		)
	);

	const treeCollapsed = $derived(creatorLayout.treeCollapsed);
	const activeTab = $derived(tabs.find((tab) => tab.active) ?? tabs[0]);
	const currentFilePath = $derived.by(() => {
		if (templateKind === "go-template") return GO_PATH;
		if (templateKind === "site-graph") return GRAPH_PATH;
		return activeTab?.path ?? SVELTE_PATH;
	});

	const source = $derived.by(() => {
		if (templateKind === "go-template") return renderGoTemplateForRoute(page, activeRoute, entity);
		if (templateKind === "site-graph") return renderSiteGraphJson(activeRoute, entity, storedRouteKeys);
		if (!page) return t("workspace.empty");
		return pack.find((file) => file.path === (activeTab?.path ?? SVELTE_PATH))?.content ?? svelteFromPage(page);
	});

	const editorLanguage = $derived<"json" | "svelte">(templateKind === "site-graph" || currentFilePath.endsWith(".json") ? "json" : "svelte");

	function selectTemplate(kind: TemplateKind) {
		templateKind = kind;
		selectedPath = kind === "go-template" ? GO_PATH : kind === "site-graph" ? GRAPH_PATH : SVELTE_PATH;
		copyNote = "";
	}

	function openFile(entry: CodeTreeEntry) {
		selectedPath = entry.path;
		if (entry.path === GO_PATH) {
			templateKind = "go-template";
			stage = "editor";
			return;
		}
		if (entry.path === GRAPH_PATH) {
			templateKind = "site-graph";
			stage = "editor";
			return;
		}
		templateKind = "svelte";
		let index = tabs.findIndex((tab) => tab.path === entry.path);
		if (index < 0) {
			tabs = [...tabs, { label: entry.label, path: entry.path, active: false }];
			index = tabs.length - 1;
		}
		tabs = tabs.map((tab, i) => ({ ...tab, active: i === index }));
		stage = "editor";
	}

	function closeTab(index: number) {
		if (tabs.length === 1) return;
		const wasActive = tabs[index]?.active;
		const next = tabs.filter((_, i) => i !== index);
		if (wasActive) {
			const pick = Math.min(index, next.length - 1);
			tabs = next.map((tab, i) => ({ ...tab, active: i === pick }));
		} else {
			tabs = next;
		}
		selectedPath = (tabs.find((tab) => tab.active) ?? tabs[0])?.path ?? SVELTE_PATH;
	}

	async function copySource() {
		const text = source.trim();
		if (!text) {
			copyNote = t("code.copyEmpty");
			return;
		}
		try {
			if (!navigator.clipboard?.writeText) {
				copyNote = t("code.copyFailed");
				return;
			}
			await navigator.clipboard.writeText(source);
			copyNote = t("code.copyOk");
		} catch {
			copyNote = t("code.copyFailed");
		}
	}
</script>

<Block
	tag="section"
	class="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-card md:flex-row"
	aria-label={t("workspace.code")}
	data-page-id={page?.id ?? ""}
	data-page-revision={savedRevision ?? ""}
	data-block="code-pane"
	data-template={templateKind}
	data-stage={stage}
>
	<CodeFilePane
		{pane}
		tree={visibleTree}
		{selectedPath}
		{openFolders}
		collapsed={treeCollapsed}
		onpane={(next) => (pane = next)}
		ontoggle={(id) => (openFolders[id] = !openFolders[id])}
		onopen={openFile}
		oncollapse={() => creatorLayout.toggleTree()}
	/>
	{#if !treeCollapsed}
		<PaneSplitter pane="tree" controls="code-file-pane" class="max-md:hidden" />
	{/if}

	<Stack align="stretch" class="flex min-h-0 min-w-0 flex-1 flex-col max-md:in-data-[stage=files]:hidden">
		<Stack align="stretch" class="hidden border-b border-border p-4 max-md:in-data-[stage=editor]:block">
			<Button
				class="inline-flex w-full items-center justify-center gap-2 rounded border border-border px-3 py-1 text-sm text-foreground hover:bg-accent"
				onclick={() => (stage = "files")}
			>
				<Icon size="sm" class="text-muted-foreground"><ChevronLeft /></Icon>
				<Text tag="span">{t("code.backFiles")}</Text>
			</Button>
		</Stack>
		<Group class="min-h-10 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-muted px-2 py-1">
			<Group class="items-center gap-1" role="tablist" aria-label={t("code.templateSwitcher")}>
				{#if treeCollapsed}
					<Button
						class="hidden size-7 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground md:inline-flex"
						aria-label={t("code.showFiles")}
						title={t("code.showFiles")}
						onclick={() => creatorLayout.toggleTree()}
					>
						<Icon size="sm"><Files /></Icon>
					</Button>
				{/if}
				{#each TEMPLATE_TABS as [kind, key] (kind)}
					<Button
						class={cn(
							"inline-flex h-8 items-center gap-1 rounded px-2 text-xs",
							templateKind === kind ? "bg-background font-medium text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
						)}
						role="tab"
						aria-selected={templateKind === kind ? "true" : "false"}
						data-template-tab={kind}
						onclick={() => selectTemplate(kind)}
					>
						<Icon size="sm"><FileCode /></Icon>
						<Text tag="span">{t(key)}</Text>
					</Button>
				{/each}
			</Group>
			<Group class="items-center gap-2">
				<Badge size="sm" variant="outline">{activeRoute}</Badge>
				<Text tag="span" class="font-mono text-xs text-muted-foreground">{currentFilePath}</Text>
				{#if copyNote}
					<Text tag="span" class="text-xs text-muted-foreground" role="status">{copyNote}</Text>
				{/if}
				<Button
					class="inline-flex h-8 items-center gap-1 rounded border border-border bg-background px-2 text-xs text-foreground hover:bg-accent"
					data-action="copy-code"
					onclick={copySource}
				>
					<Icon size="sm"><Copy /></Icon>
					<Text tag="span">{t("code.copy")}</Text>
				</Button>
			</Group>
		</Group>
		{#if templateKind === "svelte" && tabs.length > 1}
			<Group class="h-8 shrink-0 items-center gap-1 border-b border-border bg-muted px-2">
				{#each tabs as tab, i (tab.path)}
					<Group class={cn("items-center gap-1 rounded px-2 py-1 text-xs", tab.active ? "bg-background text-foreground" : "text-muted-foreground")}>
						<Button class="px-1 text-xs" onclick={() => { tabs = tabs.map((item, j) => ({ ...item, active: j === i })); selectedPath = tab.path; }}>
							<Text tag="span">{tab.label}</Text>
						</Button>
						<Button class="inline-flex size-4 items-center justify-center rounded hover:bg-accent" aria-label={t("code.closeTab")} onclick={() => closeTab(i)}>
							<Icon size="sm"><X /></Icon>
						</Button>
					</Group>
				{/each}
			</Group>
		{/if}
		<CodeEditor doc={source} language={editorLanguage} class="min-h-0 flex-1 overflow-hidden" />
	</Stack>
</Block>
