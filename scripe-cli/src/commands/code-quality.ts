/**
 * scripe lint / scripe format — Code quality & formatting commands
 * Powered by SCRIPE UI Theme Engine with live progress bar and audit scorecard.
 *
 * Toolchain: oxlint (TypeScript) · Roslynator (C# analysis) · CSharpier (C# formatting).
 * See utils/quality-plan.ts for the exact commands.
 */

import chalk from "chalk";
import { loadConfig } from "../config/scripe-config.js";
import { executeWithTelemetry } from "../ui/index.js";
import { getActiveTheme } from "../ui/index.js";
import { buildFramedCardString } from "../ui/engine/cards.js";
import {
  ALL_TARGETS,
  describeStep,
  formatPlan,
  isQualityTarget,
  lintPlan,
  type QualityRoot,
  type QualityTarget,
  type ToolStep,
} from "../utils/quality-plan.js";
import { extensionsForRoot, resolveChangedFiles } from "../utils/git-changed-files.js";
import type { ResolvedConfig } from "../config/scripe-config.js";

function rootDir(config: ResolvedConfig, step: ToolStep): string {
  return rootDirForTarget(config, step.root);
}

function rootDirForTarget(config: ResolvedConfig, target: QualityRoot): string {
  return target === "frontend" ? config.paths.frontend.root
    : target === "docs" ? config.paths.docs.root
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

function previewCard(
  title: string,
  target: string | undefined,
  steps: ToolStep[],
  note: string,
  extraLines: string[] = []
): void {
  const theme = getActiveTheme();
  const lines: string[] = [
    `${theme.colors.muted("Target Scope :")} ${theme.colors.highlight((target || "all").toUpperCase())}`,
    ...extraLines,
    ...(steps.length > 0
      ? steps.map((s) => {
          const preview = describeStep(s);
          const shortPreview = preview.length > 140 ? `${preview.slice(0, 137)}...` : preview;
          return `${theme.colors.muted(s.id.padEnd(20))} ${theme.colors.text(shortPreview)}`;
        })
      : [theme.colors.muted("(no matching files to process)")]),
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
  opts?: { check?: boolean; dryRun?: boolean; csharpier?: boolean; changed?: boolean; base?: string }
): Promise<void> {
  const config = loadConfig();
  const isScoped = Boolean(opts?.changed || opts?.base);
  let changedFiles: Partial<Record<QualityRoot, string[]>> | undefined;
  const scopeLines: string[] = [];

  if (isScoped) {
    changedFiles = {};
    const scopedRoots: QualityRoot[] = target && isQualityTarget(target) ? [target] : ALL_TARGETS;
    const theme = getActiveTheme();

    for (const root of scopedRoots) {
      try {
        const resolved = resolveChangedFiles({
          cwd: rootDirForTarget(config, root),
          base: opts?.base,
          extensions: extensionsForRoot(root),
        });
        changedFiles[root] = resolved.files;
        scopeLines.push(
          `${theme.colors.muted(`${root} (${resolved.baseRef}) :`)} ${theme.colors.highlight(`${resolved.files.length} changed file${resolved.files.length === 1 ? "" : "s"}`)}`
        );
      } catch (err: any) {
        console.error(chalk.red(`✖ ${err?.message || String(err)}`));
        process.exit(1);
      }
    }
  }

  const steps = formatPlan(target, { check: opts?.check, changedFiles });

  if (opts?.dryRun) {
    previewCard(
      "FORMAT CODE QUALITY DRY-RUN PREVIEW",
      target,
      steps,
      "Dry-run preview mode. No formatters executed.",
      scopeLines
    );
    return;
  }

  if (isScoped && steps.length === 0) {
    previewCard(
      "FORMAT CODE QUALITY (SCOPED)",
      target,
      [],
      "0 changed source files matched the target filter — nothing to format.",
      scopeLines
    );
    return;
  }

  await runSteps(config, steps, Boolean(opts?.check));
}
