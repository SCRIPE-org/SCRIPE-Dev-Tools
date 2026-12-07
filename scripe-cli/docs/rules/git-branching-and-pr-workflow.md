---
trigger: always_on
description: "Permanent Git Branching, Atomic Sliced Commits, Push & Pull Request Governance across SCRIPE monorepo and all submodules."
---

# SCRIPE Git Branching, Atomic Sliced Commits & PR Governance

> **MANDATORY INVARIANT:** Never build features, security hardening, or fixes directly on `main` or `development`. Every piece of engineering work across the SCRIPE monorepo and its submodules MUST live on a properly named domain branch, be committed in **clean, atomic, logically sliced Conventional Commits** (never one giant monolithic commit), be pushed to `origin`, and culminate in verified Pull Requests targeting `development`.

---

## 1. Mandatory Branch Naming Convention

Before starting implementation on ANY task, verify every touched repository (`SCRIPE`, `SCRIPE-Backend`, `SCRIPE-Frontend`, `SCRIPE-Dev-Tools`, `SCRIPE-Docs-Portal`, `SCRIPE-Coach-App`) is checked out on a fresh branch created from `development` using `<type>/<domain-slug>`:

| Prefix | When to Use | Example |
|---|---|---|
| `feat/` | New domain feature or capability | `feat/venue-recurring-holds` |
| `fix/` | Bug fix or runtime defect remediation | `fix/crm-pipeline-stage-sync` |
| `security/` | Security hardening, RLS, auth, crypto, PBAC | `security/enterprise-multi-db-rls` |
| `refactor/` | Structural refactor without behavior change | `refactor/identity-token-service` |
| `perf/` | Query/rendering/runtime performance work | `perf/crm-lead-index-tuning` |
| `docs/` | Architecture docs, Archify SSOT, `EGM.md`, runbooks | `docs/supabase-rls-cutover-runbook` |
| `chore/` | Tooling, CI/CD, dependency or submodule sync | `chore/cli-arch-check-rules` |

### Branch Rules
1. **Cross-Repo Branch Symmetry:** When a single initiative spans multiple repositories (e.g., `SCRIPE-Backend`, `SCRIPE-Frontend`, `SCRIPE-Dev-Tools`, `SCRIPE-Docs-Portal`, and parent `SCRIPE`), use the **exact same branch name** across every touched repo so cross-repo PRs correlate 1:1.
2. **Domain-First Branch Names:** Obey `naming-conventions.md` — never embed `wave1`, `phase2`, `sprint3`, or `task4` in branch names.
3. **Never Commit Directly to `main` or `development`:** Always check `git branch --show-current` before staging or committing.

---

## 2. Atomic Sliced Commits Law (Zero Monolithic Commits)

**STRICTLY PROHIBITED:** Dumping an entire multi-layer or multi-module task (e.g., 100+ mixed files across domain, migrations, provisioners, middleware, tests, and docs) into a single commit.

### Required Commit Format (Conventional Commits)
```text
<type>(<scope>): <imperative domain summary>
```
Types: `feat`, `fix`, `security`, `refactor`, `perf`, `test`, `docs`, `ci`, `chore`.

### Mandatory Slicing Guidelines
Slice commits along cohesive architectural layers and bounded capabilities so each commit is independently reviewable, bisectable, and revertable:
1. **Core Domain & Contracts** — enums, exceptions, abstractions, options.
2. **Core Infrastructure & Runtime** — interceptors, middleware, factories, startup wiring.
3. **Multi-DB Provisioners & Registry** — policy registry, provider DDL generators, probes.
4. **Domain Model & 3-DB Migrations** — entity changes, EF configurations, and matching `SqlServer`/`PostgreSql`/`Oracle` migrations grouped per bounded domain.
5. **Module Security & Application Wiring** — scoped elevations, authorization guards, handlers (grouped logically by module or bounded concern).
6. **Tests & Verification Suites** — unit tests, integration tests, live verification suites.
7. **CI/CD & Tooling** — workflow pipelines, `scripe-cli` commands, `arch-check` rules.
8. **Documentation & Knowledge** — `EGM.md` contracts, operational runbooks, Archify SSOT explainers.
9. **Parent Monorepo Submodule Sync** — dedicated commit on `SCRIPE` root bumping submodule pointers + root `.agents/` rules after child PR branches are pushed.

### Hygiene Checks Before Every Commit
- Never stage untracked scratch files, `.tsbuildinfo`, `.archify/` temp build dirs (unless intentionally versioned), or local secret files (`appsettings.local.json`, `appsettings.Secrets.json`, `.env`).
- Run targeted build/lint/test verification before committing; run the full quality gate (`scripe build`, `scripe arch-check`, tests) before pushing.

---

## 3. Mandatory Push & Pull Request Completion Protocol

No multi-file engineering deliverable is finished until:
1. Every touched child repository has clean atomic commits on its feature branch (`git status` clean) and is pushed via `git push -u origin <branch>`.
2. A GitHub Pull Request targeting `development` is opened for **every touched child repository** (`gh pr create --base development --head <branch> ...` or `scripe pr`) containing:
   - Concise architectural summary & scope boundaries
   - Commit slice breakdown
   - Exact verification evidence (builds, tests, `arch-check`, live DB/E2E receipts)
   - Cross-links to sibling repo PRs
3. Once child branches are pushed, update submodule pointers (and any root `.agents/` governance/manifest updates) in the parent `SCRIPE` monorepo on the matching branch, push it, and open the parent umbrella PR targeting `development` linking all child PRs.

---

## 4. Safety Boundaries

- **Never** force-push (`git push --force`) to `main` or `development`.
- **Never** auto-merge PRs without explicit founder authorization.
- **Never** run destructive Git resets (`git reset --hard`, `git clean -fd`) on uncommitted user work without explicit approval.
