import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Command } from "commander";
import { applyGlobalProgramOptions } from "../src/utils/command-options.js";

const mockSpies = vi.hoisted(() => ({
  dbResetCommand: vi.fn(),
  runUnifiedUpdate: vi.fn(),
  dbRemoveMigrationCommand: vi.fn(),
  dbRestoreCommand: vi.fn(),
  dbPruneBackupsCommand: vi.fn(),
  cryptoRevokeCommand: vi.fn(),
  removeModuleCommand: vi.fn(),
  removeFeatureCommand: vi.fn(),
  removeBgServiceCommand: vi.fn(),
  rebrandCommand: vi.fn(),
  envInitCommand: vi.fn(),
  secretsGenerateCommand: vi.fn(),
  execSync: vi.fn(),
  executeWithTelemetry: vi.fn(),
  run: vi.fn(),
}));

vi.mock("../src/commands/db-lifecycle.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/commands/db-lifecycle.js")>();
  return {
    ...actual,
    dbResetCommand: mockSpies.dbResetCommand,
  };
});

vi.mock("../src/commands/db-update.js", () => ({ runUnifiedUpdate: mockSpies.runUnifiedUpdate }));

vi.mock("../src/commands/db.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/commands/db.js")>();
  return {
    ...actual,
    dbRemoveMigrationCommand: mockSpies.dbRemoveMigrationCommand,
  };
});

vi.mock("../src/commands/db-backup-restore.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/commands/db-backup-restore.js")>();
  return {
    ...actual,
    dbRestoreCommand: mockSpies.dbRestoreCommand,
  };
});

vi.mock("../src/commands/db-backup-manage.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/commands/db-backup-manage.js")>();
  return {
    ...actual,
    dbPruneBackupsCommand: mockSpies.dbPruneBackupsCommand,
  };
});

vi.mock("../src/commands/crypto.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/commands/crypto.js")>();
  return {
    ...actual,
    cryptoRevokeCommand: mockSpies.cryptoRevokeCommand,
  };
});

vi.mock("../src/commands/remove-module.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/commands/remove-module.js")>();
  return {
    ...actual,
    removeModuleCommand: mockSpies.removeModuleCommand,
  };
});

vi.mock("../src/commands/remove-feature.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/commands/remove-feature.js")>();
  return {
    ...actual,
    removeFeatureCommand: mockSpies.removeFeatureCommand,
  };
});

vi.mock("../src/commands/remove-bg-service.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/commands/remove-bg-service.js")>();
  return {
    ...actual,
    removeBgServiceCommand: mockSpies.removeBgServiceCommand,
  };
});

vi.mock("../src/commands/rebrand.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/commands/rebrand.js")>();
  return {
    ...actual,
    rebrandCommand: mockSpies.rebrandCommand,
  };
});

vi.mock("../src/commands/env.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/commands/env.js")>();
  return {
    ...actual,
    envInitCommand: mockSpies.envInitCommand,
  };
});

vi.mock("../src/commands/security.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/commands/security.js")>();
  return {
    ...actual,
    secretsGenerateCommand: mockSpies.secretsGenerateCommand,
  };
});

vi.mock("child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("child_process")>();
  return {
    ...actual,
    execSync: mockSpies.execSync,
  };
});

vi.mock("../src/ui/index.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/ui/index.js")>();
  return {
    ...actual,
    executeWithTelemetry: mockSpies.executeWithTelemetry,
  };
});

vi.mock("../src/utils/runner.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/utils/runner.js")>();
  return {
    ...actual,
    run: mockSpies.run,
  };
});

vi.mock("../src/utils/resolve-environment.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/utils/resolve-environment.js")>();
  return {
    ...actual,
    ensureRestore: vi.fn(),
    resolveEnvironment: vi.fn(() => ({
      label: "Development",
      aspnetEnv: "Development",
      envVars: { ASPNETCORE_ENVIRONMENT: "Development" },
    })),
  };
});

import { registerDatabaseCommands } from "../src/registrars/database.js";
import { registerCryptoCommands } from "../src/registrars/crypto.js";
import { registerScaffoldingCommands } from "../src/registrars/scaffolding.js";
import { registerEnterpriseCommands } from "../src/registrars/enterprise.js";
import { registerInfraCommands } from "../src/registrars/infrastructure.js";
import { registerBuildDevCommands } from "../src/registrars/build-dev.js";
import { registerQualityCommands } from "../src/registrars/quality.js";
import { healthCommand, e2eCommand } from "../src/commands/advanced.js";

function createFullProgram(): Command {
  const program = new Command();
  program.name("scripe").version("5.1.0").exitOverride();
  applyGlobalProgramOptions(program);
  registerDatabaseCommands(program);
  registerCryptoCommands(program);
  registerScaffoldingCommands(program);
  registerEnterpriseCommands(program);
  registerInfraCommands(program);
  registerBuildDevCommands(program);
  registerQualityCommands(program);
  return program;
}

