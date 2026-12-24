<!--
  The preview site as-is in its own window (/preview?session=...): this chat's page (pending proposal, else the applied
  page) rendered with the same registry blocks and the registry's own CSS and the chat's skin, no chat UI and no service labels. Theme
  follows the chat's light / dark choice; the page follows edits made in the chat tab (storage events).
  Site links (the menu: /, /menu, /about, ...) stay in this window and show the saved page of that route
  (?route=/menu on the same preview address), like the app preview (preview-site-nav.ts).
-->
<script lang="ts">
	import { base } from "$app/paths";
	import { onMount } from "svelte";
	import Block from "$registry/compose/Block.svelte";
	import Text from "$registry/kit/ui/text/Text.svelte";
	import { t } from "$lib/i18n/dictionary";
	import { blocksOf, readPreviewPage, type Page } from "$lib/page-store";
	import { THEME_KEY, theme } from "$lib/theme/theme.svelte";
	import { applySkin, readSessionSkin } from "$lib/theme/skins";
	import { storedCustomSkin } from "$lib/theme/custom-skin.svelte";
	import { readStoredProject } from "$lib/project/stored";
	import {
		previewLinkRoute,
		previewRouteFromSearch,
		previewRouteView,
		previewSearchForRoute
	} from "$lib/browser/preview-site-nav";
	import PreviewBlock from "./PreviewBlock.svelte";

	let ready = $state(false);
	let shown = $state.raw<Page | null>(null);
	let session = $state<string | null>(null);
	let route = $state<string | null>(null);
	let project = $state.raw<ReturnType<typeof readStoredProject>>(null);

	// Read-only: this window never binds or writes the chat's page store.
	function load() {
		session = new URLSearchParams(location.search).get("session");
		shown = session ? readPreviewPage(session) : null;
		project = readStoredProject(session);
		route = previewRouteFromSearch(location.search);
		if (shown && location.search.includes("preview") && route === null) {
			const canonical = base + "/" + encodeURIComponent(shown.slug);
			if (location.pathname !== canonical) window.history.replaceState(null, "", canonical + location.search);
		}
		// A Brand Skin (ADR 0070, 0072) carries both modes; the chat's light / dark choice picks one.
		void applySkin(document, readSessionSkin(session), storedCustomSkin(session));
	}

	// Site links: keep the click in this window and name the route in the preview address (a reload keeps it).
	function onClick(event: MouseEvent) {
		if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
		const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
		if (!(anchor instanceof HTMLAnchorElement)) return;
		const next = previewLinkRoute(
			{ href: anchor.getAttribute("href"), target: anchor.getAttribute("target"), download: anchor.hasAttribute("download") },
			location.origin,
			base
		);
		if (next === null) return;
		event.preventDefault();
		event.stopPropagation();
		if (next !== route) {
			window.history.pushState(null, "", location.pathname + previewSearchForRoute(location.search, next));
			route = next;
		}
		window.scrollTo(0, 0);
	}

	onMount(() => {
		theme.init();
		load();
		ready = true;
		const onStorage = (event: StorageEvent) => {
			if (event.key === THEME_KEY) theme.init();
			load();
		};
		const onPop = () => {
			route = previewRouteFromSearch(location.search);
		};
		window.addEventListener("storage", onStorage);
		window.addEventListener("popstate", onPop);
		window.addEventListener("click", onClick, true);
		return () => {
			window.removeEventListener("storage", onStorage);
			window.removeEventListener("popstate", onPop);
			window.removeEventListener("click", onClick, true);
		};
	});

	const view = $derived(previewRouteView(route, shown, project));
	const page = $derived(view.kind === "page" ? view.page : null);
	const blocks = $derived(page ? blocksOf(page) : []);
</script>

<svelte:head>
	<title>{page?.title ?? t("preview.standaloneTitle")}</title>
</svelte:head>

<Block
	tag="main"
	class="bg-background text-foreground"
	data-slot="preview-window"
	data-blocks={blocks.length}
	data-preview-route={view.route ?? ""}
>
	{#if ready && view.kind === "missing" && route !== null}
		<Text tag="p" class="p-4 text-sm text-muted-foreground" data-slot="preview-missing-route">{t("pages.missingRouteHint").replace("{path}", view.route)}</Text>
	{:else if ready && blocks.length === 0}
		<Text tag="p" class="p-4 text-sm text-muted-foreground">{t("preview.standaloneEmpty")}</Text>
	{:else}
		{#each blocks as block (block.id)}
			<PreviewBlock {block} clean standalone />
		{/each}
	{/if}
</Block>
