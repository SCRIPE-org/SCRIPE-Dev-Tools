# 🛠️ SCRIPE Developer Tools (`SCRIPE-Dev-Tools`)

[![License: Proprietary](https://img.shields.io/badge/License-Proprietary-111827.svg)](./LICENSE)

> **`scripe-cli` v5.3.1** · **`@scripe/codegen` v5.0.0** · **`scripe-studio` v5.1.0** — Complete developer toolchain for the SCRIPE modular monolith platform.

`SCRIPE-Dev-Tools` contains three interconnected TypeScript packages powering the entire SCRIPE engineering lifecycle — from pure browser-safe blueprint & template codegen, to a 202-command CLI with 103 architectural/security compliance gates, to a Next.js 16 + Express 5 visual Studio dashboard.

---

See [Vite build diagnostics](./scripe-cli/README.md#frontend-build-diagnostics) for live builds, saved logs and strict CI output.

## Packages Overview

| Package | Path | Version | Role & Scale | Detailed Docs |
|---|---|---|---|---|
| **scripe-cli** | `SCRIPE-Dev-Tools/scripe-cli/` | `v5.3.1` | **202 leaf commands** across **11 categories**, **111 Handlebars templates**, **103 `arch-check` rules**, Multi-DB + RLS lifecycle, Crypto keyring, Undo Journal, and **81 Vitest suites** | [scripe-cli/README.md](./scripe-cli/README.md) · [EGM.md](./scripe-cli/EGM.md) |
| **scripe-codegen** | `SCRIPE-Dev-Tools/scripe-codegen/` | `v5.0.0` | Pure, zero-Node-I/O Single-Source-of-Truth codegen engine (`BlueprintV1` Zod v4 validation, capability policy gating, bundled templates, Mermaid ERD, Property DSL) shared by CLI and Studio | [scripe-codegen/README.md](./scripe-codegen/README.md) · [EGM.md](./scripe-codegen/EGM.md) |
| **scripe-studio** | `SCRIPE-Dev-Tools/scripe-studio/` | `v5.1.0` | Visual dashboard (`Next.js 16.4.5` + `React 19.3.1` + `Tailwind 4.3` UI on `:4200`; `Express 5` + `Socket.io` + `better-sqlite3 13.x` Engine on `:4201`) with **22 routes** and **182 API endpoints across 17 DI controllers** | [scripe-studio/README.md](./scripe-studio/README.md) · [EGM.md](./scripe-studio/EGM.md) |

---

## How They Work Together

```text
┌───────────────────────────────────────────────────────────────────────────┐
│                         Developer / Agent Entry                           │
│                                                                           │
│   Terminal (CLI)                         Browser (SCRIPE Studio UI :4200) │
│   $ scripe new-module Billing            Next.js 16 + React 19 + XYFlow   │
│          │                                        │                       │
│          ▼                                        ▼                       │
│   scripe-cli (Commander 13)              Studio Engine (Express 5 :4201)  │
│   202 commands / 11 registrars           17 DI controllers / 182 routes   │
│          │                                        │                       │
│          ├──────────────► @scripe/codegen ◄───────┤ (shared SSOT engine)  │
│          │              (111 bundled .hbs,        │                       │
│          │               BlueprintV1, ERD)        │                       │
│          ▼                                        ▼                       │
│   Direct FS + Undo Journal               Socket.io streaming + SQLite WAL │
│   (.scripe/undo/<id>/)                   + Bearer token (.studio/token)   │
└───────────────────────────────────────────────────────────────────────────┘
```

---

## Quick Start

### 1. Build & Link Toolchain
```bash
# Build shared codegen kernel first (bundles 111 .hbs templates)
pnpm --dir SCRIPE-Dev-Tools/scripe-codegen install
pnpm --dir SCRIPE-Dev-Tools/scripe-codegen build

# Build & link CLI
pnpm --dir SCRIPE-Dev-Tools/scripe-cli install
pnpm --dir SCRIPE-Dev-Tools/scripe-cli build
pnpm --dir SCRIPE-Dev-Tools/scripe-cli link --global
```
> Always run `scripe` from the **SCRIPE monorepo root** (where `scripe.config.json` lives), or invoke directly via `node SCRIPE-Dev-Tools/scripe-cli/dist/bin/scripe.js <cmd>`.

### 2. Launch SCRIPE Studio
```bash
scripe studio --dev          # Hot-reload Engine (:4201) + UI (:4200)
scripe studio                # Production mode (pre-built)
scripe studio build          # Build @scripe/codegen + Engine + UI
scripe studio --no-browser   # Start without auto-opening browser
```

---

## CLI Capabilities Summary (11 Categories / 202 Commands)

Full command flags, safety tiers, and examples live in [scripe-cli/README.md](./scripe-cli/README.md) and [scripe-cli/docs/shared-foundations-generation.md](./scripe-cli/docs/shared-foundations-generation.md).

| Category | Count | Key Commands |
|---|---|---|
| **Scaffolding** | 7 | `new-module`, `new-feature`, `remove-module`, `remove-feature`, `remove-bg-service`, `remove-pkg`, `rebrand` |
| **Code Generation** | 29 | `evolve-entity`, `new-cqrs`, `new-event`, `new-spec`, `new-validator`, `new-enum`, `new-dto`, `new-mapper`, `new-repository`, `new-service`, `new-controller`, `new-middleware`, `new-job`, `add-bg-service`, `new-seeder`, `new-contract`, `new-state-machine`, `new-test`, `new-integration-test`, `new-hook`, `new-component`, `new-page`, `new-zod-schema`, `new-zustand-store`, `new-storybook`, `new-e2e-spec`, `new-bloc`, `new-screen`, `sync-api` |
| **Database & RLS** | 25 | `db add-migration`, `db update`, `db remove-migration`, `db diff`, `db status`, `db history`, `db seed`, `db reseed`, `db reset`, `db backup`, `db restore`, `db list-backups`, `db prune-backups`, `db snapshot`, `db export`, `db generate-seed`, `db anonymize`, `db import`, `db outbox status\|replay\|purge`, `db rls status\|apply\|verify\|setup-dev-role` |
| **Build & Dev** | 14 | `build backend\|frontend\|docs\|mobile\|cli\|all`, `dev backend\|frontend\|docs\|all`, `start`, `install`, `restore`, `clean` |
| **Quality & Verification** | 8 | `check`, `lint` (`oxlint`/`Roslynator`/`dart analyze`), `format` (`oxfmt`/`CSharpier`/`dart format`), `arch-check` (99 rules), `test`, `e2e`, `analyze`, `storybook` |
| **Infrastructure & Ops** | 29 | `astraflow` (17 commands: `install`, `update`, `uninstall`, `status`, `versions`, `doctor`, `inspect`, `validate`, `report`, `diff`, `graph`, `scan`, `baseline`, `baselines`, `compare`, `export`, `run`), `docker up\|down\|build\|logs\|status`, `config show\|get\|set\|reset`, `health`, `logs`, `release` |
| **Enterprise & Env** | 16 | `env init\|validate\|generate`, `secrets generate`, `validate-locales`, `locale add\|sync\|stats\|fix-undefined\|export`, `cache flush\|clear\|stats`, `audit`, `outdated`, `deps` |
| **Cryptographic Lifecycle** | 6 | `crypto status`, `crypto verify`, `crypto rotate`, `crypto rewrap`, `crypto all`, `crypto revoke` |
| **Documentation** | 13 | `docs sync`, `docs validate`, `docs coverage`, `docs health`, `docs stats`, `docs list`, `docs search`, `docs diff`, `docs open`, `docs new`, `docs export`, `docs clean`, `docs ci` |
| **Diagnostics & Intel** | 54 | `info`, `doctor`, `list`, `undo`, `graph`, `stats`, `diff`, `inspect`, `unused`, `complexity`, `coverage merge`, `search`, `open`, `benchmark`, `changelog`, `ci-pipeline`, `publish`, `init-contributor`, `report`, `trace`, `add`, `blueprint init\|validate`, `catalog discover\|diff\|sync`, `tenant list\|clone\|export\|verify`, `feature list\|toggle`, `theme list\|current\|preview\|set`, `pr create\|status`, `skill list\|find`, `mobile check`, `eval-agent`, `verify-codegen`, `gen-preview`, `license check`, `secret-scan`, `cors check`, `permissions audit`, `webhook test`, `outbox *`, `scaffold full` |
| **Studio Visual UI** | 1 | `studio build` |

### Highlights in v5.x
- **PR-Scoped Quality Gates (`--changed --base <ref>`):** Run `scripe arch-check --changed --base origin/development`, `scripe check --changed`, `scripe format --changed`, and `scripe lint --changed` against branch diffs.
- **99-Rule Architecture Auditor:** Enforces **50 Backend (`BE-000`–`BE-051`)**, **44 Frontend (`FE-001`–`FE-047`)**, and **5 Mobile (`MO-001`–`MO-005`)** invariants — documented in [scripe-cli/docs/arch-check-rules.md](./scripe-cli/docs/arch-check-rules.md).
- **Undo Journal (`.scripe/undo/<id>/manifest.json`):** Automatic pre-mutation backups and path-contained rollback via `scripe undo`.
- **Database RLS & Essential Catalogs:** Full multi-DB Row-Level Security lifecycle (`scripe db rls *`) and baseline catalog reconciliation (`scripe catalog discover|diff|sync`).

---

## SCRIPE Studio Summary (`scripe-studio` v5.1.0)

- **22 Next.js 16 App Router Pages:**
  - **Overview:** `/`, `/modules`, `/modules/[name]` (Visual Relations Canvas + Entity/Property Builders + Live IDE Preview), `/explorer`
  - **Development:** `/devserver`, `/generators` (26 catalog-driven generators), `/terminal`
  - **Infrastructure:** `/database`, `/catalog`, `/docker`, `/environment`, `/crypto`, `/packages`, `/astraflow`
  - **Quality & Ops:** `/quality`, `/architecture`, `/testing`, `/localization`, `/monitoring`, `/documentation`
  - **System:** `/themes` (20 visual directions), `/settings`
- **182 Engine Endpoints across 17 DI Controllers:** Detailed in [scripe-studio/engine/README.md](./scripe-studio/engine/README.md) and [scripe-studio/README.md](./scripe-studio/README.md).
- **Command Palette (`Ctrl+K`):** 88 static entries across 8 categories + dynamic entries per workspace module.

---

## Configuration System & Secret Auto-Masking

### Backend Config Priority Chain (Highest Wins)
1. Environment Variables (`SCRIPE_*` prefix from `Branding:EnvironmentPrefix`)
2. `dotnet user-secrets` (Development only)
3. `appsettings.Secrets.json` (gitignored)
4. `appsettings.{Environment}.json`
5. `appsettings.json`

### `appsettings.json` → `.env` Conversion
`scripe env generate` and Studio's `/environment` page flatten nested keys with `__` and arrays with `__0`, `__1`, stripping `//` JSON comments safely without corrupting URLs (`https://...`).

### Secret Detection (Auto-Masking)
In `scripe-studio/engine/src/controllers/environment.controller.ts`:
```typescript
const SENSITIVE_KEYS = /(secret|password|passwd|pwd|pass\b|connectionstring|apikey|accesskey|secretkey|token|credential|certificate|encryption|signing|authtoken|webhooksecret|sid\b)/i;
```
Any config key whose full path matches this pattern is automatically masked in Studio's `/environment` UI (`masked: true`).

---

## Verification & Testing (83 Test Files)

```bash
# 1. @scripe/codegen (2 Vitest files)
pnpm --dir SCRIPE-Dev-Tools/scripe-codegen build && pnpm --dir SCRIPE-Dev-Tools/scripe-codegen test

# 2. scripe-cli (76 Vitest files + oxlint + tsc)
pnpm --dir SCRIPE-Dev-Tools/scripe-cli build && pnpm --dir SCRIPE-Dev-Tools/scripe-cli test && pnpm --dir SCRIPE-Dev-Tools/scripe-cli lint

# 3. scripe-studio (5 test suites + typecheck + Next.js/Express build)
pnpm --dir SCRIPE-Dev-Tools/scripe-studio typecheck && pnpm --dir SCRIPE-Dev-Tools/scripe-studio test && pnpm --dir SCRIPE-Dev-Tools/scripe-studio build

# 4. Monorepo quality gate
scripe check --quick --changed --base origin/development
```

---

## Governance & Licensing

**Proprietary & Confidential** — Copyright (c) 2025-2026 SCRIPE. All rights reserved.  
This repository is closed-source commercial software; see [LICENSE](./LICENSE) for full terms.

- [Security Policy](./SECURITY.md)
- [Contributing Guide](./CONTRIBUTING.md)
- [Engineering Code of Conduct](./CODE_OF_CONDUCT.md)
