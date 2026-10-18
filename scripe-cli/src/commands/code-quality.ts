/**
 * scripe lint / scripe format — Code quality & formatting commands
 * Powered by SCRIPE UI Theme Engine with live progress bar and audit scorecard.
 */

import chalk from "chalk";
import { loadConfig } from "../config/scripe-config.js";
import * as print from "../utils/printer.js";
import { executeWithTelemetry } from "../ui/index.js";
import { getActiveTheme } from "../ui/index.js";
import { buildFramedCardString } from "../ui/engine/cards.js";

export async function lintCommand(
  target?: "frontend" | "backend" | "docs",
  opts?: { fix?: boolean; dryRun?: boolean }
): Promise<void> {
  const config = loadConfig();
  const theme = getActiveTheme();

  if (opts?.dryRun) {
    const dryRunLines: string[] = [
      `${theme.colors.muted("Target Scope :")} ${theme.colors.highlight((target || "all").toUpperCase())}`,
      `${theme.colors.muted("Frontend     :")} ${theme.colors.text("pnpm eslint src/" + (opts?.fix ? " --fix" : ""))}`,
      `${theme.colors.muted("Docs Portal  :")} ${theme.colors.text("pnpm eslint ." + (opts?.fix ? " --fix" : ""))}`,
      `${theme.colors.muted("Backend      :")} ${theme.colors.text("dotnet format " + (opts?.fix ? "" : "--verify-no-changes"))}`,
      "",
      `${theme.colors.accent(theme.glyphs.diamond)} ${theme.colors.muted("Dry-run preview mode. No linting processes launched.")}`,
    ];
    console.log();
    console.log(buildFramedCardString("LINT CODE QUALITY DRY-RUN PREVIEW", dryRunLines, theme));
    console.log();
    return;
  }

  // Frontend ESLint
  if (!target || target === "frontend") {
    const fixFlag = opts?.fix ? ["--fix"] : [];
    const res = await executeWithTelemetry({
      title: "Frontend ESLint Static Code Analysis",
      command: "pnpm",
      args: ["eslint", "src/", ...fixFlag],
      mode: "generic",
      cwd: config.paths.frontend.root,
      totalEstimatedSteps: 10,
    });
    if (!res.ok) process.exit(res.exitCode || 1);
  }

  // Docs Portal ESLint
  if (!target || target === "docs") {
    const fixFlag = opts?.fix ? ["--fix"] : [];
    const res = await executeWithTelemetry({
      title: "Docs Portal ESLint Static Code Analysis",
      command: "pnpm",
      args: ["eslint", ".", ...fixFlag],
      mode: "generic",
      cwd: config.paths.docs.root,
      totalEstimatedSteps: 5,
    });
    if (!res.ok) process.exit(res.exitCode || 1);
  }

  // Backend dotnet format
  if (!target || target === "backend") {
    const args = opts?.fix
      ? ["format", config.paths.backend.solutionFile]
      : ["format", config.paths.backend.solutionFile, "--verify-no-changes"];
    const res = await executeWithTelemetry({
      title: "Backend C# Code Analysis & Format Verification",
      command: "dotnet",
      args,
      mode: "dotnet-build",
      cwd: config.paths.backend.root,
      totalEstimatedSteps: 24,
    });
    if (!res.ok) process.exit(res.exitCode || 1);
  }
}

export async function formatCommand(
  target?: "frontend" | "backend" | "docs",
  opts?: { check?: boolean; dryRun?: boolean }
): Promise<void> {
  const config = loadConfig();
  const theme = getActiveTheme();

  if (opts?.dryRun) {
    const dryRunLines: string[] = [
      `${theme.colors.muted("Target Scope :")} ${theme.colors.highlight((target || "all").toUpperCase())}`,
      `${theme.colors.muted("Frontend     :")} ${theme.colors.text("pnpm exec prettier " + (opts?.check ? "--check ." : "--write ."))}`,
      `${theme.colors.muted("Docs Portal  :")} ${theme.colors.text("pnpm exec prettier " + (opts?.check ? "--check ." : "--write ."))}`,
      `${theme.colors.muted("Backend      :")} ${theme.colors.text("dotnet format " + (opts?.check ? "--verify-no-changes" : ""))}`,
      "",
      `${theme.colors.accent(theme.glyphs.diamond)} ${theme.colors.muted("Dry-run preview mode. No formatters executed.")}`,
    ];
    console.log();
    console.log(buildFramedCardString("FORMAT CODE QUALITY DRY-RUN PREVIEW", dryRunLines, theme));
    console.log();
    return;
  }

  // Frontend Prettier
  if (!target || target === "frontend") {
    const prettierArgs = opts?.check ? ["exec", "prettier", "--check", "."] : ["exec", "prettier", "--write", "."];
    const res = await executeWithTelemetry({
      title: opts?.check ? "Frontend Prettier Code Format Check" : "Frontend Prettier Code Auto-Formatting",
      command: "pnpm",
      args: prettierArgs,
      mode: "generic",
      cwd: config.paths.frontend.root,
      totalEstimatedSteps: 15,
    });
    if (!res.ok && opts?.check) process.exit(res.exitCode || 1);
  }

  // Docs Portal Prettier
  if (!target || target === "docs") {
    const prettierArgs = opts?.check ? ["exec", "prettier", "--check", "src/"] : ["exec", "prettier", "--write", "src/"];
    const res = await executeWithTelemetry({
      title: opts?.check ? "Docs Portal Prettier Format Check" : "Docs Portal Prettier Auto-Formatting",
      command: "pnpm",
      args: prettierArgs,
      mode: "generic",
      cwd: config.paths.docs.root,
      totalEstimatedSteps: 10,
    });
    if (!res.ok && opts?.check) process.exit(res.exitCode || 1);
  }

  // Backend dotnet format
  if (!target || target === "backend") {
    const args = opts?.check
      ? ["format", config.paths.backend.solutionFile, "--verify-no-changes"]
      : ["format", config.paths.backend.solutionFile];
    const res = await executeWithTelemetry({
      title: opts?.check ? "Backend .NET Code Format Check" : "Backend .NET Code Auto-Formatting",
      command: "dotnet",
      args,
      mode: "dotnet-build",
      cwd: config.paths.backend.root,
      totalEstimatedSteps: 24,
    });
    if (!res.ok && opts?.check) process.exit(res.exitCode || 1);
  }
}
