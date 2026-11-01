## 📋 Dev Tools Pull Request Summary

<!-- Briefly describe the enhancement, bug fix, or refactoring introduced across scripe-cli, @scripe/codegen, or scripe-studio. -->

Closes #<!-- Issue Number -->

---

## 🏷️ Change Type

- [ ] 🚀 **Feature** (new CLI command, codegen template, or Studio dashboard panel)
- [ ] 🐛 **Bug Fix** (scaffolding error, path resolution, or generator bug)
- [ ] 🛠️ **Refactoring** (internal performance, cleanup, or type improvements)
- [ ] 📝 **Documentation** (updates to READMEs, manuals, or architectural guides)
- [ ] ⚙️ **Chore / CI** (workflow, dependencies, or toolchain updates)

---

## 🧩 Affected Packages

- [ ] `scripe-cli` (Core CLI binary & commands)
- [ ] `@scripe/codegen` (Tactical DDD templates & property DSL)
- [ ] `scripe-studio/engine` (Express & WebSocket command runner)
- [ ] `scripe-studio/ui` (Next.js 16 App Router UI)
- [ ] `.github/` (Workflows, Dependabot, or templates)

---

## 🛡️ Quality & Governance Checklist

- [ ] **TypeScript Compilation:** `pnpm run build` succeeds with zero errors across all affected packages.
- [ ] **Automated Tests:** All unit test suites pass (`pnpm test`).
- [ ] **Safety Tier Invariants:** Tier 4 destructive commands (`db reset`, `remove-*`) strictly require `--confirm` and are never silently bypassed.
- [ ] **Template Integrity:** Scaffolding outputs strictly adhere to `AGENTS.md` invariants (Result<T>, 3-project boundary, `@core/ui/*`).
- [ ] **Cross-Platform Compatibility:** File path resolution handles POSIX and Windows separators safely.
- [ ] **Documentation Parity:** Manifest (`scripe_cli_manifest.json`), command tables, and `CHANGELOG.md` are synchronized.

---

## 🧪 Verification Evidence

```shell
# CLI & Codegen build and tests:
pnpm --filter @scripe/codegen build
pnpm --filter scripe-cli run build
pnpm --filter scripe-cli test

# Studio build:
pnpm --filter scripe-studio run build
```
