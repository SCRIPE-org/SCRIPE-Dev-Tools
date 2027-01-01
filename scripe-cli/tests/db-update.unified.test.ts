import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import * as config from "../src/config/scripe-config.js";
import * as settings from "../src/utils/resolve-environment.js";
import { buildUpdatePlan, runUnifiedUpdate } from "../src/commands/db-update.js";

describe("db update policy", () => {
  it.each([
    ["dev", "Development", "dev", true],
    ["local", "Local", "dev", true],
    ["uat", "UAT", "system", false],
    ["prod", "Production", "system", false],
  ] as const)("sets safe defaults for %s", (env, environment, seed, grants) => {
    expect(buildUpdatePlan({ all: true, env, confirm: true }, undefined, {})).toMatchObject({
      environment, seed, grants, passes: 1,
    });
  });

  it.each(["DOTNET_ENVIRONMENT", "ASPNETCORE_ENVIRONMENT"])("honours production in %s", key => {
    expect(() => buildUpdatePlan({ all: true }, undefined, { [key]: "Production" })).toThrow();
    expect(() => buildUpdatePlan({ all: true, env: "dev" }, undefined, { [key]: "Production" })).toThrow();
  });

  it.each([
    {},
    { all: true, module: "CRM" },
    { all: true, env: "prod" },
    { module: "CRM", env: "Production", confirm: true, seed: "dev" as const },
    { all: true, env: "prod", confirm: true, verifyIdempotent: true },
    { all: true, migrationOnly: true, seed: "dev" as const },
    { all: true, verifyIdempotent: true, seed: "none" as const },
    { all: true, env: "typo" },
  ])("rejects unsafe selection %o", opts => {
    expect(() => buildUpdatePlan(opts, undefined, {})).toThrow();
  });

  it("never spreads a named migration across contexts or seeds an older schema", () => {
    expect(() => buildUpdatePlan({ all: true }, "Initial", {})).toThrow();
    expect(buildUpdatePlan({ module: "CRM" }, "Initial", {})).toMatchObject({ migrationOnly: true });
  });

  it("allows two UAT seed passes on explicit request", () => {
    expect(buildUpdatePlan({ all: true, env: "UAT", seed: "dev", verifyIdempotent: true }, undefined, {}))
      .toMatchObject({ seed: "dev", passes: 2 });
  });
});

const migration = "20260101120000_Init";
const providers = ["PostgreSql", "Oracle", "SqlServer"];
const applied = JSON.stringify([{ id: migration, name: "Init", applied: true }]);

function fakeHost(args: string[]) {
  if (args.includes("--version")) return "10.0.16";
  if (args.includes("list")) return applied;
  if (args.some(a => a.startsWith("--rls-"))) {
    return JSON.stringify({ ok: true, coveragePercent: 100, canaryIsolationPassed: true, role: { isRestricted: true } });
  }
  return "";
}

