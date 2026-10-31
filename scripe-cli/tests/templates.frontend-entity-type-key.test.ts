/**
 * Coverage for Custom Fields Phase 6, Task 4: `entityTypeKey` on the generated
 * frontend `CrudConfig` (EntityListView.tsx.hbs / FeatureListView.tsx.hbs).
 *
 * Renders the real templates through the same `renderTemplate` +
 * `createNamingContext` path the real generators use (generateFrontendModule /
 * generateFrontendFeature in src/generators/frontend/), following the pattern
 * established by templates.tenant-and-gating.test.ts and
 * templates.custom-fields-catalog.test.ts.
 *
 * The frontend generators compute entityTypeKey independently of the backend
 * generators -- deliberately not imported from generators/backend/* -- because
 * the two sides are separate code paths that only happen to run from the same
 * CLI command (see the comments in generators/frontend/module-generator.ts and
 * generators/frontend/feature-generator.ts). So the correctness bar here is
 * not "does the template interpolate a string" -- it's "does the frontend
 * side's independent computation come out byte-identical to the backend's".
 * The describe block titled "cross-check against the real backend template"
 * renders backend/module/EntityTypeCatalog.cs.hbs (already locked down by
 * templates.custom-fields-catalog.test.ts) for the same module/entity pair
 * and diffs the two rendered key strings directly, rather than just
 * re-reading the frontend generator's source and trusting it matches.
 *
 * FIX ROUND (post-initial-review): a task reviewer correctly identified two
 * problems with the first version of this file and of the generator it
 * covers:
 *
 * 1. The describe block that used to sit at the bottom of this file, "KNOWN
 *    PRE-EXISTING GAP", documented -- rather than fixed -- a real bug this
 *    task itself introduced: generateFrontendModule's default first-entity
 *    naming (`createNamingContext(moduleName)` verbatim) never agreed with
 *    generateBackendModule's default first-entity naming (which always
 *    differs from the module name by construction), so entityTypeKey as
 *    this task originally shipped it was wrong for essentially every
 *    `scripe new-module <Name>` invocation with no `--entity` flag -- not a
 *    narrow, pre-existing edge case. See the "REAL end-to-end" describe
 *    block below for the fix and its regression coverage.
 * 2. Every test in this file rendered `.hbs` templates directly with a
 *    hand-copied formula (`expectedEntityTypeKey`) standing in for the real
 *    generator's computation, so a regression in the real code (e.g.
 *    generators/frontend/module-generator.ts reverting to plain
 *    `createNamingContext(moduleName)` for the key) would have left every
 *    test in this file green. The "REAL end-to-end" describe block below
 *    calls the actual exported generateFrontendModule/generateFrontendFeature
 *    against a scratch temp directory and reads the real written .tsx files
 *    back off disk, closing that gap. The template-level describe blocks
 *    above it are kept -- they still validate real, non-redundant behavior
 *    (the `{{#if entityTypeKey}}` conditional itself, and the template's
 *    verbatim string placement) that the end-to-end tests don't re-check
 *    line-by-line.
 */
import { describe, it, expect, afterAll } from "vitest";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { mkdtempSync, rmSync, readFileSync } from "fs";
import { tmpdir } from "os";
import { renderTemplate } from "../src/utils/template-engine.js";
import { createNamingContext, type NamingContext } from "../src/utils/naming.js";
import { generateFrontendModule } from "../src/generators/frontend/module-generator.js";
import { generateFrontendFeature } from "../src/generators/frontend/feature-generator.js";
import type { ResolvedConfig } from "../src/config/scripe-config.js";

const templatesDir = join(dirname(fileURLToPath(import.meta.url)), "..", "templates");

const moduleNaming = createNamingContext("Widget");
const entityNaming = createNamingContext("WidgetItem");

