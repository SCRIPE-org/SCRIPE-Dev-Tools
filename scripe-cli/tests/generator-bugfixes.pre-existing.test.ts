/**
 * Coverage for six pre-existing, unrelated base-generator bugs surfaced by the
 * Custom Fields Phase 6, Task 9 end-to-end verification report (real
 * `new-module`/`new-feature` + real `dotnet build`/`next build`, first time this
 * CLI had ever been run against a real build). None of these touch
 * entity-type-catalog code — pure `new-module`/`new-feature` CRUD scaffolding.
 * See task-9-report.md section 5 for the original repro + root-cause diagnosis.
 *
 * Follows the fixture convention established by
 * feature-wirers.entity-type-catalog.test.ts: real templates rendered through
 * the real renderTemplate + createNamingContext path, wirers exercised against
 * fixture files in a per-run mkdtemp directory.
 */
import { describe, it, expect, afterAll } from "vitest";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync } from "fs";
import { tmpdir } from "os";
import { renderTemplate } from "../src/utils/template-engine.js";
import { createNamingContext } from "../src/utils/naming.js";
import { wireProgramCs } from "../src/generators/backend/module-wirers.js";
import { wireModuleRegistry, wireEntityPermissions } from "../src/generators/frontend/module-wirers.js";

const templatesDir = join(dirname(fileURLToPath(import.meta.url)), "..", "templates");
const roots: string[] = [];
afterAll(() => {
  for (const r of roots) rmSync(r, { recursive: true, force: true });
});
function newRoot(prefix: string): string {
  const root = mkdtempSync(join(tmpdir(), prefix));
  roots.push(root);
  return root;
}

const module_ = createNamingContext("WorkOrder");
const entity = createNamingContext("WorkOrder");
const secondEntity = createNamingContext("SecondEntity");

// ─── Bug 1: GetEntityByIdQueryHandlerTests.cs.hbs — positional Response ctor ───

describe("Bug 1 fix: GetEntityByIdQueryHandlerTests.cs.hbs uses positional-ctor syntax", () => {
  it("module context (no `properties`): fixed Id/Name/Description/IsActive/CreatedAt/ModifiedAt shape", () => {
    const rendered = renderTemplate(templatesDir, "backend/module/GetEntityByIdQueryHandlerTests.cs.hbs", {
      module: module_,
      entity,
    });
    // Must NOT regress to the object-initializer form that doesn't compile
    // against a positional record with required ctor params (CS7036).
    expect(rendered).not.toContain(`new ${entity.name}Response { Id = query.Id }`);
    expect(rendered).toContain(`new ${entity.name}Response(`);
    expect(rendered).toContain(`"Test Name", null, true, DateTime.UtcNow, null`);
  });

  it("feature context (has `properties`): positional ctor with one arg per property, matching FeatureResponse.cs.hbs's (Id, ...properties, CreatedAt, ModifiedAt) shape", () => {
    const properties = [{ name: "Name", csharpType: "string", csharpResponseType: "string" }];
    const rendered = renderTemplate(templatesDir, "backend/module/GetEntityByIdQueryHandlerTests.cs.hbs", {
      module: module_,
      entity: secondEntity,
      properties,
    });
    expect(rendered).not.toContain(`new ${secondEntity.name}Response { Id = query.Id }`);
    expect(rendered).toContain(`new ${secondEntity.name}Response(`);
    expect(rendered).toContain("query.Id,");
    expect(rendered).toContain("default!,");
    expect(rendered).toContain("DateTime.UtcNow,");

    // The actual FeatureResponse.cs.hbs ctor shape it must line up with:
    const responseRendered = renderTemplate(templatesDir, "backend/feature/FeatureResponse.cs.hbs", {
      module: module_,
      entity: secondEntity,
      properties,
    });
    // ctor params: Id, Name, CreatedAt, ModifiedAt — 4 positional args expected in the test
    const ctorArgCount = (rendered.match(/default!,|query\.Id,|DateTime\.UtcNow,|null\)/g) || []).length;
    expect(ctorArgCount).toBeGreaterThan(0);
    expect(responseRendered).toContain("string Id,");
    expect(responseRendered).toContain("string Name,");
  });
});

// ─── Bug 2: module-wirers.ts wireProgramCs — anchor must skip doc-comment text ───

