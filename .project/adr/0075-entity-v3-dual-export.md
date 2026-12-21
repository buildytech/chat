# ADR 0075: Entity v3 Content Layer and Dual Export Focus (Laravel Go SSR / Vite Svelte SPA)

Status: accepted, 2026-12-21 (owner approved; owner direction of 2026-12-21: move the content and site-graph layer into `buildytech/chat` on `smarty-cab/entity` v3; keep `buildytech/studio` / `vibechat` untouched for now as the engineering SDLC track; focus chat export exclusively on selectable **Laravel Go SSR** or **Vite Svelte SPA**, excluding Rust build targets).

See also: [SLO: Entity v3 & Dual Export](../slo/entity-export.md), [ADR 0034](0034-page-spec-v2.md), [ADR 0066](0066-content-macros.md), [ADR 0069](0069-templ-export.md).

## Context

Two architectural shifts now align:

1. **Product split between content/site building and engineering SDLC.** `fastygo/laravel-starter` (commit `3c80530`) has migrated to `smarty-cab/entity` v3 (`urn:smarty-cab:entity:3`, 14 collections + `post_tags` join table, 98 fields, canonical fingerprint v3, SQLite/PostgreSQL, `html/template` SSR views in `resources/views/*.html`, scoped REST API, and native `/mcp`). Because the portable declarative data model now lives directly in the starter, `buildytech/studio` + `vibechat-server` no longer need to carry a bespoke managed CMS/graph layer and can focus on engineering SDLC workflows, while `buildytech/chat` becomes the home for declarative site content, Entity v3 bindings, and multi-page site graphs.
2. **Export target realignment and resource envelope.** ADR 0069 targeted `fastygo/starter` (PocketBase + Go `templ`). Meanwhile, compiling Rust starters (`fastyrusty/starter`) demands high CPU and RAM on typical VPS and desktop hosts, making Rust unsuitable as an interactive export/build target inside `buildytech/chat`. Focusing `buildytech/chat` exclusively on two selectable export targets — **Laravel Go SSR** (`fastygo/laravel-starter` + `smarty-cab/entity` v3) and **Vite Svelte SPA** (pure client SPA with static/JSON Entity seed) — keeps build latency and memory predictable while preserving 1:1 data-model parity across both targets.

Before refactoring code, every simple block currently pinned in `buildytech/chat` (`catalog/snapshot.config.json`, 52 blocks in `registry/models/*.schema.json` and `registry/svelte/src/blocks/*.svelte`) was audited against `smarty-cab/entity` v3 and `fastygo/laravel-starter/entity/starter-cms.entity.json`.

## Compatibility Audit (52/52 Simple Blocks vs `smarty-cab/entity` v3)

All 52 pinned blocks in `buildytech/chat` are **pure presentation components** (`0` `<form>`, `0` `<input>`, `0` `onclick` handlers; `$derived` is used only for layout CSS classes). Their `page-spec/v2` props cleanly split into **data props** (declared in `registry/models/<model>@1.schema.json`) and **presentation/layout props** (`id`, `level`, `padding`, `align`, `layout`, `cols`, `columns`, `surface`, `media`, `ratio`, `place`, `count`, `width`, `marker`, `imageSrcset`, `landmarkLabel`).

### Group 1: Direct / 1:1 Single-Record Compatible (12 blocks)

Flat scalar props only (no repeatable array field). Bind directly to a singleton collection (`siteSettings`), a single record (`pages`, `posts`, `products`), or static page-level defaults.

