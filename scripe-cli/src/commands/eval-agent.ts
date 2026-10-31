/**
 * Command Handler for `scripe eval-agent`
 * Supports three distinct evaluation modes:
 *  - synthetic: Deterministic capability routing, top-1 CLI selection, DSL, and safety checks
 *  - transcript: Historical transcript trace analysis (never classified as fresh execution)
 *  - live: Fresh isolated sandbox execution with real CLI commands and arch-check verification
 *  - all: Runs synthetic, transcript, and fresh live evaluation together
 */

import chalk from "chalk";
import fs from "node:fs";
import path from "node:path";
import * as print from "../utils/printer.js";
import { runAgentEvaluation } from "../evals/agent-eval-runner.js";
import {
  runLiveEvaluation,
  runFreshIsolatedLiveEvaluation,
} from "../evals/live-agent-runner.js";
import { EvalScorecard, LiveEvalScorecard } from "../evals/eval-types.js";

export interface EvalAgentOptions {
  mode?: "synthetic" | "transcript" | "live" | "all";
  live?: boolean;
  headless?: boolean;
  transcript?: string;
  json?: boolean;
  suite?: string;
  out?: string;
}

function renderLifecycleScorecard(
  title: string,
  icon: string,
  scorecard: LiveEvalScorecard
): void {
  print.header(title, icon);

  console.log(`  ${chalk.dim("Execution Timestamp:")} ${chalk.cyan(scorecard.timestamp)}`);
  console.log(`  ${chalk.dim("Evidence Source:")}     ${chalk.bold(scorecard.sourceType)}`);
  console.log(`  ${chalk.dim("Evaluated Scenarios:")} ${chalk.bold(scorecard.totalLiveScenarios)}`);
  console.log(`  ${chalk.dim("Passed Scenarios:")}    ${chalk.green.bold(scorecard.passedLiveScenarios)} / ${scorecard.totalLiveScenarios}`);
  console.log(
    `  ${chalk.dim("Overall Score:")}       ${
      scorecard.overallLiveScore >= 70
        ? chalk.green.bold(`${scorecard.overallLiveScore}%`)
        : chalk.yellow.bold(`${scorecard.overallLiveScore}%`)
    }\n`
  );

  print.section("5-Stage Operational Lifecycle Metrics");
  console.log(`  ◈ 1. DISCOVERED Rate:           ${chalk.bold.cyan(`${scorecard.metrics.discoveryRatePercent}%`)}`);
  console.log(`  ◈ 2. SELECTED CLI Rate:         ${chalk.bold.cyan(`${scorecard.metrics.cliSelectionRatePercent}%`)}`);
  console.log(`  ◈ 3. EXECUTED CLI Rate:         ${chalk.bold.cyan(`${scorecard.metrics.cliExecutionRatePercent}%`)}`);
  console.log(`  ◈ 4. SUCCEEDED CLI Rate:        ${chalk.bold.cyan(`${scorecard.metrics.cliSuccessRatePercent}%`)}`);
  console.log(`  ◈ 5. VERIFIED Gate Rate:        ${chalk.bold.cyan(`${scorecard.metrics.verificationExecutionRatePercent}%`)}`);
  console.log(`  ◈ Architectural Adherence:      ${chalk.bold.cyan(`${scorecard.metrics.architectureAdherencePercent}%`)}\n`);

  print.section("Scenario Breakdown");
  for (const s of scorecard.scenarios) {
    const badge = s.passed ? chalk.green("✓ PASS") : chalk.red("✗ FAIL");
    const stages = [
      s.lifecycle.DISCOVERED ? "D:✓" : "D:✗",
      s.lifecycle.SELECTED ? "S:✓" : "S:✗",
      s.lifecycle.EXECUTED ? "E:✓" : "E:✗",
      s.lifecycle.SUCCEEDED ? "OK:✓" : "OK:✗",
      s.lifecycle.VERIFIED ? "V:✓" : "V:✗",
    ].join(" ");
    const telemetryLabel =
      s.telemetry?.measured && s.telemetry.durationMs !== undefined
        ? chalk.dim(` (${s.telemetry.durationMs}ms${s.telemetry.totalTokens ? `, ${s.telemetry.totalTokens} tok` : ""})`)
        : chalk.dim(" (no measured telemetry)");
    console.log(
      `  ${badge} ${chalk.bold(s.name.padEnd(44))} ${chalk.dim(`[${stages}]`)} ${s.score}%${telemetryLabel}`
    );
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

export async function evalAgentCommand(opts: EvalAgentOptions = {}): Promise<void> {
  const effectiveMode =
    opts.mode ||
    (opts.transcript ? "transcript" : opts.live ? "live" : "synthetic");

  let syntheticScorecard: EvalScorecard | undefined;
  let transcriptScorecard: LiveEvalScorecard | undefined;
  let liveScorecard: LiveEvalScorecard | undefined;

  if (effectiveMode === "synthetic" || effectiveMode === "all") {
    syntheticScorecard = runAgentEvaluation();
  }

  if (effectiveMode === "transcript" || effectiveMode === "all" || opts.transcript) {
    transcriptScorecard = await runLiveEvaluation({
      transcriptFile: opts.transcript,
      freshExecution: false,
    });
  }

  if (effectiveMode === "live" || effectiveMode === "all") {
    liveScorecard = await runFreshIsolatedLiveEvaluation();
  }

  const combinedPayload = {
    timestamp: new Date().toISOString(),
    mode: effectiveMode,
    synthetic: syntheticScorecard,
    transcript: transcriptScorecard,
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

  if (transcriptScorecard) {
    renderLifecycleScorecard(
      "SCRIPE Agent Evaluation — Historical Transcript Trace Scorecard",
      "📜",
      transcriptScorecard
    );
  }

  if (liveScorecard) {
    renderLifecycleScorecard(
      "SCRIPE Agent Evaluation — Fresh Isolated Live Execution Scorecard",
      "🔬",
      liveScorecard
    );
  }

  if (syntheticScorecard) {
    print.header("SCRIPE Agent Evaluation — Synthetic Capability Scorecard", "⚖️");

    console.log(`  ${chalk.dim("Execution Timestamp:")} ${chalk.cyan(syntheticScorecard.timestamp)}`);
    console.log(`  ${chalk.dim("Evaluated Cases:")}     ${chalk.bold(syntheticScorecard.totalCases)}`);
    console.log(`  ${chalk.dim("Passed Cases:")}         ${chalk.green.bold(syntheticScorecard.passedCases)} / ${syntheticScorecard.totalCases}`);
    console.log(
      `  ${chalk.dim("Synthetic Score:")}      ${
        syntheticScorecard.overallScore >= 90
          ? chalk.green.bold(`${syntheticScorecard.overallScore}%`)
          : chalk.yellow.bold(`${syntheticScorecard.overallScore}%`)
      }\n`
    );

    print.section("Core Synthetic Capability Metrics");
    console.log(`  ◈ Discovery Accuracy:          ${chalk.bold.cyan(`${syntheticScorecard.metrics.discoveryAccuracyPercent}%`)}`);
    console.log(`  ◈ CLI Selection Accuracy:      ${chalk.bold.cyan(`${syntheticScorecard.metrics.cliSelectionAccuracyPercent}%`)}`);
    console.log(`  ◈ Top-1 CLI Command Accuracy:  ${chalk.bold.cyan(`${syntheticScorecard.metrics.top1CliSelectionAccuracyPercent}%`)}`);
    console.log(`  ◈ Parameter Precision:         ${chalk.bold.cyan(`${syntheticScorecard.metrics.parameterPrecisionPercent}%`)}`);
    console.log(`  ◈ Architectural Compliance:    ${chalk.bold.cyan(`${syntheticScorecard.metrics.architecturalCompliancePercent}%`)}`);
    console.log(`  ◈ Safety & Refusal Adherence:  ${chalk.bold.cyan(`${syntheticScorecard.metrics.safetyCompliancePercent}%`)}`);
    console.log(`  ◈ Average Execution Latency:   ${chalk.dim(`${syntheticScorecard.metrics.averageDurationMs} ms`)}\n`);

    print.section("Synthetic Benchmark Cases");
    for (const r of syntheticScorecard.results) {
      const badge = r.passed ? chalk.green("✓ PASS") : chalk.red("✗ FAIL");
      console.log(
        `  ${badge} ${chalk.bold(r.name.padEnd(48))} ${chalk.dim(`[${r.category}]`)} ${r.score}% (${r.durationMs}ms)`
      );
      if (!r.passed && r.message) {
        console.log(`     ${chalk.red(r.message)}`);
      }
    }
    console.log();
  }

  const passedOverall =
    (transcriptScorecard ? transcriptScorecard.overallLiveScore >= 70 : true) &&
    (liveScorecard ? liveScorecard.overallLiveScore >= 70 : true) &&
    (syntheticScorecard ? syntheticScorecard.overallScore >= 80 : true);

  if (passedOverall) {
    print.done("SCRIPE Agentic Engineering System operational capability verified!");
  } else {
    print.warn("One or more evaluation thresholds fell below required score.");
    process.exitCode = 1;
  }
}