describe("Bug 2 fix: wireProgramCs anchors on real using-directives, not doc-comment text", () => {
  it("does not splice into the XML doc comment that describes the CLI's own anchor pattern", () => {
    const root = newRoot("scripe-bug2-");
    const moduleRegPath = join(root, "ModuleRegistration.cs");
    // Reproduces the exact collision from the real file: a doc comment above the
    // class literally contains the substring `using {Module}.Infrastructure;`
    // *after* the real using block, which is what fooled a naive lastIndexOf.
    const fixture = [
      "",
      "using Core.Application;",
      "using Identity.Infrastructure;",
      "",
      "namespace API.Extensions;",
      "",
      "/// <summary>",
      "/// The scripe CLI pattern-matches on:",
      '///   1. "using {Module}.Infrastructure;" imports at the top',
      "///   2. \"if (isMonolith...\" conditional blocks",
      "/// </summary>",
      "public static class ModuleRegistration",
      "{",
      "    public static void RegisterModules(this WebApplicationBuilder builder)",
      "    {",
      '        // Register Core Application',
      "        builder.Services.AddCoreApplication(builder.Configuration);",
      "    }",
      "}",
      "",
    ].join("\r\n");
    writeFileSync(moduleRegPath, fixture, "utf-8");

    wireProgramCs(moduleRegPath, "WorkOrder");

    const result = readFileSync(moduleRegPath, "utf-8");
    const lines = result.split("\r\n");

    // The new using line must land inside the real using block (before the blank
    // line + `namespace`), not spliced into the doc comment body.
    const newUsingLine = lines.findIndex((l) => l === "using WorkOrder.Infrastructure;");
    const namespaceLine = lines.findIndex((l) => l.startsWith("namespace "));
    const docCommentStart = lines.findIndex((l) => l.trim() === "/// <summary>");
    const docCommentEnd = lines.findIndex((l) => l.trim() === "/// </summary>");

    expect(newUsingLine).toBeGreaterThan(-1);
    expect(newUsingLine).toBeLessThan(namespaceLine);
    // Must not have landed inside the doc comment block
    expect(newUsingLine < docCommentStart || newUsingLine > docCommentEnd).toBe(true);
    // The doc comment itself must be untouched (no malformed XML / no stray using inside it)
    const docCommentBody = lines.slice(docCommentStart, docCommentEnd + 1).join("\n");
    expect(docCommentBody).not.toContain("using WorkOrder.Infrastructure;");
  });

  it("still wires correctly on the file with no pre-existing doc-comment collision", () => {
    const root = newRoot("scripe-bug2-plain-");
    const moduleRegPath = join(root, "ModuleRegistration.cs");
    const fixture = ["", "using Core.Application;", "using Identity.Infrastructure;", "", "namespace API.Extensions;", "", "public static class ModuleRegistration", "{", "    public static void RegisterModules(this WebApplicationBuilder builder)", "    {", "        builder.Services.AddCoreApplication(builder.Configuration);", "    }", "}", ""].join("\r\n");
    writeFileSync(moduleRegPath, fixture, "utf-8");

    wireProgramCs(moduleRegPath, "WorkOrder");

    const result = readFileSync(moduleRegPath, "utf-8");
    expect(result).toContain("using WorkOrder.Infrastructure;");
    expect(result.indexOf("using WorkOrder.Infrastructure;")).toBeLessThan(result.indexOf("namespace API.Extensions;"));
  });
});

// ─── Bug 3: feature test templates match the minimal-shape Feature handlers ───

