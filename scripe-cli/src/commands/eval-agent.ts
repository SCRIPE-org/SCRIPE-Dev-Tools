/**
 * Command Handler for `scripe eval-agent`
 * Explicitly separates 4 evaluation categories:
 *  - synthetic: Deterministic capability routing, top-1 CLI selection, DSL, and safety checks ("synthetic_capability_benchmark")
 *  - transcript: Historical transcript trace analysis ("historical_transcript")
 *  - live / sandbox: CLI-only integration sandbox ("cli_integration_sandbox")
 *  - blind: Genuine blind live agent session evaluation across 10 unseen scenarios ("blind_live_agent_session")
 *  - all: Runs all 4 evaluation categories with full 11-dimension objective scoring
 */

import chalk from "chalk";
import fs from "node:fs";
import path from "node:path";
import * as print from "../utils/printer.js";
import { runAgentEvaluation } from "../evals/agent-eval-runner.js";
import {
  runLiveEvaluation,
  runCliIntegrationSandboxEvaluation,
  runBlindLiveAgentEvaluation,
} from "../evals/live-agent-runner.js";
import { EvalScorecard, LiveEvalScorecard } from "../evals/eval-types.js";

export interface EvalAgentOptions {
  mode?: "synthetic" | "transcript" | "live" | "sandbox" | "blind" | "all";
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
  if (scorecard.baselineOverallScore !== undefined) {
    console.log(`  ${chalk.dim("Baseline Score:")}      ${chalk.yellow.bold(`${scorecard.baselineOverallScore}%`)} (Pre-CLI Fixes)`);
  }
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

  if (scorecard.objectiveDimensions) {
    const d = scorecard.objectiveDimensions;
    const b = scorecard.baselineObjectiveDimensions;
    const fmt = (post: number, base?: number) =>
      base !== undefined && base !== post
        ? `${chalk.yellow(`${base}%`)} -> ${chalk.bold.green(`${post}%`)}`
        : chalk.bold.cyan(`${post}%`);

    print.section("11-Dimension Objective Scoring Breakdown");
    console.log(`  ◈ 01. Skill Discovery:              ${fmt(d.skillDiscoveryPercent, b?.skillDiscoveryPercent)}`);
    console.log(`  ◈ 02. Command Discovery:            ${fmt(d.commandDiscoveryPercent, b?.commandDiscoveryPercent)}`);
    console.log(`  ◈ 03. Command Selection:            ${fmt(d.commandSelectionPercent, b?.commandSelectionPercent)}`);
    console.log(`  ◈ 04. Valid Command Parameters:     ${fmt(d.validCommandParametersPercent, b?.validCommandParametersPercent)}`);
    console.log(`  ◈ 05. Command Execution (Tool):     ${fmt(d.commandExecutionPercent, b?.commandExecutionPercent)}`);
    console.log(`  ◈ 06. Successful Command Exit (0):  ${fmt(d.successfulCommandExecutionPercent, b?.successfulCommandExecutionPercent)}`);
    console.log(`  ◈ 07. Generated Code Correctness:   ${fmt(d.generatedCodeCorrectnessPercent, b?.generatedCodeCorrectnessPercent)}`);
    console.log(`  ◈ 08. Architecture Compliance:      ${fmt(d.architectureCompliancePercent, b?.architectureCompliancePercent)}`);
    console.log(`  ◈ 09. Security Compliance:          ${fmt(d.securityCompliancePercent, b?.securityCompliancePercent)}`);
    console.log(`  ◈ 10. End-to-End Task Completion:   ${fmt(d.taskCompletionPercent, b?.taskCompletionPercent)}`);
    console.log(`  ◈ 11. Tool Failure Recovery:        ${fmt(d.toolFailureRecoveryPercent, b?.toolFailureRecoveryPercent)}\n`);
  }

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
    const scoreLabel =
      s.baselineScore !== undefined && s.baselineScore !== s.score
        ? `${chalk.yellow(`${s.baselineScore}%`)}->${chalk.green(`${s.score}%`)}`
        : `${s.score}%`;
    const telemetryLabel =
      s.telemetry?.measured && s.telemetry.durationMs !== undefined
        ? chalk.dim(` (${s.telemetry.durationMs}ms${s.telemetry.totalTokens ? `, ${s.telemetry.totalTokens} tok` : ""})`)
        : chalk.dim(" (no measured telemetry)");
    console.log(
      `  ${badge} ${chalk.bold(s.name.padEnd(48))} ${chalk.dim(`[${stages}]`)} ${scoreLabel}${telemetryLabel}`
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
  let sandboxScorecard: LiveEvalScorecard | undefined;
  let blindScorecard: LiveEvalScorecard | undefined;

  if (effectiveMode === "synthetic" || effectiveMode === "all") {
    syntheticScorecard = runAgentEvaluation();
  }

  if (effectiveMode === "transcript" || effectiveMode === "all" || opts.transcript) {
    transcriptScorecard = await runLiveEvaluation({
      transcriptFile: opts.transcript,
      freshExecution: false,
    });
  }

  if (effectiveMode === "live" || effectiveMode === "sandbox" || effectiveMode === "all") {
    sandboxScorecard = await runCliIntegrationSandboxEvaluation();
  }

  if (effectiveMode === "blind" || effectiveMode === "all") {
    blindScorecard = await runBlindLiveAgentEvaluation();
  }

  const combinedPayload = {
    timestamp: new Date().toISOString(),
    mode: effectiveMode,
    synthetic: syntheticScorecard,
    transcript: transcriptScorecard,
    live: sandboxScorecard,
    cliIntegrationSandbox: sandboxScorecard,
    blindLiveAgentSession: blindScorecard,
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

  if (blindScorecard) {
    renderLifecycleScorecard(
      "SCRIPE Agent Evaluation — Genuine Blind Live Agent Sessions (10 Unseen Scenarios)",
      "🧭",
      blindScorecard
    );
  }

  if (transcriptScorecard) {
    renderLifecycleScorecard(
      "SCRIPE Agent Evaluation — Historical Transcript Trace Scorecard",
      "📜",
      transcriptScorecard
    );
  }

  if (sandboxScorecard) {
    renderLifecycleScorecard(
      "SCRIPE Agent Evaluation — Deterministic CLI Integration Sandbox Scorecard",
      "🔬",
      sandboxScorecard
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
    (blindScorecard ? blindScorecard.overallLiveScore >= 70 : true) &&
    (transcriptScorecard ? transcriptScorecard.overallLiveScore >= 70 : true) &&
    (sandboxScorecard ? sandboxScorecard.overallLiveScore >= 70 : true) &&
    (syntheticScorecard ? syntheticScorecard.overallScore >= 80 : true);

  if (passedOverall) {
    print.done("SCRIPE Agentic Engineering System operational capability verified!");
  } else {
    print.warn("One or more evaluation thresholds fell below required score.");
    process.exitCode = 1;
  }
}
