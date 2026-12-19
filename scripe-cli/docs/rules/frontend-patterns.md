---
trigger: glob
globs: "SCRIPE-Frontend/**, **/frontend/**"
description: "Zustand stores, TanStack Query hooks, useCrudViewModel, and React 19 compiler discipline."
---

# SCRIPE Frontend Patterns & State Management Rules

> These rules cover state management, CRUD engine, permissions, providers,
> and patterns specific to the Vite frontend.

---

## State Management

### Dual-Store Strategy
| Store | Purpose | Library |
|---|---|---|
| **Client State** | Auth, UI prefs, toast, tenant context | Zustand |
| **Server State** | API data, caching, refetch | TanStack Query v5 |

### Zustand Stores (`core/store/`)
- `useAppStore` — auth state, user data, permissions, tenant context
- `useUIStore` — sidebar, modals, themes, layout preferences
- **NEVER put server data (API responses) in Zustand** — use TanStack Query

### TanStack Query Patterns
```typescript
// In viewmodels, use query keys consistently:
const queryKey = ["entities", page, pageSize, filters];

// Invalidate after mutations:
queryClient.invalidateQueries({ queryKey: ["entities"] });
```

---

## Generic CRUD Engine (`core/crud/`)

The CRUD engine provides reusable components for data management:

### View Pattern (200 lines max)
```tsx
export function MyEntityView() {
  const vm = useMyEntityViewModel();
  return (
    <div>
      <StatisticsSection {...vm.statistics} />
      <FilterSection {...vm.filters} />
      <GenericCrudView crud={vm.table} columns={vm.columns} />
    </div>
  );
}
```

### Column Helpers
```typescript
column.index("No");           // Row number
column.text("name", "Name");  // Simple text
column.date("createdAt", "Date", { locale: "en-GB" });
column.status("status", "Status", statusMap);
column.switch("isActive", "Active", { getChecked, onChange, isLoading });
column.link("email", "Email", { type: "email" });
column.custom("field", "Header", renderFn);
```

### ViewModel Contract
```typescript
// Standard return shape for CRUD ViewModels:
{
  table: { items, pagination, ... },
  columns: ColumnDef[],
  statistics: StatisticsData,
  filters: FilterControls,
  form: { create, update, delete, ... },
}
```

---

## Permission System (Frontend)

### Checking Permissions
```tsx
// Hook
const canCreate = usePermission("admins.create");

// Component
<PermissionGate permission="reports.export">
  <ExportButton />
</PermissionGate>
```

### Adding Permissions for New Features
1. Add constants to `src/core/common/types/permissions.ts`:
   ```typescript
   export const SYSTEM_PERMISSIONS = {
     MY_ENTITY: {
       VIEW: "my_entity.view",
       CREATE: "my_entity.create",
       UPDATE: "my_entity.update",
       DELETE: "my_entity.delete",
     },
   };
   ```
2. Add route mapping in `PAGE_PERMISSIONS`:
   ```typescript
   "/my-entities": [SYSTEM_PERMISSIONS.MY_ENTITY.VIEW],
   ```

> ⚠️ **Frontend permission checks are UX-only (hide/show buttons).
> Backend is ALWAYS the security gatekeeper.**

---

## Provider Stack (`core/providers/`)

The app wraps in these providers (order matters):
1. `QueryProvider` — TanStack Query
2. `LanguageProvider` — i18n + RTL/LTR switching
3. `MainProvider` — Auth guard + hydration protection

### Auth Flow (Frontend)
1. Login → receive JWT + refresh token (httpOnly cookie)
2. JWT stored in Zustand `useAppStore`
3. Axios interceptor attaches Bearer token + CSRF + replay headers
4. On 401 → automatic refresh via `/auth/refresh`
5. On refresh fail → redirect to login

---

## Localization (Frontend)

### Architecture: Eager-Loaded Sub-Module Locales (Zero-Flash)
- **Core kernel (`core/locales/`)**: Shared platform keys (~1,156) — validation, common UI, navigation, charts
- **Module registry (`core/locales/module-registry.ts`)**: Eagerly imports ALL sub-module locales at build time — zero flash on first render
- **Sub-module locales (`{sub-module}/locales/`)**: Feature-specific keys, strictly co-located inside each named sub-module directory
- **Auto-wiring**: `scripe new-module` and `scripe remove-module` automatically update `module-registry.ts`

### Using Translations
```typescript
const { t, language, direction, setLanguage } = Language();
t("common.loading");                    // Core shared key
t("admin.columns.email");              // Module-scoped key
t("errors.minLength", { min: 5 });     // Interpolation
```

### Sub-Module Locale Registration
All sub-module translations are eagerly loaded via `module-registry.ts` — available on first render.
`useModuleLocales()` is still safe to call but becomes a **harmless no-op** since translations are already in the registry.

```typescript
// Optional — translations already available via module-registry.ts
import { useModuleLocales } from "@core/hooks/use-module-locales";

export function MyView() {
  useModuleLocales(() => import("../../../locales"), "my-submodule");
  const { t } = useI18n();
  return <h1>{t("mySubmodule.title")}</h1>;
}
```

### Adding New Translation Keys
1. **Sub-module keys** → Add to `{sub-module}/locales/{sub-module}.en.ts` and `{sub-module}.ar.ts`
2. **Shared keys** → Only if used by core components or 2+ modules → `core/locales/en.ts` + `ar.ts`
3. **Registry** → New sub-modules are auto-wired by `scripe new-module`. Manual additions: add import + spread in `core/locales/module-registry.ts`
4. **Parity** → EN and AR files MUST have identical key structures
5. **Unicode** → All AR files must use native UTF-8 (no `\uXXXX` escapes)
6. **Verify** → Run `scripe validate-locales` after changes

