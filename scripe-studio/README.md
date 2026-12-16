# 🎨 SCRIPE Studio

> **v5.1.0** — Enterprise Visual Developer Dashboard for the SCRIPE Platform (`Next.js 16.4.5` · `React 19.3.1` · `Express 5` · `@scripe/codegen`).

The visual command center for the SCRIPE monorepo. Design modules visually with a Crow's Foot Relations Canvas and Live IDE Preview, run **26 catalog-driven generators**, monitor builds, manage Multi-DB migrations and RLS, inspect AstraFlow graphs/baselines, reconcile essential catalogs, manage cryptographic keyrings, browse & audit documentation, and stream **202 CLI commands** in real time.

---

## Table of Contents

- [Architecture](#architecture)
- [Quick Start](#quick-start)
- [Pages & Features (22 Routes)](#pages--features-22-routes)
- [Command Palette (`Ctrl+K`)](#command-palette-ctrlk)
- [Engine API Reference (182 Endpoints / 17 Controllers)](#engine-api-reference-182-endpoints--17-controllers)
- [WebSocket Protocol](#websocket-protocol)
- [SQLite Schema & Security Model](#sqlite-schema--security-model)
- [Keyboard Shortcuts](#keyboard-shortcuts)
- [Technology Stack](#technology-stack)
- [Development & Testing](#development--testing)

---

## Architecture

```text
SCRIPE-Dev-Tools/scripe-studio/
├── package.json                 ← Workspace coordinator (builds @scripe/codegen -> engine -> ui)
├── pnpm-workspace.yaml
├── engine/                      ← @scripe/studio-engine v5.1.0 (Express 5 + Socket.io + SQLite, :4201)
│   ├── src/
│   │   ├── server.ts            # Express 5 + Socket.io + token gen + CORS + 200 req/min rate limit
│   │   ├── container.ts         # EngineContainer DI singleton
│   │   ├── security.ts          # Bearer auth middleware (public: /api/health only) + 127.0.0.1 host
│   │   ├── controllers/         # 17 IController modules (182 routes) registered in index.ts
│   │   ├── services/            # cli-executor, arch-auditor, gen-preview, database, scanners, security-policy
│   │   └── utils/               # sanitize, coverage-parser, port-checker
│   └── .studio/                 # Runtime state (token, studio.db WAL)
└── ui/                          ← Next.js 16.4.5 App Router + React 19.3.1 + Tailwind 4.3 (:4200)
    ├── src/
    │   ├── app/                 # 22 route pages (21 sidebar routes + /modules/[name]) + /api/token
    │   ├── components/          # RelationsCanvas, EntityBuilder, PropertyBuilder, LiveIdePreview, AstraFlow, CommandPalette
    │   ├── hooks/               # use-engine, use-run-command, use-shortcuts
    │   ├── lib/engine/          # 14 modular typed domain clients + types.ts (re-exported via engine-client.ts)
    │   └── stores/              # use-blueprint-store (Zustand v5)
    └── public/                  # Brand & static assets
```

See [engine/README.md](./engine/README.md) for full Engine internals and controller authoring instructions, and [ui/README.md](./ui/README.md) for UI details.

---

## Quick Start

```bash
# From the SCRIPE monorepo root:
scripe studio --dev               # Dev mode with hot-reload for both engine (:4201) and UI (:4200)
scripe studio                     # Production mode (requires prior build)
scripe studio build               # Build @scripe/codegen + engine (tsc) + UI (next build)
scripe studio --no-browser        # Start without auto-opening browser
# Note: UI scripts bind :4200 and default client requests to http://127.0.0.1:4201;
# --port <port> / --engine-port <port> override browser URL / Engine listen port (rebuild UI with NEXT_PUBLIC_ENGINE_URL for custom Engine ports)
```

---

## Pages & Features (22 Routes)

Organized according to `ui/src/components/layout/sidebar.tsx` (5 navigation groups = 21 links + `/modules/[name]` detail studio):

### Overview
| Route | Page | Capabilities |
|---|---|---|
| `/` | **Dashboard** | Live 0–100 Health Score + sparkline history, module overview, activity feed, quick action triggers |
| `/modules` | **Modules** | Create/delete modules, blueprint presets, frontend module mapping, inspect entity/migration counts |
| `/modules/[name]` | **Module Detail Studio** | Interactive **Relations Canvas** (Crow's Foot ERD), **Entity & Property Builders**, **Live IDE Preview** (`@scripe/codegen`), SQL DDL & CQRS diagram views, add/edit/remove entities |
| `/explorer` | **Explorer** | API Playground with mock JSON request generator, PBAC permission matrix, features, endpoints, routes, events, middleware, seeders, and background jobs |

### Development
| Route | Page | Capabilities |
|---|---|---|
| `/devserver` | **Dev Server** | Start/stop backend, frontend, and docs servers in dev or production (`--published`) modes, port checks |
| `/generators` | **Generators** | Split-screen visual IDE for **26 catalog-driven generators** (`/api/generators/catalog`, `/preview`, `/run`) with live file preview |
| `/terminal` | **Terminal** | Multi-tab ANSI output streamer over Socket.io, command history, kill running process, copy output |

### Infrastructure
| Route | Page | Capabilities |
|---|---|---|
| `/database` | **Database** | Multi-DB migrations (SQL Server / Oracle / PostgreSQL), seed/reseed, backups, reset, schema compare, snapshots, migration history, SQL export |
| `/catalog` | **Catalog Sync** | Discover & diff code-defined essential baselines (permissions, roles, features, editions, workspaces, menus, internal tenant) vs DB, run `catalog sync` with production orphan-prune guard |
| `/docker` | **Docker** | Compose `up`/`down`/`build`/`logs`/`status`/`restart`/`pull` with per-service selection and critical volume-wipe guards |
| `/environment` | **Environment** | Tabbed `.env` / `appsettings*.json` viewer & editor with automatic secret masking, env validation, `.env` generation from `appsettings`, and secret generation |
| `/crypto` | **Cryptography** | Live platform keyring table (`AES-256-GCM + HKDF-SHA256`, Magic Frame v2), key rotation, and zero-downtime database rewrap job monitor |
| `/packages` | **Packages** | Manage `pnpm` (frontend) and NuGet (backend module/layer-targeted) packages, outdated checks, and dependency trees |
| `/astraflow` | **AstraFlow** | 4-tab studio (**Workbench**, **Graph** Mermaid/DOT viewer, **Baselines** compare/diff, **Doctor**) mirroring `scripe astraflow` |

### Quality & Ops
| Route | Page | Capabilities |
|---|---|---|
| `/quality` | **Quality** | Build backend/frontend/CLI/all, `oxlint` + `Roslynator`, `oxfmt` + `CSharpier`, `scripe check`, complexity, dead code, benchmark |
| `/architecture` | **Architecture** | Module dependency graph, codebase stats, module inspector, and **99-rule `arch-check` auditor** (delegates to CLI for 100% parity) with DOCX/HTML export & history |
| `/testing` | **Testing** | Backend (.NET) + Frontend (Vitest) + Playwright E2E runner, dynamic Cobertura/LCOV coverage parser, and 1-click test generators |
| `/localization` | **Localization** | EN/AR + 7-language docs parity audit, fix `[TODO]`/`[MISSING]`, add language, sync keys, export audit JSON |
| `/monitoring` | **Monitoring** | Health endpoints (`/health`, `/health/ready`), Serilog & Docker log tailing, Redis cache stats/flush, OpenTelemetry trace viewer |
| `/documentation` | **Documentation** | Overview & Health Score tabs, Docs tree browser, Markdown reader with syntax highlighting, full-text search, stale detector, coverage, reconcile, and Portal ingest |

### System
| Route | Page | Capabilities |
|---|---|---|
| `/themes` | **Theme Lab (20)** | Interactive showcase and switcher for all 20 SCRIPE CLI/Studio visual directions (`tri-material`, `titanium-cyber`, `hyper-neon`, etc.) persisted via `scripe theme set` |
| `/settings` | **Settings** | Platform `info`, `doctor --full`/`--fix`, `clean`/`--deep`, keyboard shortcut reference, resolved `scripe.config.json` viewer |

---

## Command Palette (`Ctrl+K`)

Press `Ctrl+K` (or `⌘+K`) anywhere in Studio to search **88 static entries** across 8 categories **plus dynamic entries for every discovered workspace module**:

| Category | Static Entries | Coverage |
|---|---|---|
| `navigation` | 19 | Quick jump to Studio routes |
| `generators` | 26 | Direct launch of all 26 catalog generators in `/generators?id=...` |
| `blueprints` | 4 | Domain blueprint presets (`ecommerce`, `billing`, `workflow`, `analytics`) |
| `action` | 34 | Dev/prod servers, Docker, secrets, cache, features, changelog, CI, docs sync, undo, release, rebrand |
| `quality` | 21 | `oxlint`/`Roslynator`, `CSharpier`/`oxfmt`, `check`, `doctor`, `arch-check --fix`, security scans, metrics |
| `database` | 6 | Seed, update migrations, snapshot, history, export, anonymize |
| `build` | 4 | Build All, Backend, Frontend, CLI |
| `modules` | Dynamic | 1 entry per discovered backend/frontend module |

---

## Engine API Reference (182 Endpoints / 17 Controllers)

All endpoints are mounted under `/api` by `engine/src/controllers/index.ts`. Only `GET /api/health` is public; all other 181 routes require `Authorization: Bearer <token>`.

| Controller | Routes | Endpoint Prefix / Highlights |
|---|---|---|
| `HealthController` | 1 | `GET /api/health` |
| `ConfigController` | 6 | `GET /api/config`, `/config/show`, `/health-score/history`, `/health-score/current`, `GET/PUT /preferences/:key` |
| `CommandsController` | 6 | `POST /api/commands/execute`, `POST /api/commands/:id/kill`, `GET /commands/running`, `/history`, `/:id/output`, `/activity` |
| `ModulesController` | 13 | `GET/POST/DELETE /api/modules*`, `GET/PUT /modules/:name/frontend-mapping`, `GET /frontend-modules`, `/permissions`, `/features`, `/endpoints` |
| `DatabaseController` | 13 | `POST/GET /api/database/*` (`add-migration`, `update`, `remove-migration`, `status`, `backup`, `reset`, `compare`, `snapshot`, `history`, `generate-seed`, `anonymize`, `export`, `import`) |
| `GeneratorsController` | 21 | `GET /api/generators/catalog`, `POST /generators/preview`, `POST /generators/run`, plus 18 `/generators/<name>` routes |
| `CodegenController` | 5 | `POST /api/codegen/preview`, `/apply`, `GET /codegen/blueprints`, `/blueprints/:module`, `/entities/:module/:entity` |
| `ActionsController` | 39 | `POST /api/actions/*` (`build-*`, `dev-*`, `start-*`, `seed`, `check`, `doctor`, `lint`, `format`, `format-check`, `clean`, `docker/:action`, `test`, `e2e`, `release`, `install`, `restore`, `audit`, `health-check`, `analyze`, `rebrand`, `sync-api`, `storybook`, `logs`, `benchmark`, `changelog`, `publish`, `init-contributor`, `report`, `ci-pipeline`, `upgrade`, `search`, `trace`) |
| `DiagnosticsController` | 13 | `GET/POST /api/diagnostics/*` (`info`, `list/:type`, `graph`, `stats`, `diff`, `inspect/:module`, `unused`, `complexity`, `coverage-merge`, `arch-check`, `arch-check/export`, `arch-check/history`, `coverage-report`) |
| `AstraFlowController` | 13 | `GET/POST /api/astraflow/*` (`status`, `commands`, `run`, `preview`, `doctor`, `baselines`, `baseline`, `compare`, `baselines/:name`, `export`, `install`, `update`, `uninstall`) |
| `CatalogController` | 3 | `GET /api/catalog/discover`, `GET /api/catalog/diff`, `POST /api/catalog/sync` |
| `DocsController` | 20 | `GET/POST /api/docs/*` (`tree`, `file`, `stats`, `search`, `coverage`, `stale`, `health`, `health-detail`, `reconcile`, `languages`, `ingest`) + 9 `POST /api/actions/docs-*` routes |
| `EnvironmentController` | 7 | `GET/POST /api/config/env*`, `POST /api/config/secrets/generate` |
| `EnterpriseController` | 8 | `GET/POST /api/tenants*`, `/cache/flush`, `/cache/stats`, `/webhooks/test`, `/features/toggle`, `GET /api/crypto/status` |
| `LocaleController` | 6 | `POST /api/actions/validate-locales`, `POST/GET /api/locale/*` (`add`, `sync`, `stats`, `fix-undefined`, `export`) |
| `PackagesController` | 4 | `POST /api/packages/add`, `/remove`, `GET /packages/outdated`, `/deps` |
| `SecurityController` | 4 | `POST /api/security/*` (`license-check`, `secret-scan`, `cors-check`, `permissions-audit`) |

---

## WebSocket Protocol

Socket.io connects on `:4201` (or configured Engine port) with `auth: { token }` validated against `.studio/token`:
- **Client → Server:** `command:execute` (`{ command, args }`, with ack callback `{ id?, error? }`).
- **Server → Client:** `command:output` (`{ id, line, done?, exitCode? }`, where `done: true` and `exitCode` mark completion or failure).

---

## SQLite Schema & Security Model

- **SQLite (`.studio/studio.db`, `better-sqlite3 ^12.8.0` WAL mode):** Tables `command_history`, `activity`, `preferences`, `health_snapshots`, and `docs_pages`.
- **Auth & Relay:** `.studio/token` (32 random bytes or `STUDIO_ENGINE_TOKEN`) is read server-side by Next.js `/api/token` guarded by `request-guard.mjs`.
- **Command Whitelist:** `SecurityPolicyService` restricts execution to `scripe`, `dotnet`, `pnpm`, `npm`, `npx`, `node`, `docker`, and `git`, with argument sanitization in `utils/sanitize.ts`.

---

## Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `Ctrl+K` | Open Command Palette |
| `Ctrl+1`–`Ctrl+9` | Navigate to page by index |
| `Alt+P` / `Q` / `T` / `L` / `M` / `S` | Jump to Packages / Quality / Testing / Localization / Monitoring / Settings |
| ``Ctrl+` `` / `Ctrl+B` | Open Terminal / Toggle Sidebar |
| `Ctrl+Shift+B` / `D` / `R` / `P` | Build All / Dev Servers / Migrations / Doctor |
| `Ctrl+Shift+L` / `F` / `C` / `T` | Lint + Fix / Format / Full Check / Run Tests |
| `Ctrl+Shift+I` / `S` / `K` | Install / Seed Database / Clean Project |
| `Ctrl+T` / `Ctrl+W` | New / Close Terminal Tab |

---

## Technology Stack

| Layer | Technologies |
|---|---|
| **Engine** | Node.js `>=20`, Express `^5.1.0`, Socket.io `^4.8.4`, `better-sqlite3 ^12.8.0`, `chokidar ^6.0.0`, `docx ^9.6.1`, `@scripe/codegen` (`workspace:*`) |
| **UI** | Next.js `16.4.5`, React `19.3.1`, Tailwind CSS `^4.3.3`, TanStack Query `^5.96.2`, Zustand `^5.0.3`, `@xyflow/react ^12.4.4`, `mermaid ^11.14.0`, `recharts ^3.8.1`, `framer-motion ^14.10.0`, Radix UI, `cmdk`, `sonner`, `lucide-react` |

---

## Development & Testing

```bash
# Inside SCRIPE-Dev-Tools/scripe-studio:
pnpm run build       # Prebuilds @scripe/codegen, then builds engine + ui
pnpm run dev         # Runs engine (:4201) + ui (:4200) concurrently
pnpm test            # Runs 5 test suites (engine security + astraflow + UI token guard)
pnpm run typecheck   # Runs tsc --noEmit across engine and ui
```
