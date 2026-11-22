---
trigger: always_on
description: "Permanent Domain-First Naming Governance prohibiting ephemeral wave, phase, task, sprint, ticket, and milestone artifacts."
---

# SCRIPE Domain-First Naming Governance

> **MANDATORY INVARIANT:** Every code file, directory, symbol, and test in SCRIPE MUST be named after its **bounded domain, capability, subject, and behavior** — never after the delivery wave, phase, sprint, ticket, or milestone in which it was written.

---

## 1. Prohibited Ephemeral Process Names

The following process/delivery tokens are **strictly prohibited** across:
- Filenames and directory names (`.cs`, `.ts`, `.tsx`, `.spec.ts`, `.test.ts(x)`)
- C# `class`, `interface`, `record`, `enum`, `struct`, method, and namespace identifiers
- TypeScript module/export/component/hook symbols
- Unit tests, integration tests, and Playwright E2E specs

### Forbidden Patterns
| Category | Prohibited Examples |
|---|---|
| **Waves** | `Wave1*`, `Wave2*`, `*Wave2*`, `*-wave1-2`, `*.wave34.*`, `wave1`, `wave2` |
| **Phases** | `PhaseA*`–`PhaseD*`, `Phase1*`, `Phase2*`, `*.phasec.*`, `*-phase-d`, `phase2`, `phase-a` |
| **Tasks / Steps** | `Task1*`–`TaskN*`, `task-1`, `Step1*`–`StepN*` (except explicit UI wizard components below) |
| **Sprints / Tickets** | `Sprint1*`–`SprintN*`, `sprint-1`, `Ticket1*`–`TicketN*`, `ticket-123` |
| **Milestones** | `Milestone1*`–`MilestoneN*`, `milestone-2` |

---

## 2. Required Domain-First Naming Conventions

Name every artifact so an engineer reading the codebase years later immediately understands **what domain capability and invariant it implements or verifies**:

| Artifact Type | Required Format | Good Examples |
|---|---|---|
| **Backend Tests** | `{Subject}{Capability}Tests.cs` | `AdminWorkspaceEntryCommandsTests.cs`, `AuthHostSecurityHardeningTests.cs`, `CrmSecurityAndWorkflowHardeningTests.cs` |
| **Frontend Unit / Component Tests** | `{subject}.{behavior}.test.ts(x)` or `{Subject}{Capability}.test.tsx` | `security-hardening.test.ts`, `generic-crud-view.interactions.test.tsx`, `nexus-shell-accessibility.test.tsx`, `AuthAccessibility.test.tsx` |
| **Frontend E2E Specs** | `{domain-feature}.spec.ts` | `workspace-start-pages.spec.ts`, `venue-consolidation-acceptance.spec.ts` |
| **Locale Parity Tests** | `{feature}.locale.test.ts` | `customField.locale.test.ts` |

### Documentation & Test Suite Labels
- XML doc comments (`/// <summary>`), JSDoc comments (`/** */`), and `describe(...)` / `it(...)` blocks MUST describe **domain contracts, security boundaries, and invariants** — never delivery history (e.g., write `"Per-workspace start pages and role entry policies"`, NOT `"Wave 1 + Wave 2"` or `"Phase D"`).

---

## 3. Explicit Safe Domain Exceptions (Allowlist)

Automated checks and reviewers MUST NOT trigger false positives on genuine product, UI, or domain vocabulary:

1. **UI Visual & Layout Vocabulary:** `GradientWaveLayout.tsx` ("wave" denotes visual SVG gradient geometry).
2. **Auth Security Tickets:** `ExternalAuthStateTicket.cs`, `TwoFactorPendingTicket.cs`, `ITwoFactorPendingTicketService.cs` (and `*Ticket*` types without a trailing delivery index).
3. **WorkManagement Domain Tasks:** `WorkManagement` domain `Task` entities, commands, queries, services, and UI components (e.g., `ProjectTask`, `TaskService`, `ITaskRepository` — bare domain noun `Task`, not `Task1`–`TaskN`).
4. **UI Wizard Step Components:** Sequential multi-step user-facing form wizard components (`CreateTenantStep1.tsx`–`CreateTenantStep3.tsx`, `SetupStep1Security.tsx`–`SetupStep3Attributes.tsx`, `CrmWorkflowRuleStep2Configurator.tsx`, `useClickToBookStep0.ts`).
5. **Project-Management Domain Locales:** Domain translation keys representing customer project lifecycle stages inside `locales/*.en.ts` and `*.ar.ts` (e.g., `phase1`..`phase4`, `sprint1`..`sprint3`).

---

## 4. Automated Enforcement (`scripe arch-check`)

`scripe arch-check` enforces Domain-First Naming automatically across the monorepo:
- **`BE-036: Domain-First Naming`** — Scans `SCRIPE-Backend/src/` and `SCRIPE-Backend/tests/` filenames and C# `class` / `interface` / `record` / `enum` declarations.
- **`FE-034: Domain-First Naming`** — Scans `SCRIPE-Frontend/src/` and `SCRIPE-Frontend/e2e/` filenames.
