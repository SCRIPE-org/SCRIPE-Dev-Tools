---
trigger: always_on
description: "Mandatory UAT readiness, seeding protocol, 11-point Definition of Done, and live browser acceptance verification across all SCRIPE functional slices."
---

# SCRIPE — Permanent UAT Readiness & Seeding Protocol

> **FOUNDER DIRECTIVE — EFFECTIVE IMMEDIATELY:**  
> Every SCRIPE implementation phase must deliver functionality that the founder can actually open, explore, and test in the development environment.  
> Successful builds, unit tests, migrations, and implementation reports alone are **NOT** sufficient for completion.  
> **Every completed functional vertical slice must be UAT-READY.**  
> This is a permanent project engineering rule governing all agents, subagents, and automated delivery pipelines.

---

## 1. Mandatory Seeding & Runtime Readiness

For every new or modified module, agents MUST verify and implement all applicable providers and seeders.

### 1.1 Permissions
- Permission definitions must be registered through the module's `IModulePermissionProvider` (e.g. `CRMPermissionProvider`).
- Permissions must be persisted through the existing platform seeding mechanism (`PermissionSeeder`, `RoleAndAdminSeeder`).
- Appropriate development roles must receive the required permissions via `DefaultRoles` or explicit role-permission seeding.
- Permission checks must be enforced on actual backend controllers/handlers (`[PermissionRequired(...)]` or `RequirePermission(...)`).
- Frontend actions, buttons, and navigation must respect permissions via `@core/hooks/use-permission` and `PAGE_PERMISSIONS`.
- Unauthorized users must not access restricted records or actions (returning HTTP 403 Forbidden or 404 per D4 security rules).
- *Registering permission definitions alone is never sufficient.*

### 1.2 Features & Editions
- Feature definitions must be registered through the module's `IModuleFeatureProvider` (e.g. `CRMFeatureProvider`).
- Features must be correctly associated with the appropriate Editions in `EditionSeeder.cs` (e.g. `sports-enterprise`, `sports-ultra`, etc.).
- Required features must be enabled for the explicitly designated development/demo tenants (e.g. Al-Ahly SC, `DevSeedConstants.AhlyTenantId`).
- Feature activation must be verified through the actual Entitlements engine.
- Disabled features must correctly hide or block corresponding functionality with clean UI fallbacks.
- *Never globally enable features for unrelated tenants or production customers.*

### 1.3 Quotas
- Quota definitions must be registered and seeded (e.g. `CRM.MaxPipelines`, `CRM.MaxLeads`, `CRM.MaxOpportunities`).
- Development tenant quotas must support realistic functional testing.
- Values must follow approved packaging and licensing decisions.
- Unlimited quotas must be represented using existing platform conventions (`"-1"`).
- Quota enforcement must be tested and verified where relevant.
- *Do not introduce arbitrary commercial limits without approval.*

### 1.4 Navigation & Menu Providers
- Module workspaces and pages must be registered through the existing `IModuleMenuProvider` architecture (e.g. `CRMMenuProvider`).
- Menu records must be seeded and discoverable in the database (`WorkspaceSeeder`, `MenuItemSeeder`).
- English and Arabic labels must be correctly configured with appropriate Lucide icons.
- Routes, feature flags, and required permissions must match actual implementation.
- Menus must be visible to authorized users and hidden from unauthorized users.
- *A successfully compiled page that cannot be reached through the normal application navigation is not considered UAT-ready.*

### 1.5 Production & Development Seeders
Maintain a strict distinction between:
- **Production Seeders (`IModuleSeeder`):** Safe, minimal, idempotent configuration and reference data (e.g. default commercial pipeline and canonical stages).
- **Development Seeders (`IModuleDevDataSeeder`):** Rich, realistic, deterministic, repeatable test scenarios covering all meaningful statuses, relationships, lifecycle transitions, permissions, and error scenarios.
- Where appropriate, seed multiple tenants and users with different access levels.
- **NEVER** insert development data into production.
- **NEVER** silently overwrite existing user-entered data.
- **IDEMPOTENCY INVARIANT:** Running the development seeder twice (`scripe db seed --dev -m <Mod>`) must not generate duplicates, violate unique constraints, or corrupt relationships.

