import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Command } from "commander";
import { resolveDbTarget, type ResolvedDbTarget } from "../src/commands/db-backup-helpers.js";
import {
  executeDbBackup,
  executeDbRestore,
  extractExecErrorDetail,
} from "../src/commands/db-backup-restore.js";
import { dbSnapshotCommand } from "../src/commands/db-extended.js";
import { registerDatabaseCommands } from "../src/registrars/database.js";
import {
  hasLocalFetchBinding,
  scanFrontendFeature,
  stripTypeScriptCommentsAndStrings,
} from "../src/commands/arch-check-scanner.js";
import { scanFrontendDataExchangeGates } from "../src/commands/arch-check-security-rules.js";
import type { ScripeConfig } from "../src/config/scripe-config.js";

function withTempDir(
  prefix: string,
  run: (root: string) => void | Promise<void>
): void | Promise<void> {
  const root = mkdtempSync(join(tmpdir(), prefix));
  const originalCwd = process.cwd();
  const cleanup = () => {
    try {
      process.chdir(originalCwd);
    } catch {
      // Ignore if original cwd is gone.
    }
    rmSync(root, { recursive: true, force: true });
  };
  try {
    const result = run(root);
    if (result && typeof (result as Promise<void>).then === "function") {
      return (result as Promise<void>).finally(cleanup);
    }
    cleanup();
  } catch (err) {
    cleanup();
    throw err;
  }
}

function makeFakeConfig(rootDir: string, hostDir?: string): ScripeConfig {
  return {
    rootDir,
    paths: {
      backend: {
        hostDir: hostDir ?? join(rootDir, "host"),
      },
    },
  } as unknown as ScripeConfig;
}

function writeMinimalScripeConfig(rootDir: string): void {
  writeFileSync(
    join(rootDir, "scripe.config.json"),
    JSON.stringify({
      backend: {
        root: "./SCRIPE-Backend",
        solutionFile: "SCRIPE.sln",
        modulesDir: "src/Modules",
        hostDir: "src/API",
        coreDir: "src/Core",
      },
      frontend: {
        root: "./SCRIPE-Frontend",
        modulesDir: "src/modules",
        appDir: "src/routes",
        coreDir: "src/core",
        localesDir: "src/locales",
      },
    }),
    "utf-8"
  );
}

function makeTarget(overrides?: Partial<ResolvedDbTarget>): ResolvedDbTarget {
  return {
    provider: "postgresql",
    isSingleDb: true,
    connString: "Host=localhost;Port=5432;Database=scripe_dev;Username=scripe_migrator;Password=testpass;",
    connectionSource: "migration",
    host: "localhost",
    port: "5432",
    database: "scripe_dev",
    user: "scripe_migrator",
    password: "testpass",
    environment: "Development",
    ...overrides,
  };
}

