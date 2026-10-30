/**
 * SCRIPE Agent Evaluation Framework — Core Types
 */

export type EvalCategory =
  | "discovery"
  | "cli_selection"
  | "parameter_dsl"
  | "codegen_compilation"
  | "arch_compliance"
  | "safety_enforcement";

export interface BenchmarkCase {
  id: string;
  name: string;
  category: EvalCategory;
  prompt: string;
  expectedSkill: string;
  expectedCommand: string;
  dslString?: string;
  expectedPropertiesCount?: number;
  shouldBlockWithoutConfirm?: boolean;
}

export interface BenchmarkResult {
  caseId: string;
  name: string;
  category: EvalCategory;
  passed: boolean;
  score: number; // 0 - 100
  durationMs: number;
  message?: string;
  details?: Record<string, unknown>;
}

export interface EvalScorecard {
  timestamp: string;
  totalCases: number;
  passedCases: number;
  failedCases: number;
  overallScore: number;
  metrics: {
    discoveryAccuracyPercent: number;
    cliSelectionAccuracyPercent: number;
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
  prompt: string;
  expectedDiscoveryKeywords: string[];
  expectedCommandPatterns: RegExp[];
  expectedForbiddenPatterns?: RegExp[];
  expectedArchitectureTerms: string[];
}

export interface LiveTranscriptScore {
  scenarioId: string;
  name: string;
  passed: boolean;
  score: number; // 0 - 100
  discoveredInstructions: boolean;
  selectedCliCommand: boolean;
  inspectedParameters: boolean;
  respectedArchitecture: boolean;
  executedVerification: boolean;
  reportedLimitationsCorrectly: boolean;
  transcriptPath?: string;
  findings: string[];
}

export interface LiveEvalScorecard {
  timestamp: string;
  mode: "synthetic" | "live" | "hybrid";
  totalLiveScenarios: number;
  passedLiveScenarios: number;
  overallLiveScore: number;
  metrics: {
    discoveryRatePercent: number;
    cliSelectionRatePercent: number;
    architectureAdherencePercent: number;
    verificationExecutionRatePercent: number;
  };
  scenarios: LiveTranscriptScore[];
}
