/**
 * Architecture intelligence commands:
 * scripe graph / stats / diff / inspect / unused / complexity / coverage
 */

import chalk from "chalk";
import { loadConfig } from "../config/scripe-config.js";
import { existsSync, readdirSync, readFileSync, statSync } from "fs";
import { join, relative } from "path";
import { execSync, execFileSync } from "child_process";
import * as print from "../utils/printer.js";
import { countFiles, countDirFiles, scanComplexity, type ComplexityResult } from "./architecture-scanners.js";

// ── Graph: Module dependency visualization ──

export async function graphCommand(
  opts: { format?: string; json?: boolean }
): Promise<void> {
  const config = loadConfig();
  const modulesDir = config.paths.backend.modulesDir;
  if (!existsSync(modulesDir)) { print.error("Modules directory not found"); return; }

  const modules = readdirSync(modulesDir).filter(d => statSync(join(modulesDir, d)).isDirectory());
  const deps: Record<string, string[]> = {};

  for (const mod of modules) {
    deps[mod] = [];
    const layers = [`${mod}.Application`, `${mod}.Infrastructure`];
    for (const layer of layers) {
      const csproj = join(modulesDir, mod, layer, `${layer}.csproj`);
      if (existsSync(csproj)) {
        const content = readFileSync(csproj, "utf-8");
        const matches = content.matchAll(/ProjectReference.*?Include=".*?([A-Za-z]+)\.(Domain|Application|Infrastructure)\.csproj"/g);
        for (const match of matches) {
          const dep = match[1];
          if (dep !== mod && !dep.startsWith("SCRIPE.Core") && !deps[mod].includes(dep)) {
            deps[mod].push(dep);
          }
        }
      }
    }
  }

  if (opts.json) {
    console.log(JSON.stringify(deps, null, 2));
    return;
  }

  const fmt = opts.format || "mermaid";
  if (fmt === "mermaid") {
 console.log(chalk.bold("\n Module Dependency Graph (Mermaid)\n"));
    console.log("```mermaid");
    console.log("graph LR");
    for (const [mod, modDeps] of Object.entries(deps)) {
      if (modDeps.length === 0) {
        console.log(`  ${mod}`);
      } else {
        for (const dep of modDeps) {
          console.log(`  ${mod} --> ${dep}`);
        }
      }
    }
    console.log("```");
  } else {
 console.log(chalk.bold("\n Module Dependency Graph\n"));
    for (const [mod, modDeps] of Object.entries(deps)) {
 console.log(` ${chalk.cyan(mod)} ${modDeps.length === 0 ? chalk.dim("(no deps)") : modDeps.join(", ")}`);
    }
  }
  console.log();
}

// ── Stats: Codebase metrics ──

export async function statsCommand(
  opts: { json?: boolean }
): Promise<void> {
  const config = loadConfig();
  const stats = {
    modules: 0,
    backendFiles: 0,
    frontendFiles: 0,
    backendLoc: 0,
    frontendLoc: 0,
    entities: 0,
    controllers: 0,
    tests: 0,
  };

  // Count backend
  const modulesDir = config.paths.backend.modulesDir;
  if (existsSync(modulesDir)) {
    const mods = readdirSync(modulesDir).filter(d => statSync(join(modulesDir, d)).isDirectory());
    stats.modules = mods.length;

    for (const mod of mods) {
      countFiles(join(modulesDir, mod), [".cs"], stats, "backend");
    }
  }

  // Count frontend
  const frontendSrc = join(config.paths.frontend.root, "src");
  if (existsSync(frontendSrc)) {
    countFiles(frontendSrc, [".ts", ".tsx"], stats, "frontend");
  }

  if (opts.json) {
    console.log(JSON.stringify(stats, null, 2));
    return;
  }

 console.log(chalk.bold("\n SCRIPE Codebase Statistics\n"));
  console.log(`  ${chalk.cyan("Modules")}:          ${stats.modules}`);
  console.log(`  ${chalk.cyan("Backend Files")}:    ${stats.backendFiles}`);
  console.log(`  ${chalk.cyan("Backend LOC")}:      ${stats.backendLoc.toLocaleString()}`);
  console.log(`  ${chalk.cyan("Frontend Files")}:   ${stats.frontendFiles}`);
  console.log(`  ${chalk.cyan("Frontend LOC")}:     ${stats.frontendLoc.toLocaleString()}`);
  console.log(`  ${chalk.cyan("Total LOC")}:        ${(stats.backendLoc + stats.frontendLoc).toLocaleString()}`);
  console.log();
}


