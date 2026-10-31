/**
 * SCRIPE Architecture Compliance Auditor — Main Orchestrator
 *
 * Coordinates execution of the compliance auditor by executing the CLI
 * arch-check command and parsing the results, guaranteeing 100% parity
 * between CLI audits and visual Studio dashboard audits.
 * Automatically persists each audit run to .scripe/arch-history.json.
 */

import { exec } from "child_process";
import { promisify } from "util";
import { join } from "path";
import { existsSync, readdirSync } from "fs";
import { saveToHistory } from "./arch-rules/history.js";
import type { ArchCheckReport } from "./arch-rules/report-builder.js";

const execAsync = promisify(exec);

// ── Options ───────────────────────────────────────────

export interface ArchCheckOptions {
  target: "all" | "frontend" | "backend";
  depth: "quick" | "standard" | "deep";
  modules?: string[];
  exclude?: string[];
  features?: string[];
  rules?: string[];
}

function overallExplanation(score: number, report: { criticalCount: number; warningCount: number; infoCount: number }): string {
  if (score >= 90) return `Excellent architectural health. ${report.criticalCount === 0 ? "No critical violations." : ""} The codebase follows clean architecture principles consistently.`;
  if (score >= 80) return `Good architectural health with minor areas for improvement. Focus on the ${report.warningCount} warning(s) to reach full compliance.`;
  if (score >= 60) return `Architecture needs attention. There are ${report.criticalCount} critical and ${report.warningCount} warning violations that should be addressed to improve maintainability.`;
  if (score >= 40) return `Architecture health is poor. Multiple layer violations and pattern non-compliance require systematic refactoring.`;
  return `Critical architectural issues detected. Immediate attention required on layer boundaries and dependency direction before adding new features.`;
}

function resolveCliScript(scripeRoot: string): string {
  const candidates = [
    join(scripeRoot, "SCRIPE-Dev-Tools", "scripe-cli", "dist", "bin", "scripe.js"),
    join(scripeRoot, "tools", "scripe-cli", "dist", "bin", "scripe.js"),
  ];
  for (const cand of candidates) {
    if (existsSync(cand)) return cand;
  }
  try {
    const devToolsDir = join(scripeRoot, "SCRIPE-Dev-Tools");
    if (existsSync(devToolsDir)) {
      const toolEntries = readdirSync(devToolsDir);
      const cliFolder = toolEntries.find((e: string) => e.endsWith("-cli"));
      if (cliFolder) {
        const p = join(devToolsDir, cliFolder, "dist", "bin", "scripe.js");
        if (existsSync(p)) return p;
      }
    }
  } catch {
    // fallback
  }
  return join(scripeRoot, "SCRIPE-Dev-Tools", "scripe-cli", "dist", "bin", "scripe.js");
}

// ── Public API ────────────────────────────────────────

export async function runArchCheck(
  scripeRoot: string,
  options: Partial<ArchCheckOptions> = {},
): Promise<ArchCheckReport> {
  const opts: ArchCheckOptions = {
    target: options.target ?? "all",
    depth: options.depth ?? "deep",
    modules: options.modules,
    exclude: options.exclude,
    features: options.features,
    rules: options.rules,
  };

  const scriptPath = resolveCliScript(scripeRoot);
  if (!existsSync(scriptPath)) {
    throw new Error(
      `CLI binary not found at "${scriptPath}". Please build the CLI first by running "scripe build cli" or "npm run build" in SCRIPE-Dev-Tools/scripe-cli.`
    );
  }

  let cmd = `node "${scriptPath}" arch-check --target ${opts.target} --depth ${opts.depth} --json`;

  if (opts.modules?.length) {
    cmd += ` -m ${opts.modules.join(" ")}`;
  }
  if (opts.exclude?.length) {
    cmd += ` --exclude ${opts.exclude.join(" ")}`;
  }
  if (opts.rules?.length) {
    cmd += ` --rules ${opts.rules.join(" ")}`;
  }

  let stdout: string;
  try {
    const res = await execAsync(cmd, { cwd: scripeRoot, maxBuffer: 50 * 1024 * 1024 });
    stdout = res.stdout;
  } catch (err: any) {
    if (err.stdout) {
      stdout = err.stdout;
    } else {
      throw err;
    }
  }

  const report = JSON.parse(stdout) as any;

  // Add overallExplanation to ensure parity with report builder
  const totalCounts = {
    criticalCount: report.bySeverity.critical,
    warningCount: report.bySeverity.warning,
    infoCount: report.bySeverity.info,
  };
  report.overallExplanation = overallExplanation(report.overallScore, totalCounts);

  // ── Persist to History ──
  try {
    saveToHistory(scripeRoot, report);
  } catch {
    // History save is best-effort — don't fail the audit
  }

  return report;
}

// Re-export types for consumers
export type { ArchCheckReport } from "./arch-rules/report-builder.js";
export type { Violation } from "./arch-rules/frontend-rules.js";
export { loadHistory, getRecentHistory, getModuleTrend, getScoreDelta } from "./arch-rules/history.js";
export type { ArchHistoryEntry, ArchHistory } from "./arch-rules/history.js";
