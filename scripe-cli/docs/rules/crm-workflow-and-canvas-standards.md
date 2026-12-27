---
trigger: glob
globs: "SCRIPE-Frontend/src/modules/crm/**, SCRIPE-Frontend/src/core/crud/**, SCRIPE-Backend/src/Modules/CRM/**"
description: "Managed graph canvas standards (@xyflow/react, 12 ports, highway routing), Universal Workflow Engine precedence, and unified GenericCrudView mandate."
---

# SCRIPE CRM Workflow & Canvas Engineering Standards

> **CORE MANDATE: BATTLE-TESTED MANAGED GRAPH CANVASES, CYCLE-SAFE AUTO-LAYOUT & UNIFIED WORKFLOW CRUD**  
> Permanent engineering constitution for all agents, subagents, and developers operating on the SCRIPE CRM subsystem.  
> These standards encode hard-won architectural patterns ensuring zero canvas regressions, flawless graph topology, and unified Lead/Deal/Activity lifecycle execution.

---

## 1. Managed Graph Canvas Standards (`@xyflow/react` + `elkjs` / `@dagrejs/dagre`)

### 1.1 Zero Hand-Rolled Workflow SVGs
- **Strict Prohibition:** Never build manual `<svg>` pan/zoom/bezier canvases for state machines or workflow pipeline editors.
- **Mandatory Framework:** Always use `@xyflow/react` v12 (`ReactFlowProvider`, custom `NodeProps`, `EdgeProps`, `EdgeLabelRenderer`, and `connectionMode={ConnectionMode.Loose}`).
- **Theme-Aware Canvas Tokens:** Canvas surfaces must map directly to Nexus design tokens: `--nx-ground` (canvas backdrop), `--nx-surface` (nodes), `--nx-raised` (headers/inspectors), and `--nx-line` (hairline borders). Never hardcode raw hex values that break Light/Dark mode switching.

### 1.2 First-Class Origin & Global Inbound Nodes
- **`START` Origin Node (`__start__`):** The workflow graph origin MUST be a real React Flow node rendered inside `.react-flow__nodes` with `data-testid="canvas-node-start"`. It is connected to the initial pipeline stage via a real `edge-start-to-first` edge with Signal Lime accent stroke (`var(--nx-accent)`), arrow marker (`MarkerType.ArrowClosed`), and animated flow. Never replace the origin with a disconnected `<Panel>` overlay.
- **Jira-Style External `* ALL` Satellite Stub (`__global_all__`):** Stages declaring wildcard inbound transitions (`* -> Target` or `AllowInboundFromAny`) must render a physical external satellite stub node (`CrmGlobalStubFlowNode.tsx`) positioned above or aside the stage card. When global wires are toggled ON, the canvas emits visible dashed orthogonal fan-out wires from `__global_all__` to each wildcard-target stage.

### 1.3 12 Magnetic Perimeter Ports & Highway Routing
- **12 Discrete Ports:** Every stage card (`248x140`) must expose exactly 12 real `<Handle>` ports (`top-1..3`, `right-1..3`, `bottom-1..3`, `left-1..3`) distributed at 25%, 50%, and 75% along each facet.
- **Bidirectional Loose Connectivity:** All handles must operate as both source and target under `ConnectionMode.Loose`.
- **Corridor Highway Spacing:** Ensure spacious layout separation:
  - Horizontal spacing: $\Delta x \ge 460\text{ px}$.
  - Vertical spacing: $\Delta y \ge 300\text{ px}$.
- **Obstacle Collision Avoidance:** Forward edges route `right-* -> left-*`. Backward and reopen edges route along dedicated `top-*` or `bottom-*` highway channels with dynamic perpendicular label shifting, ensuring **0 bounding-box collisions** between edge rule pills, stage nodes, and satellite stubs.

### 1.4 Cycle-Safe Dagre & ELK Ranking
- **Topological Invariant (Won and Lost on the Far Right):** Reopen transitions (`Closed Lost -> Discovery`) and rollback edges must NEVER invert the horizontal rank order of the pipeline.
- **Cycle-Breaking Algorithm:** Temporarily strip backward/reopen edges (`targetStage.SortOrder <= currentStage.SortOrder` or terminal-to-active) prior to computing rank layers in Dagre or ELK.
- **Terminal Post-Alignment:** Enforce post-layout alignment so `Closed Won` and `Closed Lost` are stacked strictly on the rightmost column at maximum X (minimum X in Arabic RTL).
- **Layout Margins:** Configure `marginx >= 220, marginy >= 130, ranksep >= 220, nodesep >= 130`.