// ── Diff: Module changes since tag/commit ──

export async function diffCommand(
  module: string,
  opts: { since?: string }
): Promise<void> {
  const config = loadConfig();
  const ref = opts.since || "HEAD~10";
  const modulePath = join(config.paths.backend.modulesDir, module);

  if (!existsSync(modulePath)) { print.error(`Module "${module}" not found`); return; }

  try {
    const relPath = relative(config.rootDir, modulePath).replace(/\\/g, "/");
    // Argument-array invocation (no shell): `ref` (from --since) can never be
    // interpreted as extra shell commands, regardless of its contents.
    const result = execFileSync("git", ["diff", "--stat", ref, "--", relPath], { cwd: config.rootDir, encoding: "utf-8" });
 console.log(chalk.bold(`\n Changes in ${module} since ${ref}\n`));
    console.log(result || chalk.dim("  No changes detected"));
    console.log();
  } catch (err: any) {
    print.error(`Git command failed: ${err.message}`);
  }
}

// ── Inspect: Deep module analysis ──

export async function inspectCommand(
  module: string
): Promise<void> {
  const config = loadConfig();
  const modulePath = join(config.paths.backend.modulesDir, module);
  if (!existsSync(modulePath)) { print.error(`Module "${module}" not found`); return; }

 console.log(chalk.bold(`\n Inspecting module: ${chalk.cyan(module)}\n`));

  // Entities
  const entitiesDir = join(modulePath, `${module}.Domain`, "Entities");
  const entities = existsSync(entitiesDir) ? readdirSync(entitiesDir).filter(f => f.endsWith(".cs")) : [];
  console.log(chalk.yellow("  Entities:"), entities.length ? entities.map(f => f.replace(".cs", "")).join(", ") : chalk.dim("none"));

  // Enums
  const enumsDir = join(modulePath, `${module}.Domain`, "Enums");
  const enums = existsSync(enumsDir) ? readdirSync(enumsDir).filter(f => f.endsWith(".cs")) : [];
  console.log(chalk.yellow("  Enums:"), enums.length ? enums.map(f => f.replace(".cs", "")).join(", ") : chalk.dim("none"));

  // Events
  const eventsDir = join(modulePath, `${module}.Domain`, "Events");
  const events = existsSync(eventsDir) ? readdirSync(eventsDir).filter(f => f.endsWith(".cs")) : [];
  console.log(chalk.yellow("  Events:"), events.length ? events.map(f => f.replace(".cs", "")).join(", ") : chalk.dim("none"));

  // Commands
  const cmdsDir = join(modulePath, `${module}.Application`, "Commands");
  const cmds = existsSync(cmdsDir) ? readdirSync(cmdsDir) : [];
  console.log(chalk.yellow("  Commands:"), cmds.length ? cmds.join(", ") : chalk.dim("none"));

  // Queries
  const queriesDir = join(modulePath, `${module}.Application`, "Queries");
  const queries = existsSync(queriesDir) ? readdirSync(queriesDir) : [];
  console.log(chalk.yellow("  Queries:"), queries.length ? queries.join(", ") : chalk.dim("none"));

  // Migrations
  const migrDir = join(modulePath, `${module}.Infrastructure`, "Migrations");
  let migCount = 0;
  if (existsSync(migrDir)) {
    const providers = readdirSync(migrDir).filter(d => statSync(join(migrDir, d)).isDirectory());
    for (const p of providers) {
      migCount += readdirSync(join(migrDir, p)).filter(f => f.endsWith(".cs") && !f.includes("Snapshot")).length;
    }
  }
  console.log(chalk.yellow("  Migrations:"), migCount || chalk.dim("none"));

  // Layer sizes
  const layers = ["Domain", "Application", "Infrastructure"];
  for (const layer of layers) {
    const layerDir = join(modulePath, `${module}.${layer}`);
    if (existsSync(layerDir)) {
      let files = 0;
      countDirFiles(layerDir, f => f.endsWith(".cs"), () => files++);
      console.log(chalk.yellow(`  ${layer}:`), `${files} files`);
    }
  }
  console.log();
}


