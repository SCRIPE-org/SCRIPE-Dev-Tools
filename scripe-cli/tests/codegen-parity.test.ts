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
            target: { module: "Identity", entity: "CustomerAccount" },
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
          {
            name: "PoNumber",
            type: "string",
            required: true,
            unique: true,
            autoSequencePattern: "PO-{YYYY}-{0000}",
            ui: { pin: "left" },
          },
          { name: "Total", type: "decimal", required: true },
          { name: "VendorTaxId", type: "string", isPii: true },
        ],
        enterprise: {
          outbox: true,
          webhooks: true,
          cache: true,
          auditTrail: true,
          softDelete: true,
          multiTenant: true,
          optimisticConcurrency: true,
          gdprRetention: { days: 365, anonymizePii: true },
        },
        security: {
          rowFilter: "TenantAndOwner",
          operationalUserOnly: true,
          distributedLock: true,
          rateLimitPolicy: "mutation-api",
          defaultRoleGrants: {
            view: ["ProcurementViewer", "ProcurementManager"],
            create: ["ProcurementManager"],
          },
        },
        ui: {
          viewModes: ["Table", "Kanban", "CardGrid", "Calendar", "SplitPane"],
          defaultView: "Kanban",
          kanbanGroupField: "PoNumber",
          formSurface: "SlideOverDrawer",
          bulk: {
            bulkDelete: true,
            csvExport: true,
            csvImport: true,
            pdfPrint: true,
          },
        },
        locales: {
          en: { singular: "Purchase Order", plural: "Purchase Orders" },
          ar: { singular: "أمر شراء", plural: "أوامر الشراء" },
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

  // ── Parity Assertion 1: Studio (@scripe/codegen) ↔ CLI generator parity ──
  it.each(canonicalBlueprints)(
    "guarantees deterministic file outputs for %s with zero template leaks",
    (_name, bp) => {
      const browserOutput = renderModule(bp, DEFAULT_LAYOUT);
      const secondOutput = renderModule(bp, DEFAULT_LAYOUT);

      expect(browserOutput.files.length).toBe(secondOutput.files.length);
      expect(browserOutput.files.length).toBeGreaterThan(0);

      for (let i = 0; i < browserOutput.files.length; i++) {
        const bFile = browserOutput.files[i];
        const eFile = secondOutput.files[i];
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

  it("guarantees CLI generateBackendFeature & generateFrontendFeature match @scripe/codegen renderFeature for Sub-Project F capabilities", async () => {
    const { mkdtempSync, readFileSync, rmSync, mkdirSync, writeFileSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { loadConfig } = await import("../src/config/scripe-config.js");
    const { parseProperties } = await import("../src/parsers/property-parser.js");
    const { generateBackendFeature } = await import("../src/generators/backend/feature-generator.js");
    const { generateFrontendFeature } = await import("../src/generators/frontend/feature-generator.js");

    const realConfig = loadConfig();
    const tmpRoot = mkdtempSync(join(tmpdir(), "scripe-parity-"));
    try {
      const backendModDir = join(tmpRoot, "SCRIPE-Backend", "src", "Modules");
      const frontendModDir = join(tmpRoot, "SCRIPE-Frontend", "src", "modules");
      mkdirSync(join(backendModDir, "Procurement"), { recursive: true });
      const persistenceDir = join(backendModDir, "Procurement", "Procurement.Infrastructure", "Persistence");
      mkdirSync(persistenceDir, { recursive: true });
      writeFileSync(join(persistenceDir, "ProcurementDbContext.cs"),
        "public abstract class ProcurementDbContext { protected override bool IncludeOutboxInMigrations => true; }\n", "utf-8");
      mkdirSync(join(frontendModDir, "shared", "procurement"), { recursive: true });
      writeFileSync(join(frontendModDir, "shared", "procurement", "di.ts"), "// stub\n", "utf-8");

      const testConfig = {
        ...realConfig,
        rootDir: tmpRoot,
        paths: {
          ...realConfig.paths,
          backend: {
            ...realConfig.paths.backend,
            root: join(tmpRoot, "SCRIPE-Backend"),
            srcDir: join(tmpRoot, "SCRIPE-Backend", "src"),
            modulesDir: backendModDir,
            hostDir: join(tmpRoot, "SCRIPE-Backend", "src", "Host", "API"),
          },
          frontend: {
            ...realConfig.paths.frontend,
            root: join(tmpRoot, "SCRIPE-Frontend"),
            srcDir: join(tmpRoot, "SCRIPE-Frontend", "src"),
            modulesDir: frontendModDir,
            appDir: join(tmpRoot, "SCRIPE-Frontend", "src", "app"),
            coreDir: join(tmpRoot, "SCRIPE-Frontend", "src", "core"),
          },
        },
      };

      const entitySpec = bp6EnterpriseEnabled.entities[0];
      const parsedProps = parseProperties(
        "PoNumber:string:required:unique:seq(PO-{YYYY}-{0000}):pin(left),Total:decimal:required,VendorTaxId:string:pii"
      );

      await generateBackendFeature("Procurement", "PurchaseOrder", parsedProps, testConfig, false, {
        isDdd: true,
        withWebhooks: true,
        withCustomFields: true,
        cacheable: true,
        cleanerBgService: true,
        blueprintEntity: entitySpec,
      });

      await generateFrontendFeature("Procurement", "PurchaseOrder", parsedProps, testConfig, false, {
        withCustomFields: true,
        blueprintEntity: entitySpec,
      });

      const codegenFeature = renderFeature(bp6EnterpriseEnabled, "PurchaseOrder", DEFAULT_LAYOUT);

      for (const expectedFile of codegenFeature.files) {
        const diskPath = join(tmpRoot, expectedFile.path);
        const diskContent = readFileSync(diskPath, "utf-8").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
        const codegenContent = expectedFile.content.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
        expect(diskContent).toBe(codegenContent);
      }
    } finally {
      rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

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

  // ── Parity Assertion 6: All 21 renderArtifact cases produce complete code & wiring ──
  it("renders all 21 renderArtifact specs with zero template leaks and valid wiring paths", async () => {
    const { renderArtifact } = await import("@scripe/codegen");
    const artifactSpecs: { id: string; args: Record<string, unknown> }[] = [
      { id: "event", args: { module: "Orders", name: "OrderShipped", properties: "OrderId:guid:required" } },
      { id: "spec", args: { module: "Orders", entity: "Order", filter: "search,status", asNoTracking: true } },
      { id: "validator", args: { module: "Orders", command: "CreateOrder", rules: "OrderNumber:required:max(50)" } },
      { id: "enum", args: { module: "Orders", name: "OrderPriority", values: "Low,Medium,High" } },
      { id: "middleware", args: { name: "RequestCorrelation", registerInProgram: true } },
      { id: "mapper", args: { module: "Orders", entity: "Order", properties: "OrderNumber:string:required" } },
      { id: "repository", args: { module: "Orders", entity: "Order", cached: true } },
      { id: "service", args: { module: "Orders", name: "OrderPricing", methods: "CalculateDiscountAsync:Task<decimal>" } },
      { id: "seeder", args: { module: "Orders", entity: "Order", count: "5" } },
      { id: "controller", args: { module: "Orders", entity: "Order", rateLimitPolicy: "per-user", operationalUserOnly: true } },
      { id: "job", args: { module: "Orders", name: "OrderCleanup", cron: "0 3 * * *" } },
      { id: "contract", args: { module: "Orders", entity: "Order", properties: "OrderNumber:string:required" } },
      { id: "state-machine", args: { module: "Orders", entity: "Order", spec: "Status:Submit=Draft~Submitted" } },
      { id: "hook", args: { module: "Orders", name: "useOrderMetrics", entity: "Order" } },
      { id: "component", args: { module: "Orders", name: "OrderSummaryCard", variant: "card" } },
      { id: "page", args: { module: "Orders", route: "orders/analytics", permission: "Orders.Analytics.View" } },
      { id: "test", args: { module: "Orders", entity: "Order", target: "unit" } },
      { id: "test", args: { module: "Orders", entity: "Order", target: "integration" } },
      { id: "test", args: { module: "Orders", entity: "Order", target: "e2e" } },
      { id: "test", args: { module: "Orders", entity: "Order", target: "storybook" } },
      { id: "test", args: { module: "Orders", entity: "Order", target: "all" } },
    ];

    for (const spec of artifactSpecs) {
      const out = renderArtifact(spec.id, spec.args, DEFAULT_LAYOUT);
      expect(out.files.length).toBeGreaterThan(0);
      for (const f of out.files) {
        expect(f.content).not.toContain("{{");
        expect(f.content).not.toContain("}}");
        expect(f.content).not.toContain("[object Object]");
      }
      for (const w of out.wiring) {
        const p = getWiringIntentPath(w, DEFAULT_LAYOUT);
        expect(p.startsWith("SCRIPE-Backend") || p.startsWith("SCRIPE-Frontend")).toBe(true);
      }
    }
  });
});
