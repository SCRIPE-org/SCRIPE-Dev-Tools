/**
 * SCRIPE Architecture Compliance Auditor — Report Builder
 *
 * Aggregates violations from frontend + backend scanners into a unified report
 * with per-module and per-feature health scores.
 *
 * Scoring uses a WEIGHTED CATEGORY system:
 *   - Architecture (layer violations, dependency direction): heaviest weight
 *   - Pattern compliance (ICommand, record types, Result): medium weight
 *   - Code organization (missing DTOs, barrel exports, validators): lightest weight
 */

import type { Violation } from "./frontend-rules.js";

// ── Types ─────────────────────────────────────────────

export interface FeatureScore {
  feature: string;
  score: number;
  criticalCount: number;
  warningCount: number;
  infoCount: number;
  violations: Violation[];
}

export interface ModuleScore {
  module: string;
  target: "frontend" | "backend";
  score: number;
  scoreExplanation: string;
  criticalCount: number;
  warningCount: number;
  infoCount: number;
  featureScores: FeatureScore[];
}

export interface ArchCheckReport {
  timestamp: string;
  duration_ms: number;
  options: {
    target: string;
    depth: string;
    modules?: string[];
    exclude?: string[];
    features?: string[];
    rules?: string[];
  };
  overallScore: number;
  overallExplanation: string;
  frontendScore: number | null;
  backendScore: number | null;
  totalViolations: number;
  bySeverity: { critical: number; warning: number; info: number };
  modules: ModuleScore[];
  violations: Violation[];
}

// ── Scoring ───────────────────────────────────────────

// ── Scoring Categories ─────────────────────────────────
// Architecture: breaks fundamental layer boundaries or dependency direction
// Pattern: missing structure files, non-standard CQRS shapes, wrong patterns
// Organization: nice-to-have improvements, missing extras

// Architecture rules (layer violations) — heaviest impact
// These are TRUE architecture breaks: wrong dependency direction, cross-layer imports
const ARCHITECTURE_RULES = new Set([
  "BE-001",                         // Missing 3-project layout entirely
  "BE-008", "BE-009",               // App→Infra or Domain→anything reference
  "FE-011", "FE-012",               // ViewModel/View importing across boundaries
]);

// Pattern rules (CQRS, DDD shapes, missing layers) — medium impact
// These are deviations from the clean architecture pattern, but don't break boundaries
const PATTERN_RULES = new Set([
  "BE-002", "BE-003",               // Entity base class, Guid Ids
  "BE-004", "BE-005",               // Command/Query record shapes
  "BE-007",                          // Controller dispatching via ISender
  "BE-010", "BE-012",               // Repository interface/impl, UnitOfWork
  "FE-001", "FE-002", "FE-003",    // Missing entity, IService, IRepository
  "FE-004", "FE-006", "FE-007",    // Missing models, service impl, repository impl
  "FE-008", "FE-009",               // Missing viewmodel, view
  "FE-010", "FE-013", "FE-014",    // Entity shape, service DI, DI container
]);

// Organization rules (nice-to-have improvements) — lightest impact
// Suggestions that improve code quality but don't affect architecture
const ORGANIZATION_RULES = new Set([
  "BE-006", "BE-011",               // Missing DTOs for internal entities, flow-control exceptions
  "BE-013", "BE-014",               // EF configs, FluentValidation
  "FE-005", "FE-015", "FE-016",    // Mapper, barrel exports, null-coalescing
  "FE-019",                          // t() fallback masking missing keys (informational)
]);

// Locale rules — sit between pattern and organization depending on severity
// FE-017: locale files missing (warning - affects all users)
// FE-018: EN↔AR parity gap > 5% (warning - Arabic UX broken)
// FE-019: t() fallback masking (info - silently hides debt)
// Add FE-017/018 to pattern level so they properly penalise the score
PATTERN_RULES.add("FE-017");
PATTERN_RULES.add("FE-018");

function classifyRule(ruleId: string): "architecture" | "pattern" | "organization" {
  if (ARCHITECTURE_RULES.has(ruleId)) return "architecture";
  if (PATTERN_RULES.has(ruleId)) return "pattern";
  return "organization";
}

