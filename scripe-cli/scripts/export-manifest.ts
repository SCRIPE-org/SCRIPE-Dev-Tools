import { CLI_VERSION } from "../src/version.js";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Command } from "commander";
import { registerAllCommands } from "../src/registrars/index.js";
import { registerDocsCommands } from "../src/commands/docs-sync.js";
import { registerStudioCommand } from "../src/commands/studio.js";
import { infoCommand } from "../src/commands/info.js";
import { doctorCommand } from "../src/commands/doctor.js";
import { listCommand } from "../src/commands/list.js";
import { undoCommand } from "../src/commands/undo.js";
import { skillFindCommand, skillListCommand } from "../src/commands/skill.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const cliRootDir = path.resolve(__dirname, "..");
const outputJsonPath = path.resolve(cliRootDir, "docs", "scripe_cli_manifest.json");

export type ImplementationStatus =
  | "REGISTERED"
  | "DOCUMENTED"
  | "TESTED"
  | "VERIFIED"
  | "KNOWN_STUB"
  | "KNOWN_DEFECT";

export interface CommandOption {
  flags: string;
  short?: string;
  long?: string;
  description: string;
  required: boolean;
  optional: boolean;
  bool: boolean;
  defaultValue?: unknown;
}

export interface CommandArgument {
  name: string;
  description: string;
  required: boolean;
  variadic: boolean;
  defaultValue?: unknown;
}

export interface CommandEntry {
  id: string;
  name: string;
  fullName: string;
  namespace?: string;
  description: string;
  aliases: string[];
  arguments: CommandArgument[];
  options: CommandOption[];
  safetyTier: "READ_ONLY" | "GENERATIVE_MUTATING" | "OPERATIONAL_MUTATING" | "DESTRUCTIVE";
  implementationStatus: ImplementationStatus;
  knownLimitations?: string;
  supportsDryRun: boolean;
  supportsConfirm: boolean;
  registrarCategory: string;
}

export interface ManifestOutput {
  version: string;
  schemaVersion: string;
  generatedAt: string;
  totalNamespaces: number;
  totalLeafCommands: number;
  tierCounts: Record<string, number>;
  statusCounts: Record<string, number>;
  categoryCounts: Record<string, number>;
  commands: CommandEntry[];
}

function determineSafetyTier(fullName: string, name: string): CommandEntry["safetyTier"] {
  const destructiveCommands = [
    "scripe db reset",
    "scripe remove-module",
    "scripe remove-feature",
    "scripe remove-bg-service",
    "scripe remove-pkg",
    "scripe crypto revoke",
    "scripe db outbox purge",
    "scripe db prune-backups",
  ];
  if (destructiveCommands.some(cmd => fullName.startsWith(cmd))) {
    return "DESTRUCTIVE";
  }

  const generativePrefixes = [
    "scripe new-",
    "scripe add-",
    "scripe evolve-entity",
    "scripe sync-api",
    "scripe db add-migration",
    "scripe locale add",
    "scripe secrets generate",
  ];
  if (generativePrefixes.some(prefix => fullName.startsWith(prefix))) {
    return "GENERATIVE_MUTATING";
  }

  const operationalCommands = [
    "scripe build",
    "scripe dev",
    "scripe start",
    "scripe install",
    "scripe restore",
    "scripe clean",
    "scripe db update",
    "scripe db seed",
    "scripe db backup",
    "scripe db restore",
    "scripe db remove-migration",
    "scripe db outbox replay",
    "scripe db rls apply",
    "scripe db rls setup-dev-role",
    "scripe docker up",
    "scripe docker down",
    "scripe docker build",
    "scripe docker restart",
    "scripe env init",
    "scripe env sync",
    "scripe release",
    "scripe rebrand",
    "scripe undo",
    "scripe crypto rotate",
    "scripe crypto rewrap",
    "scripe studio",
    "scripe astraflow install",
    "scripe astraflow update",
    "scripe astraflow uninstall",
    "scripe astraflow baseline",
    "scripe astraflow export",
    "scripe astraflow run",
  ];
  if (operationalCommands.some(cmd => fullName.startsWith(cmd))) {
    return "OPERATIONAL_MUTATING";
  }

  return "READ_ONLY";
}

