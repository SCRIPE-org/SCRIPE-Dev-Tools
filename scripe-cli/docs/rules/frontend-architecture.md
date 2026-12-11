---
trigger: glob
globs: "SCRIPE-Frontend/**, **/frontend/**"
description: "Frontend sub-module architecture, DI container, strict MVVM data flow, and directory isolation."
---

# SCRIPE Frontend Architecture Rules

> These rules define how to create, modify, and extend frontend modules and features.
> Follow these EXACTLY when making any frontend changes.

---

## Module Structure (Sub-Module Architecture)

Modules are organized into **sub-modules**. Each module root contains ONLY:
- `di.ts` — Central DI container for all sub-modules
- `index.ts` — Public barrel exports
- `{sub-module}/` — One directory per feature/page

**⚠️ NEVER create a root-level `src/` or `locales/` folder inside a module.**
All code and locales MUST live inside a named sub-module.

### Module Root Structure
```
src/modules/{module-name}/
├── di.ts                              # DI container (wires all sub-modules)
├── index.ts                           # Public barrel exports
├── {sub-module-a}/                    # Sub-module A
│   ├── index.ts                       # Sub-module barrel
│   ├── locales/                       # Sub-module-owned translations
│   │   ├── {sub-module-a}.en.ts
│   │   ├── {sub-module-a}.ar.ts
│   │   └── index.ts
│   └── src/
│       ├── domain/
│       │   ├── entities/
│       │   └── interfaces/
│       ├── data/
│       │   ├── models/
│       │   ├── services/
│       │   ├── repositories/
│       │   └── mappers/
│       └── presentation/
│           ├── viewmodels/
│           ├── views/
│           ├── components/
│           └── schemas/
└── {sub-module-b}/                    # Sub-module B (same pattern)
```

### Locale Ownership
- Each sub-module owns its own `locales/` directory
- The **primary sub-module** (e.g., `catalog` in plugins, `app-listings` in marketplace) absorbs shared locale keys (nav titles, status labels, common actions)
- All sub-module locales are registered individually in `core/locales/module-registry.ts`
- **NEVER create a root-level `locales/` folder** inside a module

---

## Data Flow (STRICT — never bypass)

```
View → ViewModel (hook) → Repository → Service → IApiService → HTTP
```

### Layer Responsibilities

| Layer | Responsibility | Returns | Can Import |
|---|---|---|---|
| **Domain Entity** | Rich model with computed props, `copyWith()` | — | Nothing |
| **Domain Interface** | Contract definitions | — | Entities, Models |
| **Data Service** | HTTP calls only, no logic | DTOs/Models | IApiService, API_ENDPOINTS, models |
| **Data Mapper** | DTO ↔ Entity conversion | Entities | Entities, Models |
| **Data Repository** | Calls service, uses mapper | Entities | Service, Mapper, Entities |
| **ViewModel/Hook** | React state, TanStack Query, UI logic | — | Repository (via DI), Entities |
| **View/Component** | UI rendering | JSX | ViewModel, Entities, UI components |

### ⚠️ CRITICAL VIOLATIONS TO AVOID

- **NEVER import `IApiService` or `getModuleApiService` in hooks/viewmodels/views**
- **NEVER import data models/DTOs in presentation layer** (use entities)
- **NEVER make HTTP calls directly in hooks** — always go through repository
- **NEVER import from `@core/services/api-factory` in presentation code**

---

## DI Container Pattern

### System Container (`src/modules/system/di.ts`)

All system submodules register their services and repositories here:

```typescript
// 1. Import service and repository
import { MyService } from "./my-module/src/data/services/MyService";
import { MyRepository } from "./my-module/src/data/repositories/MyRepository";

// 2. Import interface types
import type { IMyRepository } from "./my-module/src/domain/interfaces/IMyRepository";

// 3. Add to SystemContainer interface
export interface SystemContainer {
  myRepository: IMyRepository;
}

// 4. Wire in getSystemContainer()
const myService = new MyService(apiService);
_container = {
  myRepository: new MyRepository(myService),
};

// 5. Add lazy getter
export const systemContainer = {
  get myRepository() {
    return getSystemContainer().myRepository;
  },
};
```

### Consuming DI in ViewModels
```typescript
import { systemContainer } from "@modules/system/di";

export function useMyViewModel() {
  const { myRepository } = systemContainer;
  // Use repository methods...
}
```

### Non-System Modules (standalone DI)
Non-system modules (e.g., `products`) have their own `di.ts` that creates a standalone container using `getModuleApiService("MODULE_KEY")`.

---

## Domain Entity Pattern

```typescript
export interface MyEntityData {
  id: string;
  name: string;
  // ... all properties
}

export class MyEntity {
  constructor(private readonly data: MyEntityData) {}

  get id() { return this.data.id; }
  get name() { return this.data.name; }

  // Computed properties
  get displayName() { return this.data.name || "Unnamed"; }

  // Immutable update
  copyWith(updates: Partial<MyEntityData>): MyEntity {
    return new MyEntity({ ...this.data, ...updates });
  }
}
```

---

## Service & Endpoint Pattern

Every submodule defines its endpoints locally in a `*.endpoints.ts` file co-located inside its service directory. Global core coupling is strictly prohibited.

