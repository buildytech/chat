# SLO: Entity v3 & Dual Export (Laravel Go SSR / Vite Svelte SPA)

Companion to [ADR 0075: Entity v3 Content Layer and Dual Export Focus](../adr/0075-entity-v3-dual-export.md).
Like [SLO: apps/chat-web](chat-web.md), these are **build, export, gate, and resource-envelope SLOs** measured locally and in CI — not hosted production uptime figures.

## Why No Rust Build Target

`buildytech/chat` runs on developer laptops, Wails desktop hosts, and compact VPS cells (2–4 vCPU, 2–4 GB RAM). Compiling a Rust starter (`fastyrusty/starter`) regularly exceeds 2–4 GB peak RSS and multi-minute cold compile times, violating both interactive export latency and host memory budgets. Focusing exclusively on **Vite Svelte SPA** and **Laravel Go SSR** keeps cold and warm builds fast, predictable, and well inside a 2 GB RAM envelope while preserving 1:1 `smarty-cab/entity` v3 database and schema parity.

## Export & Build Latency

| Indicator | Target | Window | Notes |
| --- | --- | --- | --- |
| Vite Svelte SPA ZIP generation (in-browser / host) | p95 **<= 500 ms** | per export (up to 20 blocks, local images) | Pure JS/TS pack (`pack.ts` + `entity.json` + `seed.json`), STORE ZIP, offline |
| Laravel Go SSR ZIP generation (in-browser / host) | p95 **<= 1000 ms** | per export (pinned `laravel-starter` snapshot) | Snapshot read + `entity.json` + seed + `site.json` + skin CSS, STORE ZIP, offline |
| Vite Svelte SPA downstream build (`npm run build`) | p95 **<= 20 s** (warm deps) | CI parity job, rolling 20 runs | Vite 6 + Svelte 5 production bundle |
| Laravel Go SSR downstream build (`go build -o site .`) | p95 **<= 15 s** (warm Go cache) / **<= 45 s** (cold) | CI parity job, rolling 20 runs | Single-binary Go build (`go vet ./... && go test ./... && go build`) |

## Resource Envelope (VPS / Desktop Host)

| Indicator | Target | Notes |
| --- | --- | --- |
| Peak RAM during ZIP export in `chat-web` | **<= 150 MB** delta | Measured over a 15-block page with local WebP images and `entity.json` |
| Peak RAM during downstream Vite Svelte SPA build | **<= 768 MB** RSS | Safe on 2 GB RAM VPS / desktop alongside IDE/browser |
| Peak RAM during downstream Laravel Go SSR build | **<= 512 MB** RSS | Single Go binary; no Cargo/LLVM peak memory spikes |
| Disk footprint of exported ZIP (uncompressed STORE) | Vite SPA **<= 2 MB**; Laravel Go SSR **<= 6 MB** (excl. user media) | Narrowed snapshot; no `.git`, `node_modules`, `vendor`, or `bin` |

## Gate Reliability & Determinism

| Indicator | Target | Window | Notes |
| --- | --- | --- | --- |
| Existing page gate pass rate (`schema -> props -> render probe`) | **100%** on fixture & catalog tests | every `main` CI run | Zero regressions across all 52 pinned simple blocks |
| Entity v3 validation + canonical fingerprint v3 check | **100%** pass on valid models; **100%** reject on invalid wire/bounds cases | every `main` CI run | Strict Draft 2020-12 + portable integer bounds + `entity:bind` drift check in Go |
| Binding resolution gate (`ext.entity` -> `props-schema`) | **100%** valid resolved props | every export & CI run | Unresolved collection/field/formatter fails fast before ZIP write |
| Deterministic export reproducibility | **100%** byte-identical ZIP | CI reproducibility check | Same `PageV2` + `entity.json` + skin + fixed timestamp produces identical SHA-256 for both targets |

## Dual-Target Parity

| Indicator | Target | Window | Notes |
| --- | --- | --- | --- |
| Dual-target parity suite (Laravel Go SSR vs Vite Svelte SPA) | **100%** green on canonical fixtures | every `main` CI run (from Phase 2) | Same `PageV2` + `entity.json` builds and boots on both targets |
| Semantic render parity (headings, item counts, formatted `money`, `media` paths, `{year}` macro) | **0** structural mismatches | every `main` CI run (from Phase 2) | Verified on Group 1 (direct) + Group 2 (collection) reference pages |
| CSP & privacy compliance on Laravel Go SSR export | **100%** pass | every `main` CI run (from Phase 2) | `img-src 'self' data:`, `style-src 'self'`, no external font/image CDNs |

## Measurement

- **Export timing & determinism:** unit/integration tests in `npm test` (`scripts/run-tests.mjs`) measuring ZIP assembly duration and SHA-256 stability.
- **Downstream build latency & RAM:** CI parity job (`/usr/bin/time -v` for peak RSS and wall time on `npm run build` and `go build`).
- **Entity v3 conformance:** `entity:fingerprint` and `entity:bind` inside exported `laravel-starter` project (`go test -v ./...`).

## Error Budget

- **Gate & parity SLOs (100% targets):** zero error budget on `main`. Any red gate, Entity schema drift, or dual-target parity failure blocks merging/tagging until fixed (never bypassed with skips).
- **Latency & CI build flakiness:** 5% budget over a rolling 20-run window for runner noise; sustained p95 breach (> 2 consecutive runs) triggers a profiling pass before adding new blocks or starter overlays.
