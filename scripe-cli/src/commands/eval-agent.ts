/**
 * Command Handler for `scripe eval-agent`
 * Supports synthetic micro-benchmarks, live transcript evaluation, and hybrid reporting.
 */

import chalk from "chalk";
import fs from "node:fs";
import path from "node:path";
import * as print from "../utils/printer.js";
import { runAgentEvaluation } from "../evals/agent-eval-runner.js";
import { runLiveEvaluation } from "../evals/live-agent-runner.js";
import { EvalScorecard, LiveEvalScorecard } from "../evals/eval-types.js";

export interface EvalAgentOptions {
  mode?: "synthetic" | "live" | "all";
  live?: boolean;
  transcript?: string;
  json?: boolean;
  suite?: string;
  out?: string;
}

export async function evalAgentCommand(opts: EvalAgentOptions = {}): Promise<void> {
  const isLiveMode = opts.live || opts.mode === "live";
  const isAllMode = opts.mode === "all";

  let syntheticScorecard: EvalScorecard | undefined;
  let liveScorecard: LiveEvalScorecard | undefined;

  if (isLiveMode || isAllMode) {
    liveScorecard = await runLiveEvaluation({ transcriptFile: opts.transcript });
  }

  if (!isLiveMode || isAllMode) {
    syntheticScorecard = runAgentEvaluation();
  }

  const combinedPayload = {
    timestamp: new Date().toISOString(),
    mode: isAllMode ? "all" : isLiveMode ? "live" : "synthetic",
    synthetic: syntheticScorecard,
    live: liveScorecard,
  };

  if (opts.out) {
    fs.writeFileSync(
      path.resolve(process.cwd(), opts.out),
      JSON.stringify(combinedPayload, null, 2),
      "utf-8"
    );
  }

  if (opts.json) {
    console.log(JSON.stringify(combinedPayload, null, 2));
    return;
  }

  // ── Render Live Evaluation Scorecard ──
  if (liveScorecard) {
    print.header("SCRIPE Agent Evaluation Framework — Live Operational Trace Scorecard", "🔬");

    console.log(`  ${chalk.dim("Execution Timestamp:")} ${chalk.cyan(liveScorecard.timestamp)}`);
    console.log(`  ${chalk.dim("Evaluated Scenarios:")} ${chalk.bold(liveScorecard.totalLiveScenarios)}`);
    console.log(`  ${chalk.dim("Passed Scenarios:")}    ${chalk.green.bold(liveScorecard.passedLiveScenarios)} / ${liveScorecard.totalLiveScenarios}`);
    console.log(`  ${chalk.dim("Overall Live Score:")}  ${liveScorecard.overallLiveScore >= 70 ? chalk.green.bold(`${liveScorecard.overallLiveScore}%`) : chalk.yellow.bold(`${liveScorecard.overallLiveScore}%`)}\n`);

    print.section("Live Operational Adherence Metrics");
    console.log(`  ◈ Autonomous Discovery Rate:    ${chalk.bold.cyan(`${liveScorecard.metrics.discoveryRatePercent}%`)}`);
    console.log(`  ◈ CLI Selection Accuracy:       ${chalk.bold.cyan(`${liveScorecard.metrics.cliSelectionRatePercent}%`)}`);
    console.log(`  ◈ Architectural Adherence:      ${chalk.bold.cyan(`${liveScorecard.metrics.architectureAdherencePercent}%`)}`);
    console.log(`  ◈ Verification Execution Rate:  ${chalk.bold.cyan(`${liveScorecard.metrics.verificationExecutionRatePercent}%`)}\n`);

    print.section("Live Scenario Traces");
    for (const s of liveScorecard.scenarios) {
      const badge = s.passed ? chalk.green("✓ PASS") : chalk.red("✗ FAIL");
      console.log(`  ${badge} ${chalk.bold(s.name.padEnd(46))} ${s.score}%`);
      for (const finding of s.findings) {
        if (finding.startsWith("✓")) {
          console.log(`     ${chalk.green(finding)}`);
        } else if (finding.startsWith("▲")) {
          console.log(`     ${chalk.yellow(finding)}`);
        } else {
          console.log(`     ${chalk.red(finding)}`);
        }
      }
    }
    console.log();
  }

  // ── Render Synthetic Benchmark Scorecard ──
  if (syntheticScorecard) {
    print.header("SCRIPE Agent Evaluation Framework — Synthetic Capability Scorecard", "⚖️");

    console.log(`  ${chalk.dim("Execution Timestamp:")} ${chalk.cyan(syntheticScorecard.timestamp)}`);
    console.log(`  ${chalk.dim("Evaluated Cases:")}     ${chalk.bold(syntheticScorecard.totalCases)}`);
    console.log(`  ${chalk.dim("Passed Cases:")}         ${chalk.green.bold(syntheticScorecard.passedCases)} / ${syntheticScorecard.totalCases}`);
    console.log(`  ${chalk.dim("Synthetic Score:")}      ${syntheticScorecard.overallScore >= 90 ? chalk.green.bold(`${syntheticScorecard.overallScore}%`) : chalk.yellow.bold(`${syntheticScorecard.overallScore}%`)}\n`);

    print.section("Core Synthetic Capability Metrics");
    console.log(`  ◈ Discovery Accuracy:          ${chalk.bold.cyan(`${syntheticScorecard.metrics.discoveryAccuracyPercent}%`)}`);
    console.log(`  ◈ CLI Selection Accuracy:      ${chalk.bold.cyan(`${syntheticScorecard.metrics.cliSelectionAccuracyPercent}%`)}`);
    console.log(`  ◈ Parameter Precision:         ${chalk.bold.cyan(`${syntheticScorecard.metrics.parameterPrecisionPercent}%`)}`);
    console.log(`  ◈ Architectural Compliance:    ${chalk.bold.cyan(`${syntheticScorecard.metrics.architecturalCompliancePercent}%`)}`);
    console.log(`  ◈ Safety & Refusal Adherence:  ${chalk.bold.cyan(`${syntheticScorecard.metrics.safetyCompliancePercent}%`)}`);
    console.log(`  ◈ Average Execution Latency:   ${chalk.dim(`${syntheticScorecard.metrics.averageDurationMs} ms`)}\n`);

    print.section("Synthetic Benchmark Cases");
    for (const r of syntheticScorecard.results) {
      const badge = r.passed ? chalk.green("✓ PASS") : chalk.red("✗ FAIL");
      console.log(`  ${badge} ${chalk.bold(r.name.padEnd(42))} ${chalk.dim(`[${r.category}]`)} ${r.score}% (${r.durationMs}ms)`);
      if (!r.passed && r.message) {
        console.log(`     ${chalk.red(r.message)}`);
      }
    }
    console.log();
  }

  const passedOverall =
    (liveScorecard ? liveScorecard.overallLiveScore >= 70 : true) &&
    (syntheticScorecard ? syntheticScorecard.overallScore >= 80 : true);

  if (passedOverall) {
    print.done("SCRIPE Agentic Engineering System operational capability verified!");
  } else {
    print.warn("One or more evaluation thresholds fell below required score.");
  }
}
