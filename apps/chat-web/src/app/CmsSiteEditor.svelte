<!--
  CMS Site Graph & Forms editor (ADR 0075, Phase 3 UI).
  Modeled on fastygo/laravel-starter (14 collections, multi-page Site Graph, lead-form-simple).
  Persists edits directly to project.ext.entity in buildy:v1:* with live Entity Gate validation.
-->
<script lang="ts">
	import { ArrowDown, ArrowUp, Plus, RotateCcw, Trash2 } from "$lib/shell-icons";
	import Alert from "$registry/compose/Alert.svelte";
	import Badge from "$registry/compose/Badge.svelte";
	import Block from "$registry/compose/Block.svelte";
	import Button from "$registry/compose/Button.svelte";
	import Checkbox from "$registry/compose/Checkbox.svelte";
	import Disclosure from "$registry/compose/Disclosure.svelte";
	import Group from "$registry/compose/Group.svelte";
	import Input from "$registry/compose/Input.svelte";
	import Icon from "$registry/kit/ui/icon/Icon.svelte";
	import Select from "$registry/compose/Select.svelte";
	import SelectOption from "$registry/compose/SelectOption.svelte";
	import Stack from "$registry/compose/Stack.svelte";
	import Summary from "$registry/compose/Summary.svelte";
	import Text from "$registry/compose/Text.svelte";
	import type { EntityProjectExtension, SiteRoute, SiteRouteKind } from "@buildytech/page-contract/entity";
	import { t } from "$lib/i18n/dictionary";
	import { getSelectedProject, setProjectEntityExtension } from "$lib/project";
	import {
		addSiteRoute,
		moveNavItem,
		readEditableEntityExt,
		removeSiteRoute,
		slugifyPath,
		toggleRouteInNav,
		updateSiteRoute,
		validateEntityExt
	} from "$lib/entity/cms-store";
	import { createLaravelStarterPreset } from "$lib/entity/starter-preset";
	import CmsFormEditor from "./CmsFormEditor.svelte";
	import { creatorLayout } from "$lib/creator-layout.svelte";

	const project = $derived(getSelectedProject());
	const ext = $derived(readEditableEntityExt(project?.ext.entity));
	const issues = $derived(validateEntityExt(ext));
	const collections = $derived(ext ? ext.model.collections.map((c) => c.name) : []);
	const routes = $derived(ext?.siteGraph?.routes ?? []);
	const navigation = $derived(ext?.siteGraph?.navigation ?? []);
	const homePath = $derived(ext?.siteGraph?.homePath ?? "/");

	const ROUTE_KINDS: readonly SiteRouteKind[] = ["static", "collection-list", "collection-detail"];

	let newPath = $state("/services");
	let newTitle = $state("Services");
	let newKind = $state<SiteRouteKind>("static");
	let newCollection = $state("posts");

	function strVal(event: Event): string {
		const el = event.currentTarget;
		return el instanceof HTMLInputElement || el instanceof HTMLSelectElement ? el.value : "";
	}

	function parseKind(val: string): SiteRouteKind {
		return val === "collection-list" || val === "collection-detail" ? val : "static";
	}

	function saveExt(next: EntityProjectExtension) {
		setProjectEntityExtension(JSON.parse(JSON.stringify(next)));
	}

	function attachStarter() {
		saveExt(createLaravelStarterPreset(project?.title));
	}

	function onAddRoute() {
		if (!ext) return;
		const path = newPath.trim();
		if (!path.startsWith("/")) return;
		const route: SiteRoute = {
			path,
			pageSlug: slugifyPath(path),
			title: newTitle.trim() || slugifyPath(path),
			kind: newKind,
			parentPath: homePath,
			...(newKind !== "static" ? { collection: newCollection || collections[0] } : {}),
			...(newKind === "collection-detail" ? { slugParam: "slug" } : {})
		};
		saveExt(addSiteRoute(ext, route, newKind !== "collection-detail"));
		newPath = "/page";
		newTitle = "New Page";
	}
</script>

