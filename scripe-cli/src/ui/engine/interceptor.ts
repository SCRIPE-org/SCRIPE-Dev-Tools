/**
 * SCRIPE CLI — Universal Command Telemetry Stream Interceptor (UTSI)
 *
 * Intercepts raw child-process stdout/stderr streams (MSBuild, dotnet test,
 * EF Core migrations, pnpm Next.js Turbopack) and translates them in real-time
 * into active theme-styled progress bars, animated step trees, and diagnostic boxes.
 */

import { spawn, type ChildProcess } from "child_process";
import readline from "readline";
import { getActiveTheme } from "../index.js";
import { createStepTree, type StepTree } from "./step-manager.js";
import { renderProgressBar } from "./progress-bar.js";
import { renderDiagnosticBox } from "./diagnostic-box.js";
import type { DiagnosticOptions } from "../types.js";
import { buildFramedCardString } from "./cards.js";
import { stripAnsi, getTerminalWidth } from "./terminal.js";

export type TelemetryMode =
  | "dotnet-build"
  | "dotnet-ef"
  | "dotnet-test"
  | "pnpm-build"
  | "pnpm-next"
  | "generic";

export type TelemetryEvent =
  | { type: "project-compiled"; target: string; outputPath?: string; duration?: string }
  | { type: "phase"; label: string }
  | { type: "error"; file?: string; lineNumber?: number; columnNumber?: number; code?: string; message: string }
  | { type: "warning"; file?: string; lineNumber?: number; columnNumber?: number; code?: string; message?: string }
  | { type: "summary"; elapsed?: string; projectsCount?: number }
  | { type: "test-suite"; suiteName: string; passed: number; failed: number; skipped?: number; total: number; duration?: string }
  | { type: "migration-applying"; migrationName: string }
  | { type: "already-up-to-date" }
  | { type: "route-compiled"; route: string; duration?: string; modules?: number }
  | { type: "generic"; text: string };

/**
 * Filter out compiler noise lines (banners, copyrights, MSBuild versions)
 */
export function stripCompilerNoise(rawLine: string): boolean {
  const line = stripAnsi(rawLine).trim();
  if (!line) return true;

  if (/^Microsoft\s*\(R\)\s*Build Engine/i.test(line)) return true;
  if (/^Copyright\s*\(C\)\s*Microsoft Corporation/i.test(line)) return true;
  if (/^MSBuild version/i.test(line)) return true;
  if (/^Restore complete \(\d+(\.\d+)?s\)/i.test(line)) return false; // meaningful
  if (/^Restore took/i.test(line)) return true;
  if (/^Build succeeded\./i.test(line)) return true;
  if (/^Ready in \d+/i.test(line)) return true;

  return false;
}

/**
 * Parse MSBuild / dotnet build output lines
 */
