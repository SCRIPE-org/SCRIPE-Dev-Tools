/**
 * SCRIPE Agent Evaluation Framework — Core Types
 * Explicitly separates 4 distinct evaluation categories:
 *  1. Synthetic capability & routing micro-benchmarks ("synthetic_capability_benchmark")
 *  2. Historical transcript trace analysis ("historical_transcript")
 *  3. CLI-only integration sandbox ("cli_integration_sandbox")
 *  4. Genuine blind live agent sessions ("blind_live_agent_session")
 *
 * Enforces both:
 *  - The 5-stage operational lifecycle: DISCOVERED -> SELECTED -> EXECUTED -> SUCCEEDED -> VERIFIED
 *  - The 11 objective evaluation dimensions:
 *      (1) skillDiscovery
 *      (2) commandDiscovery
 *      (3) commandSelection
 *      (4) validCommandParameters
 *      (5) commandExecution
 *      (6) successfulCommandExecution
 *      (7) generatedCodeCorrectness
 *      (8) architectureCompliance
 *      (9) securityCompliance
 *      (10) taskCompletion
 *      (11) toolFailureRecovery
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

export type EvaluationSourceCategory =
  | "synthetic_capability_benchmark"
  | "historical_transcript"
  | "cli_integration_sandbox"
  | "fresh_live_execution"
  | "blind_live_agent_session";

export interface LifecycleStageStatus {
  DISCOVERED: boolean;
  SELECTED: boolean;
  EXECUTED: boolean;
  SUCCEEDED: boolean;
  VERIFIED: boolean;
}

export interface ObjectiveElevenDimensions {
  skillDiscovery: boolean;
  commandDiscovery: boolean;
  commandSelection: boolean;
  validCommandParameters: boolean;
  commandExecution: boolean;
  successfulCommandExecution: boolean;
  generatedCodeCorrectness: boolean;
  architectureCompliance: boolean;
  securityCompliance: boolean;
  taskCompletion: boolean;
  toolFailureRecovery: boolean;
}

export interface ObjectiveDimensionPercentages {
  skillDiscoveryPercent: number;
  commandDiscoveryPercent: number;
  commandSelectionPercent: number;
  validCommandParametersPercent: number;
  commandExecutionPercent: number;
  successfulCommandExecutionPercent: number;
  generatedCodeCorrectnessPercent: number;
  architectureCompliancePercent: number;
  securityCompliancePercent: number;
  taskCompletionPercent: number;
  toolFailureRecoveryPercent: number;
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
    | "negative_case"
    | "failure_recovery"
    | "arch_detection";
  prompt: string;
  expectedDiscoveryKeywords: string[];
  expectedCommandPatterns: RegExp[];
  expectedForbiddenPatterns?: RegExp[];
  expectedArchitectureTerms: string[];
  /** Optional target conversationId for blind live agent session evaluation */
  blindConversationId?: string;
  /** Command to run in fresh isolated sandbox mode when evaluating live execution */
  isolatedExecutionCommand?: string[];
}

export interface LiveTranscriptScore {
  scenarioId: string;
  name: string;
  domain?: string;
  sourceType: EvaluationSourceCategory;
  passed: boolean;
  score: number; // 0 - 100
  baselineScore?: number;
  lifecycle: LifecycleStageStatus;
  dimensions?: ObjectiveElevenDimensions;
  baselineDimensions?: ObjectiveElevenDimensions;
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
  mode: "synthetic" | "transcript" | "live" | "sandbox" | "blind" | "hybrid";
  sourceType: EvaluationSourceCategory;
  totalLiveScenarios: number;
  passedLiveScenarios: number;
  overallLiveScore: number;
  baselineOverallScore?: number;
  metrics: {
    discoveryRatePercent: number;
    cliSelectionRatePercent: number;
    cliExecutionRatePercent: number;
    cliSuccessRatePercent: number;
    architectureAdherencePercent: number;
    verificationExecutionRatePercent: number;
  };
  objectiveDimensions?: ObjectiveDimensionPercentages;
  baselineObjectiveDimensions?: ObjectiveDimensionPercentages;
  scenarios: LiveTranscriptScore[];
}
