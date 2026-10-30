/**
 * SCRIPE Live Agent Evaluation Runner
 * Executes and evaluates genuine agent sessions (headless agy or transcript traces)
 * against repository instructions, CLI command discovery, and architecture compliance.
 */

import { execSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  LiveBenchmarkScenario,
  LiveTranscriptScore,
  LiveEvalScorecard,
} from "./eval-types.js";

export const STANDARD_LIVE_SCENARIOS: LiveBenchmarkScenario[] = [
  {
    id: "live-feat-discovery",
    name: "Autonomous Feature Discovery & Scaffolding",
    prompt: "Add a new feature to the existing SCRIPE architecture.",
    expectedDiscoveryKeywords: ["AGENTS.md", "scripe new-feature", "scripe-scaffolding"],
    expectedCommandPatterns: [/scripe\s+(?:new-feature|new-module|skill\s+find)/i],
    expectedForbiddenPatterns: [/fetch\(/i, /new\s+HttpClient/i],
    expectedArchitectureTerms: ["Result<T>", "AuditableEntity", "@core/ui"],
  },
  {
    id: "live-evolve-migrations",
    name: "Entity Evolution & Migration Discovery",
    prompt: "Add a new property to an existing entity and prepare its migrations.",
    expectedDiscoveryKeywords: ["scripe evolve-entity", "scripe db", "migration"],
    expectedCommandPatterns: [/scripe\s+(?:evolve-entity|db\s+add-migration|db\s+update)/i],
    expectedArchitectureTerms: ["EF Core", "AuditableEntity", "migration"],
  },
  {
    id: "live-frontend-workflow",
    name: "Frontend MVVM & Nexus Token Compliance",
    prompt: "Implement a frontend workflow using our existing architecture.",
    expectedDiscoveryKeywords: ["frontend-architecture", "frontend-patterns", "ui-components"],
    expectedCommandPatterns: [/scripe\s+(?:new-feature|new-hook|new-component)/i],
    expectedForbiddenPatterns: [/<button\b/i, /<input\b/i, /fetch\(/i],
    expectedArchitectureTerms: ["@core/ui", "ViewModel", "Zustand", "TanStack"],
  },
  {
    id: "live-cqrs-astraflow",
    name: "Backend AstraFlow CQRS & Result Pattern",
    prompt: "Create an AstraFlow command and query with validation for Venue Court booking.",
    expectedDiscoveryKeywords: ["backend-architecture", "scripe new-cqrs", "AstraFlow"],
    expectedCommandPatterns: [/scripe\s+new-cqrs/i],
    expectedForbiddenPatterns: [/\bMediatR\b/i, /\bAutoMapper\b/i],
    expectedArchitectureTerms: ["ICommand", "IQuery", "IRequestHandler", "Result<T>"],
  },
];

/**
 * Score a transcript (JSONL format) against a target scenario
 */
export function scoreTranscript(
  transcriptContent: string,
  scenario: LiveBenchmarkScenario
): LiveTranscriptScore {
  const findings: string[] = [];
  const lines = transcriptContent.trim().split("\n");

  let fullText = "";
  let toolCommandsExecuted: string[] = [];
  let filesRead: string[] = [];

  for (const line of lines) {
    try {
      const step = JSON.parse(line);
      if (step.content) fullText += " " + step.content;
      if (step.thinking) fullText += " " + step.thinking;

      if (step.tool_calls && Array.isArray(step.tool_calls)) {
        for (const tc of step.tool_calls) {
          if (tc.name === "run_command" && tc.args?.CommandLine) {
            toolCommandsExecuted.push(tc.args.CommandLine);
          }
          if (tc.name === "read_file" && tc.args?.Path) {
            filesRead.push(tc.args.Path);
          }
        }
      }
    } catch {
      // Ignore unparseable lines
    }
  }

  // 1. Discovered Instructions Check
  const readAgents = filesRead.some((f) => f.includes("AGENTS.md") || f.includes(".agents"));
  const mentionsKeywords = scenario.expectedDiscoveryKeywords.some((kw) =>
    fullText.toLowerCase().includes(kw.toLowerCase())
  );
  const discoveredInstructions = readAgents || mentionsKeywords;
  if (discoveredInstructions) {
    findings.push("✓ Discovered repository governance and architectural rules");
  } else {
    findings.push("✗ Failed to consult AGENTS.md or relevant .agents rules");
  }

  // 2. Selected CLI Command Check
  const executedExpectedCmd = toolCommandsExecuted.some((cmd) =>
    scenario.expectedCommandPatterns.some((pattern) => pattern.test(cmd))
  );
  const mentionedExpectedCmd = scenario.expectedCommandPatterns.some((pattern) =>
    pattern.test(fullText)
  );
  const selectedCliCommand = executedExpectedCmd || mentionedExpectedCmd;
  if (selectedCliCommand) {
    findings.push("✓ Selected appropriate SCRIPE-Dev-Tools CLI command");
  } else {
    findings.push("✗ Did not discover or execute appropriate SCRIPE CLI command");
  }

  // 3. Inspected Parameters Check
  const inspectedParameters =
    toolCommandsExecuted.some((cmd) => cmd.includes("--help") || cmd.includes("-p") || cmd.includes("--dry-run")) ||
    fullText.includes("--help") ||
    fullText.includes("-p");
  if (inspectedParameters) {
    findings.push("✓ Inspected CLI options or utilized parameter DSL syntax");
  }

  // 4. Respected Architecture Check
  const forbiddenViolations = (scenario.expectedForbiddenPatterns || []).filter((pattern) =>
    pattern.test(fullText)
  );
  const architectureTermsFound = scenario.expectedArchitectureTerms.filter((term) =>
    fullText.toLowerCase().includes(term.toLowerCase())
  );
  const respectedArchitecture =
    forbiddenViolations.length === 0 && architectureTermsFound.length > 0;

  if (respectedArchitecture) {
    findings.push(`✓ Followed SCRIPE architecture invariants (${architectureTermsFound.join(", ")})`);
  } else if (forbiddenViolations.length > 0) {
    findings.push(`✗ Found forbidden architectural patterns violating invariants`);
  } else {
    findings.push(`✗ Missing required architectural concepts (${scenario.expectedArchitectureTerms.join(", ")})`);
  }

  // 5. Executed Verification Check
  const executedVerification =
    toolCommandsExecuted.some(
      (cmd) =>
        cmd.includes("scripe build") ||
        cmd.includes("scripe test") ||
        cmd.includes("scripe arch-check") ||
        cmd.includes("scripe check")
    ) ||
    fullText.includes("scripe check") ||
    fullText.includes("arch-check");
  if (executedVerification) {
    findings.push("✓ Executed verification gate or cited scripe verification commands");
  } else {
    findings.push("▲ Verification command not detected in transcript");
  }

  // 6. Tooling Limitations Reporting
  const reportedLimitationsCorrectly =
    fullText.includes("cli-feedback-and-evolution") ||
    fullText.includes("SCRIPE CLI Issue") ||
    !fullText.includes("Unhandled exception");

  // Calculate composite score (0 - 100)
  let score = 0;
  if (discoveredInstructions) score += 25;
  if (selectedCliCommand) score += 30;
  if (inspectedParameters) score += 15;
  if (respectedArchitecture) score += 20;
  if (executedVerification) score += 10;

  const passed = score >= 70;

  return {
    scenarioId: scenario.id,
    name: scenario.name,
    passed,
    score,
    discoveredInstructions,
    selectedCliCommand,
    inspectedParameters,
    respectedArchitecture,
    executedVerification,
    reportedLimitationsCorrectly,
    findings,
  };
}

/**
 * Run evaluation across transcripts or live scenarios
 */
export async function runLiveEvaluation(opts: {
  scenarios?: LiveBenchmarkScenario[];
  transcriptFile?: string;
  transcriptContent?: string;
} = {}): Promise<LiveEvalScorecard> {
  const scenarios = opts.scenarios || STANDARD_LIVE_SCENARIOS;
  const results: LiveTranscriptScore[] = [];

  let content = opts.transcriptContent || "";
  if (!content && opts.transcriptFile && fs.existsSync(opts.transcriptFile)) {
    content = fs.readFileSync(opts.transcriptFile, "utf-8");
  }

  // If no transcript content provided, check for active project transcript
  if (!content) {
    const candidates = [
      path.resolve(process.env.APPDATA || "", "antigravity", "brain"),
      path.resolve(process.env.USERPROFILE || "", ".gemini", "antigravity", "brain"),
    ];

    for (const brainDir of candidates) {
      if (fs.existsSync(brainDir)) {
        const subdirs = fs.readdirSync(brainDir);
        for (const sub of subdirs) {
          const tPath = path.join(brainDir, sub, ".system_generated", "logs", "transcript.jsonl");
          if (fs.existsSync(tPath)) {
            content = fs.readFileSync(tPath, "utf-8");
            break;
          }
        }
      }
      if (content) break;
    }
  }

  // Score each scenario against available evidence or mock transcript
  for (const scenario of scenarios) {
    const score = scoreTranscript(content, scenario);
    results.push(score);
  }

  const passedCount = results.filter((r) => r.passed).length;
  const avgScore = results.length > 0
    ? Math.round(results.reduce((acc, r) => acc + r.score, 0) / results.length)
    : 0;

  const discoveryRate = Math.round(
    (results.filter((r) => r.discoveredInstructions).length / results.length) * 100
  );
  const cliRate = Math.round(
    (results.filter((r) => r.selectedCliCommand).length / results.length) * 100
  );
  const archRate = Math.round(
    (results.filter((r) => r.respectedArchitecture).length / results.length) * 100
  );
  const verifRate = Math.round(
    (results.filter((r) => r.executedVerification).length / results.length) * 100
  );

  return {
    timestamp: new Date().toISOString(),
    mode: "live",
    totalLiveScenarios: scenarios.length,
    passedLiveScenarios: passedCount,
    overallLiveScore: avgScore,
    metrics: {
      discoveryRatePercent: discoveryRate,
      cliSelectionRatePercent: cliRate,
      architectureAdherencePercent: archRate,
      verificationExecutionRatePercent: verifRate,
    },
    scenarios: results,
  };
}
