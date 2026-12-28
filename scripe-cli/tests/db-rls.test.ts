import { Command } from "commander";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  assertSafeRoleName,
  buildDotnetRlsRunArgs,
  buildRlsHostArgs,
  dbRlsApplyCommand,
  dbRlsSetupDevRoleCommand,
  dbRlsStatusCommand,
  dbRlsVerifyCommand,
  evaluateRlsSafetyGuard,
  formatDevRolePostSetupInstructions,
  formatRlsSummaryNotes,
  formatVerifySuccessNotes,
  generateDevRoleSetupSql,
  isRlsProductionTarget,
  normalizeRlsMode,
  parseRlsHostJsonOutput,
} from "../src/commands/db-rls.js";
import { resolveBackendTestFilter } from "../src/commands/run-tests.js";
import { registerDatabaseCommands } from "../src/registrars/database.js";
import { generateManifest } from "../scripts/export-manifest.js";
import { loadConfig } from "../src/config/scripe-config.js";
import * as print from "../src/utils/printer.js";
import * as runner from "../src/utils/runner.js";
import * as resolveEnv from "../src/utils/resolve-environment.js";
import * as uiIndex from "../src/ui/index.js";

describe("scripe db rls — Command Registration, Guards, Builders & Formatters", () => {
  let originalExitCode: number | undefined;

  beforeEach(() => {
    originalExitCode = process.exitCode;
    process.exitCode = 0;
  });

  afterEach(() => {
    process.exitCode = originalExitCode;
    vi.restoreAllMocks();
  });

  it("registers all 4 db rls subcommands in Commander and manifest with accurate safety tiers", () => {
    const program = new Command();
    registerDatabaseCommands(program);

    const dbCmd = program.commands.find((c) => c.name() === "db");
    expect(dbCmd).toBeDefined();

    const rlsCmd = dbCmd!.commands.find((c) => c.name() === "rls");
    expect(rlsCmd).toBeDefined();

    const subNames = rlsCmd!.commands.map((c) => c.name()).sort();
    expect(subNames).toEqual(["apply", "setup-dev-role", "status", "verify"]);

    // Verify setup-dev-role exposes --app-role, --migrator-role, --app-password, --migrator-password
    const setupCmd = rlsCmd!.commands.find((c) => c.name() === "setup-dev-role")!;
    const setupFlags = setupCmd.options.map((o) => o.long);
    expect(setupFlags).toEqual(
      expect.arrayContaining([
        "--env",
        "--dry-run",
        "--grants-only",
        "--app-role",
        "--migrator-role",
        "--app-password",
        "--migrator-password",
      ])
    );

    const manifest = generateManifest();
    const byName = new Map(manifest.commands.map((c) => [c.fullName, c]));

    expect(byName.get("scripe db rls status")?.safetyTier).toBe("READ_ONLY");
    expect(byName.get("scripe db rls verify")?.safetyTier).toBe("READ_ONLY");
    expect(byName.get("scripe db rls apply")?.safetyTier).toBe("OPERATIONAL_MUTATING");
    expect(byName.get("scripe db rls apply")?.supportsConfirm).toBe(true);
    expect(byName.get("scripe db rls apply")?.supportsDryRun).toBe(true);
    expect(byName.get("scripe db rls setup-dev-role")?.safetyTier).toBe("OPERATIONAL_MUTATING");
    expect(byName.get("scripe db rls setup-dev-role")?.supportsDryRun).toBe(true);
  });

  it("builds exact Host/API CLI and dotnet run arguments for all 4 RLS subcommands", () => {
    const statusArgs = buildRlsHostArgs("status", {
      module: "CRM",
      env: "Development",
      json: true,
    });
    expect(statusArgs).toEqual([
      "--rls-status",
      "--module=CRM",
      "--env=Development",
      "--json",
    ]);

    const dotnetStatus = buildDotnetRlsRunArgs(
      "SCRIPE-Backend/src/Host/API",
      statusArgs
    );
    expect(dotnetStatus).toEqual([
      "run",
      "--no-launch-profile",
      "--project",
      "SCRIPE-Backend/src/Host/API",
      "--",
      "--rls-status",
      "--module=CRM",
      "--env=Development",
      "--json",
    ]);

    const dotnetNoProj = buildDotnetRlsRunArgs(undefined, statusArgs);
    expect(dotnetNoProj).toEqual([
      "run",
      "--no-launch-profile",
      "--",
      "--rls-status",
      "--module=CRM",
      "--env=Development",
      "--json",
    ]);

    expect(
      buildRlsHostArgs("apply", {
        all: true,
        env: "Production",
        mode: "enforce",
        confirm: true,
      })
    ).toEqual([
      "--rls-apply",
      "--all",
      "--env=Production",
      "--mode=enforce",
      "--confirm",
    ]);

    expect(
      buildRlsHostArgs("verify", { all: true, env: "Development", json: true })
    ).toEqual(["--rls-verify", "--all", "--env=Development", "--json"]);

    expect(
      buildRlsHostArgs("setup-dev-role", {
        env: "Development",
        dryRun: true,
        grantsOnly: true,
        appRole: "custom_app",
        migratorRole: "custom_mig",
        appPassword: "dev-app-password",
        migratorPassword: "dev-mig-password",
      })
    ).toEqual([
      "--rls-setup-dev-role",
      "--env=Development",
      "--dry-run",
      "--grants-only",
      "--app-role=custom_app",
      "--migrator-role=custom_mig",
      "--app-password=dev-app-password",
      "--migrator-password=dev-mig-password",
    ]);

    expect(() => assertSafeRoleName("scripe_app; DROP TABLE x")).toThrow(/Invalid role name/);

    expect(() =>
      buildRlsHostArgs("status", { module: "CRM; rm -rf /" })
    ).toThrow();
  });

  it("validates RLS enforcement mode values", () => {
    expect(normalizeRlsMode(undefined)).toBeUndefined();
    expect(normalizeRlsMode("off")).toBe("off");
    expect(normalizeRlsMode("Audit")).toBe("audit");
    expect(normalizeRlsMode("ENFORCE")).toBe("enforce");
    expect(() => normalizeRlsMode("permissive")).toThrow(/Invalid RLS mode/);
  });

  it("enforces production safety guards for apply and setup-dev-role", () => {
    const prodEnv = { aspnetEnv: "Production", label: "Production" };
    const devEnv = { aspnetEnv: "Development", label: "Development" };

    expect(isRlsProductionTarget("production", prodEnv)).toBe(true);
    expect(isRlsProductionTarget("prod", prodEnv)).toBe(true);
    expect(
      isRlsProductionTarget(undefined, devEnv, {
        ASPNETCORE_ENVIRONMENT: "Production",
      })
    ).toBe(true);
    // H-3 regression: --env Development MUST NOT bypass Production host env
    expect(
      isRlsProductionTarget("Development", devEnv, {
        ASPNETCORE_ENVIRONMENT: "Production",
      })
    ).toBe(true);
    expect(
      isRlsProductionTarget("development", devEnv, {
        DOTNET_ENVIRONMENT: "prod",
      })
    ).toBe(true);
    expect(isRlsProductionTarget("development", devEnv, {})).toBe(false);

    // H-3 regression: ASPNETCORE_ENVIRONMENT=Production + --env Development is STILL blocked
    const downgradedApply = evaluateRlsSafetyGuard(
      "apply",
      { env: "Development", all: true, mode: "enforce" },
      devEnv,
      { ASPNETCORE_ENVIRONMENT: "Production" }
    );
    expect(downgradedApply.allowed).toBe(false);
    expect(downgradedApply.isProduction).toBe(true);
    expect(downgradedApply.reason).toMatch(/--confirm/);

    const downgradedApplyConfirmed = evaluateRlsSafetyGuard(
      "apply",
      { env: "Development", all: true, mode: "enforce", confirm: true },
      devEnv,
      { ASPNETCORE_ENVIRONMENT: "Production" }
    );
    expect(downgradedApplyConfirmed.allowed).toBe(true);
    expect(downgradedApplyConfirmed.isProduction).toBe(true);

    const downgradedDevRole = evaluateRlsSafetyGuard(
      "setup-dev-role",
      { env: "Development", dryRun: true },
      devEnv,
      { ASPNETCORE_ENVIRONMENT: "Production" }
    );
    expect(downgradedDevRole.allowed).toBe(false);
    expect(downgradedDevRole.isProduction).toBe(true);
    expect(downgradedDevRole.reason).toMatch(/setup-dev-role/);

    // apply in production without --confirm and without --dry-run -> BLOCKED
    const unconfirmedProdApply = evaluateRlsSafetyGuard(
      "apply",
      { env: "production", all: true, mode: "enforce" },
      prodEnv
    );
    expect(unconfirmedProdApply.allowed).toBe(false);
    expect(unconfirmedProdApply.reason).toMatch(/--confirm/);

    // apply in production with --dry-run -> ALLOWED
    expect(
      evaluateRlsSafetyGuard(
        "apply",
        { env: "production", all: true, dryRun: true },
        prodEnv
      ).allowed
    ).toBe(true);

    // apply in production with --confirm -> ALLOWED
    expect(
      evaluateRlsSafetyGuard(
        "apply",
        { env: "production", all: true, confirm: true, mode: "enforce" },
        prodEnv
      ).allowed
    ).toBe(true);

    // setup-dev-role in production -> ALWAYS BLOCKED
    const prodDevRole = evaluateRlsSafetyGuard(
      "setup-dev-role",
      { env: "production", dryRun: true },
      prodEnv
    );
    expect(prodDevRole.allowed).toBe(false);
    expect(prodDevRole.reason).toMatch(/setup-dev-role/);

    // mutually exclusive -m and --all -> BLOCKED
    const bothFlags = evaluateRlsSafetyGuard(
      "status",
      { module: "CRM", all: true },
      devEnv
    );
    expect(bothFlags.allowed).toBe(false);
    expect(bothFlags.reason).toMatch(/Cannot specify both/);

    // invalid mode -> BLOCKED
    const badMode = evaluateRlsSafetyGuard(
      "apply",
      { all: true, mode: "invalid" },
      devEnv
    );
    expect(badMode.allowed).toBe(false);
    expect(badMode.reason).toMatch(/Invalid RLS mode/);
  });

  it("refuses unconfirmed production dbRlsApplyCommand and production dbRlsSetupDevRoleCommand", async () => {
    const printErrorSpy = vi.spyOn(print, "error").mockImplementation(() => {});

    await dbRlsApplyCommand({ env: "production", all: true, mode: "enforce" });
    expect(printErrorSpy).toHaveBeenCalledWith(
      expect.stringContaining("--confirm")
    );
    expect(process.exitCode).toBe(1);

    process.exitCode = 0;
    printErrorSpy.mockClear();

    await dbRlsSetupDevRoleCommand({ env: "production" });
    expect(printErrorSpy).toHaveBeenCalledWith(
      expect.stringContaining("setup-dev-role")
    );
    expect(process.exitCode).toBe(1);

    // H-3 regression: command entrypoints also block --env Development when ASPNETCORE_ENVIRONMENT=Production
    const prevAspEnv = process.env.ASPNETCORE_ENVIRONMENT;
    process.env.ASPNETCORE_ENVIRONMENT = "Production";
    try {
      process.exitCode = 0;
      printErrorSpy.mockClear();
      await dbRlsApplyCommand({ env: "development", all: true, mode: "enforce" });
      expect(printErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining("--confirm")
      );
      expect(process.exitCode).toBe(1);

      process.exitCode = 0;
      printErrorSpy.mockClear();
      await dbRlsSetupDevRoleCommand({ env: "development", dryRun: true });
      expect(printErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining("setup-dev-role")
      );
      expect(process.exitCode).toBe(1);
    } finally {
      if (prevAspEnv === undefined) {
        delete process.env.ASPNETCORE_ENVIRONMENT;
      } else {
        process.env.ASPNETCORE_ENVIRONMENT = prevAspEnv;
      }
    }
  });

  it("prints Supabase-safe idempotent SQL and appsettings.local.json instructions in setup-dev-role --dry-run", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const dryRunSpy = vi
      .spyOn(print, "dryRunBanner")
      .mockImplementation(() => {});

    await dbRlsSetupDevRoleCommand({
      env: "development",
      dryRun: true,
      appRole: "local_app",
      migratorRole: "local_mig",
    });

    expect(dryRunSpy).toHaveBeenCalled();
    expect(process.exitCode).toBe(0);
    const printed = logSpy.mock.calls.map((c) => c.join(" ")).join("\n");
    expect(printed).toContain("local_app");
    expect(printed).toContain("local_mig");
    expect(printed).toContain("appsettings.local.json");
    expect(printed).toContain("MigrationConnectionString");
  });

  it("uses cwd = config.paths.backend.hostDir for all dotnet run calls and skips ensureRestore on apply --dry-run", async () => {
    const config = loadConfig();
    const restoreSpy = vi
      .spyOn(resolveEnv, "ensureRestore")
      .mockImplementation(() => {});
    const tryRunFileSpy = vi.spyOn(runner, "tryRunFile").mockReturnValue({
      ok: true,
      output: JSON.stringify({
        ok: true,
        provider: "PostgreSql",
        role: { roleName: "scripe_app", isSuperuser: false, canBypassRls: false },
        coveragePercent: 100,
        canaryIsolationPassed: true,
      }),
    });
    const execTelemetrySpy = vi
      .spyOn(uiIndex, "executeWithTelemetry")
      .mockResolvedValue({ ok: true, exitCode: 0, durationMs: 10 } as never);
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(print, "dryRunBanner").mockImplementation(() => {});

    // 1. status --json -> tryRunFile uses hostDir cwd
    await dbRlsStatusCommand({ env: "development", all: true, json: true });
    expect(tryRunFileSpy).toHaveBeenLastCalledWith(
      "dotnet",
      expect.arrayContaining(["run", "--no-launch-profile", "--", "--rls-status", "--all"]),
      expect.objectContaining({ cwd: config.paths.backend.hostDir })
    );

    // 2. verify --json -> tryRunFile uses hostDir cwd
    await dbRlsVerifyCommand({ env: "development", all: true, json: true });
    expect(tryRunFileSpy).toHaveBeenLastCalledWith(
      "dotnet",
      expect.arrayContaining(["run", "--no-launch-profile", "--", "--rls-verify", "--all"]),
      expect.objectContaining({ cwd: config.paths.backend.hostDir })
    );

    // 3. apply --dry-run -> skips ensureRestore() and uses hostDir cwd
    restoreSpy.mockClear();
    await dbRlsApplyCommand({ env: "development", all: true, mode: "enforce", dryRun: true });
    expect(restoreSpy).not.toHaveBeenCalled();
    expect(execTelemetrySpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        command: "dotnet",
        cwd: config.paths.backend.hostDir,
        args: expect.arrayContaining(["--rls-apply", "--dry-run"]),
      })
    );

    // 4. apply (live) -> calls ensureRestore() and uses hostDir cwd
    restoreSpy.mockClear();
    await dbRlsApplyCommand({ env: "development", all: true, mode: "enforce" });
    expect(restoreSpy).toHaveBeenCalledTimes(1);
    expect(execTelemetrySpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ cwd: config.paths.backend.hostDir })
    );

    // 5. setup-dev-role (live) -> forwards role/password/grants-only flags and uses hostDir cwd
    await dbRlsSetupDevRoleCommand({
      env: "development",
      grantsOnly: true,
      appRole: "scripe_app",
      migratorRole: "scripe_migrator",
      appPassword: "pwd1",
      migratorPassword: "pwd2",
    });
    expect(execTelemetrySpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        cwd: config.paths.backend.hostDir,
        args: expect.arrayContaining([
          "--rls-setup-dev-role",
          "--grants-only",
          "--app-role=scripe_app",
          "--migrator-role=scripe_migrator",
          "--app-password=pwd1",
          "--migrator-password=pwd2",
        ]),
      })
    );
  });

  it("parses Host/API RLS JSON payloads even with Serilog {...} noise and fails closed on invalid output", () => {
    const noisyOutput = [
      "Building...",
      '[12:00:01 INF] Request {TraceId: "abc-123", Module: "CRM"} starting',
      '{"@t":"2026-12-06T12:00:01Z","@m":"Serilog structured boot line"}',
      JSON.stringify(
        {
          ok: true,
          environment: "Development",
          provider: "PostgreSql",
          mode: "Enforce",
          role: {
            roleName: "scripe_app",
            isSuperuser: false,
            canBypassRls: false,
          },
          coveragePercent: 100,
          canaryIsolationPassed: true,
          modules: [
            {
              module: "CRM",
              schema: "crm",
              totalTables: 15,
              protectedTables: 15,
              forcedTables: 15,
              missingPolicies: [],
            },
          ],
        },
        null,
        2
      ),
      '[12:00:02 INF] Completed {ElapsedMs: 42}',
    ].join("\n");

    const parsed = parseRlsHostJsonOutput(noisyOutput);
    expect(parsed.ok).toBe(true);
    expect(parsed.parseError).toBe(false);
    expect(parsed.role?.isRestricted).toBe(true);
    expect(parsed.coveragePercent).toBe(100);
    expect(parsed.canaryIsolationPassed).toBe(true);
    expect(parsed.modules).toHaveLength(1);

    // Provider-aware verify notes for PostgreSQL, SQL Server, and Oracle
    expect(formatVerifySuccessNotes("PostgreSql").join("\n")).toContain("rolsuper = false");
    expect(formatVerifySuccessNotes("SqlServer").join("\n")).toContain("ALTER ANY SECURITY POLICY");
    expect(formatVerifySuccessNotes("SqlServer").join("\n")).not.toContain("rolsuper");
    expect(formatVerifySuccessNotes("Oracle").join("\n")).toContain("EXEMPT ACCESS POLICY");
    expect(formatVerifySuccessNotes("Oracle").join("\n")).not.toContain("rolsuper");

    const notes = formatRlsSummaryNotes("verify", parsed);
    expect(notes.join("\n")).toContain("rolsuper=false, rolbypassrls=false");
    expect(notes.join("\n")).toContain("100.0%");
    expect(notes.join("\n")).toContain("PASSED");

    // Empty / corrupted output must fail closed
    expect(parseRlsHostJsonOutput("").parseError).toBe(true);
    expect(parseRlsHostJsonOutput("").ok).toBe(false);
    expect(parseRlsHostJsonOutput("Unhandled exception: DB unreachable").parseError).toBe(true);
    expect(parseRlsHostJsonOutput("[]").parseError).toBe(true);
  });

  it("generates Supabase-safe idempotent dev role setup SQL for PostgreSQL, SQL Server, and Oracle", () => {
    const pgSql = generateDevRoleSetupSql("PostgreSql");
    // Must omit NOSUPERUSER / NOBYPASSRLS / NOREPLICATION on CREATE/ALTER ROLE for Supabase compatibility
    expect(pgSql).not.toMatch(/CREATE ROLE[^\n]*(?:NOSUPERUSER|NOBYPASSRLS|NOREPLICATION)/i);
    expect(pgSql).not.toMatch(/ALTER ROLE[^\n]*(?:NOSUPERUSER|NOBYPASSRLS|NOREPLICATION)/i);
    // Must verify rolsuper = false AND rolbypassrls = false post-check
    expect(pgSql).toContain("rolsuper, rolbypassrls");
    expect(pgSql).toContain("IF v_is_super THEN");
    expect(pgSql).toContain("v_can_set_migrator_defaults");
    expect(pgSql).toContain("d.deptype IN ('a', 'i')");
    expect(pgSql).toContain("IF NOT v_app_login OR v_app_createdb OR v_app_createrole THEN");
    expect(pgSql).toContain("ALTER TABLE %I.%I OWNER TO %I");
    expect(pgSql).toContain("ALTER SEQUENCE %I.%I OWNER TO %I");
    expect(pgSql).toContain("'hangfire'");
    expect(pgSql).toContain("ALTER DEFAULT PRIVILEGES FOR ROLE");
    // Must NOT grant USAGE on schema public to scripe_app
    expect(pgSql).not.toMatch(/GRANT USAGE ON SCHEMA public TO/i);
    expect(pgSql).toContain('public."__EFMigrationsHistory"');

    // --grants-only omits CREATE/ALTER ROLE across all 3 providers while keeping safety checks
    const pgGrantsOnly = generateDevRoleSetupSql("PostgreSql", { grantsOnly: true });
    expect(pgGrantsOnly).not.toMatch(/CREATE ROLE/i);
    expect(pgGrantsOnly).not.toMatch(/ALTER ROLE/i);
    expect(pgGrantsOnly).toContain("rolsuper, rolbypassrls");
    expect(pgGrantsOnly).toContain("IF NOT v_app_login OR v_app_createdb OR v_app_createrole THEN");

    const mssqlGrantsOnly = generateDevRoleSetupSql("SqlServer", { grantsOnly: true });
    expect(mssqlGrantsOnly).not.toMatch(/CREATE LOGIN/i);
    expect(mssqlGrantsOnly).toContain("ALTER ROLE [db_datareader] ADD MEMBER [scripe_app]");

    const oraGrantsOnly = generateDevRoleSetupSql("Oracle", { grantsOnly: true });
    expect(oraGrantsOnly).not.toMatch(/CREATE USER/i);
    expect(oraGrantsOnly).toContain("RAISE_APPLICATION_ERROR(-20901");

    const instructions = formatDevRolePostSetupInstructions("PostgreSql").join("\n");
    expect(instructions).toContain("appsettings.local.json");
    expect(instructions).toContain("Username=scripe_app");
    expect(instructions).toContain("Username=scripe_migrator");

    const mssql = generateDevRoleSetupSql("SqlServer", {
      database: "SCRIPE_LOCAL",
    });
    expect(mssql).toContain("CREATE LOGIN [scripe_app]");
    expect(mssql).toContain("ALTER ROLE [db_datareader] ADD MEMBER [scripe_app]");
    expect(mssql).toContain("ALTER ROLE [db_datawriter] ADD MEMBER [scripe_app]");
    expect(mssql).toContain("ALTER ROLE [db_owner] ADD MEMBER [scripe_migrator]");

    const ora = generateDevRoleSetupSql("Oracle");
    expect(ora).toContain("GRANT EXECUTE ON DBMS_RLS TO SCRIPE_MIGRATOR");
    expect(ora).toContain("EXEMPT ACCESS POLICY");
  });
});

