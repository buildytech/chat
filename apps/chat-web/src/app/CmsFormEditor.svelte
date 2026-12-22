<!--
  Forms (lead-form-simple) editor inside the CMS panel (ADR 0075, Phase 3 UI).
  Edits ext.entity.mutations.contactForm targeting the leads collection -> POST /contact.
-->
<script lang="ts">
	import { Plus, Trash2 } from "$lib/shell-icons";
	import Badge from "$registry/compose/Badge.svelte";
	import Button from "$registry/compose/Button.svelte";
	import Checkbox from "$registry/compose/Checkbox.svelte";
	import Disclosure from "$registry/compose/Disclosure.svelte";
	import Group from "$registry/compose/Group.svelte";
	import Input from "$registry/compose/Input.svelte";
	import Select from "$registry/compose/Select.svelte";
	import SelectOption from "$registry/compose/SelectOption.svelte";
	import Stack from "$registry/compose/Stack.svelte";
	import Summary from "$registry/compose/Summary.svelte";
	import Text from "$registry/compose/Text.svelte";
	import type { EntityMutationInputType, EntityProjectExtension } from "@buildytech/page-contract/entity";
	import { t } from "$lib/i18n/dictionary";
	import {
		addLeadFormField,
		getLeadForm,
		removeLeadFormField,
		toggleLeadForm,
		updateLeadForm,
		updateLeadFormField
	} from "$lib/entity/cms-store";

	let { ext, onChange }: { ext: EntityProjectExtension; onChange: (next: EntityProjectExtension) => void } = $props();

	const form = $derived(getLeadForm(ext));
	const collectionFields = $derived.by(() => {
		const target = form?.collection ?? "leads";
		const col = ext.model.collections.find((c) => c.name === target);
		return col ? col.fields.map((f) => f.name) : [];
	});
	const INPUT_TYPES: readonly EntityMutationInputType[] = ["text", "email", "tel", "textarea"];

	let newFieldName = $state("company");
	let newFieldLabel = $state("Company");
	let newFieldType = $state<EntityMutationInputType>("text");

	function strVal(event: Event): string {
		const el = event.currentTarget;
		return el instanceof HTMLInputElement || el instanceof HTMLSelectElement ? el.value : "";
	}

	function parseInputType(val: string): EntityMutationInputType {
		return val === "email" || val === "tel" || val === "textarea" ? val : "text";
	}

	function onAddField() {
		const name = newFieldName.trim();
		if (!name) return;
		onChange(addLeadFormField(ext, { name, label: newFieldLabel.trim() || name, inputType: newFieldType }));
	}
</script>

<Disclosure variant="ghost" open data-slot="cms-form-editor">
	<Summary size="sm">{t("cms.formsTitle")}</Summary>
	<Stack align="stretch" gap="2" class="pt-2">
		<Group class="items-center justify-between gap-2">
			<Group class="items-center gap-2">
				<Checkbox
					checked={Boolean(form)}
					aria-label={t("cms.formEnable")}
					data-action="cms-form-toggle"
					onchange={() => onChange(toggleLeadForm(ext, !form))}
				/>
				<Text tag="span" class="text-xs text-foreground">{t("cms.formEnable")}</Text>
			</Group>
			{#if form}<Badge size="sm" variant="ghost">{form.collection}</Badge>{/if}
		</Group>

		{#if form}
			<Stack align="stretch" gap="2">
				<Stack align="stretch" gap="1">
					<Text tag="span" class="text-xs text-muted-foreground">{t("cms.formEndpoint")}</Text>
					<Input size="sm" value={form.endpoint} onchange={(e: Event) => onChange(updateLeadForm(ext, { endpoint: strVal(e).trim() }))} />
				</Stack>
				<Stack align="stretch" gap="1">
					<Text tag="span" class="text-xs text-muted-foreground">{t("cms.formSubmitLabel")}</Text>
					<Input size="sm" value={form.submitLabel} onchange={(e: Event) => onChange(updateLeadForm(ext, { submitLabel: strVal(e) }))} />
				</Stack>
				<Stack align="stretch" gap="1">
					<Text tag="span" class="text-xs text-muted-foreground">{t("cms.formSuccess")}</Text>
					<Input size="sm" value={form.successMessage} onchange={(e: Event) => onChange(updateLeadForm(ext, { successMessage: strVal(e) }))} />
				</Stack>
				<Stack align="stretch" gap="1">
					<Text tag="span" class="text-xs text-muted-foreground">{t("cms.formHoneypot")}</Text>
					<Input size="sm" value={form.honeypotField ?? ""} onchange={(e: Event) => onChange(updateLeadForm(ext, { honeypotField: strVal(e).trim() || undefined }))} />
				</Stack>

				<Text tag="p" class="pt-1 text-xs font-medium text-muted-foreground">{t("cms.formFields")}</Text>
				{#each form.fields, idx}
					<Stack align="stretch" gap="1" class="rounded border border-border p-2">
						<Group class="items-center justify-between gap-1">
							<Badge size="sm" variant="ghost">{form.fields[idx].name}</Badge>
							<Group class="items-center gap-1">
								<Checkbox
									checked={Boolean(form.fields[idx].required)}
									aria-label={t("cms.fieldRequired")}
									onchange={() => onChange(updateLeadFormField(ext, idx, { required: !form.fields[idx].required }))}
								/>
								<Text tag="span" class="text-xs text-muted-foreground">{t("cms.fieldRequired")}</Text>
								<Button
									size="sm"
									layout="icon"
									variant="ghost"
									disabled={form.fields.length <= 1}
									aria-label={t("cms.fieldRemove")}
									onclick={() => onChange(removeLeadFormField(ext, idx))}
								>
									<Trash2 />
								</Button>
							</Group>
						</Group>
						<Group class="gap-1">
							<Input
								size="sm"
								value={form.fields[idx].label}
								aria-label={t("cms.fieldLabel")}
								onchange={(e: Event) => onChange(updateLeadFormField(ext, idx, { label: strVal(e) }))}
							/>
							<Select
								size="sm"
								value={form.fields[idx].inputType}
								aria-label={t("cms.fieldType")}
								onchange={(e: Event) => onChange(updateLeadFormField(ext, idx, { inputType: parseInputType(strVal(e)) }))}
							>
								{#each INPUT_TYPES, tIdx}
									<SelectOption value={INPUT_TYPES[tIdx]}>{INPUT_TYPES[tIdx]}</SelectOption>
								{/each}
							</Select>
						</Group>
					</Stack>
				{/each}

				<Group class="gap-1 pt-1">
					<Select size="sm" value={newFieldName} aria-label={t("cms.fieldName")} onchange={(e: Event) => { newFieldName = strVal(e); newFieldLabel = strVal(e); }}>
						{#each collectionFields, fIdx}
							<SelectOption value={collectionFields[fIdx]}>{collectionFields[fIdx]}</SelectOption>
						{/each}
					</Select>
					<Select size="sm" value={newFieldType} aria-label={t("cms.fieldType")} onchange={(e: Event) => (newFieldType = parseInputType(strVal(e)))}>
						{#each INPUT_TYPES, tIdx}
							<SelectOption value={INPUT_TYPES[tIdx]}>{INPUT_TYPES[tIdx]}</SelectOption>
						{/each}
					</Select>
					<Button size="sm" variant="ghost" aria-label={t("cms.fieldAdd")} onclick={onAddField}>
						<Plus />
					</Button>
				</Group>
			</Stack>
		{/if}
	</Stack>
</Disclosure>
