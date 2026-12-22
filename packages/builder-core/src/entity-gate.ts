/**
 * Offline Entity v3 gate for page-spec/v2 documents (ADR 0075, Phase 0).
 * Validates ext.entity against the pinned smarty-cab/entity v3 schema, verifies canonical fingerprint v3,
 * and checks every block binding target against the block's published UI8Kit props schema.
 */
import type { PageV2 } from "@buildytech/page-contract";
import { entityExtensionIssues, type BlockPropShape, type EntityGateIssue } from "@buildytech/page-contract/entity";
import { propShapeFor } from "./catalog/props-schema.ts";

function blockPropShapeOf(item: string): BlockPropShape | null {
	const shape = propShapeFor(item);
	if (!shape) return null;
	const arrayProps = new Map<string, ReadonlySet<string>>();
	for (const [listName, def] of Object.entries(shape.lists)) {
		arrayProps.set(listName, new Set(Object.keys(def.record)));
	}
	const scalarProps = new Set<string>(
		shape.props.filter((name) => !arrayProps.has(name) && shape.objects[name] === undefined)
	);
	return { scalarProps, arrayProps };
}

/**
 * Validate an optional ext.entity project extension against a page-spec/v2 document.
 * Pages without ext.entity (undefined) are 100% valid and return no issues.
 */
export function validatePageEntityExtension(page: PageV2, extEntity: unknown): EntityGateIssue[] {
	if (extEntity === undefined) return [];
	const blocksById = new Map(page.blocks.map((b) => [b.id, b]));
	return entityExtensionIssues(extEntity, (blockId) => {
		const block = blocksById.get(blockId);
		if (!block) return null;
		return blockPropShapeOf(block.item);
	});
}
export {
	formatEntityDate,
	formatEntityMoney,
	queryEntityRecords,
	resolveBlockEntityProps,
	resolvePageEntityBindings,
	summarizeBlockEntityBinding,
	type EntityBindingMappingSummary,
	type EntityBindingSummary,
	type EntityRecord,
	type EntityResolveOptions,
	type EntitySeedData
} from "./entity-resolve.ts";
export { resolveSiteNavigation, resolveSiteRoutes, type ResolvedSiteRoute } from "./entity-routes.ts";
