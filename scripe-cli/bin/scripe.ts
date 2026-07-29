#!/usr/bin/env node

/**
 * SCRIPE CLI v4.0 — Enterprise Platform Management
 *
 * 123 commands across 14 categories.
 * Architecture: Each category has its own registrar in src/registrars/.
 *
 * Categories:
 *   Scaffolding, Code Generation, Database, Build & Dev,
 *   Testing, Docker, Package Management, Localization,
 *   Environment, Security, Architecture, Enterprise,
 *   DevOps, Docs, Monitoring, Studio
 */

import { Command } from "commander";
import chalk from "chalk";
import { registerAllCommands } from "../src/registrars/index.js";
import { registerDocsCommands } from "../src/commands/docs-sync.js";
import { registerStudioCommand } from "../src/commands/studio.js";
import { infoCommand } from "../src/commands/info.js";
import { doctorCommand } from "../src/commands/doctor.js";
import { listCommand } from "../src/commands/list.js";

const program = new Command();

program
  .name("scripe")
  .description(
    chalk.bold("🚀 SCRIPE CLI v4.0") +
    " — Enterprise platform management (123 commands)"
  )
  .version("4.0.0");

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
  .option("--json", "JSON output for CI")
  .action((opts) => doctorCommand(opts));

program.command("list").description("Discover resources (modules, routes, permissions, etc.)")
  .argument("<type>", "modules | features | routes | permissions | endpoints | events | seeders | middleware | bg-jobs")
  .argument("[target]", "Target module for 'features' type")
  .option("--json", "JSON output")
  .action((type, target, opts) => listCommand(type, target, opts));

// ── Register all domain commands from registrars ──
registerAllCommands(program);

program.parse();
