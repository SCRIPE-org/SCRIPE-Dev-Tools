# Shared Foundations in generated code

This guide describes the current `scripe-cli` source in this checkout. It does not claim that a Core helper or generated seam is an active, secure module adopter. Inspect the runtime contract and the owning module's decisions before enabling a capability.

## Basic module and feature

The CLI package is `SCRIPE-Dev-Tools/scripe-cli` (`npm run dev -- ...` or, after a successful build, `node dist/bin/scripe.js ...`). Run commands with the SCRIPE root as the discovered `scripe.config.json` project root.

```powershell
cd SCRIPE-Dev-Tools/scripe-cli
npm run dev -- new-module Inventory --backend-only --with-no-entity
npm run dev -- new-feature Inventory Warehouse -p "Name:string:required:max(120)" --backend-only
```

The no-capability path preserves current CRUD generation. It already emits ordinary search specs for CRUD list queries; this is not a multilingual derived index or a cross-module lookup provider. `--with-webhooks` selects the existing webhook path and does not mean transactional outbox production.

## Cross-module entity lookup

Use `--lookup-provider` only when a different module has a real picker/reference use case and the entity is an intentionally small reference catalog. `new-module` supports its generated initial entity, whose explicit lookup field is `Name`; use `--entity` to choose the entity name. `new-feature` requires an explicit non-PII label and search-field allowlist. Interactive runs recommend no provider and warn about the scan profile; if selected, they ask for the fields. Noninteractive options are deterministic, and the option description carries the same limitation.

The current repository query materializes at most 501 search matches, but that cap does not limit database rows examined: substring matching can scan the authorized entity scope. Use the generic provider only for intentionally small reference catalogs. Large entities require a module-owned indexed query plan and real provider query-plan verification.

```powershell
npm run dev -- new-module Inventory --entity Asset --backend-only --lookup-provider
```

```powershell
npm run dev -- new-feature WorkOrder WorkOrderLine -p "TenantId:guid,Name:string:required:max(160),Code:string:required:max(40)" --backend-only --lookup-provider --lookup-display-field Name --lookup-search-fields Name,Code
```

The generated provider registers the current key (`workorder.work-order-line`) and current Core `IEntityLookupProvider` signature. The lookup-only repository bypasses ambient EF filters to support hierarchy grants, then explicitly applies non-deleted plus the exact resolved tenant allowlist or platform-only scope before matching and candidate retrieval. Ordinary CRUD retains ambient filters. Add-feature generation refuses a direct custom `HasQueryFilter` in the module DbContext pending owner review. It orders by the selected label plus ID and fetches at most 501 candidates, returning up to 500 with `MayHaveMoreResults` when the bound is reached. Pages are clamped to 100 and served from that bounded stable candidate set; this basic substring picker does not promise exact counts beyond the cap or a scalable multilingual/fuzzy search plan. It uses the selected label/search fields only and checks current FLS before querying or resolving. Field selections must be declared non-PII strings. The generator refuses missing tenant scope and owner/department-only scopes, which this registry contract cannot express. A provider is rejected when the entity-type catalog is disabled. It generates provider contract tests and repository EF InMemory tests for parent/child, foreign, platform, deleted-row, by-ID and platform-wide cases. Generated C# compilation/runtime is still an explicit verification step. Additional module scope dimensions require an owning-module provider.

## Search, contact matching, and idempotency

This CLI version has no flags that generate a complete multilingual index, fuzzy repository query, contact search, or durable idempotency receipt. Do not infer those features from the existing CRUD `SearchSpec`, the pure Core normalizer/scorer, or a blueprint boolean.

The current Core signatures to inspect are `Core.Application.Abstractions.IEntityLookupProvider` and `IEntityLookupRegistry` in `SCRIPE-Backend/src/Core/Core.Application/Abstractions/IEntityLookupRegistry.cs`, plus `MultilingualSearchNormalizer`, `MultilingualSearchMatcher`, `ContactSearchNormalizer`, `ContactDuplicateCandidateScorer`, and `IdempotencyKey` under `SCRIPE-Backend/src/Core/Core.Application`. Confirm profiles and overloads in the current checkout. The module still chooses fields, query predicates, FLS, candidate cap, stable ordering, index storage, migration/backfill and rollback. Phone lookup needs an explicit valid region; email local-part policy is not inferred; candidate scores never prove identity or merge records.

