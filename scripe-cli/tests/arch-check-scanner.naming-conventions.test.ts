import { describe, it, expect } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  calculateScore,
  findEphemeralNamingToken,
  scanBackendModule,
  scanBackendNamingGovernance,
  scanFrontendFeature,
  scanFrontendNamingGovernance,
} from "../src/commands/arch-check-scanner.js";

function withTempDir(prefix: string, run: (root: string) => void): void {
  const root = mkdtempSync(join(tmpdir(), prefix));
  try {
    run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe("arch-check-scanner: BE-036 & FE-034 Domain-First Naming Governance", () => {
  describe("findEphemeralNamingToken positive & safe-domain allowlist", () => {
    it.each([
      ["Wave1SecurityAndScopingTests.cs", "Wave1"],
      ["SecurityWave2AuthHostTests.cs", "Wave2"],
      ["CrmSecurityAndPhaseAHardeningTests.cs", "PhaseA"],
      ["PhaseDAccessibility.test.tsx", "PhaseD"],
      ["Phase2DataExchangeFeatureTests.cs", "Phase2"],
      ["AstraFlowMilestone2ChallengerTests.cs", "Milestone2"],
      ["AccountMilestone9FeatureQuotaTests.cs", "Milestone9"],
      ["Task1RunnerTests.cs", "Task1"],
      ["Sprint3CleanupTests.cs", "Sprint3"],
      ["Ticket42Service.cs", "Ticket42"],
      ["workspace-start-pages-wave1-2.spec.ts", "wave1"],
      ["venue-phase2-consolidation-acceptance.spec.ts", "phase2"],
      ["security-wave2.test.ts", "wave2"],
      ["generic-crud-view.phasec.test.tsx", "phasec"],
      ["nexus-shell-phase-d.test.tsx", "phase-d"],
      ["customField.wave34.locale.test.ts", "wave34"],
      ["task-1.test.ts", "task-1"],
      ["sprint-1.spec.ts", "sprint-1"],
    ])("flags ephemeral identifier '%s' -> '%s'", (name, expectedToken) => {
      expect(findEphemeralNamingToken(name)).toBe(expectedToken);
    });

    it.each([
      "GradientWaveLayout.tsx",
      "ExternalAuthStateTicket.cs",
      "TwoFactorPendingTicket.cs",
      "ITwoFactorPendingTicketService.cs",
      "ProjectTask.cs",
      "TaskService.cs",
      "ITaskRepository.cs",
      "CreateTaskCommand.cs",
      "CreateTenantStep1.tsx",
      "SetupStep2Profile.tsx",
      "CrmWorkflowRuleStep2Configurator.tsx",
      "useClickToBookStep0.ts",
      "phased-rollout.ts",
      "PhasedActivationService.cs",
      "AdminWorkspaceEntryCommandsTests.cs",
      "nexus-shell-accessibility.test.tsx",
    ])("allows safe domain/UI identifier '%s'", (name) => {
      expect(findEphemeralNamingToken(name)).toBeNull();
    });
  });

  describe("BE-036: Backend src/ and tests/ filename & C# type declaration scanner", () => {
    it("flags ephemeral filenames and class/interface/record/enum declarations in src/ and tests/", () => {
      withTempDir("scripe-be036-", (root) => {
        const backendRoot = join(root, "SCRIPE-Backend");
        const modulesDir = join(backendRoot, "src", "Modules");
        const venueDomain = join(modulesDir, "Venue", "Venue.Domain", "Entities");
        const venueApp = join(modulesDir, "Venue", "Venue.Application");
        const venueInfra = join(modulesDir, "Venue", "Venue.Infrastructure");
        const testsDir = join(backendRoot, "tests", "Identity.Application.Tests", "Landing");

        mkdirSync(venueDomain, { recursive: true });
        mkdirSync(venueApp, { recursive: true });
        mkdirSync(venueInfra, { recursive: true });
        mkdirSync(testsDir, { recursive: true });

        writeFileSync(
          join(venueDomain, "Court.cs"),
          "namespace Venue.Domain.Entities;\npublic class Court : AuditableEntity { }\n"
        );
        writeFileSync(
          join(venueApp, "Sprint1BatchHelper.cs"),
          [
            "namespace Venue.Application;",
            "public interface IPhaseAContract { }",
            "public sealed record Task2Input(string Name);",
            "public enum Milestone4State { None = 0 }",
          ].join("\n")
        );
        writeFileSync(
          join(testsDir, "Wave2AdminWorkspaceEntryTests.cs"),
          [
            "namespace Identity.Application.Tests.Landing;",
            "public sealed class Wave2AdminWorkspaceEntryTests { }",
          ].join("\n")
        );

        const modViolations = scanBackendModule(modulesDir, "Venue", "quick", root).filter((v) =>
          v.rule.startsWith("BE-036")
        );
        expect(modViolations).toHaveLength(4);
        expect(modViolations.every((v) => v.severity === "critical")).toBe(true);

        const rootViolations = scanBackendNamingGovernance(backendRoot).filter((v) =>
          v.rule.startsWith("BE-036")
        );
        expect(rootViolations).toHaveLength(6); // 4 in src/Modules/Venue + 2 in tests/ (file + class)
        expect(rootViolations.some((v) => v.message.includes("Wave2AdminWorkspaceEntryTests.cs"))).toBe(true);
        expect(rootViolations.some((v) => v.message.includes("'Wave2AdminWorkspaceEntryTests'"))).toBe(true);
      });
    });

    it("ignores safe domain types, comments, string literals, and generic constraints", () => {
      withTempDir("scripe-be036-safe-", (root) => {
        const backendRoot = join(root, "SCRIPE-Backend");
        const srcAuth = join(backendRoot, "src", "Modules", "Identity", "Identity.Domain", "Entities");
        const srcWork = join(backendRoot, "src", "Modules", "WorkManagement", "WorkManagement.Application");
        const testsDir = join(backendRoot, "tests", "Identity.Application.Tests");

        mkdirSync(srcAuth, { recursive: true });
        mkdirSync(srcWork, { recursive: true });
        mkdirSync(testsDir, { recursive: true });

        writeFileSync(
          join(srcAuth, "TwoFactorPendingTicket.cs"),
          [
            "namespace Identity.Domain.Entities;",
            "public sealed class TwoFactorPendingTicket { }",
            "public interface ITwoFactorPendingTicketService { }",
            "public sealed class ExternalAuthStateTicket { }",
          ].join("\n")
        );
        writeFileSync(
          join(srcWork, "ProjectTaskService.cs"),
          [
            "namespace WorkManagement.Application;",
            "// Previously discussed in Wave 2 review",
            "public sealed class TaskService<T> where T : class",
            "{",
            '    public string Example => "public class Wave2IgnoredInString {}";',
            "}",
          ].join("\n")
        );
        writeFileSync(
          join(testsDir, "AdminWorkspaceEntryCommandsTests.cs"),
          "namespace Identity.Application.Tests;\npublic sealed class AdminWorkspaceEntryCommandsTests { }\n"
        );

        const violations = scanBackendNamingGovernance(backendRoot);
        expect(violations.filter((v) => v.rule.startsWith("BE-036"))).toHaveLength(0);
      });
    });
  });

  describe("FE-034: Frontend src/ and e2e/ filename scanner", () => {
    it("flags ephemeral filenames across core, locales, feature src, and e2e while preserving allowlisted files", () => {
      withTempDir("scripe-fe034-", (root) => {
        const frontendRoot = join(root, "SCRIPE-Frontend");
        const coreTests = join(frontendRoot, "src", "core", "common", "__tests__");
        const featureSrc = join(frontendRoot, "src", "modules", "custom-fields", "custom-field", "src", "presentation");
        const featureLocales = join(frontendRoot, "src", "modules", "custom-fields", "custom-field", "locales");
        const authLayouts = join(frontendRoot, "src", "modules", "shared", "auth", "signin", "src", "presentation", "layouts");
        const tenantSteps = join(frontendRoot, "src", "modules", "admin", "identity", "tenants", "src", "presentation", "components");
        const e2eDir = join(frontendRoot, "e2e");

        mkdirSync(coreTests, { recursive: true });
        mkdirSync(featureSrc, { recursive: true });
        mkdirSync(featureLocales, { recursive: true });
        mkdirSync(authLayouts, { recursive: true });
        mkdirSync(tenantSteps, { recursive: true });
        mkdirSync(e2eDir, { recursive: true });

        writeFileSync(join(coreTests, "security-wave2.test.ts"), "export {};\n");
        writeFileSync(join(featureSrc, "PhaseDAccessibility.test.tsx"), "export {};\n");
        writeFileSync(join(featureLocales, "customField.wave34.locale.test.ts"), "export {};\n");
        writeFileSync(join(e2eDir, "workspace-start-pages-wave1-2.spec.ts"), "export {};\n");
        writeFileSync(join(e2eDir, "venue-phase2-consolidation-acceptance.spec.ts"), "export {};\n");

        // Allowlisted safe domain/UI files
        writeFileSync(join(authLayouts, "GradientWaveLayout.tsx"), "export function GradientWaveLayout() { return null; }\n");
        writeFileSync(join(tenantSteps, "CreateTenantStep1.tsx"), "export function CreateTenantStep1() { return null; }\n");

        const featureViolations = scanFrontendFeature(
          join(frontendRoot, "src", "modules", "custom-fields", "custom-field", "src"),
          "custom-field",
          "custom-fields",
          "quick"
        ).filter((v) => v.rule.startsWith("FE-034"));
        expect(featureViolations).toHaveLength(2);

        const fullViolations = scanFrontendNamingGovernance(frontendRoot).filter((v) =>
          v.rule.startsWith("FE-034")
        );
        expect(fullViolations).toHaveLength(5);
        expect(fullViolations.every((v) => v.severity === "critical")).toBe(true);
        expect(fullViolations.some((v) => v.file?.includes("GradientWaveLayout"))).toBe(false);
        expect(fullViolations.some((v) => v.file?.includes("CreateTenantStep1"))).toBe(false);
      });
    });
  });

  describe("Scoring contract for BE-036 and FE-034", () => {
    it("weights BE-036 and FE-034 in archRules at critical severity", () => {
      const beScore = calculateScore([
        { id: "BE-N001", severity: "critical", module: "Identity", rule: "BE-036: Domain-First Naming", message: "x" },
      ]);
      const feScore = calculateScore([
        { id: "FE-N001", severity: "critical", module: "e2e", rule: "FE-034: Domain-First Naming", message: "x" },
      ]);
      expect(beScore).toBe(93);
      expect(feScore).toBe(93);
    });
  });
});
