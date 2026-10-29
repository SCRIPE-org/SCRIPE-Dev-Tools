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