// Compound module name, same pair used by templates.custom-fields-catalog.test.ts
// and feature-wirers.entity-type-catalog.test.ts: "WorkOrder".toLowerCase()
// ("workorder") diverges from kebabName ("work-order"), so any assertion built
// on this pair also pins that the frontend side derives entityTypeKey from
// `module.name.toLowerCase()`, not `module.kebabName` -- the exact wrong
// substitution flagged as the Task 2 reviewer-caught bug this task's brief
// warns against repeating.
const compoundModuleNaming = createNamingContext("WorkOrder");
const compoundEntityNaming = createNamingContext("WorkOrderLine");

/**
 * Mirrors generators/frontend/module-generator.ts and
 * generators/frontend/feature-generator.ts verbatim:
 *   `${moduleNaming.name.toLowerCase()}.${entityNaming.kebabName}`
 * Kept as a standalone function (not imported) for the same reason the real
 * generators don't import it from the backend side -- this test independently
 * re-derives the expected value instead of trusting the generator's own
 * computation of it.
 */
function expectedEntityTypeKey(module: NamingContext, entity: NamingContext): string {
  return `${module.name.toLowerCase()}.${entity.kebabName}`;
}

function renderModuleListView(overrides: Record<string, unknown> = {}): string {
  const context: Record<string, unknown> = {
    module: moduleNaming,
    entity: entityNaming,
    properties: [],
    withCustomFields: true,
    entityTypeKey: expectedEntityTypeKey(moduleNaming, entityNaming),
    ...overrides,
  };
  return renderTemplate(templatesDir, "frontend/module/EntityListView.tsx.hbs", context);
}

function renderFeatureListView(overrides: Record<string, unknown> = {}): string {
  const context: Record<string, unknown> = {
    module: moduleNaming,
    entity: entityNaming,
    properties: [],
    listProperties: [],
    firstDisplayProperty: "id",
    withCustomFields: true,
    entityTypeKey: expectedEntityTypeKey(moduleNaming, entityNaming),
    ...overrides,
  };
  return renderTemplate(templatesDir, "frontend/feature/FeatureListView.tsx.hbs", context);
}

/** Real backend template (Phase 6 Task 2), rendered for cross-checking. */
function renderBackendEntityTypeCatalog(module: NamingContext, entity: NamingContext): string {
  const context = {
    module,
    entity,
    entityTypeModulePrefix: module.name.toLowerCase(),
    cacheable: true,
    withNoEntity: false,
    withWebhooks: false,
    withCustomFields: true,
  };
  return renderTemplate(templatesDir, "backend/module/EntityTypeCatalog.cs.hbs", context);
}

/** Extracts the key from `registry.Register("<key>", ...)` in rendered backend C#. */
function extractBackendKey(catalogCs: string): string {
  const match = catalogCs.match(/registry\.Register\("([^"]+)"/);
  if (!match) throw new Error("No registry.Register(...) call found in rendered catalog");
  return match[1];
}

/** Extracts the key from `entityTypeKey: "<key>",` in rendered frontend TSX. */
function extractFrontendKey(listViewTsx: string): string | null {
  const match = listViewTsx.match(/entityTypeKey:\s*"([^"]+)"/);
  return match ? match[1] : null;
}

