import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const mockChild = vi.hoisted(() => ({
  execFileSync: vi.fn(() => Buffer.from("")),
}));

vi.mock("child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("child_process")>();
  return {
    ...actual,
    execFileSync: mockChild.execFileSync,
  };
});

import * as runner from "../src/utils/runner.js";
import * as ui from "../src/ui/index.js";
import * as print from "../src/utils/printer.js";
import * as scripeConfig from "../src/config/scripe-config.js";
import { dbUpdateAllCommand, dbUpdateCommand, resolveEfModuleTarget } from "../src/commands/db.js";
import { dbStatusCommand } from "../src/commands/db-lifecycle.js";
import { dbCompareCommand, dbExportCommand, dbHistoryCommand } from "../src/commands/db-extended.js";
import { outboxPurgeCommand, outboxStatusCommand } from "../src/commands/outbox.js";

const successTelemetry = {
  ok: true,
  exitCode: 0,
  durationMs: 1,
  stdout: "",
  stderr: "",
  events: [],
  errors: [],
  warnings: [],
};

describe("SCRIPE CLI 5.1.2 DB & Core Resolution Bugfixes", () => {
  const prevExitCode = process.exitCode;
  const tempDirs: string[] = [];

  function makeBackendFixture() {
    const rootDir = mkdtempSync(join(tmpdir(), "scripe-cli-v512-"));
    tempDirs.push(rootDir);

    const coreDir = join(rootDir, "SCRIPE-Backend", "src", "Core");
    const coreInfraDir = join(coreDir, "Core.Infrastructure");
    const modulesDir = join(rootDir, "SCRIPE-Backend", "src", "Modules");
    const hostDir = join(rootDir, "SCRIPE-Backend", "src", "Host", "API");

    mkdirSync(join(coreInfraDir, "Migrations", "PostgreSql"), { recursive: true });
    writeFileSync(join(coreInfraDir, "Migrations", "PostgreSql", "20261105032556_InitialCore.cs"), "// mock", "utf-8");

    mkdirSync(join(modulesDir, "CRM", "CRM.Infrastructure", "Migrations", "PostgreSql"), { recursive: true });
    writeFileSync(join(modulesDir, "CRM", "CRM.Infrastructure", "Migrations", "PostgreSql", "20261010120000_Initial.cs"), "// mock", "utf-8");

    mkdirSync(join(modulesDir, "NonEfOnly", "NonEfOnly.Infrastructure"), { recursive: true });

    mkdirSync(join(hostDir, "obj"), { recursive: true });
    writeFileSync(join(hostDir, "obj", "project.assets.json"), "{}", "utf-8");
    const appCfg = JSON.stringify({ Database: { Mode: "Single", Provider: "PostgreSql", ConnectionString: "Host=localhost;Port=5432;Database=SCRIPE_SHARED;Username=postgres;Password=postgres;" } });
    writeFileSync(join(hostDir, "appsettings.json"), appCfg, "utf-8");
    writeFileSync(join(hostDir, "appsettings.Development.json"), appCfg, "utf-8");

    const cfg = {
      rootDir,
      paths: {
        backend: {
          root: join(rootDir, "SCRIPE-Backend"),
          solutionFile: join(rootDir, "SCRIPE-Backend", "SCRIPE-Backend.slnx"),
          coreDir,
          modulesDir,
          hostDir,
          programCs: join(hostDir, "Program.cs"),
          moduleRegistrationCs: join(hostDir, "Extensions", "ModuleRegistration.cs"),
          apiCsproj: join(hostDir, "API.csproj"),
        },
      },
    } as any;

    vi.spyOn(scripeConfig, "loadConfig").mockReturnValue(cfg);
    return { rootDir, cfg, coreInfraDir, modulesDir, hostDir };
  }

  beforeEach(() => {
    process.exitCode = 0;
    mockChild.execFileSync.mockReset();
    mockChild.execFileSync.mockImplementation(() => Buffer.from(""));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.exitCode = prevExitCode;
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("resolveEfModuleTarget maps 'core' to Core.Infrastructure and preserves canonical module casing", () => {
    const { cfg, coreInfraDir, modulesDir } = makeBackendFixture();
    expect(resolveEfModuleTarget(cfg, "core")).toEqual({
      module: "Core",
      moduleDir: coreInfraDir,
    });
    expect(resolveEfModuleTarget(cfg, "crm")).toEqual({
      module: "CRM",
      moduleDir: join(modulesDir, "CRM", "CRM.Infrastructure"),
    });
  });

  it("dbUpdateCommand targets Core.Infrastructure and PostgreSqlCoreDbContext for -m Core", async () => {
    const { coreInfraDir } = makeBackendFixture();
    const execSpy = vi.spyOn(ui, "executeWithTelemetry").mockResolvedValue(successTelemetry);
    vi.spyOn(console, "log").mockImplementation(() => {});

    await dbUpdateCommand("core", "PostgreSql", undefined, "development", false, false, false, true);

    expect(execSpy).toHaveBeenCalledTimes(1);
    const call = execSpy.mock.calls[0][0];
    expect(call.args).toContain(coreInfraDir);
    expect(call.args).toContain("PostgreSqlCoreDbContext");
  });

  it("dbUpdateAllCommand includes Core and EF modules while skipping non-EF directories", async () => {
    const { coreInfraDir, modulesDir } = makeBackendFixture();
    vi.spyOn(ui, "executeWithTelemetry").mockResolvedValue(successTelemetry);
    vi.spyOn(console, "log").mockImplementation(() => {});

    await dbUpdateAllCommand("PostgreSql", "development");

    const contextArgs = mockChild.execFileSync.mock.calls.map((c) => {
      const args = (c as any)[1] as string[];
      const ctxIdx = args.indexOf("--context");
      const projIdx = args.indexOf("--project");
      return { context: args[ctxIdx + 1], project: args[projIdx + 1] };
    });

    expect(contextArgs).toEqual([
      { context: "PostgreSqlCoreDbContext", project: coreInfraDir },
      { context: "PostgreSqlCRMDbContext", project: join(modulesDir, "CRM", "CRM.Infrastructure") },
    ]);
  });

  it("dbStatusCommand checks Core, fails closed on unknown -m, and surfaces EF errors", async () => {
    makeBackendFixture();
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const errSpy = vi.spyOn(print, "error").mockImplementation(() => {});

    vi.spyOn(runner, "tryRunFile").mockImplementation((_cmd, args) => {
      const ctx = args[args.indexOf("--context") + 1];
      if (ctx === "PostgreSqlCoreDbContext") {
        return { ok: true, output: "20261105032556_InitialCore\n" };
      }
      return { ok: false, output: "Unable to connect to database server.\n" };
    });

    await dbStatusCommand({ all: true, json: true, env: "development" });
    const parsed = JSON.parse(logSpy.mock.calls.at(-1)?.[0] as string);
    expect(parsed.map((r: any) => r.module)).toEqual(["Core", "CRM"]);
    expect(parsed[0].status).toBe("verified");
    expect(parsed[1].status).toBe("unknown");
    expect(parsed[1].error).toContain("Unable to connect to database server.");
    expect(process.exitCode).toBe(1);

    process.exitCode = 0;
    await dbStatusCommand({ module: "DoesNotExist", env: "development" });
    expect(errSpy).toHaveBeenCalledWith(expect.stringContaining("DoesNotExist"));
    expect(process.exitCode).toBe(1);
  });

  it("dbCompareCommand and dbHistoryCommand run cleanly in ESM and include Core", async () => {
    makeBackendFixture();
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

    await dbCompareCommand("main", "development", {});
    await dbHistoryCommand({});

    const output = logSpy.mock.calls.map((c) => String(c[0])).join("\n");
    expect(output).toContain("Core/PostgreSql: 1 migrations");
    expect(output).toContain("CRM/PostgreSql: 1 migrations");
  });

  it("dbExportCommand --format sql resolves Core and passes explicit --context", async () => {
    const { coreInfraDir, rootDir } = makeBackendFixture();
    vi.spyOn(console, "log").mockImplementation(() => {});

    await dbExportCommand({ module: "core", format: "sql", output: join(rootDir, "exports"), env: "development" });

    expect(mockChild.execFileSync).toHaveBeenCalledWith(
      "dotnet",
      expect.arrayContaining([
        "ef",
        "dbcontext",
        "script",
        "--project",
        coreInfraDir,
        "--context",
        "PostgreSqlCoreDbContext",
      ]),
      expect.any(Object)
    );
  });

  it("outboxStatusCommand includes Core and outboxPurgeCommand rejects unknown module", async () => {
    makeBackendFixture();
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

    await outboxStatusCommand({ all: true, json: true, env: "development" });
    const outboxJson = JSON.parse(logSpy.mock.calls.at(-1)?.[0] as string);
    expect(outboxJson.modules.map((m: any) => m.module)).toEqual(["Core", "CRM"]);

    await outboxPurgeCommand({ module: "NonExistent", confirm: true, env: "development" });
    expect(process.exitCode).toBe(1);
  });
});