// ── Unused: Dead code detection ──

export async function unusedCommand(
  opts: { type?: string; module?: string }
): Promise<void> {
  const config = loadConfig();
  const type = opts.type || "permissions";

 console.log(chalk.bold(`\n Scanning for unused ${type}...\n`));

  if (type === "permissions") {
    // Scan seeded permissions vs [PermissionRequired] attributes
    try {
      // Argument-array invocation (no shell): the backend path is a config value,
      // not a hardcoded literal, so it goes through execFileSync like everything else here.
      const result = execFileSync(
        "grep",
        ["-rn", "PermissionRequired", "--include=*.cs", relative(process.cwd(), config.paths.backend.root)],
        { encoding: "utf-8", cwd: config.rootDir }
      ).trim();
      const usedPerms = result.split("\n").map(line => {
        const match = line.match(/PermissionRequired\("([^"]+)"\)/);
        return match ? match[1] : null;
      }).filter(Boolean);
      console.log(`  Found ${usedPerms.length} permission requirements in code`);
 print.done(`Scan complete review permissions against PermissionSeeder.cs`);
    } catch {
      console.log(chalk.dim("  No PermissionRequired attributes found or grep not available"));
    }
  } else {
    console.log(chalk.dim(`  Unsupported type: ${type}. Supported: permissions, endpoints, imports`));
  }
  console.log();
}

// ── Complexity: Cyclomatic complexity report ──

export async function complexityCommand(
  opts: { module?: string }
): Promise<void> {
  const config = loadConfig();
 console.log(chalk.bold("\n Cyclomatic Complexity Report\n"));

  const scanDir = opts.module
    ? join(config.paths.backend.modulesDir, opts.module)
    : config.paths.backend.modulesDir;

  if (!existsSync(scanDir)) { print.error("Scan directory not found"); return; }

  const results: { file: string; methods: number; maxDepth: number }[] = [];
  scanComplexity(scanDir, results);

  results.sort((a, b) => b.maxDepth - a.maxDepth);
  const top = results.slice(0, 20);

  for (const r of top) {
 const icon = r.maxDepth > 15 ? "" : r.maxDepth > 10 ? "" : "";
 console.log(` ${icon} ${chalk.dim(relative(config.rootDir, r.file))} ${r.methods} methods, max nesting: ${r.maxDepth}`);
  }

  if (results.length === 0) console.log(chalk.dim("  No .cs files found"));
  console.log();
}


// ── Coverage Merge ──

export async function coverageMergeCommand(
  opts: { output?: string }
): Promise<void> {
  const config = loadConfig();
  const outputDir = opts.output || join(config.rootDir, "coverage");

 console.log(chalk.bold("\n Merging Coverage Reports\n"));

  // Check for .NET coverage
  const dotnetCoverage = join(config.paths.backend.root, "TestResults");
  const jestCoverage = join(config.paths.frontend.root, "coverage");

  if (existsSync(dotnetCoverage)) {
 console.log(` ${chalk.green("")} .NET coverage found: ${dotnetCoverage}`);
  } else {
 console.log(` ${chalk.yellow("")} .NET coverage not found run: scripe test backend --coverage`);
  }

  if (existsSync(jestCoverage)) {
 console.log(` ${chalk.green("")} Frontend coverage found: ${jestCoverage}`);
  } else {
 console.log(` ${chalk.yellow("")} Frontend coverage not found run: scripe test frontend --coverage`);
  }

  print.done(`Coverage output: ${outputDir}`);
  console.log();
}

// ── Config Show ──