| Block slug | Model | Data props | Natural Entity v3 binding |
| --- | --- | --- | --- |
| `article-lead` | `article-lead@1` | `title, description, image, imageAlt, author, avatar, date` | Single `posts` record (`title`, `excerpt`, `coverImage->media`, `publishedAt`) + author ref |
| `cta-simple` | `cta@1` | `badge, title, description, actionLabel, actionHref, secondaryActionLabel, secondaryActionHref` | Static page props or `siteSettings` / singleton CTA record |
| `error-simple` | `error@1` | `code, title, description, actionLabel, actionHref` | Static error template / route status binding |
| `event-intro` | `event@1` | `badge, title, description, date, place, actionLabel, actionHref` | Single custom `events` record (`date`/`timestamp`, `string`) |
| `figure-simple` | `figure@1` | `image, imageAlt, title, description, credit` | Single `media` record (`file`, `alt`) + caption fields |
| `hero-simple` | `hero@1` | `badge, title, description, image, imageAlt, imageDark, actionLabel, actionHref, secondaryActionLabel, secondaryActionHref` | `siteSettings` (`siteName`, `tagline`, `logo->media`) or `pages` record |
| `intro-simple` | `intro@1` | `badge, title, description, actionLabel, actionHref, secondaryActionLabel, secondaryActionHref` | `siteSettings` or `pages` intro record |
| `promo-simple` | `promo@1` | `badge, title, deadline, description, code, actionLabel, actionHref, image, imageAlt` | Single `promos` / `offers` record (`deadline: timestamp`, `code: string`) |
| `pull-quote-simple` | `pull-quote@1` | `quote, title, description, sourceLabel, sourceHref` | Single `quotes` / `testimonials` record |
| `purchase-simple` | `purchase@1` | `title, description, price, note, actionLabel, actionHref` | Single `products` record (`name`, `descriptionMd`, `priceMinor` + `currency`) |
| `rating-simple` | `rating@1` | `value, title, description, sourceLabel, sourceHref` | Single aggregate/summary record or `siteSettings` extension |
| `split-simple` | `split@1` | `title, description, image, imageAlt, imageDark, actionLabel, actionHref, secondaryActionLabel, secondaryActionHref` | `pages` / `posts` / `products` record + `media` |

### Group 2: Collection / Relation Binding (40 blocks)

Each block has scalar section header props (`title`, `description`, etc.) plus **one** repeatable array prop whose item objects map to an Entity v3 collection query (`entity.List(col, ListParams)`) or a `belongsTo` / `manyToMany` relation.

**2a. Maps directly to existing `starter-cms.entity.json` collections (11 blocks):**

| Block slug | Model | Array prop & subfields | `starter-cms.entity.json` collection |
| --- | --- | --- | --- |
| `header-simple` | `header@1` | `links[{id,label,href}]` (+ `brand,brandHref,actionLabel,actionHref`) | `siteSettings` + `menus` / `menuItems` (`belongsTo->menus`) |
| `footer-simple` | `footer@1` | `links[{id,label,href}]` (+ `brand,description,copyright`) | `siteSettings` + `menus` / `menuItems` |
| `choice-links` | `choices@1` | `items[{id,label,href}]` | `menuItems` or `pages` |
| `collections-simple` | `collections@1` | `items[{id,image,title,href}]` | `productCategories` or `categories` |
| `products-simple` | `products@1` | `items[{id,image,title,price,href}]` | `products` (`name`, `coverImage->media`, `priceMinor`+`currency`, `slug`) |
| `product-simple` | `product@1` | `photos[{id,image}]` (+ `title,description,price,image,imageAlt,actionLabel,actionHref`) | Single `products` record + gallery `media` relation |
| `stories-simple` | `stories@1` | `stories[{id,image,title,description,href}]` | `posts` (`title`, `excerpt`, `coverImage->media`, `slug`) |
| `topics-simple` | `topics@1` | `items[{id,label,title,description,href}]` | `categories` or `tags` (`name`, `slug`) |
| `photos-simple` | `photos@1` | `photos[{id,image,imageAlt}]` | `media` (`kind = "image"`, `file`, `alt`) |
| `gallery-hero` | `gallery@1` | `photos[{id,image,imageAlt}]` (+ hero scalars) | `siteSettings` + `media` (`kind = "image"`) |
| `product-reviews` | `reviews@1` | `items[{id,rating,quote,avatar,title,description}]` | `comments` (extended with `rating: integer`) or `reviews` collection |

**2b. Maps cleanly to domain-specific Entity v3 collections (29 blocks):**