describe("SCRIPE-835 CLI fixes: db backup/restore/snapshot & arch-check fetch hygiene", () => {
  const savedEnv = { ...process.env };
  const savedCwd = process.cwd();

  beforeEach(() => {
    delete process.env.Database__MigrationConnectionString;
    delete process.env.SCRIPE_DB_MIGRATION_CONNECTION_STRING;
    delete process.env.Database__Modules__Identity__MigrationConnectionString;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.exitCode = undefined;
    process.chdir(savedCwd);
    for (const key of Object.keys(process.env)) {
      if (!(key in savedEnv)) delete process.env[key];
    }
    Object.assign(process.env, savedEnv);
  });

  describe("resolveDbTarget migration vs runtime connection resolution", () => {
    it("uses MigrationConnectionString when preferMigrator is true and falls back cleanly otherwise", async () => {
      await withTempDir("scripe-db-target-", (root) => {
        const hostDir = join(root, "SCRIPE-Backend", "src", "API");
        mkdirSync(hostDir, { recursive: true });
        writeMinimalScripeConfig(root);
        const appSettingsJson = JSON.stringify({
          Database: {
            Mode: "Single",
            Provider: "PostgreSql",
            ConnectionString: "Host=localhost;Port=5432;Database=scripe_test;Username=scripe_app;Password=app;",
            MigrationConnectionString:
              "Host=localhost;Port=5432;Database=scripe_test;Username=scripe_migrator;Password=mig;",
          },
        });
        writeFileSync(join(hostDir, "appsettings.json"), appSettingsJson, "utf-8");
        writeFileSync(join(hostDir, "appsettings.Development.json"), "{}", "utf-8");

        process.chdir(root);

        const runtimeDefault = resolveDbTarget(undefined, "development");
        expect(runtimeDefault.connectionSource).toBe("runtime");
        expect(runtimeDefault.user).toBe("scripe_app");

        const migrator = resolveDbTarget(undefined, "development", { preferMigrator: true });
        expect(migrator.connectionSource).toBe("migration");
        expect(migrator.user).toBe("scripe_migrator");

        const forcedRuntime = resolveDbTarget(undefined, "development", {
          preferMigrator: true,
          role: "runtime",
        });
        expect(forcedRuntime.connectionSource).toBe("runtime");
        expect(forcedRuntime.user).toBe("scripe_app");

        process.env.Database__MigrationConnectionString =
          "Host=env-host;Port=5433;Database=scripe_env;Username=env_migrator;Password=envpass;";
        const fromEnv = resolveDbTarget(undefined, "development", { role: "migrator" });
        expect(fromEnv.connectionSource).toBe("migration");
        expect(fromEnv.host).toBe("env-host");
        expect(fromEnv.port).toBe("5433");
        expect(fromEnv.user).toBe("env_migrator");
      });
    });

    it("supports multi-db module MigrationConnectionString and env override", async () => {
      await withTempDir("scripe-db-target-multi-", (root) => {
        const apiDir = join(root, "SCRIPE-Backend", "src", "API");
        mkdirSync(apiDir, { recursive: true });
        writeMinimalScripeConfig(root);
        writeFileSync(
          join(apiDir, "appsettings.json"),
          JSON.stringify({
            Database: {
              Mode: "Multi",
              Provider: "PostgreSql",
              ConnectionString: "Host=localhost;Database=shared;Username=shared_app;Password=app;",
              Modules: {
                Identity: {
                  Provider: "PostgreSql",
                  ConnectionString: "Host=localhost;Database=id_db;Username=id_app;Password=app;",
                  MigrationConnectionString:
                    "Host=localhost;Database=id_db;Username=id_migrator;Password=mig;",
                },
              },
            },
          }),
          "utf-8"
        );
        writeFileSync(join(apiDir, "appsettings.Development.json"), "{}", "utf-8");
        process.chdir(root);

        const cfgTarget = resolveDbTarget("Identity", "development", { preferMigrator: true });
        expect(cfgTarget.connectionSource).toBe("migration");
        expect(cfgTarget.user).toBe("id_migrator");

        process.env.Database__Modules__Identity__MigrationConnectionString =
          "Host=localhost;Database=id_db;Username=id_env_migrator;Password=env;";
        const envTarget = resolveDbTarget("Identity", "development", { preferMigrator: true });
        expect(envTarget.connectionSource).toBe("migration");
        expect(envTarget.user).toBe("id_env_migrator");
      });
    });

    it("does not leak global MigrationConnectionString into an isolated multi-db module without its own migrator string", async () => {
      await withTempDir("scripe-db-target-multi-isolated-", (root) => {
        const apiDir = join(root, "SCRIPE-Backend", "src", "API");
        mkdirSync(apiDir, { recursive: true });
        writeMinimalScripeConfig(root);
        writeFileSync(
          join(apiDir, "appsettings.json"),
          JSON.stringify({
            Database: {
              Mode: "Multi",
              Provider: "PostgreSql",
              ConnectionString: "Host=localhost;Database=shared;Username=shared_app;Password=app;",
              MigrationConnectionString:
                "Host=localhost;Database=shared;Username=shared_migrator;Password=mig;",
              Modules: {
                Identity: {
                  Provider: "PostgreSql",
                  ConnectionString: "Host=localhost;Database=id_db;Username=id_app;Password=app;",
                },
              },
            },
          }),
          "utf-8"
        );
        writeFileSync(join(apiDir, "appsettings.Development.json"), "{}", "utf-8");
        process.env.Database__MigrationConnectionString =
          "Host=localhost;Database=shared;Username=shared_env_migrator;Password=env;";
        process.chdir(root);

        const isolatedTarget = resolveDbTarget("Identity", "development", { preferMigrator: true });
        expect(isolatedTarget.database).toBe("id_db");
        expect(isolatedTarget.user).toBe("id_app");
        expect(isolatedTarget.connectionSource).toBe("runtime");
      });
    });
  });

  describe("executeDbBackup, executeDbRestore, dbSnapshotCommand & CLI registrar", () => {
    it("extracts stderr, then stdout, then message cleanly", () => {
      expect(extractExecErrorDetail({ stderr: Buffer.from("pg_dump: permission denied\n") })).toBe(
        "pg_dump: permission denied"
      );
      expect(extractExecErrorDetail({ stdout: "stdout detail", stderr: "" })).toBe("stdout detail");
      expect(extractExecErrorDetail(new Error("fallback message"))).toBe("fallback message");
    });

    it("warns on PostgreSQL runtime role and succeeds for non-empty dump", async () => {
      await withTempDir("scripe-db-backup-ok-", async (root) => {
        const warnSpy = vi.spyOn(console, "log").mockImplementation(() => {});
        const resolveSpy = vi.fn(() =>
          makeTarget({ connectionSource: "runtime", user: "scripe_app" })
        );
        const execSpy = vi.fn((_bin: string, args: readonly string[]) => {
          const outIdx = args.indexOf("-f");
          writeFileSync(String(args[outIdx + 1]), "-- valid sql dump\nSELECT 1;\n", "utf-8");
          return Buffer.alloc(0);
        });

        const result = await executeDbBackup(
          { output: join(root, "out"), format: "sql" },
          {
            loadConfig: () => makeFakeConfig(root),
            resolveDbTarget: resolveSpy,
            findPgDump: () => "pg_dump",
            execFileSync: execSpy as any,
          }
        );

        expect(resolveSpy).toHaveBeenCalledWith(undefined, undefined, {
          preferMigrator: true,
          role: undefined,
        });
        expect(result.sizeBytes).toBeGreaterThan(0);
        expect(existsSync(result.backupFile)).toBe(true);
        const output = warnSpy.mock.calls.flat().join(" ");
        expect(output).toContain("scripe_app");
      });
    });

    it("rejects and deletes a 0-byte backup dump", async () => {
      await withTempDir("scripe-db-backup-zero-", async (root) => {
        vi.spyOn(console, "log").mockImplementation(() => {});
        let capturedPath = "";
        const execSpy = vi.fn((_bin: string, args: readonly string[]) => {
          const outIdx = args.indexOf("-f");
          capturedPath = String(args[outIdx + 1]);
          writeFileSync(capturedPath, "", "utf-8");
          return Buffer.alloc(0);
        });

        await expect(
          executeDbBackup(
            { output: join(root, "out"), role: "migrator" },
            {
              loadConfig: () => makeFakeConfig(root),
              resolveDbTarget: () => makeTarget(),
              findPgDump: () => "pg_dump",
              execFileSync: execSpy as any,
            }
          )
        ).rejects.toThrow(/0-byte/i);

        expect(capturedPath).not.toBe("");
        expect(existsSync(capturedPath)).toBe(false);
      });
    });

    it("surfaces stderr and removes partial 0-byte file on pg_dump failure", async () => {
      await withTempDir("scripe-db-backup-err-", async (root) => {
        vi.spyOn(console, "log").mockImplementation(() => {});
        let capturedPath = "";
        const execSpy = vi.fn((_bin: string, args: readonly string[]) => {
          const outIdx = args.indexOf("-f");
          capturedPath = String(args[outIdx + 1]);
          writeFileSync(capturedPath, "", "utf-8");
          const err: any = new Error("Command failed");
          err.stderr = Buffer.from("pg_dump: error: permission denied for table __EFMigrationsHistory\n");
          throw err;
        });

        await expect(
          executeDbBackup(
            { output: join(root, "out") },
            {
              loadConfig: () => makeFakeConfig(root),
              resolveDbTarget: () => makeTarget({ connectionSource: "runtime", user: "scripe_app" }),
              findPgDump: () => "pg_dump",
              execFileSync: execSpy as any,
            }
          )
        ).rejects.toThrow(/permission denied for table __EFMigrationsHistory/);

        expect(existsSync(capturedPath)).toBe(false);
      });
    });

    it("rejects invalid --role values and honors role='runtime' on restore", async () => {
      await withTempDir("scripe-db-restore-", async (root) => {
        vi.spyOn(console, "log").mockImplementation(() => {});
        const dumpPath = join(root, "sample.sql");
        writeFileSync(dumpPath, "SELECT 1;\n", "utf-8");

        await expect(
          executeDbBackup(
            { output: root, role: "unexpected" as any },
            { loadConfig: () => makeFakeConfig(root) }
          )
        ).rejects.toThrow(/Invalid --role/);

        const resolveSpy = vi.fn(() => makeTarget({ connectionSource: "runtime", user: "scripe_app" }));
        const execSpy = vi.fn(() => Buffer.alloc(0));

        await executeDbRestore(
          dumpPath,
          { role: "runtime" },
          {
            loadConfig: () => makeFakeConfig(root),
            resolveDbTarget: resolveSpy,
            findPsql: () => "psql",
            execFileSync: execSpy as any,
          }
        );

        expect(resolveSpy).toHaveBeenCalledWith(undefined, undefined, {
          preferMigrator: false,
          role: "runtime",
        });
        expect((execSpy.mock.calls[0] as any)?.[1]).toContain("ON_ERROR_STOP=1");

        execSpy.mockImplementationOnce(() => {
          const err: any = new Error("psql failed");
          err.stderr = Buffer.from("ERROR: must be owner of table tenants");
          throw err;
        });

        await expect(
          executeDbRestore(
            dumpPath,
            {},
            {
              loadConfig: () => makeFakeConfig(root),
              resolveDbTarget: () => makeTarget(),
              findPsql: () => "psql",
              execFileSync: execSpy as any,
            }
          )
        ).rejects.toThrow(/must be owner of table tenants/);
      });
    });

    it("propagates process.exitCode = 1 when dbSnapshotCommand fails", async () => {
      await withTempDir("scripe-db-snapshot-fail-", async (root) => {
        vi.spyOn(console, "log").mockImplementation(() => {});
        vi.spyOn(console, "error").mockImplementation(() => {});
        writeMinimalScripeConfig(root);
        process.chdir(root);

        await dbSnapshotCommand({ module: "bad/name" });
        expect(process.exitCode).toBe(1);
      });
    });

    it("registers --role on db backup, restore, and snapshot", () => {
      const program = new Command();
      registerDatabaseCommands(program);
      const db = program.commands.find((c) => c.name() === "db");
      expect(db).toBeDefined();
      for (const sub of ["backup", "restore", "snapshot"]) {
        const cmd = db!.commands.find((c) => c.name() === sub);
        expect(cmd, `db ${sub} missing`).toBeDefined();
        const roleOpt = cmd!.options.find((o) => o.long === "--role");
        expect(roleOpt, `db ${sub} missing --role`).toBeDefined();
      }
    });
  });

  describe("arch-check FE-023 & FE-038 shadowed fetch hygiene", () => {
    it("detects valid local fetch bindings and rejects direct global fetch aliases", () => {
      expect(
        hasLocalFetchBinding(
          stripTypeScriptCommentsAndStrings(
            `const fetch = async () => locator.offeringsRepository.fetchOfferings();`
          )
        )
      ).toBe(true);
      expect(
        hasLocalFetchBinding(stripTypeScriptCommentsAndStrings(`function fetch() { return 1; }`))
      ).toBe(true);
      expect(
        hasLocalFetchBinding(stripTypeScriptCommentsAndStrings(`const fetch = window.fetch;`))
      ).toBe(false);
      expect(
        hasLocalFetchBinding(stripTypeScriptCommentsAndStrings(`const fetch = globalThis.fetch;`))
      ).toBe(false);
      expect(
        hasLocalFetchBinding(
          stripTypeScriptCommentsAndStrings(
            `const fetch: () => Promise<Response> = window.fetch;`
          )
        )
      ).toBe(false);
      expect(
        hasLocalFetchBinding(
          stripTypeScriptCommentsAndStrings(
            `const fetch: () => Promise<Response> = globalThis.fetch;`
          )
        )
      ).toBe(false);
      expect(
        hasLocalFetchBinding(
          stripTypeScriptCommentsAndStrings(`const fetch = (window.fetch);`)
        )
      ).toBe(false);
      expect(
        hasLocalFetchBinding(
          stripTypeScriptCommentsAndStrings(
            `let fetch = async () => []; fetch = window.fetch;`
          )
        )
      ).toBe(false);
      expect(
        hasLocalFetchBinding(
          stripTypeScriptCommentsAndStrings(
            `const fetch: () => Promise<void> = async () => { await repo.fetch(); };`
          )
        )
      ).toBe(true);
      expect(
        hasLocalFetchBinding(stripTypeScriptCommentsAndStrings(`import { fetch } from "cross-fetch";`))
      ).toBe(false);
    });

    it("allows shadowed local fetch and member .fetch(), while still catching raw global fetch, window.fetch, globalThis.fetch, and aliases", () => {
      withTempDir("scripe-fe-fetch-", (root) => {
        const feSrc = join(root, "src");
        const featureDir = join(feSrc, "modules", "academy", "programs", "src");
        const vmDir = join(featureDir, "presentation", "viewmodels");
        mkdirSync(vmDir, { recursive: true });

        // Safe: local arrow shadowed fetch (useAcademyProgramsViewModel.ts pattern) + member .fetch()
        writeFileSync(
          join(vmDir, "safeLocalFetch.ts"),
          `export async function load(repo: { fetch: () => Promise<number[]> }) {
  const fetch = async () => repo.fetch();
  return await fetch().catch(() => []);
}
`,
          "utf-8"
        );

        // Safe: local function fetch declaration + invocation
        writeFileSync(
          join(vmDir, "safeFnDecl.ts"),
          `export async function load() {
  async function fetch() { return []; }
  return await fetch();
}
`,
          "utf-8"
        );

        // Unsafe: bare global fetch
        writeFileSync(
          join(vmDir, "badBareFetch.ts"),
          `export async function load() {
  return await fetch("/api/v1/programs");
}
`,
          "utf-8"
        );

        // Unsafe: explicit window.fetch & globalThis.fetch even when local fetch exists
        writeFileSync(
          join(vmDir, "badExplicitGlobal.ts"),
          `export async function load() {
  const fetch = async () => [];
  await fetch();
  await window.fetch("/api/v1/a");
  return await globalThis.fetch("/api/v1/b");
}
`,
          "utf-8"
        );

        // Unsafe: aliasing global fetch must NOT bypass FE-023 or FE-038
        writeFileSync(
          join(vmDir, "badAliasFetch.ts"),
          `export async function load() {
  const fetch = window.fetch;
  return await fetch("/api/v1/alias");
}
`,
          "utf-8"
        );

        // Unsafe: typed arrow-function annotation aliasing global fetch must NOT bypass FE-023 or FE-038
        writeFileSync(
          join(vmDir, "badTypedAliasFetch.ts"),
          `export async function load() {
  const fetch: () => Promise<Response> = window.fetch;
  return await fetch();
}
`,
          "utf-8"
        );

        // Safe: typed arrow-function annotation defining a local helper must NOT trigger FE-023 or FE-038
        writeFileSync(
          join(vmDir, "safeTypedLocalFetch.ts"),
          `export async function load(repo: { fetch: () => Promise<number[]> }) {
  const fetch: () => Promise<number[]> = async () => repo.fetch();
  return await fetch();
}
`,
          "utf-8"
        );

        // Unsafe: parenthesized global alias must NOT bypass FE-023 or FE-038
        writeFileSync(
          join(vmDir, "badParenAlias.ts"),
          `export async function load() {
  const fetch = (window.fetch);
  return await fetch("/api/v1/paren");
}
`,
          "utf-8"
        );

        // Unsafe: reassigning local binding to global fetch must NOT bypass FE-023 or FE-038
        writeFileSync(
          join(vmDir, "badReassign.ts"),
          `export async function load() {
  let fetch: any = async () => [];
  fetch = window.fetch;
  return await fetch("/api/v1/reassign");
}
`,
          "utf-8"
        );

        // Unsafe: sibling scope local fetch must NOT silence unrelated top-level fetch()
        writeFileSync(
          join(vmDir, "badSiblingScope.ts"),
          `function localOnly() {
  const fetch = async () => [];
  return fetch();
}
export const leaked = () => fetch("/api/v1/items");
`,
          "utf-8"
        );

        // Unsafe: axios call still caught by FE-023
        writeFileSync(
          join(vmDir, "badAxios.ts"),
          `export async function load() {
  return await axios.get("/api/v1/axios");
}
`,
          "utf-8"
        );

        const fe023 = scanFrontendFeature(featureDir, "academy", "programs", {
          routeOwnershipMap: new Map(),
          skipRouteOwnership: true,
          skipPageRoutes: true,
          rules: ["FE-023"],
        }).filter((v) => v.rule.startsWith("FE-023"));

        const fe038 = scanFrontendDataExchangeGates(root).filter((v) =>
          v.rule.startsWith("FE-038")
        );

        const countByFile = (list: Array<{ file?: string }>, name: string) =>
          list.filter((v) => v.file?.endsWith(name)).length;

        expect(countByFile(fe023, "safeLocalFetch.ts")).toBe(0);
        expect(countByFile(fe038, "safeLocalFetch.ts")).toBe(0);

        expect(countByFile(fe023, "safeFnDecl.ts")).toBe(0);
        expect(countByFile(fe038, "safeFnDecl.ts")).toBe(0);

        expect(countByFile(fe023, "badBareFetch.ts")).toBe(1);
        expect(countByFile(fe038, "badBareFetch.ts")).toBe(1);

        expect(countByFile(fe023, "badExplicitGlobal.ts")).toBe(2);
        expect(countByFile(fe038, "badExplicitGlobal.ts")).toBe(2);

        expect(countByFile(fe023, "badAliasFetch.ts")).toBe(1);
        expect(countByFile(fe038, "badAliasFetch.ts")).toBe(1);

        expect(countByFile(fe023, "badTypedAliasFetch.ts")).toBe(1);
        expect(countByFile(fe038, "badTypedAliasFetch.ts")).toBe(1);

        expect(countByFile(fe023, "safeTypedLocalFetch.ts")).toBe(0);
        expect(countByFile(fe038, "safeTypedLocalFetch.ts")).toBe(0);

        expect(countByFile(fe023, "badParenAlias.ts")).toBe(1);
        expect(countByFile(fe038, "badParenAlias.ts")).toBe(1);

        expect(countByFile(fe023, "badReassign.ts")).toBe(1);
        expect(countByFile(fe038, "badReassign.ts")).toBe(1);

        expect(countByFile(fe023, "badSiblingScope.ts")).toBe(1);
        expect(countByFile(fe038, "badSiblingScope.ts")).toBe(1);

        expect(countByFile(fe023, "badAxios.ts")).toBe(1);
      });
    });
  });
});
