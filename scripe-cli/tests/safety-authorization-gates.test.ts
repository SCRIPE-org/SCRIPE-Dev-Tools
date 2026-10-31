import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { isProtectedModule, removeModuleCommand } from "../src/commands/remove-module.js";
import { isProtectedEntity, removeFeatureCommand } from "../src/commands/remove-feature.js";
import { cryptoRevokeCommand } from "../src/commands/crypto.js";
import { dbResetCommand } from "../src/commands/db-lifecycle.js";
import { shouldRefuseUnforcedAllProviderMigrationRemoval } from "../src/commands/db.js";
import { log } from "../src/utils/logger.js";
import * as print from "../src/utils/printer.js";

describe("Safety Authorization Gates & Destructive Operation Guardrails", () => {
  let originalExitCode: number | undefined;

  beforeEach(() => {
    originalExitCode = process.exitCode;
    process.exitCode = 0;
  });

  afterEach(() => {
    process.exitCode = originalExitCode;
    vi.restoreAllMocks();
  });

  describe("remove-module protection", () => {
    it("identifies protected core and frontend infrastructure modules", () => {
      expect(isProtectedModule("Identity")).toBe(true);
      expect(isProtectedModule("identity")).toBe(true);
      expect(isProtectedModule("_template")).toBe(true);
      expect(isProtectedModule("auth")).toBe(true);
      expect(isProtectedModule("system")).toBe(true);
      expect(isProtectedModule("Venue")).toBe(false);
      expect(isProtectedModule("Products")).toBe(false);
    });

    it("strictly refuses to remove protected module Identity even with confirm: true", async () => {
      const logErrorSpy = vi.spyOn(log, "error").mockImplementation(() => {});

      await removeModuleCommand("Identity", { confirm: true });

      expect(logErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining('Refusing to remove protected core module "Identity"')
      );
      expect(process.exitCode).toBe(1);
    });

    it("strictly refuses to remove protected frontend infrastructure module even with confirm: true", async () => {
      const logErrorSpy = vi.spyOn(log, "error").mockImplementation(() => {});

      await removeModuleCommand("auth", { confirm: true, frontendOnly: true });

      expect(logErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining('Refusing to remove protected')
      );
      expect(process.exitCode).toBe(1);
    });
  });

  describe("remove-feature protection", () => {
    it("identifies protected core entities in security modules", () => {
      expect(isProtectedEntity("Identity", "User")).toBe(true);
      expect(isProtectedEntity("Identity", "user")).toBe(true);
      expect(isProtectedEntity("Identity", "Role")).toBe(true);
      expect(isProtectedEntity("Identity", "Tenant")).toBe(true);
      expect(isProtectedEntity("Identity", "Permission")).toBe(true);
      expect(isProtectedEntity("Identity", "RefreshToken")).toBe(true);
      expect(isProtectedEntity("Identity", "CustomWidget")).toBe(false);
      expect(isProtectedEntity("Venue", "Court")).toBe(false);
    });

    it("strictly refuses to remove User from Identity even with confirm: true", async () => {
      const logErrorSpy = vi.spyOn(log, "error").mockImplementation(() => {});

      await removeFeatureCommand("Identity", "User", { confirm: true });

      expect(logErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining('Refusing to remove protected core entity "User" from module "Identity"')
      );
      expect(process.exitCode).toBe(1);
    });
  });

  describe("crypto-revoke protection", () => {
    it("refuses revocation if tenant is missing even with confirm: true", async () => {
      const printErrorSpy = vi.spyOn(print, "error").mockImplementation(() => {});

      await cryptoRevokeCommand({ tenant: "", version: 1, confirm: true });

      expect(printErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining("A valid tenant code is required")
      );
      expect(process.exitCode).toBe(1);
    });

    it("refuses revocation if version is invalid or non-positive even with confirm: true", async () => {
      const printErrorSpy = vi.spyOn(print, "error").mockImplementation(() => {});

      await cryptoRevokeCommand({ tenant: "tenant-alpha", version: -1, confirm: true });

      expect(printErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining("A positive key version number is required")
      );
      expect(process.exitCode).toBe(1);
    });

    it("refuses revocation if confirm is false or omitted", async () => {
      const printErrorSpy = vi.spyOn(print, "error").mockImplementation(() => {});

      await cryptoRevokeCommand({ tenant: "tenant-alpha", version: 2, confirm: false });

      expect(printErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining("Emergency revocation requires explicit confirmation")
      );
      expect(process.exitCode).toBe(1);
    });
  });

  describe("db-reset production guard", () => {
    it("permanently disables db reset in production environment even with confirm: true", async () => {
      const printErrorSpy = vi.spyOn(print, "error").mockImplementation(() => {});

      await dbResetCommand({ module: "Venue", env: "production", confirm: true });

      expect(printErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining("Database reset is permanently disabled for production environments")
      );
      expect(process.exitCode).toBe(1);
    });

    it("refuses db reset without confirm in development environment", async () => {
      const printWarnSpy = vi.spyOn(print, "warn").mockImplementation(() => {});
      const exitSpy = vi.spyOn(process, "exit").mockImplementation((() => {}) as any);

      await dbResetCommand({ module: "Venue", env: "development", confirm: false });

      expect(printWarnSpy).toHaveBeenCalledWith(
        expect.stringContaining("Use --confirm to proceed")
      );
      expect(exitSpy).toHaveBeenCalledWith(1);
      expect(process.exitCode).toBe(1);
    });
  });

  describe("all-provider migration removal guard", () => {
    it("refuses unforced migration removal across all providers", () => {
      expect(shouldRefuseUnforcedAllProviderMigrationRemoval(undefined, false)).toBe(true);
      expect(shouldRefuseUnforcedAllProviderMigrationRemoval("", false)).toBe(true);
    });

    it("allows migration removal when specific provider is targeted", () => {
      expect(shouldRefuseUnforcedAllProviderMigrationRemoval("SqlServer", false)).toBe(false);
      expect(shouldRefuseUnforcedAllProviderMigrationRemoval("PostgreSql", false)).toBe(false);
    });

    it("allows all-provider removal only when explicit force is provided", () => {
      expect(shouldRefuseUnforcedAllProviderMigrationRemoval(undefined, true)).toBe(false);
    });
  });
});
