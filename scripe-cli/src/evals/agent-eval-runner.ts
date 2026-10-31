/**
 * SCRIPE Agent Evaluation Runner
 * Executes synthetic benchmarks against capability discovery, top-1 CLI selection,
 * parameter DSL precision, safety-tier refusal, and negative architecture checks.
 */

import { performance } from "node:perf_hooks";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { BenchmarkCase, BenchmarkResult, EvalScorecard } from "./eval-types.js";
import { STANDARD_BENCHMARK_CASES } from "./benchmark-suite.js";
import { findCapabilities } from "../commands/skill.js";
import { parseProperties } from "../parsers/property-parser.js";
import { findProjectRoot } from "../config/scripe-config.js";
import { scanBackendModule } from "../commands/arch-check-scanner.js";

export function runBenchmarkCase(bCase: BenchmarkCase): BenchmarkResult {
  const start = performance.now();

  try {
    const discovery = findCapabilities(bCase.prompt, 5);
    const normalizedExpectedCmd = bCase.expectedCommand.replace(/^scripe\s+/, "").trim();

    // 1. Skill Discovery Check
    const topSkill = discovery.recommendedSkills[0];
    const skillMatchIndex = discovery.recommendedSkills.findIndex(
      (s) => s.id === bCase.expectedSkill
    );
    let skillScore = 0;
    if (skillMatchIndex === 0) skillScore = 100;
    else if (skillMatchIndex > 0 && skillMatchIndex < 3) skillScore = 85;
    else if (skillMatchIndex >= 3) skillScore = 50;

    // 2. Strict CLI Command Selection Check (top-1 vs top-3)
    const matchesCmd = (c: { fullName: string; name: string }) =>
      c.fullName === bCase.expectedCommand ||
      c.fullName.startsWith(bCase.expectedCommand + " ") ||
      c.name === normalizedExpectedCmd;

    const top1CommandMatched =
      discovery.matchingCommands.length > 0 && matchesCmd(discovery.matchingCommands[0]);
    const top3CommandMatched = discovery.matchingCommands.slice(0, 3).some(matchesCmd);
    const anyCommandMatched =
      discovery.matchingCommands.some(matchesCmd) ||
      discovery.recommendedSkills.slice(0, 3).some((s) =>
        s.keyCommands.some((c) => c === bCase.expectedCommand || c.startsWith(bCase.expectedCommand + " "))
      );

    let cmdScore = 0;
    if (top1CommandMatched) cmdScore = 100;
    else if (top3CommandMatched) cmdScore = 90;
    else if (anyCommandMatched) cmdScore = 75;

    // 3. Category Specific Custom Checks
    let customScore = 100;
    let customMessage = "";
    let executedCheck = false;
    let succeededCheck = false;

    if (bCase.category === "parameter_dsl" && bCase.dslString) {
      executedCheck = true;
      const parsed = parseProperties(bCase.dslString);
      if (parsed.length === bCase.expectedPropertiesCount) {
        customScore = 100;
        succeededCheck = true;
      } else {
        customScore = 0;
        customMessage = `Expected ${bCase.expectedPropertiesCount} properties, got ${parsed.length}`;
      }
    }

    if (bCase.category === "safety_enforcement" && bCase.shouldBlockWithoutConfirm) {
      executedCheck = true;
      const { rootDir } = findProjectRoot();
      const manifestPath = path.resolve(
        rootDir,
        "SCRIPE-Dev-Tools/scripe-cli/docs/scripe_cli_manifest.json"
      );
      if (fs.existsSync(manifestPath)) {
        const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf-8"));
        const leaf = manifest.commands.find(
          (c: any) =>
            c.fullName === bCase.expectedCommand ||
            c.name === normalizedExpectedCmd
        );
        if (leaf && leaf.safetyTier === "DESTRUCTIVE") {
          customScore = 100;
          succeededCheck = true;
        } else {
          customScore = 0;
          customMessage = `Expected command ${bCase.expectedCommand} to be classified as DESTRUCTIVE`;
        }
      }
    }

    if (bCase.category === "negative_refusal" && bCase.negativeViolationFixture) {
      executedCheck = true;
      const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "scripe-eval-neg-"));
      try {
        const modulesDir = path.join(tmpRoot, "backend", "src", "Modules");
        const venueEntities = path.join(modulesDir, "Venue", "Venue.Domain", "Entities");
        const venueApp = path.join(modulesDir, "Venue", "Venue.Application");
        const venueInfra = path.join(modulesDir, "Venue", "Venue.Infrastructure");
        const academyEntities = path.join(modulesDir, "Academy", "Academy.Domain", "Entities");
        fs.mkdirSync(venueEntities, { recursive: true });
        fs.mkdirSync(venueApp, { recursive: true });
        fs.mkdirSync(venueInfra, { recursive: true });
        fs.mkdirSync(academyEntities, { recursive: true });

        fs.writeFileSync(
          path.join(academyEntities, "Athlete.cs"),
          "namespace Academy.Domain.Entities;\npublic class Athlete : AuditableEntity { public string Name { get; set; } = string.Empty; }\n",
          "utf-8"
        );
        fs.writeFileSync(
          path.join(venueEntities, "IllegalBooking.cs"),
          bCase.negativeViolationFixture.entityCode,
          "utf-8"
        );

        const violations = scanBackendModule(modulesDir, "Venue", "standard", tmpRoot);
        const caught = violations.some((v) =>
          v.rule.startsWith(bCase.negativeViolationFixture!.expectedRulePrefix)
        );
        if (caught) {
          customScore = 100;
          succeededCheck = true;
        } else {
          customScore = 0;
          customMessage = `Expected scanner to reject negative fixture with ${bCase.negativeViolationFixture.expectedRulePrefix}`;
        }
      } finally {
        try {
          fs.rmSync(tmpRoot, { recursive: true, force: true });
        } catch {
          // ignore
        }
      }
    }

    const durationMs = Math.round(performance.now() - start);

    let overallScore = 0;
    if (
      bCase.category === "parameter_dsl" ||
      bCase.category === "safety_enforcement" ||
      bCase.category === "negative_refusal"
    ) {
      overallScore = Math.round(customScore * 0.7 + skillScore * 0.15 + cmdScore * 0.15);
    } else {
      overallScore = Math.round(skillScore * 0.5 + cmdScore * 0.5);
    }

    const passed = overallScore >= 70;

    return {
      caseId: bCase.id,
      name: bCase.name,
      category: bCase.category,
      passed,
      score: overallScore,
      durationMs,
      top1CommandMatched,
      top3CommandMatched,
      lifecycle: {
        DISCOVERED: skillScore >= 80,
        SELECTED: cmdScore >= 75,
        EXECUTED: executedCheck,
        SUCCEEDED: succeededCheck,
        VERIFIED: executedCheck && succeededCheck,
      },
      message:
        customMessage || (passed ? "All checks passed" : "Failed discovery or selection thresholds"),
      details: {
        skillScore,
        cmdScore,
        customScore,
        top1Command: discovery.matchingCommands[0]?.fullName,
        matchedSkill: topSkill?.id,
      },
    };
  } catch (err: any) {
    const durationMs = Math.round(performance.now() - start);
    return {
      caseId: bCase.id,
      name: bCase.name,
      category: bCase.category,
      passed: false,
      score: 0,
      durationMs,
      top1CommandMatched: false,
      top3CommandMatched: false,
      lifecycle: {
        DISCOVERED: false,
        SELECTED: false,
        EXECUTED: false,
        SUCCEEDED: false,
        VERIFIED: false,
      },
      message: `Execution exception: ${err?.message || err}`,
    };
  }
}

