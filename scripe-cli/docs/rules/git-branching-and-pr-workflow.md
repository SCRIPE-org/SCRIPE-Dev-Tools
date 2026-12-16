---
trigger: always_on
description: "Hard rule mandating scripe-git-pr and scripe-coderabbit-triage for domain-issue branching, commit-as-you-go micro-slicing, 12-part gold-standard PRs, and remote PR completion."
---

# SCRIPE Git Branching, Micro-Commits & Gold-Standard PR Governance

> **MANDATORY INVARIANT:** Agents MUST invoke **`.agents/skills/scripe-git-pr/SKILL.md`** for EVERY branch, commit, push, and PR, and **`.agents/skills/scripe-coderabbit-triage/SKILL.md`** whenever PR review threads or CI checks appear. Never edit or commit directly on `main` or `development`.

## 1. Branch Naming Law (`<type>/<ISSUE-KEY>-<domain-slug>`)

1. Before editing ANY repo (`SCRIPE`, `SCRIPE-Backend`, `SCRIPE-Frontend`, `SCRIPE-Dev-Tools`, `SCRIPE-Docs-Portal`, `SCRIPE-Coach-App`), branch from `origin/development` using `<type>/<ISSUE-KEY>-<domain-slug>` (e.g., `feat/SCRIPE-808-unified-query-state-contract`, `fix/SCRIPE-807-navigation-and-runtime-blockers`). Omit `<ISSUE-KEY>` ONLY for un-ticketed hotfixes (`fix/restore-csvhelper-package-parity`).
2. Allowed prefixes: `feat/`, `fix/`, `security/`, `refactor/`, `perf/`, `docs/`, `chore/`.
3. **Cross-Repo Symmetry & Domain-First Naming:** Use the exact same branch name across all touched repos. Never use `wave*`, `phase*`, `sprint*`, `task*`, or `milestone*`.

## 2. Commit-As-You-Go Micro-Slicing Law

**STRICTLY PROHIBITED:** Accumulating a giant dirty tree and slicing retroactively, or dumping multi-layer changes into one monolithic commit.

1. **Commit Immediately After Each Compiling Slice:** As soon as a small, cohesive unit compiles (`0` errors) and its paired unit/regression test passes, stage ONLY its explicit files (`git add <paths>`) and commit before starting the next slice.
2. **Conventional Commits (`pr-lint.yml`):** `<type>(<scope>): <imperative summary>` (`feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`).
3. **PR Titles:** `<type>(<scope>): <imperative outcome> (<ISSUE-KEY>[ / <DEC-ID>])` (un-ticketed hotfixes may omit `(<ISSUE-KEY>)`). **NEVER** use `security(...)` as a PR title type (`pr-lint.yml` rejects it; use `feat(security):` or `fix(authz):`).

## 3. 12-Part Gold-Standard PR & Validation Law

Every PR targeting `development` MUST satisfy the 12-part blueprint in `scripe-git-pr` (Merge-First Banner if blocked, Executive Takeaway with HEAD SHA, Zero Scope Creep + Sibling Overlap Check, Before/After table, Mermaid when logic/state changes, Grouped Commit Walkthrough, Cross-Repo Stack table, Repo Checklist, Exact-HEAD Verification + Parity Disclosure, Honest CI/CodeRabbit status, Peer Verdicts, Rollback `git revert` + Founder Checklist).

Run validators before pushing / opening PRs:
- `python .agents/skills/scripe-git-pr/scripts/validate_branch_and_commits.py --base origin/development --pr-title "<title>"`
- `python .agents/skills/scripe-git-pr/scripts/validate_pr_body.py --file "<pr-body.md>"`

## 4. Submodule Order & Safety Boundaries

- Push child submodule branches to `origin` **before** committing submodule pointer bumps in parent `SCRIPE`.
- Never force-push `main`/`development`, auto-merge PRs without founder approval, stage local secrets (`.env`, `appsettings.Secrets.json`), or reset uncommitted user work.
