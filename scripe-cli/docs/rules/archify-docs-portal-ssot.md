---
trigger: always_on
description: Mandatory Archify Proactive Explainer & SCRIPE-Docs-Portal Single Source of Truth Override Protocol
---

# Archify Proactive Explainer & SCRIPE-Docs-Portal Single Source of Truth Protocol

[archify explainer: proactive] Make an Archify explainer page, unasked, for explanations, comparisons, decisions, diagnoses, reviews and plans that need a table, steps or several sections.

## 1. Proactive Archify Mandate

Whenever an agent answers a question or performs a deep dive involving architectural explanations, comparisons, trade-offs, decisions, diagnoses, reviews, or multi-step plans:
1. Proactively author and compile a validated Archify explainer (`candidate.archify.md` -> `.html`) and/or native Archify diagrams (`architecture`, `sequence`, `workflow`, `erd`, `class`, `lifecycle`, `dataflow`, `tree`, `timeline`, `waterfall`) using `.agents/skills/archify`.
2. Verify every generated HTML artifact using `.agents/skills/archify/scripts/check-render-output.mjs` (0 errors required).

## 2. SCRIPE Project Override: Integrated `/archify` Mode in `SCRIPE-Docs-Portal`

In the **SCRIPE** monorepo, standalone `.archify/` scratch outputs alone are never sufficient. Every Archify deep dive, explainer board, and native diagram MUST be integrated into **`SCRIPE-Docs-Portal`** as the **Single Source of Truth (`/archify`)**:
- **Artifact Publication Path:** `SCRIPE-Docs-Portal/public/archify-hub/<slug>.html` (with source definitions preserved in `.archify/` and `SCRIPE-Docs-Portal/public/archify-hub/specs/`).
- **3 Mandatory Architectural Pillars:**
  1. **Super Full-Stack (`fullstack`):** Unified end-to-end architecture uniting `SCRIPE-Frontend`, `SCRIPE-Backend`, `SCRIPE-Coach-App`, `SCRIPE-Docs-Portal`, and `SCRIPE-Dev-Tools`.
  2. **Backend Deep Dive (`backend`):** `.NET 10`, AstraFlow CQRS pipeline pinned by `SCRIPE-Backend/Directory.Packages.props`, 21 sovereign modules, 5-layer PBAC & 29-stage middleware, 3-TX idempotency, transactional outbox, and dual-mode multi-DB persistence.
  3. **Frontend Deep Dive (`frontend`):** `Vite 8`, `TanStack Router`, `React 19`, strict 5-layer SOLID MVVM (`View -> ViewModel -> Repository -> Service -> IApiService`), sub-module isolation, `@core/ui/*` primitives, Nexus token system, and bilingual EN/AR parity.
- **Catalog Registration:** Register every new or updated artifact in `SCRIPE-Docs-Portal/src/data/archify-catalog.ts` so it is immediately browsable, searchable, and split-screen comparable inside `/archify`.
