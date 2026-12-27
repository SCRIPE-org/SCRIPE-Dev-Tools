/**
 * Coverage for the `scripe remove-feature` counterpart to Custom Fields Phase 6
 * Task 3: unwireEntityTypeCatalogEntry, unwireEntityExistenceCheckerEntry and
 * unwireEntityTypeRegistryDI.
 *
 * Without these, remove-feature left two things behind. The quiet one is a
 * phantom entry in {Module}EntityTypeCatalog.cs — an entity type still offered
 * in the Custom Fields workspace whose existence checks silently return false.
 * The loud one is {Module}EntityExistenceChecker.cs still declaring
 * `I{Entity}Repository` as a primary-constructor parameter *after* remove-feature
 * deleted that interface's file: CS0246, and the whole {Module}.Application
 * project stops compiling.
 *
 * Conventions follow the sibling feature-wirers.entity-type-catalog.test.ts
 * exactly — vitest, per-run mkdtemp under os.tmpdir(), and fixtures built by
 * rendering the *real* Task 2 templates through renderTemplate +
 * createNamingContext, so a template edit can never silently drift away from
 * what these un-wirers strip out. The strongest assertions here are round-trips:
 * wire an entity in, un-wire it out, and demand the bytes match the file the
 * generator produced before the wirer ever ran.
 */
import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "fs";
import { tmpdir } from "os";
import {
  wireEntityTypeCatalogEntry,
  wireEntityExistenceCheckerEntry,
} from "../src/generators/backend/feature-wirers.js";
import {
  unwireEntityTypeCatalogEntry,
  unwireEntityExistenceCheckerEntry,
  unwireEntityTypeRegistryDI,
} from "../src/commands/remove-feature-helpers.js";
import { renderTemplate } from "../src/utils/template-engine.js";
import { normalizeEndings } from "../src/utils/file-ops.js";
import { createNamingContext } from "../src/utils/naming.js";

const templatesDir = join(dirname(fileURLToPath(import.meta.url)), "..", "templates");
const roots: string[] = [];

afterAll(() => {
  for (const r of roots) rmSync(r, { recursive: true, force: true });
});

function newAppDir(): string {
  const root = mkdtempSync(join(tmpdir(), "scripe-unwire-"));
  roots.push(root);
  return root;
}

/** Exactly what `new-module {Module} --entity {Entity}` emits today. */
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

const workOrder = createNamingContext("WorkOrder");
const line = createNamingContext("WorkOrderLine");
const note = createNamingContext("WorkOrderNote");
const attachment = createNamingContext("WorkOrderAttachment");

interface Paths {
  appDir: string;
  servicesDir: string;
  catalogPath: string;
  checkerPath: string;
  diPath: string;
}

function paths(appDir: string, module = workOrder): Paths {
  return {
    appDir,
    servicesDir: join(appDir, "Services"),
    catalogPath: join(appDir, `${module.name}EntityTypeCatalog.cs`),
    checkerPath: join(appDir, "Services", `${module.name}EntityExistenceChecker.cs`),
    diPath: join(appDir, "DependencyInjection.cs"),
  };
}

/** The full remove-feature sequence, in the order remove-feature.ts runs it. */
function removeEntity(p: Paths, entity: ReturnType<typeof createNamingContext>, module = workOrder) {
  const catalog = unwireEntityTypeCatalogEntry(p.catalogPath, module, entity);
  const checker = unwireEntityExistenceCheckerEntry(p.checkerPath, module, entity);
  const di = unwireEntityTypeRegistryDI(
    p.diPath,
    module,
    { catalog: catalog.deleted, checker: checker.deleted },
    p.servicesDir
  );
  return { catalog, checker, di };
}