export function parseDotnetBuildLine(rawLine: string): TelemetryEvent | null {
  const line = stripAnsi(rawLine).trim();
  if (!line) return null;

  // 1. Determining projects to restore
  if (/Determining projects to restore/i.test(line)) {
    return { type: "phase", label: "Restoring dependencies and project references" };
  }
  if (/All projects are up-to-date for restore/i.test(line)) {
    return { type: "phase", label: "Restore verified (all projects up to date)" };
  }

  // 2. Project compilation output: `Identity.Domain -> ...\Identity.Domain.dll`
  const compiledMatch = line.match(/^([A-Za-z0-9_.]+)\s*->\s*(.+)$/);
  if (compiledMatch) {
    const rawTarget = compiledMatch[1].trim();
    // Clean target name: e.g. "Scripe.Module.Identity.Domain" or "Identity.Domain"
    const target = rawTarget.replace(/^Scripe\.Module\./, "");
    const outputPath = compiledMatch[2].trim();
    return { type: "project-compiled", target, outputPath };
  }

  // 3. Error line: `path/file.cs(42,15): error CS0103: The name 'foo' does not exist...`
  const errorMatch = line.match(/^([^(]+)\((\d+),(\d+)\):\s*error\s*([A-Za-z0-9]+):\s*(.+)$/);
  if (errorMatch) {
    return {
      type: "error",
      file: errorMatch[1].trim(),
      lineNumber: parseInt(errorMatch[2], 10),
      columnNumber: parseInt(errorMatch[3], 10),
      code: errorMatch[4].trim(),
      message: errorMatch[5].trim(),
    };
  }

  // Generic error fallback: `error MSB1234: ...`
  const genericErrorMatch = line.match(/error\s*([A-Za-z0-9]+):\s*(.+)$/i);
  if (genericErrorMatch) {
    return {
      type: "error",
      code: genericErrorMatch[1].trim(),
      message: genericErrorMatch[2].trim(),
    };
  }

  // 4. Warning line: `path/file.cs(12,8): warning CS8618: ...`
  const warnMatch = line.match(/^([^(]+)\((\d+),(\d+)\):\s*warning\s*([A-Za-z0-9]+):\s*(.+)$/);
  if (warnMatch) {
    return {
      type: "warning",
      file: warnMatch[1].trim(),
      lineNumber: parseInt(warnMatch[2], 10),
      columnNumber: parseInt(warnMatch[3], 10),
      code: warnMatch[4].trim(),
      message: warnMatch[5].trim(),
    };
  }

  // 5. Time Elapsed: `Time Elapsed 00:00:03.42`
  const elapsedMatch = line.match(/Time Elapsed\s*([0-9:]+(\.\d+)?)/i);
  if (elapsedMatch) {
    const rawTime = elapsedMatch[1];
    const parts = rawTime.split(":");
    let secs = 0;
    if (parts.length === 3) {
      secs = parseInt(parts[0], 10) * 3600 + parseInt(parts[1], 10) * 60 + parseFloat(parts[2]);
    } else {
      secs = parseFloat(rawTime);
    }
    return { type: "summary", elapsed: `${secs.toFixed(2)}s` };
  }

  return null;
}

/**
 * Parse dotnet test output lines
 */
export function parseDotnetTestLine(rawLine: string): TelemetryEvent | null {
  const line = stripAnsi(rawLine).trim();
  if (!line) return null;

  // Matches: `Passed! - Failed: 0, Passed: 42, Skipped: 0, Total: 42, Duration: 1 s - Scripe.Module.Identity.Tests.dll (net10.0)`
  const match = line.match(
    /^(Passed!|Failed!)\s*-\s*Failed:\s*(\d+),\s*Passed:\s*(\d+),\s*Skipped:\s*(\d+),\s*Total:\s*(\d+),\s*Duration:\s*([^-\n]+)\s*-\s*(.+)$/i
  );

  if (match) {
    const passed = parseInt(match[3], 10);
    const failed = parseInt(match[2], 10);
    const skipped = parseInt(match[4], 10);
    const total = parseInt(match[5], 10);
    const duration = match[6].trim();
    const suiteName = match[7].trim();

    return {
      type: "test-suite",
      suiteName,
      passed,
      failed,
      skipped,
      total,
      duration,
    };
  }

  return null;
}

/**
 * Parse dotnet ef migrations output lines
 */
export function parseDotnetEfLine(rawLine: string): TelemetryEvent | null {
  const line = stripAnsi(rawLine).trim();
  if (!line) return null;

  // `Applying migration '20261017_AddVenueBookingConstraints'.`
  const applyMatch = line.match(/Applying migration ['"]?([^'".\s]+)['"]?/i);
  if (applyMatch) {
    return { type: "migration-applying", migrationName: applyMatch[1].trim() };
  }

  // `No migrations were applied. The database is already up to date.`
  if (/already up to date/i.test(line)) {
    return { type: "already-up-to-date" };
  }

  return null;
}

/**
 * Parse Next.js / frontend build output lines
 */
export function parseNextBuildLine(rawLine: string): TelemetryEvent | null {
  const line = stripAnsi(rawLine).trim();
  if (!line) return null;

  if (/checking validity of types/i.test(line)) {
    return { type: "phase", label: "Checking validity of types & ESLint compliance" };
  }

  if (/creating an optimized production build/i.test(line)) {
    return { type: "phase", label: "Optimizing production build with Turbopack" };
  }

  if (/generating static pages/i.test(line) || /collecting page data/i.test(line)) {
    return { type: "phase", label: "Collecting page data & generating static routes" };
  }

  // Route compilation: `✓ Compiled /admin/venues in 420ms (1240 modules)`
  const routeMatch = line.match(/^[✓✔]\s*Compiled\s+([^\s]+)\s+in\s+([^\s]+)(?:\s+\((\d+)\s+modules\))?/i);
  if (routeMatch) {
    return {
      type: "route-compiled",
      route: routeMatch[1].trim(),
      duration: routeMatch[2].trim(),
      modules: routeMatch[3] ? parseInt(routeMatch[3], 10) : undefined,
    };
  }

  return null;
}

/**
 * Filter and route telemetry line by mode
 */
export function filterTelemetryLine(rawLine: string, mode: TelemetryMode): TelemetryEvent | null {
  if (stripCompilerNoise(rawLine)) return null;

  switch (mode) {
    case "dotnet-build":
      return parseDotnetBuildLine(rawLine);
    case "dotnet-test":
      return parseDotnetTestLine(rawLine) || parseDotnetBuildLine(rawLine);
    case "dotnet-ef":
      return parseDotnetEfLine(rawLine) || parseDotnetBuildLine(rawLine);
    case "pnpm-build":
    case "pnpm-next":
      return parseNextBuildLine(rawLine);
    case "generic":
    default:
      return { type: "generic", text: rawLine.trim() };
  }
}

export interface TelemetryExecutionOptions {
  title: string;
  command: string;
  args: string[];
  mode?: TelemetryMode;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  silentRaw?: boolean;
  totalEstimatedSteps?: number;
  onEvent?: (event: TelemetryEvent) => void;
}

export interface TelemetryExecutionResult {
  ok: boolean;
  exitCode: number;
  durationMs: number;
  stdout: string;
  stderr: string;
  events: TelemetryEvent[];
  errors: DiagnosticOptions[];
}

/**
 * Executes a child process while intercepting telemetry in real-time,
 * suppressing raw noisy compiler lines and rendering beautiful theme progress.
 */
export async function executeWithTelemetry(
  options: TelemetryExecutionOptions
): Promise<TelemetryExecutionResult> {
  const theme = getActiveTheme();
  const mode = options.mode || "generic";
  const silentRaw = options.silentRaw ?? true;
  const start = Date.now();

  const stepTree = createStepTree(options.title);
  const events: TelemetryEvent[] = [];
  const errors: DiagnosticOptions[] = [];
  let stdoutAccum = "";
  let stderrAccum = "";

  const termWidth = Math.min(getTerminalWidth(80, 60, 92), 92);
  const isTTY = Boolean(process.stdout.isTTY);

  let currentProjectCount = 0;
  const totalEstimated = options.totalEstimatedSteps || 17;

  return new Promise<TelemetryExecutionResult>((resolve, reject) => {
    let child: ChildProcess;
    try {
      child = spawn(options.command, options.args, {
        cwd: options.cwd || process.cwd(),
        env: { ...process.env, ...options.env },
        stdio: ["ignore", "pipe", "pipe"],
        shell: false,
      });
    } catch (err) {
      return reject(err);
    }

    const rlOut = readline.createInterface({ input: child.stdout! });
    const rlErr = readline.createInterface({ input: child.stderr! });

    rlOut.on("line", (raw) => {
      stdoutAccum += raw + "\n";
      const event = filterTelemetryLine(raw, mode);

      if (event) {
        events.push(event);
        options.onEvent?.(event);

        switch (event.type) {
          case "project-compiled": {
            currentProjectCount++;
            const pct = Math.min(99, Math.round((currentProjectCount / totalEstimated) * 100));
            stepTree.addStep(
              `Compiled: ${theme.colors.highlight(event.target)}`,
              "success"
            );

            if (isTTY) {
              const bar = renderProgressBar(pct, {
                width: 26,
                label: `Compiled ${currentProjectCount}/${totalEstimated} • [${event.target}]`,
              });
              process.stdout.write(`\r  ${bar}`);
            }
            break;
          }

          case "phase": {
            stepTree.addStep(event.label, "info");
            break;
          }

          case "migration-applying": {
            stepTree.addStep(
              `Applying migration: ${theme.colors.highlight(event.migrationName)}`,
              "pending"
            );
            break;
          }

          case "already-up-to-date": {
            stepTree.addStep("Database schema is already up to date", "success");
            break;
          }

          case "test-suite": {
            const status = event.failed === 0 ? "success" : "error";
            const detail = `${event.passed} passed, ${event.failed} failed (${event.duration || ""})`;
            stepTree.addStep(`Suite: ${event.suiteName}`, status, detail);
            break;
          }

          case "route-compiled": {
            stepTree.addStep(
              `Route: ${event.route}`,
              "success",
              event.duration
            );
            break;
          }

          case "error": {
            errors.push({
              title: `Compilation Error (${event.code || "ERR"})`,
              location: event.file ? `${event.file}:${event.lineNumber}:${event.columnNumber}` : undefined,
              offense: event.message,
              suggestion: "Inspect the referenced file and fix the compilation diagnostic.",
            });
            break;
          }

          default:
            break;
        }
      } else if (!silentRaw && isTTY) {
        // Fallback for non-suppressed lines
        process.stdout.write(`  ${raw}\n`);
      }
    });

    rlErr.on("line", (raw) => {
      stderrAccum += raw + "\n";
      const line = stripAnsi(raw).trim();
      if (!line) return;

      // Check if it's an actionable error
      const errorEvent = parseDotnetBuildLine(raw);
      if (errorEvent && errorEvent.type === "error") {
        errors.push({
          title: `Build Failure (${errorEvent.code || "ERR"})`,
          location: errorEvent.file ? `${errorEvent.file}:${errorEvent.lineNumber}` : undefined,
          offense: errorEvent.message,
          suggestion: "Fix the syntax or type violation.",
        });
      }
    });

    child.on("close", (exitCode) => {
      const durationMs = Date.now() - start;
      const ok = exitCode === 0;

      // Clear the in-place progress bar line
      if (isTTY) {
        process.stdout.write("\r" + " ".repeat(termWidth) + "\r");
      }

      // Render the final step tree
      console.log();
      stepTree.render();

      // Render diagnostic boxes if there are any errors
      for (const diag of errors) {
        renderDiagnosticBox(diag);
      }

      // Final framed summary card
      const summaryRows = [
        `Command:  ${theme.colors.highlight(`${options.command} ${options.args.slice(0, 3).join(" ")}...`)}`,
        `Duration: ${theme.colors.highlight(`${(durationMs / 1000).toFixed(2)}s`)}`,
        `Status:   ${ok ? theme.colors.success("100% HEALTHY • SUCCESS") : theme.colors.error("EXECUTION FAILED")}`,
      ];

      if (errors.length > 0) {
        summaryRows.push(`Errors:   ${theme.colors.error(String(errors.length))}`);
      }

      console.log(buildFramedCardString(`${options.title} Summary`, summaryRows, theme));
      console.log();

      resolve({
        ok,
        exitCode: exitCode ?? 1,
        durationMs,
        stdout: stdoutAccum,
        stderr: stderrAccum,
        events,
        errors,
      });
    });

    child.on("error", (err) => {
      reject(err);
    });
  });
}
