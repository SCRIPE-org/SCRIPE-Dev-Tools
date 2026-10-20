import { describe, expect, it } from "vitest";
import { parseMigrationStatusOutput } from "../src/commands/db-lifecycle.js";

describe("scripe db status migration output parsing", () => {
  it("reports applied and pending migration identifiers without counting CLI noise", () => {
    const result = parseMigrationStatusOutput([
      "Build started...",
      "Using environment 'Development'.",
      "20261019141735_IdentityEnforceModuleSchema",
      "20261020120000_AddSearchIndex (Pending)",
      "Done.",
    ].join("\n"));

    expect(result).toEqual({
      status: "verified",
      migrations: [
        { name: "20261019141735_IdentityEnforceModuleSchema", applied: true },
        { name: "20261020120000_AddSearchIndex", applied: false },
      ],
    });
  });

  it("never reports applied status when EF says migration state is unavailable", () => {
    const result = parseMigrationStatusOutput([
      "20261019141735_IdentityEnforceModuleSchema",
      "Pending status not shown. Unable to determine which migrations have been applied.",
    ].join("\n"));

    expect(result.status).toBe("unknown");
    expect(result.error).toContain("could not determine");
    expect(result.migrations).toEqual([
      { name: "20261019141735_IdentityEnforceModuleSchema", applied: null },
    ]);
  });

  it("does not call unreachable database migrations verified pending", () => {
    const result = parseMigrationStatusOutput([
      "An error occurred using the connection to database 'SCRIPE_SHARED_SF_API_STAGE280_TEST' on server 'tcp://localhost:5432'.",
      "20261019141735_IdentityEnforceModuleSchema (Pending)",
    ].join("\n"));

    expect(result.status).toBe("unknown");
    expect(result.migrations).toEqual([
      { name: "20261019141735_IdentityEnforceModuleSchema", applied: null },
    ]);
  });

  it("returns unknown when EF returns no migration identifiers", () => {
    expect(parseMigrationStatusOutput("Build started...\nDone.")).toEqual({
      status: "unknown",
      error: "EF Core returned no recognizable migration identifiers.",
      migrations: [],
    });
  });
});
