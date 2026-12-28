# Contributing to SCRIPE-Dev-Tools

> **Proprietary Closed-Source Repository:** `SCRIPE-Dev-Tools` is commercial, confidential software governed by [LICENSE](./LICENSE). Contributions are restricted to authorized SCRIPE engineers and contractors.

---

## 1. Repository Packages & Build Order

`SCRIPE-Dev-Tools` comprises three coupled TypeScript packages that MUST build in dependency order:

1. **`scripe-codegen`** (`@scripe/codegen` v5.0.0) — Pure zero-Node-I/O SSOT codegen kernel (`BlueprintV1`, 111 bundled `.hbs` templates, Property DSL, Mermaid ERD). **Build this first.**
2. **`scripe-cli`** (v5.2.0) — 202-command Commander CLI, 99 `arch-check` rules, Multi-DB/RLS lifecycle, crypto keyring, Undo Journal.
3. **`scripe-studio`** (v5.1.0) — Visual Developer Dashboard (`Next.js 16` UI on `:4200` + `Express 5` Engine on `:4201`).

---

## 2. Local Setup & Verification

```bash
# 1. Build & test @scripe/codegen
pnpm --dir scripe-codegen install --frozen-lockfile
pnpm --dir scripe-codegen build
pnpm --dir scripe-codegen test

# 2. Build, test & lint scripe-cli
pnpm --dir scripe-cli install --frozen-lockfile
pnpm --dir scripe-cli build
pnpm --dir scripe-cli test
pnpm --dir scripe-cli lint

# 3. Typecheck, test & build scripe-studio
pnpm --dir scripe-studio install --frozen-lockfile
pnpm --dir scripe-studio typecheck
pnpm --dir scripe-studio test
pnpm --dir scripe-studio build
```

From the parent monorepo root, also run:

```bash
scripe verify-codegen --quick
scripe arch-check --changed --base origin/development
```

---

## 3. Authoring Rules & Generators

- **No Template Drift:** Generated C# and TypeScript outputs must match current `.agents/rules/` invariants (AstraFlow versions from `SCRIPE-Backend/Directory.Packages.props`, `Result<T>`, 5-layer MVVM, `@core/ui/*`, `TanStackCrudTable`, EN/AR parity).
- **Undo Journal Discipline:** Every mutating generator/scaffolder must register modified/created paths with the Undo Journal so `scripe undo` remains clean and atomic.
- **Security Discipline:** Never pass unsanitized user input to shell commands; preserve loopback binding and Bearer token validation in Studio Engine.

---

## 4. Branching, Micro-Commits & IP Assignment

- Branch from `origin/development` using `<type>/<ISSUE-KEY>-<domain-slug>`.
- Commit compiling slices immediately using Conventional Commits.
- Report security issues privately via [SECURITY.md](./SECURITY.md) and follow [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md).
- All contributions are exclusively owned by and assigned to SCRIPE under [LICENSE](./LICENSE).
