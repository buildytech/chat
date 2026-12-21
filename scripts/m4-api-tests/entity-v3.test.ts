import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
	pageV2Issues,
	pageV2ProgramIssues,
	type PageV2
} from "../../packages/page-contract/src/index.ts";
import {
	ENTITY_PORTABLE_INT_MAX,
	ENTITY_PORTABLE_INT_MIN,
	ENTITY_V3_SCHEMA_URI,
	ENTITY_V3_VERSION,
	entityExtensionIssues,
	entityFingerprintV3,
	entityModelV3Issues,
	type EntityBindingMode,
	type EntityBlockBinding,
	type EntityCollection,
	type EntityEnumOption,
	type EntityField,
	type EntityFieldFormat,
	type EntityFieldType,
	type EntityFormatterName,
	type EntityGateIssue,
	type EntityIdStrategy,
	type EntityIndex,
	type EntityListQuery,
	type EntityModelV3,
	type EntityOnDelete,
	type EntityProjectExtension,
	type BlockPropShape
} from "../../packages/page-contract/src/entity.ts";
import { validatePageEntityExtension } from "../../packages/builder-core/src/entity-gate.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const STARTER_FINGERPRINT = "3:ce34d2f6db625210ab7b8acc4fdfc582e0b1d0e87eef3dd11f999340be3c8b7f";
const starterModel: EntityModelV3 = JSON.parse(
	readFileSync(join(root, "scripts/m4-api-tests/fixtures/starter-cms.entity.json"), "utf8")
);

function samplePage(): PageV2 {
	return {
		version: 2,
		slug: "home",
		title: "Shop Home",
		locale: "en",
		blocks: [
			{
				id: "hero-1",
				item: "hero-simple",
				props: {
					title: "Fasty Starter",
					description: "Powered by Entity v3"
				}
			},
			{
				id: "lead-1",
				item: "article-lead",
				props: {
					title: "Release Notes",
					description: "Entity v3 RC",
					date: "2026-12-21"
				}
			},
			{
				id: "products-1",
				item: "products-simple",
				props: {
					title: "Products",
					items: [{ id: "p1", title: "Coffee", price: "12.50 EUR", href: "/shop/coffee" }]
				}
			}
		]
	};
}

test("vendored Entity v3 schema files match SHA-256 pins in catalog/snapshot.config.json", () => {
	const cfg = JSON.parse(readFileSync(join(root, "catalog/snapshot.config.json"), "utf8")) as {
		entity: { repo: string; commit: string; schemaUri: string; files: Record<string, string> };
	};
	assert.equal(cfg.entity.repo, "smarty-cab/entity");
	assert.equal(cfg.entity.schemaUri, ENTITY_V3_SCHEMA_URI);
	assert.match(cfg.entity.commit, /^[0-9a-f]{40}$/);

	const appBytes = readFileSync(join(root, "packages/page-contract/entity/application.schema.json"));
	const ftBytes = readFileSync(join(root, "packages/page-contract/entity/field-types.json"));
	assert.equal(createHash("sha256").update(appBytes).digest("hex"), cfg.entity.files["v3/application.schema.json"]);
	assert.equal(createHash("sha256").update(ftBytes).digest("hex"), cfg.entity.files["v3/field-types.json"]);
});

test("starter-cms.entity.json passes offline Entity v3 gate and matches laravel-starter canonical fingerprint v3", () => {
	assert.equal(ENTITY_V3_VERSION, 3);
	assert.equal(ENTITY_PORTABLE_INT_MIN, -9007199254740991);
	assert.equal(ENTITY_PORTABLE_INT_MAX, 9007199254740991);
	const issues = entityModelV3Issues(starterModel);
	assert.deepEqual(issues, []);
	assert.equal(entityFingerprintV3(starterModel), STARTER_FINGERPRINT);
});

test("canonical fingerprint v3 is invariant to collection/field ordering, $schema, title, and false defaults", () => {
	const reordered = structuredClone(starterModel);
	delete reordered.$schema;
	reordered.collections.reverse();
	for (const col of reordered.collections) {
		col.title = "Display " + col.name;
		if (col.versioned === undefined) col.versioned = false;
		col.fields.reverse();
		for (const f of col.fields) {
			f.title = "Field " + f.name;
			if (f.unique === undefined) f.unique = false;
		}
	}
	assert.equal(entityFingerprintV3(reordered), STARTER_FINGERPRINT);
});

test("valid ext.entity bindings pass for singleton, single-record, collection, and money/media/date/href formatters", () => {
	const page = samplePage();
	const mode: EntityBindingMode = "collection";
	const fmt: EntityFormatterName = "money";
	const query: EntityListQuery = { status: "active", orderBy: "name", desc: false, limit: 6 };
	const binding: EntityBlockBinding = {
		mode,
		collection: "products",
		query,
		map: {
			"items[].title": "name",
			"items[].price": `${fmt}(priceMinor, currency)`,
			"items[].image": "media(coverImage).file",
			"items[].href": 'href("/shop/", slug)'
		}
	};
	const ext: EntityProjectExtension = {
		schemaVersion: 1,
		model: starterModel,
		fingerprint: STARTER_FINGERPRINT,
		bindings: {
			"hero-1": {
				mode: "singleton",
				collection: "siteSettings",
				map: {
					title: "siteName",
					description: "tagline",
					image: "media(logo).file",
					imageAlt: "media(logo).alt"
				}
			},
			"lead-1": {
				mode: "record",
				collection: "posts",
				query: { status: "published", slugParam: "slug" },
				map: {
					title: "title",
					description: "excerpt",
					image: "media(coverImage).file",
					imageAlt: "media(coverImage).alt",
					date: "date(publishedAt)"
				}
			},
			"products-1": binding
		}
	};
	const issues: EntityGateIssue[] = validatePageEntityExtension(page, ext);
	assert.deepEqual(issues, []);
});

