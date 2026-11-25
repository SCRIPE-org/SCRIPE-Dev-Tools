import { execFileSync } from "node:child_process";
import chalk from "chalk";
import { loadConfig } from "../config/scripe-config.js";
import { ensureRestore } from "../utils/resolve-environment.js";
import { executeWithTelemetry } from "../ui/index.js";
import type { TelemetryExecutionResult, TelemetryExecutionOptions } from "../ui/engine/interceptor.js";
import type { DiagnosticOptions } from "../ui/types.js";

export interface BuildBackendOptions {
  release?: boolean;
  restore?: boolean;
  solutionFile?: string;
  cwd?: string;
  maxRetries?: number;
  retryDelayMs?: number;
  // Injection hooks for deterministic unit testing
  telemetryRunner?: (opts: TelemetryExecutionOptions) => Promise<TelemetryExecutionResult>;
  shutdownServer?: (cwd?: string) => boolean;
  onRetry?: (attempt: number, reason: string) => void;
}

export interface BuildBackendResult {
  ok: boolean;
  exitCode: number;
  retried: boolean;
  retryReason?: string;
  telemetryResult: TelemetryExecutionResult;
}

/**
 * Checks whether build output, errors, or events indicate an MSBuild file lock conflict
 * (e.g. MSB4018, "The process cannot access the file ... because it is being used by another process").
 */
export function isMsBuildLockError(
  target:
    | string
    | {
        stdout?: string;
        stderr?: string;
        errors?: Array<{ title?: string; offense?: string; codeSnippet?: string }>;
        events?: Array<{ type: string; code?: string; message?: string }>;
      }
): boolean {
  if (typeof target === "string") {
    return checkLockPatterns(target);
  }

  const { stdout = "", stderr = "", errors = [], events = [] } = target;

  if (checkLockPatterns(stdout) || checkLockPatterns(stderr)) {
    return true;
  }

  for (const event of events) {
    if (event.type === "error") {
      if (event.code === "MSB4018") return true;
      if (event.message && checkLockPatterns(event.message)) return true;
    }
  }

  for (const err of errors) {
    if (err.title && /MSB4018/i.test(err.title)) return true;
    if (err.offense && checkLockPatterns(err.offense)) return true;
    if (err.codeSnippet && checkLockPatterns(err.codeSnippet)) return true;
  }

  return false;
}

function checkLockPatterns(text: string): boolean {
  if (!text) return false;
  if (/MSB4018/i.test(text)) return true;
  if (/The process cannot access the file/i.test(text) && /being used by another process/i.test(text)) {
    return true;
  }
  if (/MSB3021|MSB3026|MSB3027/i.test(text) && /being used by another process/i.test(text)) {
    return true;
  }
  return false;
}

/**
 * Shuts down MSBuild build-server processes (Roslyn compiler daemon, node reuse)
 * to release locked DLL and JSON files.
 */
export function shutdownDotnetBuildServer(cwd?: string): boolean {
  try {
    execFileSync("dotnet", ["build-server", "shutdown"], {
      cwd: cwd || process.cwd(),
      stdio: "ignore",
    });
    return true;
  } catch {
    // Best-effort: return false if dotnet command encounters issues
    return false;
  }
}

/**
 * Compiles the backend solution with automatic retry on MSB4018 file lock.
 */
export async function buildBackendWithRetry(
  opts: BuildBackendOptions = {}
): Promise<BuildBackendResult> {
  const runner = opts.telemetryRunner || executeWithTelemetry;
  const shutdown = opts.shutdownServer || shutdownDotnetBuildServer;
  const maxRetries = opts.maxRetries ?? 1;
  const retryDelayMs = opts.retryDelayMs ?? 500;

  if (!opts.telemetryRunner) {
    ensureRestore();
  }

  const config = loadConfig();
  const backendConfig = config.paths.backend;
  const cwd = opts.cwd || backendConfig.root;
  const solutionFile = opts.solutionFile || backendConfig.solutionFile;

  const args = ["build", solutionFile, "--nologo"];
  if (opts.release) args.push("-c", "Release");
  if (opts.restore === false) args.push("--no-restore");

  // First Attempt
  let telemetryResult = await runner({
    title: "SCRIPE Backend Solution Compilation",
    command: "dotnet",
    args,
    mode: "dotnet-build",
    cwd,
    totalEstimatedSteps: 24,
  });

  if (telemetryResult.ok) {
    return {
      ok: true,
      exitCode: 0,
      retried: false,
      telemetryResult,
    };
  }

  // Check for MSB4018 file lock collision
  const hasLockError = isMsBuildLockError({
    stdout: telemetryResult.stdout,
    stderr: telemetryResult.stderr,
    errors: telemetryResult.errors,
    events: telemetryResult.events,
  });

  if (hasLockError && maxRetries > 0) {
    const reason = "Detected MSBuild file lock (MSB4018 / process conflict holding file handles)";
    opts.onRetry?.(1, reason);

    console.log(chalk.yellow(`\n  ⚠️  ${reason}`));
    console.log(chalk.dim(`     Invoking 'dotnet build-server shutdown' to release orphaned compiler processes...`));

    shutdown(cwd);

    if (retryDelayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
    }

    console.log(chalk.cyan(`     Retrying backend compilation (attempt 2/2)...\n`));

    telemetryResult = await runner({
      title: "SCRIPE Backend Solution Compilation (Retry)",
      command: "dotnet",
      args,
      mode: "dotnet-build",
      cwd,
      totalEstimatedSteps: 24,
    });

    return {
      ok: telemetryResult.ok,
      exitCode: telemetryResult.exitCode,
      retried: true,
      retryReason: reason,
      telemetryResult,
    };
  }

  return {
    ok: false,
    exitCode: telemetryResult.exitCode,
    retried: false,
    telemetryResult,
  };
}

/**
 * Commander action entry point for `scripe build backend`.
 */
export async function buildBackendCommand(opts: Record<string, unknown>): Promise<void> {
  const result = await buildBackendWithRetry({
    release: opts.release as boolean,
    restore: opts.restore as boolean,
  });

  if (!result.ok) {
    process.exit(result.exitCode);
  }
}
