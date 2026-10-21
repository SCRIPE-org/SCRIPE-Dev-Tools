import { describe, it, expect } from "vitest";
import { renderModule } from "../src/renderers/render-module.js";
import { renderErd } from "../src/erd/render-erd.js";
import type { BlueprintV1 } from "../src/types.js";

describe("Codegen Golden Test Suite — 6 Canonical Reference Blueprints", () => {
  // Helper to extract file content by partial path match
  const findContent = (files: { path: string; content: string }[], pattern: string): string => {
    const file = files.find((f) => f.path.replace(/\\/g, "/").includes(pattern));
    return file?.content ?? "";
  };

  // ── Blueprint 1: Simple Anemic CRUD Entity ─────────────────────────
  it("renders canonical Blueprint 1: Simple Anemic CRUD Entity", () => {
    const bp: BlueprintV1 = {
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

    const res = renderModule(bp);

    // Backend Domain Entity
    const entityFile = findContent(res.files, "Domain/Entities/Item.cs");
    expect(entityFile).toBeTruthy();
    expect(entityFile).toContain("public class Item : AuditableEntity");
    expect(entityFile).toContain("public string Name { get; set; }");
    expect(entityFile).toContain("public string Sku { get; set; }");
    expect(entityFile).toContain("public int Quantity { get; set; }");

    // Backend Specification
    const specFile = findContent(res.files, "Domain/Specifications/ItemSearchSpec.cs");
    expect(specFile).toBeTruthy();
    expect(specFile).toContain("public sealed class ItemSearchSpec : Specification<Item>");

    // Backend EF Configuration
    const configFile = findContent(res.files, "Configurations/ItemConfiguration.cs");
    expect(configFile).toBeTruthy();
    expect(configFile).toContain("builder.HasIndex(e => e.Sku).IsUnique();");

    // Frontend Entity
    const feEntity = findContent(res.files, "domain/entities/Item.ts");
    expect(feEntity).toBeTruthy();
    expect(feEntity).toContain("export class Item");
    expect(feEntity).toContain("get name()");
    expect(feEntity).toContain("get sku()");
  });

  // ── Blueprint 2: DDD AggregateRoot with State Machine ───────────────
  it("renders canonical Blueprint 2: DDD AggregateRoot with State Machine & Events", () => {
    const bp: BlueprintV1 = {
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

    const res = renderModule(bp);

    const entityFile = findContent(res.files, "Domain/Entities/Order.cs");
    expect(entityFile).toBeTruthy();
    expect(entityFile).toContain("public class Order : AggregateRoot");
    expect(entityFile).toContain("public OrderStatus Status { get; private set; }");
    expect(entityFile).toContain("public void Submit()");
    expect(entityFile).toContain("public void Pay()");
    expect(entityFile).toContain("public void Cancel()");

    // Check Enums
    const enumFile = findContent(res.files, "Domain/Enums/OrderStatus.cs");
    expect(enumFile).toBeTruthy();
    expect(enumFile).toContain("public enum OrderStatus");
    expect(enumFile).toContain("Draft = 0");
    expect(enumFile).toContain("Submitted = 1");
    expect(enumFile).toContain("Paid = 2");
    expect(enumFile).toContain("Cancelled = 3");
  });

  // ── Blueprint 3: Intra-Module Relationships (OneToMany / ManyToOne) ─
  it("renders canonical Blueprint 3: Intra-Module Relationships", () => {
    const bp: BlueprintV1 = {
      version: 1,
      module: { name: "Helpdesk" },
      entities: [
        {
          name: "Ticket",
          properties: [
            { name: "Title", type: "string", required: true },
          ],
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
          properties: [
            { name: "Name", type: "string", required: true },
          ],
        },
      ],
    };

    const res = renderModule(bp);

    // Ticket entity has DepartmentId FK and navigation
    const ticketFile = findContent(res.files, "Domain/Entities/Ticket.cs");
    expect(ticketFile).toBeTruthy();
    expect(ticketFile).toContain("public Guid DepartmentId { get; private set; }");
    expect(ticketFile).toContain("public virtual Department DepartmentNavigation { get; private set; }");

    // EF Configuration contains physical Foreign Key
    const ticketConfig = findContent(res.files, "Configurations/TicketConfiguration.cs");
    expect(ticketConfig).toBeTruthy();
    expect(ticketConfig).toContain(".HasForeignKey(e => e.DepartmentId)");
    expect(ticketConfig).toContain(".OnDelete(DeleteBehavior.Cascade)");
  });

  // ── Blueprint 4: Cross-Module Relationship (Logical Guid Only) ──────
  it("renders canonical Blueprint 4: Cross-Module Relation with zero physical FK", () => {
    const bp: BlueprintV1 = {
      version: 1,
      module: { name: "Billing" },
      entities: [
        {
          name: "Invoice",
          properties: [
            { name: "Amount", type: "decimal", required: true },
          ],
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

    const res = renderModule(bp);

    // Invoice entity has logical CustomerId only, NO physical User navigation
    const invoiceFile = findContent(res.files, "Domain/Entities/Invoice.cs");
    expect(invoiceFile).toBeTruthy();
    expect(invoiceFile).toContain("public Guid CustomerId { get; private set; }");
    expect(invoiceFile).not.toContain("public virtual User Customer");

    // EF Configuration does NOT configure cross-module .HasForeignKey
    const invoiceConfig = findContent(res.files, "Configurations/InvoiceConfiguration.cs");
    expect(invoiceConfig).toBeTruthy();
    expect(invoiceConfig).not.toContain(".HasForeignKey(e => e.CustomerId)");
  });

  // ── Blueprint 5: ManyToMany Normalized Join Entity ─────────────────
  it("renders canonical Blueprint 5: ManyToMany Normalized Join Entity", () => {
    const bp: BlueprintV1 = {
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

    const res = renderModule(bp);

    const joinConfig = findContent(res.files, "Configurations/StudentCourseConfiguration.cs");
    expect(joinConfig).toBeTruthy();
    expect(joinConfig).toContain(".HasForeignKey(e => e.StudentId)");
    expect(joinConfig).toContain(".HasForeignKey(e => e.CourseId)");

    // ERD includes join relations
    const erd = renderErd(bp);
    expect(erd).toContain("Student ||--o{ StudentCourse");
    expect(erd).toContain("Course ||--o{ StudentCourse");
  });

  // ── Blueprint 6: Full Enterprise Features Enabled ──────────────────
  it("renders canonical Blueprint 6: Enterprise Features Enabled", () => {
    const bp: BlueprintV1 = {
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

    const res = renderModule(bp);

    // Entity inherits from AggregateRoot
    const poFile = findContent(res.files, "Domain/Entities/PurchaseOrder.cs");
    expect(poFile).toBeTruthy();
    expect(poFile).toContain("public class PurchaseOrder : AggregateRoot");

    // EF Configuration includes Key and ignores DomainEvents
    const poConfig = findContent(res.files, "Configurations/PurchaseOrderConfiguration.cs");
    expect(poConfig).toBeTruthy();
    expect(poConfig).toContain("builder.HasKey(e => e.Id);");
    expect(poConfig).toContain("builder.Ignore(e => e.DomainEvents);");

    // Commands implement IInvalidatesCache
    const createCmd = findContent(res.files, "Commands/PurchaseOrderCommands.cs");
    expect(createCmd).toBeTruthy();
    expect(createCmd).toContain("IInvalidatesCache");
  });
});