The CLI refuses blueprint `security.idempotent: true` because the current `IdempotentEndpointAttribute` is cache-backed, permits missing keys to continue, and has no request fingerprint or durable module receipt. A meaningful mutation needs operation identity, a stable client key, canonical fingerprint/version, module-owned transaction/receipt and retention, replay authorization, quota/outbox semantics, concurrent conflict tests, and external-effect reconciliation. Do not use that attribute as a substitute.

Frontend generators in this CLI do not add stable business-intent keys or retry logic. Any future client support must use the existing service/repository path, a server-declared safe operation, a stable intent key and a fresh transport nonce per attempt.

## Outbox, Inbox and migration ownership

The module template calls `AddOutboxProcessing<TContext>()` and inherits Core Outbox/Inbox mappings, but its generated `DbContext` does not override `IncludeOutboxInMigrations`; Core currently defaults that flag to `false`. This does not satisfy accepted [ADR-011](../../../.agents/memory/DECISION_LEDGER.md), which requires module-owned provider migrations, while the newer owner intent is to provision event tables only for real workflows. The conflict remains open; this generator does not change the accepted ADR or claim that its current migrations own these tables. Resolve the decision before enabling or omitting event schema in new scaffolds; do not hand-edit migrations. In DDD mode, `new-feature` emits generic Created/Updated domain events and Core `BaseDbContext.SaveChanges` captures them transactionally. That existing template default is not workflow-specific consumer behavior; the Core Inbox table has cleanup code, but no reusable consequential consumer dedup adopter was found in inspected Core paths. Workflow producers and Inbox deduplication still need a real event use case and module-owned transaction tests.

The existing `new-event` command creates an `INotification` record and a logging handler. Studio's `gen-preview event` renders the corresponding `DomainEvent` contract and logging handler. Neither path chooses when an aggregate raises the event, proves transaction ownership, configures provider delivery, or deduplicates a consequential consumer. The preview catalog no longer offers a misleading `OutboxAsync` dispatch-mode selection; provide module-owned producer/consumer behavior only after the event meaning and transaction boundary are known.

## Migration and runtime evidence

Use the CLI migration workflow after checking the selected module, environment and provider in local configuration. Never target an unknown/shared database or reset one as a fixture.

```powershell
npm run dev -- db add-migration AddWarehouseLookupIndex -m Inventory -p PostgreSql
npm run dev -- db status --all
npm run dev -- db update -m Inventory -p PostgreSql
```

Use PostgreSQL as the real integration path for persistence changes when an approved disposable target is available. SQL Server and Oracle migration/translation artifacts are not live-engine proof; report each runtime as `NOT_VERIFIED` unless it was actually exercised. Preserve the official CLI's target checks and dry-run/inspect behavior.

## Current capability status

| Capability | Current generated path | Classification |
|---|---|---|
| Tenant/auth/PBAC/validation/observability hooks | Existing Host/Core composition; verify effective host and negative tests | **AUTOMATIC where composed** |
| Durable idempotency | No complete generator path; unsafe blueprint opt-in refused | **OPT-IN + MODULE-OWNED; NOT GENERATED** |
| CRUD list text search | Existing baseline SearchSpec/query | **AUTOMATIC baseline only; multilingual index N/A unless needed** |
| Multilingual/fuzzy search and contact matching | Pure current Core helpers; no general CLI repository adopter | **OPT-IN + MODULE-OWNED** |
| Entity lookup | Opt-in tenant-scoped provider; feature requires explicit fields, module initial entity uses Name | **OPT-IN; generated provider and repository scope tests** |
| Outbox/Inbox schema | Core mapping/processor registration is generated, but module context does not opt into migration ownership | **AUTOMATIC runtime wiring; MIGRATION OWNERSHIP CONFLICT with ADR-011** |
| Generic DDD Created/Updated event capture | Emitted by default DDD feature template and transactionally captured by Core `BaseDbContext.SaveChanges` | **AUTOMATIC current DDD template behavior; not a workflow-specific consumer** |
| Workflow producer/consumer, committed-effect audit | No generic capability flag; `new-event` alone is a notification/logging artifact | **OPT-IN when workflow exists; module-owned semantics/dedup** |
| Frontend retry intent | Not scaffolded by this CLI | **N/A to current generator** |
| Provider migrations | Official `scripe db` commands | **Conditional on persistence change** |
| Generated tests | CRUD unit templates plus generator structural tests | **Conditional; selected security behavior needs owner tests** |

Detailed evidence and known gaps are in `SCRIPE_SHARED_FOUNDATIONS_DELIVERY/07_SCAFFOLDING_CAPABILITIES_2026-10-21/`.
