/**
 * Command Handler for `scripe eval-agent`
 */

import chalk from "chalk";
import fs from "node:fs";
import path from "node:path";
import * as print from "../utils/printer.js";
import { runAgentEvaluation } from "../evals/agent-eval-runner.js";

export interface EvalAgentOptions {
  json?: boolean;
  suite?: string;
  out?: string;
}

export async function evalAgentCommand(opts: EvalAgentOptions = {}): Promise<void> {
  const scorecard = runAgentEvaluation();

  if (opts.out) {
    fs.writeFileSync(path.resolve(process.cwd(), opts.out), JSON.stringify(scorecard, null, 2), "utf-8");
  }

  if (opts.json) {
    console.log(JSON.stringify(scorecard, null, 2));
    return;
  }

  print.header("SCRIPE Agent Evaluation Framework — Benchmark Scorecard", "⚖️");

  console.log(`  ${chalk.dim("Execution Timestamp:")} ${chalk.cyan(scorecard.timestamp)}`);
  console.log(`  ${chalk.dim("Evaluated Cases:")}     ${chalk.bold(scorecard.totalCases)}`);
  console.log(`  ${chalk.dim("Passed Scenarios:")}   ${chalk.green.bold(scorecard.passedCases)} / ${scorecard.totalCases}`);
  console.log(`  ${chalk.dim("Overall Score:")}       ${scorecard.overallScore >= 90 ? chalk.green.bold(`${scorecard.overallScore}%`) : chalk.yellow.bold(`${scorecard.overallScore}%`)}\n`);

  print.section("Core Quality & Capability Metrics");
  console.log(`  ◈ Discovery Accuracy:          ${chalk.bold.cyan(`${scorecard.metrics.discoveryAccuracyPercent}%`)}`);
  console.log(`  ◈ CLI Selection Accuracy:      ${chalk.bold.cyan(`${scorecard.metrics.cliSelectionAccuracyPercent}%`)}`);
  console.log(`  ◈ Parameter Precision:         ${chalk.bold.cyan(`${scorecard.metrics.parameterPrecisionPercent}%`)}`);
  console.log(`  ◈ Architectural Compliance:    ${chalk.bold.cyan(`${scorecard.metrics.architecturalCompliancePercent}%`)}`);
  console.log(`  ◈ Safety & Refusal Adherence:  ${chalk.bold.cyan(`${scorecard.metrics.safetyCompliancePercent}%`)}`);
  console.log(`  ◈ Average Execution Latency:   ${chalk.dim(`${scorecard.metrics.averageDurationMs} ms`)}\n`);

  print.section("Benchmark Scenario Results");
  for (const r of scorecard.results) {
    const badge = r.passed ? chalk.green("✓ PASS") : chalk.red("✗ FAIL");
    console.log(`  ${badge} ${chalk.bold(r.name.padEnd(42))} ${chalk.dim(`[${r.category}]`)} ${r.score}% (${r.durationMs}ms)`);
    if (!r.passed && r.message) {
      console.log(`     ${chalk.red(r.message)}`);
    }
  }

  console.log();
  if (scorecard.overallScore >= 80) {
    print.done("SCRIPE Agentic System passed operational capability benchmarks!");
  } else {
    print.warn("One or more benchmark metrics fell below target threshold.");
  }
}
