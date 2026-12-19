<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# SCRIPE Studio UI — Agent Instructions

> **Scope:** Applies to `SCRIPE-Dev-Tools/scripe-studio/ui` (`Next.js 16.4.5`, `React 19.3.1`, `Tailwind CSS 4.3`). Never hardcode machine-specific paths; resolve workspace roots dynamically from `process.cwd()` or `scripe.config.json`.

## Project Structure & Contracts

- **App Router Pages (`src/app/`):** 22 routes across 5 sidebar groups (`ui/src/components/layout/sidebar.tsx`):
  - Overview: `/` (`page.tsx`), `/modules`, `/modules/[name]`, `/explorer`
  - Development: `/devserver`, `/generators`, `/terminal`
  - Infrastructure: `/database`, `/catalog`, `/docker`, `/environment`, `/crypto`, `/packages`, `/astraflow`
  - Quality & Ops: `/quality`, `/architecture`, `/testing`, `/localization`, `/monitoring`, `/documentation`
  - System: `/themes`, `/settings`
- **Token Relay (`src/app/api/token/`):** `route.ts` + `request-guard.mjs` safely serve `.studio/token` only to authorized local requests (`request-guard.test.mjs`).
- **Modular Engine API Client (`src/lib/engine/`):** Domain clients (`actions-client.ts`, `astraflow-client.ts`, `catalog-client.ts`, `commands-client.ts`, `config-client.ts`, `database-client.ts`, `diagnostics-client.ts`, `docs-client.ts`, `enterprise-client.ts`, `generators-client.ts`, `modules-client.ts`, `http.ts`, `types.ts`) aggregated by `src/lib/engine-client.ts`. All engine HTTP routes are prefixed with `/api/*` on `http://127.0.0.1:4201` (e.g., `GET /api/health`, `GET /api/modules`, `GET /api/config`, `GET /api/catalog/diff`, `GET /api/crypto/status`).
- **UI Primitives & Domain Components (`src/components/`):**
  - `ui/dialog.tsx`, `ui/tooltip.tsx` (Radix primitives; do not invent non-existent `ui/button.tsx` or `ui/card.tsx` imports)
  - `RelationsCanvas/*`, `EntityBuilder/EntityConfigBuilder.tsx`, `PropertyBuilder/PropertyBuilder.tsx`, `LiveIdePreview/LiveIdePreview.tsx`
  - `astraflow/*`, `command-palette.tsx`, `confirmation-dialog.tsx`, `layout/sidebar.tsx`, `layout/header.tsx`
- **Shared Codegen (`@scripe/codegen`):** Import `renderErdMermaid`, `renderFeature`, and blueprint types from `@scripe/codegen` (`workspace:*`) rather than duplicating generation logic in UI components.

## Development & Verification

```bash
# From SCRIPE-Dev-Tools/scripe-studio/ui:
pnpm lint          # oxlint
pnpm test          # node --test src/app/api/token/request-guard.test.mjs
pnpm build         # next build

# Or full Studio verification from SCRIPE-Dev-Tools/scripe-studio:
pnpm run typecheck && pnpm test && pnpm run build
```

1. **Adding a new page:** Create `src/app/<route>/page.tsx`, register navigation in `src/components/layout/sidebar.tsx`, add Command Palette entry in `src/components/command-palette.tsx`, and wire typed calls in `src/lib/engine/`.
2. **Engine communication:** Always use `engineApi` (`src/lib/engine-client.ts`) and `useEngine` / `useRunCommand` hooks; never bypass `/api/token` or expose `.studio/token` externally.