describe("CLI Evolution Fixes: Global Option Shadowing & Ergonomic Flags", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSpies.executeWithTelemetry.mockResolvedValue({
      ok: true,
      exitCode: 0,
      durationMs: 1,
      stdout: "",
      stderr: "",
      events: [],
      errors: [],
      warnings: [],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("1. Commander v13 global --confirm / --force option shadowing", () => {
    it("forwards the unified db update controls and optional migration", async () => {
      await createFullProgram().parseAsync([
        "node", "scripe", "db", "update", "--all", "-p", "Oracle", "-e", "uat",
        "--dry-run", "--no-build", "--verify-idempotent", "--seed", "dev",
      ]);
      expect(mockSpies.runUnifiedUpdate).toHaveBeenCalledWith(expect.objectContaining({
        all: true, provider: "Oracle", env: "uat", dryRun: true, build: false,
        verifyIdempotent: true, seed: "dev",
      }), undefined);

      await createFullProgram().parseAsync([
        "node", "scripe", "db", "update", "Initial", "-m", "Core", "--migration-only",
      ]);
      expect(mockSpies.runUnifiedUpdate).toHaveBeenLastCalledWith(
        expect.objectContaining({ module: "Core", migrationOnly: true }), "Initial",
      );
    });

    it("forwards --confirm on `scripe db reset -m Venue --confirm` despite root global -y/--confirm", async () => {
      const program = createFullProgram();
      await program.parseAsync(["node", "scripe", "db", "reset", "-m", "Venue", "--confirm"]);

      expect(mockSpies.dbResetCommand).toHaveBeenCalledTimes(1);
      expect(mockSpies.dbResetCommand).toHaveBeenCalledWith(
        expect.objectContaining({ module: "Venue", confirm: true })
      );
    });

    it("forwards -y and leading --confirm on `db reset`", async () => {
      const p1 = createFullProgram();
      await p1.parseAsync(["node", "scripe", "db", "reset", "-m", "Venue", "-y"]);
      expect(mockSpies.dbResetCommand).toHaveBeenLastCalledWith(
        expect.objectContaining({ module: "Venue", confirm: true })
      );

      const p2 = createFullProgram();
      await p2.parseAsync(["node", "scripe", "--confirm", "db", "reset", "-m", "Venue"]);
      expect(mockSpies.dbResetCommand).toHaveBeenLastCalledWith(
        expect.objectContaining({ module: "Venue", confirm: true })
      );
    });

    it("keeps confirm undefined when neither --confirm nor -y is passed (preserving Tier-4 safety gates)", async () => {
      const program = createFullProgram();
      await program.parseAsync(["node", "scripe", "db", "reset", "-m", "Venue"]);

      expect(mockSpies.dbResetCommand).toHaveBeenCalledTimes(1);
      const passedOpts = mockSpies.dbResetCommand.mock.calls[0][0];
      expect(passedOpts.confirm).toBeUndefined();
    });

    it("forwards --confirm / --force across all other guarded commands (db, crypto, scaffolding, enterprise)", async () => {
      await createFullProgram().parseAsync(["node", "scripe", "db", "update", "-m", "Venue", "-e", "production", "--confirm"]);
      expect(mockSpies.runUnifiedUpdate.mock.calls[0][0]).toMatchObject({ module: "Venue", env: "production", confirm: true });

      await createFullProgram().parseAsync(["node", "scripe", "db", "remove-migration", "-m", "Venue", "--force"]);
      expect(mockSpies.dbRemoveMigrationCommand).toHaveBeenCalledWith("Venue", undefined, undefined, true, false);

      await createFullProgram().parseAsync(["node", "scripe", "db", "restore", "backup.sql", "-e", "production", "--confirm"]);
      expect(mockSpies.dbRestoreCommand).toHaveBeenCalledWith("backup.sql", expect.objectContaining({ env: "production", confirm: true }));

      await createFullProgram().parseAsync(["node", "scripe", "db", "prune-backups", "--keep", "3", "--confirm"]);
      expect(mockSpies.dbPruneBackupsCommand).toHaveBeenCalledWith(expect.objectContaining({ keep: "3", confirm: true }));

      await createFullProgram().parseAsync(["node", "scripe", "crypto", "revoke", "-t", "acme", "-v", "2", "--confirm"]);
      expect(mockSpies.cryptoRevokeCommand).toHaveBeenCalledWith(expect.objectContaining({ tenant: "acme", version: 2, confirm: true }));

      await createFullProgram().parseAsync(["node", "scripe", "crypto", "revoke", "-t", "acme", "--key-version", "3", "--confirm"]);
      expect(mockSpies.cryptoRevokeCommand).toHaveBeenCalledWith(expect.objectContaining({ tenant: "acme", version: 3, confirm: true }));

      await createFullProgram().parseAsync(["node", "scripe", "remove-module", "Products", "--confirm"]);
      expect(mockSpies.removeModuleCommand).toHaveBeenCalledWith("Products", expect.objectContaining({ confirm: true }));

      await createFullProgram().parseAsync(["node", "scripe", "remove-feature", "Products", "Invoice", "--confirm"]);
      expect(mockSpies.removeFeatureCommand).toHaveBeenCalledWith("Products", "Invoice", expect.objectContaining({ confirm: true }));

      await createFullProgram().parseAsync(["node", "scripe", "remove-bg-service", "Products", "--confirm"]);
      expect(mockSpies.removeBgServiceCommand).toHaveBeenCalledWith("Products", expect.objectContaining({ confirm: true }));

      await createFullProgram().parseAsync(["node", "scripe", "rebrand", "-n", "ACME", "--confirm"]);
      expect(mockSpies.rebrandCommand).toHaveBeenCalledWith(expect.objectContaining({ name: "ACME", confirm: true }));

      await createFullProgram().parseAsync(["node", "scripe", "env", "init", "--force"]);
      expect(mockSpies.envInitCommand).toHaveBeenCalledWith(expect.objectContaining({ force: true }));

      await createFullProgram().parseAsync(["node", "scripe", "secrets", "generate", "--force"]);
      expect(mockSpies.secretsGenerateCommand).toHaveBeenCalledWith(expect.objectContaining({ force: true }));
    });
  });

  describe("2. Health default URL (:5035)", () => {
    it("documents http://localhost:5035 in the `health` command argument description", () => {
      const program = createFullProgram();
      const healthCmd = program.commands.find((c) => c.name() === "health");
      expect(healthCmd).toBeDefined();
      const urlArg = (healthCmd as any)._args?.[0];
      expect(urlArg?.description).toContain("http://localhost:5035");
    });

    it("defaults healthCommand() to http://localhost:5035/health and /health/ready", async () => {
      const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
        new Response("Healthy", { status: 200 })
      );
      vi.spyOn(console, "log").mockImplementation(() => {});

      await healthCommand(undefined, { json: true });
      expect(fetchMock).toHaveBeenCalledWith("http://localhost:5035/health", expect.any(Object));

      await healthCommand(undefined, { ready: true, json: true });
      expect(fetchMock).toHaveBeenLastCalledWith("http://localhost:5035/health/ready", expect.any(Object));
    });
  });

  describe("3. `dev backend --no-browser` support", () => {
    it("sets DOTNET_WATCH_SUPPRESS_LAUNCH_BROWSER=1 when --no-browser is passed", async () => {
      const program = createFullProgram();
      await program.parseAsync(["node", "scripe", "dev", "backend", "--no-browser", "-p", "5035"]);

      expect(mockSpies.execSync).toHaveBeenCalledTimes(1);
      const [cmd, execOpts] = mockSpies.execSync.mock.calls[0];
      expect(cmd).toContain("dotnet watch run");
      expect(cmd).toContain("--urls http://localhost:5035");
      expect(execOpts.env.DOTNET_WATCH_SUPPRESS_LAUNCH_BROWSER).toBe("1");
    });

    it("does not set DOTNET_WATCH_SUPPRESS_LAUNCH_BROWSER when --no-browser is omitted", async () => {
      const program = createFullProgram();
      await program.parseAsync(["node", "scripe", "dev", "backend"]);

      expect(mockSpies.execSync).toHaveBeenCalledTimes(1);
      const [, execOpts] = mockSpies.execSync.mock.calls[0];
      expect(execOpts.env.DOTNET_WATCH_SUPPRESS_LAUNCH_BROWSER).toBeUndefined();
    });
  });

  describe("4. `e2e --project <browser>` support", () => {
    it("registers --project <browser> on the `e2e` command", () => {
      const program = createFullProgram();
      const e2eCmd = program.commands.find((c) => c.name() === "e2e");
      expect(e2eCmd).toBeDefined();
      const projectOpt = e2eCmd?.options.find((o) => o.long === "--project");
      expect(projectOpt).toBeDefined();
      expect(projectOpt?.flags).toContain("<browser>");
    });

    it("forwards --project <browser> to Playwright test args in headless and interactive modes", async () => {
      const program = createFullProgram();
      await program.parseAsync(["node", "scripe", "e2e", "tests/smoke.spec.ts", "--project", "chromium", "--headed"]);

      expect(mockSpies.executeWithTelemetry).toHaveBeenCalledTimes(1);
      expect(mockSpies.executeWithTelemetry).toHaveBeenCalledWith(
        expect.objectContaining({
          command: "pnpm",
          args: ["exec", "playwright", "test", "tests/smoke.spec.ts", "--project", "chromium", "--headed"],
        })
      );

      await e2eCommand("tests/smoke.spec.ts", { project: "firefox", ui: true });
      expect(mockSpies.run).toHaveBeenCalledWith(
        "pnpm exec playwright test tests/smoke.spec.ts --project firefox --ui",
        expect.any(Object)
      );
    });
  });
});
