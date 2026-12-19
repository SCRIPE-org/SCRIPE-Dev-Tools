/**
 * SCRIPE CLI — Universal Command Telemetry Stream Interceptor (UTSI)
 *
 * Intercepts raw child-process stdout/stderr streams (MSBuild, dotnet test,
 * EF Core migrations, pnpm Vite / docs Turbopack) and translates them in real-time
 * into active theme-styled progress bars, animated step trees, and diagnostic boxes.
 */

import { spawn, type ChildProcess } from "child_process";
import { analyzeViteBuild, asWarning, type BuildReport } from "./vite-diagnostics.js";
import readline from "readline";
import { getActiveTheme } from "../index.js";
import { createStepTree, type StepTree } from "./step-manager.js";
import { renderProgressBar } from "./progress-bar.js";
import { renderDiagnosticBox } from "./diagnostic-box.js";
import { renderWarningBox } from "./warning-box.js";
import { renderScorecard } from "./scorecard.js";
import { extractActionableError } from "./error-extractor.js";
import { resolveDiagnosticFlags } from "../../config/scripe-config.js";
import type { DiagnosticOptions, WarningOptions } from "../types.js";
import { buildFramedCardString } from "./cards.js";
import { stripAnsi, getTerminalWidth } from "./terminal.js";
import { cleanEnv } from "../../utils/runner.js";

const WINDOWS_SHELL_COMMANDS = new Set(["pnpm", "npm", "npx", "yarn", "scripe", "dart", "flutter"]);

export type TelemetryMode =
  | "dotnet-build"
  | "dotnet-run"
  | "dotnet-ef"
  | "dotnet-test"
  | "pnpm-build"
  | "pnpm-next"
  | "package-manager"
  | "quality"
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
  if (/^Application is shutting down/i.test(line)) return true;
  if (/^Content root path:/i.test(line)) return true;
  if (/^Hosting environment:/i.test(line)) return true;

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
 * Parse Vite / docs build output lines
 */
export function parseNextBuildLine(rawLine: string): TelemetryEvent | null {
  const line = stripAnsi(rawLine).trim();
  if (!line) return null;

  if (/^vite v\S+ building/i.test(line)) return { type: "phase", label: line };
  if (/^(transforming|rendering chunks|computing gzip size)/i.test(line)) return { type: "phase", label: line };
  if (/^(?:✓ )?(?:[\d,]+ modules transformed|built in )/i.test(line)) return { type: "phase", label: line };

  if (/checking validity of types/i.test(line)) {
    return { type: "phase", label: "Checking validity of types & ESLint compliance" };
  }

  if (/creating an optimized production build/i.test(line)) {
    return { type: "phase", label: "Optimizing production build with Turbopack" };
  }

  // Detailed static page generation counters: `Generating static pages (42/150)`
  const pagesProgressMatch = line.match(/generating static pages\s*\((\d+)\/(\d+)\)/i);
  if (pagesProgressMatch) {
    return {
      type: "phase",
      label: `Generating static pages (${pagesProgressMatch[1]}/${pagesProgressMatch[2]})`,
    };
  }

  if (/generating static pages/i.test(line) || /collecting page data/i.test(line)) {
    return { type: "phase", label: "Collecting page data & generating static routes" };
  }

  if (/finalizing page optimization/i.test(line)) {
    return { type: "phase", label: "Finalizing page optimization & bundles" };
  }

  if (/collecting build traces/i.test(line)) {
    return { type: "phase", label: "Collecting build traces & telemetry" };
  }

  if (/compiled successfully/i.test(line)) {
    return { type: "phase", label: "Compilation succeeded (Turbopack)" };
  }

  // Route compilation: `✓ Compiled /admin/venues in 420ms (1240 modules)` or `Compiled /admin/venues in 420ms`
  const routeMatch = line.match(/^(?:[✓✔]\s*)?Compiled\s+([^\s]+)\s+in\s+([^\s]+)(?:\s+\((\d+)\s+modules\))?/i);
  if (routeMatch) {
    return {
      type: "route-compiled",
      route: routeMatch[1].trim(),
      duration: routeMatch[2].trim(),
      modules: routeMatch[3] ? parseInt(routeMatch[3], 10) : undefined,
    };
  }

  // Route rows from Next.js summary: `├ ○ /admin/venues`, `│ ƒ /api/users`, `┌ ● /`
  const routeRowMatch = line.match(/^[┌├└│]\s*[○●λƒ]\s*([^\s]+)/);
  if (routeRowMatch) {
    return {
      type: "route-compiled",
      route: routeRowMatch[1].trim(),
    };
  }

  // Error lines
  if (/^Failed to compile/i.test(line) || /^Type error:/i.test(line)) {
    return {
      type: "error",
      message: line,
    };
  }

  // Warning lines
  if (/^Warning:/i.test(line) || /^warn\s*-\s*/i.test(line)) {
    return {
      type: "warning",
      message: line,
    };
  }

  return null;
}

