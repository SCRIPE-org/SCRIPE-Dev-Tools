/**
 * Extended database commands:
 * scripe db compare / snapshot / history / generate-seed / anonymize / export / import
 */

import chalk from "chalk";
import { loadConfig } from "../config/scripe-config.js";
import { existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync, statSync } from "fs";
import { join, relative } from "path";
import { execSync, execFileSync } from "child_process";
import * as print from "../utils/printer.js";
import { resolveEnvironment, ensureRestore, detectDatabaseProviderForEnv } from "../utils/resolve-environment.js";
import { cleanEnv } from "../utils/runner.js";
import { assertSafeName, toPascalCase } from "../utils/naming.js";
import { discoverEfTargets, getCoreInfraDir, resolveEfModuleTarget } from "./db.js";

// ── DB Compare ──

export async function dbCompareCommand(
  source: string, target: string,
  opts: { module?: string }
): Promise<void> {
 console.log(chalk.bold("\n Database Schema Comparison\n"));
  console.log(`  Source: ${chalk.cyan(source)}`);
  console.log(`  Target: ${chalk.cyan(target)}`);
  if (opts.module) console.log(`  Module: ${chalk.cyan(opts.module)}`);
  print.warn("Not yet implemented as a real diff: listing local migration-file counts only; <source>/<target> aren't connected to.");

  // Compare migration files to detect drift
  const config = loadConfig();
  const targets = opts.module
    ? [resolveEfModuleTarget(config, opts.module)]
    : discoverEfTargets(config.paths.backend.modulesDir, getCoreInfraDir(config));

  for (const target of targets) {
    const migDir = join(target.moduleDir, "Migrations");
    if (!existsSync(migDir)) continue;
    const providers = readdirSync(migDir).filter((d) => {
      try { return statSync(join(migDir, d)).isDirectory(); } catch { return false; }
    });
    for (const provider of providers) {
      const migs = readdirSync(join(migDir, provider)).filter(f => f.endsWith(".cs") && !f.includes("Snapshot"));
      console.log(`  ${chalk.yellow(target.module)}/${provider}: ${migs.length} migrations`);
    }
  }
  print.done("Compare analysis complete");
  console.log();
}

// ── DB Snapshot ──

import { executeDbBackup } from "./db-backup-restore.js";

export async function dbSnapshotCommand(
  opts: { module?: string; env?: string; role?: "migrator" | "runtime" }
): Promise<void> {
  const config = loadConfig();
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-").substring(0, 19);
  const snapshotDir = join(config.rootDir, "backups", `snapshot-${timestamp}`);

  console.log(chalk.bold("\n Creating Database Snapshot\n"));
  mkdirSync(snapshotDir, { recursive: true });

  try {
    if (opts.module) {
      assertSafeName(opts.module, "module name");
      console.log(`  Module: ${chalk.cyan(opts.module)}`);
    }
    await executeDbBackup({
      module: opts.module,
      all: !opts.module,
      output: snapshotDir,
      env: opts.env,
      role: opts.role,
    });
    print.done(`Snapshot saved to: ${snapshotDir}`);
  } catch (err: any) {
    print.error(`Snapshot failed: ${err.message}`);
    process.exitCode = 1;
  }
  console.log();
}

// ── DB History ──

export async function dbHistoryCommand(
  opts: { module?: string }
): Promise<void> {
  const config = loadConfig();
 console.log(chalk.bold("\n Migration History\n"));

  const targets = opts.module
    ? [resolveEfModuleTarget(config, opts.module)]
    : discoverEfTargets(config.paths.backend.modulesDir, getCoreInfraDir(config));

  for (const target of targets) {
    console.log(`  ${chalk.cyan.bold(target.module)}`);
    const migDir = join(target.moduleDir, "Migrations");
    if (!existsSync(migDir)) {
      console.log(chalk.dim("    No migrations directory"));
      continue;
    }

    const providers = readdirSync(migDir).filter(d => {
      try { return statSync(join(migDir, d)).isDirectory(); } catch { return false; }
    });

    for (const provider of providers) {
      const migs = readdirSync(join(migDir, provider))
        .filter(f => f.endsWith(".cs") && !f.includes("Snapshot") && !f.includes("Designer"))
        .sort();

      console.log(`    ${chalk.yellow(provider)} (${migs.length} migrations)`);
      for (const mig of migs) {
        const match = mig.match(/^(\d{14})_(.+)\.cs$/);
        if (match) {
          const ts = match[1];
          const name = match[2];
          const date = `${ts.substring(0, 4)}-${ts.substring(4, 6)}-${ts.substring(6, 8)} ${ts.substring(8, 10)}:${ts.substring(10, 12)}`;
          console.log(`      ${chalk.dim(date)} ${name}`);
        } else {
          console.log(`      ${mig.replace(".cs", "")}`);
        }
      }
    }
    console.log();
  }
}

