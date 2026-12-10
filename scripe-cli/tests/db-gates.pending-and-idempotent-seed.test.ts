import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import * as ui from "../src/ui/index.js";
import * as print from "../src/utils/printer.js";
import * as scripeConfig from "../src/config/scripe-config.js";
import { checkPendingModelChanges, dbDiffCommand, discoverEfModules, discoverEfTargets } from "../src/commands/db.js";
import { dbSeedCommand, runDbSeed } from "../src/commands/db-lifecycle.js";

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

describe("Dynamic DB Gates: EF pending model changes & 2x idempotent clean-seed", () => {
  const prevExitCode = process.exitCode;
  const tempDirs: string[] = [];

  function makeTempBackend(): { rootDir: string; modulesDir: string; coreInfraDir: string; hostDir: string } {
    const rootDir = mkdtempSync(join(tmpdir(), "scripe-db-gates-"));
    tempDirs.push(rootDir);
    const modulesDir = join(rootDir, "SCRIPE-Backend", "src", "Modules");
    const coreInfraDir = join(rootDir, "SCRIPE-Backend", "src", "Core", "Core.Infrastructure");
    const hostDir = join(rootDir, "SCRIPE-Backend", "src", "Host", "API");

    mkdirSync(join(coreInfraDir, "Migrations"), { recursive: true });
    mkdirSync(join(modulesDir, "Academy", "Academy.Infrastructure", "Migrations"), { recursive: true });
    mkdirSync(join(modulesDir, "Venue", "Venue.Infrastructure", "Persistence"), { recursive: true });
    writeFileSync(join(modulesDir, "Venue", "Venue.Infrastructure", "Persistence", "VenueDbContext.cs"), "class VenueDbContext {}");
    mkdirSync(join(modulesDir, "OrchestrationOnly", "OrchestrationOnly.Infrastructure"), { recursive: true });

    mkdirSync(join(hostDir, "obj"), { recursive: true });
    writeFileSync(join(hostDir, "obj", "project.assets.json"), "{}", "utf-8");
    const cfg = JSON.stringify({ Database: { Provider: "PostgreSql" } });
    writeFileSync(join(hostDir, "appsettings.json"), cfg, "utf-8");
    writeFileSync(join(hostDir, "appsettings.Development.json"), cfg, "utf-8");

    vi.spyOn(scripeConfig, "loadConfig").mockReturnValue({
      rootDir,
      paths: {
        backend: {
          root: join(rootDir, "SCRIPE-Backend"),
          solutionFile: join(rootDir, "SCRIPE-Backend", "SCRIPE-Backend.slnx"),
          modulesDir,
          hostDir,
          programCs: join(hostDir, "Program.cs"),
          moduleRegistrationCs: join(hostDir, "Extensions", "ModuleRegistration.cs"),
          apiCsproj: join(hostDir, "API.csproj"),
          coreDir: join(rootDir, "SCRIPE-Backend", "src", "Core"),
        },
      },
    } as any);

    return { rootDir, modulesDir, coreInfraDir, hostDir };
  }

  beforeEach(() => {
    process.exitCode = 0;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.exitCode = prevExitCode;
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("discoverEfModules and discoverEfTargets include Core + EF modules and skip non-EF modules", () => {
    const { modulesDir, coreInfraDir } = makeTempBackend();
    expect(discoverEfModules(modulesDir)).toEqual(["Academy", "Venue"]);
    expect(discoverEfTargets(modulesDir, coreInfraDir).map((t) => t.module)).toEqual(["Core", "Academy", "Venue"]);
  });

  it("GREEN: checkPendingModelChanges passes across Core + modules on all 3 providers when EF reports zero drift", async () => {
    const { modulesDir, coreInfraDir, hostDir } = makeTempBackend();
    const calls: string[] = [];
    const summary = await checkPendingModelChanges({
      modulesDir,
      coreInfraDir,
      apiProjectDir: hostDir,
      providers: ["SqlServer", "PostgreSql", "Oracle"],
      runner: async ({ contextName, args }) => {
        calls.push(`${contextName}:${args.join(" ")}`);
        return { ok: true };
      },
    });

    expect(summary.ok).toBe(true);
    expect(summary.checkedCount).toBe(9);
    expect(summary.failures).toEqual([]);
    expect(calls.some((c) => c.startsWith("PostgreSqlCoreDbContext:ef migrations has-pending-model-changes"))).toBe(true);
    expect(calls.some((c) => c.startsWith("PostgreSqlAcademyDbContext:ef migrations has-pending-model-changes"))).toBe(true);
    expect(calls.every((c) => c.includes("--no-build"))).toBe(true);
  });

  it("RED: checkPendingModelChanges fails when a provider reports un-migrated model drift", async () => {
    const { modulesDir, hostDir } = makeTempBackend();
    const summary = await checkPendingModelChanges({
      modulesDir,
      apiProjectDir: hostDir,
      providers: ["SqlServer", "PostgreSql", "Oracle"],
      runner: async ({ module, provider }) => {
        if (module === "Academy" && provider === "Oracle") {
          return { ok: false, error: "Pending model changes found for OracleAcademyDbContext" };
        }
        return { ok: true };
      },
    });

    expect(summary.ok).toBe(false);
    expect(summary.failures).toEqual([
      {
        module: "Academy",
        provider: "Oracle",
        reason: "Pending model changes found for OracleAcademyDbContext",
      },
    ]);
  });

  it("GREEN: dbSeedCommand --verify-idempotent executes seeding twice consecutively", async () => {
    makeTempBackend();
    const execute = vi.spyOn(ui, "executeWithTelemetry").mockResolvedValue(successTelemetry);

    await dbSeedCommand({ dev: true, verifyIdempotent: true, env: "development" });

    expect(execute).toHaveBeenCalledTimes(2);
    expect(execute.mock.calls[0][0].args).toEqual(["run", "--no-launch-profile", "--", "--seed", "--seed-dev"]);
    expect(execute.mock.calls[1][0].args).toEqual(["run", "--no-launch-profile", "--", "--seed", "--seed-dev"]);
    expect(execute.mock.calls[0][0].title).toContain("Pass 1/2");
    expect(execute.mock.calls[1][0].title).toContain("Pass 2/2");
  });

  it("RED: dbSeedCommand --verify-idempotent blocks production and aborts when Pass 2 fails", async () => {
    makeTempBackend();
    const printError = vi.spyOn(print, "error").mockImplementation(() => {});
    const exitSpy = vi.spyOn(process, "exit").mockImplementation((() => {}) as any);
    const execute = vi.spyOn(ui, "executeWithTelemetry");

    await dbSeedCommand({ verifyIdempotent: true, env: "production" });
    expect(execute).not.toHaveBeenCalled();
    expect(printError).toHaveBeenCalledWith(expect.stringContaining("permanently disabled for production"));
    expect(process.exitCode).toBe(1);

    process.exitCode = 0;
    execute
      .mockResolvedValueOnce(successTelemetry)
      .mockResolvedValueOnce({ ...successTelemetry, ok: false, exitCode: 23 });

    await dbSeedCommand({ dev: true, verifyIdempotent: true, env: "development" });
    expect(execute).toHaveBeenCalledTimes(2);
    expect(process.exitCode).toBe(23);
    expect(exitSpy).toHaveBeenCalledWith(23);

    const checkResult = await runDbSeed({ dev: true, verifyIdempotent: true, env: "production" });
    expect(checkResult).toEqual({ ok: false, exitCode: 1 });
  });

  it("GREEN: dbDiffCommand pre-builds API host once by default and runs EF drift checks with --no-build", async () => {
    const { hostDir } = makeTempBackend();
    const execute = vi.spyOn(ui, "executeWithTelemetry").mockResolvedValue(successTelemetry);

    await dbDiffCommand("Academy", "PostgreSql", "development");

    expect(execute).toHaveBeenCalledTimes(2);
    expect(execute.mock.calls[0][0].command).toBe("dotnet");
    expect(execute.mock.calls[0][0].args).toEqual(["build", hostDir, "--nologo"]);
    expect(execute.mock.calls[1][0].command).toBe("dotnet");
    expect(execute.mock.calls[1][0].args).toContain("has-pending-model-changes");
    expect(execute.mock.calls[1][0].args).toContain("--no-build");
  });

  it("RED: dbDiffCommand aborts with exit code 1 without running EF checks when pre-build fails", async () => {
    makeTempBackend();
    const exitSpy = vi.spyOn(process, "exit").mockImplementation((() => {}) as any);
    const execute = vi
      .spyOn(ui, "executeWithTelemetry")
      .mockResolvedValueOnce({ ...successTelemetry, ok: false, exitCode: 1 });

    await dbDiffCommand("Academy", "PostgreSql", "development");

    expect(execute).toHaveBeenCalledTimes(1);
    expect(execute.mock.calls[0][0].args[0]).toBe("build");
    expect(exitSpy).toHaveBeenCalledWith(1);
  });

  it("GREEN: dbDiffCommand skips pre-build when noBuild is true (--no-build)", async () => {
    makeTempBackend();
    const execute = vi.spyOn(ui, "executeWithTelemetry").mockResolvedValue(successTelemetry);

    await dbDiffCommand("Academy", "PostgreSql", "development", false, true);

    expect(execute).toHaveBeenCalledTimes(1);
    expect(execute.mock.calls[0][0].args[0]).toBe("ef");
    expect(execute.mock.calls[0][0].args).toContain("--no-build");
  });
});
