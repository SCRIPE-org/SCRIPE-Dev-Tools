import { describe, it, expect } from "vitest";
import { renderModule } from "../src/renderers/render-module.js";
import { renderArtifact } from "../src/renderers/render-artifact.js";
import { getWiringIntentPath, applyWiringIntentToContent } from "../src/wiring-intents.js";
import { renderErd } from "../src/erd/render-erd.js";
import type { BlueprintV1 } from "../src/types.js";

// Helper to extract file content by partial path match
const findContent = (files: { path: string; content: string }[], pattern: string): string => {
  const file = files.find((f) => f.path.replace(/\\/g, "/").includes(pattern));
  return file?.content ?? "";
};

describe("Codegen Golden Test Suite — 6 Canonical Reference Blueprints", () => {

  it("renders an event contract without claiming transactional producer or consumer wiring", () => {
    const output = renderArtifact("event", {
      module: "Billing",
      name: "InvoiceIssued",
      properties: "InvoiceId:Guid,Version:int",
      dispatchMode: "OutboxAsync",
    });
    const event = findContent(output.files, "/Events/InvoiceIssuedEvent.cs");
    const handler = findContent(output.files, "/Events/InvoiceIssuedEventHandler.cs");
    expect(event).toContain("Domain event contract: InvoiceIssued. This artifact does not wire a producer or consumer.");
    expect(event).toContain("public sealed record InvoiceIssuedEvent(");
    expect(event).not.toContain("OutboxAsync");
    expect(handler).toContain("INotificationHandler<InvoiceIssuedEvent>");
    expect(handler).not.toContain("OutboxProcessor");
    expect(output.wiring).toHaveLength(0);
  });

  it("evolves the existing entity and configuration files instead of creating a parallel entity", () => {
    const entityContent = `public class Invoice\n{\n    private Invoice() { }\n    public Guid Id { get; private set; }\n}`;
    const configContent = `public sealed class InvoiceConfiguration\n{\n    public void Configure(EntityTypeBuilder<Invoice> builder)\n    {\n        builder.HasKey(e => e.Id);\n    }\n}`;
    const output = renderArtifact("evolve-entity", {
      module: "Billing",
      entity: "Invoice",
      properties: "Notes:string:max(500)",
      entityContent,
      configContent,
    });
    const entity = findContent(output.files, "/Entities/Invoice.cs");
    const configuration = findContent(output.files, "/Configurations/InvoiceConfiguration.cs");
    expect(entity).toContain("public string Notes { get; private set; } = string.Empty;");
    expect(configuration).toContain("builder.Property(e => e.Notes).HasMaxLength(500);");
    expect(output.files.some((file) => file.path.endsWith("Invoice.Evolved.cs"))).toBe(false);
  });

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

    expect(findContent(res.files, "InventoryMenuProvider.cs")).toContain('Route: "/inventory/items"');
    expect(findContent(res.files, "_modules/inventory/items/index.tsx")).toContain('createFileRoute("/_modules/inventory/items/")');

    // Backend Domain Entity
    const entityFile = findContent(res.files, "Domain/Entities/Item.cs");
    expect(entityFile).toBeTruthy();
    expect(entityFile).toContain("using System.ComponentModel.DataAnnotations;");
    expect(entityFile).toContain("public class Item : AuditableEntity");
    expect(entityFile).toContain("[Required]");
    expect(entityFile).toContain("public string Name { get; set; }");
    expect(entityFile).toContain("public string Sku { get; set; }");
    expect(entityFile).toContain("public int Quantity { get; set; }");

    // Backend Specification
    const specFile = findContent(res.files, "Domain/Specifications/ItemSearchSpec.cs");
    expect(specFile).toBeTruthy();
    expect(specFile).toContain("public sealed class ItemSearchSpec : Specification<Item>");

    // Pure renderer stays aligned with the CLI's ADR-011 migration ownership template.
    const dbContext = findContent(res.files, "Infrastructure/Persistence/InventoryDbContext.cs");
    expect(dbContext).toContain("protected override bool IncludeOutboxInMigrations => true;");

    // Backend EF Configuration
    const configFile = findContent(res.files, "Configurations/ItemConfiguration.cs");
    expect(configFile).toBeTruthy();
    expect(configFile).toContain("builder.HasIndex(e => e.Sku).IsUnique();");
    expect(configFile).not.toContain("DomainEvents");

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
    expect(entityFile).toContain("using System.ComponentModel.DataAnnotations;");
    expect(entityFile).toContain("public class Order : AggregateRoot");
    expect(entityFile).toContain("[Required]");
    expect(entityFile).toContain("public string OrderNumber { get; private set; } = string.Empty;");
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
              target: { module: "Identity", entity: "CustomerAccount" },
              kind: "ManyToOne",
            },
          ],
        },
      ],
    };

    const res = renderModule(bp);

    // Invoice entity has logical CustomerId only, NO physical CustomerAccount navigation
    const invoiceFile = findContent(res.files, "Domain/Entities/Invoice.cs");
    expect(invoiceFile).toBeTruthy();
    expect(invoiceFile).toContain("public Guid CustomerId { get; private set; }");
    expect(invoiceFile).not.toContain("public virtual CustomerAccount Customer");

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

  // ── Blueprint 6: Full Enterprise & Sub-Project F Features Enabled ──
  it("renders canonical Blueprint 6: Enterprise & Sub-Project F Features Enabled", () => {
    const bp: BlueprintV1 = {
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
            kanbanGroupField: "poNumber",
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

    const res = renderModule(bp);

    // 1 & 2 & 5: Entity has [GdprRetention], IConcurrencyAwareEntity, ITenantAwareEntity, IOwnerScopedEntity, [AuditRedacted]
    const poFile = findContent(res.files, "Domain/Entities/PurchaseOrder.cs");
    expect(poFile).toBeTruthy();
    expect(poFile).toContain("[GdprRetention(365, AnonymizePii = true)]");
    expect(poFile).toContain("IConcurrencyAwareEntity");
    expect(poFile).toContain("ITenantAwareEntity");
    expect(poFile).toContain("IOwnerScopedEntity");
    expect(poFile).toContain("[AuditRedacted]");
    expect(poFile).toContain("public void AdvanceRowVersion()");

    // EF Configuration includes RowVersion IsConcurrencyToken
    const poConfig = findContent(res.files, "Configurations/PurchaseOrderConfiguration.cs");
    expect(poConfig).toBeTruthy();
    expect(poConfig).toContain("builder.HasKey(e => e.Id);");
    expect(poConfig).toContain("builder.Ignore(e => e.DomainEvents);");
    expect(poConfig).toContain("builder.Property(e => e.RowVersion).IsConcurrencyToken();");

    // DbContext calls ApplyRowSecurityFilters
    const dbContext = findContent(res.files, "ProcurementDbContext.cs");
    expect(dbContext).toContain("ApplyRowSecurityFilters(modelBuilder);");

    // 3: CreateHandler uses ISequenceGenerator & IDistributedLock
    const createHandler = findContent(res.files, "Commands/CreatePurchaseOrderCommandHandler.cs");
    expect(createHandler).toContain("ISequenceGenerator");
    expect(createHandler).toContain("PO-{YYYY}-{0000}");
    expect(createHandler).toContain("IDistributedLock");
    expect(createHandler).toContain("TryAcquireAsync");

    // UpdateHandler checks RowVersion concurrency
    const updateHandler = findContent(res.files, "Commands/UpdatePurchaseOrderCommandHandler.cs");
    expect(updateHandler).toContain("ConcurrencyConflict");
    expect(updateHandler).toContain("TryAcquireAsync");

    // 4: OperationalUserOnly and RateLimiting are emitted; unsafe idempotency is never generated
    const controller = findContent(res.files, "PurchaseOrdersController.cs");
    expect(controller).not.toContain("[IdempotentEndpoint]");
    expect(controller).toContain("[OperationalUserOnly]");
    expect(controller).toContain('[EnableRateLimiting("mutation-api")]');
    expect(controller).toContain("request.RowVersion");

    // 6: PermissionProvider emits DefaultRoles
    const permProvider = findContent(res.files, "ProcurementPermissionProvider.cs");
    expect(permProvider).toContain('DefaultRoles: ["ProcurementViewer", "ProcurementManager"]');

    // 7, 8, 9, 10: Frontend ListView has column pinning, viewModes, formSurface, bulkOptions
    const feListView = findContent(res.files, "PurchaseOrderListView.tsx");
    expect(feListView).toContain('pin: "left"');
    expect(feListView).toContain('viewModes: ["Table", "Kanban", "CardGrid", "Calendar", "SplitPane"]');
    expect(feListView).toContain('defaultView: "Kanban"');
    expect(feListView).toContain('formSurface: "SlideOverDrawer"');
    expect(feListView).toContain("enableCsvExport: true");
    expect(feListView).toContain("enableCsvImport: true");
    expect(feListView).toContain("enablePdfPrint: true");

    // Locales use entityLocales
    const enLocale = findContent(res.files, "procurement.en.ts");
    expect(enLocale).toContain('title: "Purchase Orders"');
    const arLocale = findContent(res.files, "procurement.ar.ts");
    expect(arLocale).toContain('title: "أوامر الشراء"');
  });
});

