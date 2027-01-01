#!/usr/bin/env node

/**
 * SCRIPE CLI — Enterprise Platform Management
 *
 * 202 commands across 11 categories.
 * Architecture: Each category has its own registrar in src/registrars/.
 *
 * Categories:
 *   Scaffolding, Code Generation, Database, Build & Dev,
 *   Testing, Docker, Package Management, Localization,
 *   Environment, Security, Architecture, Enterprise,
 *   DevOps, Docs, Monitoring, Studio
 */

import { CLI_VERSION } from "../src/version.js";
import { Command } from "commander";
import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";
import chalk from "chalk";
import { registerAllCommands } from "../src/registrars/index.js";
import { registerDocsCommands } from "../src/commands/docs-sync.js";
import { registerStudioCommand } from "../src/commands/studio.js";
import { infoCommand } from "../src/commands/info.js";
import { doctorCommand } from "../src/commands/doctor.js";
import { listCommand } from "../src/commands/list.js";
import { undoCommand } from "../src/commands/undo.js";
import { skillFindCommand, skillListCommand } from "../src/commands/skill.js";
import { findProjectRoot, setActiveCwdOverride } from "../src/config/scripe-config.js";
import { isJournaledCommand, startJournal } from "../src/utils/journal.js";
import { applyGlobalProgramOptions, mergeCommandOptions } from "../src/utils/command-options.js";

import {
  getActiveTheme,
  renderHeroBanner,
  buildHeroBannerString,
  buildExecutionCardString,
} from "../src/ui/index.js";

function getManifestCommandCount(): number {
  try {
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const manifestCandidates = [
      path.resolve(currentDir, "../docs/scripe_cli_manifest.json"),
      path.resolve(currentDir, "../../docs/scripe_cli_manifest.json"),
    ];
    for (const cand of manifestCandidates) {
      if (fs.existsSync(cand)) {
        const data = JSON.parse(fs.readFileSync(cand, "utf-8"));
        if (typeof data.totalLeafCommands === "number") {
          return data.totalLeafCommands;
        }
      }
    }
  } catch {
    // fallback to verified count
  }
  return 202;
}

const totalCommands = getManifestCommandCount();

const program = new Command();

program
  .name("scripe")
  .description(
    chalk.bold(`🚀 SCRIPE CLI v${CLI_VERSION}`) +
    ` — Enterprise platform management (${totalCommands} commands)`
  )
  .version(CLI_VERSION);

applyGlobalProgramOptions(program);

// ── Universal Pre-Action Hook: Centered Hero Banner & Execution Context Card ──
program.hook("preAction", (_thisCommand, actionCommand) => {
  const opts = actionCommand.optsWithGlobals ? actionCommand.optsWithGlobals() : actionCommand.opts();

  // Apply explicit --cwd override before journal or command execution (fail closed if missing)
  if (typeof opts?.cwd === "string" && opts.cwd.trim().length > 0) {
    try {
      setActiveCwdOverride(opts.cwd);
    } catch (err: any) {
      console.error(chalk.red(`✖ ${err?.message || String(err)}`));
      process.exit(1);
    }
  } else {
    setActiveCwdOverride(null);
  }

  // Undo journal: record every file the mutating command touches (see `scripe undo`)
  if (isJournaledCommand(actionCommand.name(), (opts ?? {}) as Record<string, unknown>)) {
    try { startJournal(actionCommand.name(), findProjectRoot().rootDir); } catch { /* not inside a SCRIPE project */ }
  }

  if (opts && opts.json) return;

  const cmdName = actionCommand.name();
  if (cmdName === "preview" || cmdName === "help") return;

  // 1. Render centered large capital SCRIPE hero branding banner
  renderHeroBanner();

  // 2. Reconstruct full command chain (e.g., "scripe db update")
  const cmdChain: string[] = [];
  let cur: Command | null = actionCommand;
  while (cur && cur.name() && cur.name() !== "scripe") {
    cmdChain.unshift(cur.name());
    cur = cur.parent;
  }
  const fullCmd = "scripe " + cmdChain.join(" ");

  // 3. Assemble execution details
  const details: [string, string][] = [];
  if (actionCommand.description()) {
    details.push(["Description", actionCommand.description()]);
  }
  if (actionCommand.args && actionCommand.args.length > 0) {
    details.push(["Arguments", actionCommand.args.join(" ")]);
  }
  const relevantOpts = Object.entries(opts || {}).filter(
    ([k]) => k !== "json" && k !== "help" && k !== "version"
  );
  if (relevantOpts.length > 0) {
    const optStr = relevantOpts
      .map(([k, v]) => `--${k}${v === true ? "" : `=${v}`}`)
      .join(" ");
    details.push(["Options", optStr]);
  }

  // 4. Render high-impact execution card
  console.log(buildExecutionCardString(fullCmd, details));
  console.log();
});

