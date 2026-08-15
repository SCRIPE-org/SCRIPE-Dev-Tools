/**
 * Coverage for Custom Fields Phase 6, Task 2: the two new backend templates
 * (EntityTypeCatalog.cs.hbs, EntityExistenceChecker.cs.hbs) and the
 * ApplicationDI.cs.hbs registration block that wires them into
 * Add{Module}Application(). Task 1 already covers the pure `withCustomFields`
 * boolean derivation (custom-fields.flag-plumbing.test.ts) without rendering
 * any template; this file is the first to actually render the two new
 * templates and the modified ApplicationDI.cs.hbs, through the same
 * `renderTemplate` + `createNamingContext` path the real generator uses (see
 * `generateBackendModule` in `src/generators/backend/module-generator.ts`),
 * following the pattern established by templates.tenant-and-gating.test.ts.
 *
 * This intentionally does NOT invoke generateBackendModule (real file/solution
 * wiring, full template set) -- that end-to-end sweep is Task 8/Task 9's job.
 * Here we render the specific templates this task touches and assert on the
 * emitted C# text, matching the shape of the real, hand-written
 * WorkManagementEntityTypeCatalog.cs / WorkManagementEntityExistenceChecker.cs.
 */
import { describe, it, expect } from "vitest";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { renderTemplate } from "../src/utils/template-engine.js";
import { createNamingContext } from "../src/utils/naming.js";

const templatesDir = join(dirname(fileURLToPath(import.meta.url)), "..", "templates");

const moduleNaming = createNamingContext("Widget");
const entityNaming = createNamingContext("WidgetItem");

// "Widget" is a single dictionary word: toKebabCase("Widget") and
// "Widget".toLowerCase() both collapse to "widget", so every assertion built
// on moduleNaming/entityNaming above would pass identically whether the
// templates correctly substitute {{entityTypeModulePrefix}} or incorrectly
// substitute {{module.kebabName}} -- the exact wrong substitution the Task 2
// brief warned against. A compound module name is needed to actually
// exercise that divergence; see the dedicated describe block below.
const compoundModuleNaming = createNamingContext("WorkOrder");
const compoundEntityNaming = createNamingContext("WorkOrderLine");

function render(templatePath: string, overrides: Record<string, unknown> = {}): string {
  const context = {
    module: moduleNaming,
    entity: entityNaming,
    entityTypeModulePrefix: moduleNaming.name.toLowerCase(),
    cacheable: true,
    withNoEntity: false,
    withWebhooks: false,
    withCustomFields: true,
    ...overrides,
  };
  return renderTemplate(templatesDir, `backend/module/${templatePath}`, context);
}

describe("EntityTypeCatalog.cs.hbs (Phase 6 Task 2)", () => {
  it("renders a sealed catalog matching the WorkManagementEntityTypeCatalog shape", () => {
    const catalog = render("EntityTypeCatalog.cs.hbs");

    expect(catalog).toContain("using Core.Application.Abstractions;");
    expect(catalog).toContain("namespace Widget.Application;");
    expect(catalog).toMatch(
      /public sealed class WidgetEntityTypeCatalog\s*:\s*IEntityTypeCatalog/
    );
    expect(catalog).toContain("public void Register(IEntityTypeRegistry registry)");
  });

  it("registers the entity-type key with the module-prefixed key convention", () => {
    const catalog = render("EntityTypeCatalog.cs.hbs");

    expect(catalog).toContain(
      'registry.Register("widget.widget-item", "Widget", "WidgetItem", "WidgetItem", "widget-items");'
    );
  });

  it("carries the DisplayNameAr placeholder TODO -- never ships an undocumented English string in an Ar field", () => {
    const catalog = render("EntityTypeCatalog.cs.hbs");

    expect(catalog).toContain("TODO");
    expect(catalog).toContain("DisplayNameAr");
    expect(catalog).toMatch(/placeholder/i);
  });

  it("leaves no unrendered Handlebars placeholders", () => {
    const catalog = render("EntityTypeCatalog.cs.hbs");
    expect(catalog).not.toMatch(/\{\{|\}\}/);
  });
});

