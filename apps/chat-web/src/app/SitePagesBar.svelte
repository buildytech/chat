<!--
  Multi-page workspace bar: active route switcher pills, + New page inline creator, and compact Site Graph map.
-->
<script lang="ts">
	import Badge from "$registry/compose/Badge.svelte";
	import Box from "$registry/kit/ui/box/Box.svelte";
	import Button from "$registry/compose/Button.svelte";
	import Checkbox from "$registry/compose/Checkbox.svelte";
	import Group from "$registry/compose/Group.svelte";
	import Input from "$registry/compose/Input.svelte";
	import Stack from "$registry/compose/Stack.svelte";
	import Text from "$registry/compose/Text.svelte";
	import { cn } from "$registry/utils/cn";
	import { t } from "$lib/i18n/dictionary";
	import { getSelectedProject } from "$lib/project";
	import { getLeadForm, readEditableEntityExt } from "$lib/entity/cms-store";
	import {
		createNewRoutePage,
		getActiveRoute,
		getSiteRoutes,
		normalizeRoutePath,
		switchActiveRoute
	} from "$lib/entity/site-pages.svelte";

	const project = $derived(getSelectedProject());
	const routes = $derived(getSiteRoutes(project));
	const activeRoute = $derived(getActiveRoute());
	const entity = $derived(readEditableEntityExt(project?.ext?.entity));
	const leadForm = $derived(entity ? getLeadForm(entity) : null);
	const navPaths = $derived(new Set((entity?.siteGraph?.navigation ?? []).map((n) => normalizeRoutePath(n.path))));

	let adding = $state(false);
	let mapOpen = $state(false);
	let newLabel = $state("");
	let newPath = $state("");
	let newInNav = $state(true);

	function submitNewPage() {
		if (!newLabel.trim() && !newPath.trim()) return;
		const res = createNewRoutePage(newLabel, newPath, newInNav);
		if (res.ok) {
			newLabel = "";
			newPath = "";
			newInNav = true;
			adding = false;
		}
	}
</script>

<Stack align="stretch" class="relative shrink-0 border-b border-border bg-card" data-slot="site-pages-bar">
	<Group class="min-h-10 w-full flex-wrap items-center gap-1 px-2 py-1" role="navigation" aria-label={t("pages.barLabel")}>
		<Group class="min-w-0 flex-1 flex-wrap items-center gap-1">
			{#each routes, i}
				{@const route = routes[i]}
				{@const active = normalizeRoutePath(route.path) === normalizeRoutePath(activeRoute)}
				<Button
					size="sm"
					variant="ghost"
					class={cn(
						"h-8 gap-1 rounded-md px-2 text-xs",
						active ? "bg-accent font-medium text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
					)}
					data-route-pill={route.path}
					aria-current={active ? "page" : undefined}
					onclick={() => switchActiveRoute(route.path)}
				>
					<Text tag="span">{route.title}</Text>
					<Text tag="span" class="font-mono text-xs opacity-65">{route.path}</Text>
				</Button>
			{/each}
		</Group>

		<Group class="shrink-0 items-center gap-1">
			<Button
				size="sm"
				variant="ghost"
				class="h-8 px-2 text-xs text-muted-foreground hover:text-foreground"
				data-action="toggle-new-page"
				onclick={() => { adding = !adding; mapOpen = false; }}
			>
				<Text tag="span">+ {t("pages.newPage")}</Text>
			</Button>
			<Button
				size="sm"
				variant="ghost"
				class={cn("h-8 px-2 text-xs", mapOpen ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground")}
				data-action="toggle-site-map"
				onclick={() => { mapOpen = !mapOpen; adding = false; }}
			>
				<Text tag="span">{t("pages.siteMap")} ({routes.length})</Text>
			</Button>
		</Group>
	</Group>

	{#if adding}
		<Group class="flex-wrap items-center gap-2 border-t border-border bg-muted px-2 py-2" data-slot="new-page-form">
			<Box class="min-w-0 flex-1">
				<Input size="sm" value={newLabel} oninput={(e: Event) => { if (e.currentTarget instanceof HTMLInputElement) newLabel = e.currentTarget.value; }} placeholder={t("pages.labelPlaceholder")} data-field="new-page-label" />
			</Box>
			<Box class="min-w-0 flex-1">
				<Input size="sm" value={newPath} oninput={(e: Event) => { if (e.currentTarget instanceof HTMLInputElement) newPath = e.currentTarget.value; }} placeholder={t("pages.pathPlaceholder")} data-field="new-page-path" />
			</Box>
			<Group class="items-center gap-1">
				<Checkbox checked={newInNav} onchange={(e: Event) => { if (e.currentTarget instanceof HTMLInputElement) newInNav = e.currentTarget.checked; }} aria-label={t("pages.inNav")} />
				<Text tag="span" class="text-xs text-muted-foreground">{t("pages.inNav")}</Text>
			</Group>
			<Button size="sm" variant="primary" data-action="create-new-page" onclick={submitNewPage}>{t("pages.create")}</Button>
			<Button size="sm" variant="ghost" onclick={() => (adding = false)}>{t("pages.cancel")}</Button>
		</Group>
	{/if}

	{#if mapOpen}
		<Stack align="stretch" gap="2" class="border-t border-border bg-background px-3 py-2" data-slot="site-map-popover">
			<Group class="items-center justify-between">
				<Text tag="span" class="text-xs font-semibold text-foreground">{t("pages.siteMapTitle")}</Text>
				{#if leadForm}
					<Badge size="sm" variant="secondary">{t("pages.formBound")}: {leadForm.endpoint}</Badge>
				{/if}
			</Group>
			<Group class="flex-wrap gap-1">
				{#each routes, i}
					{@const route = routes[i]}
					<Group class="items-center gap-1 rounded border border-border bg-card px-2 py-1">
						<Button size="sm" variant="ghost" class="h-6 px-1 text-xs" onclick={() => { switchActiveRoute(route.path); mapOpen = false; }}>
							<Text tag="span">{route.title}</Text>
						</Button>
						<Text tag="span" class="font-mono text-xs text-muted-foreground">{route.path}</Text>
						{#if navPaths.has(normalizeRoutePath(route.path))}
							<Badge size="sm" variant="outline">{t("pages.navBadge")}</Badge>
						{:else}
							<Badge size="sm" variant="ghost">{t("pages.orphanBadge")}</Badge>
						{/if}
					</Group>
				{/each}
			</Group>
		</Stack>
	{/if}
</Stack>
