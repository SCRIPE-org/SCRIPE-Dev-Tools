/**
 * SCRIPE Architecture Compliance Auditor — History Persistence
 *
 * Saves each audit run's scores to .scripe/arch-history.json, allowing
 * trend tracking over time. History entries include:
 *   - Timestamp and duration
 *   - Overall + per-module scores
 *   - Violation counts by severity
 *   - Scan configuration (target, depth)
 *
 * Maximum history: 200 entries (auto-trimmed, oldest removed first).
 */

import { existsSync, readFileSync, writeFileSync, mkdirSync } from "fs";
import { join } from "path";
import type { ArchCheckReport, ModuleScore } from "./report-builder.js";

// ── Types ─────────────────────────────────────────────

export interface ArchHistoryEntry {
  timestamp: string;
  duration_ms: number;
  target: string;
  depth: string;
  overallScore: number;
  frontendScore: number | null;
  backendScore: number | null;
  totalViolations: number;
  bySeverity: { critical: number; warning: number; info: number };
  modules: {
    module: string;
    target: "frontend" | "backend";
    score: number;
    criticalCount: number;
    warningCount: number;
    infoCount: number;
  }[];
}

export interface ArchHistory {
  version: 1;
  entries: ArchHistoryEntry[];
}

// ── Constants ─────────────────────────────────────────

const SCRIPE_DIR = ".scripe";
const HISTORY_FILE = "arch-history.json";
const MAX_ENTRIES = 200;

// ── Functions ─────────────────────────────────────────

function getHistoryPath(scripeRoot: string): string {
  return join(scripeRoot, SCRIPE_DIR, HISTORY_FILE);
}

/**
 * Load existing history from disk, or return empty history.
 */
export function loadHistory(scripeRoot: string): ArchHistory {
  const path = getHistoryPath(scripeRoot);
  if (!existsSync(path)) {
    return { version: 1, entries: [] };
  }

  try {
    const raw = readFileSync(path, "utf-8");
    const data = JSON.parse(raw);
    // Validate shape
    if (data && data.version === 1 && Array.isArray(data.entries)) {
      return data as ArchHistory;
    }
    return { version: 1, entries: [] };
  } catch {
    return { version: 1, entries: [] };
  }
}

/**
 * Save a new audit report entry to the history file.
 * Auto-creates .scripe/ directory if it doesn't exist.
 * Auto-trims to MAX_ENTRIES (oldest removed first).
 */
export function saveToHistory(scripeRoot: string, report: ArchCheckReport): ArchHistoryEntry {
  const history = loadHistory(scripeRoot);

  const entry: ArchHistoryEntry = {
    timestamp: report.timestamp,
    duration_ms: report.duration_ms,
    target: report.options.target,
    depth: report.options.depth,
    overallScore: report.overallScore,
    frontendScore: report.frontendScore,
    backendScore: report.backendScore,
    totalViolations: report.totalViolations,
    bySeverity: { ...report.bySeverity },
    modules: report.modules.map((m: ModuleScore) => ({
      module: m.module,
      target: m.target,
      score: m.score,
      criticalCount: m.criticalCount,
      warningCount: m.warningCount,
      infoCount: m.infoCount,
    })),
  };

  history.entries.push(entry);

  // Auto-trim: keep only the most recent MAX_ENTRIES
  if (history.entries.length > MAX_ENTRIES) {
    history.entries = history.entries.slice(-MAX_ENTRIES);
  }

  // Ensure .scripe/ directory exists
  const scripeDir = join(scripeRoot, SCRIPE_DIR);
  if (!existsSync(scripeDir)) {
    mkdirSync(scripeDir, { recursive: true });
  }

  // Write with pretty formatting for readability
  const path = getHistoryPath(scripeRoot);
  writeFileSync(path, JSON.stringify(history, null, 2), "utf-8");

  return entry;
}

/**
 * Get recent entries from history (most recent first).
 */
export function getRecentHistory(scripeRoot: string, count: number = 20): ArchHistoryEntry[] {
  const history = loadHistory(scripeRoot);
  return history.entries.slice(-count).reverse();
}

/**
 * Get score trend for a specific module over time.
 */
export function getModuleTrend(
  scripeRoot: string,
  moduleName: string,
  target: "frontend" | "backend",
  count: number = 20,
): { timestamp: string; score: number }[] {
  const history = loadHistory(scripeRoot);
  const points: { timestamp: string; score: number }[] = [];

  for (const entry of history.entries.slice(-count)) {
    const mod = entry.modules.find(m => m.module === moduleName && m.target === target);
    if (mod) {
      points.push({ timestamp: entry.timestamp, score: mod.score });
    }
  }

  return points;
}

/**
 * Get the difference between the latest and previous audit run.
 * Returns null if there's no previous run to compare against.
 */
export function getScoreDelta(scripeRoot: string): {
  overall: number;
  modules: { module: string; target: string; delta: number }[];
} | null {
  const history = loadHistory(scripeRoot);
  if (history.entries.length < 2) return null;

  const latest = history.entries[history.entries.length - 1];
  const previous = history.entries[history.entries.length - 2];

  const moduleDelta: { module: string; target: string; delta: number }[] = [];
  for (const lateMod of latest.modules) {
    const prevMod = previous.modules.find(m => m.module === lateMod.module && m.target === lateMod.target);
    if (prevMod) {
      moduleDelta.push({
        module: lateMod.module,
        target: lateMod.target,
        delta: lateMod.score - prevMod.score,
      });
    }
  }

  return {
    overall: latest.overallScore - previous.overallScore,
    modules: moduleDelta,
  };
}