| Sub-group | Blocks (count) | Array prop | Entity v3 collection pattern |
| --- | --- | --- | --- |
| Content / editorial | `article-simple` (`article@1`), `chapters-simple` (`chapters@1`), `course-outline` (`curriculum@1`), `faq-simple` (`faq@1`), `steps-simple` (`steps@1`), `timeline-simple` (`timeline@1`) (6) | `sections`, `items`, `modules`, `steps` | Ordered collection (`position: integer`) or `belongsTo` child rows |
| Catalog / commerce / hospitality | `delivery-simple` (`delivery@1`), `digital-simple` (`digital@1`), `menu-simple` (`menu@1`), `offers-simple` (`offers@1`), `pricing-simple` (`pricing@1`), `rooms-simple` (`rooms@1`), `services-simple` (`services@1`) (7) | `items`, `plans` | Domain collection with `priceMinor: money` + `currency: enum` |
| Features / specs / policies | `amenities-simple` (`amenities@1`), `compare-simple` (`compare@1`), `feature-showcase-simple` (`feature-showcase@1`), `features-simple` (`features@1`), `guarantees-simple` (`guarantees@1`), `specs-simple` (`specs@1`), `stats-simple` (`stats@1`), `store-policies` (`store-policy@1`) (8) | `items`, `rows` | Simple keyed/ordered collection or embedded `json` when purely static |
| Social proof / org / places | `cases-simple` (`cases@1`), `contacts-simple` (`contacts@1`), `hours-simple` (`hours@1`), `locations-simple` (`locations@1`), `logos-simple` (`logos@1`), `profile-intro` (`profile@1`), `team-simple` (`team@1`), `testimonials-simple` (`testimonials@1`) (8) | `items`, `logos`, `links`, `members`, `quotes` | Standard Entity v3 collection with optional `belongsTo->media` |

### Group 3: Interactive / Mutation / Form Blocks (0 existing blocks; planned extension)

None of the 52 current blocks contain `<form>`, `<input>`, or client mutation handlers. Blocks like `contacts-simple`, `cta-simple`, `offers-simple`, `pricing-simple`, and `purchase-simple` currently render link-out actions (`actionHref`) only.

Meanwhile, `fastygo/laravel-starter` already provides real Entity v3 write endpoints (`POST /contact` → `leads`, scoped REST API `POST /api/v1/collections/{name}`, `comments`, `orders`). When interactive blocks (e.g., `lead-form-simple`, `comment-form-simple`, `catalog-filter-simple`) are added in Phase 2+:
- **Laravel Go SSR export:** renders native HTML `<form method="POST" action="...">` with server-side validation, CSRF protection, and direct `entity.Create()` writes to SQLite/PostgreSQL.
- **Vite Svelte SPA export:** renders the same component bound to a pluggable `EntityClient` adapter — defaulting to read-only static JSON seed + graceful mailto/webhook/API-endpoint mode when no backend URL is configured, or calling `/api/v1/collections/{name}` when pointed at a `laravel-starter` host.

### Group 4: Gaps and Mismatches Requiring a Bridge