function determineStatus(fullName: string): { status: ImplementationStatus; limitations?: string } {
  if (fullName === "scripe db anonymize") {
    return {
      status: "KNOWN_STUB",
      limitations: "Prints anonymization strategy only; does not modify or scrub database records.",
    };
  }
  if (fullName === "scripe db import") {
    return {
      status: "KNOWN_STUB",
      limitations: "Validates that target file exists; does not parse or execute SQL/data import.",
    };
  }
  if (fullName === "scripe db export") {
    return {
      status: "DOCUMENTED",
      limitations: "SQL format executes dotnet ef script; default --format json is not yet implemented.",
    };
  }
  if (fullName === "scripe db backup" || fullName === "scripe db restore") {
    return {
      status: "KNOWN_DEFECT",
      limitations: "Native provider backup/restore currently only implemented for SQL Server; throws for PostgreSql and Oracle.",
    };
  }

  const verifiedList = [
    "scripe arch-check",
    "scripe build",
    "scripe build backend",
    "scripe build frontend",
    "scripe build docs",
    "scripe build all",
    "scripe test",
    "scripe test backend",
    "scripe test frontend",
    "scripe test --all",
    "scripe list",
    "scripe info",
    "scripe doctor",
    "scripe check",
    "scripe new-module",
    "scripe new-feature",
    "scripe evolve-entity",
    "scripe undo",
    "scripe config",
    "scripe config get",
    "scripe config set",
    "scripe config reset",
    "scripe config manifest",
    "scripe db status",
    "scripe secrets generate",
  ];
  if (verifiedList.some(v => fullName === v || fullName.startsWith(v + " "))) {
    return { status: "VERIFIED" };
  }

  const testedPrefixes = [
    "scripe new-spec",
    "scripe new-validator",
    "scripe new-event",
    "scripe new-component",
    "scripe new-hook",
    "scripe new-page",
    "scripe new-cqrs",
    "scripe new-dto",
    "scripe new-enum",
    "scripe new-mapper",
    "scripe new-state-machine",
    "scripe new-contract",
    "scripe new-job",
    "scripe new-middleware",
    "scripe new-controller",
    "scripe add-bg-service",
    "scripe remove-bg-service",
    "scripe remove-feature",
    "scripe remove-module",
    "scripe db add-migration",
    "scripe db update",
    "scripe db remove-migration",
    "scripe db reset",
    "scripe db rls",
    "scripe sync-api",
    "scripe blueprint",
    "scripe audit",
    "scripe validate-locales",
    "scripe dev",
    "scripe astraflow",
  ];
  if (testedPrefixes.some(p => fullName.startsWith(p))) {
    return { status: "TESTED" };
  }

  const documentedPrefixes = [
    "scripe docker",
    "scripe crypto",
    "scripe db outbox",
    "scripe db seed",
    "scripe db list-backups",
    "scripe db prune-backups",
    "scripe release",
    "scripe rebrand",
    "scripe env",
    "scripe locale",
    "scripe docs",
    "scripe studio",
    "scripe health",
    "scripe logs",
    "scripe add-pkg",
    "scripe remove-pkg",
    "scripe outdated",
    "scripe deps",
  ];
  if (documentedPrefixes.some(p => fullName.startsWith(p))) {
    return { status: "DOCUMENTED" };
  }

  return { status: "REGISTERED" };
}