describe("EntityListView.tsx.hbs -- entityTypeKey (Phase 6 Task 4)", () => {
  it("emits entityTypeKey immediately after resource when withCustomFields is true", () => {
    const view = renderModuleListView();

    expect(view).toContain('resource: "widget-items",');
    expect(view).toContain('entityTypeKey: "widget.widget-item",');

    // Immediately after resource:, per the brief's exact placement.
    const resourceIdx = view.indexOf('resource: "widget-items",');
    const keyIdx = view.indexOf('entityTypeKey: "widget.widget-item",');
    const columnsIdx = view.indexOf("columns: [");
    expect(resourceIdx).toBeGreaterThan(-1);
    expect(keyIdx).toBeGreaterThan(resourceIdx);
    expect(columnsIdx).toBeGreaterThan(keyIdx);
  });

  it("omits the entityTypeKey line entirely when withCustomFields is false -- not an empty string", () => {
    // Mirrors the real generator: the key is omitted from context entirely
    // (not set to ""), matching how the 6 unwired OrganizationCore screens
    // structurally lack the line today.
    const falseContext = {
      module: moduleNaming,
      entity: entityNaming,
      properties: [],
      withCustomFields: false,
      // entityTypeKey deliberately absent from the context object.
    };
    const withoutKey = renderTemplate(templatesDir, "frontend/module/EntityListView.tsx.hbs", falseContext);

    expect(withoutKey).not.toContain("entityTypeKey");
    expect(withoutKey).not.toContain('entityTypeKey: ""');
    // Sanity: resource/columns still render fine either side of the gap.
    expect(withoutKey).toContain('resource: "widget-items",');
    expect(withoutKey).toContain("columns: [");
    // And the true-case rendered a key (contrast, proves the fixture itself is meaningful).
    expect(renderModuleListView()).toContain("entityTypeKey");
  });

  it("leaves no unrendered Handlebars placeholders in either flag state", () => {
    expect(renderModuleListView()).not.toMatch(/\{\{|\}\}/);
    const falseContext = {
      module: moduleNaming,
      entity: entityNaming,
      properties: [],
      withCustomFields: false,
    };
    expect(renderTemplate(templatesDir, "frontend/module/EntityListView.tsx.hbs", falseContext)).not.toMatch(
      /\{\{|\}\}/
    );
  });
});

describe("FeatureListView.tsx.hbs -- entityTypeKey (Phase 6 Task 4)", () => {
  it("emits entityTypeKey immediately after resource when withCustomFields is true", () => {
    const view = renderFeatureListView();

    expect(view).toContain('resource: "widget-items",');
    expect(view).toContain('entityTypeKey: "widget.widget-item",');

    const resourceIdx = view.indexOf('resource: "widget-items",');
    const keyIdx = view.indexOf('entityTypeKey: "widget.widget-item",');
    const columnsIdx = view.indexOf("columns: [");
    expect(resourceIdx).toBeGreaterThan(-1);
    expect(keyIdx).toBeGreaterThan(resourceIdx);
    expect(columnsIdx).toBeGreaterThan(keyIdx);
  });

  it("omits the entityTypeKey line entirely when withCustomFields is false -- not an empty string", () => {
    const context = {
      module: moduleNaming,
      entity: entityNaming,
      properties: [],
      listProperties: [],
      firstDisplayProperty: "id",
      withCustomFields: false,
      // entityTypeKey deliberately absent -- mirrors the real generator's
      // conditional spread.
    };
    const view = renderTemplate(templatesDir, "frontend/feature/FeatureListView.tsx.hbs", context);

    expect(view).not.toContain("entityTypeKey");
    expect(view).not.toContain('entityTypeKey: ""');
    expect(view).toContain('resource: "widget-items",');
    expect(view).toContain("columns: [");
  });

  it("leaves no unrendered Handlebars placeholders in either flag state", () => {
    expect(renderFeatureListView()).not.toMatch(/\{\{|\}\}/);
    const context = {
      module: moduleNaming,
      entity: entityNaming,
      properties: [],
      listProperties: [],
      firstDisplayProperty: "id",
      withCustomFields: false,
    };
    expect(renderTemplate(templatesDir, "frontend/feature/FeatureListView.tsx.hbs", context)).not.toMatch(
      /\{\{|\}\}/
    );
  });
});