test("existing page-spec/v2 documents without ext.entity remain 100% valid", () => {
	const page = samplePage();
	assert.deepEqual(pageV2Issues(page), []);
	assert.deepEqual(pageV2ProgramIssues(page), []);
	assert.deepEqual(validatePageEntityExtension(page, undefined), []);
});

test("rejects invalid Entity v3 schema, unknown keys, wrong version, and out-of-bounds portable integers", () => {
	const badVersion = entityModelV3Issues({ version: 2, name: "demo", collections: [] });
	assert.ok(badVersion.some((i) => i.code === "invalid_version"));
	assert.ok(badVersion.some((i) => i.code === "invalid_collections"));

	const idStrategy: EntityIdStrategy = "integer";
	const onDelete: EntityOnDelete = "setNull";
	const fieldType: EntityFieldType = "integer";
	const fieldFormat: EntityFieldFormat = "email";
	const opt: EntityEnumOption = { value: "a" };
	const idx: EntityIndex = { fields: ["count"] };
	const badField: EntityField = { name: "count", type: fieldType, minimum: ENTITY_PORTABLE_INT_MAX + 1 };
	const badCol: EntityCollection = { name: "items", idStrategy, fields: [badField], indexes: [idx] };
	const badBounds = entityModelV3Issues({ version: 3, name: "demo", collections: [badCol] });
	assert.ok(badBounds.some((i) => i.code === "invalid_integer" && i.path === "/collections/0/fields/0/minimum"));

	const negZero = entityModelV3Issues({
		version: 3,
		name: "demo",
		collections: [{ name: "items", idStrategy: "ulid", fields: [{ name: "count", type: "integer", minimum: -0 }] }]
	});
	assert.ok(negZero.some((i) => i.code === "invalid_integer"));

	const badSemantic = entityModelV3Issues({
		$schema: "urn:smarty-cab:entity:3:draft",
		version: 3,
		name: "demo",
		extraKey: true,
		collections: [
			{
				name: "postItems",
				idStrategy: "ulid",
				fields: [
					{ name: "body", type: "text", format: fieldFormat },
					{ name: "author", type: "belongsTo", target: "missing", foreignKey: "authorId", onDelete, nullable: false },
					{ name: "kind", type: "enum", options: [opt, opt] }
				]
			},
			{
				name: "postitems",
				idStrategy: "ulid",
				fields: [{ name: "title", type: "string" }]
			}
		]
	});
	const codes = new Set(badSemantic.map((i) => i.code));
	assert.ok(codes.has("unknown_property"));
	assert.ok(codes.has("invalid_schema_uri"));
	assert.ok(codes.has("duplicate_collection"));
	assert.ok(codes.has("invalid_format"));
	assert.ok(codes.has("unknown_target"));
	assert.ok(codes.has("invalid_on_delete"));
	assert.ok(codes.has("duplicate_enum_option"));
});

test("rejects fingerprint mismatch, unknown collection/field, invalid target block prop, and invalid formatter fields", () => {
	const page = samplePage();
	const badExt = {
		schemaVersion: 1,
		model: starterModel,
		fingerprint: "3:" + "0".repeat(64),
		bindings: {
			"ghost-block": {
				mode: "singleton",
				collection: "siteSettings",
				map: { title: "siteName" }
			},
			"products-1": {
				mode: "collection",
				collection: "products",
				query: { orderBy: "doesNotExist", limit: 0 },
				map: {
					"items[].nonexistent": "name",
					"items[].title": "noSuchField",
					"items[].price": "money(name, currency)",
					"items[].image": "media(slug).file",
					"items[].href": "date(stock)"
				}
			},
			"hero-1": {
				mode: "singleton",
				collection: "noSuchCollection",
				map: { title: "siteName" }
			}
		}
	};
	const issues = validatePageEntityExtension(page, badExt);
	const codes = new Set(issues.map((i) => i.code));
	assert.ok(codes.has("fingerprint_mismatch"));
	assert.ok(codes.has("unknown_block"));
	assert.ok(codes.has("unknown_collection"));
	assert.ok(codes.has("unknown_block_prop"));
	assert.ok(codes.has("unknown_entity_field"));
	assert.ok(codes.has("invalid_formatter_field"));
	assert.ok(codes.has("invalid_query"));

	// Direct entityExtensionIssues check with custom BlockPropShape
	const shape: BlockPropShape = { scalarProps: new Set(["title"]), arrayProps: new Map() };
	const direct = entityExtensionIssues(
		{
			schemaVersion: 1,
			model: starterModel,
			bindings: { b1: { mode: "singleton", collection: "siteSettings", map: { title: "siteName" } } }
		},
		(id) => (id === "b1" ? shape : null)
	);
	assert.deepEqual(direct, []);
});
