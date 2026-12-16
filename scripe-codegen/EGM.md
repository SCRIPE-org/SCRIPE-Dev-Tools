# SCRIPE Codegen (`SCRIPE-Dev-Tools/scripe-codegen`)

## System Overview
Pure, browser-safe TypeScript code-generation kernel (`@scripe/codegen` v5.0.0, ESM, Zod `^4.6.7`, Handlebars `^4.7.10`, `pluralize ^8.0.0`). Serves as the Single Source of Truth for template rendering, Property DSL parsing, `BlueprintV1` validation, capability gating, declarative wiring intents, and Mermaid ERD rendering across both `scripe-cli` and `scripe-studio` (`engine` + `ui`).

## Subdirectories & System Boundaries

| Directory / File | Architectural Role & Contracts |
|---|---|
| `package.json` | Package manifest (`@scripe/codegen` v5.0.0, `main: ./dist/index.js`, `exports` for `.` and `./schema/blueprint.v1.json`). |
| `schema/blueprint.v1.json` | Canonical JSON Schema describing `BlueprintV1` modules, entities, properties, relations, security, and UI metadata. |
| `scripts/bundle-templates.mjs` | Build-time bundler (`prebuild`) reading `../scripe-cli/templates/**/*.hbs` and emitting an in-memory template module so runtime consumers perform zero filesystem I/O. |
| `src/capabilities.ts`, `src/validate.ts` | Platform capability matrix (`PLATFORM_CAPABILITIES`) and strict Zod v4 schema + semantic validators (`validateBlueprint`) enforcing fail-closed capability checks. |
| `src/renderers/` | `render-module.ts`, `render-feature.ts`, `render-artifact.ts` producing deterministic `{ path, content }` file arrays and `WiringIntent` objects without touching disk. |
| `src/erd/render-erd.ts` | Pure Mermaid ERD diagram generator used by Studio Visual Schema Designer and Live IDE Preview. |
| `src/utils/` | Property DSL parser (`property-parser.ts`), naming conversions (`naming.ts`), state machine parser (`state-machine.ts`), GUID and data-exchange helpers. |
| `tests/` | Vitest verification suites (`golden.test.ts`, `validate.test.ts`). |

## Invariants
1. **Zero Node.js Runtime Dependencies**: Code under `src/` MUST remain browser-safe (no `node:fs`, `node:path`, or `node:child_process`) so `scripe-studio/ui` can bundle and run live previews client-side.
2. **Fail-Closed Capability Validation**: Unknown `security` or `enterprise` keys and `lookupProvider` configs lacking explicit non-PII `displayField` / `searchFields` or valid row scopes MUST emit blocking diagnostics even if a caller invokes renderers directly without `validateBlueprint()`. (`security.idempotent: true` is supported via `concurrency.idempotentCommand` and `renderModule()`.)
3. **Template Bundle Synchronization**: `prebuild` (`bundle-templates.mjs`) MUST run before `tsc` so `dist/` always embeds the current `scripe-cli/templates/**/*.hbs` files.

## Side Effects
- `prebuild` writes the generated bundled template map inside `scripe-codegen/src/` prior to TypeScript compilation.
- At runtime, all public APIs are pure and side-effect-free (no disk or network I/O).

## Verification
- Build & bundle templates: `pnpm --dir SCRIPE-Dev-Tools/scripe-codegen build`
- Run Vitest suite: `pnpm --dir SCRIPE-Dev-Tools/scripe-codegen test`