### 1.5 Single-Row Studio Command Bar & Shortcuts
- **Single-Row Dimension:** Workflow Studio toolbars must remain strictly single-row (`h-11` or `h-12`, maximum height $\le 52\text{ px}$) to prevent vertical crowding in split-inspector viewports.
- **Undo / Redo & Shortcuts:** Canvas state must provide an immutable undo/redo history stack with standard keyboard shortcuts:
  - `Ctrl+Z` / `Cmd+Z`: Undo layout or connection edit.
  - `Ctrl+Y` / `Cmd+Shift+Z`: Redo edit.
  - `Ctrl+S` / `Cmd+S`: Save & publish workflow.
  - `Space + Drag`: Fluid canvas panning.
  - `Delete` / `Backspace`: Remove selected transition or custom stage.

---

## 2. Universal Workflow Engine Precedence & Multi-Parallel Transitions

### 2.1 Specific-Wins Precedence Law (Backend & Frontend Parity)
The backend `UniversalWorkflowEngine.cs` and frontend `crmWorkflowEngine.ts` must evaluate candidate stage transitions in identical priority order:
1. **Tier 1 (Exact Direct Edge):** `fromStageKey -> toStageKey` (highest priority; exact direct transition rules take absolute precedence).
2. **Tier 2 (Outbound Wildcard):** `fromStageKey -> *` (stage-specific exit rules apply to any destination).
3. **Tier 3 (Global Inbound Wildcard):** `* -> toStageKey` or `AllowInboundFromAny` (target stage intake rules apply).
4. **Tier 4 (Fallback Blocked):** No valid transition exists; return `Result.Failure(CrmErrors.Workflow.TransitionNotAllowed)`.

### 2.2 Bidirectional Rollback Lock Rule
- **Corrected Rule:** Always enforce `if (isBackward && !matched.AllowRollback)`.
- Never block forward transitions when `AllowRollback == false`. Rollback protection strictly safeguards against unauthorized regression to earlier stages.
- Outbound transitions are permitted from ANY stage (including `done` and `lost`), empowering dynamic Reopen (`Closed Lost -> Discovery`) and Requalification (`Disqualified -> Working`) operations without brittle bypass flags.

### 2.3 Multi-Parallel Transition Support
- When multiple transitions connect the same `(fromStageKey, toStageKey)` pair (e.g. *"Fast-Track Approval"* vs *"Standard Governance"*):
  - Each transition must maintain a distinct, stable `TransitionId`.
  - The Kanban dropzone pill must display the count or dynamic action label (e.g. *"2 Paths Available"*).
  - `CrmWorkflowTransitionDialog` must present an explicit transition path selector.
  - Commands (`MoveOpportunityStageCommand`, `MoveLeadStageCommand`) accept `TransitionId` to target the exact rule definition.

### 2.4 Deal 360 & Lead 360 Dynamic Transition Parity
- Full lifecycle parity: Stage advancement from Kanban, Table rows, or Entity 360 header action bars MUST invoke the exact same dynamic `CrmWorkflowTransitionDialog` (RHF + Zod).
- Enforces contact verification (`validate.verified_contact`), financial forecasts (`ActualAmount`), Won close notes, Lost reason codes with conditional `competitorName`, and Lead-to-Deal auto-conversion.

---

## 3. Unified `GenericCrudView` Mandate

### 3.1 Total Module Unification
All CRM entities—**Leads**, **Deals (Opportunities)**, **Accounts**, **Contacts**, and **Activities (Execution Desk)**—must be built on the unified `@core/crud` architecture:
- `GenericCrudView<T>` host container with synchronized view modes (`table`, `cards`, `split`, `kanban`).
- `GenericWorkflowKanban<T>` powered by `@dnd-kit` and virtualized `@tanstack/react-virtual`.
- `TanStackCrudTable<T>` with virtualized DOM rows and RTL-safe `sticky end-0` actions.
- Shared `PipelineSelector` dropdown in toolbar on BOTH Leads and Deals with instant cache invalidation upon Studio save.

### 3.2 Icon & Token Cleanliness
- **Zero Duplicate Prefix Icons:** Buttons must never render `"+ +"` or redundant icon prefixes (e.g. avoid passing an icon prop to a button that already embeds an icon).
- **Nexus Token Badges:** Category pills, status badges, and filter chips must strictly use semantic status tokens (`success`, `warning`, `destructive`, `info`, `primary`) and Nexus variables (`--nx-surface`, `--nx-ink`, `--nx-accent`).

---

## 4. Coordinator Direct Pixel Audit Law

Before accepting QA/UX sign-off or declaring production readiness on any UI canvas, layout, or Kanban task:
1. **Direct Pixel Inspection:** The Coordinator and Reviewers MUST inspect the actual PNG screenshots captured by Playwright via `read_file` or visual review tools.
2. **Programmatic Collision Gate:** Automated visual tests must assert `collisions === 0` across all DOM bounding boxes:
   - Zero overlap between edge label pills and stage card boundaries.
   - Zero overlap between parallel edge lines.
   - Zero overlap between satellite stubs and surrounding nodes.