---

## 2. Real Browser Founder UAT

Every functional slice must be verified in a real, unmocked browser environment:
1. Launch the actual development API (`:5035`) and Next.js frontend (`:3000`).
2. Verify the complete end-to-end user journey across all implemented pages and states.
3. Test that seeded data appears correctly after hard page refreshes (verifying persistence).
4. Verify navigation, role permissions, feature activation, validation errors, and bilingual English/Arabic (RTL) layouts.
5. **NEVER** use mocked API responses, fake timers, or in-memory stubs to simulate successful UAT.
6. Capture representative, full-resolution PNG screenshots for all implemented pages and critical states into `SCRIPE_UAT/EXECUTION_REPORTS/<TICKET>/screenshots/` (and bundle into the Evidence Pack).
7. If a page or sub-feature is intentionally unfinished or deferred, identify it clearly in the report rather than presenting it as complete.

---

## 3. Permanent 11-Point Definition of Done

For every functional vertical slice or feature deliverable, completion strictly requires:

1. **Code implemented** — Clean Architecture .NET 10 backend + Next.js 16 MVVM frontend matching all invariants.
2. **Builds and automated tests passing** — `scripe build backend` (0 errors), `scripe build frontend` (0 errors), unit tests passing.
3. **Database migrations verified** — EF Core migrations applied safely across targeted database providers.
4. **Permissions registered and assigned** — Registered in `IModulePermissionProvider`, seeded into roles, and enforced on endpoints/routes.
5. **Features activated for designated test tenant** — Configured in `EditionSeeder` and verified in Entitlements engine.
6. **Quotas configured** — Numeric limits registered in `IModuleFeatureProvider` and seeded per approved tier specifications.
7. **Menus and routes accessible** — Registered in `IModuleMenuProvider`, mapped in `PAGE_PERMISSIONS`, discoverable in UI navigation.
8. **Production/reference seeders verified** — Idempotent baseline data seeded via `IModuleSeeder`.
9. **Rich development data available** — Realistic multi-status records and test personas seeded via `IModuleDevDataSeeder`.
10. **Real browser UAT completed** — Unmocked Playwright browser acceptance test passing against live API and UI with PNG screenshots.
11. **Super Delivery Report and Evidence Pack generated** — Folder-encapsulated markdown report + self-contained `.zip` bundle created and mirrored to the active session Brain.

*If any requirement is not applicable to a specific technical task, it must be marked `N/A` with an explicit, sound technical justification. If UAT is blocked by external dependencies, report `UAT BLOCKED` with the exact root cause. Never manufacture a false passing result.*

---

## 4. Mandatory Execution Artifact Protocol

Every completed ticket or multi-ticket milestone MUST generate:
1. **Folder-Encapsulated Directory**:
   - `SCRIPE_UAT/EXECUTION_REPORTS/<TICKET>/` containing:
     - `SCRIPE-UAT_<TICKET>_SUPER_DELIVERY_REPORT.md`
     - `screenshots/` containing numbered, high-resolution PNG browser captures.
     - Test run logs and compilation verification outputs.
2. **Standalone Evidence Pack ZIP**:
   - `SCRIPE_UAT_<TICKET>_EVIDENCE_PACK.zip` containing all report assets, screenshots, and logs.
3. **Updated Master Evidence Bundle**:
   - `SCRIPE_UAT_FULL_REPORTS_AND_EVIDENCE.zip` uniting all completed milestone evidence packs.
