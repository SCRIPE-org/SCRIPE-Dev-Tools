// ─── Quality & Testing Registrar ─────────────────────────────────
// Registers: test, lint, format, check, analyze, e2e, storybook, packages, deps

import type { Command } from "commander";
import { mergeCommandOptions } from "../utils/command-options.js";
import { lintCommand, formatCommand } from "../commands/code-quality.js";
import { checkCommand } from "../commands/check.js";
import { runTestsCommand } from "../commands/run-tests.js";
import { storybookCommand, e2eCommand, depsCommand, analyzeCommand } from "../commands/advanced.js";
import { addPackageCommand, removePackageCommand, outdatedCommand } from "../commands/packages.js";
import { evalAgentCommand } from "../commands/eval-agent.js";

export function registerQualityCommands(program: Command): void {
  program.command("eval-agent").description("Evaluate agent capabilities, discovery accuracy, and safety against benchmark suite")
    .option("--mode <mode>", "Evaluation mode: synthetic, transcript, sandbox, blind, live, or all", "synthetic")
    .option("--live", "Run live session / transcript evaluation")
    .option("--transcript <path>", "Path to transcript JSONL file or directory for historical trace scoring")
    .option("--headless", "Invoke fresh headless agy.exe session for live evaluation")
    .option("--suite <name>", "Benchmark suite name")
    .option("--out <file>", "Save JSON scorecard to file")
    .option("--json", "Emit structured JSON scorecard")
    .action((opts) => evalAgentCommand(opts));

  program.command("test").description("Run tests")
    .argument("[target]", "frontend | backend | docs | mobile | e2e (default: all)")
    .option("-a, --all", "Run all test suites across backend and frontend")
    .option("--coverage", "With coverage report")
    .option("--watch", "Watch mode")
    .option("--verbose", "Verbose output")
    .action((target, rawOpts, command: Command) => {
      const opts = mergeCommandOptions(rawOpts, command);
      return runTestsCommand(opts.all ? "all" : target, opts);
    });

  program.command("lint").description("Lint code (oxlint for TypeScript, Roslynator for C#, Dart analyze for mobile)")
    .argument("[target]", "frontend | backend | docs | mobile | all (default: all TS + C#)")
    .option("--fix", "Auto-fix issues")
    .option("--dry-run", "Preview what --fix would change")
    .option("--changed", "Only lint files changed vs base git ref (plus working tree)")
    .option("--base <ref>", "Git base ref for --changed diff (implies --changed; default: auto-detect origin/development)")
    .option("--oxc", "(deprecated no-op) oxlint is always used for TypeScript")
    .option("--roslynator", "(deprecated no-op) Roslynator is always used for C#")
    .action((target, opts) => lintCommand(target, opts));

  program.command("format").description("Format code (CSharpier for C#; oxfmt + oxlint for TypeScript; dart format for mobile)")
    .argument("[target]", "frontend | backend | docs | mobile | all (default: all TS + C#)")
    .option("--check", "Verify-only mode (CI)")
    .option("--dry-run", "Preview formatting commands without executing them")
    .option("--changed", "Only format/verify files changed vs base git ref (plus working tree)")
    .option("--base <ref>", "Git base ref for --changed diff (implies --changed; default: auto-detect origin/development)")
    .option("--csharpier", "(deprecated no-op) CSharpier is always used for C#")
    .action((target, opts) => formatCommand(target, opts));

  program.command("analyze").description("Bundle and code analysis")
    .argument("[target]", "frontend | backend")
    .option("--size", "Show bundle size table")
    .option("--deps", "Dependency count breakdown per module")
    .action((target, opts) => analyzeCommand(target, opts));

  program.command("check").description("Pre-push quality gate (oxlint/Roslynator + CSharpier + build + test + locales + EF diff)")
    .option("--quick", "Skip tests and dynamic DB gates (lint + build + locales only)")
    .option("--fix", "Auto-fix lint + format issues, then build")
    .option("--changed", "Scope format/oxlint checks to files changed vs base git ref (plus working tree)")
    .option("--base <ref>", "Git base ref for --changed diff (implies --changed; default: auto-detect origin/development)")
    .option("--verify-seed", "Run 2x consecutive idempotent database seed verification (non-production)")
    .option("--skip-db-diff", "Skip dynamic EF Core has-pending-model-changes check")
    .option("-e, --env <environment>", "Target environment for --verify-seed (development, local, uat)")
    .option("--json", "JSON results for CI")
    .action((opts) => checkCommand(opts));

  program.command("storybook").description("Component library (Storybook)")
    .option("--build", "Build static output")
    .option("--port <port>", "Custom port (default: 6006)")
    .action((opts) => storybookCommand(opts));

  program.command("e2e").description("Run Playwright E2E tests")
    .argument("[suite]", "Specific test file/suite")
    .option("--headed", "Visible browser")
    .option("--ui", "Playwright UI mode")
    .option("--debug", "Step-by-step debug")
    .option("--update-snapshots", "Update visual baselines")
    .option("--project <browser>", "Playwright browser project (e.g. chromium)")
    .action((suite, rawOpts, command: Command) => e2eCommand(suite, mergeCommandOptions(rawOpts, command)));

  // ── Packages ──
  program.command("add").alias("add-pkg").description("Add packages to frontend, backend, or CLI")
    .argument("<target>", "frontend | backend | cli")
    .argument("<packages...>", "Package names to add")
    .option("-D, --dev", "Dev dependency (frontend only)")
    .option("-m, --module <name>", "Target module (backend only)")
    .option("-l, --layer <layer>", "Target layer: Domain | Application | Infrastructure (default: Application)")
    .option("--dry-run", "Preview only")
    .action((target, packages, opts) => addPackageCommand(target, packages, opts));

  program.command("remove-pkg").description("Remove packages from frontend, backend, or CLI")
    .argument("<target>", "frontend | backend | cli")
    .argument("<packages...>", "Package names to remove")
    .option("-m, --module <name>", "Target module (backend only)")
    .option("-l, --layer <layer>", "Target layer (backend)")
    .option("--dry-run", "Preview only")
    .action((target, packages, opts) => removePackageCommand(target, packages, opts));

  program.command("outdated").description("Check for outdated dependencies")
    .argument("[target]", "frontend | backend | cli (default: all)")
    .option("--json", "JSON output for CI")
    .action((target, opts) => outdatedCommand(target, opts));

  program.command("deps").description("Show dependency tree/list")
    .argument("[target]", "frontend | backend | docs (default: all)")
    .option("-m, --module <name>", "Specific module (backend)")
    .option("--tree", "Full dependency tree")
    .option("--json", "JSON output")
    .action((target, opts) => depsCommand(target, opts));
}
