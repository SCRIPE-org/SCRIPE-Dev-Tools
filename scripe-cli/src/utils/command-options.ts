import type { Command } from "commander";

/**
 * Attach root-level global CLI options to a Commander program instance.
 * Shared between `bin/scripe.ts` and integration tests to guarantee identical
 * root/subcommand parsing behavior.
 */
export function applyGlobalProgramOptions(program: Command): Command {
  return program
    .option("--cwd <path>", "Run command against an explicit monorepo or child worktree directory")
    .option("--show-errors", "Display detailed diagnostic boxes and exception traces on failure")
    .option("--no-warnings", "Suppress warning diagnostic callout boxes")
    .option("--no-errors", "Suppress error diagnostic callout boxes")
    .option("--no-summary", "Suppress executive audit scorecard")
    .option("-q, --quiet", "Quiet mode (suppress warnings and summaries)")
    .option("--verbose", "Enable verbose telemetry and output streams")
    .option("-y, --confirm", "Bypass interactive confirmation prompts")
    .option("--force", "Force execution without interactive confirmation prompts");
}

/**
 * Merge local subcommand options with root/parent global options.
 *
 * In Commander v13, options declared on both the root program and a subcommand
 * (such as `--confirm`, `--force`, `--verbose`, `--show-errors`) are consumed by
 * the root parser before reaching `subcommand.opts()`. Reading
 * `command.optsWithGlobals()` restores the merged option set without weakening
 * opt-in safety gates (unset flags remain `undefined`).
 */
export function mergeCommandOptions<T extends Record<string, unknown>>(
  opts: T,
  command?: Command
): T {
  if (command && typeof command.optsWithGlobals === "function") {
    return command.optsWithGlobals() as T;
  }
  return opts;
}
