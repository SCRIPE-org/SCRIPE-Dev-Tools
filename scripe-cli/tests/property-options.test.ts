/**
 * Phase 9 — PropertyBuilder 2.0 options, state machines and entity options
 * must flow DSL → parser → templates.
 */
import { describe, it, expect } from "vitest";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { parseProperties } from "../src/parsers/property-parser.js";
import { renderTemplate } from "../src/utils/template-engine.js";
import { createNamingContext } from "../src/utils/naming.js";
import {
  parseStateMachine, formatStateMachine, validateStateMachine, renderStateMachineCsharp,
} from "../src/utils/state-machine.js";
import { validateBlueprint, entityToFeatureOptions } from "../src/utils/blueprint.js";

const templatesDir = join(dirname(fileURLToPath(import.meta.url)), "..", "templates");
const moduleNaming = createNamingContext("Billing");
const entityNaming = createNamingContext("Invoice");

function ctx(dsl: string, extra: Record<string, unknown> = {}) {
  const properties = parseProperties(dsl).map((p) => ({
    ...p,
    camelName: p.name.charAt(0).toLowerCase() + p.name.slice(1),
    csharpType: p.isEnum ? `Invoice${p.name}` : p.csharpType,
    isPhysicalFk: p.isForeignKey && p.relationshipType !== "cross-module-guid",
    precisionValue: p.precision ?? 18,
    scaleValue: p.scale ?? 2,
    maxLengthValue: p.csharpType.startsWith("string") ? p.constraints.find((c) => c.type === "max")?.value : undefined,
  }));
  return {
    module: moduleNaming, entity: entityNaming, properties, listProperties: properties,
    searchProperties: properties.filter((p) => p.isSearchable).map((p) => ({ name: p.name })),
    firstSearchableProperty: "Number", hasEnums: properties.some((p) => p.isEnum), isDdd: true, stateMachineCode: "",
    ...extra,
  };
}

describe("parser: PropertyBuilder 2.0 modifiers", () => {
  it("parses unique/index/pii/searchable/filterable/sortable/readonly/show*", () => {
    const [p] = parseProperties("Email:string:required:max(256):format(email):unique:pii:searchable:filterable:sortable:readonly:hidelist:hideform:hidedetail:widget(Input)");
    expect(p).toMatchObject({
      isUnique: true, isIndexed: true, isPii: true, isSearchable: true, isFilterable: true, isSortable: true,
      isReadOnly: true, showInList: false, showInForm: false, showInDetail: false, format: "email", uiWidget: "Input",
    });
    expect(p.zodType).toContain(".email()");
  });

  it("parses precision/scale on decimals", () => {
    const [p] = parseProperties("Total:decimal:required:precision(12):scale(4)");
    expect(p.precision).toBe(12);
    expect(p.scale).toBe(4);
  });

  it("applies options to FK and enum properties", () => {
    const [fk, en] = parseProperties("CustomerId:FK:Customer:required:index:rel(cross),Status:enum(A|B):required:filterable");
    expect(fk.isIndexed).toBe(true);
    expect(fk.relationshipType).toBe("cross-module-guid");
    expect(en.isFilterable).toBe(true);
  });

  it("rejects unknown format and rel values", () => {
    expect(() => parseProperties("A:string:format(bogus)")).toThrow(/Unknown format/);
    expect(() => parseProperties("A:FK:B:rel(bogus)")).toThrow(/Unknown rel/);
  });

  it("leaves options undefined when not specified (backward compatible)", () => {
    const [p] = parseProperties("Title:string:required:max(200)");
    expect(p.isUnique).toBeUndefined();
    expect(p.showInList).toBeUndefined();
  });
});

