/**
 * scripe lint / scripe format — Code quality & formatting commands
 * Powered by SCRIPE UI Theme Engine with live progress bar and audit scorecard.
 *
 * Toolchain: oxlint (TypeScript) · Roslynator (C# analysis) · CSharpier (C# formatting).
 * See utils/quality-plan.ts for the exact commands.
 */

import { loadConfig } from "../config/scripe-config.js";
import { executeWithTelemetry } from "../ui/index.js";
import { getActiveTheme } from "../ui/index.js";
import { buildFramedCardString } from "../ui/engine/cards.js";
import { describeStep, formatPlan, lintPlan, type QualityTarget, type ToolStep } from "../utils/quality-plan.js";
import type { ResolvedConfig } from "../config/scripe-config.js";

function rootDir(config: ResolvedConfig, step: ToolStep): string {
  return step.root === "frontend" ? config.paths.frontend.root
    : step.root === "docs" ? config.paths.docs.root
    : config.paths.backend.root;
}

async function runSteps(config: ResolvedConfig, steps: ToolStep[], failOnError: boolean): Promise<void> {
  for (const step of steps) {
    const res = await executeWithTelemetry({
      title: step.title,
      command: step.command,
      args: step.args,
      mode: step.command === "dotnet" ? "dotnet-build" : "generic",
      cwd: rootDir(config, step),
      totalEstimatedSteps: step.command === "dotnet" ? 24 : 5,
    });
    if (!res.ok && failOnError) process.exit(res.exitCode || 1);
  }
}

function previewCard(title: string, target: string | undefined, steps: ToolStep[], note: string): void {
  const theme = getActiveTheme();
  const lines: string[] = [
    `${theme.colors.muted("Target Scope :")} ${theme.colors.highlight((target || "all").toUpperCase())}`,
    ...steps.map((s) => `${theme.colors.muted(s.id.padEnd(17))} ${theme.colors.text(describeStep(s))}`),
    "",
    `${theme.colors.accent(theme.glyphs.diamond)} ${theme.colors.muted(note)}`,
  ];
  console.log();
  console.log(buildFramedCardString(title, lines, theme));
  console.log();
}

/** `--oxc`, `--roslynator` and `--csharpier` are accepted for backward compatibility; they are now the only tools. */
export async function lintCommand(
  target?: QualityTarget,
  opts?: { fix?: boolean; dryRun?: boolean; oxc?: boolean; roslynator?: boolean }
): Promise<void> {
  const config = loadConfig();
  const steps = lintPlan(target, { fix: opts?.fix, solutionFile: config.paths.backend.solutionFile, severity: "warning" });

  if (opts?.dryRun) {
    previewCard("LINT CODE QUALITY DRY-RUN PREVIEW", target, steps, "Dry-run preview mode. No linting processes launched.");
    return;
  }
  await runSteps(config, steps, true);
}

export async function formatCommand(
  target?: QualityTarget,
  opts?: { check?: boolean; dryRun?: boolean; csharpier?: boolean }
): Promise<void> {
  const config = loadConfig();
  const steps = formatPlan(target, { check: opts?.check });

  if (opts?.dryRun) {
    previewCard("FORMAT CODE QUALITY DRY-RUN PREVIEW", target, steps, "Dry-run preview mode. No formatters executed.");
    return;
  }
  await runSteps(config, steps, Boolean(opts?.check));
}
