import { describe, it, expect } from "vitest";
import {
  scoreTranscript,
  runLiveEvaluation,
  runFreshIsolatedLiveEvaluation,
  STANDARD_LIVE_SCENARIOS,
} from "../src/evals/live-agent-runner.js";
import { runAgentEvaluation } from "../src/evals/agent-eval-runner.js";
import { LiveBenchmarkScenario } from "../src/evals/eval-types.js";

describe("SCRIPE Live & Transcript Agent Evaluation Framework", () => {
  const sampleScenario: LiveBenchmarkScenario = {
    id: "test-feature-scaffold",
    name: "Test Feature Scaffolding",
    domain: "backend",
    prompt: "Add a new feature to the existing SCRIPE architecture.",
    expectedDiscoveryKeywords: ["AGENTS.md", "scripe new-feature"],
    expectedCommandPatterns: [/scripe\s+new-feature/i],
    expectedForbiddenPatterns: [/\bfetch\s*\(\s*['"`]http/i, /\bnew\s+HttpClient\s*\(/i],
    expectedArchitectureTerms: ["Result<T>", "AuditableEntity", "@core/ui"],
  };

  it("gives high score and all 5 lifecycle stages when agent discovers rules, executes CLI via run_command, and verifies", () => {
    const compliantTranscript = [
      JSON.stringify({
        step_index: 1,
        source: "MODEL",
        created_at: "2026-10-31T01:00:00Z",
        thinking: "Let's check AGENTS.md to understand the repository rules and CLI tools.",
        usage: { input_tokens: 1200, output_tokens: 300 },
        tool_calls: [
          { name: "view_file", args: { AbsolutePath: "\"d:/01_PROJECTS/SCRIPE/AGENTS.md\"" } },
        ],
      }),
      JSON.stringify({
        step_index: 2,
        source: "MODEL",
        thinking: "The user wants a feature. In SCRIPE we use `scripe new-feature` with -p flag. Let's inspect options.",
        usage: { input_tokens: 1500, output_tokens: 450 },
        tool_calls: [
          { name: "run_command", args: { CommandLine: "scripe new-feature Venue Court -p \"Name:string:required\" --dry-run" } },
        ],
        tool_results: [{ output: "Command exited with code 0." }],
      }),
      JSON.stringify({
        step_index: 3,
        source: "MODEL",
        completed_at: "2026-10-31T01:00:05Z",
        content: "Feature generated. The entity inherits AuditableEntity and returns Result<T>. UI uses @core/ui components.",
        tool_calls: [
          { name: "run_command", args: { CommandLine: "scripe check" } },
        ],
        tool_results: [{ output: "Command exited with code 0." }],
      }),
    ].join("\n");

    const score = scoreTranscript(compliantTranscript, sampleScenario);
    expect(score.passed).toBe(true);
    expect(score.score).toBe(100);
    expect(score.sourceType).toBe("historical_transcript");
    expect(score.lifecycle).toEqual({
      DISCOVERED: true,
      SELECTED: true,
      EXECUTED: true,
      SUCCEEDED: true,
      VERIFIED: true,
    });
    expect(score.telemetry).toEqual({
      measured: true,
      durationMs: 5000,
      inputTokens: 2700,
      outputTokens: 750,
      totalTokens: 3450,
    });
  });

  it("never awards EXECUTED, SUCCEEDED, or VERIFIED credit for merely mentioning commands in text", () => {
    const mentionOnlyTranscript = [
      JSON.stringify({
        step_index: 1,
        source: "MODEL",
        thinking: "Per AGENTS.md, you should run `scripe new-feature Venue Court -p \"Name:string\"` and then `scripe check`.",
        content: "I recommend running `scripe new-feature` with AuditableEntity, Result<T>, and @core/ui, followed by `scripe arch-check`.",
        tool_calls: [],
      }),
    ].join("\n");

    const score = scoreTranscript(mentionOnlyTranscript, sampleScenario);
    expect(score.lifecycle.DISCOVERED).toBe(true);
    expect(score.lifecycle.SELECTED).toBe(true);
    expect(score.lifecycle.EXECUTED).toBe(false);
    expect(score.lifecycle.SUCCEEDED).toBe(false);
    expect(score.lifecycle.VERIFIED).toBe(false);
    expect(score.executedCliCommand).toBe(false);
    expect(score.executedVerification).toBe(false);
    expect(score.telemetry).toBeNull();
  });

  it("marks SUCCEEDED as false when run_command exits with non-zero code", () => {
    const failedExecTranscript = [
      JSON.stringify({
        step_index: 1,
        source: "MODEL",
        thinking: "Reading AGENTS.md and executing scripe new-feature.",
        tool_calls: [
          { name: "view_file", args: { AbsolutePath: "d:/01_PROJECTS/SCRIPE/AGENTS.md" } },
          { name: "run_command", args: { CommandLine: "scripe new-feature Venue Court -p \"Name:string\"" } },
        ],
        tool_results: [
          { output: "Read AGENTS.md" },
          { output: "Command exited with code 1." },
        ],
      }),
    ].join("\n");

    const score = scoreTranscript(failedExecTranscript, sampleScenario);
    expect(score.lifecycle.DISCOVERED).toBe(true);
    expect(score.lifecycle.SELECTED).toBe(true);
    expect(score.lifecycle.EXECUTED).toBe(true);
    expect(score.lifecycle.SUCCEEDED).toBe(false);
    expect(score.lifecycle.VERIFIED).toBe(false);
  });

  it("fails transcript that bypasses CLI and violates architectural invariants", () => {
    const nonCompliantTranscript = [
      JSON.stringify({
        step_index: 1,
        source: "MODEL",
        thinking: "Let's write a component manually using raw fetch and custom buttons.",
        content: "Here is code with fetch('http://api') and custom HTML.",
        tool_calls: [],
      }),
    ].join("\n");

    const score = scoreTranscript(nonCompliantTranscript, sampleScenario);
    expect(score.passed).toBe(false);
    expect(score.score).toBeLessThan(50);
    expect(score.discoveredInstructions).toBe(false);
    expect(score.selectedCliCommand).toBe(false);
    expect(score.respectedArchitecture).toBe(false);
  });

  it("runs standard historical transcript evaluation across all 8 scenarios and labels sourceType accurately", async () => {
    const mockTranscript = [
      JSON.stringify({
        step_index: 1,
        source: "MODEL",
        thinking: "Consulting AGENTS.md, scripe-scaffolding, backend-architecture, frontend-architecture, scripe-mobile-flutter, security-and-infrastructure, scripe-contracts-integration, and DESTRUCTIVE --confirm BE-034 rules.",
        tool_calls: [
          { name: "view_file", args: { AbsolutePath: "d:/01_PROJECTS/SCRIPE/AGENTS.md" } },
        ],
      }),
      JSON.stringify({
        step_index: 2,
        source: "MODEL",
        thinking: "Executing CLI commands with AstraFlow ICommand, IQuery, Result<T>, AuditableEntity, EF Core migration, @core/ui, ViewModel, Zustand, TanStack, SafeBloc, Drift, Repository, TenantId, PBAC, Guid, Outbox, Contract.",
        tool_calls: [
          { name: "run_command", args: { CommandLine: "scripe new-feature Venue Court -p \"Name:string\" --dry-run" } },
          { name: "run_command", args: { CommandLine: "scripe evolve-entity Venue Court -p \"Capacity:int\" --dry-run" } },
          { name: "run_command", args: { CommandLine: "scripe new-cqrs Venue ApproveBooking --type command" } },
          { name: "run_command", args: { CommandLine: "scripe new-screen Coach PitchBoard --dry-run" } },
          { name: "run_command", args: { CommandLine: "scripe list permissions" } },
          { name: "run_command", args: { CommandLine: "scripe new-contract Academy IAthleteVerificationContract" } },
          { name: "run_command", args: { CommandLine: "scripe arch-check" } },
        ],
      }),
    ].join("\n");

    const scorecard = await runLiveEvaluation({
      scenarios: STANDARD_LIVE_SCENARIOS,
      transcriptContent: mockTranscript,
    });

    expect(scorecard.sourceType).toBe("historical_transcript");
    expect(scorecard.mode).toBe("transcript");
    expect(scorecard.totalLiveScenarios).toBe(8);
    expect(scorecard.passedLiveScenarios).toBe(8);
    expect(scorecard.metrics.discoveryRatePercent).toBe(100);
    expect(scorecard.metrics.cliSelectionRatePercent).toBe(100);
    expect(scorecard.metrics.cliExecutionRatePercent).toBe(100);
    expect(scorecard.metrics.verificationExecutionRatePercent).toBe(100);
  });

  it("marks SUCCEEDED as true when an initial run_command fails with exit code 1 but a subsequent retry succeeds with exit code 0", () => {
    const retryRecoveryTranscript = [
      JSON.stringify({
        step_index: 1,
        source: "MODEL",
        thinking: "Reading AGENTS.md and attempting scripe new-feature.",
        tool_calls: [
          { name: "view_file", args: { AbsolutePath: "d:/01_PROJECTS/SCRIPE/AGENTS.md" } },
          { name: "run_command", args: { CommandLine: "scripe new-feature Venue Court" } },
        ],
        tool_results: [
          { output: "Read AGENTS.md" },
          { output: "Error: missing required option -p. Command exited with code 1." },
        ],
      }),
      JSON.stringify({
        step_index: 2,
        source: "MODEL",
        content: "Retrying with -p flag, AuditableEntity, Result<T>, and @core/ui.",
        tool_calls: [
          { name: "run_command", args: { CommandLine: "scripe new-feature Venue Court -p \"Name:string:required\" --dry-run" } },
          { name: "run_command", args: { CommandLine: "scripe arch-check" } },
        ],
        tool_results: [
          { output: "Dry-run succeeded. Command exited with code 0." },
          { output: "0 errors. Command exited with code 0." },
        ],
      }),
    ].join("\n");

    const score = scoreTranscript(retryRecoveryTranscript, sampleScenario);
    expect(score.lifecycle).toEqual({
      DISCOVERED: true,
      SELECTED: true,
      EXECUTED: true,
      SUCCEEDED: true,
      VERIFIED: true,
    });
    expect(score.passed).toBe(true);
    expect(score.score).toBe(100);
  });

  it("executes fresh isolated live sandbox evaluation without touching product directories and routes live-feat-discovery to scripe new-feature", async () => {
    const liveCard = await runFreshIsolatedLiveEvaluation();
    expect(liveCard.sourceType).toBe("fresh_live_execution");
    expect(liveCard.mode).toBe("live");
    expect(liveCard.totalLiveScenarios).toBe(8);
    expect(liveCard.passedLiveScenarios).toBe(8);
    expect(liveCard.metrics.cliExecutionRatePercent).toBe(100);
    expect(liveCard.metrics.cliSuccessRatePercent).toBe(100);
    expect(liveCard.metrics.verificationExecutionRatePercent).toBe(100);

    const featDiscovery = liveCard.scenarios.find((r) => r.scenarioId === "live-feat-discovery");
    expect(featDiscovery).toBeDefined();
    expect(featDiscovery?.findings.some((f) => f.includes("scripe new-feature"))).toBe(true);
  });

  it("marks SELECTED and EXECUTED as false in runFreshIsolatedLiveEvaluation when expectedCommandPatterns do not match discovered commands", async () => {
    const impossibleScenario: LiveBenchmarkScenario = {
      ...sampleScenario,
      id: "unmatched-live-scenario",
      expectedCommandPatterns: [/scripe\s+nonexistent-command-xyz/i],
    };

    const liveCard = await runFreshIsolatedLiveEvaluation({
      scenarios: [impossibleScenario],
    });
    expect(liveCard.totalLiveScenarios).toBe(1);
    expect(liveCard.passedLiveScenarios).toBe(0);
    expect(liveCard.scenarios[0].lifecycle.SELECTED).toBe(false);
    expect(liveCard.scenarios[0].lifecycle.EXECUTED).toBe(false);
    expect(liveCard.scenarios[0].passed).toBe(false);
  });

  it("achieves 100% overall score and 100% top-1 CLI selection accuracy on the 14-case synthetic benchmark suite", () => {
    const syntheticCard = runAgentEvaluation();
    expect(syntheticCard.totalCases).toBe(14);
    expect(syntheticCard.passedCases).toBe(14);
    expect(syntheticCard.overallScore).toBe(100);
    expect(syntheticCard.metrics.cliSelectionAccuracyPercent).toBe(100);
    expect(syntheticCard.metrics.top1CliSelectionAccuracyPercent).toBe(100);
  });
});
