/**
 * Quality toolchain plan — the single source of truth for `scripe lint`, `scripe format`
 * and `scripe check`.
 *
 * Toolchain (no ESLint, no Prettier, no dotnet-format):
 *   TypeScript (frontend, docs portal)  → oxlint
 *   C# (backend)                        → Roslynator (analysis / fix) + CSharpier (formatting)
 */

export type QualityTarget = "frontend" | "backend" | "docs";
export type QualityRoot = "frontend" | "docs" | "backend";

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

function oxlintStep(t: "frontend" | "docs", fix: boolean, label: string): ToolStep {
      return {
            id: `${t}-oxlint`,
            title: `${t === "frontend" ? "Frontend" : "Docs Portal"} ${label}`,
            command: "pnpm",
            args: ["exec", "oxlint", ...(fix ? ["--fix"] : []), "--quiet"],
            root: t,
            kind: "oxlint",
      };
}

/** Lint: oxlint for TypeScript, Roslynator for C#. `--fix` runs oxlint --fix / roslynator fix. */
export function lintPlan(
      target: QualityTarget | undefined,
      opts: { fix?: boolean; solutionFile: string; severity?: "info" | "warning" | "error" }
): ToolStep[] {
      const fix = Boolean(opts.fix);
      const steps: ToolStep[] = [];
      for (const t of targets(target)) {
            if (t === "frontend" || t === "docs") {
                  steps.push(oxlintStep(t, fix, fix ? "oxlint Auto-Fix" : "oxlint Static Analysis (Rust)"));
            } else {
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
export function formatPlan(target: QualityTarget | undefined, opts: { check?: boolean }): ToolStep[] {
      const check = Boolean(opts.check);
      const steps: ToolStep[] = [];
      for (const t of targets(target)) {
            if (t === "frontend" || t === "docs") {
                  steps.push(oxlintStep(t, !check, check ? "oxlint Check (read-only)" : "oxlint Auto-Fix (formatting-adjacent rules)"));
            } else {
                  steps.push({
                        id: "backend-csharpier",
                        title: check ? "Backend CSharpier Format Verification" : "Backend CSharpier Deterministic Formatting",
                        command: "dotnet",
                        args: check ? ["csharpier", "check", "."] : ["csharpier", "format", "."],
                        root: "backend",
                        kind: "csharpier",
                  });
            }
      }
      return steps;
}

/** `scripe check` lint+format stages (read-only unless fix). */
export function gatePlan(opts: { fix?: boolean; solutionFile: string }): { lint: ToolStep[]; format: ToolStep[] } {
      return {
            lint: lintPlan(undefined, { fix: opts.fix, solutionFile: opts.solutionFile, severity: "error" }),
            // TS lint already covered by the lint stage → only the CSharpier step here
            format: formatPlan("backend", { check: !opts.fix }),
      };
}

export function describeStep(step: ToolStep): string {
      return [step.command, ...step.args.map((a) => (/\s/.test(a) ? `"${a}"` : a))].join(" ");
}
