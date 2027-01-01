/**
 * scripe lint / scripe format — Code quality & formatting commands
 * Powered by SCRIPE UI Theme Engine with live progress bar and audit scorecard.
 *
 * Toolchain: oxlint (TypeScript) · Roslynator (C# analysis) · CSharpier (C# formatting).
 * See utils/quality-plan.ts for the exact commands.
 */

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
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
  type CSharpierCommand,
  type QualityRoot,
  type QualityTarget,
  type ToolStep,
} from "../utils/quality-plan.js";
import { extensionsForRoot, resolveChangedFiles } from "../utils/git-changed-files.js";
import type { ResolvedConfig } from "../config/scripe-config.js";

function validateTarget(target?: string): QualityTarget | "all" | undefined {
  if (!target || target === "all") return target as "all" | undefined;
  if (isQualityTarget(target)) return target;
  console.error(chalk.red(`✖ Invalid target "${target}". Expected: frontend, docs, backend, mobile, or all.`));
  process.exit(1);
}

function hasOxfmtBinary(config: ResolvedConfig, target: "frontend" | "docs"): boolean {
  const binName = process.platform === "win32" ? "oxfmt.cmd" : "oxfmt";
  return (
    existsSync(join(rootDirForTarget(config, target), "node_modules", ".bin", binName)) ||
    existsSync(join(config.rootDir, "node_modules", ".bin", binName))
  );
}

function canRun(cmd: string, args: string[], cwd: string): boolean {
  try {
    execFileSync(cmd, args, { cwd, stdio: "ignore", timeout: 10_000 });
    return true;
  } catch {
    return false;
  }
}

/** Resolve local dotnet tool, global csharpier, or dotnet-subcommand csharpier. */
export function resolveCSharpierCommand(backendRoot: string): CSharpierCommand | null {
  if (canRun("dotnet", ["tool", "run", "csharpier", "--version"], backendRoot)) {
    return { command: "dotnet", argsPrefix: ["tool", "run", "csharpier"] };
  }
  if (canRun("csharpier", ["--version"], backendRoot)) {
    return { command: "csharpier", argsPrefix: [] };
  }
  if (canRun("dotnet", ["csharpier", "--version"], backendRoot)) {
    return { command: "dotnet", argsPrefix: ["csharpier"] };
  }
  return null;
}