describe("removing one of several entities — the others survive intact", () => {
  let p: Paths;

  beforeEach(() => {
    p = paths(newAppDir());
    seedFromTemplates(p.appDir, workOrder, line);
    // Entity #2 and #3 arrive through new-feature, i.e. through the wirers.
    for (const e of [note, attachment]) {
      wireEntityTypeCatalogEntry(p.catalogPath, workOrder, e);
      wireEntityExistenceCheckerEntry(p.checkerPath, workOrder, e);
    }
  });

  it("drops only the removed key from the catalog, keeping the rest in order", () => {
    const result = removeEntity(p, note);

    expect(result.catalog).toEqual({ changed: true, deleted: false });
    expect(existsSync(p.catalogPath)).toBe(true);
    const keys = [...read(p.catalogPath).matchAll(/registry\.Register\("([^"]+)"/g)].map((m) => m[1]);
    expect(keys).toEqual(["workorder.work-order-line", "workorder.work-order-attachment"]);
  });

  it("drops the constructor parameter, HandledKeys entry and switch arm together", () => {
    removeEntity(p, note);
    const content = read(p.checkerPath);

    expect(content).not.toContain("IWorkOrderNoteRepository");
    expect(content).not.toContain("workorder.work-order-note");
    expect(content).toContain(
      "public sealed class WorkOrderEntityExistenceChecker(\n" +
        "    IWorkOrderLineRepository workOrderLines,\n" +
        "    IWorkOrderAttachmentRepository workOrderAttachments\n" +
        ") : IEntityExistenceChecker"
    );
    expect(content).toContain(
      'HandledKeys { get; } = ["workorder.work-order-line", "workorder.work-order-attachment"];'
    );
    expect(content).toContain(
      '            "workorder.work-order-line" => await workOrderLines.GetByIdAsync(entityId, ct) is not null,\n' +
        '            "workorder.work-order-attachment" => await workOrderAttachments.GetByIdAsync(entityId, ct) is not null,\n' +
        "            _ => false,"
    );
  });

  it("removing the last-declared entity leaves no trailing comma in the parameter list", () => {
    // C# collection expressions tolerate a trailing comma; parameter lists do
    // not — `IFooRepository foos,\n) : IEntityExistenceChecker` is CS1031.
    removeEntity(p, attachment);
    const content = read(p.checkerPath);

    expect(content).toContain(
      "public sealed class WorkOrderEntityExistenceChecker(\n" +
        "    IWorkOrderLineRepository workOrderLines,\n" +
        "    IWorkOrderNoteRepository workOrderNotes\n" +
        ") : IEntityExistenceChecker"
    );
    expect(content).not.toMatch(/,\s*\)\s*:\s*IEntityExistenceChecker/);
  });

  it("removing the first-declared entity keeps the list well-formed too", () => {
    removeEntity(p, line);
    const content = read(p.checkerPath);

    expect(content).toContain(
      "public sealed class WorkOrderEntityExistenceChecker(\n" +
        "    IWorkOrderNoteRepository workOrderNotes,\n" +
        "    IWorkOrderAttachmentRepository workOrderAttachments\n" +
        ") : IEntityExistenceChecker"
    );
    expect(content).not.toMatch(/\(\s*,/);
  });

  it("leaves Application DI untouched while any entity remains", () => {
    const before = readFileSync(p.diPath);
    const result = removeEntity(p, note);

    expect(result.di).toBe(false);
    expect(readFileSync(p.diPath).equals(before)).toBe(true);
  });

  it("keeps constructor parameters, HandledKeys and switch arms in lockstep", () => {
    removeEntity(p, note);
    const content = read(p.checkerPath);

    const params = [...content.matchAll(/I(\w+)Repository (\w+)/g)].map((m) => m[2]);
    const handledBlock = /HandledKeys\s*\{\s*get;\s*\}\s*=\s*\[([\s\S]*?)\]/.exec(content)?.[1] ?? "";
    const handled = [...handledBlock.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    const arms = [...content.matchAll(/"([^"]+)" => await (\w+)\.GetByIdAsync/g)];

    expect(params).toEqual(["workOrderLines", "workOrderAttachments"]);
    expect(handled).toEqual(["workorder.work-order-line", "workorder.work-order-attachment"]);
    expect(arms.map((m) => m[1])).toEqual(handled);
    expect(arms.map((m) => m[2])).toEqual(params);
  });
});

describe("wire → un-wire round-trip is byte-identical", () => {
  it("restores the exact bytes new-module emitted, for both files", () => {
    const p = paths(newAppDir());
    seedFromTemplates(p.appDir, workOrder, line);
    const seededCatalog = readFileSync(p.catalogPath);
    const seededChecker = readFileSync(p.checkerPath);
    const seededDi = readFileSync(p.diPath);

    wireEntityTypeCatalogEntry(p.catalogPath, workOrder, note);
    wireEntityExistenceCheckerEntry(p.checkerPath, workOrder, note);
    expect(readFileSync(p.catalogPath).equals(seededCatalog)).toBe(false);

    removeEntity(p, note);

    expect(readFileSync(p.catalogPath).equals(seededCatalog)).toBe(true);
    expect(readFileSync(p.checkerPath).equals(seededChecker)).toBe(true);
    expect(readFileSync(p.diPath).equals(seededDi)).toBe(true);
  });

  it("survives three wires and three un-wires in reverse order", () => {
    const p = paths(newAppDir());
    seedFromTemplates(p.appDir, workOrder, line);
    const seededCatalog = readFileSync(p.catalogPath);
    const seededChecker = readFileSync(p.checkerPath);

    for (const e of [note, attachment]) {
      wireEntityTypeCatalogEntry(p.catalogPath, workOrder, e);
      wireEntityExistenceCheckerEntry(p.checkerPath, workOrder, e);
    }
    removeEntity(p, attachment);
    removeEntity(p, note);

    expect(readFileSync(p.catalogPath).equals(seededCatalog)).toBe(true);
    expect(readFileSync(p.checkerPath).equals(seededChecker)).toBe(true);
  });
});

describe("removing the module's ONLY entity", () => {
  let p: Paths;

  beforeEach(() => {
    p = paths(newAppDir());
    seedFromTemplates(p.appDir, workOrder, line);
  });

  it("deletes both files — the state new-module --with-no-entity produces", () => {
    const result = removeEntity(p, line);

    expect(result.catalog).toEqual({ changed: true, deleted: true });
    expect(result.checker).toEqual({ changed: true, deleted: true });
    expect(existsSync(p.catalogPath)).toBe(false);
    expect(existsSync(p.checkerPath)).toBe(false);
  });

  it("removes both DI registrations and the now-dead section header", () => {
    expect(removeEntity(p, line).di).toBe(true);
    const di = read(p.diPath);

    expect(di).not.toContain("IEntityTypeCatalog");
    expect(di).not.toContain("IEntityExistenceChecker");
    expect(di).not.toContain("Entity-Type Registry");
    // The rest of the method survives, unshifted.
    expect(di).toContain(
      "    {\n" +
        "        services.AddScoped<IObjectMappingRule, Mapping.WorkOrderLineMappingRule>();\n" +
        "\n        return services;"
    );
  });

  it("drops `using {Module}.Application.Services;` once that namespace is empty", () => {
    // WorkManagement.Application/Services holds nothing but its checker: with
    // the checker deleted the namespace ceases to exist, and a using of a
    // non-existent namespace is CS0246 in its own right.
    removeEntity(p, line);
    expect(read(p.diPath)).not.toContain("using WorkOrder.Application.Services;");
  });

  it("keeps that using when the Services namespace still has other types", () => {
    // ResourceSchedulingBooking.Application/Services ships four other classes;
    // dropping the using there could break an unrelated registration.
    writeFileSync(
      join(p.servicesDir, "CapacityBucketAllocator.cs"),
      "namespace WorkOrder.Application.Services;\r\n\r\npublic sealed class CapacityBucketAllocator { }\r\n",
      "utf-8"
    );

    removeEntity(p, line);
    const di = read(p.diPath);

    expect(di).toContain("using WorkOrder.Application.Services;");
    expect(di).not.toContain("IEntityExistenceChecker");
  });
});

describe("idempotency and no-op safety", () => {
  it("a second remove-feature for the same entity changes nothing", () => {
    const p = paths(newAppDir());
    seedFromTemplates(p.appDir, workOrder, line);
    wireEntityTypeCatalogEntry(p.catalogPath, workOrder, note);
    wireEntityExistenceCheckerEntry(p.checkerPath, workOrder, note);

    removeEntity(p, note);
    const snapshot = [p.catalogPath, p.checkerPath, p.diPath].map((f) => readFileSync(f));

    const second = removeEntity(p, note);
    expect(second.catalog).toEqual({ changed: false, deleted: false });
    expect(second.checker).toEqual({ changed: false, deleted: false });
    expect(second.di).toBe(false);
    expect([p.catalogPath, p.checkerPath, p.diPath].map((f, i) => readFileSync(f).equals(snapshot[i]))).toEqual([
      true,
      true,
      true,
    ]);
  });

  it("re-running after the only entity was removed is a clean no-op, not a crash", () => {
    const p = paths(newAppDir());
    seedFromTemplates(p.appDir, workOrder, line);
    removeEntity(p, line);
    const di = readFileSync(p.diPath);

    const second = removeEntity(p, line);
    expect(second.catalog).toEqual({ changed: false, deleted: false });
    expect(second.checker).toEqual({ changed: false, deleted: false });
    expect(second.di).toBe(false);
    expect(readFileSync(p.diPath).equals(di)).toBe(true);
  });

  it("does nothing at all on a module generated with --no-custom-fields", () => {
    const p = paths(newAppDir());
    seedFromTemplates(p.appDir, workOrder, line, false);
    const before = readFileSync(p.diPath);

    const result = removeEntity(p, line);

    expect(result.catalog).toEqual({ changed: false, deleted: false });
    expect(result.checker).toEqual({ changed: false, deleted: false });
    expect(result.di).toBe(false);
    expect(readFileSync(p.diPath).equals(before)).toBe(true);
  });

  it("leaves an entity that was never registered — and its file — untouched", () => {
    const p = paths(newAppDir());
    seedFromTemplates(p.appDir, workOrder, line);
    const before = [p.catalogPath, p.checkerPath].map((f) => readFileSync(f));

    const result = removeEntity(p, createNamingContext("Unrelated"));

    expect(result.catalog.changed).toBe(false);
    expect(result.checker.changed).toBe(false);
    expect([p.catalogPath, p.checkerPath].map((f, i) => readFileSync(f).equals(before[i]))).toEqual([
      true,
      true,
    ]);
  });

  it("a key that prefixes another is not removed by mistake", () => {
    // "workorder.work-order" is a strict prefix of "workorder.work-order-line";
    // the un-wirer quotes both sides for the same reason the wirer's guard does.
    const p = paths(newAppDir());
    seedFromTemplates(p.appDir, workOrder, line);
    wireEntityTypeCatalogEntry(p.catalogPath, workOrder, workOrder);
    wireEntityExistenceCheckerEntry(p.checkerPath, workOrder, workOrder);

    removeEntity(p, workOrder);

    const keys = [...read(p.catalogPath).matchAll(/registry\.Register\("([^"]+)"/g)].map((m) => m[1]);
    expect(keys).toEqual(["workorder.work-order-line"]);
    expect(read(p.checkerPath)).toContain('"workorder.work-order-line"');
    expect(read(p.checkerPath)).toContain("IWorkOrderLineRepository workOrderLines");
  });
});

describe("the hand-written, multi-line layouts", () => {
  const rsb = createNamingContext("ResourceSchedulingBooking");

  /** Verbatim shape of the shipped ResourceSchedulingBooking pair. */
  function seedRsb(appDir: string): Paths {
    mkdirSync(join(appDir, "Services"), { recursive: true });
    const p = paths(appDir, rsb);
    writeFileSync(
      p.catalogPath,
      normalizeEndings(
        [
          "using Core.Application.Abstractions;",
          "",
          "namespace ResourceSchedulingBooking.Application;",
          "",
          "public sealed class ResourceSchedulingBookingEntityTypeCatalog : IEntityTypeCatalog",
          "{",
          "    public void Register(IEntityTypeRegistry registry)",
          "    {",
          '        registry.Register("resourceschedulingbooking.schedulable-resource", "ResourceSchedulingBooking", "Schedulable Resource", "المورد", "schedulable-resources");',
          '        registry.Register("resourceschedulingbooking.reservation", "ResourceSchedulingBooking", "Reservation", "الحجز", "reservations");',
          '        registry.Register("resourceschedulingbooking.blackout", "ResourceSchedulingBooking", "Blackout", "فترة", "blackouts");',
          "    }",
          "}",
          "",
        ].join("\n"),
        true
      ),
      "utf-8"
    );
    writeFileSync(
      p.checkerPath,
      normalizeEndings(
        [
          "using Core.Application.Abstractions;",
          "using ResourceSchedulingBooking.Domain.Interfaces;",
          "",
          "namespace ResourceSchedulingBooking.Application.Services;",
          "",
          "public sealed class ResourceSchedulingBookingEntityExistenceChecker(",
          "    ISchedulableResourceRepository schedulableResources,",
          "    IReservationRepository reservations,",
          "    IBlackoutRepository blackouts",
          ") : IEntityExistenceChecker",
          "{",
          "    public IReadOnlyList<string> HandledKeys { get; } =",
          "    [",
          '        "resourceschedulingbooking.schedulable-resource",',
          '        "resourceschedulingbooking.reservation",',
          '        "resourceschedulingbooking.blackout",',
          "    ];",
          "",
          "    public async Task<bool> ExistsAsync(string entityTypeKey, Guid entityId, Guid? tenantId, CancellationToken ct)",
          "    {",
          "        return entityTypeKey switch",
          "        {",
          '            "resourceschedulingbooking.schedulable-resource" => await schedulableResources.GetByIdAsync(entityId, ct) is not null,',
          '            "resourceschedulingbooking.reservation" => await reservations.GetByIdAsync(entityId, ct) is not null,',
          '            "resourceschedulingbooking.blackout" => await blackouts.GetByIdAsync(entityId, ct) is not null,',
          "            _ => false,",
          "        };",
          "    }",
          "}",
          "",
        ].join("\n"),
        true
      ),
      "utf-8"
    );
    return p;
  }

  it("removes a middle key without collapsing the multi-line HandledKeys block", () => {
    const p = seedRsb(newAppDir());
    unwireEntityTypeCatalogEntry(p.catalogPath, rsb, createNamingContext("Reservation"));
    unwireEntityExistenceCheckerEntry(p.checkerPath, rsb, createNamingContext("Reservation"));
    const content = read(p.checkerPath);

    expect(content).toContain(
      "    ISchedulableResourceRepository schedulableResources,\n" +
        "    IBlackoutRepository blackouts\n" +
        ") : IEntityExistenceChecker"
    );
    expect(content).toContain(
      "    [\n" +
        '        "resourceschedulingbooking.schedulable-resource",\n' +
        '        "resourceschedulingbooking.blackout",\n' +
        "    ];"
    );
    expect(content).not.toContain("reservations");
    expect(read(p.catalogPath)).not.toContain("resourceschedulingbooking.reservation");
    expect(read(p.catalogPath)).toContain("resourceschedulingbooking.blackout");
  });

  it("removes the last declared parameter without leaving a dangling comma", () => {
    const p = seedRsb(newAppDir());
    unwireEntityExistenceCheckerEntry(p.checkerPath, rsb, createNamingContext("Blackout"));
    const content = read(p.checkerPath);

    expect(content).toContain(
      "    ISchedulableResourceRepository schedulableResources,\n" +
        "    IReservationRepository reservations\n" +
        ") : IEntityExistenceChecker"
    );
    expect(content).not.toMatch(/,\s*\)\s*:\s*IEntityExistenceChecker/);
  });

  it("preserves the genuine Arabic display names of the surviving entries", () => {
    const p = seedRsb(newAppDir());
    unwireEntityTypeCatalogEntry(p.catalogPath, rsb, createNamingContext("Reservation"));
    expect(read(p.catalogPath)).toContain("المورد");
  });
});

describe("wireEntityTypeRegistryDI's asymmetric modules, in reverse", () => {
  const hrms = createNamingContext("Hrms");

  it("a checker-only module (Hrms shape) loses only the checker registration", () => {
    const appDir = newAppDir();
    const p = paths(appDir, hrms);
    mkdirSync(p.servicesDir, { recursive: true });
    writeFileSync(
      p.diPath,
      normalizeEndings(
        [
          "using System.Reflection;",
          "using Core.Application.Abstractions;",
          "using Microsoft.Extensions.DependencyInjection;",
          "using Hrms.Application.Services;",
          "",
          "namespace Hrms.Application;",
          "",
          "public static class DependencyInjection",
          "{",
          "    public static IServiceCollection AddHrmsApplication(",
          "        this IServiceCollection services)",
          "    {",
          "        services.AddScoped<IEntityExistenceChecker, HrmsEntityExistenceChecker>();",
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

    // Only the checker was deleted — there is no Hrms catalog to delete.
    expect(unwireEntityTypeRegistryDI(p.diPath, hrms, { catalog: false, checker: true }, p.servicesDir)).toBe(
      true
    );
    const di = read(p.diPath);

    expect(di).not.toContain("IEntityExistenceChecker");
    expect(di).not.toContain("using Hrms.Application.Services;");
    expect(di).toContain("        return services;");
  });

  it("refuses to touch DI when neither class was deleted", () => {
    const p = paths(newAppDir());
    seedFromTemplates(p.appDir, workOrder, line);
    const before = readFileSync(p.diPath);

    expect(unwireEntityTypeRegistryDI(p.diPath, workOrder, { catalog: false, checker: false }, p.servicesDir)).toBe(
      false
    );
    expect(readFileSync(p.diPath).equals(before)).toBe(true);
  });

  it("removing only the catalog leaves the checker registration and its using in place", () => {
    const p = paths(newAppDir());
    seedFromTemplates(p.appDir, workOrder, line);

    expect(unwireEntityTypeRegistryDI(p.diPath, workOrder, { catalog: true, checker: false }, p.servicesDir)).toBe(
      true
    );
    const di = read(p.diPath);

    expect(di).not.toContain("AddSingleton<IEntityTypeCatalog");
    expect(di).toContain("services.AddScoped<IEntityExistenceChecker, WorkOrderEntityExistenceChecker>();");
    expect(di).toContain("using WorkOrder.Application.Services;");
    // The header still has a registration under it, so it stays.
    expect(di).toContain("Entity-Type Registry");
  });
});
