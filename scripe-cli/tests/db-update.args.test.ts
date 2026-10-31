import { describe, expect, it } from "vitest";
import { buildDatabaseUpdateEfArgs } from "../src/commands/db.js";

const context = {
  moduleDir: "backend/Modules/Communication/Communication.Infrastructure",
  apiProjectDir: "backend/Host/API",
  contextName: "PostgreSqlCommunicationDbContext",
};

describe("scripe db update EF arguments", () => {
  it("uses the module context and existing build by default", () => {
    expect(buildDatabaseUpdateEfArgs(context)).toEqual([
      "ef",
      "database",
      "update",
      "--project",
      context.moduleDir,
      "--startup-project",
      context.apiProjectDir,
      "--context",
      context.contextName,
    ]);
  });

  it("supports a targeted migration with no-build for one module", () => {
    expect(buildDatabaseUpdateEfArgs({ ...context, migration: "InitialCommunication", noBuild: true })).toEqual([
      "ef",
      "database",
      "update",
      "InitialCommunication",
      "--no-build",
      "--project",
      context.moduleDir,
      "--startup-project",
      context.apiProjectDir,
      "--context",
      context.contextName,
    ]);
  });
});