// ── Docs (custom registrar pattern — uses program subcommand directly) ──
registerDocsCommands(program);

// ── Studio (custom registrar) ──
registerStudioCommand(program);

// ── Diagnostics (top-level for discoverability) ──
program.command("info").description("Show platform information dashboard")
  .option("--json", "JSON output for CI")
  .action((opts) => infoCommand(opts));

program.command("doctor").description("Full prerequisite and health check")
  .option("--full", "Include connectivity tests and build checks")
  .option("--fix", "Auto-heal missing configuration, environment files, and tools")
  .option("--json", "JSON output for CI")
  .action((opts) => doctorCommand(opts));

program.command("undo").description("Revert the most recent generator/scaffold run (file changes only)")
  .option("--list", "Show the undo journal")
  .option("--id <id>", "Undo a specific journal entry")
  .option("--dry-run", "Show what would be reverted")
  .option("--force", "Also revert files that were edited after generation")
  .action((opts, command: Command) => undoCommand(mergeCommandOptions(opts, command)));

const skillCmd = program.command("skill").description("SCRIPE Skills & Capabilities discovery engine");
skillCmd.command("find <query>")
  .description("Search SCRIPE skills, commands, and rules for a task")
  .option("--json", "Output structured JSON")
  .option("--limit <N>", "Maximum results to return", "5")
  .action((query: string, opts: Record<string, unknown>) => skillFindCommand(query, opts as any));

skillCmd.command("list")
  .description("List all 18 SCRIPE skills categorized by architectural domain")
  .option("--domain <name>", "Filter by domain name")
  .option("--json", "Output structured JSON")
  .action((opts: Record<string, unknown>) => skillListCommand(opts as any));

program.command("find-skill <query>")
  .description("Convenient shortcut for scripe skill find")
  .option("--json", "Output structured JSON")
  .option("--limit <N>", "Maximum results to return", "5")
  .action((query: string, opts: Record<string, unknown>) => skillFindCommand(query, opts as any));

program.command("list").description("Discover resources (modules, routes, permissions, etc.)")
  .argument("<type>", "modules | features | routes | permissions | endpoints | events | seeders | middleware | bg-jobs")
  .argument("[target]", "Target module for 'features' type")
  .option("--json", "JSON output")
  .action((type, target, opts) => listCommand(type, target, opts));

// ── Register all domain commands from registrars ──
registerAllCommands(program);

// ── World-Class Centered Hero Banner on --help ──
program.addHelpText("before", () => {
  return buildHeroBannerString();
});

// ── If invoked with no arguments, display centered hero banner & quick hints ──
if (process.argv.slice(2).length === 0) {
  renderHeroBanner();
  const theme = getActiveTheme();
  console.log(
    `  ${theme.colors.primary(theme.glyphs.diamond)} ${theme.colors.highlight("SCRIPE GLOBAL PLATFORM TOOLCHAIN")} ${theme.colors.muted("•")} ${theme.colors.accent(`Active Theme: ${theme.name}`)} ${theme.colors.muted(`[Direction ${theme.directionNumber}/10]`)}`
  );
  console.log(
    `  ${theme.colors.muted("Run")} ${theme.colors.primary("scripe --help")} ${theme.colors.muted(`to explore all ${totalCommands} commands, or`)} ${theme.colors.accent("scripe theme")} ${theme.colors.muted("to switch visual directions.")}\n`
  );
  program.outputHelp();
  process.exit(0);
}

try {
  await program.parseAsync(process.argv);
} catch (error: any) {
  if (error?.code !== "commander.helpDisplayed" && error?.code !== "commander.version") {
    console.error(error);
    process.exit(1);
  }
}