it("emits IIdempotentCommand and ambient key resolution when durable idempotency is requested", () => {
  const out = renderModule({
    version: 1,
    module: { name: "Bookings" },
    entities: [{
      name: "Booking",
      properties: [{ name: "Name", type: "string", required: true }],
      security: { idempotent: true },
    }],
  });
  const cmds = findContent(out.files, "BookingCommands.cs");
  expect(cmds).toContain("IIdempotentCommand");
  expect(cmds).toContain("IdempotencyContext.ResolveAmbientKey");
});

describe("renderArtifact comprehensive generator coverage", () => {
  it("guards Host entity controllers by default and rejects explicit opt-out", () => {
    const bp: BlueprintV1 = {
      version: 1,
      module: { name: "Inventory", workspaceType: "Host" },
      entities: [{ name: "Item", properties: [{ name: "Name", type: "string" }] }],
    };
    expect(findContent(renderModule(bp).files, "ItemsController.cs")).toContain("[OperationalUserOnly]");
    bp.entities[0].security = { operationalUserOnly: false };
    expect(() => renderModule(bp)).toThrow(/Host.*operationalUserOnly/);
  });

  it("maps the Host blueprint to the operational User workspace", () => {
    const out = renderModule({
      version: 1,
      module: { name: "Inventory", workspaceType: "Host" },
      entities: [],
    });
    expect(findContent(out.files, "InventoryMenuProvider.cs")).toContain("Type: WorkspaceType.User,");
  });

  it("preserves the requested operational guard and refuses unknown guards", () => {
    const args = { module: "Orders", entity: "Order" };
    const out = renderArtifact("controller", { ...args, operationalUserOnly: true });
    expect(out.files[0].content).toContain("[OperationalUserOnly]");
    expect(renderArtifact("controller", args).files[0].content).not.toContain("[OperationalUserOnly]");
    expect(() => renderArtifact("controller", { ...args, unknownOnly: true })).toThrow(/guard/);
  });

  it("renders middleware with Order constant and default wiring intent", () => {
    const out = renderArtifact("middleware", { name: "AuditCorrelation", order: "AfterAuth" });
    expect(out.files[0].content).toContain("public const int Order = 200;");
    expect(out.wiring).toEqual([{ kind: "program-middleware", name: "AuditCorrelation", order: "AfterAuth" }]);
  });

  it("renders mapper with ToResponse, ToListResponse, ToEntity, and UpdateEntity mapping all properties", () => {
    const out = renderArtifact("mapper", {
      module: "Billing",
      entity: "Invoice",
      properties: "InvoiceNumber:string:required,Amount:decimal:required",
    });
    const code = out.files[0].content;
    expect(code).toContain("public static InvoiceResponse ToResponse(Invoice entity)");
    expect(code).toContain("public static InvoiceListResponse ToListResponse(Invoice entity)");
    expect(code).toContain("public static Invoice ToEntity(CreateInvoiceRequest request)");
    expect(code).toContain("public static void UpdateEntity(Invoice entity, UpdateInvoiceRequest request)");
    expect(code).toContain("InvoiceNumber = request.InvoiceNumber");
    expect(code).toContain("entity.Amount = request.Amount;");
  });

  it("renders seeder with entity instantiation, property initializers, and runtime environment guard", () => {
    const out = renderArtifact("seeder", {
      module: "Billing",
      entity: "Invoice",
      properties: "Title:string:required,Total:decimal:required",
      environment: "Staging",
      count: "3",
    });
    const code = out.files[0].content;
    expect(code).toContain('if (!string.Equals(environmentName, "Staging", StringComparison.OrdinalIgnoreCase))');
    expect(code).toContain("var item = new Invoice");
    expect(code).toContain('Title = $"Sample Title {i}"');
    expect(code).toContain("Total = 100.00m * i");
  });

  it("renders state-machine and state-machine tests with transition validation", () => {
    const out = renderArtifact("state-machine", {
      module: "Orders",
      entity: "Order",
      spec: "Status:Submit=Draft~Submitted/Approve=Submitted~Approved",
      properties: "Status:enum(Draft,Submitted,Approved)",
    });
    expect(out.files.some((f) => f.path.endsWith("OrderStatusStateMachine.cs"))).toBe(true);
    expect(out.files.some((f) => f.path.endsWith("OrderStatusStateMachineTests.cs"))).toBe(true);
    const testCode = out.files.find((f) => f.path.endsWith("OrderStatusStateMachineTests.cs"))!.content;
    expect(testCode).toContain("CanApply_Submit_OnlyFromDeclaredStates");
    expect(testCode).toContain("CanApply_Approve_OnlyFromDeclaredStates");
  });

  it("renders component differentiating view vs comp and rendering property rows", () => {
    const viewOut = renderArtifact("component", {
      module: "Orders",
      name: "OrderOverview",
      type: "view",
      properties: "OrderNumber:string,TotalAmount:decimal",
    });
    const compOut = renderArtifact("component", {
      module: "Orders",
      name: "OrderSummary",
      type: "comp",
      properties: "OrderNumber:string,TotalAmount:decimal",
    });
    expect(viewOut.files[0].path).toContain("/views/OrderOverview.tsx");
    expect(viewOut.files[0].content).toContain('data-component-type="view"');
    expect(viewOut.files[0].content).toContain("OrderNumber");
    expect(compOut.files[0].path).toContain("/components/OrderSummary.tsx");
    expect(compOut.files[0].content).toContain('data-component-type="comp"');
    expect(compOut.files[0].content).toContain("TotalAmount");
  });

  it("renders meaningful arrange/act/assert unit and integration test artifacts", () => {
    const unitOut = renderArtifact("test", { module: "Orders", entity: "Order", type: "unit" });
    const intOut = renderArtifact("test", { module: "Orders", entity: "Order", type: "integration" });
    expect(unitOut.files[0].content).toContain("AddAsync_WhenValidEntity_PersistsViaRepository");
    expect(intOut.files[0].content).toContain("GetOrderByIdQueryHandler_WhenEntityMissing_ReturnsNotFoundFailure");
  });

  it("renders Create and Update Command Validators with FluentValidation rules and checks min/max/pattern", () => {
    const bp: BlueprintV1 = {
      version: 1,
      module: { name: "Billing" },
      entities: [
        {
          name: "Invoice",
          properties: [
            { name: "Title", type: "string", required: true, minLength: 3, maxLength: 200, pattern: "^[A-Z]{3}-\\d+$" },
            { name: "Amount", type: "decimal", required: true, min: 1, max: 10000 },
            { name: "Notes", type: "string", required: false, maxLength: 500 },
          ],
        },
      ],
    };

    const res = renderModule(bp);
    const createVal = findContent(res.files, "CreateInvoiceCommandValidator.cs");
    const updateVal = findContent(res.files, "UpdateInvoiceCommandValidator.cs");

    expect(createVal).toBeTruthy();
    expect(createVal).toContain("public sealed class CreateInvoiceCommandValidator : AbstractValidator<CreateInvoiceCommand>");
    expect(createVal).toContain("RuleFor(v => v.Title)");
    expect(createVal).toContain(".MinimumLength(3)");
    expect(createVal).toContain(".MaximumLength(200)");
    expect(createVal).toContain('.Matches(@"^[A-Z]{3}-\\d+$")');
    expect(createVal).toContain("RuleFor(v => v.Amount)");
    expect(createVal).toContain(".GreaterThanOrEqualTo(1)");
    expect(createVal).toContain(".LessThanOrEqualTo(10000)");
    expect(createVal).toContain("When(v => !string.IsNullOrEmpty(v.Notes)");

    expect(updateVal).toBeTruthy();
    expect(updateVal).toContain("public sealed class UpdateInvoiceCommandValidator : AbstractValidator<UpdateInvoiceCommand>");
    expect(updateVal).toContain("RuleFor(v => v.Id)");
    expect(updateVal).toContain(".NotEmpty().WithMessage(\"Id is required\")");
    expect(updateVal).toContain("RuleFor(v => v.Title)");
  });

  it("renders [Flags] bitwise enums with None = 0 and powers of 2", () => {
    const bp: BlueprintV1 = {
      version: 1,
      module: { name: "Identity" },
      entities: [
        {
          name: "User",
          properties: [
            {
              name: "Providers",
              type: "enum",
              isFlags: true,
              enumValues: ["Local", "Google", "Facebook", "Apple"],
            },
            {
              name: "Status",
              type: "enum",
              isFlags: false,
              enumValues: ["Pending", "Active", "Suspended"],
            },
          ],
        },
      ],
    };

    const res = renderModule(bp);
    const providersEnum = findContent(res.files, "Enums/UserProviders.cs");
    const statusEnum = findContent(res.files, "Enums/UserStatus.cs");

    expect(providersEnum).toContain("[Flags]");
    expect(providersEnum).toContain("None = 0,");
    expect(providersEnum).toContain("Local = 1,");
    expect(providersEnum).toContain("Google = 2,");
    expect(providersEnum).toContain("Facebook = 4,");
    expect(providersEnum).toContain("Apple = 8");

    expect(statusEnum).not.toContain("[Flags]");
    expect(statusEnum).toContain("Pending = 0,");
    expect(statusEnum).toContain("Active = 1,");
    expect(statusEnum).toContain("Suspended = 2");
  });

  it("renders frontend sub-module locales for each entity", () => {
    const bp: BlueprintV1 = {
      version: 1,
      module: { name: "Billing" },
      entities: [
        {
          name: "Invoice",
          properties: [
            { name: "Title", type: "string", required: true },
            { name: "Amount", type: "decimal", required: true },
          ],
        },
      ],
    };

    const res = renderModule(bp);
    const enFile = findContent(res.files, "invoice/locales/invoice.en.ts");
    const arFile = findContent(res.files, "invoice/locales/invoice.ar.ts");
    const idxFile = findContent(res.files, "invoice/locales/index.ts");

    expect(enFile).toBeTruthy();
    expect(enFile).toContain('title: "Invoices"');
    expect(enFile).toContain('Title: "Title"');
    expect(arFile).toBeTruthy();
    expect(arFile).toContain('title: "Invoices"');
    expect(idxFile).toBeTruthy();
    expect(idxFile).toContain('export { en } from "./invoice.en";');
    expect(idxFile).toContain('export { ar } from "./invoice.ar";');
  });

  it("evolves anemic entity without private parameterless constructor correctly", () => {
    const anemicEntityContent = `namespace CatalogPricing.Domain.Entities;\n\npublic class CatalogItem : AuditableEntity<Guid>\n{\n    public Guid? TenantId { get; set; }\n    public string Name { get; set; } = null!;\n    public string Code { get; set; } = null!;\n}\n`;
    const configContent = `namespace CatalogPricing.Infrastructure.Persistence.Configurations;\n\npublic class CatalogItemConfiguration : IEntityTypeConfiguration<CatalogItem>\n{\n    public void Configure(EntityTypeBuilder<CatalogItem> builder)\n    {\n        builder.HasKey(e => e.Id);\n        builder.Property(e => e.Name).IsRequired().HasMaxLength(200);\n    }\n}\n`;

    const output = renderArtifact("evolve-entity", {
      module: "CatalogPricing",
      entity: "CatalogItem",
      properties: "Sku:string:required:max(50),UnitPrice:decimal:min(0)",
      entityContent: anemicEntityContent,
      configContent,
    });

    const entity = findContent(output.files, "CatalogItem.cs");
    const config = findContent(output.files, "CatalogItemConfiguration.cs");

    expect(entity).toBeTruthy();
    expect(entity).toContain("public string Sku { get; set; } = string.Empty;");
    expect(entity).toContain("public decimal UnitPrice { get; set; }");
    expect(config).toBeTruthy();
    expect(config).toContain("builder.Property(e => e.Sku).IsRequired().HasMaxLength(50);");
  });

  it("wires middleware into MiddlewarePipeline.cs rather than Program.cs", () => {
    const intent = { kind: "program-middleware" as const, name: "TenantValidation", order: "BeforeAuth" as const };
    const targetPath = getWiringIntentPath(intent);
    expect(targetPath).toBe("SCRIPE-Backend/src/Host/API/Extensions/MiddlewarePipeline.cs");

    const samplePipeline = `public static void ConfigureMiddlewarePipeline(this WebApplication app, IConfiguration configuration)\n{\n        app.UseForwardedHeadersConfiguration();\n        app.UseAuthentication();\n        app.UseAuthorization();\n        app.MapControllers();\n}\n`;
    const wired = applyWiringIntentToContent(intent, samplePipeline);
    expect(wired).toContain("app.UseMiddleware<API.Middleware.TenantValidationMiddleware>();");
    expect(wired).toContain("app.UseMiddleware<API.Middleware.TenantValidationMiddleware>();\n        app.UseAuthentication();");
  });

  it("generates single-sided Range attributes with double.MaxValue and int.MaxValue", () => {
    const bp: BlueprintV1 = {
      $schema: "https://scripe.dev/schemas/blueprint.v1.json",
      version: 1,
      module: { name: "Store", stack: "full" },
      entities: [
        {
          name: "Product",
          paradigm: "ddd",
          properties: [
            { name: "Price", type: "decimal", required: true, min: 0 },
            { name: "MinAge", type: "int", required: true, min: 18 },
            { name: "MaxScore", type: "int", required: true, max: 100 },
          ],
        },
      ],
    };

    const out = renderModule(bp);
    const entityCode = findContent(out.files, "Product.cs");
    expect(entityCode).toContain("[Range(0, double.MaxValue)]");
    expect(entityCode).toContain("[Range(18, int.MaxValue)]");
    expect(entityCode).toContain("[Range(int.MinValue, 100)]");
  });
});