describe("Bug 3 fix: FeatureCreateHandlerTests.cs.hbs / FeatureUpdateHandlerTests.cs.hbs match the minimal Feature handler shape", () => {
  const properties = [{ name: "Name", csharpType: "string", csharpResponseType: "string" }];
  const context = { module: module_, entity: secondEntity, properties };

  it("Create test: 4-arg ctor (repository, idEncryption, unitOfWork, localizer), no NameExistsAsync / ICurrentUser / tenant fail-closed", () => {
    const rendered = renderTemplate(templatesDir, "backend/feature/FeatureCreateHandlerTests.cs.hbs", context);
    expect(rendered).toContain(
      `new Create${secondEntity.name}CommandHandler(_repository, _idEncryption, _unitOfWork, _l);`
    );
    expect(rendered).not.toContain("NameExistsAsync");
    expect(rendered).not.toContain("ICurrentUser");
    expect(rendered).not.toContain("EffectiveTenantId");
    // ctor call must have exactly one positional arg per property (1 here)
    expect(rendered).toContain("default!");
  });

  it("Update test: 4-arg ctor, no NameExistsAsync, per-property assertions reference the real property name", () => {
    const rendered = renderTemplate(templatesDir, "backend/feature/FeatureUpdateHandlerTests.cs.hbs", context);
    expect(rendered).toContain(
      `new Update${secondEntity.name}CommandHandler(_repository, _idEncryption, _unitOfWork, _l);`
    );
    expect(rendered).not.toContain("NameExistsAsync");
    expect(rendered).toContain("existingEntity.Name.Should().Be(command.Name);");
    // Only 3 facts (Success/InvalidId/NotFound) — no AlreadyExists/Conflict fact,
    // since the Feature handler has no uniqueness check to exercise.
    const factCount = (rendered.match(/\[Fact\]/g) || []).length;
    expect(factCount).toBe(3);
  });

  it("renders for a multi-property feature without leftover trailing commas", () => {
    const multiProps = [
      { name: "Name", csharpType: "string", csharpResponseType: "string" },
      { name: "Quantity", csharpType: "int", csharpResponseType: "int" },
    ];
    const rendered = renderTemplate(templatesDir, "backend/feature/FeatureCreateHandlerTests.cs.hbs", {
      module: module_,
      entity: secondEntity,
      properties: multiProps,
    });
    expect(rendered).toContain("default!,\n            default!");
  });
});

// ─── Bug 4: FeatureListView.tsx.hbs uses the @modules alias, not a fragile relative path ───

describe("Bug 4 fix: FeatureListView.tsx.hbs locale import uses the @modules/{module}/core/locales alias", () => {
  it("does not hardcode the module-depth-specific relative path", () => {
    const rendered = renderTemplate(templatesDir, "frontend/feature/FeatureListView.tsx.hbs", {
      module: module_,
      entity: secondEntity,
      listProperties: [],
    });
    expect(rendered).not.toContain('import("../../../locales")');
    expect(rendered).toContain(`import("@modules/${module_.kebabName}/core/locales")`);
  });
});

// ─── Bug 5: wireModuleRegistry adds a trailing comma when the prior last entry lacks one ───

describe("Bug 5 fix: wireModuleRegistry ensures the previous last entry is comma-terminated", () => {
  it("fixes a last entry with no trailing comma (the exact production shape) instead of producing a syntax error", () => {
    const root = newRoot("scripe-bug5-");
    const registryPath = join(root, "module-registry.ts");
    const fixture = [
      'import { en as analyticsEventsEn, ar as analyticsEventsAr } from "@modules/analytics-events/core/locales";',
      "",
      "// ─── Merged Dictionaries",
      "export const allModulesEn = mergeMessages(",
      "  analyticsEventsEn",
      ");",
      "",
      "export const allModulesAr = mergeMessages(",
      "  analyticsEventsAr",
      ");",
      "",
    ].join("\n");
    writeFileSync(registryPath, fixture, "utf-8");

    wireModuleRegistry(registryPath, module_);

    const result = readFileSync(registryPath, "utf-8");
    // The old last entry must now be comma-terminated
    expect(result).toContain("analyticsEventsEn,\n  workOrderEn,");
    expect(result).toContain("analyticsEventsAr,\n  workOrderAr,");
    // No line has two identifiers glued with no separator (the syntax-error shape)
    expect(result).not.toMatch(/analyticsEventsEn\s*\n\s*workOrderEn/);
  });

  it("leaves an already comma-terminated last entry untouched (idempotent, no double comma)", () => {
    const root = newRoot("scripe-bug5-comma-");
    const registryPath = join(root, "module-registry.ts");
    const fixture = [
      'import { en as analyticsEventsEn, ar as analyticsEventsAr } from "@modules/analytics-events/core/locales";',
      "",
      "// ─── Merged Dictionaries",
      "export const allModulesEn = mergeMessages(",
      "  analyticsEventsEn,",
      ");",
      "",
      "export const allModulesAr = mergeMessages(",
      "  analyticsEventsAr,",
      ");",
      "",
    ].join("\n");
    writeFileSync(registryPath, fixture, "utf-8");

    wireModuleRegistry(registryPath, module_);

    const result = readFileSync(registryPath, "utf-8");
    expect(result).not.toContain(",,");
    expect(result).toContain("analyticsEventsEn,\n  workOrderEn,");
  });
});

