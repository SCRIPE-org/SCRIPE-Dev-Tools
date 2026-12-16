# `@scripe/codegen` (`SCRIPE-Dev-Tools/scripe-codegen`)

> **v5.0.0** — Pure, zero-Node-I/O, browser-safe Single-Source-of-Truth code generation, blueprint validation, and ERD rendering engine for the SCRIPE platform.

`@scripe/codegen` powers **both** `scripe-cli` (terminal scaffolding) and `scripe-studio` (live browser IDE preview, blueprint validation, and Visual Schema Designer), guaranteeing identical templates, naming rules, property parsing, and capability policies across CLI and Studio.

---

## Architecture & Key Design Principles

1. **Zero Node.js I/O (`fs` / `path` / `child_process` free):** Runs natively in browsers (Next.js Studio UI) and Node.js (CLI & Studio Engine).
2. **Bundled Templates (`scripts/bundle-templates.mjs`):** During `prebuild`, all **111 Handlebars templates** from `../scripe-cli/templates/` are compiled into an in-memory TypeScript registry (`src/generated/templates.ts`, gitignored build input) so consumers never touch the filesystem during rendering.
3. **Fail-Closed Capability Enforcement:** `src/capabilities.ts` and `src/validate.ts` reject unsupported blueprint capabilities or misconfigured `lookupProvider` scopes deterministically before any file emission (while `security.idempotent: true` is supported via `concurrency.idempotentCommand` and `renderModule`/`renderFeature`).

---

## Package Structure

```text
scripe-codegen/
├── package.json                  # @scripe/codegen v5.0.0 (ESM, zod v4, handlebars, pluralize)
├── tsconfig.json
├── schema/
│   └── blueprint.v1.json         # JSON Schema for .blueprint.json module specs
├── scripts/
│   └── bundle-templates.mjs      # Bundles ../scripe-cli/templates/**/*.hbs for browser-safe use
├── src/
│   ├── index.ts                  # Public barrel exports
│   ├── types.ts                  # BlueprintV1, EntitySpec, PropertySpec, RelationSpec, Diagnostic
│   ├── capabilities.ts           # PLATFORM_CAPABILITIES matrix & unsupported-capability diagnostics
│   ├── validate.ts               # Zod v4 schemas + semantic blueprint validation & migration
│   ├── blueprint-ops.ts          # Blueprint normalization, diffing, and mutation helpers
│   ├── template-engine.ts        # Handlebars helpers & in-memory template renderer
│   ├── wiring-intents.ts         # Declarative wiring intents (SLN, DI, appsettings, env, permissions)
│   ├── erd/
│   │   └── render-erd.ts         # Mermaid ERD generation from BlueprintV1 models
│   ├── renderers/
│   │   ├── render-module.ts      # Full module artifact rendering
│   │   ├── render-feature.ts     # CRUD feature artifact rendering (backend + frontend)
│   │   └── render-artifact.ts    # Granular artifact rendering (DTO, mapper, event, spec, etc.)
│   └── utils/
│       ├── naming.ts             # PascalCase, camelCase, kebab-case, snake_case, pluralize helpers
│       ├── property-parser.ts    # Compact DSL (-p "Title:string:required:max(200)") ↔ PropertySpec
│       ├── property-parser-helpers.ts
│       ├── state-machine.ts      # State transition spec parser & validator
│       ├── guid.ts               # Deterministic GUID helpers
│       └── data-exchange.ts      # Import/export template helpers
└── tests/
    ├── golden.test.ts            # Snapshot/golden output verification for renderers
    └── validate.test.ts          # Blueprint Zod & capability policy validation tests
```

---

## Public API (`src/index.ts`)

| Export Module | Key Symbols / Responsibility |
|---|---|
| `types` | `BlueprintV1`, `EntitySpec`, `PropertySpec`, `RelationSpec`, `Diagnostic`, `RenderedFile`, `WiringIntent` |
| `capabilities` | `PLATFORM_CAPABILITIES`, `getUnsupportedBlueprintDiagnostics()` |
| `validate` | `BlueprintV1Schema`, `validateBlueprint()`, `SecuritySpecSchema`, `PropertySpecSchema` |
| `blueprint-ops` | Blueprint creation, entity merging, and normalization helpers |
| `erd/render-erd` | `renderErdMermaid()` — renders Mermaid Entity-Relationship diagrams |
| `wiring-intents` | `getWiringIntentPath()`, `applyWiringIntentToContent()` |
| `template-engine` | Handlebars initialization and `renderBundledTemplate()` |
| `renderers/*` | `renderModule()`, `renderFeature()`, `renderArtifact()` |
| `utils/*` | `parseProperties()`, `toPascalCase()`, `toKebabCase()`, state machine parser, GUID & data-exchange helpers |

---

## Build & Test

```bash
# From SCRIPE-Dev-Tools/scripe-codegen:
pnpm run build     # Runs prebuild (bundle-templates.mjs) + tsc
pnpm test          # Runs Vitest suite (tests/golden.test.ts, tests/validate.test.ts)
```

> **Note:** When modifying Handlebars templates inside `scripe-cli/templates/`, always rebuild `@scripe/codegen` (`pnpm --dir SCRIPE-Dev-Tools/scripe-codegen build` or `pnpm --filter @scripe/codegen build`) so the bundled template registry stays in sync for both CLI and Studio.
