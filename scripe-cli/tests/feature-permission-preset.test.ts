import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Command } from "commander";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import * as config from "../src/config/scripe-config.js";
import { registerScaffoldingCommands } from "../src/registrars/scaffolding.js";

describe("new-feature controller permission presets", () => {
  let root: string;
  let controller: string;
  let program: Command;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "scripe-permission-preset-"));
    const isolated = config.createIsolatedConfig(root, join(import.meta.dirname, "..", "templates"));
    mkdirSync(join(isolated.paths.backend.modulesDir, "Billing"), { recursive: true });
    controller = join(isolated.paths.backend.hostDir, "Controllers", "Billing", "InvoicesController.cs");
    vi.spyOn(config, "loadConfig").mockReturnValue(isolated);
    vi.spyOn(process, "exit").mockImplementation(() => { throw new Error("Unexpected process exit"); });
    vi.stubEnv("CI", "true");
    program = new Command();
    registerScaffoldingCommands(program);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  });

  function generate(...args: string[]) {
    return program.parseAsync(["new-feature", "Billing", "Invoice", "--properties", "Name:string:required", "--paradigm", "standard", ...args], { from: "user" });
  }

  function input(workspaceType: "Host" | "Module", operationalUserOnly?: boolean) {
    const file = join(root, "input.json");
    writeFileSync(file, JSON.stringify({
      version: 1,
      module: { name: "Billing", workspaceType },
      entities: [{ name: "Invoice", paradigm: "anemic", properties: [{ name: "Name", type: "string", required: true }], security: { operationalUserOnly } }],
    }));
    return file;
  }

  function saveBlueprint(workspaceType: "Host" | "Module", operationalUserOnly?: boolean) {
    const dir = join(root, ".scripe", "blueprints");
    mkdirSync(dir, { recursive: true });
    const file = join(dir, "Billing.blueprint.json");
    writeFileSync(file, JSON.stringify({
      version: 1,
      source: "cli",
      module: { name: "Billing", workspaceType },
      entities: operationalUserOnly === undefined ? [] : [{
        name: "Invoice", properties: [{ name: "Name", type: "string" }],
        security: { operationalUserOnly, rateLimitPolicy: "read-api" },
      }],
    }));
    return file;
  }

  function savedSecurity() {
    return JSON.parse(readFileSync(join(root, ".scripe", "blueprints", "Billing.blueprint.json"), "utf-8")).entities[0].security;
  }

  it("enforces a saved Host workspace even without --from-blueprint", async () => {
    saveBlueprint("Host");
    await generate("--backend-only");
    expect(readFileSync(controller, "utf-8")).toContain("[OperationalUserOnly]");
    expect(savedSecurity()?.operationalUserOnly).toBe(true);
  });

  it("keeps an existing entity's guard and security settings on regeneration", async () => {
    saveBlueprint("Module", true);
    await generate("--backend-only");
    const source = readFileSync(controller, "utf-8");
    expect(source).toContain("[OperationalUserOnly]");
    expect(source).toContain('[EnableRateLimiting("read-api")]');
    expect(savedSecurity()).toEqual({ operationalUserOnly: true, rateLimitPolicy: "read-api" });
  });

  it.each(["tenant", "conflicting import", "malformed"])("refuses %s against a saved Host before writes", async (mode) => {
    const saved = saveBlueprint("Host");
    if (mode === "malformed") writeFileSync(saved, "{bad json");
    const args = mode === "tenant" ? ["--permission-preset", "tenant"]
      : mode === "conflicting import" ? ["--from-blueprint", input("Module", false)] : [];
    const before = readdirSync(root, { recursive: true });
    const content = readFileSync(saved, "utf-8");
    await expect(generate("--backend-only", ...args)).rejects.toThrow(/permission-preset|saved blueprint/i);
    expect(readdirSync(root, { recursive: true })).toEqual(before);
    expect(readFileSync(saved, "utf-8")).toBe(content);
  });

  it("refuses to claim a stronger guard on a skipped controller", async () => {
    await generate("--backend-only");
    const before = readFileSync(controller, "utf-8");
    expect(before).not.toContain("[OperationalUserOnly]");
    await expect(generate("--backend-only", "--permission-preset", "user")).rejects.toThrow(/existing controller/i);
    expect(readFileSync(controller, "utf-8")).toBe(before);
    expect(savedSecurity()).toBeUndefined();
  });

  it("allows a matching guarded controller on regeneration", async () => {
    await generate("--backend-only", "--permission-preset", "user");
    await generate("--backend-only");
    expect(readFileSync(controller, "utf-8")).toContain("[OperationalUserOnly]");
    expect(savedSecurity()?.operationalUserOnly).toBe(true);
  });

  it("preserves a sibling feature and its guard when generation overlaps", async () => {
    const saved = saveBlueprint("Module");
    const other = new Command();
    registerScaffoldingCommands(other);
    await Promise.all([
      generate("--backend-only", "--permission-preset", "user"),
      other.parseAsync(["new-feature", "Billing", "Payment", "--properties", "Name:string:required",
        "--paradigm", "standard", "--backend-only"], { from: "user" }),
    ]);
    const { entities } = JSON.parse(readFileSync(saved, "utf-8"));
    expect(entities).toHaveLength(2);
    expect(entities).toContainEqual(expect.objectContaining({
      name: "Invoice", security: expect.objectContaining({ operationalUserOnly: true }),
    }));
    expect(entities).toContainEqual(expect.objectContaining({ name: "Payment" }));
  });

  it("emits and saves the operational guard for the user preset", async () => {
    await generate("--backend-only", "--permission-preset", "user");
    const source = readFileSync(controller, "utf-8");
    expect(source).toContain("[OperationalUserOnly]");
    expect(source).toContain("[Authorize]");
    expect(source).toContain('[PermissionRequired("invoices.view")]');
    expect(savedSecurity()).toEqual({ operationalUserOnly: true });
  });

  it.each([[], ["--permission-preset", "tenant"]])("preserves the default tenant controller %s", async (...args) => {
    await generate("--backend-only", ...args);
    const source = readFileSync(controller, "utf-8");
    expect(source).toContain("[Authorize]");
    expect(source).not.toContain("[OperationalUserOnly]");
    expect(savedSecurity()).toBeUndefined();
  });

  it("protects a Host blueprint when no explicit guard is supplied", async () => {
    await generate("--backend-only", "--from-blueprint", input("Host"));
    expect(readFileSync(controller, "utf-8")).toContain("[OperationalUserOnly]");
    expect(savedSecurity()?.operationalUserOnly).toBe(true);
  });

  it.each([
    ["coach"], ["public"], ["unexpected"], ["user", "--no-controller"],
    ["user", "--frontend-only"], ["tenant", "--requires-platform-context"],
    ["user", "--permission-preset", "tenant"],
  ])("refuses unsupported or conflicting flags before generation: %s %s", async (...args) => {
    const before = readdirSync(root, { recursive: true });
    await expect(generate("--permission-preset", ...args)).rejects.toThrow(/permission-preset/);
    expect(readdirSync(root, { recursive: true })).toEqual(before);
  });

  it.each([
    ["Module", true, "tenant"], ["Module", false, "user"], ["Host", undefined, "tenant"], ["Host", false, undefined],
  ] as const)("refuses contradictory %s guard %s and preset %s before writes", async (workspace, guard, preset) => {
    const file = input(workspace, guard);
    const before = readdirSync(root, { recursive: true });
    await expect(generate("--from-blueprint", file, ...(preset ? ["--permission-preset", preset] : [])))
      .rejects.toThrow(/permission-preset|operationalUserOnly/);
    expect(readdirSync(root, { recursive: true })).toEqual(before);
  });
});
