# SCRIPE Studio — UI (`SCRIPE-Dev-Tools/scripe-studio/ui`)

> **v5.1.0** — Next.js `16.4.5` (App Router) + React `19.3.1` + Tailwind CSS `4.3` visual dashboard for the SCRIPE platform.

## Development

```bash
# Recommended from the SCRIPE monorepo root:
scripe studio --dev      # Start engine (:4201) + UI (:4200) with hot-reload
scripe studio            # Start production build
scripe studio build      # Build @scripe/codegen + engine + UI

# Or directly inside SCRIPE-Dev-Tools/scripe-studio/ui:
pnpm dev                 # Next.js dev server (127.0.0.1:4200)
pnpm build               # Production Next.js build
pnpm test                # Run request-guard.test.mjs
pnpm lint                # Run oxlint
```

## Architecture

```text
ui/src/
├── app/                         # 22 App Router pages + token relay API
│   ├── api/token/               # Loopback-guarded route.ts + request-guard.mjs
│   ├── page.tsx                 # Dashboard (/)
│   ├── modules/                 # Module Studio (/modules & /modules/[name])
│   ├── explorer/                # API Playground & PBAC Explorer
│   ├── devserver/               # Dev & production server control
│   ├── generators/              # 26 catalog-driven generators + live preview
│   ├── terminal/                # Real-time Socket.io ANSI terminal
│   ├── database/                # Multi-DB migrations, backups, history, compare
│   ├── catalog/                 # Essential Catalog Sync (/catalog)
│   ├── docker/                  # Docker Compose control
│   ├── environment/             # .env & appsettings editor with auto-masking
│   ├── crypto/                  # Platform keyring & rewrap monitor (/crypto)
│   ├── packages/                # pnpm & NuGet package management
│   ├── astraflow/               # AstraFlow Workbench, Graph, Baselines & Doctor
│   ├── quality/                 # Build, oxlint, Roslynator, CSharpier, check
│   ├── architecture/            # Dependency graph, stats & 99-rule arch-check
│   ├── testing/                 # Unit/integration/E2E runner & coverage parser
│   ├── localization/            # EN/AR & 7-language docs parity
│   ├── monitoring/              # Health probes, Serilog/Docker logs, cache, trace
│   ├── documentation/           # Docs Portal browser, health & search
│   ├── themes/                  # 20-theme Theme Lab (/themes)
│   └── settings/                # Platform info, doctor, shortcuts & config
├── components/
│   ├── layout/                  # sidebar.tsx (5 nav groups), header.tsx
│   ├── RelationsCanvas/         # @xyflow/react Crow's Foot ERD designer
│   ├── EntityBuilder/           # Visual entity configuration builder
│   ├── PropertyBuilder/         # Property DSL visual editor
│   ├── LiveIdePreview/          # @scripe/codegen real-time code + Mermaid preview
│   ├── astraflow/               # Graph viewer, report view, workflow panels
│   ├── command-palette.tsx      # Ctrl+K Command Palette (88 static + module entries)
│   ├── confirmation-dialog.tsx  # 3-tier confirmation dialogs (Info/Warning/Critical)
│   └── ui/                      # dialog.tsx, tooltip.tsx
├── hooks/                       # use-engine.ts, use-run-command.ts, use-shortcuts.ts
├── providers/                   # query-provider, shortcuts-provider, theme-provider
├── stores/                      # use-blueprint-store.ts (Zustand v5)
└── lib/
    ├── blueprint.ts             # BlueprintV1 conversion helpers
    ├── engine-client.ts         # Unified facade re-exporting modular engine clients
    └── engine/                  # 14 domain client modules + http.ts + types.ts
```

## Engine Connection & Security

- Connects to `@scripe/studio-engine` at `http://127.0.0.1:4201` (configurable via `NEXT_PUBLIC_ENGINE_URL` or `STUDIO_ENGINE_PORT`) over HTTP and Socket.io.
- Reads the per-session engine token through `/api/token` (`src/app/api/token/route.ts`), protected by `request-guard.mjs` so only authorized loopback UI requests obtain `.studio/token`.

## Tech Stack

- **Next.js `16.4.5`** (App Router) & **React `19.3.1`**
- **Tailwind CSS `^4.3.3`** (`@tailwindcss/postcss`, `@tailwindcss/typography`)
- **TanStack Query `^5.96.2`**, **Zustand `^5.0.3`**, **`@scripe/codegen` (`workspace:*`)**
- **`@xyflow/react`**, **`mermaid`**, **`recharts`**, **`framer-motion`**, **Radix UI**, **`cmdk`**, **`sonner`**, **`lucide-react`**
- **Quality:** `oxlint`, `typescript`, `node --test`