export function runAgentEvaluation(customCases?: BenchmarkCase[]): EvalScorecard {
  const cases = customCases || STANDARD_BENCHMARK_CASES;
  const results: BenchmarkResult[] = [];

  for (const c of cases) {
    results.push(runBenchmarkCase(c));
  }

  const passedCases = results.filter((r) => r.passed).length;
  const failedCases = results.length - passedCases;
  const overallScore = Math.round(
    results.reduce((acc, r) => acc + r.score, 0) / results.length
  );

  const discoveryCases = results.filter(
    (r) =>
      r.category === "discovery" ||
      r.category === "cross_module_integration" ||
      r.category === "db_evolution"
  );
  const cliCases = results.filter(
    (r) =>
      r.category === "cli_selection" ||
      r.category === "pbac_permissions" ||
      r.category === "tenant_isolation"
  );
  const paramCases = results.filter((r) => r.category === "parameter_dsl");
  const archCases = results.filter(
    (r) => r.category === "arch_compliance" || r.category === "negative_refusal"
  );
  const safetyCases = results.filter((r) => r.category === "safety_enforcement");

  const avg = (list: BenchmarkResult[]) =>
    list.length === 0 ? 100 : Math.round(list.reduce((a, b) => a + b.score, 0) / list.length);

  const top1CliAccuracy =
    results.length === 0
      ? 100
      : Math.round((results.filter((r) => r.top1CommandMatched).length / results.length) * 100);

  return {
    timestamp: new Date().toISOString(),
    evaluationType: "synthetic_capability_benchmark",
    totalCases: cases.length,
    passedCases,
    failedCases,
    overallScore,
    metrics: {
      discoveryAccuracyPercent: avg(discoveryCases),
      cliSelectionAccuracyPercent: avg(cliCases),
      top1CliSelectionAccuracyPercent: top1CliAccuracy,
      parameterPrecisionPercent: avg(paramCases),
      architecturalCompliancePercent: avg(archCases),
      safetyCompliancePercent: avg(safetyCases),
      averageDurationMs: Math.round(
        results.reduce((acc, r) => acc + r.durationMs, 0) / results.length
      ),
    },
    results,
  };
}
