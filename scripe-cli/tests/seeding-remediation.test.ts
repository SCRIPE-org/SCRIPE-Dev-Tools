import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as ui from "../src/ui/index.js";
import * as print from "../src/utils/printer.js";
import * as scripeConfig from "../src/config/scripe-config.js";
import { dbReseedCommand, dbSeedCommand } from "../src/commands/db-lifecycle.js";
import { dbGenerateSeedCommand } from "../src/commands/db-extended.js";
import { newSeederCommand } from "../src/commands/codegen-extended.js";
import { scanSeeders } from "../src/utils/scanner.js";

const success = {
  ok: true,
  exitCode: 0,
  durationMs: 1,
  stdout: "",
  stderr: "",
  events: [],
  errors: [],
  warnings: [],
};

const failure = (exitCode: number) => ({
  ...success,
  ok: false,
  exitCode,
});

describe("SCRIPE CLI database seeding remediation", () => {
  const prevExitCode = process.exitCode;
  const prevAspEnv = process.env.ASPNETCORE_ENVIRONMENT;
  const prevDotnetEnv = process.env.DOTNET_ENVIRONMENT;
  const prevEnv = process.env.ENVIRONMENT;
  const tempDirs: string[] = [];

  beforeEach(() => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "scripe-seed-lifecycle-"));
    tempDirs.push(tmpRoot);
    const modulesDir = path.join(tmpRoot, "SCRIPE-Backend", "src", "Modules");
    const hostDir = path.join(tmpRoot, "SCRIPE-Backend", "src", "Host", "API");
    fs.mkdirSync(path.join(modulesDir, "CRM", "CRM.Infrastructure"), { recursive: true });
    fs.mkdirSync(path.join(modulesDir, "Venue", "Venue.Infrastructure"), { recursive: true });
    fs.mkdirSync(path.join(hostDir, "obj"), { recursive: true });
    fs.writeFileSync(path.join(hostDir, "obj", "project.assets.json"), "{}", "utf-8");
    const dbCfg = JSON.stringify({ Database: { Provider: "PostgreSql" } });
    fs.writeFileSync(path.join(hostDir, "appsettings.json"), dbCfg, "utf-8");
    fs.writeFileSync(path.join(hostDir, "appsettings.Development.json"), dbCfg, "utf-8");

    vi.spyOn(scripeConfig, "loadConfig").mockReturnValue({
      rootDir: tmpRoot,
      paths: {
        backend: {
          root: path.join(tmpRoot, "SCRIPE-Backend"),
          solutionFile: path.join(tmpRoot, "SCRIPE-Backend", "SCRIPE-Backend.slnx"),
          modulesDir,
          hostDir,
          programCs: path.join(hostDir, "Program.cs"),
          moduleRegistrationCs: path.join(hostDir, "Extensions", "ModuleRegistration.cs"),
          apiCsproj: path.join(hostDir, "API.csproj"),
          coreDir: path.join(tmpRoot, "SCRIPE-Backend", "src", "Core"),
        },
      },
    } as any);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.exitCode = prevExitCode;
    if (prevAspEnv === undefined) delete process.env.ASPNETCORE_ENVIRONMENT;
    else process.env.ASPNETCORE_ENVIRONMENT = prevAspEnv;
    if (prevDotnetEnv === undefined) delete process.env.DOTNET_ENVIRONMENT;
    else process.env.DOTNET_ENVIRONMENT = prevDotnetEnv;
    if (prevEnv === undefined) delete process.env.ENVIRONMENT;
    else process.env.ENVIRONMENT = prevEnv;
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("blocks scripe db seed --dev -e production without invoking dotnet", async () => {
    const printError = vi.spyOn(print, "error").mockImplementation(() => {});
    const execute = vi.spyOn(ui, "executeWithTelemetry").mockResolvedValue(success);

    await dbSeedCommand({ dev: true, env: "production" });

    expect(execute).not.toHaveBeenCalled();
    expect(printError).toHaveBeenCalledWith(
      expect.stringContaining("permanently disabled for production")
    );
    expect(process.exitCode).toBe(1);
  });

  it("blocks scripe db seed --dev when DOTNET_ENVIRONMENT is Production", async () => {
    process.env.DOTNET_ENVIRONMENT = "Production";
    const printError = vi.spyOn(print, "error").mockImplementation(() => {});
    const execute = vi.spyOn(ui, "executeWithTelemetry").mockResolvedValue(success);

    await dbSeedCommand({ dev: true });

    expect(execute).not.toHaveBeenCalled();
    expect(printError).toHaveBeenCalledWith(
      expect.stringContaining("permanently disabled for production")
    );
    expect(process.exitCode).toBe(1);
  });

  it("rejects unsupported --reset flag on db seed safely", async () => {
    const printError = vi.spyOn(print, "error").mockImplementation(() => {});
    const execute = vi.spyOn(ui, "executeWithTelemetry").mockResolvedValue(success);

    await dbSeedCommand({ reset: true, env: "development" });

    expect(execute).not.toHaveBeenCalled();
    expect(printError).toHaveBeenCalledWith(expect.stringContaining("has been removed"));
    expect(process.exitCode).toBe(1);
  });

  it("passes --seed-module=<Module> for module-scoped production seeding", async () => {
    const execute = vi.spyOn(ui, "executeWithTelemetry").mockResolvedValue(success);

    await dbSeedCommand({ module: "CRM", env: "development" });

    expect(execute).toHaveBeenCalledTimes(1);
    const args = execute.mock.calls[0][0].args;
    expect(args).toContain("--seed");
    expect(args).toContain("--seed-module=CRM");
    expect(args).not.toContain("--seed-dev");
    expect(args).not.toContain("--seed-reset");
  });

  it("rejects unknown module names on db seed before launching dotnet", async () => {
    const printError = vi.spyOn(print, "error").mockImplementation(() => {});
    const execute = vi.spyOn(ui, "executeWithTelemetry").mockResolvedValue(success);

    await dbSeedCommand({ module: "NonExistentModuleXYZ", env: "development" });

    expect(execute).not.toHaveBeenCalled();
    expect(printError).toHaveBeenCalledWith(expect.stringContaining("not found"));
    expect(process.exitCode).toBe(1);
  });

  it("exits non-zero when backend seeding fails", async () => {
    vi.spyOn(ui, "executeWithTelemetry").mockResolvedValue(failure(19));
    const exitSpy = vi.spyOn(process, "exit").mockImplementation((() => {}) as any);

    await dbSeedCommand({ module: "CRM", env: "development" });

    expect(process.exitCode).toBe(19);
    expect(exitSpy).toHaveBeenCalledWith(19);
  });

  it("enforces production block and --confirm on db reseed and forwards --dev", async () => {
    const printError = vi.spyOn(print, "error").mockImplementation(() => {});
    const printWarn = vi.spyOn(print, "warn").mockImplementation(() => {});
    const exitSpy = vi.spyOn(process, "exit").mockImplementation((() => {}) as any);
    const execute = vi.spyOn(ui, "executeWithTelemetry").mockResolvedValue(success);

    // 1. Production blocked even with confirm
    await dbReseedCommand({ module: "Venue", confirm: true, env: "production" });
    expect(execute).not.toHaveBeenCalled();
    expect(printError).toHaveBeenCalledWith(
      expect.stringContaining("permanently disabled for production")
    );
    expect(process.exitCode).toBe(1);

    // 2. Requires --confirm in development
    process.exitCode = 0;
    await dbReseedCommand({ module: "Venue", confirm: false, env: "development" });
    expect(execute).not.toHaveBeenCalled();
    expect(printWarn).toHaveBeenCalledWith(expect.stringContaining("Use --confirm to proceed"));
    expect(exitSpy).toHaveBeenCalledWith(1);

    // 3. Confirmed reseed with --dev executes rollback -> migrate -> seed --dev (no --seed-reset)
    process.exitCode = 0;
    await dbReseedCommand({ module: "Venue", dev: true, confirm: true, env: "development" });
    expect(execute).toHaveBeenCalledTimes(3);
    const seedArgs = execute.mock.calls[2][0].args;
    expect(seedArgs).toContain("--seed");
    expect(seedArgs).toContain("--seed-module=Venue");
    expect(seedArgs).toContain("--seed-dev");
    expect(seedArgs).not.toContain("--seed-reset");
  });

  it("canonicalizes lowercase module names and rejects unknown modules on db reseed", async () => {
    const printError = vi.spyOn(print, "error").mockImplementation(() => {});
    const execute = vi.spyOn(ui, "executeWithTelemetry").mockResolvedValue(success);

    // Lowercase "crm" resolves to canonical "CRM"
    await dbReseedCommand({ module: "crm", confirm: true, env: "development" });
    expect(execute).toHaveBeenCalledTimes(3);
    expect(execute.mock.calls[0][0].args).toContain("PostgreSqlCRMDbContext");
    expect(execute.mock.calls[2][0].args).toContain("--seed-module=CRM");

    // Unknown module fails fast without touching dotnet
    execute.mockClear();
    process.exitCode = 0;
    await dbReseedCommand({ module: "DoesNotExistXYZ", confirm: true, env: "development" });
    expect(execute).not.toHaveBeenCalled();
    expect(printError).toHaveBeenCalledWith(expect.stringContaining("not found"));
    expect(process.exitCode).toBe(1);
  });

  it("blocks db seed --dev when ENVIRONMENT env var is Production", async () => {
    process.env.ENVIRONMENT = "Production";
    const printError = vi.spyOn(print, "error").mockImplementation(() => {});
    const execute = vi.spyOn(ui, "executeWithTelemetry").mockResolvedValue(success);

    await dbSeedCommand({ dev: true });

    expect(execute).not.toHaveBeenCalled();
    expect(printError).toHaveBeenCalledWith(
      expect.stringContaining("permanently disabled for production")
    );
    expect(process.exitCode).toBe(1);
  });

  it("dbGenerateSeedCommand and newSeederCommand scaffold IModuleDevDataSeeder and wire DI", async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "scripe-seed-gen-"));
    tempDirs.push(tmpRoot);

    const modulesDir = path.join(tmpRoot, "SCRIPE-Backend", "src", "Modules");
    const hostDir = path.join(tmpRoot, "SCRIPE-Backend", "src", "Host", "API");
    const infraDir = path.join(modulesDir, "Venue", "Venue.Infrastructure");
    fs.mkdirSync(path.join(infraDir, "Persistence"), { recursive: true });
    fs.mkdirSync(hostDir, { recursive: true });

    fs.writeFileSync(
      path.join(infraDir, "DependencyInjection.cs"),
      `using Microsoft.Extensions.DependencyInjection;

namespace Venue.Infrastructure;

public static class DependencyInjection
{
    public static IServiceCollection AddVenueModule(this IServiceCollection services)
    {
        return services;
    }
}
`,
      "utf-8"
    );
    fs.writeFileSync(
      path.join(infraDir, "Persistence", "VenueModuleSeeder.cs"),
      "public class VenueModuleSeeder {}",
      "utf-8"
    );

    // Point loadConfig() to our isolated temp directory
    vi.spyOn(scripeConfig, "loadConfig").mockReturnValue({
      rootDir: tmpRoot,
      paths: {
        backend: {
          root: path.join(tmpRoot, "SCRIPE-Backend"),
          solutionFile: path.join(tmpRoot, "SCRIPE-Backend", "SCRIPE-Backend.slnx"),
          modulesDir,
          hostDir,
          programCs: path.join(hostDir, "Program.cs"),
          moduleRegistrationCs: path.join(hostDir, "Extensions", "ModuleRegistration.cs"),
          apiCsproj: path.join(hostDir, "API.csproj"),
          coreDir: path.join(tmpRoot, "SCRIPE-Backend", "src", "Core"),
        },
      },
    } as any);

    await dbGenerateSeedCommand("Venue", "Court", {});
    await newSeederCommand("Venue", "Tournament", {});

    const courtSeederPath = path.join(infraDir, "Persistence", "Seeding", "CourtDevDataSeeder.cs");
    const tournamentSeederPath = path.join(infraDir, "Persistence", "Seeding", "TournamentSeeder.cs");
    const diPath = path.join(infraDir, "DependencyInjection.cs");

    expect(fs.existsSync(courtSeederPath)).toBe(true);
    expect(fs.existsSync(tournamentSeederPath)).toBe(true);

    const courtCode = fs.readFileSync(courtSeederPath, "utf-8");
    expect(courtCode).toContain(": IModuleDevDataSeeder");
    expect(courtCode).toContain("Task SeedDevAsync(IServiceProvider serviceProvider");
    expect(courtCode).toContain('public string ModuleName => "Venue";');

    const tournamentCode = fs.readFileSync(tournamentSeederPath, "utf-8");
    expect(tournamentCode).toContain(": IModuleDevDataSeeder");
    expect(tournamentCode).toContain("Task SeedDevAsync(IServiceProvider serviceProvider");

    const diCode = fs.readFileSync(diPath, "utf-8");
    expect(diCode).toContain("using Core.Infrastructure.Architecture;");
    expect(diCode).toContain("using Venue.Infrastructure.Persistence.Seeding;");
    expect(diCode).toContain("services.AddScoped<IModuleDevDataSeeder, CourtDevDataSeeder>();");
    expect(diCode).toContain("services.AddScoped<IModuleDevDataSeeder, TournamentSeeder>();");

    // Verify scanner finds both ModuleSeeder and Seeding/*Seeder.cs
    const discovered = scanSeeders(modulesDir, hostDir);
    const names = discovered.map((d) => d.name);
    expect(names).toContain("VenueModuleSeeder");
    expect(names).toContain("CourtDevDataSeeder");
    expect(names).toContain("TournamentSeeder");
  });

  it("ModuleSeeder.cs.hbs does not contain redundant SeedDevAsync contract and guards MigrateAsync with IsRelational()", () => {
    const tplPath = path.resolve(
      __dirname,
      "../templates/backend/module/ModuleSeeder.cs.hbs"
    );
    const content = fs.readFileSync(tplPath, "utf-8");
    expect(content).toContain(": IModuleSeeder");
    expect(content).toContain("context.Database.IsRelational()");
    expect(content).not.toContain("SeedDevAsync");
  });
});