### Submodule Endpoints (`my-feature.endpoints.ts`)
```typescript
import { V1 } from "@/core/config/api-endpoints/_shared";

export const MY_FEATURE_ENDPOINTS = {
  LIST: `${V1}/MyFeatures`,
  BY_ID: (id: string) => `${V1}/MyFeatures/${id}`,
  CREATE: `${V1}/MyFeatures`,
  UPDATE: (id: string) => `${V1}/MyFeatures/${id}`,
  DELETE: (id: string) => `${V1}/MyFeatures/${id}`,
} as const;
```

### Submodule Service (`MyFeatureService.ts`)
```typescript
import type { IApiService } from "@core/interfaces/api.interface";
import { buildUrl } from "@/core/config/api-endpoints/_shared";
import { MY_FEATURE_ENDPOINTS } from "./my-feature.endpoints";

export class MyFeatureService implements IMyFeatureService {
  constructor(private readonly api: IApiService) {}

  async getAll(params: ListParams): Promise<ListResult> {
    const url = buildUrl(MY_FEATURE_ENDPOINTS.LIST, params);
    return this.api.get<ListResult>(url);
  }

  async getById(id: string): Promise<MyFeatureDto> {
    return this.api.get<MyFeatureDto>(MY_FEATURE_ENDPOINTS.BY_ID(id));
  }
}
```

---

## Repository Pattern

```typescript
export class MyRepository implements IMyRepository {
  constructor(private readonly service: IMyService) {}

  async getAll(params: ListParams): Promise<PagedResult<MyEntity>> {
    const result = await this.service.getAll(params);
    return {
      items: result.items.map(MyMapper.toEntity),
      totalCount: result.totalCount,
    };
  }
}
```

---

## Mapper Pattern

```typescript
export class MyMapper {
  static toEntity(dto: MyDto): MyEntity {
    return new MyEntity({
      id: dto.id,
      name: dto.name ?? "",
      // Nulls → defaults
    });
  }
}
```

---

## ViewModel Pattern

Uses `useCrudViewModel` from `@core/crud/hooks/useCrudViewModel` for standard CRUD:

```typescript
export function useMyViewModel() {
  const { myRepository } = systemContainer;
  
  const vm = useCrudViewModel<MyEntity, CreateReq, UpdateReq>(["my-entities"], {
    getAll: async (params) => {
      const res = await myRepository.getAll(params);
      return { items: res.items, pagination: { ... } };
    },
    create: async (data) => { ... },
    update: async (id, data) => { ... },
    delete: async (id) => { ... },
  });
  
  return { vm };
}
```

---

## Adding a New Submodule to System

1. Create folder: `src/modules/system/{module-name}/`
2. Create layers: `src/domain/entities/`, `src/domain/interfaces/`, `src/data/services/`, `src/data/repositories/`, `src/data/mappers/`, `src/data/models/`, `src/presentation/viewmodels/`, `src/presentation/views/`
3. Create `index.ts` barrel file at module root
4. Register in `src/modules/system/di.ts`
5. Add API endpoints to `src/core/config/api-endpoints.ts`
6. Add permissions to `src/core/common/types/permissions.ts`
7. Add route page in `src/app/(modules)/{route}/page.tsx`

---

## Adding a New Feature to Existing Module

1. **Domain:** Create entity + interfaces (IService, IRepository)
2. **Data:** Create model types, service, mapper, repository
3. **Presentation:** Create viewmodel hook, view component
4. **DI:** Register service + repository in container
5. **Exports:** Update `index.ts` barrel and `data/index.ts`
6. **API Endpoints:** Add endpoint constants
7. **Permissions:** Add permission constants

---

## Key Rules

- **ALWAYS verify builds:** `scripe build frontend` after changes
- **ALWAYS use the DI container** — never instantiate services/repos manually in hooks
- **ALWAYS use domain entities in presentation layer** — never DTOs
- **ALWAYS use `buildUrl()` for query param construction** in services
- **ALWAYS null-coalesce DTO fields in mappers** (`dto.field ?? ""`)
- **ALWAYS export from barrel files** (`index.ts`, `data/index.ts`, `domain/interfaces/index.ts`)
- **Use `"use client"` directive** at top of all hooks and interactive components
- **Use the CLI for new modules:** `scripe new-module` handles auto-wiring
- **NEVER create root-level `src/` or `locales/` folders** in a module — use sub-modules only
- **EVERY sub-module owns its own `locales/`** — shared keys go in the primary sub-module
- **Register sub-module locales individually** in `core/locales/module-registry.ts`
- **Avoid manual `useMemo` for lightweight derived values and NEVER use nested/optional-chained property dependency mismatches** (preserves React Compiler auto-memoization)
- **`FE-038` (Data Exchange & Download Hygiene):** Never use `window.open(` targeting `/api/` or `/v1/` downloads, raw `fetch(` in `src/modules/` (outside first-party Next.js `/api/auth/` BFF helpers), `URL.createObjectURL(` outside `src/core/common/file-download.ts` (image previews `image-upload-field.tsx` and `useAvatarViewModel.ts` excepted), or legacy SpreadsheetML `.xls` XML builders (`schemas-microsoft-com:office:spreadsheet`).