### Standalone Documentation Portal Architecture (`SCRIPE-Docs-Portal`)

The documentation is housed in the decoupled monorepo portal **`SCRIPE-Docs-Portal`** (`docs.scripe.org` / `localhost:3002`), running on Next.js 16. `SCRIPE-Frontend` performs redirects to `VITE_DOCS_URL` and contains zero legacy docs pages.

#### Documentation Toolchain Commands
```bash
scripe build docs     # Compile the documentation portal
scripe dev docs       # Run docs dev server with hot reload on port 3002
scripe docs sync      # Synchronize TypeScript contracts and generate docs
scripe docs validate  # Validate documentation models and coverage
```

#### Where Documentation Lives
All technical and commercial documentation lives inside `SCRIPE-Docs-Portal/`:

| Purpose | Location |
|---|---|
| Page structure & content | `SCRIPE-Docs-Portal/src/data/content/{category}/{page}.ts` |
| English translations | `SCRIPE-Docs-Portal/src/locales/pages/{category}/en.ts` |
| Arabic translations | `SCRIPE-Docs-Portal/src/locales/pages/{category}/ar.ts` |
| Other languages (fr, ru, zh, es, de) | `SCRIPE-Docs-Portal/src/locales/pages/{category}/{lang}.ts` |
| Commercial docs | `SCRIPE-Docs-Portal/src/data/content/commercial/` |

> ⚠️ **MANDATORY RULE:** NEVER create `.md` files in `docs/` or the project root for developer/architecture docs. The `SCRIPE-Docs-Portal` is the single authoritative source of truth.

---

## Route Structure

Create native TanStack Router entries under `src/routes`. Use `_auth` for public authentication pages and `_modules` for authenticated pages. Pathless layout names are excluded from URLs, menus and permission keys.

1. Use `scripe new-page "reports/invoices/[id]" --permission Reports.View` to scaffold `src/routes/_modules/reports/invoices/$id/index.tsx`. Existing leaf files and index routes own their URLs.
2. Import the localized module View. Keep presentation logic out of the route. Shared layouts and loading boundaries live in `src/shell`.
3. Register the public path in `PAGE_PERMISSIONS` and the destination manifest. Align the backend menu, permissions and EN/AR dictionaries.
4. Commit the route files only. In `SCRIPE-Frontend`, Vite dev and build generate the ignored `src/routeTree.gen.ts`. Use `pnpm routes:generate` for generation alone. Both `pnpm typecheck` and `pnpm test` regenerate the tree before running.

---

## API Layer (Frontend)

### API Service (`core/network/`)
- Axios-based with interceptors for auth, CSRF, retry, error handling
- 5xx errors auto-retried with exponential backoff
- All inputs sanitized via `@core/common/sanitize.ts`

### API Endpoints Config (SOLE Standard)
- Submodule API URLs are defined locally in a `*.endpoints.ts` file co-located inside the submodule's data service folder. Centralized core config files are deprecated.
- Use `buildUrl()` for query parameters.
- Base URL prefix `V1` is imported from `@/core/config/api-endpoints/_shared`.

---

## React 19 & React Compiler Memoization Rules

Keep React 19 code compatible with React Compiler. Manual `useMemo` and `useCallback` must strictly follow these rules to avoid breaking compiler optimization:

### 1. Avoid Unnecessary `useMemo` for Lightweight Derived Values
Do NOT wrap simple dictionary lookups, array `.find()`, string interpolation, or lightweight conditionals in `useMemo`.
- ❌ **Wrong**: `const name = useMemo(() => items.find(x => x.id === id)?.name ?? "—", [items, id]);`
- ✅ **Correct**: `const name = items.find(x => x.id === id)?.name ?? "—";`

### 2. Never Use Optional Chaining or Nested Sub-properties in Dependency Arrays
If an object property (e.g. `field?.entityTypeKey`) is used inside `useMemo`, React Compiler infers `field` as the dependency. Having `[field?.entityTypeKey]` in the dependency array causes:
`Compilation Skipped: Existing memoization could not be preserved. Inferred less specific property than source.`
This forces React Compiler to skip optimizing the entire component!

- ❌ **Wrong**:
  ```tsx
  const entityInfo = useMemo(() => {
    return entityTypes.find(e => e.key === field.entityTypeKey);
  }, [entityTypes, field?.entityTypeKey]);
  ```
- ✅ **Correct (Derived Value)**:
  ```tsx
  const entityInfo = field?.entityTypeKey
    ? entityTypes.find(e => e.key === field.entityTypeKey) ?? null
    : null;
  ```
- ✅ **Correct (If expensive computation genuinely needs memoization)**:
  ```tsx
  // Option A: Extract primitive variable before the hook
  const entityTypeKey = field?.entityTypeKey;
  const expensiveResult = useMemo(() => heavyTransform(entityTypeKey), [entityTypeKey]);

  // Option B: Pass full object dependency
  const expensiveResult = useMemo(() => heavyTransform(field), [field]);
  ```

---

## Key Rules
- **NEVER use `fetch` directly** — always use `IApiService` via DI
- **NEVER hardcode API URLs** directly in service methods — always define them in a co-located local endpoints registry file
- **ALWAYS sanitize user inputs** before sending to API
- **ALWAYS handle loading/error states** in viewmodels
- **NEVER use unnecessary manual `useMemo` with nested/optional-chained property dependency mismatches** (breaks React Compiler)

