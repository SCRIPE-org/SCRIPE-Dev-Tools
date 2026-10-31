/**
 * Coverage for Custom Fields Phase 6, Task 3: the three idempotent splice-wirers
 * that add entity #2, #3, … to an existing module's
 * {Module}EntityTypeCatalog.cs / {Module}EntityExistenceChecker.cs on the
 * `scripe new-feature` path — wireEntityTypeCatalogEntry,
 * wireEntityExistenceCheckerEntry, wireEntityTypeRegistryDI.
 *
 * Testing-convention note: no wirer in feature-wirers.ts is unit-tested today —
 * wireDbContext/wireDI/wirePermissionSeeder/wireWebhookEvents/wireWebhookRegistry/
 * wireMenuProviderItem have only ever been exercised by running the generator
 * (the Task 9 end-to-end sweep). This is therefore the first test file in the
 * repo that touches the filesystem. It stays inside the established conventions
 * otherwise: vitest, one topic-named file under tests/, a scope-explaining
 * header, and fixtures built by rendering the *real* Task 2 templates through
 * the same renderTemplate + createNamingContext path the generator uses (the
 * approach templates.custom-fields-catalog.test.ts established), so a template
 * edit can never silently drift away from what these wirers append to. All I/O
 * is confined to a per-run mkdtemp directory under os.tmpdir().
 *
 * These wirers are splice logic over C# text, and the failure mode that matters
 * (a malformed primary-constructor parameter list, or a HandledKeys entry that
 * never gets added) only shows up in the assembled file — so the assertions
 * below pin whole rendered regions, not isolated substrings.
 */
import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "fs";
import { tmpdir } from "os";
import {
  wireEntityTypeCatalogEntry,
  wireEntityExistenceCheckerEntry,
  wireEntityTypeRegistryDI,
} from "../src/generators/backend/feature-wirers.js";
import { renderTemplate } from "../src/utils/template-engine.js";
import { normalizeEndings } from "../src/utils/file-ops.js";
import { createNamingContext } from "../src/utils/naming.js";

const templatesDir = join(dirname(fileURLToPath(import.meta.url)), "..", "templates");
const roots: string[] = [];

afterAll(() => {
  for (const r of roots) rmSync(r, { recursive: true, force: true });
});

/**
 * A throwaway {Module}.Application directory, per test.
 *
 * Deliberately does NOT pre-create `Services/`: module-generator.ts only creates
 * that directory when the module was generated WITH custom fields (line 167), so
 * on a --no-custom-fields / pre-Phase-6 module — the exact case the from-scratch
 * branch exists for — it is absent and the wirer has to create it itself.
 */
function newAppDir(): string {
  const root = mkdtempSync(join(tmpdir(), "scripe-task3-"));
  roots.push(root);
  return root;
}

/**
 * Seed an app dir with exactly what `new-module {Module} --entity {Entity}`
 * emits today (Task 2 output): a 1-key catalog, a 1-param checker, and an
 * Application DI that already carries the registration block.
 */
function seedFromTemplates(
  appDir: string,
  module: ReturnType<typeof createNamingContext>,
  entity: ReturnType<typeof createNamingContext>,
  withCustomFields = true
): void {
  const context = {
    module,
    entity,
    entityTypeModulePrefix: module.name.toLowerCase(),
    cacheable: true,
    withNoEntity: false,
    withWebhooks: false,
    withCustomFields,
  };
  const write = (rel: string, tpl: string) =>
    writeFileSync(
      join(appDir, rel),
      normalizeEndings(renderTemplate(templatesDir, `backend/module/${tpl}`, context), true),
      "utf-8"
    );

  if (withCustomFields) {
    mkdirSync(join(appDir, "Services"), { recursive: true });
    write(`${module.name}EntityTypeCatalog.cs`, "EntityTypeCatalog.cs.hbs");
    write(join("Services", `${module.name}EntityExistenceChecker.cs`), "EntityExistenceChecker.cs.hbs");
  }
  write("DependencyInjection.cs", "ApplicationDI.cs.hbs");
}

const read = (p: string) => readFileSync(p, "utf-8").replace(/\r\n/g, "\n");

// Compound module name on purpose: "WorkOrder".toLowerCase() ("workorder")
// diverges from kebabName ("work-order"), so every key assertion below also
// pins that the wirers derive entityTypeModulePrefix the same way Task 1/2 do.
const workOrder = createNamingContext("WorkOrder");
const line = createNamingContext("WorkOrderLine");
const note = createNamingContext("WorkOrderNote");
const attachment = createNamingContext("WorkOrderAttachment");

