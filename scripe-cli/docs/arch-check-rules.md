# SCRIPE Architecture Compliance Rule Catalog (`scripe arch-check`)

> **Canonical Reference — `scripe-cli` v5.3.1**
> Enforced by `scripe-cli/src/commands/arch-check.ts`, `arch-check-scanner.ts`, and `arch-check-security-rules.ts`.  
> **Active Rule Count:** **103 rules** (**50 Backend** `BE-000`–`BE-051`, **48 Frontend** `FE-001`–`FE-051`, **5 Mobile** `MO-001`–`MO-005`; `BE-010`, `BE-011`, `FE-014`, `FE-028`, `FE-029` are retired/reserved).

---

## 1. CLI Invocation & Options

```bash
scripe arch-check                                    # Full deep scan (all targets)
scripe arch-check --target frontend --depth quick    # Quick frontend structure check
scripe arch-check --target backend -m Identity       # Single backend module
scripe arch-check --target mobile                    # Flutter SCRIPE-Coach-App scan
scripe arch-check --rules BE-043,BE-044,BE-045       # Specific rule IDs only
scripe arch-check --changed --base origin/development # PR-scoped scan on changed files only
scripe arch-check --export json -o ./reports/        # Export JSON report (html/docx fall back to JSON; use Studio for HTML/DOCX)
scripe arch-check --fix                              # Auto-remediate supported FE barrel/import issues
scripe arch-check --json                             # Machine-readable JSON output (exits 1 on criticals)
```

| Option | Default | Description |
|---|---|---|
| `--target <target>` | `all` | `all`, `frontend`, `backend`, `mobile` |
| `--depth <depth>` | `deep` | `quick` (structure), `standard` (+imports), `deep` (full AST/source/security scan) |
| `-m, --module <modules...>` | all | Restrict scan to specific module(s) |
| `--exclude <modules...>` | `_template` | Exclude module(s) from scan |
| `--rules <rules...>` | all | Comma/space-separated rule IDs (e.g. `FE-037 BE-043`) |
| `--changed` | `false` | Scope violations to files modified in the current working tree / branch diff |
| `--base <ref>` | auto | Git base ref for `--changed` scoping (e.g. `origin/development`) |
| `--export <format>` | — | Export report as `json` (`docx` and `html` emit a JSON fallback in CLI — use `scripe studio` for formatted HTML/DOCX reports) |
| `-o, --output <path>` | `./reports` | Output directory for exported artifacts |
| `--fix` | `false` | Apply deterministic auto-fixes where supported (e.g. `FE-015`) |
| `--json` | `false` | Emit JSON report to stdout |

### Scoring & Exemptions
- **Weighted Score:** `arch` (50%), `pattern` (35%), `organization` (15%); penalties are `critical = -15`, `warning = -5`, `info = -1`.
- **Exemption Syntax:** Use line-level or file-level `ARCH-EXCEPTION` or rule-scoped `@arch-exception <RULE-ID>` comments (e.g. `// @arch-exception FE-041: <justification>`). Scoped exemptions never suppress unrelated rules in the same file.

---

## 2. Backend Rules (`BE-000` – `BE-051`, 50 Active Rules)

