# Contributing to SCRIPE Developer Tools

Thank you for your interest in contributing to the **SCRIPE Developer Tools**!  
This repository houses the developer toolchain for the SCRIPE sports operations platform, comprising the **SCRIPE CLI (`scripe-cli`)**, the **Tactical DDD Template Engine (`@scripe/codegen`)**, and the **SCRIPE Studio Dashboard (`scripe-studio`)**.

---

## 1. Monorepo Architecture & Packages

```
SCRIPE-Dev-Tools/
├── scripe-cli/           # Main Node.js/TypeScript CLI (176 commands, Commander.js)
├── scripe-codegen/       # Tactical DDD template compilation & Property DSL engine
├── scripe-studio/        # Full-stack developer visualization dashboard
│   ├── engine/           # Express + Socket.io command runner (port 4201)
│   └── ui/               # Next.js 16 App Router UI (port 4200)
├── .github/              # GitHub Actions CI, Dependabot, Issue & PR templates
└── scripe.config.json    # Platform configuration and directory path mappings
```

---

## 2. Development Prerequisites

- **Node.js:** `v20.x` or `v22.x` (LTS recommended)
- **Package Manager:** `pnpm v9.15.x+` (preferred) or `npm v10+`
- **TypeScript:** `v5.7.3+`
- **.NET SDK (Optional for full-stack integration testing):** .NET 10.0 SDK

---

## 3. Local Setup & Building

### 3.1 Setup CLI & Codegen
```bash
# Clone the repository
git clone https://github.com/SCRIPE-org/SCRIPE-Dev-Tools.git
cd SCRIPE-Dev-Tools

# Build shared codegen engine
cd scripe-codegen
pnpm install
node scripts/bundle-templates.mjs
pnpm run build

# Install dependencies and build CLI
cd ../scripe-cli
pnpm install
pnpm run build

# Run CLI tests (43 suites, 444 tests)
pnpm test
```

### 3.2 Setup SCRIPE Studio
```bash
cd ../scripe-studio
pnpm install
pnpm --filter @scripe/codegen build
pnpm run build

# Launch dev servers (Engine: 4201, UI: 4200)
pnpm run dev
```

---

## 4. Contributing to `scripe-cli`

### Adding a New Command
1. **Command Implementation:** Create or extend a command handler in `scripe-cli/src/commands/`.
   - Handlers should return structured data and handle both human-readable and `--json` outputs.
   - Destructive operations (`Tier 4`) **must** guard behind confirmation (`opts.confirm`) and **never** bypass safety rules.
2. **Registration:** Register the command in `scripe-cli/src/bin/scripe.ts` using Commander.js.
3. **Manifest Parity:** Keep the leaf command catalog in parity with `docs/scripe_cli_manifest.json`.
4. **Undo Journal Integration:** If the command is generative (creates files), register newly created paths with the Undo Journal (`.scripe/undo-journal.json`) using `registerGeneratedFiles()`.
5. **Testing:** Write unit tests in `scripe-cli/tests/`. Ensure all tests pass with `pnpm test`.

---

## 5. Contributing to `scripe-codegen`

`@scripe/codegen` produces clean architecture code assets for .NET 10 and Next.js 16.

### Modifying or Adding Templates
1. Templates live in `scripe-codegen/templates/`.
2. All generated code MUST adhere to SCRIPE architectural invariants:
   - **Backend:** 3-project boundaries (`Domain`, `Application`, `Infrastructure`), CQRS commands/queries via AstraFlow, `Result<T>` return types (never throw business exceptions), and UTC timestamps.
   - **Frontend:** Sub-module architecture (`src/modules/{workspace}/{module}/core/`), 100% `@core/ui/*` UI design primitives, and strict MVVM data flow (`View -> ViewModel -> Repository -> Service -> IApiService`).
3. After editing templates, regenerate the bundled template runtime:
   ```bash
   node scripts/bundle-templates.mjs
   pnpm run build
   ```

---

## 6. Contributing to `scripe-studio`

- **Studio Engine (`engine/`):**
  - Express server with Socket.io real-time streaming.
  - Binds strictly to loopback `127.0.0.1`.
  - Requires session token Bearer auth from `.studio/token` on all endpoints except `/api/health`.
- **Studio UI (`ui/`):**
  - Next.js 16 App Router with React 19.
  - Uses Nexus design tokens (`--nx-ground`, `--nx-surface`, `--nx-raised`, `--nx-ink`).
  - Fetches the session token from `/api/token` and attaches it as `Authorization: Bearer <token>`.

---

## 7. Pull Request & Commit Guidelines

### Commit Convention
We follow the [Conventional Commits](https://www.conventionalcommits.org/) specification:
- `feat(cli): add new-job generator command`
- `fix(studio): resolve token validation for websocket handshake`
- `docs(readme): update 176-command reference table`
- `chore(deps): bump pnpm lockfile versions`

### PR Quality Checklist
Before submitting a pull request, ensure:
- [ ] `pnpm run build` succeeds across `scripe-codegen`, `scripe-cli`, and `scripe-studio`.
- [ ] All CLI unit tests pass: `pnpm --filter scripe-cli test`.
- [ ] No regression in safety tiers (Tier 4 destructive commands require confirmation).
- [ ] File paths and commands are cross-platform (verified on Windows, macOS, and Linux).
- [ ] Code is formatted and free of lint errors.

---

## 8. Community & Code of Conduct

All contributors and participants are expected to adhere to our [Code of Conduct](./CODE_OF_CONDUCT.md). Please report unacceptable behavior to `seif.moustafa516@gmail.com`.