describe("EntityExistenceChecker.cs.hbs (Phase 6 Task 2)", () => {
  it("renders a sealed checker matching the WorkManagementEntityExistenceChecker shape", () => {
    const checker = render("EntityExistenceChecker.cs.hbs");

    expect(checker).toContain("using Core.Application.Abstractions;");
    expect(checker).toContain("using Widget.Domain.Interfaces;");
    expect(checker).toContain("namespace Widget.Application.Services;");
    expect(checker).toMatch(
      /public sealed class WidgetEntityExistenceChecker\(\s*IWidgetItemRepository widgetItems\s*\)\s*:\s*IEntityExistenceChecker/
    );
  });

  it("declares HandledKeys and an ExistsAsync switch over the same entity-type key", () => {
    const checker = render("EntityExistenceChecker.cs.hbs");

    expect(checker).toContain(
      'public IReadOnlyList<string> HandledKeys { get; } = ["widget.widget-item"];'
    );
    expect(checker).toContain(
      '"widget.widget-item" => await widgetItems.GetByIdAsync(entityId, ct) is not null,'
    );
    expect(checker).toContain("_ => false,");
  });

  it("leaves no unrendered Handlebars placeholders", () => {
    const checker = render("EntityExistenceChecker.cs.hbs");
    expect(checker).not.toMatch(/\{\{|\}\}/);
  });
});

describe("ApplicationDI.cs.hbs -- entity-type registration gating (Phase 6 Task 2)", () => {
  it("withCustomFields=true, entity present: registers both, before the mapping-rule line", () => {
    const di = render("ApplicationDI.cs.hbs", { withCustomFields: true, withNoEntity: false });

    expect(di).toContain("using Core.Application.Abstractions;");
    // WidgetEntityExistenceChecker lives in Widget.Application.Services, a
    // sub-namespace of this file's own Widget.Application namespace. A parent
    // namespace does NOT get implicit visibility into a child namespace's
    // types, so this using is required or the bare class reference below
    // fails to compile (CS0246) -- exactly the gap the real WorkManagement.
    // Application/DependencyInjection.cs and ResourceSchedulingBooking.
    // Application/DependencyInjection.cs both close with this same import.
    expect(di).toContain("using Widget.Application.Services;");
    expect(di).toContain("services.AddSingleton<IEntityTypeCatalog, WidgetEntityTypeCatalog>();");
    expect(di).toContain("services.AddScoped<IEntityExistenceChecker, WidgetEntityExistenceChecker>();");
    expect(di).toContain("services.AddScoped<IObjectMappingRule, Mapping.WidgetItemMappingRule>();");

    // Registered as the first statement in the method body -- before the
    // mapping-rule registration, matching ResourceSchedulingBooking's
    // hand-written DependencyInjection.cs placement.
    const registryIndex = di.indexOf("AddSingleton<IEntityTypeCatalog");
    const mappingRuleIndex = di.indexOf("AddScoped<IObjectMappingRule");
    expect(registryIndex).toBeGreaterThan(-1);
    expect(mappingRuleIndex).toBeGreaterThan(-1);
    expect(registryIndex).toBeLessThan(mappingRuleIndex);
  });

  it("withCustomFields=false: registers neither, leaves the rest of the file untouched", () => {
    const di = render("ApplicationDI.cs.hbs", { withCustomFields: false, withNoEntity: false });

    expect(di).not.toContain("Core.Application.Abstractions");
    expect(di).not.toContain("Widget.Application.Services");
    expect(di).not.toContain("IEntityTypeCatalog");
    expect(di).not.toContain("IEntityExistenceChecker");
    // Unrelated --no-custom-fields output stays textually minimal: the
    // pre-existing mapping-rule registration is unaffected.
    expect(di).toContain("services.AddScoped<IObjectMappingRule, Mapping.WidgetItemMappingRule>();");
  });

  it("withCustomFields=true, withNoEntity=true: still registers neither (no entity to scope it to)", () => {
    const di = render("ApplicationDI.cs.hbs", { withCustomFields: true, withNoEntity: true });

    // Core.Application.Abstractions is still emitted here (gated on
    // withCustomFields alone, not on withNoEntity too) -- a documented,
    // deferred minor (unused using when withNoEntity=true; harmless since
    // TreatWarningsAsErrors=false). Widget.Application.Services must NOT
    // be emitted though: nothing in this file would reference the checker
    // class it exists for, so leaving it gated tightly on
    // withCustomFields && !withNoEntity avoids adding a second instance
    // of that same unused-using pattern.
    expect(di).not.toContain("Widget.Application.Services");
    expect(di).not.toContain("IEntityTypeCatalog");
    expect(di).not.toContain("IEntityExistenceChecker");
    expect(di).not.toContain("AddScoped<IObjectMappingRule");
  });

  it("withCustomFields=false, withNoEntity=true: baseline, no entity-scoped registrations at all", () => {
    const di = render("ApplicationDI.cs.hbs", { withCustomFields: false, withNoEntity: true });

    expect(di).not.toContain("Core.Application.Abstractions");
    expect(di).not.toContain("Widget.Application.Services");
    expect(di).not.toContain("IEntityTypeCatalog");
    expect(di).not.toContain("IEntityExistenceChecker");
    expect(di).not.toContain("AddScoped<IObjectMappingRule");
  });

  it("leaves no unrendered Handlebars placeholders in any flag combination", () => {
    for (const withCustomFields of [true, false]) {
      for (const withNoEntity of [true, false]) {
        const di = render("ApplicationDI.cs.hbs", { withCustomFields, withNoEntity });
        expect(di).not.toMatch(/\{\{|\}\}/);
      }
    }
  });
});