describe("entityTypeKey formula -- module.name.toLowerCase(), not module.kebabName (Phase 6 Task 4)", () => {
  it("sanity check: kebabName and name.toLowerCase() actually diverge for a compound module name", () => {
    expect(compoundModuleNaming.kebabName).toBe("work-order");
    expect(compoundModuleNaming.name.toLowerCase()).toBe("workorder");
    expect(compoundModuleNaming.kebabName).not.toBe(compoundModuleNaming.name.toLowerCase());
  });

  it("EntityListView.tsx.hbs uses the un-hyphenated module prefix", () => {
    const view = renderModuleListView({
      module: compoundModuleNaming,
      entity: compoundEntityNaming,
      entityTypeKey: expectedEntityTypeKey(compoundModuleNaming, compoundEntityNaming),
    });

    expect(view).toContain('entityTypeKey: "workorder.work-order-line",');
    // Would be "work-order.work-order-line" if the generator used
    // module.kebabName instead of module.name.toLowerCase().
    expect(view).not.toContain("work-order.work-order-line");
  });

  it("FeatureListView.tsx.hbs uses the un-hyphenated module prefix", () => {
    const view = renderFeatureListView({
      module: compoundModuleNaming,
      entity: compoundEntityNaming,
      entityTypeKey: expectedEntityTypeKey(compoundModuleNaming, compoundEntityNaming),
    });

    expect(view).toContain('entityTypeKey: "workorder.work-order-line",');
    expect(view).not.toContain("work-order.work-order-line");
  });
});

describe("cross-check against the real backend template -- module WorkOrder / entity WorkOrderLine (Phase 6 Task 4)", () => {
  // This is the exact scenario the task brief names for verification: "render
  // both a backend catalog entry and a frontend CrudConfig for module
  // WorkOrder/entity WorkOrderLine and confirm the key strings match exactly."
  // Represents a `scripe new-feature WorkOrder WorkOrderLine` invocation: the
  // frontend feature generator (generateFrontendFeature) takes independent
  // moduleName/entityName args with no singularization on either side, exactly
  // like the backend feature generator/wirer -- so this pair is genuinely
  // reachable via both code paths for the same real command, unlike
  // `new-module`'s auto-derived first entity (see the dedicated describe block
  // below).
  it("backend EntityTypeCatalog.cs.hbs and frontend FeatureListView.tsx.hbs register/emit the identical key", () => {
    const backendCatalog = renderBackendEntityTypeCatalog(compoundModuleNaming, compoundEntityNaming);
    const backendKey = extractBackendKey(backendCatalog);
    expect(backendKey).toBe("workorder.work-order-line");

    const frontendView = renderFeatureListView({
      module: compoundModuleNaming,
      entity: compoundEntityNaming,
      entityTypeKey: expectedEntityTypeKey(compoundModuleNaming, compoundEntityNaming),
    });
    const frontendKey = extractFrontendKey(frontendView);

    expect(frontendKey).not.toBeNull();
    expect(frontendKey).toBe(backendKey);
  });

  it("backend EntityTypeCatalog.cs.hbs and frontend EntityListView.tsx.hbs register/emit the identical key", () => {
    const backendCatalog = renderBackendEntityTypeCatalog(compoundModuleNaming, compoundEntityNaming);
    const backendKey = extractBackendKey(backendCatalog);

    const frontendView = renderModuleListView({
      module: compoundModuleNaming,
      entity: compoundEntityNaming,
      entityTypeKey: expectedEntityTypeKey(compoundModuleNaming, compoundEntityNaming),
    });
    const frontendKey = extractFrontendKey(frontendView);

    expect(frontendKey).toBe(backendKey);
  });

  it("holds for a single-word module too (Widget/WidgetItem), where the prefix bug would be invisible", () => {
    const backendCatalog = renderBackendEntityTypeCatalog(moduleNaming, entityNaming);
    const backendKey = extractBackendKey(backendCatalog);
    expect(backendKey).toBe("widget.widget-item");

    const frontendKey = extractFrontendKey(renderFeatureListView());
    expect(frontendKey).toBe(backendKey);
  });
});

