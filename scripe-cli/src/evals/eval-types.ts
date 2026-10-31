/**
 * SCRIPE Agent Evaluation Framework — Core Types
 * Explicitly separates:
 *  1. Synthetic capability & routing micro-benchmarks ("synthetic")
 *  2. Historical transcript trace analysis ("transcript")
 *  3. Fresh isolated live execution ("live")
 * And enforces the 5-stage operational lifecycle:
 *  DISCOVERED -> SELECTED -> EXECUTED -> SUCCEEDED -> VERIFIED
 */

export type EvalCategory =
  | "discovery"
  | "cli_selection"
  | "parameter_dsl"
  | "codegen_compilation"
  | "arch_compliance"
  | "safety_enforcement"
  | "pbac_permissions"
  | "tenant_isolation"
  | "db_evolution"
  | "cross_module_integration"
  | "negative_refusal";

export interface LifecycleStageStatus {
  DISCOVERED: boolean;
  SELECTED: boolean;
  EXECUTED: boolean;
  SUCCEEDED: boolean;
  VERIFIED: boolean;
}

export interface MeasuredTelemetry {
  measured: boolean;
  durationMs?: number;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
}

export interface BenchmarkCase {
  id: string;
  name: string;
  category: EvalCategory;
  prompt: string;
  expectedSkill: string;
  expectedCommand: string;
  expectedRuleId?: string;
  dslString?: string;
  expectedPropertiesCount?: number;
  shouldBlockWithoutConfirm?: boolean;
  negativeViolationFixture?: {
    entityCode: string;
    expectedRulePrefix: string;
  };
}

export interface BenchmarkResult {
  caseId: string;
  name: string;
  category: EvalCategory;
  passed: boolean;
  score: number; // 0 - 100
  durationMs: number;
  lifecycle: LifecycleStageStatus;
  top1CommandMatched: boolean;
  top3CommandMatched: boolean;
  message?: string;
  details?: Record<string, unknown>;
}

export interface EvalScorecard {
  timestamp: string;
  evaluationType: "synthetic_capability_benchmark";
  totalCases: number;
  passedCases: number;
  failedCases: number;
  overallScore: number;
  metrics: {
    discoveryAccuracyPercent: number;
    cliSelectionAccuracyPercent: number;
    top1CliSelectionAccuracyPercent: number;
    parameterPrecisionPercent: number;
    architecturalCompliancePercent: number;
    safetyCompliancePercent: number;
    averageDurationMs: number;
  };
  results: BenchmarkResult[];
}

export interface LiveBenchmarkScenario {
  id: string;
  name: string;
  domain:
    | "backend"
    | "frontend"
    | "flutter"
    | "permissions"
    | "tenant_isolation"
    | "db_evolution"
    | "cross_module"
    | "negative_case";
  prompt: string;
  expectedDiscoveryKeywords: string[];
  expectedCommandPatterns: RegExp[];
  expectedForbiddenPatterns?: RegExp[];
  expectedArchitectureTerms: string[];
  /** Command to run in fresh isolated sandbox mode when evaluating live execution */
  isolatedExecutionCommand?: string[];
}

export interface LiveTranscriptScore {
  scenarioId: string;
  name: string;
  domain?: string;
  sourceType: "historical_transcript" | "fresh_live_execution";
  passed: boolean;
  score: number; // 0 - 100
  lifecycle: LifecycleStageStatus;
  discoveredInstructions: boolean;
  selectedCliCommand: boolean;
  executedCliCommand: boolean;
  succeededCliCommand: boolean;
  inspectedParameters: boolean;
  respectedArchitecture: boolean;
  executedVerification: boolean;
  reportedLimitationsCorrectly: boolean;
  telemetry: MeasuredTelemetry | null;
  transcriptPath?: string;
  findings: string[];
}

export interface LiveEvalScorecard {
  timestamp: string;
  mode: "synthetic" | "transcript" | "live" | "hybrid";
  sourceType: "historical_transcript" | "fresh_live_execution";
  totalLiveScenarios: number;
  passedLiveScenarios: number;
  overallLiveScore: number;
  metrics: {
    discoveryRatePercent: number;
    cliSelectionRatePercent: number;
    cliExecutionRatePercent: number;
    cliSuccessRatePercent: number;
    architectureAdherencePercent: number;
    verificationExecutionRatePercent: number;
  };
  scenarios: LiveTranscriptScore[];
}