/**
 * Parse dotnet run / seeder / runtime output lines
 */
export function parseDotnetRunLine(rawLine: string): TelemetryEvent | null {
  const line = stripAnsi(rawLine).trim();
  if (!line) return null;

  // EF Core drop / create
  const dropMatch = line.match(/(?:Dropping database|Successfully dropped database)\s*['"]?([^'".\s]+)?/i);
  if (dropMatch) {
    return { type: "phase", label: dropMatch[0] };
  }

  // Seeder patterns
  const seedModuleMatch = line.match(/(?:(?:\[[0-9:]+\s+(?:INF|INFO)\]\s+)?Seeding\s+module:?\s*([A-Za-z0-9_.]+))/i);
  if (seedModuleMatch) {
    return { type: "phase", label: `Seeding module: ${seedModuleMatch[1]}` };
  }

  const seededMatch = line.match(/(?:(?:\[[0-9:]+\s+(?:INF|INFO)\]\s+)?Seeded\s+([A-Za-z0-9_.]+)(?:\s+successfully)?)/i);
  if (seededMatch) {
    return { type: "project-compiled", target: `${seededMatch[1]} (Seeded)` };
  }

  if (/Starting database seeding/i.test(line)) {
    return { type: "phase", label: "Initializing database seeding pipeline" };
  }

  if (/Database seeding complete|All seeders finished|Seeding finished/i.test(line)) {
    return { type: "phase", label: "Database seeding completed successfully" };
  }

  return parseDotnetBuildLine(rawLine);
}

/**
 * Parse package manager (pnpm, npm, dotnet add) output lines
 */
export function parsePackageLine(rawLine: string): TelemetryEvent | null {
  const line = stripAnsi(rawLine).trim();
  if (!line) return null;

  if (/Packages:\s*\+\d+/i.test(line)) {
    return { type: "phase", label: line };
  }
  if (/Progress:\s*resolved/i.test(line)) {
    return { type: "phase", label: line };
  }
  if (/info\s*:\s*Package\s+['"]?([^'"]+)['"]?\s+is compatible/i.test(line)) {
    const pkg = line.match(/Package\s+['"]?([^'"]+)['"]?\s+is compatible/i)?.[1];
    return { type: "phase", label: `Package verified: ${pkg}` };
  }
  if (/info\s*:\s*Reference\s+['"]?([^'"]+)['"]?\s+added/i.test(line)) {
    const pkg = line.match(/Reference\s+['"]?([^'"]+)['"]?\s+added/i)?.[1];
    return { type: "project-compiled", target: `${pkg} (Added)` };
  }

  return null;
}

/**
 * Parse quality toolchain output lines (oxlint, oxfmt, CSharpier, Roslynator, Dart)
 */
export function parseQualityLine(rawLine: string): TelemetryEvent | null {
  const line = stripAnsi(rawLine).trim();
  if (!line) return null;

  // oxlint summary: `Found 813 warnings and 0 errors.`
  const oxlintSummary = line.match(/^Found\s+(\d+)\s+warnings?\s+and\s+(\d+)\s+errors?\.?$/i);
  if (oxlintSummary) {
    const warns = parseInt(oxlintSummary[1], 10);
    const errs = parseInt(oxlintSummary[2], 10);
    if (errs > 0) {
      return { type: "error", code: "OXLINT", message: line };
    }
    if (warns > 0) {
      return { type: "warning", code: "OXLINT", message: line };
    }
    return { type: "phase", label: line };
  }

  // oxfmt check failure summary
  if (/^Format issues found\b/i.test(line)) {
    return { type: "error", code: "OXFMT", message: line };
  }

  // oxlint / oxfmt timing or status summary
  if (
    /^Finished in \d+/i.test(line) ||
    /^All matched files use Prettier code style/i.test(line) ||
    /^Checking formatting\.\.\./i.test(line) ||
    /^(?:Checked|Formatted)\s+\d+\s+files?/i.test(line) ||
    /^No issues found!?$/i.test(line) ||
    /^\d+\s+diagnostics?\s+found/i.test(line) ||
    /^Analyze\s+'/i.test(line) ||
    /^Changed\s+/i.test(line)
  ) {
    return { type: "phase", label: line };
  }

  // oxlint individual diagnostic headers
  const oxlintWarn = line.match(/^!\s+([a-z0-9_-]+\([^)]+\)):\s*(.+)$/i);
  if (oxlintWarn) {
    return { type: "warning", code: oxlintWarn[1], message: oxlintWarn[2] };
  }
  const oxlintErr = line.match(/^[×x]\s+([a-z0-9_-]+\([^)]+\)):\s*(.+)$/i);
  if (oxlintErr) {
    return { type: "error", code: oxlintErr[1], message: oxlintErr[2] };
  }

  // CSharpier unformatted / error diagnostic
  if (/was not formatted/i.test(line) || /^Error\s+/i.test(line)) {
    return { type: "error", code: "CSHARPIER", message: line };
  }

  // Roslynator / MSBuild diagnostic fallback
  return parseDotnetBuildLine(rawLine);
}