describe("Local Loopback RLS Test Filter Resolution (run-tests.ts & check.ts)", () => {
  it("runs all tests unfiltered when Docker is running", () => {
    const res = resolveBackendTestFilter(true, {});
    expect(res.filter).toBeUndefined();
    expect(res.mode).toBe("docker");
  });

  it("runs full API.IntegrationTests without Docker when SCRIPE_API_TEST_POSTGRESQL is set", () => {
    const res = resolveBackendTestFilter(false, {
      SCRIPE_API_TEST_POSTGRESQL: "Host=127.0.0.1;Database=scripe_test;Username=scripe_app;Password=dev",
    });
    expect(res.filter).toBeUndefined();
    expect(res.mode).toBe("loopback-full");
  });

  it("includes Category=RlsVerification without Docker ONLY when BOTH SCRIPE_RLS_APP_POSTGRESQL_TEST and SCRIPE_RLS_MIGRATOR_POSTGRESQL_TEST are set", () => {
    // Only APP set without MIGRATOR -> must NOT enable loopback-rls
    const appOnly = resolveBackendTestFilter(false, {
      SCRIPE_RLS_APP_POSTGRESQL_TEST: "Host=127.0.0.1;Database=scripe_rls_test;Username=scripe_app;Password=dev",
    });
    expect(appOnly.filter).toBe("FullyQualifiedName!~API.IntegrationTests");
    expect(appOnly.mode).toBe("skip-integration");

    // Only MIGRATOR set without APP -> must NOT enable loopback-rls
    const migratorOnly = resolveBackendTestFilter(false, {
      SCRIPE_RLS_MIGRATOR_POSTGRESQL_TEST: "Host=127.0.0.1;Database=scripe_rls_test;Username=scripe_migrator;Password=dev",
    });
    expect(migratorOnly.filter).toBe("FullyQualifiedName!~API.IntegrationTests");
    expect(migratorOnly.mode).toBe("skip-integration");

    // Both set -> enables loopback-rls
    const both = resolveBackendTestFilter(false, {
      SCRIPE_RLS_APP_POSTGRESQL_TEST: "Host=127.0.0.1;Database=scripe_rls_test;Username=scripe_app;Password=dev",
      SCRIPE_RLS_MIGRATOR_POSTGRESQL_TEST: "Host=127.0.0.1;Database=scripe_rls_test;Username=scripe_migrator;Password=dev",
    });
    expect(both.filter).toBe(
      "FullyQualifiedName!~API.IntegrationTests|Category=RlsVerification"
    );
    expect(both.mode).toBe("loopback-rls");
  });

  it("excludes API.IntegrationTests when neither Docker nor loopback env vars are set", () => {
    const res = resolveBackendTestFilter(false, {
      SCRIPE_API_TEST_POSTGRESQL: "   ",
      SCRIPE_RLS_APP_POSTGRESQL_TEST: "",
      SCRIPE_RLS_MIGRATOR_POSTGRESQL_TEST: "",
    });
    expect(res.filter).toBe("FullyQualifiedName!~API.IntegrationTests");
    expect(res.mode).toBe("skip-integration");
  });
});
