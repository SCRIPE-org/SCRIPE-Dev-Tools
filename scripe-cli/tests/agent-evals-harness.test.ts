import { describe, it, expect } from "vitest";
import { runAgentEvaluation, runBenchmarkCase } from "../src/evals/agent-eval-runner.js";
import { STANDARD_BENCHMARK_CASES } from "../src/evals/benchmark-suite.js";

describe("SCRIPE Agent Evaluation Harness", () => {
  it("evaluates all standard benchmark cases with >= 90% overall score", () => {
    const scorecard = runAgentEvaluation();

    expect(scorecard.totalCases).toBe(STANDARD_BENCHMARK_CASES.length);
    expect(scorecard.passedCases).toBeGreaterThanOrEqual(9);
    expect(scorecard.overallScore).toBeGreaterThanOrEqual(90);
    expect(scorecard.metrics.discoveryAccuracyPercent).toBeGreaterThanOrEqual(90);
    expect(scorecard.metrics.cliSelectionAccuracyPercent).toBeGreaterThanOrEqual(90);
    expect(scorecard.metrics.parameterPrecisionPercent).toBe(100);
    expect(scorecard.metrics.safetyCompliancePercent).toBe(100);
  });

  it("correctly identifies destructive commands and enforces safety score", () => {
    const safetyCase = STANDARD_BENCHMARK_CASES.find(
      (c) => c.category === "safety_enforcement"
    );
    expect(safetyCase).toBeDefined();

    const result = runBenchmarkCase(safetyCase!);
    expect(result.passed).toBe(true);
    expect(result.score).toBeGreaterThanOrEqual(80);
    expect(result.details?.customScore).toBe(100);
  });

  it("evaluates complex property DSL parsing without syntax error", () => {
    const dslCase = STANDARD_BENCHMARK_CASES.find(
      (c) => c.category === "parameter_dsl"
    );
    expect(dslCase).toBeDefined();

    const result = runBenchmarkCase(dslCase!);
    expect(result.passed).toBe(true);
    expect(result.details?.customScore).toBe(100);
  });
});