describe("REAL end-to-end (Phase 6 Task 4 fix round): generateFrontendModule/generateFrontendFeature write files whose entityTypeKey matches the backend", () => {
  // Calls the actual exported generators against a scratch temp directory
  // (dryRun: false -- dry-run mode renders templates internally but never
  // returns/exposes the content, see createFrontendFile in both generator
  // files, so it can't be used to assert on output text) and reads the real
  // written .tsx files back off disk. This is what makes these tests catch a
  // regression in the real computation, unlike the describe blocks above,
  // which hand-supply entityTypeKey via renderTemplate directly.
  //
  // Every case below is also exercised through the real command-line flag
  // shape it corresponds to (moduleOptions mirrors exactly what
  // commands/new-module.ts now passes generateFrontendModule after this fix).
  const scratchRoots: string[] = [];

  afterAll(() => {
    for (const root of scratchRoots) rmSync(root, { recursive: true, force: true });
  });

  /**
   * A throwaway ResolvedConfig pointing every frontend/backend output path at
   * a fresh scratch temp dir, except cli.templatesDir, which points at the
   * real templates directory so the real .hbs files render. Backend paths are
   * present (required by the type) but never read by generateFrontendModule/
   * generateFrontendFeature. tsconfig.json / permissions.ts / module-registry.ts
   * auto-wiring inside generateFrontendModule are all individually guarded by
   * existsSync(...) and log a warning + skip when absent, which they always
   * are in a fresh scratch dir -- confirmed safe, not just assumed.
   */
  function makeScratchConfig(): ResolvedConfig {
    const root = mkdtempSync(join(tmpdir(), "scripe-task4-fix-"));
    scratchRoots.push(root);
    const frontendRoot = join(root, "frontend");
    return {
      backend: { root: "", solutionFile: "", modulesDir: "", hostDir: "", coreDir: "" },
      frontend: { root: "", modulesDir: "", appDir: "", coreDir: "", localesDir: "" },
      defaults: { targetFramework: "net9.0", languages: ["en", "ar"] },
      rootDir: root,
      paths: {
        backend: {
          root: join(root, "backend"),
          solutionFile: join(root, "backend", "x.sln"),
          modulesDir: join(root, "backend", "Modules"),
          hostDir: join(root, "backend", "Host"),
          programCs: join(root, "backend", "Host", "Program.cs"),
          moduleRegistrationCs: join(root, "backend", "Host", "Extensions", "ModuleRegistration.cs"),
          apiCsproj: join(root, "backend", "Host", "API.csproj"),
          coreDir: join(root, "backend", "Core"),
        },
        frontend: {
          root: frontendRoot,
          modulesDir: join(frontendRoot, "src", "modules"),
          appDir: join(frontendRoot, "src", "app"),
          coreDir: join(frontendRoot, "src", "core"),
          localesDir: join(frontendRoot, "src", "locales"),
        },
        cli: { templatesDir },
      },
    };
  }

  function readModuleListView(config: ResolvedConfig, moduleKebab: string, entityPascalName: string): string {
    return readFileSync(
      join(
        config.paths.frontend.modulesDir,
        "shared",
        moduleKebab,
        "core",
        "src",
        "presentation",
        "views",
        `${entityPascalName}ListView.tsx`
      ),
      "utf-8"
    );
  }

  it("regression pin -- `scripe new-module Widget` (no flags), the exact reported bug: written key now matches the backend's", async () => {
    const config = makeScratchConfig();
    await generateFrontendModule("Widget", config, false);

    const written = readModuleListView(config, "widget", "Widget"); // entityNaming (file/class naming) is untouched by this fix
    const frontendKey = extractFrontendKey(written);

    // Before this fix: entityTypeKey was built from entityNaming
    // (createNamingContext("Widget") verbatim) = "widget.widget", against a
    // backend registration of "widget.widgets" (backend force-flips "Widget"
    // -> "Widgets" since toSingular("Widget") is a no-op) -- a guaranteed
    // mismatch on every module generated with default flags, not a narrow
    // edge case.
    expect(frontendKey).toBe("widget.widgets");

    const backendKey = extractBackendKey(
      renderBackendEntityTypeCatalog(createNamingContext("Widget"), createNamingContext("Widgets"))
    );
    expect(frontendKey).toBe(backendKey);
  });

  it("--entity override: the written key now respects it (previously silently ignored by the frontend generator)", async () => {
    const config = makeScratchConfig();
    await generateFrontendModule("Products", config, false, undefined, { entityName: "Item" });

    const written = readModuleListView(config, "products", "Products");
    const frontendKey = extractFrontendKey(written);
    expect(frontendKey).toBe("products.item");

    const backendKey = extractBackendKey(
      renderBackendEntityTypeCatalog(createNamingContext("Products"), createNamingContext("Item"))
    );
    expect(frontendKey).toBe(backendKey);
  });

  it("--with-no-entity: entityTypeKey is omitted entirely -- the backend registers no catalog entry for it either", async () => {
    const config = makeScratchConfig();
    await generateFrontendModule("Reporting", config, false, undefined, { withNoEntity: true });

    const written = readModuleListView(config, "reporting", "Reporting");
    expect(written).not.toContain("entityTypeKey");
  });

  it("withCustomFields: false: entityTypeKey is omitted entirely (unchanged by this fix, re-checked end-to-end)", async () => {
    const config = makeScratchConfig();
    await generateFrontendModule("Gadget", config, false, undefined, { withCustomFields: false });

    const written = readModuleListView(config, "gadget", "Gadget");
    expect(written).not.toContain("entityTypeKey");
  });

  it("does not disturb entityNaming or any generated file/class name -- the component and entity type are still named Widget, not Widgets", async () => {
    const config = makeScratchConfig();
    await generateFrontendModule("Widget", config, false);

    const written = readModuleListView(config, "widget", "Widget");
    // entityTypeKey's "widgets" only feeds the key string -- proves
    // resolveEntityTypeKeyNaming is isolated from entityNaming, exactly as
    // the coordinator's fix instructions required.
    expect(written).toContain('entityTypeKey: "widget.widgets",');
    expect(written).toContain("export const WidgetListView");
    expect(written).toContain('import type { Widget } from "../../domain/entities/Widget"');
    expect(written).not.toContain("WidgetsListView");
    expect(written).not.toContain("WidgetsViewModel");
  });

  it("chained `scripe new-module WorkOrder` + `scripe new-feature WorkOrder WorkOrderLine`: both entities' keys match their backend equivalents", async () => {
    const config = makeScratchConfig();
    await generateFrontendModule("WorkOrder", config, false);
    await generateFrontendFeature("WorkOrder", "WorkOrderLine", [], config, false);

    // The module's own default/stub entity ("WorkOrders" per the backend's
    // singularize-then-flip rule -- distinct from "WorkOrderLine" below,
    // correctly so: these are two different entity types in the same module).
    const moduleWritten = readModuleListView(config, "work-order", "WorkOrder");
    expect(extractFrontendKey(moduleWritten)).toBe("workorder.work-orders");
    expect(extractFrontendKey(moduleWritten)).toBe(
      extractBackendKey(renderBackendEntityTypeCatalog(createNamingContext("WorkOrder"), createNamingContext("WorkOrders")))
    );

    // The added feature entity -- unaffected by this fix (generateFrontendFeature
    // already resolved this correctly before and after), re-checked end-to-end here.
    const featureWritten = readFileSync(
      join(
        config.paths.frontend.modulesDir,
        "shared",
        "work-order",
        "work-order-line",
        "src",
        "presentation",
        "views",
        "WorkOrderLineListView.tsx"
      ),
      "utf-8"
    );
    expect(extractFrontendKey(featureWritten)).toBe("workorder.work-order-line");
    expect(extractFrontendKey(featureWritten)).toBe(
      extractBackendKey(renderBackendEntityTypeCatalog(createNamingContext("WorkOrder"), createNamingContext("WorkOrderLine")))
    );
  });
}, 30000);
