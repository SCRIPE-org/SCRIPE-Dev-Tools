# @scripe/codegen

> **Pure Tactical DDD Code Generation Engine for SCRIPE**  
> Zero Node.js I/O • Browser-Safe • Single Source of Truth • Schema-Validated

`@scripe/codegen` is the universal template and code synthesis engine powering both the **SCRIPE CLI (`scripe-cli`)** and the **SCRIPE Studio Visual Dashboard (`scripe-studio`)**.

---

## 🌟 Key Features

- **Zero Node I/O & Browser-Safe:** Operates purely in-memory. Receives a structured Blueprint object and produces virtual file descriptors (`{ path: string, content: string }`). Can execute in Node.js or directly in a browser environment.
- **110+ Tactical DDD Templates:** Pre-compiled Handlebars templates adhering to SCRIPE's strict Clean Architecture and SOLID invariants.
- **Schema-Validated Blueprints:** Validates inputs using Zod against `schema/blueprint.v1.json`.
- **Property DSL Compiler:** Parses syntax like `Name:string:required:searchable Surface:enum(Hard,Clay)` into strongly-typed domain model representations.
- **ERD Synthesis:** Automatically generates interactive Mermaid ERD diagrams from domain entities and relationships.

---

## 📦 Architecture & Templates

The bundled templates produce complete enterprise full-stack slices:

### Backend (.NET 10 & AstraFlow)
- **Domain Layer:** Pure entity classes (`AuditableEntity`), Domain Events (`INotification`), and Value Objects.
- **Application Layer:** AstraFlow CQRS Commands/Queries, Command Validators (FluentValidation), Specification filters (Ardalis), and Request/Response DTOs.
- **Infrastructure Layer:** EF Core `DbContext` configurations, Outbox message handlers, and seeders.
- **API Host:** ASP.NET Core controllers returning `Result<T>`.

### Frontend (Next.js 16 & React 19)
- **Sub-Module Isolation:** Views, ViewModels (custom hooks), and Repositories.
- **UI Design System:** 100% `@core/ui/*` primitives (Buttons, Inputs, Cards, Dialogs) and Nexus design tokens.
- **Internationalization:** Bi-directional bilingual locale dictionaries (English `en` and Arabic `ar`).
- **Data Fetching:** TanStack Query hooks with compiler-safe dependency arrays.

---

## 🚀 Quick Usage

### Programmatic Code Generation

```typescript
import { generateCodeFromBlueprint, validateBlueprint } from "@scripe/codegen";

const blueprint = {
  version: "1.0",
  module: "Venue",
  entity: "Court",
  properties: [
    { name: "Name", type: "string", required: true, searchable: true },
    { name: "SurfaceType", type: "enum", values: ["Hard", "Clay", "Grass"], required: true },
    { name: "HourlyRate", type: "decimal", required: true }
  ]
};

// 1. Validate against Zod schema
const validation = validateBlueprint(blueprint);
if (!validation.success) {
  throw new Error("Invalid blueprint: " + validation.error.message);
}

// 2. Generate virtual file set
const files = generateCodeFromBlueprint(blueprint);

// 3. Inspect generated files
for (const file of files) {
  console.log(`Generated: ${file.path} (${file.content.length} bytes)`);
}
```

---

## 🛠️ Building & Bundling Templates

Templates are authored under `scripe-cli/templates/` and compiled into `@scripe/codegen/src/templates/generated-templates.ts`:

```bash
# Bundle templates into pure TS
pnpm run bundle:templates

# Compile TypeScript
pnpm run build

# Run unit tests
pnpm test
```

---

## 📄 License

Proprietary Software License Agreement.  
Copyright (c) 2025-2026 Seif Moustafa. All Rights Reserved.
