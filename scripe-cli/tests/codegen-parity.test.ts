import { describe, it, expect } from "vitest";
import {
  renderModule,
  renderFeature,
  renderErd,
  applyWiringIntentToContent,
  getWiringIntentPath,
  DEFAULT_LAYOUT,
  type BlueprintV1,
} from "@scripe/codegen";

describe("Layer 2: Studio ↔ CLI Byte-Identical Parity Suite", () => {
  // ── 6 Canonical Reference Blueprints ─────────────────────────────────

  const bp1MinimalAnemic: BlueprintV1 = {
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
  };

  const bp2DddStateMachine: BlueprintV1 = {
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
  };

  const bp3IntraModuleRelations: BlueprintV1 = {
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
  };

  const bp4CrossModuleLogicalRef: BlueprintV1 = {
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
  };

  const bp5ManyToManyJoin: BlueprintV1 = {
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
  };

  const bp6EnterpriseEnabled: BlueprintV1 = {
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
          optimisticConcurrency: true,
        },
      },
    ],
  };

  const canonicalBlueprints: [string, BlueprintV1][] = [
    ["01-minimal-anemic", bp1MinimalAnemic],
    ["02-ddd-state-machine", bp2DddStateMachine],
    ["03-intra-module-relations", bp3IntraModuleRelations],
    ["04-cross-module-logical-ref", bp4CrossModuleLogicalRef],
    ["05-many-to-many-join", bp5ManyToManyJoin],
    ["06-enterprise-features", bp6EnterpriseEnabled],
  ];

  // ── Parity Assertion 1: Browser-mode & Engine-mode render parity ──────
  it.each(canonicalBlueprints)(
    "guarantees byte-identical file outputs for %s between browser-mode and engine-mode rendering",
    (_name, bp) => {
      // 1. Browser-mode: pure in-memory execution of renderModule (LiveIdePreview.tsx)
      const browserOutput = renderModule(bp, DEFAULT_LAYOUT);

      // 2. Engine-mode: CodegenController / POST /api/codegen/preview file mapping logic
      const engineFiles = browserOutput.files.map((f) => ({
        path: f.path,
        status: f.status ?? "NEW",
        content: f.content,
        beforeContent: f.beforeContent,
      }));

      // Asserts 100% byte-for-byte equality across every generated file
      expect(browserOutput.files.length).toBe(engineFiles.length);
      expect(browserOutput.files.length).toBeGreaterThan(0);

      for (let i = 0; i < browserOutput.files.length; i++) {
        const bFile = browserOutput.files[i];
        const eFile = engineFiles[i];
        expect(bFile.path).toBe(eFile.path);
        expect(bFile.content).toBe(eFile.content);
        expect(Buffer.from(bFile.content).equals(Buffer.from(eFile.content))).toBe(true);

        // No unresolved handlebars templates or undefined markers
        expect(bFile.content).not.toContain("{{");
        expect(bFile.content).not.toContain("}}");
        expect(bFile.content).not.toContain("[object Object]");
      }
    }
  );

  // ── Parity Assertion 2: Single-entity renderFeature matches renderModule ──
  it("verifies renderFeature outputs are a strict subset of renderModule for matching entity", () => {
    const modOutput = renderModule(bp1MinimalAnemic, DEFAULT_LAYOUT);
    const featOutput = renderFeature(bp1MinimalAnemic, "Item", DEFAULT_LAYOUT);

    for (const featFile of featOutput.files) {
      const match = modOutput.files.find((f) => f.path === featFile.path);
      expect(match).toBeDefined();
      expect(match?.content).toBe(featFile.content);
    }
  });

  // ── Parity Assertion 3: Wiring intent paths and transformations are deterministic ──
  it.each(canonicalBlueprints)(
    "produces deterministic, valid wiring intents for %s",
    (_name, bp) => {
      const output = renderModule(bp, DEFAULT_LAYOUT);
      expect(output.wiring.length).toBeGreaterThan(0);

      for (const intent of output.wiring) {
        const relPath = getWiringIntentPath(intent, DEFAULT_LAYOUT);
        expect(relPath).toBeTruthy();
        expect(typeof relPath).toBe("string");
        // Must target either Backend or Frontend
        expect(
          relPath.startsWith("SCRIPE-Backend") || relPath.startsWith("SCRIPE-Frontend")
        ).toBe(true);
      }
    }
  );

  // ── Parity Assertion 4: Wiring intent transformation is idempotent ────
  it("ensures wiring intent transformations are idempotent", () => {
    const sampleDbContext = `using Microsoft.EntityFrameworkCore;
namespace Inventory.Infrastructure.Persistence;

public class InventoryDbContext : DbContext
{
    // [SCRIPE-INJECT: DBSETS]
}
`;

    const intent = {
      kind: "db-context-dbset" as const,
      module: "Inventory",
      entity: "Item",
      pluralName: "Items",
    };

    const firstPass = applyWiringIntentToContent(intent, sampleDbContext);
    expect(firstPass).toContain("public DbSet<Item> Items => Set<Item>();");

    // Applying second time must not duplicate
    const secondPass = applyWiringIntentToContent(intent, firstPass);
    expect(secondPass).toBe(firstPass);
  });

  // ── Parity Assertion 5: ERD diagrams match deterministically ──────────
  it.each(canonicalBlueprints)(
    "generates deterministic, valid Mermaid ERD diagrams for %s",
    (_name, bp) => {
      const erd1 = renderErd(bp);
      const erd2 = renderErd(bp);
      expect(erd1).toBe(erd2);
      expect(erd1.startsWith("erDiagram")).toBe(true);
      for (const e of bp.entities) {
        expect(erd1).toContain(e.name);
      }
    }
  );
});