describe("db update orchestration with simulated dotnet output", () => {
  let root: string;
  const run = vi.fn((args: string[], _env: NodeJS.ProcessEnv, _cwd: string) => fakeHost(args));
  const calls = (flag: string) => run.mock.calls.map(([args]) => args).filter(args => args.includes(flag));

  function configure(provider: string, mode: "Single" | "Multi") {
    vi.spyOn(settings, "readMergedConfig").mockReturnValue({
      Database: {
        Mode: mode, Provider: provider, ConnectionString: "Database=Core",
        Modules: mode === "Multi" ? { CRM: { ConnectionString: "Database=CRM" } } : {},
      },
    });
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "scripe-update-"));
    const coreDir = join(root, "Core");
    const modulesDir = join(root, "Modules");
    const hostDir = join(root, "API");
    mkdirSync(hostDir);
    for (const provider of providers) {
      for (const target of [join(coreDir, "Core.Infrastructure"), join(modulesDir, "CRM", "CRM.Infrastructure")]) {
        const path = join(target, "Migrations", provider);
        mkdirSync(path, { recursive: true });
        writeFileSync(join(path, migration + ".cs"), "// fixture");
      }
    }
    vi.spyOn(config, "loadConfig").mockReturnValue({
      rootDir: root,
      paths: { backend: { root, modulesDir, hostDir, coreDir, apiCsproj: join(hostDir, "API.csproj") } },
    } as ReturnType<typeof config.loadConfig>);
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.stubEnv("ASPNETCORE_ENVIRONMENT", undefined);
    vi.stubEnv("DOTNET_ENVIRONMENT", undefined);
    vi.stubEnv("ENVIRONMENT", undefined);
    for (const key of Object.keys(process.env)) {
      if (/^database__/i.test(key)) vi.stubEnv(key, undefined);
    }
    configure("PostgreSql", "Single");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    run.mockReset();
    rmSync(root, { recursive: true, force: true });
  });

  it.each(providers.flatMap(p => (["Single", "Multi"] as const).map(m => [p, m] as const)))(
    "builds once, updates both contexts, verifies isolation and repeats seed (%s %s)",
    async (provider, mode) => {
      configure(provider, mode);
      await runUnifiedUpdate({ all: true, provider, env: "Development", verifyIdempotent: true }, undefined, run);
      expect(calls("build")).toHaveLength(1);
      const updates = calls("update");
      expect(updates.map(args => args[args.indexOf("--context") + 1]))
        .toEqual([provider + "CoreDbContext", provider + "CRMDbContext"]);
      for (const args of updates) expect(args).toContain("--no-build");
      expect(calls("--rls-apply")).toHaveLength(1);
      expect(calls("--rls-apply")[0]).toContain("--mode=enforce");
      expect(calls("--rls-verify")).toHaveLength(2);
      expect(calls("--seed")).toHaveLength(2);
      for (const args of calls("--seed")) expect(args).toContain("--seed-dev");
      const sequence = run.mock.calls.map(([args]) => args);
      expect(sequence.indexOf(calls("--rls-verify")[0])).toBeLessThan(sequence.indexOf(calls("--seed")[0]));
      expect(sequence.indexOf(calls("--rls-verify")[1])).toBeGreaterThan(sequence.indexOf(calls("--seed")[1]));
      expect(calls("list")).toHaveLength(4);
    },
  );

  it.each(["Single", "Multi"] as const)("respects per-module provider overrides only in Multi mode (%s)", async mode => {
    configure("SqlServer", mode);
    vi.stubEnv("Database__Modules__CRM__Provider", "Oracle");
    await runUnifiedUpdate({ all: true, build: false, seed: "none" }, undefined, run);
    expect(calls("build")).toHaveLength(0);
    expect(calls("update")[0]).toContain("SqlServerCoreDbContext");
    expect(calls("update")[1]).toContain(mode === "Multi" ? "OracleCRMDbContext" : "SqlServerCRMDbContext");
    expect(calls("--seed")).toHaveLength(0);
    expect(calls("--rls-verify")).toHaveLength(1);
  });

  it("refuses a conflicting explicit provider before touching any module", async () => {
    configure("SqlServer", "Multi");
    vi.stubEnv("Database__Modules__CRM__Provider", "PostgreSql");
    await expect(runUnifiedUpdate({ all: true, provider: "SqlServer" }, undefined, run)).rejects.toThrow();
    expect(run).not.toHaveBeenCalled();
  });

  it.each(["Local", "Development", "Production"])("allows optional overlays in %s", async env => {
    vi.mocked(settings.readMergedConfig).mockRestore();
    const host = join(root, "API");
    writeFileSync(join(host, "appsettings.json"), JSON.stringify({ Database: { Provider: "SqlServer" } }));
    if (env === "Local") writeFileSync(join(host, "appsettings.local.json"),
      JSON.stringify({ Database: { Provider: "Oracle" } }));
    await runUnifiedUpdate({ module: "CRM", env, confirm: true, migrationOnly: true }, undefined, run);
    expect(calls("update")[0]).toContain((env === "Local" ? "Oracle" : "SqlServer") + "CRMDbContext");
  });

  it("does not require unused shared settings in Multi mode", async () => {
    vi.mocked(settings.readMergedConfig).mockReturnValue({ Database: {
      Mode: "Multi", Modules: { CRM: { Provider: "PostgreSql", ConnectionString: "Database=CRM" } },
    } });
    await runUnifiedUpdate({ module: "CRM" }, undefined, run);
    expect(calls("update")[0]).toContain("PostgreSqlCRMDbContext");
  });

  it.each([
    ["Data Source=localhost;Initial Catalog=scripe;User ID=app", "SqlServer"],
    ['Data Source=ora:1521/xe;User ID=app;Application Name="test;Host=unused"', "Oracle"],
    ["Host=localhost;Database=scripe", "PostgreSql"],
  ])("infers %s by connection keys", async (connection, expected) => {
    vi.stubEnv("Database__Provider", "Auto");
    vi.stubEnv("Database__ConnectionString", connection);
    await runUnifiedUpdate({ module: "CRM" }, undefined, run);
    expect(calls("update")[0]).toContain(expected + "CRMDbContext");
  });

  it("requires an explicit provider for ambiguous Data Source aliases", async () => {
    vi.stubEnv("Database__Provider", "Auto");
    vi.stubEnv("Database__ConnectionString", "Data Source=localhost;User ID=app");
    await expect(runUnifiedUpdate({ module: "CRM" }, undefined, run)).rejects.toThrow("Database.Provider");
    expect(run).not.toHaveBeenCalled();
  });

  it("resolves module providers from local dotenv and prefixed process overrides", async () => {
    const host = join(root, "API");
    writeFileSync(join(host, ".env.development"), "Database__Mode=Multi\nDatabase__Modules__CRM__Provider=Oracle");
    writeFileSync(join(host, ".env.local"), 'Database__Modules__CRM__Provider="SqlServer"');
    await runUnifiedUpdate({ module: "CRM" }, undefined, run);
    expect(calls("update")[0]).toContain("SqlServerCRMDbContext");
    vi.stubEnv("SCRIPE_Database__Modules__CRM__Provider", "PostgreSql");
    await runUnifiedUpdate({ module: "CRM" }, undefined, run);
    expect(calls("update")[1]).toContain("PostgreSqlCRMDbContext");
  });

  it("reports a safe database reason without including row data", async () => {
    run.mockImplementation(args => {
      if (args.includes("update")) throw Object.assign(new Error("failed"), {
        stderr: "Npgsql.PostgresException (0x80004005): 23505: duplicate key\nDETAIL: private",
      });
      return fakeHost(args);
    });
    const result = runUnifiedUpdate({ all: true, showErrors: true }, undefined, run);
    await expect(result).rejects.toThrow("23505 duplicate key");
    await expect(result).rejects.not.toThrow("private");
  });

  it.each(["verbose", "showErrors"])("preserves safe build details with %s", async flag => {
    run.mockImplementation(args => {
      if (args.includes("build")) throw Object.assign(new Error("failed"), {
        stdout: "Foo.cs(2,4): error CS0103: missing field\nerror CS0123: Password=private",
      });
      return fakeHost(args);
    });
    const result = runUnifiedUpdate({ all: true, [flag]: true }, undefined, run);
    await expect(result).rejects.toThrow("Foo.cs(2,4): error CS0103: missing field");
    await expect(result).rejects.not.toThrow("private");
  });

  it("blocks a second writer and preserves the first writer's lock", async () => {
    const competingRun = vi.fn(fakeHost);
    let competing: Promise<void> | undefined;
    run.mockImplementationOnce(args => {
      competing = runUnifiedUpdate({ module: "CRM" }, undefined, competingRun);
      return fakeHost(args);
    });
    await runUnifiedUpdate({ all: true }, undefined, run);
    await expect(competing).rejects.toThrow(/lock/i);
    expect(competingRun).not.toHaveBeenCalled();
  });

  it("rejects unknown connectivity for the last module before migrating the first", async () => {
    run.mockImplementation(args => args.includes("list") && args.includes("PostgreSqlCRMDbContext")
      ? JSON.stringify([{ id: migration, applied: null }]) : fakeHost(args));
    await expect(runUnifiedUpdate({ all: true }, undefined, run)).rejects.toThrow();
    expect(calls("update")).toHaveLength(0);
  });

  it("does not call RLS or seed during a targeted migration", async () => {
    await runUnifiedUpdate({ module: "Core" }, "Init", run);
    expect(calls("update")[0]).toContain("Init");
    expect(calls("run")).toHaveLength(0);
    expect(calls("list")).toHaveLength(2);
  });

  it("reports a second seed failure and never claims completion", async () => {
    let seeds = 0;
    run.mockImplementation(args => {
      if (args.includes("--seed") && ++seeds === 2) throw new Error("seed failed");
      return fakeHost(args);
    });
    await expect(runUnifiedUpdate({ all: true, verifyIdempotent: true }, undefined, run)).rejects.toThrow(/2\/2/);
    expect(calls("--seed")).toHaveLength(2);
    expect(console.log).not.toHaveBeenCalledWith(expect.stringMatching(/^Verified /));
  });

  it("limits migration, RLS, grants and seed to the selected module", async () => {
    await runUnifiedUpdate({ module: "crm", env: "dev" }, undefined, run);
    expect(calls("update")).toHaveLength(1);
    expect(calls("update")[0]).toContain("PostgreSqlCRMDbContext");
    for (const flag of ["--rls-apply", "--rls-verify", "--rls-setup-dev-role"]) {
      expect(calls(flag).length).toBeGreaterThan(0);
      for (const args of calls(flag)) expect(args).toContain("--module=CRM");
    }
    expect(calls("--rls-setup-dev-role")[0]).toContain("--grants-only");
    expect(calls("--seed")[0]).toContain("--seed-module=CRM");
    expect(calls("--all")).toHaveLength(0);
  });

  it("never repairs dev grants or inserts demo data on a confirmed production update", async () => {
    await runUnifiedUpdate({ all: true, env: "Production", confirm: true }, undefined, run);
    expect(calls("--rls-setup-dev-role")).toHaveLength(0);
    expect(calls("--seed")).toHaveLength(1);
    expect(calls("--seed-dev")).toHaveLength(0);
    expect(calls("--rls-apply")[0]).toContain("--confirm");
    for (const [, env] of run.mock.calls) {
      expect(env).toMatchObject({ ASPNETCORE_ENVIRONMENT: "Production", DOTNET_ENVIRONMENT: "Production" });
    }
  });

  it("performs no writes in preview mode", async () => {
    await runUnifiedUpdate({ all: true, dryRun: true }, undefined, run);
    expect(run).not.toHaveBeenCalled();
  });

  it("reads large indented policy plans after host diagnostics", async () => {
    const body = JSON.stringify({ ok: true, statements: Array(1000).fill({ sql: "example" }) }, null, 2);
    run.mockImplementation(args => args.includes("--rls-apply") ? "startup\r\n" + body : fakeHost(args));
    await runUnifiedUpdate({ all: true }, undefined, run);
    expect(calls("--seed")).toHaveLength(1);
  });

  it("refuses an unknown module before running migrations", async () => {
    await expect(runUnifiedUpdate({ module: "Unknown" }, undefined, run)).rejects.toThrow();
    expect(calls("update")).toHaveLength(0);
  });

  it.each(["update", "--rls-apply", "--rls-verify"])("halts on %s failure, then permits a retry", async flag => {
    run.mockImplementation(args => {
      if (args.includes(flag)) throw new Error("dotnet failed");
      return fakeHost(args);
    });
    await expect(runUnifiedUpdate({ all: true }, undefined, run)).rejects.toThrow();
    expect(calls("--seed")).toHaveLength(0);
    run.mockReset();
    await runUnifiedUpdate({ all: true }, undefined, run);
    expect(calls("--seed")).toHaveLength(1);
  });

  it.each([
    '{"ok":false}', "invalid host output", "{}",
    '{"ok":true,"coveragePercent":99,"canaryIsolationPassed":true}',
    '{"ok":true,"coveragePercent":100,"canaryIsolationPassed":false}',
  ])("does not seed after failed RLS evidence (%s)", async json => {
    run.mockImplementation(args => args.includes("--rls-verify") ? json : fakeHost(args));
    await expect(runUnifiedUpdate({ all: true }, undefined, run)).rejects.toThrow();
    expect(calls("--seed")).toHaveLength(0);
  });

  it("fails if the database still reports pending migrations", async () => {
    run.mockImplementation(args => args.includes("list") ? JSON.stringify([{ id: migration, applied: false }]) : fakeHost(args));
    await expect(runUnifiedUpdate({ all: true }, undefined, run)).rejects.toThrow();
  });
});
