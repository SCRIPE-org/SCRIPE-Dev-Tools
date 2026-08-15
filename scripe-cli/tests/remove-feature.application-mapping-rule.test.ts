/**
 * Coverage for `unwireApplicationMappingRule`, the `remove-feature` counterpart
 * to feature-wirers.ts's `wireApplicationMappingRule`.
 *
 * `scripe new-feature` appends
 * `services.AddScoped<IObjectMappingRule, Mapping.{Entity}MappingRule>();` to
 * {Module}.Application/DependencyInjection.cs. `remove-feature` deletes
 * {Entity}MappingRule.cs but, without this un-wirer, leaves that line wired —
 * `Mapping.{Entity}MappingRule` no longer exists, so {Module}.Application fails
 * with CS0246.
 *
 * Unlike the entity-type catalog/checker, this registration is NOT gated by
 * `withCustomFields` — ApplicationDI.cs.hbs emits it under
 * `{{#unless withNoEntity}}` alone — so it must be un-wired even for modules
 * with custom fields disabled.
 *
 * Conventions follow remove-feature.entity-type-catalog.test.ts: vitest,
 * per-run mkdtemp under os.tmpdir(), and fixtures built by rendering the real
 * ApplicationDI.cs.hbs template through renderTemplate + createNamingContext,
 * so a template edit can never silently drift away from what this un-wirer
 * strips out.
 */
import { describe, it, expect, afterAll } from "vitest";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "fs";
import { tmpdir } from "os";
import { wireApplicationMappingRule } from "../src/generators/backend/feature-wirers.js";
import { unwireApplicationMappingRule } from "../src/commands/remove-feature-helpers.js";
import { renderTemplate } from "../src/utils/template-engine.js";
import { normalizeEndings } from "../src/utils/file-ops.js";
import { createNamingContext } from "../src/utils/naming.js";

const templatesDir = join(dirname(fileURLToPath(import.meta.url)), "..", "templates");
const roots: string[] = [];

afterAll(() => {
  for (const r of roots) rmSync(r, { recursive: true, force: true });
});

function newAppDir(): string {
  const root = mkdtempSync(join(tmpdir(), "scripe-unwire-mapping-"));
  roots.push(root);
  return root;
}

/** Exactly what `new-module {Module} --entity {Entity}` emits today. */
function seedDi(
  appDir: string,
  module: ReturnType<typeof createNamingContext>,
  entity: ReturnType<typeof createNamingContext>,
  withCustomFields: boolean
): string {
  const context = {
    module,
    entity,
    entityTypeModulePrefix: module.name.toLowerCase(),
    cacheable: true,
    withNoEntity: false,
    withWebhooks: false,
    withCustomFields,
  };
  const diPath = join(appDir, "DependencyInjection.cs");
  writeFileSync(
    diPath,
    normalizeEndings(renderTemplate(templatesDir, "backend/module/ApplicationDI.cs.hbs", context), true),
    "utf-8"
  );
  return diPath;
}

const read = (p: string) => readFileSync(p, "utf-8").replace(/\r\n/g, "\n");

const workOrder = createNamingContext("WorkOrder");
const line = createNamingContext("WorkOrderLine");
const note = createNamingContext("WorkOrderNote");

describe("unwireApplicationMappingRule", () => {
  it("removes the entity's mapping-rule registration, leaving others intact", () => {
    const diPath = seedDi(newAppDir(), workOrder, line, true);
    // Entity #2 arrives through new-feature, i.e. through the wirer.
    wireApplicationMappingRule(dirname(diPath), workOrder, note);
    expect(read(diPath)).toContain("Mapping.WorkOrderNoteMappingRule");

    const changed = unwireApplicationMappingRule(diPath, note);

    expect(changed).toBe(true);
    const content = read(diPath);
    expect(content).not.toContain("WorkOrderNoteMappingRule");
    expect(content).toContain("services.AddScoped<IObjectMappingRule, Mapping.WorkOrderLineMappingRule>();");
  });

  it("un-wires even when custom fields are disabled (not gated like the catalog/checker)", () => {
    const diPath = seedDi(newAppDir(), workOrder, line, false);
    expect(read(diPath)).toContain("Mapping.WorkOrderLineMappingRule");

    const changed = unwireApplicationMappingRule(diPath, line);

    expect(changed).toBe(true);
    expect(read(diPath)).not.toContain("IObjectMappingRule");
  });

  it("wire -> unwire round-trip restores the exact bytes new-module emitted", () => {
    const diPath = seedDi(newAppDir(), workOrder, line, true);
    const seeded = readFileSync(diPath);

    wireApplicationMappingRule(dirname(diPath), workOrder, note);
    expect(readFileSync(diPath).equals(seeded)).toBe(false);

    unwireApplicationMappingRule(diPath, note);

    expect(readFileSync(diPath).equals(seeded)).toBe(true);
  });

  it("removing the module's only entity leaves the method body well-formed", () => {
    const diPath = seedDi(newAppDir(), workOrder, line, false);

    unwireApplicationMappingRule(diPath, line);

    const content = read(diPath);
    expect(content).not.toContain("IObjectMappingRule");
    // `using AstraFlow.Mapper;` is unconditional in the template — always
    // present regardless of how many mapping rules remain registered.
    expect(content).toContain("using AstraFlow.Mapper;");
    expect(content).toContain("    {\n\n        return services;");
  });

  it("is a no-op the second time (idempotent, matching a repeat remove-feature run)", () => {
    const diPath = seedDi(newAppDir(), workOrder, line, true);
    unwireApplicationMappingRule(diPath, line);
    const snapshot = readFileSync(diPath);

    const second = unwireApplicationMappingRule(diPath, line);

    expect(second).toBe(false);
    expect(readFileSync(diPath).equals(snapshot)).toBe(true);
  });

  it("returns false and does not throw when the entity was never wired", () => {
    const diPath = seedDi(newAppDir(), workOrder, line, true);
    const before = readFileSync(diPath);

    const changed = unwireApplicationMappingRule(diPath, note);

    expect(changed).toBe(false);
    expect(readFileSync(diPath).equals(before)).toBe(true);
  });

  it("returns false when the DI file does not exist", () => {
    const missing = join(newAppDir(), "DependencyInjection.cs");
    expect(existsSync(missing)).toBe(false);

    expect(unwireApplicationMappingRule(missing, line)).toBe(false);
  });
});