export function calculateScore(violations: Violation[]): { score: number; explanation: string } {
  if (violations.length === 0) {
    return { score: 100, explanation: "No violations found — fully compliant" };
  }

  // Classify violations into categories
  let archPenalty = 0;
  let patternPenalty = 0;
  let orgPenalty = 0;
  let archCount = 0, patternCount = 0, orgCount = 0;

  for (const v of violations) {
    const category = classifyRule(v.id);
    const severityWeight = v.severity === "critical" ? 1.0 : v.severity === "warning" ? 0.6 : 0.2;

    if (category === "architecture") {
      archCount++;
      // Architecture violations: first = 15pts, diminishing after
      archPenalty += archCount === 1 ? 15 * severityWeight : 8 * severityWeight;
    } else if (category === "pattern") {
      patternCount++;
      // Pattern violations: first = 8pts, diminishing after
      patternPenalty += patternCount <= 2 ? 8 * severityWeight : 4 * severityWeight;
    } else {
      orgCount++;
      // Organization violations: flat 2pts each
      orgPenalty += 2 * severityWeight;
    }
  }

  // Cap each category
  archPenalty = Math.min(archPenalty, 45);
  patternPenalty = Math.min(patternPenalty, 35);
  orgPenalty = Math.min(orgPenalty, 20);

  const totalPenalty = archPenalty + patternPenalty + orgPenalty;
  const score = Math.max(0, Math.min(100, Math.round(100 - totalPenalty)));

  // Build explanation
  const parts: string[] = [];
  if (archCount > 0) parts.push(`${archCount} architecture violation(s) [-${Math.round(archPenalty)}]`);
  if (patternCount > 0) parts.push(`${patternCount} pattern violation(s) [-${Math.round(patternPenalty)}]`);
  if (orgCount > 0) parts.push(`${orgCount} organization suggestion(s) [-${Math.round(orgPenalty)}]`);
  const explanation = parts.join(", ");

  return { score, explanation };
}

function countSeverity(violations: Violation[]) {
  return {
    criticalCount: violations.filter(v => v.severity === "critical").length,
    warningCount: violations.filter(v => v.severity === "warning").length,
    infoCount: violations.filter(v => v.severity === "info").length,
  };
}

function overallExplanation(score: number, report: { criticalCount: number; warningCount: number; infoCount: number }): string {
  if (score >= 90) return `Excellent architectural health. ${report.criticalCount === 0 ? "No critical violations." : ""} The codebase follows clean architecture principles consistently.`;
  if (score >= 80) return `Good architectural health with minor areas for improvement. Focus on the ${report.warningCount} warning(s) to reach full compliance.`;
  if (score >= 60) return `Architecture needs attention. There are ${report.criticalCount} critical and ${report.warningCount} warning violations that should be addressed to improve maintainability.`;
  if (score >= 40) return `Architecture health is poor. Multiple layer violations and pattern non-compliance require systematic refactoring.`;
  return `Critical architectural issues detected. Immediate attention required on layer boundaries and dependency direction before adding new features.`;
}

// ── Report Builder ────────────────────────────────────

export function buildReport(
  frontendViolations: Map<string, Map<string, Violation[]>>,  // module → feature → violations
  backendViolations: Map<string, Violation[]>,                // module → violations
  options: ArchCheckReport["options"],
  durationMs: number,
): ArchCheckReport {
  const modules: ModuleScore[] = [];
  const allViolations: Violation[] = [];

  // ── Frontend modules ──
  for (const [moduleName, features] of frontendViolations) {
    const featureScores: FeatureScore[] = [];
    const moduleViolations: Violation[] = [];

    for (const [featureName, violations] of features) {
      moduleViolations.push(...violations);
      allViolations.push(...violations);
      const { score } = calculateScore(violations);
      featureScores.push({
        feature: featureName,
        score,
        ...countSeverity(violations),
        violations,
      });
    }

    const { score, explanation } = calculateScore(moduleViolations);
    modules.push({
      module: moduleName,
      target: "frontend",
      score,
      scoreExplanation: explanation,
      ...countSeverity(moduleViolations),
      featureScores,
    });
  }

  // ── Backend modules ──
  for (const [moduleName, violations] of backendViolations) {
    allViolations.push(...violations);
    const { score, explanation } = calculateScore(violations);
    modules.push({
      module: moduleName,
      target: "backend",
      score,
      scoreExplanation: explanation,
      ...countSeverity(violations),
      featureScores: [{
        feature: moduleName,
        score,
        ...countSeverity(violations),
        violations,
      }],
    });
  }

  // ── Aggregate scores ──
  const frontendModules = modules.filter(m => m.target === "frontend");
  const backendModules = modules.filter(m => m.target === "backend");

  const frontendScore = frontendModules.length > 0
    ? Math.round(frontendModules.reduce((sum, m) => sum + m.score, 0) / frontendModules.length)
    : null;
  const backendScore = backendModules.length > 0
    ? Math.round(backendModules.reduce((sum, m) => sum + m.score, 0) / backendModules.length)
    : null;

  const scores = [frontendScore, backendScore].filter((s): s is number => s !== null);
  const overallScore = scores.length > 0 ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : 100;

  const totalCounts = countSeverity(allViolations);

  return {
    timestamp: new Date().toISOString(),
    duration_ms: durationMs,
    options,
    overallScore,
    overallExplanation: overallExplanation(overallScore, totalCounts),
    frontendScore,
    backendScore,
    totalViolations: allViolations.length,
    bySeverity: {
      critical: totalCounts.criticalCount,
      warning: totalCounts.warningCount,
      info: totalCounts.infoCount,
    },
    modules: modules.sort((a, b) => a.score - b.score), // worst first
    violations: allViolations.sort((a, b) => {
      const sev = { critical: 0, warning: 1, info: 2 };
      return sev[a.severity] - sev[b.severity];
    }),
  };
}