| Rule ID | Title | Severity | Summary |
|---|---|---|---|
| `BE-000` | Owned CQRS/Mapping | `critical` | Prohibits `MediatR`, `AutoMapper`, and `FluentAssertions`/`AwesomeAssertions` in favor of AstraFlow (`ICommand`, `IQuery`, `[AstraGenerateMapping]`). |
| `BE-001` | Domain Project | `critical` | Verifies `{Module}.Domain` project exists inside the 3-project Clean Architecture layout. |
| `BE-002` | Entity Inheritance | `warning` | Domain entities inherit from platform base types (`AuditableEntity`, `AggregateRoot`, `Entity`). |
| `BE-003` | Entity Id Type | `warning` | Entities use strongly-typed `Guid` primary identifiers. |
| `BE-004` | ICommand | `critical` | Mutating Application commands implement `AstraFlow.Contracts.ICommand<T>` returning `Result<T>`. |
| `BE-005` | IQuery | `critical` | Read queries implement `AstraFlow.Contracts.IQuery<Result<T>>`. |
| `BE-006` | DTOs | `warning` | Application layer defines explicit request/response DTO contracts rather than leaking domain entities. |
| `BE-007` | Controller Injection | `critical` | API controllers dispatch only via `ISender`/`IMediator` AstraFlow interfaces — never inject repositories or `DbContext` directly. |
| `BE-008` | Dependency Direction | `critical` | Clean Architecture dependency direction (`Domain` has zero outward refs; `Application` does not reference `Infrastructure`; controllers use `this.ErrorResult(...)` / `Result<T>`). |
| `BE-009` | Domain Isolation | `critical` | Domain project must not reference EF Core, ASP.NET Core, or Infrastructure packages. |
| `BE-012` | UnitOfWork | `warning` | Command handlers persist mutations through `IUnitOfWork` / repository abstraction. |
| `BE-013` | EF Configs | `info` | Entities have dedicated `IEntityTypeConfiguration<T>` classes in Infrastructure. |
| `BE-014` | Validators | `info` | Mutating commands have paired FluentValidation `AbstractValidator<T>` classes. |
| `BE-015` | Virtual Navigation | `critical` / `warning` | Enforces navigation property virtual/lazy-loading rules across entities. |
| `BE-016` | Entity Constructor | `warning` | Domain entities provide parameterless EF constructors (`private` / `protected`) alongside rich constructors. |
| `BE-017` | Entity Collection Type | `warning` | Entity navigation collections use encapsulated `IReadOnlyCollection<T>` / backing collections rather than mutable `List<T>` setters. |
| `BE-018` | Async Method Naming | `warning` | Asynchronous methods end with `Async` and propagate `CancellationToken`. |
| `BE-019` | String Property Initialization | `warning` | Non-nullable string properties are safely initialized (`string.Empty`) or marked `required`. |
| `BE-020` | File Length | `warning` | Flags oversized `.cs` source files that should be decomposed. |
| `BE-021` | Cross-Module Reference | `critical` | Prohibits direct `.csproj` or namespace references to another module's `Domain`, `Application`, or `Infrastructure` (must use `Core` ports/contracts). |
| `BE-022` | Background Job DI Registration | `critical` | Background jobs implement `IAutoRegisteredJob` and register cleanly with DI. |
| `BE-023` | EF Configuration Audit | `warning` | Audits EF Core configurations for max lengths, decimal precision, indexes, and deletion behavior. |
| `BE-024` | DateTime UtcNow Discipline | `warning` | Prohibits `DateTime.Now` / `DateTimeOffset.Now`; mandates `UtcNow` / `TimeProvider`. |
| `BE-025` | Optimistic Concurrency RowVersion | `warning` | Concurrency-sensitive entities implement `IConcurrencyAwareEntity` / `RowVersion`. |
| `BE-026` | Explicit Enum Values | `warning` | Domain enums assign explicit integer values (`= 0`, `= 1`, ...) to prevent persistence drift. |
| `BE-027` | Controller Pagination Guard | `warning` | List endpoints enforce bounded pagination (`pageSize` clamping / `PagedRequest`). |
| `BE-028` | Exception Throwing in Handlers | `critical` | Command/query handlers return `Result.Failure(...)` instead of throwing control-flow exceptions. |
| `BE-029` | Sealed Handlers | `warning` | CQRS handler classes are `sealed`. |
| `BE-030` | Managed Code Guarantee | `critical` | Prohibits `unsafe` blocks, pointers, and unmanaged P/Invoke in module code. |
| `BE-031` | Command Cache Invalidation | `warning` | Mutating commands invalidate affected cache partitions via `IInvalidatesCache` or cache service. |
| `BE-032` | Public Member XML Docs | `info` | Public classes/interfaces/methods carry `/// <summary>` XML documentation. |
| `BE-033` | Cross-Module EF Navigation Prohibited | `critical` | Forbids EF foreign-key navigation properties pointing across module boundaries. |
| `BE-034` | Cross-Module Persistence Navigation | `critical` | Forbids cross-module joins/DbSet access inside module repositories or `DbContext`s. |
| `BE-035` | Unified Idempotency Transport | `critical` | Mutating commands implement `IIdempotentCommand` and resolve keys via `IdempotencyContext.ResolveAmbientKey(IdempotencyKey)`. |
| `BE-036` | Domain-First Naming | `critical` | Prohibits ephemeral delivery names (`Wave*`, `Phase*`, `Sprint*`, `Task1..N`, `Milestone*`) in filenames and C# symbols. |
| `BE-037` | Encrypted ID Parsing Invariant | `critical` / `warning` | Controllers bind IDs via `EncryptedGuidModelBinder` / `IIdEncryptionService` without legacy plaintext fallback. |
| `BE-038` | Hardcoded Session Lifetime Prohibited | `critical` | Prohibits hardcoded cookie/JWT/session expirations bypassing configuration. |
| `BE-039` | Pre-Auth Query Filter Bypass | `critical` | Audits `IgnoreQueryFilters()` usage prior to authentication/tenant resolution. |
| `BE-040` | Sensitive Entity Audit Redaction | `critical` | Sensitive entity properties (`Secret`, `PasswordHash`, `PrivateKey`, `TotpSecret`, etc.) must carry `[AuditRedacted]`. |
| `BE-041` | Raw SQL & Shared HttpClient Guard | `critical` | Prevents unparameterized SQL interpolation and `new HttpClient()` socket-exhaustion anti-patterns. |
| `BE-042` | Host, Container & NuGet Hardening | `critical` | Audits Host/Dockerfile/CPM package pinning and container security posture. |
| `BE-043` | Multi-DB Migration & Config Parity | `critical` | Verifies `.Designer.cs` `[DbContext(typeof(<Provider><Module>DbContext))]`, non-empty `BuildTargetModel`, `*ModelSnapshot.cs` `[DbContext]` + `BuildModel`, equal migration counts across `SqlServer`/`PostgreSql`/`Oracle` (or matching post-baseline deltas strictly above ADR-pinned `BE043_LINEAGE_BASELINES`, e.g. `Contacts` `ADR-P03-02`: `SqlServer:5, PostgreSql:5, Oracle:0`), multiline `.ToTable(..., schema: ...)` detection, brace-depth/method-aware provider guards, and expanded provider-specific column types (`jsonb`, `timestamptz`, `datetime2`, `datetimeoffset`, `clob`, `nclob`, `blob`, `varchar2`, `nvarchar2`, `bytea`, `varbinary(max)`, `ntext`). |
| `BE-044` | Tenant Entity RLS Classification & Policy Coverage | `critical` | Prohibits `AddDbContextPool`/`AddPooledDbContextFactory` and verifies every tenant-scoped `DbSet<T>` entity is classified in `RlsPolicyRegistry.cs`. |
| `BE-045` | RLS Bypass & Raw SQL Safety Guard | `critical` | Blocks privileged DB credentials / RLS disable flags in prod/staging configs, restricts raw SQL/connection primitives to allowlisted infrastructure files, and bans `RlsElevationReason.TestFixture` from `src/`. |
| `BE-046` | Rendering Library Boundary | `critical` | Keeps PDF/Excel/document rendering libraries out of `Domain` and `Application` projects. |
| `BE-047` | Binary Command Cache Exclusion | `critical` | Prevents binary/stream export results from entering response/distributed caches. |
| `BE-048` | Controller Binary/CSV Rendering Boundary | `critical` | Enforces `CsvFormulaGuard.Neutralize` and safe `Content-Disposition` headers on controller exports. |
| `BE-049` | DataExchange & Reporting Provider Layering | `critical` | Enforces clean boundary isolation for DataExchange and reporting provider adapters. |
| `BE-050` | Handler Service Locator Prohibited | `critical` | Prohibits `IServiceProvider.GetService`/`GetRequiredService` service-locator usage inside CQRS handlers. |
| `BE-051` | Application EF Core Boundary | `critical` | Prohibits direct `<PackageReference Include="Microsoft.EntityFrameworkCore*">` (outside `CatalogPricing`, `CustomFields`, `Entitlements`, `Finance`) and `<FrameworkReference Include="Microsoft.AspNetCore.App">` (outside `CRM`, `DataTransfer`) in `{Module}.Application.csproj` (does not scan C# source files). |

---

## 3. Frontend Rules (`FE-001` – `FE-051`, 48 Active Rules)

| Rule ID | Title | Severity | Summary |
|---|---|---|---|
| `FE-001` | Entity | `critical` | Sub-module defines domain entity/schema in `src/domain/entities/`. |
| `FE-002` | IService | `critical` | Sub-module defines `I*Service` interface in `src/domain/interfaces/`. |
| `FE-003` | IRepository | `critical` | Sub-module defines `I*Repository` interface in `src/domain/interfaces/`. |
| `FE-004` | Models | `critical` | Data layer defines wire DTO models in `src/data/models/`. |
| `FE-005` | Mapper | `warning` | Data layer defines mapper transforming API models to domain entities in `src/data/mappers/`. |
| `FE-006` | Service | `critical` | Data layer defines service implementation (`*Service.ts`) and endpoint constants. |
| `FE-007` | Repository | `critical` | Data layer defines repository implementation (`*Repository.ts`). |
| `FE-008` | ViewModel | `critical` | Presentation layer defines hook-based ViewModel (`use*ViewModel.ts`). |
| `FE-009` | View | `critical` | Presentation layer defines view component(s) in `src/presentation/views/`. |
| `FE-010` | Entity Pattern | `warning` | Domain entities use Zod schemas / TypeScript types cleanly without UI coupling. |
| `FE-011` | VM→ApiService | `critical` | Prohibits ViewModels from calling `getModuleApiService` or `ApiService` directly (must go through Repository). |
| `FE-012` | View→Data | `critical` | Prohibits Views from importing from `src/data/` (must consume ViewModel props/hooks only). |
| `FE-013` | Service DI | `warning` | Sub-module services/repositories are wired via `di.ts` factory container. |
| `FE-015` | Barrel Export | `info` | Module/sub-module exposes clean `index.ts` barrel export (auto-fixable with `--fix`). |
| `FE-016` | DI Container | `critical` | Sub-module defines `di.ts` wiring Services, Repositories, and `getModuleApiService`. |
| `FE-017` | Page→Data | `critical` | TanStack `src/routes/` entries must not import from `src/data/` directly. |
| `FE-018` | View→DI | `critical` | Presentation views must not import `di.ts` directly (inject via ViewModel). |
| `FE-019` | Shared UI Component | `warning` | Enforces `@core/ui/*` primitives (`TanStackCrudTable`, `useEnhancedToast()`, etc.) over legacy/duplicate primitives. |
| `FE-020` | File Length | `warning` | Deep scans flag source files over 300 lines in discovered features and shared frontend code, including core, shell, routes and module code outside feature src directories. Excludes tests, declarations, generated files, locales and stories. Existing `FILE-EXCEPTION` markers are honored. |
| `FE-021` | Zustand API Cache | `warning` | Prohibits caching server API payloads inside Zustand stores (use TanStack Query). |
| `FE-022` | Page Code Splitting | `warning` | Encourages thin TanStack file routes with automatic Vite splitting or explicit React lazy loading. |
| `FE-023` | Raw Network Call | `critical` | Prohibits raw `fetch()`, `axios`, or `XMLHttpRequest` inside modules (must use `ApiService`). |
| `FE-024` | Component Hook Call | `critical` | Enforces React Hook placement and prevents invalid hook usage inside components. |
| `FE-025` | Hook File Naming | `warning` | Custom hook files follow `use-*.ts` / `use*.ts` naming convention. |
| `FE-026` | Exported Member JSDoc | `info` | Exported module APIs/components include JSDoc comments. |
| `FE-027` | Raw Form Element Prohibited | `warning` | Prohibits raw `<input>`, `<select>`, `<textarea>`, `<button>` when `@core/ui/*` primitives are required. |
| `FE-030` | Hollow Mapper | `warning` | Mappers must perform genuine schema/field mapping rather than pass-through identity casts. |
| `FE-031` | Zustand Persist Server State | `critical` | Prohibits persisting server/auth/tenant state into `localStorage` via `zustand/middleware` `persist`. |
| `FE-032` | Route-to-Submodule 1:1 Ownership | `warning` | Verifies TanStack file routes map cleanly to owning module/sub-module slices. |
| `FE-033` | React 19 Member Dependency | `warning` | Flags React 19 anti-patterns (unstable deps, removed legacy APIs). |
| `FE-034` | Domain-First Naming | `critical` | Prohibits `Wave*`, `Phase*`, `Sprint*`, `Task1..N`, `Milestone*` in frontend/E2E filenames. |
| `FE-035` | Client Bundle Secret & Raw HTML Guard | `critical` | Blocks secrets in `VITE_*` settings and client code, raw `dangerouslySetInnerHTML`, and unsafe JSX `<iframe sandbox>` attributes. |
| `FE-036` | Cross-Origin postMessage Guard | `critical` | Prohibits `postMessage(..., "*")` wildcard origins and unvalidated `message` event listeners. |
| `FE-037` | Tailwind v4 & Light-Mode Contrast | `critical` | Enforces Tailwind CSS 4.3.5 compliance (bans removed v3 `*-opacity-*`, non-quarter-step spacing, and unbacked `text-white` on light/adaptive surfaces; Tailwind v4 `nx-*/<alpha>` modifiers are valid). |
| `FE-038` | Data Exchange & Download Hygiene | `critical` | Prohibits `window.open` unauthenticated exports and enforces safe authenticated blob downloads. |
| `FE-039` | Core→Module Runtime Boundary | `critical` | Prohibits `src/core/` from importing concrete module internals (`@/modules/*` — must use Core contracts/registries). |
| `FE-040` | Core UI Direct API Prohibited | `critical` | Prohibits `@core/ui/*` components from calling APIs or fetching data directly. |
| `FE-041` | Effective Security-Scope Query Key Isolation | `warning` | Requires TanStack Query keys in ViewModels/hooks to include `useCurrentTenantId()` / effective security scope tuple (with lexical-scope & ES6 shorthand checks). |
| `FE-042` | Mount-Time Write & Global Opacity-0 Stagger Guard | `warning` | Flags mount-time mutations/localStorage writes inside `useEffect` and global `opacity: 0` stagger traps that stall first paint. |
| `FE-043` | Arabic RTL Physical CSS & Physical-Key Shortcut Guard | `warning` | Flags physical directional CSS (`ml-`/`mr-`/`pl-`/`pr-`/`left-`/`right-`) instead of logical RTL properties (`ms-`/`me-`/`ps-`/`pe-`/`start-`/`end-`) and physical-key shortcut traps. |
| `FE-044` | TanStack Query v5 Conditional isLoading Trap Guard | `warning` | Flags TanStack Query v5 `isLoading` vs `isPending`/`fetchStatus` traps on conditionally disabled queries. |
| `FE-045` | Bare LoadingSpinner View Hijack Prohibition | `warning` | Prevents full-view unlabelled `LoadingSpinner` replacement when skeleton/accessible region patterns are expected. |
| `FE-046` | Accessible Loading Region & Workspace Boundary Hygiene | `warning` | Enforces accessible `<LoadingRegion>`, `<PageSkeleton>`, `<output>`, or `role="status"` landmarks and workspace boundary isolation in loading/skeleton views. |
| `FE-047` | Eager Locale Registry & Permission Key Integrity | `warning` / `critical` | Emits `warning` when a module locale barrel is missing from `module-registry.ts`, and `critical` on `SYSTEM_PERMISSIONS` key collisions (containment checks skip paths outside `SCRIPE-Frontend` root). |
| `FE-048` | Tailwind v4 Source Scope Guard | `critical` | Scans all `src/**/*.css` files (respecting module/exclude filters) and requires `@import "tailwindcss" source("../");` (or a narrower path strictly inside `src/`), blocking unscoped imports and root-escaping `source(...)`/`@source` directives that parse `.md` docs into broken CSS. |
| `FE-049` | Zero Full-Page Spinner Regression Guard | `critical` | Enforces `UX-DEC-01` Candidate A by banning non-inline/large `<LoadingSpinner>` in views, `src/routes/**`, layouts/loading/pages (case-insensitive, incl. `*Page.tsx` and `*Pending.tsx`), and guards, any `fullHeight`/`fullScreen`/`fullPage` `<LoadingSpinner>`, and legacy `<FullPageLoader>`/`<FullPageSpinner>`/`<FullScreenSpinner>`/`<PageSpinner>` tags. |
| `FE-050` | Record Action Menu Presentation-Mode Prohibition | `critical` | Enforces `V07.1 S05 Amendment A` by banning presentation-mode switchers (`Open in Side Sheet` / `Split View` / `Full Page` / Arabic verbs `فتح`/`عرض`/`تحرير`/`تبديل`/`تشغيل` / `kind: "presentation-mode"` / `isPresentationMode: true`) outside `RecordDisplayPreferencesPanel.tsx`, `record-presentation-preferences.ts`, `dataGridFlsAndExport.ts`, `core/locales/**`, and `locales/*.{en,ar}.ts`. |
| `FE-051` | Route Lifecycle Contract Guard | `critical` | Enforces `SCRIPE-832` route lifecycle integrity: validates every `availability` literal in `src/core/config/app-route-manifest.ts` and its directly spread named arrays from `./route-manifest/*.ts` against `RouteAvailability`, keeps retired `/customization/{themes,gallery,menus}` as `"retired"` (never `"published"`), keeps `/customization/branding` `"published"`, and verifies `src/proxy.ts` enforces `isRouteUnavailableInEnv` (`404`) and `isDevBlocked` (`disabled: isDevBlocked`). |

---

## 4. Mobile Rules (`MO-001` – `MO-005`, 5 Active Rules)

Enforced on `SCRIPE-Coach-App/lib/features/` when `--target all` or `--target mobile` is run:

| Rule ID | Title | Severity | Summary |
|---|---|---|---|
| `MO-001` | Direct Dio Calls Prohibited | `critical` | Presentation `.dart` files must not import `package:dio/dio.dart` or call `Dio` directly. |
| `MO-002` | Direct Drift Calls Prohibited | `critical` | Presentation `.dart` files must not import `package:drift/drift.dart` directly. |
| `MO-003` | SafeBloc Inheritance Mandate | `warning` | `*_bloc.dart` classes must extend `SafeBloc<...>` rather than raw `Bloc<...>`. |
| `MO-004` | Direct Data Import Prohibited | `critical` | Presentation files must not import `/data/`, `/models/`, or `/datasources/`. |
| `MO-005` | Mobile Feature Structure | `info` | Feature directories must contain a structured `presentation/` directory (`views/` and `blocs/`). |
