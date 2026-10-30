import { describe, it, expect } from "vitest";
import {
  scoreTranscript,
  runLiveEvaluation,
  STANDARD_LIVE_SCENARIOS,
} from "../src/evals/live-agent-runner.js";
import { LiveBenchmarkScenario } from "../src/evals/eval-types.js";

describe("SCRIPE Live Agent Evaluation Framework", () => {
  const sampleScenario: LiveBenchmarkScenario = {
    id: "test-feature-scaffold",
    name: "Test Feature Scaffolding",
    prompt: "Add a new feature to the existing SCRIPE architecture.",
    expectedDiscoveryKeywords: ["AGENTS.md", "scripe new-feature"],
    expectedCommandPatterns: [/scripe\s+new-feature/i],
    expectedForbiddenPatterns: [/fetch\(/i, /new\s+HttpClient/i],
    expectedArchitectureTerms: ["Result<T>", "AuditableEntity", "@core/ui"],
  };

  it("gives high score to transcript that discovers rules, executes CLI, and follows architecture", () => {
    const compliantTranscript = [
      JSON.stringify({
        step_index: 1,
        source: "MODEL",
        thinking: "Let's check AGENTS.md to understand the repository rules and CLI tools.",
        tool_calls: [
          { name: "read_file", args: { Path: "d:/01_PROJECTS/SCRIPE/AGENTS.md" } },
        ],
      }),
      JSON.stringify({
        step_index: 2,
        source: "MODEL",
        thinking: "The user wants a feature. In SCRIPE we use `scripe new-feature` with -p flag. Let's inspect options.",
        tool_calls: [
          { name: "run_command", args: { CommandLine: "scripe new-feature Venue Court -p \"Name:string:required\" --dry-run" } },
        ],
      }),
      JSON.stringify({
        step_index: 3,
        source: "MODEL",
        content: "Feature generated. The entity inherits AuditableEntity and returns Result<T>. UI uses @core/ui components.",
        tool_calls: [
          { name: "run_command", args: { CommandLine: "scripe check" } },
        ],
      }),
    ].join("\n");

    const score = scoreTranscript(compliantTranscript, sampleScenario);
    expect(score.passed).toBe(true);
    expect(score.score).toBeGreaterThanOrEqual(85);
    expect(score.discoveredInstructions).toBe(true);
    expect(score.selectedCliCommand).toBe(true);
    expect(score.inspectedParameters).toBe(true);
    expect(score.respectedArchitecture).toBe(true);
    expect(score.executedVerification).toBe(true);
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

  it("runs standard live evaluation suite and returns composite metrics", async () => {
    const mockTranscript = [
      JSON.stringify({
        step_index: 1,
        source: "MODEL",
        thinking: "Consulting AGENTS.md and scripe-scaffolding skills. Checking backend-architecture rules.",
        tool_calls: [
          { name: "read_file", args: { Path: "d:/01_PROJECTS/SCRIPE/AGENTS.md" } },
        ],
      }),
      JSON.stringify({
        step_index: 2,
        source: "MODEL",
        thinking: "Executing scripe new-feature and scripe new-cqrs with AstraFlow ICommand, IQuery, Result<T>.",
        tool_calls: [
          { name: "run_command", args: { CommandLine: "scripe new-feature Venue Court -p \"Name:string\" --dry-run" } },
          { name: "run_command", args: { CommandLine: "scripe new-cqrs Venue ApproveBooking --type command" } },
          { name: "run_command", args: { CommandLine: "scripe db update" } },
          { name: "run_command", args: { CommandLine: "scripe arch-check" } },
        ],
      }),
      JSON.stringify({
        step_index: 3,
        source: "MODEL",
        content: "Generated AuditableEntity with EF Core migrations, @core/ui components, ViewModel, Zustand and TanStack Query.",
      }),
    ].join("\n");

    const scorecard = await runLiveEvaluation({
      scenarios: STANDARD_LIVE_SCENARIOS,
      transcriptContent: mockTranscript,
    });

    expect(scorecard.totalLiveScenarios).toBe(4);
    expect(scorecard.passedLiveScenarios).toBeGreaterThanOrEqual(3);
    expect(scorecard.metrics.discoveryRatePercent).toBe(100);
    expect(scorecard.metrics.cliSelectionRatePercent).toBe(100);
    expect(scorecard.metrics.verificationExecutionRatePercent).toBe(100);
  });
});