4. **Brain Directory Mirroring**:
   - Copy all delivery reports and ZIP evidence packs into the active session Brain directory (`C:\Users\seifmoustafa\.gemini\antigravity\brain\<session-id>\`).

---

## 5. Founder Handoff Protocol

At completion, the agent MUST deliver a concise Founder UAT Handoff containing:
- **Development Application URL** (e.g. `http://localhost:3000`).
- **Available Pages & Routes** with direct URLs.
- **Designated Development Tenant & Test Roles** (usernames, emails, role boundaries).
- **Confirmation of Seeding** (Permissions, Features, Quotas, Menus, Dev Data).
- **Exact Seeding Commands** and verification output.
- **Features Ready for Testing** (concrete scenarios to click and test).
- **Known Limitations or Deferred Scope**.
- **Screenshots and Evidence Locations**.
- **Current Git Branches & Commit Hashes** across monorepo and submodules.

> ⚠️ **SECURITY LAW:** Never publish passwords, cryptographic secrets, private keys, or raw JWT tokens in reports or handoffs. Use configured development secrets or environment-managed credentials.

---

## 6. Pre-PR Core Convergence Checklist

Before opening or updating any module convergence or feature PR, verify every item below:

### Backend Convergence & Security
- [ ] All commands/queries use AstraFlow (`ICommand<T>`, `IQuery<Result<T>>`) returning `Result<T>` — zero `MediatR`, `AutoMapper`, or `AwesomeAssertions`.
- [ ] Mutating commands implement `IIdempotentCommand` with `IdempotencyContext.ResolveAmbientKey(IdempotencyKey)` (`BE-035`) and `IRequireFeature` (`RequiredFeatureName => "<Module>.Enabled"`).
- [ ] Authenticated queries implement `IRequireFeature` and enforce tenant/branch scope (`IOperationalScopeAccessResolver` / `ApplyTenantFilters`).
- [ ] Controllers declare `[BelongsToModule("<Module>")]`, `[Resource("<resource>")]`, `[PermissionRequired("...")]`, `[ModelBinder(BinderType = typeof(EncryptedGuidModelBinder))] Guid id` + `IIdEncryptionService` (`AllowLegacyPlaintextStringFallback = false`), and `this.ErrorResult(...)`.
- [ ] Sensitive entity properties carry `[AuditRedacted]` (`BE-040`) and field-level security (`IHasRestrictableFields`), and CSV exports neutralize formula injection via `CsvFormulaGuard.Neutralize`.
- [ ] Background jobs implement `IAutoRegisteredJob`; receipt contexts wire `AddModuleReceiptContext<TModuleDbContext>()` alongside `IIdempotencyReceiptPurger`.

### Multi-DB Migrations & Seeding
- [ ] **`BE-043` static parity clean:** All `.Designer.cs` files target `[DbContext(typeof(<Provider><Module>DbContext))]`, have non-empty `BuildTargetModel`, match migration counts across `SqlServer`/`PostgreSql`/`Oracle`, and have zero unguarded `HasColumnType("jsonb")` or hardcoded `.ToTable(..., "schema")` in shared configs.
- [ ] **Dynamic EF drift = 0:** `scripe db diff --all-providers` (`dotnet ef migrations has-pending-model-changes`) passes across `SqlServer`, `PostgreSql`, and `Oracle`.
- [ ] **2x clean-DB seed idempotent:** `scripe db seed --verify-idempotent --dev` passes two consecutive runs on a disposable clean non-production database with verified row-count parity (no duplicate rows or constraint errors).

### Frontend Convergence & Design System
- [ ] Strict 5-layer MVVM (`View -> ViewModel -> IRepository -> Service -> IApiService`), zero `getModuleApiService` in Views, zero `window.open` unauthenticated exports.
- [ ] Standard `@core/ui/*` primitives (`FE-019`/`FE-027`), `TanStackCrudTable` (zero legacy `GenericTable` usage), `useEnhancedToast()` (zero raw `alert()`).
- [ ] ViewModels and TanStack Query hooks scope query keys with `useCurrentTenantId()`.
- [ ] **`FE-037` static contrast & Tailwind 4.3.5 clean:** Zero removed v3 `*-opacity-*` or non-quarter-step spacing utilities, zero unbacked `text-white` on light/adaptive surfaces (Tailwind v4 `nx-*/<alpha>` via `color-mix()` is valid).
- [ ] Full EN/AR locale parity (`scripe validate-locales` clean, zero inline `isAr ?` ternaries).

### Universal CLI Verification Gate
- [ ] `scripe build backend` (0 errors) & `scripe build frontend` (0 errors)
- [ ] `scripe arch-check` (`0` criticals/errors including `FE-037` & `BE-043`)
- [ ] `scripe check` (lint + format + build + tests + locales + pending-model check)