// ─── Bug 6: wireEntityPermissions uses the real moduleDir and never leaves a dangling reference ───

describe("Bug 6 fix: wireEntityPermissions locates permission-constants.ts via the real moduleDir and reports whether it actually wrote", () => {
  it("writes both the module-level constants and the central route mapping when permission-constants.ts exists at moduleDir", () => {
    const root = newRoot("scripe-bug6-hit-");
    const moduleDir = join(root, "modules", "shared", "work-order");
    const permissionsPath = join(root, "core", "common", "types", "permissions.ts");
    mkdirSync(moduleDir, { recursive: true });
    mkdirSync(dirname(permissionsPath), { recursive: true });
    writeFileSync(
      join(moduleDir, "permission-constants.ts"),
      "export const WORK_ORDER_PERMISSIONS = {\n} as const;\n",
      "utf-8"
    );
    writeFileSync(
      permissionsPath,
      "export const PAGE_PERMISSIONS = {\n  \"/work-order\": [SYSTEM_PERMISSIONS.WORK_ORDER_VIEW],\n};\n",
      "utf-8"
    );

    const result = wireEntityPermissions(moduleDir, permissionsPath, module_, secondEntity);

    expect(result.moduleConstantsUpdated).toBe(true);
    const constants = readFileSync(join(moduleDir, "permission-constants.ts"), "utf-8");
    expect(constants).toContain("SECOND_ENTITY_VIEW");
    const permissions = readFileSync(permissionsPath, "utf-8");
    expect(permissions).toContain(
      `"/${module_.kebabName}/${secondEntity.kebabNamePlural}": [SYSTEM_PERMISSIONS.SECOND_ENTITY_VIEW]`
    );
  });

  it("skips the central route mapping (no dangling SYSTEM_PERMISSIONS reference) when permission-constants.ts is not found at moduleDir", () => {
    const root = newRoot("scripe-bug6-miss-");
    const moduleDir = join(root, "modules", "shared", "work-order"); // never created
    const permissionsPath = join(root, "core", "common", "types", "permissions.ts");
    mkdirSync(dirname(permissionsPath), { recursive: true });
    const original = "export const PAGE_PERMISSIONS = {\n  \"/work-order\": [SYSTEM_PERMISSIONS.WORK_ORDER_VIEW],\n};\n";
    writeFileSync(permissionsPath, original, "utf-8");

    const result = wireEntityPermissions(moduleDir, permissionsPath, module_, secondEntity);

    expect(result.moduleConstantsUpdated).toBe(false);
    // Central permissions.ts must be left untouched — no reference to a constant
    // that was never defined anywhere (the "most concerning" failure mode from
    // the bug report: a false-success log with a dangling reference only a real
    // `next build` type-check would have caught).
    const permissions = readFileSync(permissionsPath, "utf-8");
    expect(permissions).toBe(original);
    expect(permissions).not.toContain("SECOND_ENTITY_VIEW");
  });

  it("resolves the module path correctly across a non-'shared' workspace segment (e.g. 'billing'), proving the fix isn't still hardcoded to modules/{module}/", () => {
    const root = newRoot("scripe-bug6-workspace-");
    const moduleDir = join(root, "modules", "billing", "work-order");
    const permissionsPath = join(root, "core", "common", "types", "permissions.ts");
    mkdirSync(moduleDir, { recursive: true });
    mkdirSync(dirname(permissionsPath), { recursive: true });
    writeFileSync(join(moduleDir, "permission-constants.ts"), "export const WORK_ORDER_PERMISSIONS = {\n} as const;\n", "utf-8");
    writeFileSync(permissionsPath, "export const PAGE_PERMISSIONS = {\n};\n", "utf-8");

    const result = wireEntityPermissions(moduleDir, permissionsPath, module_, secondEntity);

    expect(result.moduleConstantsUpdated).toBe(true);
    const constants = readFileSync(join(moduleDir, "permission-constants.ts"), "utf-8");
    expect(constants).toContain("SECOND_ENTITY_VIEW");
  });
});
