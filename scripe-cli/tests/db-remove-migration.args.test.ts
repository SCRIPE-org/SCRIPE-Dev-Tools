import { describe, expect, it } from "vitest";
import {
  buildDatabaseRemoveMigrationEfArgs,
  shouldRefuseUnforcedAllProviderMigrationRemoval,
} from "../src/commands/db.js";

const context = {
  moduleDir: "backend/Modules/OrganizationCore/OrganizationCore.Infrastructure",
  apiProjectDir: "backend/Host/API",
  contextName: "OracleOrganizationCoreDbContext",
};

describe("scripe db remove-migration EF arguments", () => {
  it("preserves EF's applied-migration check unless force was explicitly requested", () => {
    expect(buildDatabaseRemoveMigrationEfArgs(context)).toEqual([
      "ef",
      "migrations",
      "remove",
      "--project",
      context.moduleDir,
      "--startup-project",
      context.apiProjectDir,
      "--context",
      context.contextName,
    ]);
  });

  it("passes force only when explicitly requested and preserves the no-build option", () => {
    expect(buildDatabaseRemoveMigrationEfArgs({ ...context, force: true, noBuild: true })).toEqual([
      "ef",
      "migrations",
      "remove",
      "--force",
      "--no-build",
      "--project",
      context.moduleDir,
      "--startup-project",
      context.apiProjectDir,
      "--context",
      context.contextName,
    ]);
  });

  it("refuses an unforced all-provider removal before any provider is modified", () => {
    expect(shouldRefuseUnforcedAllProviderMigrationRemoval()).toBe(true);
    expect(shouldRefuseUnforcedAllProviderMigrationRemoval("Oracle")).toBe(false);
    expect(shouldRefuseUnforcedAllProviderMigrationRemoval(undefined, true)).toBe(false);
  });
});