function determineRegistrar(fullName: string): string {
  if (fullName.startsWith("scripe new-module") || fullName.startsWith("scripe new-feature") || fullName.startsWith("scripe remove-") || fullName.startsWith("scripe rebrand")) {
    return "Scaffolding";
  }
  if (fullName.startsWith("scripe db")) {
    return "Database";
  }
  if (fullName.startsWith("scripe new-") || fullName.startsWith("scripe evolve-entity") || fullName.startsWith("scripe sync-api") || fullName.startsWith("scripe add-bg-service")) {
    return "Code Generation";
  }
  if (fullName.startsWith("scripe build") || fullName.startsWith("scripe dev") || fullName.startsWith("scripe start") || fullName.startsWith("scripe install") || fullName.startsWith("scripe restore") || fullName.startsWith("scripe clean")) {
    return "Build & Dev";
  }
  if (fullName.startsWith("scripe check") || fullName.startsWith("scripe arch-check") || fullName.startsWith("scripe test") || fullName.startsWith("scripe lint") || fullName.startsWith("scripe format") || fullName.startsWith("scripe e2e") || fullName.startsWith("scripe storybook") || fullName.startsWith("scripe analyze")) {
    return "Quality & Verification";
  }
  if (fullName.startsWith("scripe astraflow")) {
    return "Infrastructure & Operations";
  }
  if (fullName.startsWith("scripe docker") || fullName.startsWith("scripe release") || fullName.startsWith("scripe health") || fullName.startsWith("scripe logs") || fullName.startsWith("scripe config")) {
    return "Infrastructure & Operations";
  }
  if (fullName.startsWith("scripe locale") || fullName.startsWith("scripe env") || fullName.startsWith("scripe secrets") || fullName.startsWith("scripe tenants") || fullName.startsWith("scripe cache") || fullName.startsWith("scripe audit") || fullName.startsWith("scripe outdated") || fullName.startsWith("scripe deps") || fullName.startsWith("scripe add-pkg") || fullName.startsWith("scripe remove-pkg") || fullName.startsWith("scripe validate-locales")) {
    return "Enterprise & Environment";
  }
  if (fullName.startsWith("scripe crypto")) {
    return "Cryptographic Lifecycle";
  }
  if (fullName.startsWith("scripe docs")) {
    return "Documentation";
  }
  if (fullName.startsWith("scripe studio")) {
    return "Studio Visual UI";
  }
  return "Diagnostics & Introspection";
}

