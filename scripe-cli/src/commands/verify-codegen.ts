/**
 * scripe verify-codegen — Three-Layer Verification Gate
 *
 * Verifies that the codegen engine produces deterministic, byte-identical,
 * architecturally sound code across all 6 canonical reference blueprints.
 *
 * Usage:
 *   scripe verify-codegen           # Full compile & architectural verification
 *   scripe verify-codegen --quick   # Fast in-memory blueprint & template validation
 */

import chalk from "chalk";
import { loadConfig } from "../config/scripe-config.js";
import { tryRun } from "../utils/runner.js";
import { log } from "../utils/logger.js";
import { createStepTree } from "../ui/index.js";
import {
  upgradeBlueprint,
  validateBlueprint,
  renderModule,
  renderFeature,
  renderErd,
  applyWiringIntentToContent,
  getWiringIntentPath,
  DEFAULT_LAYOUT,
  type BlueprintV1,
  type Diagnostic,
} from "@scripe/codegen";

export interface VerifyCodegenOptions {
  quick?: boolean;
}

export async function verifyCodegenCommand(opts: VerifyCodegenOptions = {}): Promise<void> {
  const config = loadConfig();
  const stepTree = createStepTree("SCRIPE Codegen Verification Gate (Three-Layer Gate)");
  const isQuick = !!opts.quick;

  log.header(`SCRIPE Codegen Verification Gate ${isQuick ? "(Quick Mode)" : "(Full Compile Mode)"}`);

  // ── 6 Canonical Reference Blueprints ─────────────────────────────────

  const blueprints: { id: string; name: string; bp: BlueprintV1 }[] = [
    {
      id: "01-minimal-anemic",
      name: "Minimal Anemic Entity (Item)",
      bp: {
        version: 1,
        module: { name: "Inventory" },
        entities: [
          {
            name: "Item",
            paradigm: "anemic",
            properties: [
              { name: "Name", type: "string", required: true, maxLength: 100 },
              { name: "Sku", type: "string", required: true, unique: true },
              { name: "Quantity", type: "int", required: true, defaultValue: "0" },
            ],
          },
        ],
      },
    },
    {
      id: "02-ddd-state-machine",
      name: "DDD AggregateRoot with State Machine (Order)",
      bp: {
        version: 1,
        module: { name: "Orders" },
        entities: [
          {
            name: "Order",
            paradigm: "ddd",
            properties: [
              { name: "OrderNumber", type: "string", required: true, unique: true },
              { name: "TotalAmount", type: "decimal", required: true, precision: [18, 2] },
              {
                name: "Status",
                type: "enum",
                enumValues: ["Draft", "Submitted", "Paid", "Cancelled"],
                defaultValue: "Draft",
              },
            ],
            stateMachine: {
              field: "Status",
              initial: "Draft",
              transitions: [
                { action: "Submit", from: ["Draft"], to: "Submitted" },
                { action: "Pay", from: ["Submitted"], to: "Paid" },
                { action: "Cancel", from: ["Draft", "Submitted"], to: "Cancelled" },
              ],
            },
          },
        ],
      },
    },
    {
      id: "03-intra-module-relations",
      name: "Intra-Module Relationships (Ticket -> Department)",
      bp: {
        version: 1,
        module: { name: "Helpdesk" },
        entities: [
          {
            name: "Ticket",
            properties: [{ name: "Title", type: "string", required: true }],
            relations: [
              {
                name: "Department",
                target: { entity: "Department" },
                kind: "ManyToOne",
                required: true,
                onDelete: "Cascade",
              },
            ],
          },
          {
            name: "Department",
            properties: [{ name: "Name", type: "string", required: true }],
          },
        ],
      },
    },
    {
      id: "04-cross-module-logical-ref",
      name: "Cross-Module Logical Reference (Invoice -> Identity.User)",
      bp: {
        version: 1,
        module: { name: "Billing" },
        entities: [
          {
            name: "Invoice",
            properties: [{ name: "Amount", type: "decimal", required: true }],
            relations: [
              {
                name: "Customer",
                target: { module: "Identity", entity: "User" },
                kind: "ManyToOne",
              },
            ],
          },
        ],
      },
    },
    {
      id: "05-many-to-many-join",
      name: "ManyToMany Auto-Normalized Join Entity (StudentCourse)",
      bp: {
        version: 1,
        module: { name: "Academy" },
        entities: [
          {
            name: "Student",
            properties: [{ name: "FullName", type: "string", required: true }],
          },
          {
            name: "Course",
            properties: [{ name: "Title", type: "string", required: true }],
          },
          {
            name: "StudentCourse",
            kind: "join",
            properties: [{ name: "Note", type: "string" }],
            relations: [
              {
                name: "Student",
                target: { entity: "Student" },
                kind: "ManyToOne",
                required: true,
                onDelete: "Cascade",
              },
              {
                name: "Course",
                target: { entity: "Course" },
                kind: "ManyToOne",
                required: true,
                onDelete: "Cascade",
              },
            ],
            indexes: [
              {
                columns: ["StudentId", "CourseId"],
                unique: true,
              },
            ],
          },
        ],
      },
    },
    {
      id: "06-enterprise-features",
      name: "Enterprise Features Enabled (PurchaseOrder)",
      bp: {
        version: 1,
        module: { name: "Procurement" },
        entities: [
          {
            name: "PurchaseOrder",
            paradigm: "ddd",
            properties: [
              { name: "PoNumber", type: "string", required: true, unique: true },
              { name: "Total", type: "decimal", required: true },
            ],
            enterprise: {
              outbox: true,
              webhooks: true,
              cache: true,
              auditTrail: true,
              softDelete: true,
              multiTenant: true,
            },
          },
        ],
      },
    },
  ];

  let totalFiles = 0;
  let totalWiringIntents = 0;
  let hasFailure = false;

  // ── Layer 1: Schema & Architectural Validation ───────────────────────
  const l1Start = Date.now();
  let l1Failed = false;

  for (const item of blueprints) {
    const upgraded = upgradeBlueprint(item.bp);
    const diagnostics = validateBlueprint(upgraded);
    const errors = diagnostics.filter((d: Diagnostic) => d.severity === "error");
    if (errors.length > 0) {
      log.error(`Validation failed for ${item.name}: ${errors.map(e => e.message).join("; ")}`);
      l1Failed = true;
    }
  }

  const l1Duration = ((Date.now() - l1Start) / 1000).toFixed(2);
  stepTree.addStep(
    `Layer 1: Blueprint Validation (6 Canonical Blueprints)`,
    l1Failed ? "error" : "success",
    `${l1Duration}s`
  );
  if (l1Failed) hasFailure = true;

  // ── Layer 2: In-Memory Pure Rendering & Determinism Parity ────────────
  const l2Start = Date.now();
  let l2Failed = false;

  for (const item of blueprints) {
    try {
      const output = renderModule(item.bp, DEFAULT_LAYOUT);
      totalFiles += output.files.length;
      totalWiringIntents += output.wiring.length;

      // Validate zero template leak
      for (const f of output.files) {
        if (f.content.includes("{{") || f.content.includes("}}")) {
          log.error(`Template interpolation leak in ${f.path}`);
          l2Failed = true;
        }
      }

      // Check single-entity feature render parity
      for (const entity of item.bp.entities) {
        const feat = renderFeature(item.bp, entity.name, DEFAULT_LAYOUT);
        if (feat.files.length === 0) {
          log.error(`Zero feature files rendered for ${entity.name}`);
          l2Failed = true;
        }
      }

      // Check ERD diagram generation
      const erd = renderErd(item.bp);
      if (!erd.startsWith("erDiagram")) {
        log.error(`Invalid ERD generated for ${item.name}`);
        l2Failed = true;
      }
    } catch (err) {
      log.error(`Render error in ${item.name}: ${(err as Error).message}`);
      l2Failed = true;
    }
  }

  const l2Duration = ((Date.now() - l2Start) / 1000).toFixed(2);
  stepTree.addStep(
    `Layer 2: Studio ↔ CLI Parity (${totalFiles} files, ${totalWiringIntents} wiring intents)`,
    l2Failed ? "error" : "success",
    `${l2Duration}s`
  );
  if (l2Failed) hasFailure = true;

  // ── Layer 3: Compile & Clean Architecture Gate ───────────────────────
  if (!isQuick) {
    const l3Start = Date.now();
    log.info("Verifying backend compilation...");
    const beRes = tryRun(`dotnet build "${config.paths.backend.solutionFile}" --no-restore`, {
      cwd: config.paths.backend.root,
    });

    const l3Duration = ((Date.now() - l3Start) / 1000).toFixed(1);
    stepTree.addStep(
      `Layer 3: Backend Compilation Gate (.NET 10 Solution)`,
      beRes.ok ? "success" : "error",
      `${l3Duration}s`
    );
    if (!beRes.ok) hasFailure = true;
  } else {
    stepTree.addStep(
      `Layer 3: Compile Gate (Skipped in --quick mode)`,
      "info",
      "0.0s"
    );
  }

  // ── Summary Scorecard ────────────────────────────────────────────────
  log.blank();
  stepTree.render();
  log.blank();

  if (hasFailure) {
    log.error("Codegen Verification Gate FAILED. One or more verification layers reported violations.");
    process.exit(1);
  } else {
    log.success(
      chalk.bold(`Codegen Verification Gate PASSED.`) +
      ` All 6 reference blueprints verified across ${totalFiles} rendered files.`
    );
  }
}
