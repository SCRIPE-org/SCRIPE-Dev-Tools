---
trigger: model_decision
description: "Mandatory documentation standards, XML comments for .NET, TSDoc for TypeScript, and SCRIPE-Docs-Portal syncing."
---

# SCRIPE Code Documentation Rules

> Mandatory documentation standards for all code written in the SCRIPE platform.
> These rules apply to ALL languages: C# (.NET), TypeScript (React and Vite), and Node.js (CLI).

---

## Mandatory XML Documentation (C# / .NET Backend)

### Every Public Member MUST Have XML Docs

All classes, interfaces, records, enums, methods, properties, and constructors MUST have XML documentation comments (`/// <summary>`).

```csharp
// âœ… Correct â€” fully documented
/// <summary>
/// Repository contract for <see cref="AppListing"/> persistence operations.
/// Provides paginated search, featured listing retrieval, and category mapping.
/// </summary>
public interface IAppListingRepository : IRepository<AppListing, Guid>
{
    /// <summary>
    /// Loads a single listing with all related entities.
    /// </summary>
    /// <param name="id">The listing ID to look up.</param>
    /// <param name="ct">Cancellation token.</param>
    /// <returns>The listing with details, or null if not found.</returns>
    Task<AppListing?> GetByIdWithDetailsAsync(Guid id, CancellationToken ct = default);
}

// âŒ Wrong â€” undocumented interface and method
public interface IAppListingRepository : IRepository<AppListing, Guid>
{
    Task<AppListing?> GetByIdWithDetailsAsync(Guid id, CancellationToken ct = default);
}
```

### Required Tags

| Element | Required Tags |
|---|---|
| Class / Interface / Record | `<summary>` describing purpose and responsibilities |
| Method | `<summary>`, `<param>` for each parameter, `<returns>` if non-void |
| Constructor | `<summary>` describing initialization and dependencies |
| Property | `<summary>` describing the value's meaning |
| Enum | `<summary>` on the enum type AND each member |

### Documentation Content Guidelines

- **Focus on WHY and WHAT, not HOW** â€” describe business purpose, not code mechanics
- **Include cross-references** â€” use `<see cref="TypeName"/>` to link related types
- **Document constraints** â€” mention max lengths, precision, required fields, unique indexes
- **Document relationships** â€” describe FK behavior (Cascade, Restrict) and navigation properties
- **Document default values** â€” mention default/fallback behavior

### Scope

These rules apply to ALL layers:
1. **Domain** â€” Entities, Enums, Events, Value Objects, Interfaces, Specifications
2. **Application** â€” Commands, Queries, Handlers, DTOs, Validators, Mapping, Services
3. **Infrastructure** â€” DbContext, Repositories, EF Configurations, Background Jobs, Providers, Seeders, DI
4. **Host/API** â€” Controllers (if custom endpoints exist)

---

## TypeScript / JSDoc Documentation (Frontend + CLI)

### Every Exported Member MUST Have JSDoc Comments

All exported functions, classes, interfaces, types, hooks, and constants MUST have JSDoc documentation.

```typescript
// âœ… Correct â€” fully documented
/**
 * ViewModel hook for the App Listings CRUD view.
 * Provides paginated data, column definitions, and mutation operations.
 */
export function useAppListingsViewModel() { ... }

/**
 * Maps a raw API response DTO to a rich domain entity.
 * @param dto - The raw listing DTO from the API response.
 * @returns A fully hydrated AppListing domain entity.
 */
static toEntity(dto: AppListingDto): AppListing { ... }

// âŒ Wrong â€” undocumented export
export function useAppListingsViewModel() { ... }
```

### Required for These Elements

| Element | Required |
|---|---|
| Exported function / hook | `/** */` with description |
| Exported class | `/** */` with description |
| Exported interface / type | `/** */` with description |
| Class method | `/** */` with `@param` and `@returns` |
| Exported constant | `/** */` with purpose description |
| React component (view) | `/** */` describing what the component renders |
| Domain entity class | `/** */` for class + all getters |

---

## When to Document

- **New code**: ALL new files MUST include documentation before the PR/commit
- **Modified code**: When modifying existing undocumented code, add documentation to the modified members
- **Generated code**: CLI-generated files (`scripe new-module`, `scripe new-feature`) include documentation templates; never remove them

---

## File-Level Headers (Optional but Encouraged)

For complex files, add a file-level comment block at the top:

```csharp
// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
//  Marketplace Module â€” App Listing Repository
//  Handles: paginated search, featured listing retrieval,
//           category mapping management
// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
```

---

## Key Rules

- **NEVER submit undocumented public members** â€” treat missing docs as a build error
- **NEVER write placeholder docs** like `/// <summary>TODO</summary>` â€” write real descriptions
- **NEVER duplicate the method signature in the summary** â€” describe the business purpose
- **ALWAYS document business rules** embedded in validators and handlers
- **ALWAYS document EF configuration constraints** (max lengths, precision, indexes, FK behavior)
- **ALWAYS run build verification** after adding docs to ensure XML validity

---

## Documentation Portal Architecture (SCRIPE-Docs-Portal)

The platform's technical and commercial documentation is housed in `SCRIPE-Docs-Portal/`, a standalone Next.js 16 (App Router) submodule repository:
- **Hosting & Ports:** Local development runs on port 3002 (`http://localhost:3002`); production target is `docs.scripe.org`.
- **Decoupled Architecture:** `SCRIPE-Frontend` does NOT contain documentation pages or content models. Server-level redirects in `SCRIPE-Frontend/next.config.ts` route `/docs/*` and `/commercial/*` to `VITE_DOCS_URL`.
- **Two Core Documentation Pillars:**
  1. **Technical Documentation:** `/technical/[...slug]` â€” architecture, modules, APIs, schemas, developer guides.
  2. **Commercial Platform Documentation:** `/commercial/[...slug]` â€” commercial value propositions, capabilities, pricing models.
- **Multilingual Registries:** 7 supported languages (`EN`, `AR` with RTL, `FR`, `RU`, `ZH`, `ES`, `DE`) stored in `SCRIPE-Docs-Portal/src/locales/`.
- **CLI Synchronization:** Markdown synchronization from TypeScript models is managed via `scripe docs sync` and validated via `scripe docs validate`.
- **Build & Verification:**
  - `pnpm --dir SCRIPE-Docs-Portal build`
  - `node SCRIPE-Dev-Tools/scripe.js build docs`
  - `node SCRIPE-Dev-Tools/scripe.js dev docs`


