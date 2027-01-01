/**
 * Quality toolchain plan — the single source of truth for `scripe lint`, `scripe format`
 * and `scripe check`.
 *
 * Toolchain (no ESLint, no Prettier, no dotnet-format):
 *   TypeScript (frontend, docs portal)  → oxlint
 *   C# (backend)                        → Roslynator (analysis / fix) + CSharpier (formatting)
 */

import { chunkFileArgs } from "./git-changed-files.js";

export type QualityTarget = "frontend" | "backend" | "docs" | "mobile";
export type QualityRoot = "frontend" | "docs" | "backend" | "mobile";

export interface CSharpierCommand {
      command: string;
      argsPrefix: string[];
}

export interface ScopedPlanOptions {
      changedFiles?: Partial<Record<QualityRoot, string[]>>;
      maxFilesPerBatch?: number;
      maxCharsPerBatch?: number;
      oxfmtTargets?: Partial<Record<"frontend" | "docs", boolean>>;
      csharpierCmd?: CSharpierCommand;
}

export interface ToolStep {
      id: string;
      title: string;
      command: string;
      args: string[];
      root: QualityRoot;
      kind: "oxlint" | "oxfmt" | "roslynator" | "csharpier" | "dart";
}

export const ALL_TARGETS: QualityTarget[] = ["frontend", "docs", "backend"];

export function isQualityTarget(value: string | undefined): value is QualityTarget {
      return value === "frontend" || value === "backend" || value === "docs" || value === "mobile";
}