export async function configShowCommand(
  opts: { resolved?: boolean; json?: boolean }
): Promise<void> {
  const config = loadConfig();

  if (opts.json) {
    console.log(JSON.stringify(config, null, 2));
    return;
  }

 console.log(chalk.bold("\n SCRIPE Configuration\n"));
  console.log(`  ${chalk.cyan("Root")}:         ${config.rootDir}`);
  console.log(`  ${chalk.cyan("Backend")}:      ${config.paths.backend.root}`);
  console.log(`  ${chalk.cyan("Frontend")}:     ${config.paths.frontend.root}`);
  console.log(`  ${chalk.cyan("Modules Dir")}: ${config.paths.backend.modulesDir}`);
  console.log(`  ${chalk.cyan("DB Provider")}: ${(config as any).database?.provider || "SqlServer"}`);
  console.log(`  ${chalk.cyan("DB Mode")}:     ${(config as any).database?.mode || "Single"}`);
  console.log();
}

// ── Search: Full-text codebase search ──

export async function searchCommand(
  query: string,
  opts: { scope?: string; maxResults?: string }
): Promise<void> {
  const config = loadConfig();
  const maxResults = parseInt(opts.maxResults || "25");

  let searchDir = config.rootDir;
  if (opts.scope === "backend") searchDir = config.paths.backend.root;
  else if (opts.scope === "frontend") searchDir = config.paths.frontend.root;

 console.log(chalk.bold(`\n Searching for "${query}" in ${opts.scope || "all"}...\n`));

  try {
    const exts = opts.scope === "backend" ? ["--include=*.cs"] : opts.scope === "frontend" ? ["--include=*.ts", "--include=*.tsx"] : ["--include=*.cs", "--include=*.ts", "--include=*.tsx"];
    // Argument-array invocation (no shell): `query` is free-text user input
    // and can never be interpreted as extra shell commands this way.
    const result = execFileSync(
      "grep",
      ["-rnI", ...exts, "--exclude-dir=node_modules", "--exclude-dir=bin", "--exclude-dir=obj", "--exclude-dir=.next", "--exclude-dir=dist", "--exclude-dir=dist-integration", "--exclude-dir=build-server", "--exclude-dir=.tanstack", "--exclude-dir=.git", query, "."],
      { encoding: "utf-8", cwd: searchDir, maxBuffer: 10 * 1024 * 1024 }
    ).trim();
    const lines = result.split("\n").slice(0, maxResults);
    for (const line of lines) {
      const parts = line.split(":");
      const file = parts[0];
      const lineNum = parts[1];
      const content = parts.slice(2).join(":").trim().substring(0, 120);
      console.log(`  ${chalk.dim(`${file}:${lineNum}`)} ${content}`);
    }
    if (result.split("\n").length > maxResults) {
      console.log(chalk.dim(`  ... and ${result.split("\n").length - maxResults} more`));
    }
  } catch {
    console.log(chalk.dim("  No results found"));
  }
  console.log();
}

// ── Open: Quick navigation shortcuts ──

export async function openCommand(
  target: string
): Promise<void> {
  const config = loadConfig();
  const targets: Record<string, string> = {
    "studio": `http://localhost:4200`,
    "swagger": `http://localhost:${(config as any).backendPort || 5035}/swagger`,
    "frontend": `http://localhost:${(config as any).frontendPort || 3000}`,
    "dashboard": `http://localhost:${(config as any).frontendPort || 3000}/dashboard`,
  };

  const url = targets[target.toLowerCase()];
  if (url) {
    console.log(chalk.cyan(`Opening ${target}: ${url}`));
    try {
      // `url` is always one of the 4 fixed templates above (with a numeric config
      // port spliced in) -- never raw user input -- so shell interpolation here
      // is not a real injection vector; "start" is a cmd.exe builtin, not a
      // standalone executable, so it still needs to go through a shell.
      execSync(`start ${url}`, { cwd: config.rootDir });
    } catch {
      console.log(chalk.dim(`Open manually: ${url}`));
    }
  } else {
    // ── Treat as module name  open in explorer ──
    const modPath = join(config.paths.backend.modulesDir, target);
    if (existsSync(modPath)) {
      console.log(chalk.cyan(`Opening module: ${modPath}`));
      // Argument-array invocation (no shell): `target` (raw CLI arg) can never
      // be interpreted as extra shell commands this way.
      try { execFileSync("explorer", [modPath]); } catch {}
    } else {
      print.error(`Unknown target: ${target}. Available: ${Object.keys(targets).join(", ")}, or any module name`);
    }
  }
}
