/** Phase 11 — new generators, catalog and evolve-entity. */
import { describe, it, expect } from "vitest";
import { parseProperties } from "../src/parsers/property-parser.js";
import { parseStateMachine } from "../src/utils/state-machine.js";
import { beginCapture, emitFile, endCapture, isCapturing } from "../src/utils/emit.js";
import {
  GENERATOR_CATALOG, evolveEntitySource, renderContract, renderE2eSpec, renderStateMachine,
  renderStateMachineTests, renderStorybook, renderZodSchema, renderZustandStore,
} from "../src/commands/codegen-advanced.js";

describe("generator catalog", () => {
  it("lists 27 uniquely-identified generators with required fields declared", () => {
    expect(GENERATOR_CATALOG).toHaveLength(27);
    expect(new Set(GENERATOR_CATALOG.map((g) => g.id)).size).toBe(27);
    for (const id of ["zod-schema", "zustand-store", "contract", "state-machine", "storybook", "e2e-spec", "evolve-entity", "cqrs"]) {
      expect(GENERATOR_CATALOG.some((g) => g.id === id)).toBe(true);
    }
    for (const g of GENERATOR_CATALOG) {
      expect(g.fields.length).toBeGreaterThan(0);
      expect(["files", "dry-run"]).toContain(g.preview);
    }
    const event = GENERATOR_CATALOG.find((g) => g.id === "event");
    expect(event?.description).toContain("Producer transaction");
    expect(event?.description).toContain("consequential consumer Inbox dedup are module-owned");
    expect(event?.description).toContain("docs/shared-foundations-generation.md");
    expect(event?.fields.some((field) => field.name === "dispatchMode")).toBe(false);
  });
});

describe("renderers", () => {
  const props = parseProperties("Title:string:required:max(200),Email:string:required:format(email),Total:decimal:required:min(0),Secret:string:hideform,Ro:string:readonly");

  it("zod schema honors validation, showInForm and readOnly", () => {
    const out = renderZodSchema("Invoice", props);
    expect(out).toContain("title: z.string().max(200)");
    expect(out).toContain(".email()");
    expect(out).toContain("total: z.number().min(0)");
    expect(out).not.toContain("secret:");
    expect(out).not.toContain("ro:");
    expect(out).toContain("updateInvoiceSchema = createInvoiceSchema.extend");
  });

  it("zustand store exports a typed hook", () => {
    const out = renderZustandStore("Invoice");
    expect(out).toContain("export const useInvoiceStore = create<InvoiceStoreState>()");
    expect(out).not.toMatch(/TODO|NotImplemented/);
  });

  it("contract is an interface + summary record", () => {
    const out = renderContract("Billing", "Customer");
    expect(out).toContain("public interface ICustomerContract");
    expect(out).toContain("public sealed record CustomerSummary(");
  });

  it("state machine renders transitions for every from-state and tests for each action", () => {
    const sm = parseStateMachine("Status:Send=Draft~Sent/MarkPaid=Sent|Overdue~Paid");
    const code = renderStateMachine("Billing", "Invoice", sm);
    expect(code).toContain("[(InvoiceStatus.Draft, \"Send\")] = InvoiceStatus.Sent");
    expect(code).toContain("[(InvoiceStatus.Overdue, \"MarkPaid\")] = InvoiceStatus.Paid");
    const tests = renderStateMachineTests("Billing", "Invoice", sm);
    expect(tests).toContain("CanApply_Send_OnlyFromDeclaredStates");
    expect(tests).toContain("CanApply_MarkPaid_OnlyFromDeclaredStates");
    expect(tests).toContain("using AstraFlow.Assertions;");
    expect(tests).not.toContain("AwesomeAssertions");
  });

  it("storybook and e2e specs are importable/typed", () => {
    expect(renderStorybook("StatsCard")).toContain('import { StatsCard } from "./StatsCard"');
    const e2e = renderE2eSpec("Invoice", "billing/invoice");
    expect(e2e).toContain('page.goto("/billing/invoice")');
    expect(e2e).toContain("Invoices CRUD");
  });
});

describe("evolve-entity", () => {
  const entity = `public class Invoice : AggregateRoot<Guid>
{
    public string Number { get; private set; } = string.Empty;

    // Private parameterless constructor for EF Core materialization
    private Invoice() { }
}
`;
  const config = `public class InvoiceConfiguration : IEntityTypeConfiguration<Invoice>
{
    public void Configure(EntityTypeBuilder<Invoice> builder)
    {
        builder.HasKey(e => e.Id);
    }
}
`;

  it("adds only new properties to the entity and configuration", () => {
    const props = parseProperties("Number:string:required,Notes:string:max(500),Code:string:required:unique,Total:decimal:required:precision(12):scale(4)");
    const r = evolveEntitySource(entity, config, "Invoice", props);
    expect(r.added).toEqual(["Notes", "Code", "Total"]);
    expect(r.entity.match(/public string Number/g)).toHaveLength(1);
    expect(r.entity).toContain("public string Notes { get; private set; } = string.Empty;");
    expect(r.entity).toContain("public decimal Total { get; private set; }");
    expect(r.entity.indexOf("Notes")).toBeLessThan(r.entity.indexOf("private Invoice()"));
    expect(r.config).toContain("builder.Property(e => e.Notes).HasMaxLength(500);");
    expect(r.config).toContain("builder.HasIndex(e => e.Code).IsUnique();");
    expect(r.config).toContain(".HasPrecision(12, 4)");
    expect(r.config.trim().endsWith("}")).toBe(true);
  });

  it("is idempotent when everything already exists", () => {
    const r = evolveEntitySource(entity, config, "Invoice", parseProperties("Number:string:required"));
    expect(r.added).toEqual([]);
    expect(r.entity).toBe(entity);
  });

  it("fails clearly when the entity has no private constructor", () => {
    expect(() => evolveEntitySource("public class X {}", config, "Invoice", parseProperties("A:string"))).toThrow(/private Invoice\(\) constructor/);
  });
});

describe("capture mode", () => {
  it("collects files instead of writing and last write wins", () => {
    beginCapture();
    expect(isCapturing()).toBe(true);
    emitFile("/nonexistent/dir/a.cs", "one");
    emitFile("/nonexistent/dir/a.cs", "two");
    emitFile("/nonexistent/dir/b.cs", "b");
    const files = endCapture();
    expect(isCapturing()).toBe(false);
    expect(files).toEqual([{ path: "/nonexistent/dir/a.cs", content: "two" }, { path: "/nonexistent/dir/b.cs", content: "b" }]);
  });
});
