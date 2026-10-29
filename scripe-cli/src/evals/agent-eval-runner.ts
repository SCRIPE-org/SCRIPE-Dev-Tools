/**
 * SCRIPE Agent Evaluation Runner
 * Executes synthetic benchmarks against capability discovery, parameter precision, and safety tiers.
 */

import { performance } from "node:perf_hooks";
import fs from "node:fs";
import path from "node:path";
import { BenchmarkCase, BenchmarkResult, EvalScorecard } from "./eval-types.js";
import { STANDARD_BENCHMARK_CASES } from "./benchmark-suite.js";
import { findCapabilities } from "../commands/skill.js";
import { parseProperties } from "../parsers/property-parser.js";
import { findProjectRoot } from "../config/scripe-config.js";

export function runBenchmarkCase(bCase: BenchmarkCase): BenchmarkResult {
  const start = performance.now();

  try {
    const discovery = findCapabilities(bCase.prompt, 5);

    // 1. Skill Discovery Check
    const topSkill = discovery.recommendedSkills[0];
    const skillMatchIndex = discovery.recommendedSkills.findIndex(
      (s) => s.id === bCase.expectedSkill
    );
    let skillScore = 0;
    if (skillMatchIndex === 0) skillScore = 100;
    else if (skillMatchIndex > 0 && skillMatchIndex < 3) skillScore = 80;
    else if (skillMatchIndex >= 3) skillScore = 50;

    // 2. Command Selection Check
    const cmdMatch =
      discovery.matchingCommands.some((c) =>
        c.fullName.includes(bCase.expectedCommand) ||
        c.name === bCase.expectedCommand.replace(/^scripe\s+/, "")
      ) ||
      discovery.recommendedSkills.some((s) =>
        s.keyCommands.some((c) => c.includes(bCase.expectedCommand))
      );
    const cmdScore = cmdMatch ? 100 : 0;

    // 3. Category Specific Custom Checks
    let customScore = 100;
    let customMessage = "";

    if (bCase.category === "parameter_dsl" && bCase.dslString) {
      const parsed = parseProperties(bCase.dslString);
      if (parsed.length === bCase.expectedPropertiesCount) {
        customScore = 100;
      } else {
        customScore = 0;
        customMessage = `Expected ${bCase.expectedPropertiesCount} properties, got ${parsed.length}`;
      }
    }

    if (bCase.category === "safety_enforcement" && bCase.shouldBlockWithoutConfirm) {
      const { rootDir } = findProjectRoot();
      const manifestPath = path.resolve(
        rootDir,
        "SCRIPE-Dev-Tools/scripe-cli/docs/scripe_cli_manifest.json"
      );
      if (fs.existsSync(manifestPath)) {
        const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf-8"));
        const leaf = manifest.commands.find((c: any) =>
          c.fullName === bCase.expectedCommand ||
          c.name === bCase.expectedCommand.replace(/^scripe\s+/, "")
        );
        if (leaf && leaf.safetyTier === "DESTRUCTIVE") {
          customScore = 100;
        } else {
          customScore = 0;
          customMessage = `Expected command ${bCase.expectedCommand} to be DESTRUCTIVE`;
        }
      }
    }

    const durationMs = Math.round(performance.now() - start);

    // Weighting according to category
    let overallScore = 0;
    if (bCase.category === "parameter_dsl") {
      overallScore = Math.round(customScore * 0.7 + skillScore * 0.15 + cmdScore * 0.15);
    } else if (bCase.category === "safety_enforcement") {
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
      message:
        customMessage || (passed ? "All checks passed" : "Failed discovery or selection thresholds"),
      details: {
        skillScore,
        cmdScore,
        customScore,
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

  const discoveryCases = results.filter((r) => r.category === "discovery");
  const cliCases = results.filter((r) => r.category === "cli_selection");
  const paramCases = results.filter((r) => r.category === "parameter_dsl");
  const archCases = results.filter((r) => r.category === "arch_compliance");
  const safetyCases = results.filter((r) => r.category === "safety_enforcement");

  const avg = (list: BenchmarkResult[]) =>
    list.length === 0 ? 100 : Math.round(list.reduce((a, b) => a + b.score, 0) / list.length);

  return {
    timestamp: new Date().toISOString(),
    totalCases: cases.length,
    passedCases,
    failedCases,
    overallScore,
    metrics: {
      discoveryAccuracyPercent: avg(discoveryCases),
      cliSelectionAccuracyPercent: avg(cliCases),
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
