---
trigger: always_on
description: "Hard rule mandating scripe-superpowers 1 percent skill-activation discipline, priority ordering, and anti-rationalization across all SCRIPE tasks."
---

# SCRIPE Superpowers Enforcement (`scripe-superpowers`)

> **MANDATORY INVARIANT:** Follow **`.agents/skills/scripe-superpowers/SKILL.md`** on every turn: if there is even a **1% chance** a `scripe-*` skill applies, read and follow it **before** writing code, debugging, committing, opening PRs, or updating Jira/Linear.

## 1. Strict Execution Priority Order
1. **Process & Discovery:** `scripe-superpowers` → `scripe-hub` / `scripe-find-skills` → `scripe-root-cause` (when debugging failures, with mandatory sibling sweep).
2. **Tracker & Branching (Before Edits):** `scripe-issue-sync` (discover board + move to `In Progress`) → `scripe-git-pr` (domain branch).
3. **Domain & Contracts:** `scripe-scaffolding`, `scripe-backend`, `scripe-frontend`, `scripe-database`, `scripe-mobile-flutter`, `scripe-egm-contracts` — micro-committing every small compiling slice immediately.
4. **Verification, Triage & Closure:** `scripe-quality` / `scripe-verification-loop` → `scripe-uat-evidence` (for UI/vertical slices) → `scripe-git-pr` (12-part PR) → `scripe-coderabbit-triage` → `scripe-issue-sync` (`Code Review` hard stop).

## 2. Zero-Rationalization Law
- Never skip branches or PR standards for "small fixes".
- Never batch an entire session into one commit or slice retroactively.
- Never self-certify UAT from builds alone or mark Jira `Done` before merge + human approval.
- Never silently bypass a failing `scripe <cmd>` or `AstraFlow` edge case — report it per protocol.