/**
 * Filter and route telemetry line by mode
 */
export function filterTelemetryLine(rawLine: string, mode: TelemetryMode): TelemetryEvent | null {
  if (stripCompilerNoise(rawLine)) return null;

  switch (mode) {
    case "dotnet-build":
      return parseDotnetBuildLine(rawLine);
    case "dotnet-run":
      return parseDotnetRunLine(rawLine);
    case "dotnet-test":
      return parseDotnetTestLine(rawLine) || parseDotnetBuildLine(rawLine);
    case "dotnet-ef":
      return parseDotnetEfLine(rawLine) || parseDotnetBuildLine(rawLine);
    case "pnpm-build":
    case "pnpm-next":
      return parseNextBuildLine(rawLine);
    case "package-manager":
      return parsePackageLine(rawLine) || { type: "generic", text: rawLine.trim() };
    case "quality":
      return parseQualityLine(rawLine);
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
  shell?: boolean;
  captureOnly?: boolean;
  silentRaw?: boolean;
  totalEstimatedSteps?: number;
  showErrors?: boolean;
  showWarnings?: boolean;
  showSummary?: boolean;
  verbose?: boolean;
  quiet?: boolean;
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
  buildReport?: BuildReport;
  warnings: WarningOptions[];
}

/**
 * Initial status label by execution mode
 */
export function getInitialTelemetryStatus(mode: TelemetryMode, title: string): string {
  switch (mode) {
    case "pnpm-build":
    case "pnpm-next":
      return "Compiling modules & bundling routes";
    case "dotnet-build":
      return "Compiling .NET solution & project references";
    case "dotnet-test":
      return "Executing test suites & assertions";
    case "dotnet-ef":
      return "Applying database schema migrations";
    case "dotnet-run":
      return "Executing runtime pipeline & database seeding";
    case "package-manager":
      return "Resolving dependencies & packages";
    case "quality":
      return title || "Running code quality checks";
    case "generic":
    default:
      return title || "Executing command...";
  }
}

/**
 * Formats a single responsive live telemetry ticker line:
 * [progress bar] [00:45 elapsed] [●] Compiling modules • 45s elapsed
 * Guarantees zero line wrapping across any terminal width.
 */
export function formatLiveTelemetryLine(
  bar: string,
  elapsedTimer: string,
  pulse: string,
  statusLabel: string,
  elapsedText: string,
  theme: any,
  termWidth: number
): string {
  const indent = "  ";
  const indentLen = 2;
  const barLen = stripAnsi(bar).length;
  const timerLen = stripAnsi(elapsedTimer).length;
  const pulseLen = 3; // `[●]`
  const fixedLen = indentLen + barLen + 1 + timerLen + 1 + pulseLen + 1;

  const remaining = termWidth - fixedLen - 2;
  const suffix = ` • ${elapsedText}`;
  const suffixLen = suffix.length;

  let finalStatus = statusLabel;
  let finalSuffix = "";

  if (remaining >= 35) {
    finalSuffix = suffix;
    const availForStatus = remaining - suffixLen;
    if (finalStatus.length > availForStatus) {
      finalStatus = finalStatus.slice(0, Math.max(5, availForStatus - 3)) + "...";
    }
  } else if (remaining >= 15) {
    if (finalStatus.length > remaining) {
      finalStatus = finalStatus.slice(0, Math.max(5, remaining - 3)) + "...";
    }
  } else {
    finalStatus = finalStatus.slice(0, Math.max(3, remaining));
  }

  const pulseColored = theme.colors.accent(`[${pulse}]`);
  const statusColored = theme.colors.text(finalStatus);
  const suffixColored = finalSuffix ? theme.colors.muted(finalSuffix) : "";

  return `${indent}${bar} ${theme.colors.muted(elapsedTimer)} ${pulseColored} ${statusColored}${suffixColored}`;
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

  const flags = resolveDiagnosticFlags(options);
  const display = !options.captureOnly;
  const isShowErrors = display && flags.showErrors;
  const isShowWarnings = display && flags.showWarnings;
  const isShowSummary = display && flags.showSummary;
  const isVerbose =
    options.verbose === true ||
    process.argv.includes("--verbose") ||
    process.argv.includes("-v");

  const stepTree = createStepTree(options.title);
  const events: TelemetryEvent[] = [];
  const errors: DiagnosticOptions[] = [];
  const warnings: WarningOptions[] = [];
  let stdoutAccum = "";
  let stderrAccum = "";

  const termWidth = Math.min(getTerminalWidth(80, 60, 100), 100);
  const isTTY = display && Boolean(process.stdout.isTTY);
  const buildLines = mode === "pnpm-build" ? [] as string[] : undefined;

  let currentProjectCount = 0;
  let completedItems = 0;
  const totalEstimated = options.totalEstimatedSteps || (mode === "dotnet-build" ? 24 : 100);

  let currentStatus = getInitialTelemetryStatus(mode, options.title);
  let currentPercent = 5;
  let targetPercent = 10;
  let tickCount = 0;
  let lastVisibleLen = 0;
  let isFinished = false;

  const HEARTBEAT_PULSES = ["●", "◉", "○", "◉"];

  const renderActiveTick = () => {
    if (isFinished || !display) return;
    tickCount++;

    const elapsedMs = Date.now() - start;
    const elapsedSec = Math.floor(elapsedMs / 1000);
    const mins = Math.floor(elapsedSec / 60).toString().padStart(2, "0");
    const secs = (elapsedSec % 60).toString().padStart(2, "0");
    const elapsedTimer = `[${mins}:${secs} elapsed]`;
    const elapsedText = `${elapsedSec}s elapsed`;

    // Smooth asymptotic easing towards targetPercent
    if (currentPercent < targetPercent) {
      currentPercent += Math.max(0.2, (targetPercent - currentPercent) * 0.15);
    } else if (currentPercent < 95) {
      currentPercent += 0.05; // ~0.5% advance per second during long tasks
    }
    const displayPercent = Math.min(99, Math.max(1, Math.round(currentPercent)));

    const pulse = HEARTBEAT_PULSES[tickCount % HEARTBEAT_PULSES.length];
    const currentTheme = getActiveTheme();
    const currentTermWidth = Math.min(getTerminalWidth(80, 60, 100), 100);
    const bar = renderProgressBar(displayPercent, {
      width: 22,
      theme: currentTheme,
      showPercent: true,
    });

    if (isTTY) {
      const line = formatLiveTelemetryLine(
        bar,
        elapsedTimer,
        pulse,
        currentStatus,
        elapsedText,
        currentTheme,
        currentTermWidth
      );
      const visibleLen = stripAnsi(line).length;
      const maxPad = Math.max(0, currentTermWidth - visibleLen - 1);
      const neededPad = Math.max(0, lastVisibleLen - visibleLen);
      const clearPad = " ".repeat(Math.min(maxPad, neededPad));
      process.stdout.write(`\r${line}${clearPad}`);
      lastVisibleLen = Math.min(currentTermWidth - 1, Math.max(visibleLen, lastVisibleLen));
    } else if (tickCount === 1 || tickCount % 50 === 0) {
      // Non-TTY / CI heartbeat output on startup (tick 1) and every 5 seconds so logs are never silent
      const nonTtyLine = `  ${bar} ${elapsedTimer} [${pulse}] ${currentStatus} • ${elapsedText}\n`;
      process.stdout.write(nonTtyLine);
    }
  };

  const tickerInterval = setInterval(renderActiveTick, 100);
  if (typeof tickerInterval.unref === "function") {
    tickerInterval.unref();
  }
  // Immediate initial render so terminal is never blank
  renderActiveTick();

  const isWindows = process.platform === "win32";
  const needsShell =
    options.shell ?? (isWindows && WINDOWS_SHELL_COMMANDS.has(options.command.toLowerCase()));

  return new Promise<TelemetryExecutionResult>((resolve, reject) => {
    let resolved = false;
    const finish = (result: TelemetryExecutionResult) => {
      if (resolved) return;
      resolved = true;
      isFinished = true;
      clearInterval(tickerInterval);

      if (isTTY) {
        const clearLen = Math.min(termWidth - 1, Math.max(lastVisibleLen, 10));
        process.stdout.write("\r" + " ".repeat(clearLen) + "\r");
      }
      resolve(result);
    };

    let child: ChildProcess;
    try {
      if (needsShell && options.args && options.args.length > 0) {
        const quotedArgs = options.args.map((a) => (/\s/.test(a) && !a.startsWith('"') ? `"${a}"` : a));
        child = spawn(`${options.command} ${quotedArgs.join(" ")}`, [], {
          cwd: options.cwd || process.cwd(),
          env: { ...cleanEnv(), ...options.env },
          stdio: ["ignore", "pipe", "pipe"],
          shell: true,
        });
      } else {
        child = spawn(options.command, options.args, {
          cwd: options.cwd || process.cwd(),
          env: { ...cleanEnv(), ...options.env },
          stdio: ["ignore", "pipe", "pipe"],
          shell: needsShell,
        });
      }
    } catch (err) {
      isFinished = true;
      clearInterval(tickerInterval);
      return reject(err);
    }

    if (child.stdout) {
      const rlOut = readline.createInterface({ input: child.stdout });
      rlOut.on("line", (raw) => {
        buildLines?.push(raw);
        stdoutAccum += raw + "\n";
        const event = filterTelemetryLine(raw, mode);

        if (event) {
          events.push(event);
          options.onEvent?.(event);

          switch (event.type) {
            case "project-compiled": {
              currentProjectCount++;
              completedItems++;
              targetPercent = Math.min(98, Math.max(15, Math.round((currentProjectCount / totalEstimated) * 100)));
              currentStatus = `Compiled: ${event.target}`;
              stepTree.addStep(
                `Compiled: ${theme.colors.highlight(event.target)}`,
                "success"
              );
              renderActiveTick();
              break;
            }

            case "phase": {
              currentStatus = event.label;
              if (/restor/i.test(event.label)) targetPercent = Math.max(targetPercent, 15);
              else if (/type/i.test(event.label)) targetPercent = Math.max(targetPercent, 25);
              else if (/optimi|turbopack/i.test(event.label)) targetPercent = Math.max(targetPercent, 50);
              else if (/collect|page data/i.test(event.label)) targetPercent = Math.max(targetPercent, 70);
              else if (/generating static/i.test(event.label)) {
                const progressMatch = event.label.match(/\((\d+)\/(\d+)\)/);
                if (progressMatch) {
                  const current = parseInt(progressMatch[1], 10);
                  const total = parseInt(progressMatch[2], 10) || 1;
                  const ratio = Math.min(1, Math.max(0, current / total));
                  targetPercent = Math.max(targetPercent, Math.round(75 + ratio * 19));
                } else {
                  targetPercent = Math.max(targetPercent, 82);
                }
              }
              else if (/finaliz/i.test(event.label)) targetPercent = Math.max(targetPercent, 94);
              stepTree.addStep(event.label, "info");
              renderActiveTick();
              break;
            }

            case "migration-applying": {
              currentStatus = `Applying: ${event.migrationName}`;
              targetPercent = Math.min(95, targetPercent + 10);
              stepTree.addStep(
                `Applying migration: ${theme.colors.highlight(event.migrationName)}`,
                "pending"
              );
              renderActiveTick();
              break;
            }

            case "already-up-to-date": {
              currentStatus = "Database schema is already up to date";
              targetPercent = 100;
              stepTree.addStep("Database schema is already up to date", "success");
              renderActiveTick();
              break;
            }

            case "test-suite": {
              completedItems++;
              currentStatus = `Suite: ${event.suiteName} (${event.passed} passed)`;
              targetPercent = Math.min(95, targetPercent + 8);
              const status = event.failed === 0 ? "success" : "error";
              const detail = `${event.passed} passed, ${event.failed} failed (${event.duration || ""})`;
              stepTree.addStep(`Suite: ${event.suiteName}`, status, detail);
              renderActiveTick();
              break;
            }

            case "route-compiled": {
              completedItems++;
              currentStatus = `Route: ${event.route}`;
              targetPercent = Math.min(95, Math.max(targetPercent, 70 + Math.min(25, completedItems)));
              stepTree.addStep(
                `Route: ${event.route}`,
                "success",
                event.duration
              );
              renderActiveTick();
              break;
            }

            case "error": {
              currentStatus = `Error: ${event.message.slice(0, 40)}`;
              errors.push({
                title: `Compilation Error (${event.code || "ERR"})`,
                location: event.file ? `${event.file}:${event.lineNumber}:${event.columnNumber}` : undefined,
                offense: event.message,
                suggestion: "Inspect the referenced file and fix the compilation diagnostic.",
              });
              renderActiveTick();
              break;
            }

            case "warning": {
              warnings.push({
                title: `Compilation Warning (${event.code || "WARN"})`,
                location: event.file ? `${event.file}:${event.lineNumber}:${event.columnNumber}` : undefined,
                warning: event.message || "Compiler or runtime warning flagged.",
                suggestion: "Inspect the referenced file and address the diagnostic warning.",
              });
              break;
            }

            default:
              break;
          }
        } else if (!silentRaw && isTTY) {
          // Clear active ticker line before printing raw line
          if (lastVisibleLen > 0) {
            process.stdout.write("\r" + " ".repeat(lastVisibleLen) + "\r");
            lastVisibleLen = 0;
          }
          process.stdout.write(`  ${raw}\n`);
        }
      });
    }

    if (child.stderr) {
      const rlErr = readline.createInterface({ input: child.stderr });
      rlErr.on("line", (raw) => {
        buildLines?.push(raw);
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
        } else if (errorEvent && errorEvent.type === "warning") {
          warnings.push({
            title: `Build Warning (${errorEvent.code || "WARN"})`,
            location: errorEvent.file ? `${errorEvent.file}:${errorEvent.lineNumber}` : undefined,
            warning: errorEvent.message || "Build diagnostic warning flagged.",
            suggestion: "Inspect the referenced file and address the diagnostic warning.",
          });
        }
      });
    }

    child.on("close", (exitCode) => {
      const durationMs = Date.now() - start;
      const ok = exitCode === 0;

      isFinished = true;
      clearInterval(tickerInterval);

      // Clear the in-place progress bar line
      if (isTTY) {
        const clearLen = Math.min(termWidth - 1, Math.max(lastVisibleLen, 10));
        process.stdout.write("\r" + " ".repeat(clearLen) + "\r");
      }

      const buildReport = buildLines ? analyzeViteBuild(buildLines) : undefined;
      for (const finding of buildReport?.warnings ?? []) {
        if (warnings.some(w => w.warning === finding.message)) continue;
        const event: TelemetryEvent = { type: "warning", code: finding.code, message: finding.message };
        events.push(event);
        options.onEvent?.(event);
        warnings.push(asWarning(finding, isVerbose));
      }

      // Render the final step tree
      if (display) console.log();
      if (display) console.log(stepTree.render());

      // If execution failed but no specific compiler/build errors were parsed, extract actionable error from outputs
      if (!ok && errors.length === 0) {
        const extracted = extractActionableError(stderrAccum, stdoutAccum, {
          command: `${options.command} ${options.args.join(" ")}`,
          projectPath: options.cwd,
        });
        errors.push({
          title: `Execution Failed: ${options.title}`,
          location: extracted.location || options.cwd,
          offense: extracted.offense,
          suggestion: extracted.suggestion,
          codeSnippet: isShowErrors ? extracted.rawSnippet : undefined,
        });
      }

      // If showErrors or verbose is on, ensure every diagnostic box includes the codeSnippet trace
      if (isShowErrors) {
        for (const diag of errors) {
          if (!diag.codeSnippet) {
            const extracted = extractActionableError(stderrAccum, stdoutAccum);
            if (extracted.rawSnippet) {
              diag.codeSnippet = extracted.rawSnippet;
            }
          }
        }
      }

      // 1. Render diagnostic boxes if errors exist and showErrors is enabled
      if (isShowErrors && errors.length > 0) {
        for (const diag of errors) {
          renderDiagnosticBox(diag);
        }
      }

      // 2. Render warning boxes if warnings exist and showWarnings is enabled
      if (isShowWarnings && warnings.length > 0) {
        for (const w of warnings) {
          renderWarningBox(w);
        }
      }

      // 3. Post-execution audit scorecard (Executive Summary)
      if (isShowSummary) {
        renderScorecard({
          command: `${options.command} ${options.args.slice(0, 4).join(" ")}`,
          durationMs,
          status: ok ? (warnings.length > 0 ? "warn" : "success") : "error",
          errorsCount: errors.length,
          warningsCount: warnings.length,
          notes: !ok && !isVerbose
            ? ["Detailed diagnostic callstacks were surfaced above. Run with --no-errors to suppress."]
            : undefined,
        });
      } else if (display && !flags.quiet) {
        // Minimal framed summary card fallback if --no-summary is explicitly set
        const summaryRows = [
          `Command:  ${theme.colors.highlight(`${options.command} ${options.args.slice(0, 3).join(" ")}...`)}`,
          `Duration: ${theme.colors.highlight(`${(durationMs / 1000).toFixed(2)}s`)}`,
          `Status:   ${!ok ? theme.colors.error("EXECUTION FAILED") : warnings.length ? theme.colors.warning("COMPLETED WITH WARNINGS") : theme.colors.success("SUCCESS")}`,
        ];

        if (warnings.length) summaryRows.push(`Warnings: ${warnings.length}`);
        if (errors.length > 0) {
          summaryRows.push(`Errors:   ${theme.colors.error(String(errors.length))}`);
        }

        console.log(buildFramedCardString(`${options.title} Summary`, summaryRows, theme));
        if (display) console.log();
      }

      finish({
        ok,
        buildReport,
        exitCode: exitCode ?? 1,
        durationMs,
        stdout: stdoutAccum,
        stderr: stderrAccum,
        events,
        errors,
        warnings,
      });
    });

    child.on("error", (err) => {
      const durationMs = Date.now() - start;
      isFinished = true;
      clearInterval(tickerInterval);

      if (isTTY) {
        const clearLen = Math.min(termWidth - 1, Math.max(lastVisibleLen, 10));
        process.stdout.write("\r" + " ".repeat(clearLen) + "\r");
      }
      if (display) console.log();
      stepTree.addStep(`Failed to launch process '${options.command}': ${err.message}`, "error");
      if (display) console.log(stepTree.render());

      const isPnpmOnWindows = isWindows && options.command.toLowerCase() === "pnpm";
      errors.push({
        title: `Process Execution Error (${(err as any).code || "SPAWN_ERR"})`,
        location: options.cwd || process.cwd(),
        offense: `Failed to execute '${options.command}': ${err.message}`,
        suggestion: isPnpmOnWindows
          ? "Ensure pnpm is installed and available in PATH (run 'npm i -g pnpm')."
          : `Verify that '${options.command}' is installed and present in your system PATH.`,
        codeSnippet: err.stack,
      });

      if (isShowErrors) {
        for (const diag of errors) {
          renderDiagnosticBox(diag);
        }
      }

      if (isShowSummary) {
        renderScorecard({
          command: `${options.command} ${options.args.slice(0, 4).join(" ")}`,
          durationMs,
          status: "error",
          errorsCount: errors.length,
          warningsCount: warnings.length,
        });
      }

      finish({
        ok: false,
        exitCode: 1,
        durationMs,
        stdout: stdoutAccum,
        stderr: stderrAccum + "\n" + err.message,
        events,
        errors,
        warnings,
      });
    });
  });
}