export function generateManifest(): ManifestOutput {
  const program = new Command();
  program.name("scripe").version(CLI_VERSION);

  registerDocsCommands(program);
  registerStudioCommand(program);

  program.command("info").description("Show platform information dashboard")
    .option("--json", "JSON output for CI")
    .action(() => {});

  program.command("doctor").description("Full prerequisite and health check")
    .option("--full", "Include connectivity tests and build checks")
    .option("--fix", "Auto-heal missing configuration, environment files, and tools")
    .option("--json", "JSON output for CI")
    .action(() => {});

  program.command("undo").description("Revert the most recent generator/scaffold run (file changes only)")
    .option("--list", "Show the undo journal")
    .option("--id <id>", "Undo a specific journal entry")
    .option("--dry-run", "Show what would be reverted")
    .option("--force", "Also revert files that were edited after generation")
    .action(() => {});

  program.command("list").description("Discover resources (modules, routes, permissions, etc.)")
    .argument("<type>", "modules | features | routes | permissions | endpoints | events | seeders | middleware | bg-jobs")
    .argument("[target]", "Target module for 'features' type")
    .option("--json", "JSON output")
    .action(() => {});

  const skillCmd = program.command("skill").description("SCRIPE Skills & Capabilities discovery engine");
  skillCmd.command("find <query>")
    .description("Search SCRIPE skills, commands, and rules for a task")
    .option("--json", "Output structured JSON")
    .option("--limit <N>", "Maximum results to return", "5")
    .action((query, opts) => skillFindCommand(query, opts));

  skillCmd.command("list")
    .description("List all 18 SCRIPE skills categorized by architectural domain")
    .option("--domain <name>", "Filter by domain name")
    .option("--json", "Output structured JSON")
    .action((opts) => skillListCommand(opts));

  registerAllCommands(program);

  const leafCommands: CommandEntry[] = [];
  const topLevelNamespaces = new Set<string>();

  function traverse(cmd: Command, parentChain: string[] = []) {
    const name = cmd.name();
    const currentChain = [...parentChain, name];
    const subcommands = cmd.commands;

    if (subcommands && subcommands.length > 0) {
      if (parentChain.length === 1) {
        topLevelNamespaces.add(name);
      }
      for (const sub of subcommands) {
        traverse(sub, currentChain);
      }
      return;
    }

    // Leaf command
    const fullName = currentChain.join(" ");
    const parentNamespace = parentChain.length > 1 ? parentChain.slice(1).join(" ") : undefined;
    if (parentNamespace) {
      topLevelNamespaces.add(parentChain[1]);
    } else {
      topLevelNamespaces.add(name);
    }

    const args: CommandArgument[] = ((cmd as any)._args || []).map((a: any) => ({
      name: a.name(),
      description: a.description || "",
      required: a.required,
      variadic: a.variadic,
      defaultValue: a.defaultValue,
    }));

    const options: CommandOption[] = cmd.options.map((opt: any) => ({
      flags: opt.flags,
      short: opt.short,
      long: opt.long,
      description: opt.description || "",
      required: opt.mandatory || opt.required || false,
      optional: opt.optional || false,
      bool: opt.isBoolean(),
      defaultValue: opt.defaultValue,
    }));

    const hasDryRun = options.some(o => o.flags.includes("--dry-run"));
    const hasConfirm = options.some(o => o.flags.includes("--confirm") || o.flags.includes("-y") || o.flags.includes("--force"));
    const safetyTier = determineSafetyTier(fullName, name);
    const category = determineRegistrar(fullName);
    const { status, limitations } = determineStatus(fullName);

    leafCommands.push({
      id: fullName.replace(/\s+/g, "_"),
      name,
      fullName,
      namespace: parentNamespace,
      description: cmd.description() || "",
      aliases: cmd.aliases(),
      arguments: args,
      options,
      safetyTier,
      implementationStatus: status,
      knownLimitations: limitations,
      supportsDryRun: hasDryRun,
      supportsConfirm: hasConfirm,
      registrarCategory: category,
    });
  }

  for (const cmd of program.commands) {
    traverse(cmd, ["scripe"]);
  }

  // Sort leaf commands alphabetically by fullName
  leafCommands.sort((a, b) => a.fullName.localeCompare(b.fullName));

  const tierCounts: Record<string, number> = {};
  const statusCounts: Record<string, number> = {};
  const categoryCounts: Record<string, number> = {};

  for (const item of leafCommands) {
    tierCounts[item.safetyTier] = (tierCounts[item.safetyTier] || 0) + 1;
    statusCounts[item.implementationStatus] = (statusCounts[item.implementationStatus] || 0) + 1;
    categoryCounts[item.registrarCategory] = (categoryCounts[item.registrarCategory] || 0) + 1;
  }

  return {
    version: CLI_VERSION,
    schemaVersion: "6.0.0",
    generatedAt: new Date().toISOString(),
    totalNamespaces: topLevelNamespaces.size,
    totalLeafCommands: leafCommands.length,
    tierCounts,
    statusCounts,
    categoryCounts,
    commands: leafCommands,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const manifest = generateManifest();
  fs.mkdirSync(path.dirname(outputJsonPath), { recursive: true });
  fs.writeFileSync(outputJsonPath, JSON.stringify(manifest, null, 2), "utf8");

  // Also sync copy to scripe-scaffolding references for agent access
  const skillsManifestPath = path.resolve(cliRootDir, "..", "..", ".agents", "skills", "scripe-scaffolding", "references", "scripe_cli_manifest.json");
  if (fs.existsSync(path.dirname(skillsManifestPath))) {
    fs.writeFileSync(skillsManifestPath, JSON.stringify(manifest, null, 2), "utf8");
  }

  console.log("=================================================");
  console.log("SCRIPE CLI Machine-Readable Manifest Exported");
  console.log("=================================================");
  console.log(`Destination:      ${outputJsonPath}`);
  console.log(`Top Namespaces:   ${manifest.totalNamespaces}`);
  console.log(`Leaf Commands:    ${manifest.totalLeafCommands}`);
  console.log("Safety Tiers:");
  for (const [tier, count] of Object.entries(manifest.tierCounts)) {
    console.log(`  - ${tier}: ${count}`);
  }
  console.log("Implementation Statuses:");
  for (const [st, count] of Object.entries(manifest.statusCounts)) {
    console.log(`  - ${st}: ${count}`);
  }
  console.log("Domain Categories:");
  for (const [cat, count] of Object.entries(manifest.categoryCounts)) {
    console.log(`  - ${cat}: ${count}`);
  }
  console.log("=================================================");
}
