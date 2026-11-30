/**
 * Quality toolchain plan — the single source of truth for `scripe lint`, `scripe format`
 * and `scripe check`.
 *
 * Toolchain (no ESLint, no Prettier, no dotnet-format):
 *   TypeScript (frontend, docs portal)  → oxlint
 *   C# (backend)                        → Roslynator (analysis / fix) + CSharpier (formatting)
 */

import { chunkFileArgs } from "./git-changed-files.js";

export type QualityTarget = "frontend" | "backend" | "docs";
export type QualityRoot = "frontend" | "docs" | "backend";

export interface ScopedPlanOptions {
      changedFiles?: Partial<Record<QualityRoot, string[]>>;
      maxFilesPerBatch?: number;
      maxCharsPerBatch?: number;
}

export interface ToolStep {
      id: string;
      title: string;
      command: string;
      args: string[];
      root: QualityRoot;
      kind: "oxlint" | "roslynator" | "csharpier";
}

export const ALL_TARGETS: QualityTarget[] = ["frontend", "docs", "backend"];

export function isQualityTarget(value: string | undefined): value is QualityTarget {
      return value === "frontend" || value === "backend" || value === "docs";
}

function targets(target?: QualityTarget): QualityTarget[] {
      return target ? [target] : ALL_TARGETS;
}

function oxlintSteps(
      t: "frontend" | "docs",
      fix: boolean,
      label: string,
      opts?: ScopedPlanOptions
): ToolStep[] {
      const targetName = t === "frontend" ? "Frontend" : "Docs Portal";
      const scopedList = opts?.changedFiles?.[t];

      if (scopedList !== undefined) {
            if (scopedList.length === 0) return [];
            const batches = chunkFileArgs(scopedList, {
                  maxFiles: opts?.maxFilesPerBatch,
                  maxChars: opts?.maxCharsPerBatch,
            });
            return batches.map((batch, idx) => ({
                  id: batches.length === 1 ? `${t}-oxlint` : `${t}-oxlint-${idx + 1}`,
                  title:
                        batches.length === 1
                              ? `${targetName} ${label} (${scopedList.length} files)`
                              : `${targetName} ${label} (${scopedList.length} files, batch ${idx + 1}/${batches.length})`,
                  command: "pnpm",
                  args: ["exec", "oxlint", ...(fix ? ["--fix"] : []), "--quiet", ...batch],
                  root: t,
                  kind: "oxlint" as const,
            }));
      }

      return [
            {
                  id: `${t}-oxlint`,
                  title: `${targetName} ${label}`,
                  command: "pnpm",
                  args: ["exec", "oxlint", ...(fix ? ["--fix"] : []), "--quiet"],
                  root: t,
                  kind: "oxlint",
            },
      ];
}

/** Lint: oxlint for TypeScript, Roslynator for C#. `--fix` runs oxlint --fix / roslynator fix. */
export function lintPlan(
      target: QualityTarget | undefined,
      opts: { fix?: boolean; solutionFile: string; severity?: "info" | "warning" | "error" } & ScopedPlanOptions
): ToolStep[] {
      const fix = Boolean(opts.fix);
      const steps: ToolStep[] = [];
      for (const t of targets(target)) {
            if (t === "frontend" || t === "docs") {
                  steps.push(...oxlintSteps(t, fix, fix ? "oxlint Auto-Fix" : "oxlint Static Analysis (Rust)", opts));
            } else {
                  // Roslynator requires MSBuild solution/project context, so it stays solution-wide.
                  steps.push({
                        id: "backend-roslynator",
                        title: fix ? "Backend Roslynator Auto-Fix" : "Backend Roslynator Static Analysis",
                        command: "dotnet",
                        args: fix
                              ? ["roslynator", "fix", opts.solutionFile]
                              : ["roslynator", "analyze", opts.solutionFile, "--severity-level", opts.severity ?? "warning"],
                        root: "backend",
                        kind: "roslynator",
                  });
            }
      }
      return steps;
}

/**
 * Format: C# → CSharpier. TypeScript has no separate formatter in this toolchain —
 * oxlint's auto-fixable rules are the only mutating step (`--check` is a read-only lint).
 */
export function formatPlan(
      target: QualityTarget | undefined,
      opts: { check?: boolean } & ScopedPlanOptions
): ToolStep[] {
      const check = Boolean(opts.check);
      const steps: ToolStep[] = [];
      for (const t of targets(target)) {
            if (t === "frontend" || t === "docs") {
                  steps.push(
                        ...oxlintSteps(
                              t,
                              !check,
                              check ? "oxlint Check (read-only)" : "oxlint Auto-Fix (formatting-adjacent rules)",
                              opts
                        )
                  );
            } else {
                  const baseTitle = check
                        ? "Backend CSharpier Format Verification"
                        : "Backend CSharpier Deterministic Formatting";
                  const scopedList = opts.changedFiles?.backend;

                  if (scopedList !== undefined) {
                        if (scopedList.length === 0) continue;
                        const batches = chunkFileArgs(scopedList, {
                              maxFiles: opts.maxFilesPerBatch,
                              maxChars: opts.maxCharsPerBatch,
                        });
                        for (let i = 0; i < batches.length; i++) {
                              const batch = batches[i];
                              steps.push({
                                    id: batches.length === 1 ? "backend-csharpier" : `backend-csharpier-${i + 1}`,
                                    title:
                                          batches.length === 1
                                                ? `${baseTitle} (${scopedList.length} files)`
                                                : `${baseTitle} (${scopedList.length} files, batch ${i + 1}/${batches.length})`,
                                    command: "dotnet",
                                    args: ["csharpier", check ? "check" : "format", ...batch],
                                    root: "backend",
                                    kind: "csharpier",
                              });
                        }
                  } else {
                        steps.push({
                              id: "backend-csharpier",
                              title: baseTitle,
                              command: "dotnet",
                              args: check ? ["csharpier", "check", "."] : ["csharpier", "format", "."],
                              root: "backend",
                              kind: "csharpier",
                        });
                  }
            }
      }
      return steps;
}

/** `scripe check` lint+format stages (read-only unless fix). */
export function gatePlan(
      opts: { fix?: boolean; solutionFile: string } & ScopedPlanOptions
): { lint: ToolStep[]; format: ToolStep[] } {
      return {
            lint: lintPlan(undefined, {
                  fix: opts.fix,
                  solutionFile: opts.solutionFile,
                  severity: "error",
                  changedFiles: opts.changedFiles,
                  maxFilesPerBatch: opts.maxFilesPerBatch,
                  maxCharsPerBatch: opts.maxCharsPerBatch,
            }),
            // TS lint already covered by the lint stage → only the CSharpier step here
            format: formatPlan("backend", {
                  check: !opts.fix,
                  changedFiles: opts.changedFiles,
                  maxFilesPerBatch: opts.maxFilesPerBatch,
                  maxCharsPerBatch: opts.maxCharsPerBatch,
            }),
      };
}

export function describeStep(step: ToolStep): string {
      return [step.command, ...step.args.map((a) => (/\s/.test(a) ? `"${a}"` : a))].join(" ");
}