describe("entityTypeModulePrefix vs module.kebabName -- compound module name pins the correct substitution (Phase 6 Task 2)", () => {
  const overrides = {
    module: compoundModuleNaming,
    entity: compoundEntityNaming,
    entityTypeModulePrefix: compoundModuleNaming.name.toLowerCase(),
  };

  it("sanity check: kebabName and entityTypeModulePrefix actually diverge for this module name", () => {
    expect(compoundModuleNaming.kebabName).toBe("work-order");
    expect(compoundModuleNaming.name.toLowerCase()).toBe("workorder");
    expect(compoundModuleNaming.kebabName).not.toBe(compoundModuleNaming.name.toLowerCase());
  });

  it("EntityTypeCatalog.cs.hbs registers the entityTypeModulePrefix-based key, not module.kebabName", () => {
    const catalog = render("EntityTypeCatalog.cs.hbs", overrides);

    expect(catalog).toContain(
      'registry.Register("workorder.work-order-line", "WorkOrder", "WorkOrderLine", "WorkOrderLine", "work-order-lines");'
    );
    // Would be "work-order.work-order-line" if the template used
    // {{module.kebabName}} instead of {{entityTypeModulePrefix}}.
    expect(catalog).not.toContain("work-order.work-order-line");
  });

  it("EntityExistenceChecker.cs.hbs keys HandledKeys/ExistsAsync off the same entityTypeModulePrefix-based key", () => {
    const checker = render("EntityExistenceChecker.cs.hbs", overrides);

    expect(checker).toContain(
      'public IReadOnlyList<string> HandledKeys { get; } = ["workorder.work-order-line"];'
    );
    expect(checker).toContain(
      '"workorder.work-order-line" => await workOrderLines.GetByIdAsync(entityId, ct) is not null,'
    );
    expect(checker).not.toContain("work-order.work-order-line");
  });

  it("ApplicationDI.cs.hbs using block resolves off the module name, not affected by the prefix distinction", () => {
    const di = render("ApplicationDI.cs.hbs", { ...overrides, withCustomFields: true, withNoEntity: false });

    expect(di).toContain("using WorkOrder.Application.Services;");
    expect(di).toContain("services.AddSingleton<IEntityTypeCatalog, WorkOrderEntityTypeCatalog>();");
    expect(di).toContain("services.AddScoped<IEntityExistenceChecker, WorkOrderEntityExistenceChecker>();");
  });
});
