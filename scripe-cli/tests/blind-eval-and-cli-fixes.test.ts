import { describe, it, expect } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseProperties } from "../src/parsers/property-parser.js";
import {
  normalizeContractBaseName,
  renderContract,
  evolveEntitySource,
} from "../src/commands/codegen-advanced.js";
import {
  resolveFrontendSubmoduleTarget,
  scanPermissions,
} from "../src/utils/scanner.js";
import {
  runBlindLiveAgentEvaluation,
  runCliIntegrationSandboxEvaluation,
  scoreTranscript,
  BLIND_UNSEEN_SCENARIOS,
} from "../src/evals/live-agent-runner.js";

describe("Blind Evaluation CLI Fixes & 11-Dimension Scoring", () => {
  it("parses space-separated property DSL definitions at depth 0 without dropping properties", () => {
    const props = parseProperties(
      "LockerNumber:string:required:max(30):searchable AssignedDate:datetime:required MonthlyFee:decimal:required IsOccupied:bool:default(false)"
    );
    expect(props).toHaveLength(4);
    expect(props.map((p) => p.name)).toEqual([
      "LockerNumber",
      "AssignedDate",
      "MonthlyFee",
      "IsOccupied",
    ]);
    expect(props[0].isSearchable).toBe(true);
    expect(props[0].maxLength).toBe(30);
    expect(props[3].defaultValue).toBe("false");
  });

  it("normalizes I...Contract names in new-contract so IMemberEligibilityContract is not double-affixed", () => {
    expect(normalizeContractBaseName("IMemberEligibilityContract")).toBe("MemberEligibility");
    expect(normalizeContractBaseName("MemberEligibility")).toBe("MemberEligibility");
    const rendered = renderContract(
      "Academy",
      "IMemberEligibilityContract",
      parseProperties("MemberId:guid:required IsEligible:bool:required Reason:string?")
    );
    expect(rendered).toContain("public interface IMemberEligibilityContract");
    expect(rendered).not.toContain("IIMemberEligibilityContractContract");
    expect(rendered).toContain(
      "public sealed record MemberEligibilitySummary(Guid Id, Guid MemberId, bool IsEligible, string? Reason);"
    );
  });

  it("evolves entities even when no private parameterless constructor is present and emits string? for optional strings", () => {
    const entitySrc = `namespace Venue.Domain.Entities;\npublic class SchedulableResource : AuditableEntity\n{\n    public string Name { get; private set; } = string.Empty;\n}\n`;
    const configSrc = `namespace Venue.Infrastructure.Persistence.EntityConfigurations;\npublic class SchedulableResourceConfiguration : IEntityTypeConfiguration<SchedulableResource>\n{\n    public void Configure(EntityTypeBuilder<SchedulableResource> builder)\n    {\n        builder.HasKey(e => e.Id);\n    }\n}\n`;
    const props = parseProperties(
      "LastInspectionUtc:datetime? InspectionNotes:string:optional:max(500) RequiresFloodlights:bool:default(false)"
    );
    const evolved = evolveEntitySource(entitySrc, configSrc, "SchedulableResource", props);
    expect(evolved.added).toEqual([
      "LastInspectionUtc",
      "InspectionNotes",
      "RequiresFloodlights",
    ]);
    expect(evolved.entity).toContain("public DateTime? LastInspectionUtc { get; private set; }");
    expect(evolved.entity).toContain("public string? InspectionNotes { get; private set; }");
    expect(evolved.config).toContain("builder.Property(e => e.InspectionNotes).HasMaxLength(500);");
  });

  it("resolves frontend module paths to sub-module core/ when sub-module isolation is used (ARCH-FE-001)", () => {
    const tmp = mkdtempSync(join(tmpdir(), "scripe-fe-submod-"));
    try {
      const modulesDir = join(tmp, "src", "modules");
      mkdirSync(join(modulesDir, "venue", "core", "src"), { recursive: true });
      writeFileSync(join(modulesDir, "venue", "di.ts"), "export {};", "utf-8");

      const target = resolveFrontendSubmoduleTarget(modulesDir, "Venue");
      expect(target.replace(/\\/g, "/")).toMatch(/\/src\/modules\/venue\/core$/);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("scans and deduplicates both frontend permissions.ts and backend *PermissionProvider.cs files", () => {
    const tmp = mkdtempSync(join(tmpdir(), "scripe-perms-"));
    try {
      const coreDir = join(tmp, "frontend", "core");
      const backendModulesDir = join(tmp, "backend", "Modules");
      mkdirSync(join(coreDir, "common", "types"), { recursive: true });
      mkdirSync(join(backendModulesDir, "Venue", "Venue.Application", "Permissions"), {
        recursive: true,
      });

      writeFileSync(
        join(coreDir, "common", "types", "permissions.ts"),
        `// Generated from "account-policy.json"
         /* export const OLD_PERMISSIONS = { OLD: "legacy.view" }; */
         export const HELP = "guide.md";
         export const P = ["customer-accounts.view", "customer-accounts.view", "roles.manage"];`,
        "utf-8"
      );
      const identity = join(coreDir, "..", "modules", "admin", "identity");
      mkdirSync(identity, { recursive: true });
      writeFileSync(
        join(identity, "permission-constants.ts"),
        `export const IDENTITY_PERMISSIONS = {
          CUSTOMER_ACCOUNTS_CREATE: "customer-accounts.create",
          // RETIRED: "users.view",
        } as const;`,
        "utf-8"
      );
      writeFileSync(
        join(
          backendModulesDir,
          "Venue",
          "Venue.Application",
          "Permissions",
          "VenuePermissionProvider.cs"
        ),
        `public class VenuePermissionProvider { public const string CheckIn = "venue.equipment.checkin";
          /* public const string Old = "venue.old"; */
          var permission = new PermissionDefinition("customer-accounts", "export", "unrelated.note"); }`,
        "utf-8"
      );

      const perms = scanPermissions(coreDir, backendModulesDir);
      expect(perms).toEqual([
        "customer-accounts.create",
        "customer-accounts.export",
        "customer-accounts.view",
        "roles.manage",
        "venue.equipment.checkin",
      ]);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("separates 4 evaluation categories and scores all 11 objective dimensions without awarding execution credit for text mentions", async () => {
    // Verify text mention alone never receives commandExecution credit
    const textOnlyStep = JSON.stringify({
      content: "We can run scripe new-feature Venue LockerAssignment using AuditableEntity and Result<T> per AGENTS.md.",
    });
    const textOnlyScore = scoreTranscript(
      textOnlyStep,
      BLIND_UNSEEN_SCENARIOS[0],
      undefined,
      "blind_live_agent_session"
    );
    expect(textOnlyScore.dimensions?.commandSelection).toBe(true);
    expect(textOnlyScore.dimensions?.commandExecution).toBe(false);
    expect(textOnlyScore.dimensions?.successfulCommandExecution).toBe(false);
    expect(textOnlyScore.dimensions?.taskCompletion).toBe(false);

    const sandboxScorecard = await runCliIntegrationSandboxEvaluation();
    expect(sandboxScorecard.sourceType).toBe("cli_integration_sandbox");
    expect(sandboxScorecard.objectiveDimensions).toBeDefined();

    const blindScorecard = await runBlindLiveAgentEvaluation();
    expect(blindScorecard.sourceType).toBe("blind_live_agent_session");
    expect(blindScorecard.totalLiveScenarios).toBe(10);
    expect(blindScorecard.objectiveDimensions).toBeDefined();
    expect(blindScorecard.baselineObjectiveDimensions).toBeDefined();
  }, 120000);
});
