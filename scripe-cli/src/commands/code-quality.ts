/**
 * scripe lint / scripe format — Code quality & formatting commands
 * Powered by SCRIPE UI Theme Engine with live progress bar and audit scorecard.
 * Includes Next-Gen Toolchain Engine:
 * - Frontend: High-speed Rust-based oxlint (OXC) + ESLint
 * - Backend: Sub-second CSharpier formatting + Roslynator 500+ rules static analysis
 */

import chalk from "chalk";
import { loadConfig } from "../config/scripe-config.js";
import * as print from "../utils/printer.js";
import { executeWithTelemetry } from "../ui/index.js";
import { getActiveTheme } from "../ui/index.js";
import { buildFramedCardString } from "../ui/engine/cards.js";

export async function lintCommand(
  target?: "frontend" | "backend" | "docs",
  opts?: { fix?: boolean; dryRun?: boolean; oxc?: boolean; roslynator?: boolean }
): Promise<void> {
  const config = loadConfig();
  const theme = getActiveTheme();

  if (opts?.dryRun) {
    const feCmd = opts?.oxc
      ? "pnpm exec oxlint --quiet"
      : "pnpm exec oxlint --quiet && pnpm eslint src/" + (opts?.fix ? " --fix" : "");
    const beCmd = opts?.roslynator
      ? `dotnet roslynator analyze "${config.paths.backend.solutionFile}" --severity-level warning`
      : `dotnet format "${config.paths.backend.solutionFile}"` + (opts?.fix ? "" : " --verify-no-changes");

    const dryRunLines: string[] = [
      `${theme.colors.muted("Target Scope :")} ${theme.colors.highlight((target || "all").toUpperCase())}`,
      `${theme.colors.muted("Frontend     :")} ${theme.colors.text(feCmd)}`,
      `${theme.colors.muted("Docs Portal  :")} ${theme.colors.text("pnpm eslint ." + (opts?.fix ? " --fix" : ""))}`,
      `${theme.colors.muted("Backend      :")} ${theme.colors.text(beCmd)}`,
      "",
      `${theme.colors.accent(theme.glyphs.diamond)} ${theme.colors.muted("Dry-run preview mode. No linting processes launched.")}`,
    ];
    console.log();
    console.log(buildFramedCardString("LINT CODE QUALITY DRY-RUN PREVIEW", dryRunLines, theme));
    console.log();
    return;
  }

  // Frontend Linting (OXC / ESLint)
  if (!target || target === "frontend") {
    // If oxc explicitly requested or run as pre-check
    const oxcRes = await executeWithTelemetry({
      title: "Frontend OXC Static Analysis (High-Speed Rust Engine)",
      command: "pnpm",
      args: ["exec", "oxlint", "--quiet"],
      mode: "generic",
      cwd: config.paths.frontend.root,
      totalEstimatedSteps: 5,
    });

    if (opts?.oxc) {
      if (!oxcRes.ok) process.exit(oxcRes.exitCode || 1);
    } else {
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

  // Backend C# Linting (Roslynator / dotnet format)
  if (!target || target === "backend") {
    if (opts?.roslynator) {
      const res = await executeWithTelemetry({
        title: "Backend Roslynator 500+ Static Analysis Rules",
        command: "dotnet",
        args: ["roslynator", "analyze", config.paths.backend.solutionFile, "--severity-level", "warning"],
        mode: "dotnet-build",
        cwd: config.paths.backend.root,
        totalEstimatedSteps: 24,
      });
      if (!res.ok) process.exit(res.exitCode || 1);
    } else {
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
}

export async function formatCommand(
  target?: "frontend" | "backend" | "docs",
  opts?: { check?: boolean; dryRun?: boolean; csharpier?: boolean }
): Promise<void> {
  const config = loadConfig();
  const theme = getActiveTheme();

  if (opts?.dryRun) {
    const beCmd = opts?.csharpier
      ? (opts?.check ? "dotnet csharpier check ." : "dotnet csharpier format .")
      : ("dotnet format " + (opts?.check ? "--verify-no-changes" : ""));

    const dryRunLines: string[] = [
      `${theme.colors.muted("Target Scope :")} ${theme.colors.highlight((target || "all").toUpperCase())}`,
      `${theme.colors.muted("Frontend     :")} ${theme.colors.text("pnpm exec prettier " + (opts?.check ? "--check ." : "--write ."))}`,
      `${theme.colors.muted("Docs Portal  :")} ${theme.colors.text("pnpm exec prettier " + (opts?.check ? "--check ." : "--write ."))}`,
      `${theme.colors.muted("Backend      :")} ${theme.colors.text(beCmd)}`,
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

  // Backend .NET Formatting (CSharpier / dotnet format)
  if (!target || target === "backend") {
    if (opts?.csharpier) {
      const csharpierArgs = opts?.check ? ["csharpier", "check", "."] : ["csharpier", "format", "."];
      const res = await executeWithTelemetry({
        title: opts?.check ? "Backend CSharpier Format Verification" : "Backend CSharpier Deterministic Formatting",
        command: "dotnet",
        args: csharpierArgs,
        mode: "dotnet-build",
        cwd: config.paths.backend.root,
        totalEstimatedSteps: 15,
      });
      if (!res.ok && opts?.check) process.exit(res.exitCode || 1);
    } else {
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
}
