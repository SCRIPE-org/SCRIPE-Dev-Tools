/**
 * scripe clean — Clean build artifacts, node_modules, and Docker caches
 * Powered by SCRIPE UI Theme Engine with live progress bar and audit scorecard.
 */

import chalk from "chalk";
import { loadConfig } from "../config/scripe-config.js";
import { existsSync, rmSync, readdirSync } from "fs";
import { join } from "path";
import * as print from "../utils/printer.js";
import { dirSize } from "../utils/scanner.js";
import { run } from "../utils/runner.js";
import { getActiveTheme } from "../ui/index.js";
import { renderProgressBar } from "../ui/engine/progress-bar.js";
import { getTerminalWidth, stripAnsi } from "../ui/engine/terminal.js";
import { renderScorecard } from "../ui/engine/scorecard.js";
import { buildFramedCardString, buildCompletionRibbonString } from "../ui/engine/cards.js";

interface CleanTarget {
  category: "backend" | "frontend" | "docs" | "cli" | "docker";
  label: string;
  path: string;
  exists: boolean;
  size: number;
}

export async function cleanCommand(
  target?: "backend" | "frontend" | "docs" | "docker",
  opts?: { deep?: boolean; dryRun?: boolean; showSummary?: boolean }
): Promise<void> {
  const config = loadConfig();
  const theme = getActiveTheme();
  const startTime = Date.now();
  const targets: CleanTarget[] = [];

  const shouldClean = (t?: string) => !target || target === t;

  // Backend: bin/ + obj/ directories
  if (shouldClean("backend")) {
    const walk = (dir: string) => {
      if (!existsSync(dir)) return;
      try {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
          if (!entry.isDirectory()) continue;
          const full = join(dir, entry.name);
          if (entry.name === "bin" || entry.name === "obj") {
            const size = dirSize(full);
            targets.push({
              category: "backend",
              label: `Backend ${entry.name}/ (${dir.split(/[/\\\\]/).pop()})`,
              path: full,
              exists: true,
              size,
            });
          } else if (!entry.name.startsWith(".") && entry.name !== "node_modules") {
            walk(full);
          }
        }
      } catch {
        /* ignore unreadable dirs */
      }
    };
    walk(config.paths.backend.root);
  }

  // Frontend: .next/ + .cache/
  if (shouldClean("frontend")) {
    const nextDir = join(config.paths.frontend.root, ".next");
    if (existsSync(nextDir)) {
      targets.push({
        category: "frontend",
        label: "Frontend Next.js Build (.next/)",
        path: nextDir,
        exists: true,
        size: dirSize(nextDir),
      });
    }

    const cacheDir = join(config.paths.frontend.root, "node_modules", ".cache");
    if (existsSync(cacheDir)) {
      targets.push({
        category: "frontend",
        label: "Frontend Build Cache (.cache/)",
        path: cacheDir,
        exists: true,
        size: dirSize(cacheDir),
      });
    }

    // Deep: also clean node_modules
    if (opts?.deep) {
      const nmDir = join(config.paths.frontend.root, "node_modules");
      if (existsSync(nmDir)) {
        targets.push({
          category: "frontend",
          label: "Frontend Node Modules (node_modules/)",
          path: nmDir,
          exists: true,
          size: dirSize(nmDir),
        });
      }
    }
  }
 
  // Docs: .next/ + .cache/
  if (shouldClean("docs")) {
    const nextDir = join(config.paths.docs.root, ".next");
    if (existsSync(nextDir)) {
      targets.push({
        category: "docs",
        label: "Docs Portal Next.js Build (.next/)",
        path: nextDir,
        exists: true,
        size: dirSize(nextDir),
      });
    }

    const cacheDir = join(config.paths.docs.root, "node_modules", ".cache");
    if (existsSync(cacheDir)) {
      targets.push({
        category: "docs",
        label: "Docs Portal Build Cache (.cache/)",
        path: cacheDir,
        exists: true,
        size: dirSize(cacheDir),
      });
    }

    // Deep: also clean node_modules
    if (opts?.deep) {
      const nmDir = join(config.paths.docs.root, "node_modules");
      if (existsSync(nmDir)) {
        targets.push({
          category: "docs",
          label: "Docs Portal Node Modules (node_modules/)",
          path: nmDir,
          exists: true,
          size: dirSize(nmDir),
        });
      }
    }
  }

  // Calculate totals
  const totalSize = targets.reduce((sum, t) => sum + t.size, 0);

  if (targets.length === 0 && !shouldClean("docker")) {
    console.log(
      buildCompletionRibbonString(
        "Workspace is clean",
        "Zero residual build artifacts or cache directories found",
        theme
      )
    );
    return;
  }

  // ── Dry Run Preview ──
  if (opts?.dryRun) {
    const backendItems = targets.filter((t) => t.category === "backend");
    const frontendItems = targets.filter((t) => t.category === "frontend");
    const docsItems = targets.filter((t) => t.category === "docs");
    const backendBytes = backendItems.reduce((acc, t) => acc + t.size, 0);
    const frontendBytes = frontendItems.reduce((acc, t) => acc + t.size, 0);
    const docsBytes = docsItems.reduce((acc, t) => acc + t.size, 0);

    const previewLines: string[] = [
      `${theme.colors.muted("Target Scope       :")} ${theme.colors.highlight((target || "all").toUpperCase())}`,
      `${theme.colors.muted("Backend Artifacts  :")} ${theme.colors.text(`${backendItems.length} directories`)} ${theme.colors.muted(`(${print.formatBytes(backendBytes)})`)}`,
      `${theme.colors.muted("Frontend Artifacts :")} ${theme.colors.text(`${frontendItems.length} directories`)} ${theme.colors.muted(`(${print.formatBytes(frontendBytes)})`)}`,
      `${theme.colors.muted("Docs Artifacts     :")} ${theme.colors.text(`${docsItems.length} directories`)} ${theme.colors.muted(`(${print.formatBytes(docsBytes)})`)}`,
      `${theme.colors.muted("Docker Clean       :")} ${theme.colors.text(shouldClean("docker") ? "Enabled (system prune)" : "Skipped")}`,
      `${theme.colors.muted("Total Recoverable  :")} ${theme.colors.primary(print.formatBytes(totalSize))}`,
      "",
      `${theme.colors.accent(theme.glyphs.diamond)} ${theme.colors.muted("Dry-run preview mode active. Zero files were deleted.")}`,
      `${theme.colors.muted("  Run `scripe clean` without --dry-run to reclaim disk space.")}`,
    ];

    console.log();
    console.log(
      buildFramedCardString("CLEAN OPERATION DRY-RUN PREVIEW", previewLines, theme)
    );
    console.log();
    return;
  }

  // ── Live Execution with Themed Progress Bar ──
  const termWidth = Math.min(getTerminalWidth(80, 60, 100), 100);
  console.log();
  console.log(
    `  ${theme.colors.primary(theme.glyphs.diamond)} ${theme.colors.highlight("PURGING BUILD ARTIFACTS & SYSTEM CACHES")}`
  );
  console.log(
    `  ${theme.colors.muted(`Total targets identified: ${targets.length} directories • ${print.formatBytes(totalSize)}`)}`
  );
  console.log();

  let cleanedCount = 0;
  let skippedCount = 0;
  let freedBytes = 0;
  let lastLen = 0;

  for (let i = 0; i < targets.length; i++) {
    const t = targets[i];
    const percent = Math.min(99, Math.round(((i + 1) / targets.length) * 100));
    const bar = renderProgressBar(percent, { theme, width: 22, showPercent: true });

    // In-place live progress update
    const statusText = `[${i + 1}/${targets.length}] ${t.label} • ${print.formatBytes(freedBytes)} freed`;
    const line = `  ${theme.colors.primary(theme.glyphs.diamond)} ${bar} ${theme.colors.muted(statusText)}`;
    const visLen = stripAnsi(line).length;
    const clampedLine =
      visLen > termWidth - 1 ? line.slice(0, termWidth - 4) + "..." : line;
    const clearSpaces = " ".repeat(Math.max(0, lastLen - stripAnsi(clampedLine).length));

    process.stdout.write(`\r${clampedLine}${clearSpaces}`);
    lastLen = stripAnsi(clampedLine).length;

    try {
      rmSync(t.path, { recursive: true, force: true });
      cleanedCount++;
      freedBytes += t.size;
    } catch {
      skippedCount++;
    }
  }

  // Docker Prune
  let dockerPruned = false;
  if (shouldClean("docker")) {
    const bar = renderProgressBar(100, { theme, width: 22, showPercent: true });
    const line = `  ${theme.colors.primary(theme.glyphs.diamond)} ${bar} ${theme.colors.accent("Pruning Docker system resources...")}`;
    process.stdout.write(`\r${line}${" ".repeat(Math.max(0, lastLen - stripAnsi(line).length))}`);
    try {
      run("docker system prune -f", { cwd: config.rootDir, stdio: "pipe" });
      dockerPruned = true;
    } catch {
      /* docker might not be running */
    }
  }

  // Clear the in-place line cleanly
  process.stdout.write(`\r${" ".repeat(termWidth - 1)}\r`);

  // ── Render Themed Executive Audit Scorecard ──
  const durationMs = Date.now() - startTime;
  const status = skippedCount > 0 ? "warn" : "success";

  const notes: string[] = [
    `Cleaned: ${cleanedCount} directory targets removed cleanly`,
    `Disk Space Recovered: ${print.formatBytes(freedBytes)}`,
  ];
  if (dockerPruned) {
    notes.push("Docker: System cache, stopped containers & dangling images purged");
  }
  if (skippedCount > 0) {
    notes.push(`Notice: ${skippedCount} file(s) skipped due to active OS file locks`);
  }

  renderScorecard(
    {
      command: `scripe clean ${target || "all"}${opts?.deep ? " --deep" : ""}`,
      durationMs,
      status,
      errorsCount: 0,
      warningsCount: skippedCount,
      notes,
    },
    theme
  );
}