function resolveScopedChangedFilesForCommand(
  config: ResolvedConfig,
  target: QualityTarget | "all" | undefined,
  base?: string
): { changedFiles: Partial<Record<QualityRoot, string[]>>; scopeLines: string[] } {
  const changedFiles: Partial<Record<QualityRoot, string[]>> = {};
  const scopeLines: string[] = [];
  const scopedRoots: QualityRoot[] = target && target !== "all" ? [target] : ALL_TARGETS;
  const theme = getActiveTheme();

  for (const root of scopedRoots) {
    try {
      const resolved = resolveChangedFiles({
        cwd: rootDirForTarget(config, root),
        base,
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

  return { changedFiles, scopeLines };
}

function rootDir(config: ResolvedConfig, step: ToolStep): string {
  return rootDirForTarget(config, step.root);
}

function rootDirForTarget(config: ResolvedConfig, target: QualityRoot): string {
  return target === "frontend" ? config.paths.frontend.root
    : target === "docs" ? config.paths.docs.root
    : target === "mobile" ? config.paths.mobile.root
    : config.paths.backend.root;
}

async function runSteps(config: ResolvedConfig, steps: ToolStep[], failOnError: boolean): Promise<void> {
  for (const step of steps) {
    const res = await executeWithTelemetry({
      title: step.title,
      command: step.command,
      args: step.args,
      mode: "quality",
      cwd: rootDir(config, step),
      totalEstimatedSteps: step.command === "dotnet" ? 12 : 5,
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
  target?: QualityTarget | "all",
  opts?: { fix?: boolean; dryRun?: boolean; oxc?: boolean; roslynator?: boolean; changed?: boolean; base?: string }
): Promise<void> {
  const config = loadConfig();
  const resolvedTarget = validateTarget(target);
  const isScoped = Boolean(opts?.changed || opts?.base);
  const scoped = isScoped ? resolveScopedChangedFilesForCommand(config, resolvedTarget, opts?.base) : undefined;
  const steps = lintPlan(resolvedTarget, {
    fix: opts?.fix,
    solutionFile: config.paths.backend.solutionFile,
    severity: "warning",
    changedFiles: scoped?.changedFiles,
  });

  if (opts?.dryRun) {
    previewCard(
      "LINT CODE QUALITY DRY-RUN PREVIEW",
      resolvedTarget,
      steps,
      "Dry-run preview mode. No linting processes launched.",
      scoped?.scopeLines
    );
    return;
  }

  if (isScoped && steps.length === 0) {
    previewCard(
      "LINT CODE QUALITY (SCOPED)",
      resolvedTarget,
      [],
      "0 changed source files matched the target filter — nothing to lint.",
      scoped?.scopeLines
    );
    return;
  }

  await runSteps(config, steps, true);
}

export async function formatCommand(
  target?: QualityTarget | "all",
  opts?: { check?: boolean; dryRun?: boolean; csharpier?: boolean; changed?: boolean; base?: string }
): Promise<void> {
  const config = loadConfig();
  const resolvedTarget = validateTarget(target);
  const isScoped = Boolean(opts?.changed || opts?.base);
  const scoped = isScoped ? resolveScopedChangedFilesForCommand(config, resolvedTarget, opts?.base) : undefined;

  const oxfmtTargets: Partial<Record<"frontend" | "docs", boolean>> = {
    frontend: hasOxfmtBinary(config, "frontend"),
    docs: hasOxfmtBinary(config, "docs"),
  };
  const tsRoots: Array<"frontend" | "docs"> =
    resolvedTarget === "frontend" || resolvedTarget === "docs"
      ? [resolvedTarget]
      : resolvedTarget === "backend" || resolvedTarget === "mobile"
        ? []
        : ["frontend", "docs"];
  const missingOxfmtRoots = tsRoots.filter((r) => !oxfmtTargets[r]);

  const includesBackend = !resolvedTarget || resolvedTarget === "all" || resolvedTarget === "backend";
  const csharpierCmd =
    includesBackend && !opts?.dryRun ? resolveCSharpierCommand(config.paths.backend.root) : undefined;

  const steps = formatPlan(resolvedTarget, {
    check: opts?.check,
    changedFiles: scoped?.changedFiles,
    oxfmtTargets,
    csharpierCmd: csharpierCmd ?? undefined,
  });

  if (opts?.dryRun) {
    previewCard(
      "FORMAT CODE QUALITY DRY-RUN PREVIEW",
      resolvedTarget,
      steps,
      "Dry-run preview mode. No formatters executed.",
      scoped?.scopeLines
    );
    return;
  }

  if (includesBackend && !csharpierCmd) {
    console.error(
      chalk.yellow(
        "⚠ CSharpier is not available locally or globally (offline/missing tool).\n" +
          "  Restore local tool : dotnet tool restore\n" +
          "  Or install globally: dotnet tool install -g csharpier\n" +
          "  Offline alternative: dotnet format whitespace --verify-no-changes"
      )
    );
    process.exit(1);
  }

  if (isScoped && steps.length === 0) {
    previewCard(
      "FORMAT CODE QUALITY (SCOPED)",
      resolvedTarget,
      [],
      "0 changed source files matched the target filter — nothing to format.",
      scoped?.scopeLines
    );
    return;
  }

  if (missingOxfmtRoots.length > 0) {
    console.log(
      chalk.yellow(
        `⚠ oxfmt is not installed in ${missingOxfmtRoots.join(", ")} — running oxlint --fix (lint autofixes only, not whitespace/code formatting). Install with: pnpm add -D oxfmt`
      )
    );
  }

  await runSteps(config, steps, true);
}