describe("templates honor 2.0 options", () => {
  it("EF config emits unique/non-unique indexes and custom precision", () => {
    const out = renderTemplate(templatesDir, "backend/feature/FeatureEntityConfig.cs.hbs", ctx(
      "Number:string:required:max(40):unique,Total:decimal:required:precision(12):scale(4),Ref:string:index,Plain:decimal:required"));
    expect(out).toContain("builder.HasIndex(e => e.Number).IsUnique();");
    expect(out).toContain("builder.HasIndex(e => e.Ref);");
    expect(out).toContain(".HasPrecision(12, 4)");
    expect(out).toContain(".HasPrecision(18, 2)");
    expect(out).toContain(".HasMaxLength(40)");
  });

  it("cross-module FK emits no HasOne and no navigation property", () => {
    const dsl = "OwnerId:FK:Owner:required:rel(cross),CustomerId:FK:Customer:required";
    const cfg = renderTemplate(templatesDir, "backend/feature/FeatureEntityConfig.cs.hbs", ctx(dsl));
    expect(cfg).not.toContain("e.OwnerNavigation");
    expect(cfg).toContain("e.CustomerNavigation");
    const entity = renderTemplate(templatesDir, "backend/feature/FeatureEntity.cs.hbs", ctx(dsl));
    expect(entity).not.toContain("OwnerNavigation");
    expect(entity).toContain("CustomerNavigation");
  });

  it("search spec ORs every searchable property", () => {
    const out = renderTemplate(templatesDir, "backend/feature/FeatureSearchSpec.cs.hbs", ctx("Number:string:searchable,Title:string:searchable,Notes:string"));
    expect(out).toContain("e.Number.ToLower().Contains(_search) || e.Title.ToLower().Contains(_search)");
    expect(out).not.toContain("e.Notes");
  });

  it("entity documents PII fields", () => {
    const out = renderTemplate(templatesDir, "backend/feature/FeatureEntity.cs.hbs", ctx("TaxNumber:string:pii,Name:string"));
    expect(out).toContain("PII - excluded from list responses");
    expect(out.match(/PII - excluded/g)?.length).toBe(1);
  });

  it("entity renders state-machine actions with guards and domain event", () => {
    const sm = parseStateMachine("Status:Send=Draft~Sent/MarkPaid=Sent|Overdue~Paid");
    const props = parseProperties("Status:enum(Draft|Sent|Overdue|Paid):required");
    validateStateMachine(sm, props);
    const code = renderStateMachineCsharp(sm, "InvoiceStatus", "Invoice");
    const out = renderTemplate(templatesDir, "backend/feature/FeatureEntity.cs.hbs", ctx("Status:enum(Draft|Sent|Overdue|Paid):required", { stateMachineCode: code }));
    expect(out).toContain("public void Send()");
    expect(out).toContain("if (Status is not (InvoiceStatus.Draft))");
    expect(out).toContain("if (Status is not (InvoiceStatus.Sent or InvoiceStatus.Overdue))");
    expect(out).toContain("Status = InvoiceStatus.Paid;");
    expect(out).toContain("AddDomainEvent(new InvoiceUpdatedEvent(Id));");
  });

  it("frontend list view hides showInList=false/PII columns and showInForm=false fields", () => {
    const props = parseProperties("Title:string:required,Secret:string:pii,Hidden:string:hidelist:hideform,Locked:string:readonly")
      .map((p) => ({ ...p, camelName: p.name.charAt(0).toLowerCase() + p.name.slice(1) }));
    const listProperties = props.filter((p) => !p.isForeignKey && p.showInList !== false && !p.isPii);
    const formProperties = props.filter((p) => p.showInForm !== false && !p.isReadOnly);
    const out = renderTemplate(templatesDir, "frontend/feature/FeatureListView.tsx.hbs", {
      module: moduleNaming, entity: entityNaming, properties: props, listProperties, formProperties, firstDisplayProperty: "title",
    });
    const columns = out.slice(out.indexOf("columns"), out.indexOf("createFields"));
    expect(columns).toContain('key: "title"');
    expect(columns).not.toContain('key: "secret"');
    expect(columns).not.toContain('key: "hidden"');
    const create = out.slice(out.indexOf("createFields"), out.indexOf("editFields"));
    expect(create).toContain('name: "title"');
    expect(create).toContain('name: "secret"');
    expect(create).not.toContain('name: "hidden"');
    expect(create).not.toContain('name: "locked"');
  });
});

describe("state-machine spec", () => {
  it("round-trips parse/format", () => {
    const spec = "Status:Send=Draft~Sent/Cancel=Draft|Sent~Cancelled";
    expect(formatStateMachine(parseStateMachine(spec))).toBe(spec);
  });
  it("rejects malformed specs, duplicates and unknown states", () => {
    expect(() => parseStateMachine("nonsense")).toThrow();
    expect(() => parseStateMachine("Status:Send=Draft")).toThrow(/Invalid transition/);
    expect(() => parseStateMachine("Status:A=X~Y/A=Y~X")).toThrow(/Duplicate action/);
    const props = parseProperties("Status:enum(Draft|Sent):required,Title:string");
    expect(() => validateStateMachine(parseStateMachine("Status:Go=Draft~Nope"), props)).toThrow(/unknown state/);
    expect(() => validateStateMachine(parseStateMachine("Title:Go=A~B"), props)).toThrow(/must be an enum/);
    expect(() => validateStateMachine(parseStateMachine("Missing:Go=A~B"), props)).toThrow(/not a property/);
  });
});

describe("blueprint extras", () => {
  const base = { version: 1, module: "billing", entities: [{ name: "invoice", properties: "Status:enum(A|B):required" }] };
  it("keeps paradigm/options/stateMachine and maps to feature options", () => {
    const bp = validateBlueprint({
      ...base,
      entities: [{
        ...base.entities[0], paradigm: "ddd", icon: "Receipt",
        options: { webhooks: true, cache: false, customFields: false, multiTenant: true },
        stateMachine: { field: "Status", transitions: [{ action: "Go", from: ["A"], to: "B" }] },
      }],
    });
    expect(entityToFeatureOptions(bp.entities[0])).toEqual({
      withWebhooks: true, noCache: true, noCustomFields: true, requiresTenantContext: true,
      paradigm: "ddd", stateMachine: "Status:Go=A~B",
    });
  });
  it("rejects bad paradigm, non-boolean options and bad state machines", () => {
    expect(() => validateBlueprint({ ...base, entities: [{ ...base.entities[0], paradigm: "x" }] })).toThrow(/paradigm/);
    expect(() => validateBlueprint({ ...base, entities: [{ ...base.entities[0], options: { cache: "no" } }] })).toThrow(/boolean/);
    expect(() => validateBlueprint({ ...base, entities: [{ ...base.entities[0], stateMachine: { field: "S", transitions: [] } }] })).toThrow(/stateMachine/);
  });
});