function targets(target?: string): QualityTarget[] {
      if (!target || target === "all") return ALL_TARGETS;
      if (isQualityTarget(target)) return [target];
      throw new Error(`Invalid target "${target}". Expected: frontend, docs, backend, or all.`);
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
      target: QualityTarget | "all" | undefined,
      opts: { fix?: boolean; solutionFile: string; severity?: "info" | "warning" | "error" } & ScopedPlanOptions
): ToolStep[] {
      const fix = Boolean(opts.fix);
      const steps: ToolStep[] = [];
      for (const t of targets(target)) {
            if (t === "frontend" || t === "docs") {
                  steps.push(...oxlintSteps(t, fix, fix ? "oxlint Auto-Fix" : "oxlint Static Analysis (Rust)", opts));
            } else if (t === "mobile") {
                  const scopedList = opts.changedFiles?.mobile;
                  if (scopedList !== undefined && scopedList.length === 0) continue;
                  steps.push({
                        id: "mobile-dart-analyze",
                        title: "Mobile Dart Static Analysis",
                        command: "dart",
                        args: ["analyze", "--no-fatal-warnings", ...(scopedList ?? [])],
                        root: "mobile",
                        kind: "dart",
                  });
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

function oxfmtSteps(
      t: "frontend" | "docs",
      check: boolean,
      opts?: ScopedPlanOptions
): ToolStep[] {
      const targetName = t === "frontend" ? "Frontend" : "Docs Portal";
      const label = check ? "oxfmt Format Check" : "oxfmt Deterministic Formatting";
      const scopedList = opts?.changedFiles?.[t];

      if (scopedList !== undefined) {
            if (scopedList.length === 0) return [];
            const batches = chunkFileArgs(scopedList, {
                  maxFiles: opts?.maxFilesPerBatch,
                  maxChars: opts?.maxCharsPerBatch,
            });
            return batches.map((batch, idx) => ({
                  id: batches.length === 1 ? `${t}-oxfmt` : `${t}-oxfmt-${idx + 1}`,
                  title:
                        batches.length === 1
                              ? `${targetName} ${label} (${scopedList.length} files)`
                              : `${targetName} ${label} (${scopedList.length} files, batch ${idx + 1}/${batches.length})`,
                  command: "pnpm",
                  args: ["exec", "oxfmt", ...(check ? ["--check"] : []), ...batch],
                  root: t,
                  kind: "oxfmt" as const,
            }));
      }

      return [
            {
                  id: `${t}-oxfmt`,
                  title: `${targetName} ${label}`,
                  command: "pnpm",
                  args: ["exec", "oxfmt", ...(check ? ["--check"] : []), "."],
                  root: t,
                  kind: "oxfmt",
            },
      ];
}

/**
 * Format: C# → CSharpier. TypeScript → oxfmt (when installed) + oxlint --fix (when not `--check`).
 */
export function formatPlan(
      target: QualityTarget | "all" | undefined,
      opts: { check?: boolean } & ScopedPlanOptions
): ToolStep[] {
      const check = Boolean(opts.check);
      const steps: ToolStep[] = [];
      for (const t of targets(target)) {
            if (t === "frontend" || t === "docs") {
                  const hasOxfmt = Boolean(opts.oxfmtTargets?.[t]);
                  if (hasOxfmt) {
                        if (!check) {
                              steps.push(
                                    ...oxlintSteps(t, true, "oxlint Auto-Fix (formatting-adjacent rules)", opts)
                              );
                        }
                        steps.push(...oxfmtSteps(t, check, opts));
                  } else {
                        steps.push(
                              ...oxlintSteps(
                                    t,
                                    !check,
                                    check ? "oxlint Check (read-only)" : "oxlint Auto-Fix (formatting-adjacent rules)",
                                    opts
                              )
                        );
                  }
            } else if (t === "mobile") {
                  const baseTitle = check
                        ? "Mobile Dart Format Verification"
                        : "Mobile Dart Deterministic Formatting";
                  const scopedList = opts.changedFiles?.mobile;
                  if (scopedList !== undefined) {
                        if (scopedList.length === 0) continue;
                        const batches = chunkFileArgs(scopedList, {
                              maxFiles: opts.maxFilesPerBatch,
                              maxChars: opts.maxCharsPerBatch,
                        });
                        for (let i = 0; i < batches.length; i++) {
                              steps.push({
                                    id: batches.length === 1 ? "mobile-dart-format" : `mobile-dart-format-${i + 1}`,
                                    title: `${baseTitle} (${scopedList.length} files)`,
                                    command: "dart",
                                    args: [
                                          "format",
                                          ...(check ? ["--output=none", "--set-exit-if-changed"] : []),
                                          ...batches[i],
                                    ],
                                    root: "mobile",
                                    kind: "dart",
                              });
                        }
                  } else {
                        steps.push({
                              id: "mobile-dart-format",
                              title: baseTitle,
                              command: "dart",
                              args: [
                                    "format",
                                    ...(check ? ["--output=none", "--set-exit-if-changed"] : []),
                                    "lib",
                                    "test",
                              ],
                              root: "mobile",
                              kind: "dart",
                        });
                  }
            } else {
                  const baseTitle = check
                        ? "Backend CSharpier Format Verification"
                        : "Backend CSharpier Deterministic Formatting";
                  const csharpierCmd = opts.csharpierCmd ?? { command: "dotnet", argsPrefix: ["csharpier"] };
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
                                    command: csharpierCmd.command,
                                    args: [...csharpierCmd.argsPrefix, check ? "check" : "format", ...batch],
                                    root: "backend",
                                    kind: "csharpier",
                              });
                        }
                  } else {
                        steps.push({
                              id: "backend-csharpier",
                              title: baseTitle,
                              command: csharpierCmd.command,
                              args: [...csharpierCmd.argsPrefix, check ? "check" : "format", "."],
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
      const check = !opts.fix;
      const formatSteps: ToolStep[] = [];
      for (const t of ["frontend", "docs"] as const) {
            if (opts.oxfmtTargets?.[t]) {
                  formatSteps.push(...oxfmtSteps(t, check, opts));
            }
      }
      formatSteps.push(
            ...formatPlan("backend", {
                  check,
                  changedFiles: opts.changedFiles,
                  maxFilesPerBatch: opts.maxFilesPerBatch,
                  maxCharsPerBatch: opts.maxCharsPerBatch,
            })
      );

      return {
            lint: lintPlan(undefined, {
                  fix: opts.fix,
                  solutionFile: opts.solutionFile,
                  severity: "error",
                  changedFiles: opts.changedFiles,
                  maxFilesPerBatch: opts.maxFilesPerBatch,
                  maxCharsPerBatch: opts.maxCharsPerBatch,
            }),
            format: formatSteps,
      };
}

export function describeStep(step: ToolStep): string {
      return [step.command, ...step.args.map((a) => (/\s/.test(a) ? `"${a}"` : a))].join(" ");
}