1. **Formatted price strings vs Entity `money` minor units (9 blocks):** `delivery-simple`, `digital-simple`, `menu-simple`, `pricing-simple`, `product-simple`, `products-simple`, `purchase-simple`, `rooms-simple`, `services-simple` accept `price: string` in `registry/models`, whereas Entity v3 stores `priceMinor: money` (integer minor units) + `currency: enum` (and `builder-core/src/catalog/money.ts` already has `toMajor`/`toMinor`). **Bridge:** projection formatter `money(priceMinor, currency)` at render/export time (identical in Go `web.Funcs["money"]` and Svelte SPA helper).
2. **Flat image URL strings vs `belongsTo -> media` (25 blocks):** Blocks expect `image: string`, `imageAlt: string`, `imageDark: string`, `avatar: string`. Entity v3 normalizes assets into the `media` collection (`file`, `alt`, `width`, `height`). **Bridge:** binding resolver expands `belongsTo->media` into `{ image: "/static/media/" + file, imageAlt: alt }` (or bundled asset path in Vite SPA). `imageDark` stays optional via a second `belongsTo->media` field or static fallback.
3. **Free-form date strings vs Entity `date` / `timestamp` (4 blocks):** `article-lead`, `event-intro`, `promo-simple`, `timeline-simple` take `date` / `deadline` as `string`. **Bridge:** locale-aware date formatter in the binding projection layer.
4. **Presentation/layout props do not belong in Entity v3:** Axes like `padding`, `align`, `layout`, `cols`, `surface`, `media`, `ratio`, `level` are strictly UI concerns. **Bridge:** they stay in `page-spec/v2` `block.props` and are never added to `.entity.json`.
5. **`starter-cms.entity.json` has no `blocks` / `route` graph yet:** `pages` in `laravel-starter` currently stores `bodyMd: text(markdown)`, not structured `page-spec/v2` blocks. **Bridge:** keep `.entity.json` focused on portable domain data (per Entity v3's own boundary: *"forms, routes and public API projections are separate"*), and store the page/site composition in `site.pages.json` (`page-spec/v2` documents + optional `bindings`), referenced by `pages.slug`.
6. **Content macros (`{year}`, ADR 0066) vs Entity bindings:** Macros expand at render time inside `renderBlock`; Entity bindings resolve data *before* macro expansion so `© {year} {{siteSettings.siteName}}` works consistently in preview, Svelte SPA, and Laravel Go SSR.
7. **Legacy Go export target (ADR 0069):** ADR 0069 pinned `fastygo/starter` (PocketBase + `templ`). `fastygo/laravel-starter` uses Laravel Go (`go.laravel.com v0.2.0`) + `html/template` (`resources/views/*.html`) + `internal/ui8kit`. **Bridge:** replace the PocketBase starter snapshot with a pinned `fastygo/laravel-starter` snapshot while keeping `buildy.pack.v1` envelope compatibility.

## Decisions

### Decision 1: Additive Block-to-Entity Binding Contract (Zero Breaking Changes to `page-spec/v2` and Gates)

- **Static props remain the source of truth for preview and fallback.** Every block continues to carry valid static `props` that pass the existing `schema -> props -> render probe` gate (`packages/page-contract`, `packages/builder-core`, `apps/chat-web/src/lib/gates.ts`) without requiring a live database.
- **Optional `binding` sidecar per block.** A project may carry an Entity v3 document (`entity.json`, validated against `urn:smarty-cab:entity:3` JSON Schema Draft 2020-12 + canonical fingerprint v3) and optional per-block bindings stored in a project extension (`ext.entity`, keyed by `block.id`) so `page-spec/v2` stays 100% conformant with `@ui8kit/contract` until an upstream `page-spec` revision adds native bindings:
  - `mode: "singleton" | "record" | "collection"`
  - `collection: string` (must exist in `entity.json`)
  - `query?: { status?: string; orderBy?: string; desc?: boolean; limit?: number; slugParam?: string }` (maps 1:1 to `entity.ListParams` in `laravel-starter/internal/entity/store.go`)
  - `map: Record<string, string>` (block prop pointer → Entity field path or formatter expression, e.g., `"items[].price": "money(priceMinor, currency)"`, `"items[].image": "media(coverImage).file"`)
- **Gate extension:** Add an offline **Entity Gate** right beside the existing gates:
  1. Strict Entity v3 schema + portable integer/JSON boundary validation + canonical fingerprint v3 check.
  2. Binding check: every referenced `collection`, `field`, relation `target`, and formatter exists and produces a value valid under the block's `props-schema`.
  3. Existing `schema -> props -> render probe` runs on the resolved preview props so broken bindings fail before export.

### Decision 2: Selectable Dual Export — Laravel Go SSR OR Vite Svelte SPA (No Rust Build Target)

The «Download ZIP» menu in `buildytech/chat` focuses exclusively on two selectable export targets under the shared `buildy.pack.v1` manifest:

1. **Laravel Go SSR (`framework: "laravel-go-ssr"`)**
   - Pinned snapshot of `fastygo/laravel-starter` (`go.laravel.com v0.2.0` + `smarty-cab/entity` v3, SQLite default + PostgreSQL ready).
   - Writes the project's `entity/<name>.entity.json` (validated, with canonical fingerprint v3), `database/seeders` seed data derived from the page's current static props (so `go run . migrate && go run . db:seed && go run . serve` renders the exact designed site immediately), `internal/page/site.json` (blocks + bindings + skin), and Go SSR views (`resources/views/` + `internal/web/` handlers calling `entity.GetSingleton` / `entity.List`).
   - Skin is emitted as static CSS (`theme.css` + `app.css`), pictures as embedded static files, keeping strict CSP (`img-src 'self' data:`, `style-src 'self'`).
   - Supersedes ADR 0069's PocketBase `fastygo/starter` target once Phase 2 passes parity checks (the legacy `templ` snapshot stays intact until Phase 2 cutover).

2. **Vite Svelte SPA (`framework: "vite-svelte-spa"`)**
   - Pure Vite + Svelte 5 + UI8Kit client SPA (no SSR server required, static-hostable on any CDN/object storage).
   - Ships `src/data/entity.json` (schema) and `src/data/seed.json` (initial records derived from block props), resolved through a lightweight read-only `EntityStore` helper (with optional `VITE_ENTITY_API_URL` to fetch live records from a `laravel-starter` `/api/v1/collections/{name}` backend).
   - Preserves zero-backend preview and instant static deployment.

3. **Explicit exclusion of Rust build targets in `buildytech/chat`.**
   - Rust (`fastyrusty/starter`) is **out of scope** for `buildytech/chat` export and local build verification. Rust compilation consumes disproportionate CPU and RAM on low-core VPS and desktop machines and breaks interactive export/verify budgets (see [SLO: Entity v3 & Dual Export](../slo/entity-export.md)).
   - Because `smarty-cab/entity` v3 guarantees 1:1 schema, fingerprint, and SQLite/PostgreSQL parity with `fastyrusty/starter`, any exported `entity.json` remains portable to Rust outside `buildytech/chat` without burdening `buildytech/chat` with a Rust toolchain.

### Decision 3: Phased Refactor Plan

- **Phase 0 — Contract & Entity Gate (packages only):**
  - Vendor `smarty-cab/entity` v3 JSON Schema (`v3/application.schema.json`, `v3/field-types.json`) pinned by commit SHA and SHA-256 in `catalog/snapshot.config.json`.
  - Add `packages/page-contract` / `packages/builder-core` Entity v3 validator, canonical fingerprint v3, and `ext.entity` binding schema + formatter registry (`money`, `media`, `date`, `href`).
- **Phase 1 — Simple Block Bindings (all 52 blocks):**
  - Implement declarative binding resolver in `builder-core` covering Group 1 (12 direct blocks) and Group 2 (40 collection blocks), preserving static fallback props so Inspector, preview, and existing unit tests stay green.
  - Surface read-only binding badges and collection selector in Inspector (no breaking changes to `buildy:v1:*` storage).
- **Phase 2 — Dual Export Parity (Laravel Go SSR + Vite Svelte SPA):**
  - Add pinned `fastygo/laravel-starter` snapshot + `laravel-go-pack.ts` exporter alongside updated `pack.ts` (Vite Svelte SPA with `entity.json` + `seed.json`).
  - Add dual-target parity test suite: one `PageV2` + `entity.json` fixture exports cleanly to both targets, compiles (`npm run build` for Vite SPA; `go vet ./... && go test ./... && go build` for Laravel Go SSR), and renders matching headings, items, formatted prices, and media paths.
  - Deprecate ADR 0069's PocketBase `templ` snapshot after Phase 2 green cutover.
- **Phase 3 — Multi-Page Site Graph & First Interactive Blocks:**
  - Extend `ext.entity` with a declarative route/page graph (`/`, `/blog`, `/blog/{slug}`, `/shop`, `/shop/{slug}`, `/pages/{slug}`, `/contact`) matching `laravel-starter/internal/web/web.go`.
  - Introduce first mutation block (`lead-form-simple` bound to `leads`) with native POST SSR in Laravel Go and configurable API adapter in Vite Svelte SPA.

## Consequences and Risks

- **Positive:** Clean separation between `buildytech/chat` (content, Entity v3, site graph, lightweight Go/Svelte export) and `buildytech/studio` (engineering SDLC). Zero breaking changes to the 52 existing UI8Kit simple blocks or `page-spec/v2`. Fast, low-RAM builds on both targets.
- **Risks:**
  - *Entity v3 is pre-freeze RC (`urn:smarty-cab:entity:3`):* mitigated by pinning exact commit SHA and verifying `SHA256SUMS` in `snapshot.config.json`.
  - *Two export targets can drift visually:* mitigated by a shared skin/CSS pipeline (ADR 0074) and mandatory Phase 2 dual-target parity tests.
  - *Interactive blocks diverge between SSR and SPA:* mitigated by restricting Phase 0–2 to the 52 pure presentation blocks and defining the `EntityClient` seam before introducing form/mutation blocks in Phase 3.

## Checks

- All 52 blocks in `catalog/snapshot.config.json` accounted for in the audit (12 direct + 40 collection = 52; 0 interactive/form blocks).
- Verified against `fastygo/laravel-starter` commit `3c80530` (`entity/starter-cms.entity.json`, `internal/entity/model.go`, `internal/entity/store.go`, `internal/web/web.go`).
- Export and build SLOs tracked in [`.project/slo/entity-export.md`](../slo/entity-export.md).