describe("wireEntityTypeCatalogEntry — appending to an existing catalog", () => {
  let appDir: string;
  let catalogPath: string;

  beforeEach(() => {
    appDir = newAppDir();
    seedFromTemplates(appDir, workOrder, line);
    catalogPath = join(appDir, "WorkOrderEntityTypeCatalog.cs");
  });

  it("appends the new key after the last existing registry.Register line, leaving the first untouched", () => {
    wireEntityTypeCatalogEntry(catalogPath, workOrder, note);

    expect(read(catalogPath)).toContain(
      '        registry.Register("workorder.work-order-line", "WorkOrder", "WorkOrderLine", "WorkOrderLine", "work-order-lines");\n' +
        '        registry.Register("workorder.work-order-note", "WorkOrder", "WorkOrderNote", "WorkOrderNote", "work-order-notes");\n' +
        "    }"
    );
  });

  it("keeps appending in order for entity #3", () => {
    wireEntityTypeCatalogEntry(catalogPath, workOrder, note);
    wireEntityTypeCatalogEntry(catalogPath, workOrder, attachment);

    const keys = [...read(catalogPath).matchAll(/registry\.Register\("([^"]+)"/g)].map((m) => m[1]);
    expect(keys).toEqual([
      "workorder.work-order-line",
      "workorder.work-order-note",
      "workorder.work-order-attachment",
    ]);
  });

  it("uses the un-hyphenated module prefix, never module.kebabName", () => {
    wireEntityTypeCatalogEntry(catalogPath, workOrder, note);
    expect(read(catalogPath)).toContain('"workorder.work-order-note"');
    expect(read(catalogPath)).not.toContain('"work-order.work-order-note"');
  });

  it("is a byte-identical no-op on re-run (same new-feature command twice)", () => {
    wireEntityTypeCatalogEntry(catalogPath, workOrder, note);
    const after = readFileSync(catalogPath);
    wireEntityTypeCatalogEntry(catalogPath, workOrder, note);
    expect(readFileSync(catalogPath).equals(after)).toBe(true);
  });

  it("the idempotency guard is quoted on both sides, so a key that prefixes another still gets added", () => {
    // "workorder.work-order" is a strict prefix of the already-registered
    // "workorder.work-order-line": an unquoted `includes` guard would wrongly
    // treat this distinct entity as already present and silently skip it.
    const workOrderEntity = createNamingContext("WorkOrder");
    wireEntityTypeCatalogEntry(catalogPath, workOrder, workOrderEntity);

    const keys = [...read(catalogPath).matchAll(/registry\.Register\("([^"]+)"/g)].map((m) => m[1]);
    expect(keys).toEqual(["workorder.work-order-line", "workorder.work-order"]);
  });

  it("does not add a second DisplayNameAr TODO — the template already wrote one", () => {
    wireEntityTypeCatalogEntry(catalogPath, workOrder, note);
    expect(read(catalogPath).match(/TODO: DisplayNameAr/g)).toHaveLength(1);
  });

  it("does not re-patch Application DI on the append path", () => {
    const diPath = join(appDir, "DependencyInjection.cs");
    const before = readFileSync(diPath);
    wireEntityTypeCatalogEntry(catalogPath, workOrder, note);
    expect(readFileSync(diPath).equals(before)).toBe(true);
  });
});

describe("wireEntityTypeCatalogEntry — appending to a HAND-WRITTEN catalog", () => {
  /**
   * Verbatim shape of the shipped WorkManagementEntityTypeCatalog.cs: real
   * Arabic display names, and therefore no DisplayNameAr TODO anywhere in the
   * file. An appended line carries an English placeholder in an Ar field — the
   * exact failure mode Phase 5 had to fix by hand in
   * ResourceSchedulingBookingPermissionProvider.cs — so it must not land
   * unmarked just because this file was not generated by the CLI.
   */
  function seedHandWritten(appDir: string): string {
    const path = join(appDir, "WorkManagementEntityTypeCatalog.cs");
    writeFileSync(
      path,
      normalizeEndings(
        [
          "using Core.Application.Abstractions;",
          "",
          "namespace WorkManagement.Application;",
          "",
          "public sealed class WorkManagementEntityTypeCatalog : IEntityTypeCatalog",
          "{",
          "    public void Register(IEntityTypeRegistry registry)",
          "    {",
          '        registry.Register("workmanagement.work-item", "WorkManagement", "Work Item", "بند العمل", "work-items");',
          "    }",
          "}",
          "",
        ].join("\n"),
        true
      ),
      "utf-8"
    );
    return path;
  }

  const workManagement = createNamingContext("WorkManagement");

  it("marks the appended line with its own DisplayNameAr TODO", () => {
    const path = seedHandWritten(newAppDir());
    wireEntityTypeCatalogEntry(path, workManagement, createNamingContext("WorkLog"));
    const content = read(path);

    expect(content).toContain(
      "        // TODO: DisplayNameAr repeats DisplayNameEn on generator-appended\n" +
        "        // registrations -- the generator cannot translate an arbitrary entity\n" +
        "        // name. Replace with a real Arabic translation before it ships.\n" +
        '        registry.Register("workmanagement.work-log", "WorkManagement", "WorkLog", "WorkLog", "work-logs");'
    );
    // The hand-written entry's genuine translation is left alone.
    expect(content).toContain('"Work Item", "بند العمل"');
  });

  it("adds the note once per file, not once per appended entity", () => {
    const path = seedHandWritten(newAppDir());
    wireEntityTypeCatalogEntry(path, workManagement, createNamingContext("WorkLog"));
    wireEntityTypeCatalogEntry(path, workManagement, createNamingContext("WorkNote"));

    expect(read(path).match(/TODO: DisplayNameAr/g)).toHaveLength(1);
    const keys = [...read(path).matchAll(/registry\.Register\("([^"]+)"/g)].map((m) => m[1]);
    expect(keys).toEqual([
      "workmanagement.work-item",
      "workmanagement.work-log",
      "workmanagement.work-note",
    ]);
  });

  it("still no-ops on re-run once the marked line is in place", () => {
    const path = seedHandWritten(newAppDir());
    wireEntityTypeCatalogEntry(path, workManagement, createNamingContext("WorkLog"));
    const after = readFileSync(path);
    wireEntityTypeCatalogEntry(path, workManagement, createNamingContext("WorkLog"));
    expect(readFileSync(path).equals(after)).toBe(true);
  });
});

describe("wireEntityExistenceCheckerEntry — appending to an existing checker", () => {
  let appDir: string;
  let checkerPath: string;

  beforeEach(() => {
    appDir = newAppDir();
    seedFromTemplates(appDir, workOrder, line);
    checkerPath = join(appDir, "Services", "WorkOrderEntityExistenceChecker.cs");
  });

  it("1 → 2 constructor parameters: comma is appended to the previously-last parameter", () => {
    wireEntityExistenceCheckerEntry(checkerPath, workOrder, note);

    expect(read(checkerPath)).toContain(
      "public sealed class WorkOrderEntityExistenceChecker(\n" +
        "    IWorkOrderLineRepository workOrderLines,\n" +
        "    IWorkOrderNoteRepository workOrderNotes\n" +
        ") : IEntityExistenceChecker"
    );
  });

  it("2 → 3 constructor parameters: same rule holds once a comma-separated list exists", () => {
    wireEntityExistenceCheckerEntry(checkerPath, workOrder, note);
    wireEntityExistenceCheckerEntry(checkerPath, workOrder, attachment);

    expect(read(checkerPath)).toContain(
      "public sealed class WorkOrderEntityExistenceChecker(\n" +
        "    IWorkOrderLineRepository workOrderLines,\n" +
        "    IWorkOrderNoteRepository workOrderNotes,\n" +
        "    IWorkOrderAttachmentRepository workOrderAttachments\n" +
        ") : IEntityExistenceChecker"
    );
    // No stray/duplicated separators anywhere in the parameter list.
    expect(read(checkerPath)).not.toMatch(/,\s*,/);
    expect(read(checkerPath)).not.toMatch(/,\s*\)\s*:\s*IEntityExistenceChecker/);
  });

  it("adds the key to HandledKeys — load-bearing, EntityExistenceRegistry routes on it", () => {
    wireEntityExistenceCheckerEntry(checkerPath, workOrder, note);

    expect(read(checkerPath)).toContain(
      'public IReadOnlyList<string> HandledKeys { get; } = ["workorder.work-order-line", "workorder.work-order-note"];'
    );
  });

  it("adds the switch arm immediately above the default arm, at the default arm's indent", () => {
    wireEntityExistenceCheckerEntry(checkerPath, workOrder, note);

    expect(read(checkerPath)).toContain(
      '            "workorder.work-order-line" => await workOrderLines.GetByIdAsync(entityId, ct) is not null,\n' +
        '            "workorder.work-order-note" => await workOrderNotes.GetByIdAsync(entityId, ct) is not null,\n' +
        "            _ => false,"
    );
  });

  it("adds the new key to the current Core batch existence switch", () => {
    wireEntityExistenceCheckerEntry(checkerPath, workOrder, note);
    const content = read(checkerPath);

    expect(content).toContain(
      '"workorder.work-order-note" => (await workOrderNotes.FindAsync(e => entityIds.Contains(e.Id), ct))'
    );
    expect(content).toContain(".Select(e => e.Id).ToList(),");
  });

  it("keeps constructor parameters, HandledKeys and switch arms in lockstep", () => {
    wireEntityExistenceCheckerEntry(checkerPath, workOrder, note);
    wireEntityExistenceCheckerEntry(checkerPath, workOrder, attachment);
    const content = read(checkerPath);

    const params = [...content.matchAll(/I(\w+)Repository (\w+)/g)].map((m) => m[2]);
    // Note the `get;` inside the property header: the list has to be captured
    // by its brackets, not by "up to the next semicolon".
    const handledBlock = /HandledKeys\s*\{\s*get;\s*\}\s*=\s*\[([\s\S]*?)\]/.exec(content)?.[1] ?? "";
    const handled = [...handledBlock.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    const arms = [...content.matchAll(/"([^"]+)" => await (\w+)\.GetByIdAsync/g)];

    expect(params).toEqual(["workOrderLines", "workOrderNotes", "workOrderAttachments"]);
    expect(handled).toEqual([
      "workorder.work-order-line",
      "workorder.work-order-note",
      "workorder.work-order-attachment",
    ]);
    expect(arms.map((m) => m[1])).toEqual(handled);
    expect(arms.map((m) => m[2])).toEqual(params);
  });

  it("is a byte-identical no-op on re-run", () => {
    wireEntityExistenceCheckerEntry(checkerPath, workOrder, note);
    const after = readFileSync(checkerPath);
    wireEntityExistenceCheckerEntry(checkerPath, workOrder, note);
    expect(readFileSync(checkerPath).equals(after)).toBe(true);
  });

  it("handles the multi-line, trailing-comma HandledKeys layout the hand-written modules use", () => {
    // Verbatim shape of the shipped
    // ResourceSchedulingBookingEntityExistenceChecker.cs (4 keys, multi-line
    // HandledKeys with a trailing comma, 4 constructor parameters).
    const rsbDir = newAppDir();
    mkdirSync(join(rsbDir, "Services"), { recursive: true });
    const rsb = createNamingContext("ResourceSchedulingBooking");
    const path = join(rsbDir, "Services", "ResourceSchedulingBookingEntityExistenceChecker.cs");
    writeFileSync(
      path,
      normalizeEndings(
        [
          "using Core.Application.Abstractions;",
          "using ResourceSchedulingBooking.Domain.Interfaces;",
          "",
          "namespace ResourceSchedulingBooking.Application.Services;",
          "",
          "public sealed class ResourceSchedulingBookingEntityExistenceChecker(",
          "    ISchedulableResourceRepository schedulableResources,",
          "    IReservationRepository reservations",
          ") : IEntityExistenceChecker",
          "{",
          "    public IReadOnlyList<string> HandledKeys { get; } =",
          "    [",
          '        "resourceschedulingbooking.schedulable-resource",',
          '        "resourceschedulingbooking.reservation",',
          "    ];",
          "",
          "    public async Task<bool> ExistsAsync(string entityTypeKey, Guid entityId, Guid? tenantId, CancellationToken ct)",
          "    {",
          "        return entityTypeKey switch",
          "        {",
          '            "resourceschedulingbooking.schedulable-resource" => await schedulableResources.GetByIdAsync(entityId, ct) is not null,',
          '            "resourceschedulingbooking.reservation" => await reservations.GetByIdAsync(entityId, ct) is not null,',
          "            _ => false,",
          "        };",
          "    }",
          "",
          "    public async Task<IReadOnlySet<Guid>> ExistsBatchAsync(string entityTypeKey, IReadOnlyCollection<Guid> entityIds, Guid? tenantId, CancellationToken ct)",
          "    {",
          "        IReadOnlyList<Guid> found = entityTypeKey switch",
          "        {",
          '            "resourceschedulingbooking.schedulable-resource" => (await schedulableResources.FindAsync(e => entityIds.Contains(e.Id), ct)).Select(e => e.Id).ToList(),',
          '            "resourceschedulingbooking.reservation" => (await reservations.FindAsync(e => entityIds.Contains(e.Id), ct)).Select(e => e.Id).ToList(),',
          "            _ => [],",
          "        };",
          "        return found.ToHashSet();",
          "    }",
          "}",
          "",
        ].join("\n"),
        true
      ),
      "utf-8"
    );

    wireEntityExistenceCheckerEntry(path, rsb, createNamingContext("Blackout"));
    const content = read(path);

    expect(content).toContain(
      "    ISchedulableResourceRepository schedulableResources,\n" +
        "    IReservationRepository reservations,\n" +
        "    IBlackoutRepository blackouts\n" +
        ") : IEntityExistenceChecker"
    );
    // Multi-line layout preserved, not collapsed onto one line.
    expect(content).toContain(
      '        "resourceschedulingbooking.reservation",\n' +
        '        "resourceschedulingbooking.blackout",\n' +
        "    ];"
    );
    expect(content).toContain(
      '            "resourceschedulingbooking.blackout" => await blackouts.GetByIdAsync(entityId, ct) is not null,\n' +
        "            _ => false,"
    );
  });

  it("never duplicates a constructor parameter that is already declared", () => {
    // A hand-written checker can already inject a repository without yet
    // handling its key; a second parameter would be a compile error, so the
    // existing declaration is reused for the switch arm instead.
    const dir = newAppDir();
    mkdirSync(join(dir, "Services"), { recursive: true });
    const path = join(dir, "Services", "EdgeEntityExistenceChecker.cs");
    writeFileSync(
      path,
      normalizeEndings(
        [
          "using Core.Application.Abstractions;",
          "using Edge.Domain.Interfaces;",
          "",
          "namespace Edge.Application.Services;",
          "",
          "public sealed class EdgeEntityExistenceChecker(",
          "    IAlphaRepository alphas,",
          "    IGammaRepository gammaRows",
          ") : IEntityExistenceChecker",
          "{",
          '    public IReadOnlyList<string> HandledKeys { get; } = ["edge.alpha"];',
          "",
          "    public async Task<bool> ExistsAsync(string entityTypeKey, Guid entityId, Guid? tenantId, CancellationToken ct)",
          "    {",
          "        return entityTypeKey switch",
          "        {",
          '            "edge.alpha" => await alphas.GetByIdAsync(entityId, ct) is not null,',
          "            _ => false,",
          "        };",
          "    }",
          "",
          "    public async Task<IReadOnlySet<Guid>> ExistsBatchAsync(string entityTypeKey, IReadOnlyCollection<Guid> entityIds, Guid? tenantId, CancellationToken ct)",
          "    {",
          "        IReadOnlyList<Guid> found = entityTypeKey switch",
          "        {",
          '            "edge.alpha" => (await alphas.FindAsync(e => entityIds.Contains(e.Id), ct)).Select(e => e.Id).ToList(),',
          "            _ => [],",
          "        };",
          "        return found.ToHashSet();",
          "    }",
          "}",
          "",
        ].join("\n"),
        true
      ),
      "utf-8"
    );

    wireEntityExistenceCheckerEntry(path, createNamingContext("Edge"), createNamingContext("Gamma"));
    const content = read(path);

    expect(content.match(/IGammaRepository/g)).toHaveLength(1);
    expect(content).toContain('"edge.gamma" => await gammaRows.GetByIdAsync(entityId, ct) is not null,');
  });

  it("throws without writing when the file is not a recognizable checker", () => {
    const dir = newAppDir();
    mkdirSync(join(dir, "Services"), { recursive: true });
    const path = join(dir, "Services", "BrokenEntityExistenceChecker.cs");
    const junk = "namespace Broken.Application.Services;\r\n\r\npublic sealed class Nothing { }\r\n";
    writeFileSync(path, junk, "utf-8");

    expect(() =>
      wireEntityExistenceCheckerEntry(path, createNamingContext("Broken"), createNamingContext("Thing"))
    ).toThrow(/primary-constructor parameter list/);
    // A half-spliced checker would not compile: nothing is written at all.
    expect(readFileSync(path, "utf-8")).toBe(junk);
  });

  it("fails closed without writing when an existing checker lacks current Core batch support", () => {
    const dir = newAppDir();
    mkdirSync(join(dir, "Services"), { recursive: true });
    const path = join(dir, "Services", "LegacyEntityExistenceChecker.cs");
    const legacy = normalizeEndings(
      [
        "using Core.Application.Abstractions;",
        "using Legacy.Domain.Interfaces;",
        "",
        "namespace Legacy.Application.Services;",
        "",
        "public sealed class LegacyEntityExistenceChecker(IAlphaRepository alphas) : IEntityExistenceChecker",
        "{",
        '    public IReadOnlyList<string> HandledKeys { get; } = ["legacy.alpha"];',
        "    public async Task<bool> ExistsAsync(string entityTypeKey, Guid entityId, Guid? tenantId, CancellationToken ct)",
        "    {",
        "        return entityTypeKey switch",
        "        {",
        '            "legacy.alpha" => await alphas.GetByIdAsync(entityId, ct) is not null,',
        "            _ => false,",
        "        };",
        "    }",
        "}",
        "",
      ].join("\n"),
      true
    );
    writeFileSync(path, legacy, "utf-8");

    expect(() =>
      wireEntityExistenceCheckerEntry(path, createNamingContext("Legacy"), createNamingContext("Gamma"))
    ).toThrow(/current Core requires ExistsBatchAsync/);
    expect(readFileSync(path, "utf-8")).toBe(legacy);
  });
});

describe("from-scratch path — module predates Phase 6 (or used --no-custom-fields)", () => {
  let appDir: string;
  let catalogPath: string;
  let checkerPath: string;
  let diPath: string;

  beforeEach(() => {
    appDir = newAppDir();
    // withCustomFields:false ⇒ no catalog, no checker, and an Application DI
    // rendered without the Task 2 registration block.
    seedFromTemplates(appDir, workOrder, line, false);
    catalogPath = join(appDir, "WorkOrderEntityTypeCatalog.cs");
    checkerPath = join(appDir, "Services", "WorkOrderEntityExistenceChecker.cs");
    diPath = join(appDir, "DependencyInjection.cs");
  });

  it("the fixture really is a pre-Phase-6 Application DI", () => {
    expect(existsSync(catalogPath)).toBe(false);
    expect(existsSync(checkerPath)).toBe(false);
    expect(read(diPath)).not.toContain("IEntityTypeCatalog");
    // …and, as on a real --no-custom-fields module, Application/Services does
    // not exist either.
    expect(existsSync(join(appDir, "Services"))).toBe(false);
  });

  it("creates the Application/Services directory it writes the checker into", () => {
    // Regression: writeFileSync alone throws ENOENT here, and because
    // feature-generator.ts wraps each wirer in try/catch the failure would
    // surface only as a warning — leaving a module with a registered catalog,
    // a patched DI, and no checker class for the DI to resolve.
    expect(() => wireEntityExistenceCheckerEntry(checkerPath, workOrder, note)).not.toThrow();
    expect(existsSync(checkerPath)).toBe(true);
  });

  it("creates a catalog matching what EntityTypeCatalog.cs.hbs would have emitted", () => {
    wireEntityTypeCatalogEntry(catalogPath, workOrder, note);

    const fromTemplate = normalizeEndings(
      renderTemplate(templatesDir, "backend/module/EntityTypeCatalog.cs.hbs", {
        module: workOrder,
        entity: note,
        entityTypeModulePrefix: workOrder.name.toLowerCase(),
        withCustomFields: true,
        withNoEntity: false,
      }),
      true
    ).replace(/\r\n/g, "\n");

    expect(read(catalogPath)).toBe(fromTemplate);
  });

  it("creates a checker matching what EntityExistenceChecker.cs.hbs would have emitted", () => {
    wireEntityExistenceCheckerEntry(checkerPath, workOrder, note);

    const fromTemplate = normalizeEndings(
      renderTemplate(templatesDir, "backend/module/EntityExistenceChecker.cs.hbs", {
        module: workOrder,
        entity: note,
        entityTypeModulePrefix: workOrder.name.toLowerCase(),
        withCustomFields: true,
        withNoEntity: false,
      }),
      true
    ).replace(/\r\n/g, "\n");

    expect(read(checkerPath)).toBe(fromTemplate);
  });

  it("patches the pre-existing Application DI with both registrations and both usings", () => {
    wireEntityTypeCatalogEntry(catalogPath, workOrder, note);
    const di = read(diPath);

    expect(di).toContain("using Core.Application.Abstractions;");
    // The checker lives in WorkOrder.Application.Services, a child of this
    // file's own WorkOrder.Application namespace — a parent namespace does not
    // see a child's types implicitly, so this using is required (CS0246).
    expect(di).toContain("using WorkOrder.Application.Services;");
    expect(di).toContain(
      "        services.AddSingleton<IEntityTypeCatalog, WorkOrderEntityTypeCatalog>();\n" +
        "        services.AddScoped<IEntityExistenceChecker, WorkOrderEntityExistenceChecker>();\n" +
        "\n        return services;"
    );
  });

  it("patches DI exactly once — not again when entity #2 is appended", () => {
    wireEntityTypeCatalogEntry(catalogPath, workOrder, note);
    const afterFirst = readFileSync(diPath);

    wireEntityTypeCatalogEntry(catalogPath, workOrder, attachment);
    expect(readFileSync(diPath).equals(afterFirst)).toBe(true);
    expect(read(diPath).match(/AddSingleton<IEntityTypeCatalog/g)).toHaveLength(1);
  });

  it("the both-missing-from-scratch sequence registers exactly one of each — never a double registration", () => {
    // Real generator call order (feature-generator.ts step 7): catalog wirer
    // first, then checker wirer, both unconditionally calling
    // wireEntityTypeRegistryDI when Application DI exists (see the comments on
    // both from-scratch branches above). Correctness here rests entirely on
    // wireEntityTypeRegistryDI's own needsCatalog/needsChecker guards: the
    // catalog wirer's call adds *both* lines (nothing was registered yet), so
    // the checker wirer's own call must find both already present and no-op.
    // A "byte-identical on re-run" check (see the sibling test below) would
    // NOT catch a regression here — if this first run over-registered, a
    // second identical run's own idempotency guard would still report "no
    // further changes" and mask it. Only a direct count on the first run's
    // output pins "exactly one", which is what this test does.
    wireEntityTypeCatalogEntry(catalogPath, workOrder, note);
    wireEntityExistenceCheckerEntry(checkerPath, workOrder, note);

    const di = read(diPath);
    expect(di.match(/AddSingleton<IEntityTypeCatalog/g)).toHaveLength(1);
    expect(di.match(/AddScoped<IEntityExistenceChecker/g)).toHaveLength(1);
    expect(di.match(/using Core\.Application\.Abstractions;/g)).toHaveLength(1);
    expect(di.match(/using WorkOrder\.Application\.Services;/g)).toHaveLength(1);
  });

  it("the whole from-scratch sequence is a byte-identical no-op on re-run", () => {
    wireEntityTypeCatalogEntry(catalogPath, workOrder, note);
    wireEntityExistenceCheckerEntry(checkerPath, workOrder, note);
    const snapshot = [catalogPath, checkerPath, diPath].map((p) => readFileSync(p));

    wireEntityTypeCatalogEntry(catalogPath, workOrder, note);
    wireEntityExistenceCheckerEntry(checkerPath, workOrder, note);

    expect([catalogPath, checkerPath, diPath].map((p, i) => readFileSync(p).equals(snapshot[i]))).toEqual([
      true,
      true,
      true,
    ]);
  });

  it("from scratch then append behaves exactly like the Task-2-seeded append path", () => {
    wireEntityTypeCatalogEntry(catalogPath, workOrder, line);
    wireEntityExistenceCheckerEntry(checkerPath, workOrder, line);
    wireEntityTypeCatalogEntry(catalogPath, workOrder, note);
    wireEntityExistenceCheckerEntry(checkerPath, workOrder, note);

    const seeded = newAppDir();
    seedFromTemplates(seeded, workOrder, line);
    wireEntityTypeCatalogEntry(join(seeded, "WorkOrderEntityTypeCatalog.cs"), workOrder, note);
    wireEntityExistenceCheckerEntry(
      join(seeded, "Services", "WorkOrderEntityExistenceChecker.cs"),
      workOrder,
      note
    );

    expect(read(catalogPath)).toBe(read(join(seeded, "WorkOrderEntityTypeCatalog.cs")));
    expect(read(checkerPath)).toBe(read(join(seeded, "Services", "WorkOrderEntityExistenceChecker.cs")));
  });
});

describe("wireEntityTypeRegistryDI — the two registrations are guarded independently", () => {
  /**
   * Verbatim shape of Hrms.Application/DependencyInjection.cs (and, identically,
   * OrganizationCore's and PartyKernel's): an IEntityExistenceChecker
   * registration and both usings already present, but **no** IEntityTypeCatalog
   * registration and no catalog file — those three modules predate the
   * per-module-catalog convention and declare their keys in the central
   * CoreEntityTypeCatalog. A single shared guard reads this as "nothing
   * registered yet".
   */
  function seedCheckerOnlyDi(appDir: string, module: ReturnType<typeof createNamingContext>): string {
    const diPath = join(appDir, "DependencyInjection.cs");
    writeFileSync(
      diPath,
      normalizeEndings(
        [
          "using System.Reflection;",
          "using Core.Application.Abstractions;",
          "using Microsoft.Extensions.DependencyInjection;",
          `using ${module.name}.Application.Services;`,
          "",
          `namespace ${module.name}.Application;`,
          "",
          "public static class DependencyInjection",
          "{",
          `    public static IServiceCollection Add${module.name}Application(`,
          "        this IServiceCollection services)",
          "    {",
          "        // Answers IEntityExistenceRegistry lookups for this module's entity types",
          "        // (see CoreEntityTypeCatalog for the registered keys).",
          `        services.AddScoped<IEntityExistenceChecker, ${module.name}EntityExistenceChecker>();`,
          "",
          "        return services;",
          "    }",
          "}",
          "",
        ].join("\n"),
        true
      ),
      "utf-8"
    );
    return diPath;
  }

  const hrms = createNamingContext("Hrms");

  it("checker already registered, catalog not: adds only the catalog line, never a duplicate checker", () => {
    const appDir = newAppDir();
    const diPath = seedCheckerOnlyDi(appDir, hrms);

    wireEntityTypeRegistryDI(diPath, hrms);
    const di = read(diPath);

    expect(di.match(/AddScoped<IEntityExistenceChecker/g)).toHaveLength(1);
    expect(di.match(/AddSingleton<IEntityTypeCatalog/g)).toHaveLength(1);
    expect(di).toContain("services.AddSingleton<IEntityTypeCatalog, HrmsEntityTypeCatalog>();");
    // The pre-existing, hand-maintained registration and its comment survive.
    expect(di).toContain(
      "        // (see CoreEntityTypeCatalog for the registered keys).\n" +
        "        services.AddScoped<IEntityExistenceChecker, HrmsEntityExistenceChecker>();"
    );
  });

  it("the same thing through the real entry point: a from-scratch catalog on an Hrms-shaped module", () => {
    // The reachable path: `scripe new-feature Hrms Foo` finds no
    // HrmsEntityTypeCatalog.cs, takes the from-scratch branch, and patches DI.
    const appDir = newAppDir();
    const diPath = seedCheckerOnlyDi(appDir, hrms);
    const catalogPath = join(appDir, "HrmsEntityTypeCatalog.cs");

    wireEntityTypeCatalogEntry(catalogPath, hrms, createNamingContext("StaffMember"));

    expect(read(diPath).match(/AddScoped<IEntityExistenceChecker/g)).toHaveLength(1);
    expect(read(diPath)).toContain("services.AddSingleton<IEntityTypeCatalog, HrmsEntityTypeCatalog>();");
    expect(read(catalogPath)).toContain('registry.Register("hrms.staff-member"');
  });

  it("mirror case — catalog registered, checker not: adds only the checker line and its using", () => {
    const appDir = newAppDir();
    seedFromTemplates(appDir, workOrder, line, true);
    const diPath = join(appDir, "DependencyInjection.cs");

    // Strip the checker registration and its using, leaving the catalog's.
    writeFileSync(
      diPath,
      readFileSync(diPath, "utf-8")
        .replace(/^.*AddScoped<IEntityExistenceChecker.*\r?\n/m, "")
        .replace(/^using WorkOrder\.Application\.Services;\r?\n/m, ""),
      "utf-8"
    );
    expect(read(diPath)).not.toContain("IEntityExistenceChecker");

    wireEntityTypeRegistryDI(diPath, workOrder);
    const di = read(diPath);

    expect(di.match(/AddSingleton<IEntityTypeCatalog/g)).toHaveLength(1);
    expect(di.match(/AddScoped<IEntityExistenceChecker/g)).toHaveLength(1);
    expect(di).toContain("using WorkOrder.Application.Services;");
  });

  it("a from-scratch checker gets registered even when the catalog took its append branch", () => {
    // The catalog exists, so wireEntityTypeCatalogEntry appends and never
    // touches DI. Without the checker branch patching DI itself, the checker
    // class would exist and never resolve — every existence check for the
    // module silently returning false.
    const appDir = newAppDir();
    seedFromTemplates(appDir, workOrder, line, true);
    const diPath = join(appDir, "DependencyInjection.cs");
    const checkerPath = join(appDir, "Services", "WorkOrderEntityExistenceChecker.cs");
    rmSync(checkerPath);
    writeFileSync(
      diPath,
      readFileSync(diPath, "utf-8")
        .replace(/^.*AddScoped<IEntityExistenceChecker.*\r?\n/m, "")
        .replace(/^using WorkOrder\.Application\.Services;\r?\n/m, ""),
      "utf-8"
    );

    wireEntityTypeCatalogEntry(join(appDir, "WorkOrderEntityTypeCatalog.cs"), workOrder, note);
    wireEntityExistenceCheckerEntry(checkerPath, workOrder, note);

    expect(existsSync(checkerPath)).toBe(true);
    const di = read(diPath);
    expect(di).toContain("services.AddScoped<IEntityExistenceChecker, WorkOrderEntityExistenceChecker>();");
    expect(di).toContain("using WorkOrder.Application.Services;");
    expect(di.match(/AddSingleton<IEntityTypeCatalog/g)).toHaveLength(1);
  });
});

describe("wireEntityTypeRegistryDI", () => {
  it("is idempotent once the registration exists", () => {
    const appDir = newAppDir();
    seedFromTemplates(appDir, workOrder, line, false);
    const diPath = join(appDir, "DependencyInjection.cs");

    wireEntityTypeRegistryDI(diPath, workOrder);
    const after = readFileSync(diPath);
    wireEntityTypeRegistryDI(diPath, workOrder);
    expect(readFileSync(diPath).equals(after)).toBe(true);
  });

  it("no-ops on a DI already rendered with Task 2's registration block", () => {
    const appDir = newAppDir();
    seedFromTemplates(appDir, workOrder, line, true);
    const diPath = join(appDir, "DependencyInjection.cs");

    const before = readFileSync(diPath);
    wireEntityTypeRegistryDI(diPath, workOrder);
    expect(readFileSync(diPath).equals(before)).toBe(true);
  });

  it("throws without writing when there is no `return services;` to anchor on", () => {
    const appDir = newAppDir();
    const diPath = join(appDir, "DependencyInjection.cs");
    const junk = "namespace WorkOrder.Application;\r\n\r\npublic static class DependencyInjection { }\r\n";
    writeFileSync(diPath, junk, "utf-8");

    expect(() => wireEntityTypeRegistryDI(diPath, workOrder)).toThrow(/return services;/);
    expect(readFileSync(diPath, "utf-8")).toBe(junk);
  });
});