// ── DB Generate Seed ──

export async function dbGenerateSeedCommand(
  module: string, entity: string,
  opts: { dryRun?: boolean }
): Promise<void> {
  assertSafeName(module, "module name");
  assertSafeName(entity, "entity name");

  const config = loadConfig();
  const modulesDir = config.paths.backend.modulesDir;
  let moduleName = toPascalCase(module);
  if (existsSync(modulesDir)) {
    const matched = readdirSync(modulesDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .find((d) => d.toLowerCase() === module.toLowerCase());
    if (matched) moduleName = matched;
  }

  const entityName = toPascalCase(entity);
  const infraDir = join(modulesDir, moduleName, `${moduleName}.Infrastructure`);
  if (!existsSync(infraDir)) {
    print.error(`Module infrastructure directory not found: ${infraDir}`);
    process.exitCode = 1;
    return;
  }

  const seederClass = `${entityName}DevDataSeeder`;
  const seederFile = join(infraDir, "Persistence", "Seeding", `${seederClass}.cs`);
  const infraDiFile = join(infraDir, "DependencyInjection.cs");

  console.log(chalk.bold(`\n Generating Seeder for ${moduleName}.${entityName}\n`));

  const content = `using Core.Infrastructure.Architecture;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using ${moduleName}.Domain.Entities;
using ${moduleName}.Infrastructure.Persistence;

namespace ${moduleName}.Infrastructure.Persistence.Seeding;

/// <summary>
/// Development/UAT data seeder for ${entityName} — auto-discovered by DevDataSeederRunner.
/// </summary>
public class ${seederClass} : IModuleDevDataSeeder
{
    public string ModuleName => "${moduleName}";
    public int Order => 100;

    public async Task SeedDevAsync(IServiceProvider serviceProvider, CancellationToken ct = default)
    {
        var logger = serviceProvider
            .GetRequiredService<ILoggerFactory>()
            .CreateLogger<${seederClass}>();

        using var scope = serviceProvider.CreateScope();
        var context = scope.ServiceProvider.GetRequiredService<${moduleName}DbContext>();

        if (await context.Set<${entityName}>().IgnoreQueryFilters().AnyAsync(ct))
        {
            logger.LogInformation("${entityName} dev data already exists, skipping seed.");
            return;
        }

        logger.LogInformation("Seeding ${entityName} dev data...");

        var items = GetSeedData();
        if (items.Count > 0)
        {
            await context.Set<${entityName}>().AddRangeAsync(items, ct);
            await context.SaveChangesAsync(ct);
        }

        logger.LogInformation("Seeded {Count} ${entityName} dev record(s).", items.Count);
    }

    /// <summary>Rows to seed in non-production environments. Override to supply dev/UAT data.</summary>
    protected virtual IReadOnlyList<${entityName}> GetSeedData() => Array.Empty<${entityName}>();
}
`;

  if (opts.dryRun) {
    print.dryRunBanner();
    print.fileAction("CREATE", seederFile);
    if (existsSync(infraDiFile)) {
      print.fileAction("MODIFY", infraDiFile, `register IModuleDevDataSeeder -> ${seederClass}`);
    }
    return;
  }

  const dir = join(seederFile, "..");
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  writeFileSync(seederFile, content, "utf-8");
  print.done(`Created ${seederClass}`);
  print.fileAction("CREATE", seederFile);

  if (existsSync(infraDiFile)) {
    let diContent = readFileSync(infraDiFile, "utf-8");
    if (!diContent.includes(seederClass)) {
      const returnServicesRegex = /(\r?\n\s*return\s+services\s*;)/;
      if (returnServicesRegex.test(diContent)) {
        const nl = diContent.includes("\r\n") ? "\r\n" : "\n";
        const diLine = `${nl}        // Dev Data Seeder: ${entityName}${nl}        services.AddScoped<IModuleDevDataSeeder, ${seederClass}>();${nl}`;
        diContent = diContent.replace(returnServicesRegex, `${diLine}$1`);
        if (!diContent.includes("using Core.Infrastructure.Architecture;")) {
          diContent = `using Core.Infrastructure.Architecture;${nl}` + diContent;
        }
        if (!diContent.includes(`using ${moduleName}.Infrastructure.Persistence.Seeding;`)) {
          diContent = `using ${moduleName}.Infrastructure.Persistence.Seeding;${nl}` + diContent;
        }
        writeFileSync(infraDiFile, diContent, "utf-8");
        print.fileAction("MODIFY", infraDiFile, `auto-wired ${seederClass} as IModuleDevDataSeeder`);
      }
    }
  } else {
    print.warn(`Register in ${moduleName}.Infrastructure/DependencyInjection.cs:`);
    print.warn(`  services.AddScoped<IModuleDevDataSeeder, ${seederClass}>();`);
  }
}

// ── DB Anonymize ──

export async function dbAnonymizeCommand(
  opts: { module?: string; dryRun?: boolean }
): Promise<void> {
 console.log(chalk.bold("\n Database Anonymization\n"));

  if (opts.dryRun) {
 console.log(chalk.yellow(" DRY RUN would anonymize:"));
 console.log(" Name columns Faker names");
 console.log(" Email columns user{n}@example.com");
 console.log(" Phone columns +1-555-000-{n}");
 console.log(" Address columns 123 Test St");
    return;
  }

 console.log(chalk.yellow(" This will scramble PII data in your LOCAL database"));
  console.log(chalk.dim("  Run with --dry-run first to preview changes"));
 print.warn("Anonymization requires manual SQL scripts generate with: scripe db export --format sql");
  console.log();
}

// ── DB Export ──

export async function dbExportCommand(
  opts: { module?: string; format?: string; output?: string; env?: string }
): Promise<void> {
  const config = loadConfig();
  ensureRestore();
  const format = opts.format || "json";
  const outputDir = opts.output || join(config.rootDir, "exports");
  const resolved = resolveEnvironment(opts.env);

  console.log(chalk.bold(`\n Exporting Database (${format}) [${resolved.label}]\n`));

  if (!existsSync(outputDir)) mkdirSync(outputDir, { recursive: true });

  if (opts.module) {
    console.log(`  Module: ${chalk.cyan(opts.module)}`);
  }

  try {
    const provider = detectDatabaseProviderForEnv(config.paths.backend.hostDir, opts.env);
    // Use dotnet ef dbcontext script for SQL export
    if (format === "sql") {
      const target = resolveEfModuleTarget(config, opts.module || "Identity");
      const mod = target.module;
      const infraDir = target.moduleDir;
      const contextName = `${provider}${mod}DbContext`;
      const outFile = join(outputDir, `${mod}-schema.sql`);
      console.log(`  Generating SQL schema for ${mod} (${provider})...`);
      // Argument-array invocation (no shell): `infraDir`/`outFile` can never be
      // interpreted as extra shell commands this way.
      execFileSync(
        "dotnet",
        ["ef", "dbcontext", "script", "--project", infraDir, "--startup-project", config.paths.backend.hostDir, "--context", contextName, "--output", outFile],
        {
          cwd: config.paths.backend.root,
          encoding: "utf-8",
          stdio: "pipe",
          env: { ...cleanEnv(), ...resolved.envVars }
        }
      );
      print.done(`Schema exported to: ${outFile}`);
    } else {
      print.done(`Export directory: ${outputDir}`);
      print.warn("JSON export requires running the application's export endpoint");
    }
  } catch (err: any) {
    print.error(`Export failed: ${err.message}`);
  }
  console.log();
}

// ── DB Import ──

export async function dbImportCommand(
  file: string,
  opts: { module?: string }
): Promise<void> {
 console.log(chalk.bold("\n Importing Database\n"));
  console.log(`  File: ${chalk.cyan(file)}`);
  if (opts.module) console.log(`  Module: ${chalk.cyan(opts.module)}`);

  if (!existsSync(file)) {
    print.error(`File not found: ${file}`);
    return;
  }

  print.warn("Database import requires direct SQL execution or API endpoint");
 print.done("File validated use your database tool to import");
  console.log();
}