<Block tag="section" class="p-2" aria-label={t("cms.title")} data-slot="cms-editor">
	<Stack align="stretch" gap="3">
		<Stack align="stretch" gap="2" class="rounded border border-border p-2">
			<Group class="items-center justify-between gap-2">
				<Text tag="p" class="text-xs font-semibold text-foreground">{t("cms.presetHeading")}</Text>
				{#if ext}
					<Badge size="sm" variant="ghost">{ext.model.collections.length} {t("cms.collections")}</Badge>
				{/if}
			</Group>
			<Text tag="p" class="text-xs text-muted-foreground">{t("cms.presetHint")}</Text>
			{#if ext?.fingerprint}
				<Text tag="p" class="truncate font-mono text-xs text-muted-foreground" title={ext.fingerprint}>{ext.fingerprint.slice(0, 20)}…</Text>
			{/if}
			<Button size="sm" variant="outline" data-action="cms-attach-starter" onclick={attachStarter}>
				<Icon size="sm"><RotateCcw /></Icon>
				<Text tag="span">{ext ? t("cms.resetStarter") : t("cms.attachStarter")}</Text>
			</Button>
		</Stack>

		{#if ext}
			{#if issues.length === 0}
				<Alert variant="default" data-cms-gate="valid">
					<Text tag="p" class="text-xs text-foreground">{t("cms.gateValid")}</Text>
				</Alert>
			{:else}
				<Alert variant="destructive" data-cms-gate="invalid">
					<Stack align="stretch" gap="1">
						<Text tag="p" class="text-xs font-semibold">{t("cms.gateInvalid").replace("{count}", String(issues.length))}</Text>
						{#each issues, iIdx}
							<Text tag="p" class="font-mono text-xs">{issues[iIdx].path}: {issues[iIdx].message}</Text>
						{/each}
					</Stack>
				</Alert>
			{/if}

			<Disclosure variant="ghost" open data-slot="cms-routes">
				<Summary size="sm">{t("cms.routesTitle")} ({routes.length})</Summary>
				<Stack align="stretch" gap="2" class="pt-2">
					{#each routes, rIdx}
						<Stack align="stretch" gap="1" class="rounded border border-border p-2">
							<Group class="items-center justify-between gap-1">
								<Badge size="sm" variant="ghost">{routes[rIdx].kind}</Badge>
								<Group class="items-center gap-1">
									{#if routes[rIdx].kind !== "collection-detail"}
										<Checkbox
											checked={navigation.some((n) => n.path === routes[rIdx].path)}
											aria-label={t("cms.inNav")}
											onchange={() => saveExt(toggleRouteInNav(ext, routes[rIdx].path, routes[rIdx].title))}
										/>
										<Text tag="span" class="text-xs text-muted-foreground">{t("cms.inNav")}</Text>
									{/if}
									<Button
										size="sm"
										layout="icon"
										variant="ghost"
										disabled={routes[rIdx].path === homePath}
										aria-label={t("cms.routeRemove")}
										onclick={() => saveExt(removeSiteRoute(ext, rIdx))}
									>
										<Trash2 />
									</Button>
								</Group>
							</Group>
							<Group class="gap-1">
								<Input
									size="sm"
									value={routes[rIdx].title}
									aria-label={t("cms.routeTitle")}
									onchange={(e: Event) => saveExt(updateSiteRoute(ext, rIdx, { title: strVal(e) }))}
								/>
								<Input
									size="sm"
									value={routes[rIdx].path}
									disabled={routes[rIdx].path === homePath}
									aria-label={t("cms.routePath")}
									onchange={(e: Event) => saveExt(updateSiteRoute(ext, rIdx, { path: strVal(e).trim() }))}
								/>
							</Group>
							{#if routes[rIdx].kind !== "static"}
								<Select
									size="sm"
									value={routes[rIdx].collection ?? ""}
									aria-label={t("cms.routeCollection")}
									onchange={(e: Event) => saveExt(updateSiteRoute(ext, rIdx, { collection: strVal(e) }))}
								>
									{#each collections, cIdx}
										<SelectOption value={collections[cIdx]}>{collections[cIdx]}</SelectOption>
									{/each}
								</Select>
							{/if}
						</Stack>
					{/each}

					<Stack align="stretch" gap="1" class="rounded border border-dashed border-border p-2">
						<Text tag="p" class="text-xs font-medium text-muted-foreground">{t("cms.routeAddTitle")}</Text>
						<Group class="gap-1">
							<Input size="sm" value={newTitle} aria-label={t("cms.routeTitle")} onchange={(e: Event) => (newTitle = strVal(e))} />
							<Input size="sm" value={newPath} aria-label={t("cms.routePath")} onchange={(e: Event) => (newPath = strVal(e))} />
						</Group>
						<Group class="gap-1">
							<Select size="sm" value={newKind} aria-label={t("cms.routeKind")} onchange={(e: Event) => (newKind = parseKind(strVal(e)))}>
								{#each ROUTE_KINDS, kIdx}
									<SelectOption value={ROUTE_KINDS[kIdx]}>{ROUTE_KINDS[kIdx]}</SelectOption>
								{/each}
							</Select>
							{#if newKind !== "static"}
								<Select size="sm" value={newCollection} aria-label={t("cms.routeCollection")} onchange={(e: Event) => (newCollection = strVal(e))}>
									{#each collections, cIdx}
										<SelectOption value={collections[cIdx]}>{collections[cIdx]}</SelectOption>
									{/each}
								</Select>
							{/if}
							<Button size="sm" variant="ghost" data-action="cms-add-route" aria-label={t("cms.routeAdd")} onclick={onAddRoute}>
								<Plus />
							</Button>
						</Group>
					</Stack>
				</Stack>
			</Disclosure>

			<Disclosure variant="ghost" data-slot="cms-nav">
				<Summary size="sm">{t("cms.navTitle")} ({navigation.length})</Summary>
				<Stack align="stretch" gap="1" class="pt-2">
					{#each navigation, nIdx}
						<Group class="items-center justify-between gap-1 rounded border border-border px-2 py-1">
							<Text tag="span" class="truncate text-xs text-foreground">{navigation[nIdx].label} ({navigation[nIdx].path})</Text>
							<Group class="gap-1">
								<Button size="sm" layout="icon" variant="ghost" disabled={nIdx === 0} aria-label={t("cms.navUp")} onclick={() => saveExt(moveNavItem(ext, nIdx, -1))}><ArrowUp /></Button>
								<Button size="sm" layout="icon" variant="ghost" disabled={nIdx === navigation.length - 1} aria-label={t("cms.navDown")} onclick={() => saveExt(moveNavItem(ext, nIdx, 1))}><ArrowDown /></Button>
							</Group>
						</Group>
					{/each}
				</Stack>
			</Disclosure>

			<CmsFormEditor {ext} onChange={saveExt} />
		{/if}

		<Stack align="stretch" gap="1" class="rounded border border-border bg-card p-3" data-slot="cms-content-launcher">
			<Text tag="p" class="text-xs font-medium text-foreground">{t("cms.richContentTitle")}</Text>
			<Text tag="p" class="text-xs text-muted-foreground">{t("cms.richContentHint")}</Text>
			<Button size="sm" variant="secondary" data-action="open-content-editor" onclick={() => (creatorLayout.view = "content")}>
				{t("cms.openContentEditor")}
			</Button>
		</Stack>
	</Stack>
</Block>
