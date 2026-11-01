# Changelog

All notable changes to the SCRIPE Developer Tools (`scripe-cli`, `@scripe/codegen`, `scripe-studio`) are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [6.0.0] - 2026-11-01

### Added
- **176-Command Unified Toolchain:** Expanded and synchronized the CLI command registry to 176 commands across 15 operational domains.
- **Agentic Capability Discovery Engine:** Added `scripe skill find "<query>"` and `scripe skill list` for instant deterministic indexing of skills, rules, and generators.
- **`@scripe/codegen` Template Engine:** Extracted code generation primitives into a dedicated high-performance compilation package bundling 110+ tactical DDD templates.
- **SCRIPE Studio Defense-in-Depth:**
  - Enforced strict IPv4 loopback (`127.0.0.1`) binding for the Express backend engine.
  - Dynamic cryptographically secure session token generation (`.studio/token`).
  - Mandatory HTTP Bearer authentication on all Studio API and WebSocket routes.
- **Multi-Database Agnostic Migrations:** Full automated migration and schema synchronization support for SQL Server, Oracle, and PostgreSQL.
- **Architectural Boundary Gate:** Added `scripe arch-check` to enforce Clean Architecture 3-project boundaries with zero violations.
- **Undo Journal Transactions:** Added atomic rollback journal (`.scripe/undo-journal.json`) for generative commands (`scripe undo`).
- **Comprehensive Repository Governance:** Added `SECURITY.md`, `CONTRIBUTING.md`, `LICENSE`, and modernized `.github` issue/PR templates.

### Changed
- **Safety Authorization Invariants:** Updated `.agents/rules/cli-tools.md` and CLI execution harness to strictly require developer authorization for Tier 4 destructive commands (`db reset`, `remove-module`, `crypto revoke`). Automated agents are prohibited from silently passing `--confirm`.
- **TypeScript Workspace Harmonization:** Aligned all workspace packages to TypeScript `^5.7.3` for flawless Next.js 16 build compatibility.
- **Studio Next.js 16 UI:** Updated Studio UI to React 19 and Next.js 16 App Router across 22 operational routes with Nexus design tokens.

### Fixed
- Fixed path resolution when CLI is invoked standalone without meta-repo parent directory.
- Fixed `remove-feature` to reject protected core entities (`User`, `Tenant`) regardless of filesystem existence.
- Fixed secret masking to prevent credentials from leaking into stdout or telemetry streams.

---

## [5.0.0] - 2026-09-15

### Added
- AstraFlow CQRS generator (`scripe new-cqrs`) producing command, query, and handler pairs with `Result<T>` returns.
- Outbox event bus supervisor commands (`scripe db outbox status`, `scripe db outbox replay`, `scripe db outbox purge`).
- PBAC tenant boundary verification (`scripe tenant verify`).

### Changed
- Migrated Studio UI to Nexus Design System (`--nx-ground`, `--nx-surface`, `--nx-raised`).
- Enhanced property DSL with `searchable`, `index`, and `unique` modifiers.

---

## [4.0.0] - 2026-06-20

### Added
- Launched **SCRIPE Studio Developer Dashboard** (`scripe studio`):
  - Express WebSocket engine (port 4201).
  - Next.js visual UI (port 4200).
  - Real-time command streaming and execution logs.
- Interactive Command Palette in Studio UI.

---

## [3.5.0] - 2026-03-10

### Added
- Multi-database lifecycle management (`scripe db add-migration`, `scripe db update`, `scripe db seed`).
- Automated configuration priority chain (`scripe.config.json` -> `appsettings.json` -> `.env`).
- Secret auto-masking in CLI logs.

---

## [3.0.0] - 2025-12-01

### Added
- Full-stack module scaffolding (`scripe new-module`).
- Full-stack CRUD feature generator (`scripe new-feature`) with Property DSL parser.
- Initial Undo Journal tracking.

---

## [1.0.0] - 2025-08-15

### Added
- Initial release of `scripe-cli` with basic build, test, and lint runner commands.
