/**
 * scripe db seed / scripe db reset / scripe db status / scripe db backup
 * Extended database lifecycle commands
 */

import chalk from "chalk";
import { loadConfig } from "../config/scripe-config.js";
import { existsSync, readFileSync, mkdirSync, readdirSync } from "fs";
import { join } from "path";
import { run, tryRun } from "../utils/runner.js";
import * as print from "../utils/printer.js";
import { resolveEnvironment, readMergedConfig, ensureRestore, detectDatabaseProviderForEnv } from "../utils/resolve-environment.js";

import { executeWithTelemetry, getActiveTheme } from "../ui/index.js";
import { resolveDiagnosticFlags } from "../config/scripe-config.js";
import { StepTree } from "../ui/engine/step-manager.js";
import { renderScorecard } from "../ui/engine/scorecard.js";

// ── DB Seed ──

export async function dbSeedCommand(opts: {
      module?: string;
      dev?: boolean;
      reset?: boolean;
      dryRun?: boolean;
      env?: string;
      showErrors?: boolean;
      showWarnings?: boolean;
      showSummary?: boolean;
      verbose?: boolean;
}): Promise<void> {
      const config = loadConfig();
      ensureRestore();
      const resolved = resolveEnvironment(opts.env);

      if (opts.dryRun) {
            print.dryRunBanner();
            console.log(`  Would run database seeders (${resolved.label})`);
            if (opts.module) console.log(`  Module: ${opts.module}`);
            if (opts.dev) console.log(`  Including: DevSeeder (fake/test data)`);
            if (opts.reset) console.log(`  Action: Truncate tables first, then seed`);
            return;
      }

      const seedFlags: string[] = ["--seed"];
      if (opts.module) seedFlags.push(`--seed-module=${opts.module}`);
      if (opts.dev) seedFlags.push("--seed-dev");
      if (opts.reset) seedFlags.push("--seed-reset");

      const diagFlags = resolveDiagnosticFlags(opts);

      const res = await executeWithTelemetry({
            title: `SCRIPE Database Seeding — [${resolved.label.toUpperCase()}]`,
            command: "dotnet",
            args: ["run", "--no-launch-profile", "--", ...seedFlags],
            mode: "dotnet-run",
            cwd: config.paths.backend.hostDir,
            env: resolved.envVars,
            totalEstimatedSteps: opts.module ? 4 : 20,
            showErrors: diagFlags.showErrors,
            showWarnings: diagFlags.showWarnings,
            showSummary: diagFlags.showSummary,
            verbose: opts.verbose,
      });

      if (!res.ok) {
            process.exit(res.exitCode || 1);
      }
}

// ── DB Reset ──

export async function dbResetCommand(opts: {
      module?: string;
      all?: boolean;
      confirm?: boolean;
      dryRun?: boolean;
      env?: string;
      showErrors?: boolean;
      showWarnings?: boolean;
      showSummary?: boolean;
      verbose?: boolean;
}): Promise<void> {
      const config = loadConfig();
      ensureRestore();
      const resolved = resolveEnvironment(opts.env);
      const apiProjectDir = config.paths.backend.hostDir;
      const provider = detectDatabaseProviderForEnv(apiProjectDir, opts.env);

      if (!opts.module && !opts.all) {
            print.error("Specify -m <module> or --all");
            process.exit(1);
      }

      const modules = getTargetModules(config, opts.module, opts.all);

      if (opts.dryRun) {
            print.dryRunBanner();
            console.log(`  Would reset database for: ${modules.join(", ")} (${resolved.label})`);
            console.log(`  Steps:`);
            console.log(`    1. Drop database`);
            console.log(`    2. Apply all migrations`);
            console.log(`    3. Run seeders`);
            return;
      }

      if (!opts.confirm) {
            print.warn("This will DROP and RECREATE the database! Use --confirm to proceed.");
            process.exit(1);
      }

      const diagFlags = resolveDiagnosticFlags(opts);

      for (const mod of modules) {
            const infraDir = getInfraDir(config, mod);
            if (!infraDir) { print.warn(`Module ${mod} not found, skipping`); continue; }

            const contextName = `${provider}${mod}DbContext`;

            // 1. Drop
            const dropResult = await executeWithTelemetry({
                  title: `Reset [Drop Database]: ${mod} (${provider})`,
                  command: "dotnet",
                  args: [
                        "ef", "database", "drop", "--force",
                        "--project", infraDir,
                        "--startup-project", config.paths.backend.hostDir,
                        "--context", contextName
                  ],
                  mode: "dotnet-ef",
                  cwd: config.paths.backend.root,
                  env: resolved.envVars,
                  totalEstimatedSteps: 3,
                  showErrors: diagFlags.showErrors,
                  showWarnings: diagFlags.showWarnings,
                  showSummary: false,
                  verbose: opts.verbose,
            });
            if (!dropResult.ok) {
                  process.exitCode = dropResult.exitCode || 1;
                  return;
            }

            // 2. Update (apply all migrations)
            const migrationResult = await executeWithTelemetry({
                  title: `Reset [Migrate Schema]: ${mod} (${provider})`,
                  command: "dotnet",
                  args: [
                        "ef", "database", "update",
                        "--project", infraDir,
                        "--startup-project", config.paths.backend.hostDir,
                        "--context", contextName
                  ],
                  mode: "dotnet-ef",
                  cwd: config.paths.backend.root,
                  env: resolved.envVars,
                  totalEstimatedSteps: 4,
                  showErrors: diagFlags.showErrors,
                  showWarnings: diagFlags.showWarnings,
                  showSummary: false,
                  verbose: opts.verbose,
            });
            if (!migrationResult.ok) {
                  process.exitCode = migrationResult.exitCode || 1;
                  return;
            }
      }

      // 3. Run seeders
      await dbSeedCommand({
            module: opts.module,
            reset: true,
            env: opts.env,
            showErrors: diagFlags.showErrors,
            showWarnings: diagFlags.showWarnings,
            showSummary: diagFlags.showSummary,
            verbose: opts.verbose,
      });
}

// ── DB Status ──

export async function dbStatusCommand(opts: {
      module?: string;
      all?: boolean;
      json?: boolean;
      env?: string;
}): Promise<void> {
      const config = loadConfig();
      ensureRestore();
      const resolved = resolveEnvironment(opts.env);
      const modules = getTargetModules(config, opts.module, opts.all);
      const apiProjectDir = config.paths.backend.hostDir;
      const provider = detectDatabaseProviderForEnv(apiProjectDir, opts.env);

      const results: { module: string; migrations: { name: string; applied: boolean }[] }[] = [];

      print.header("Migration Status", `[${resolved.label}]`);

      for (const mod of modules) {
            const infraDir = getInfraDir(config, mod);
            if (!infraDir) continue;

            const contextName = `${provider}${mod}DbContext`;
            const result = tryRun(
                  `dotnet ef migrations list --project "${infraDir}" --startup-project "${config.paths.backend.hostDir}" --context ${contextName} --no-build`,
                  { 
                        cwd: config.paths.backend.root,
                        env: resolved.envVars
                  }
            );

            if (!result.ok) {
                  console.log(chalk.red(`  ${mod}: Failed to list migrations`));
                  continue;
            }

            const lines = result.output.split("\n").filter((l) => l.trim());
            const migrations = lines
                  .filter((l) => !l.startsWith("Build") && !l.startsWith("Using") && !l.startsWith("Done"))
                  .map((l) => {
                        const pending = l.includes("(Pending)");
                        const name = l.replace("(Pending)", "").trim();
                        return { name, applied: !pending };
                  });

            results.push({ module: mod, migrations });

            if (!opts.json) {
                  const theme = getActiveTheme();
                  const appliedCount = migrations.filter((m) => m.applied).length;
                  const title = `${chalk.bold(mod)} (${provider}) • ${appliedCount}/${migrations.length} Applied`;
                  const tree = new StepTree(title, theme);
                  for (const m of migrations) {
                        const status = m.applied ? "success" : "pending";
                        const label = m.applied ? m.name : `${m.name} [PENDING APPLICATION]`;
                        tree.addStep(label, status);
                  }
                  console.log(tree.render());
            }
      }

      if (opts.json) {
            console.log(JSON.stringify(results, null, 2));
            return;
      }

      // Render Final Themed Audit Scorecard
      const theme = getActiveTheme();
      const allMigrations = results.flatMap((r) => r.migrations);
      const totalPending = allMigrations.filter((m) => !m.applied).length;
      const totalApplied = allMigrations.filter((m) => m.applied).length;

      renderScorecard(
            {
                  command: `scripe db status ${opts.module || "--all"}`,
                  durationMs: 0,
                  status: totalPending > 0 ? "warn" : "success",
                  errorsCount: 0,
                  warningsCount: totalPending,
                  env: resolved.label,
                  provider,
                  notes: [
                        `Analyzed Modules: ${results.length} persistence schemas`,
                        `Migration Status: ${totalApplied} Applied • ${totalPending} Pending`,
                        ...(totalPending > 0
                              ? ["Action Required: Run `scripe db update` to apply pending schema migrations"]
                              : ["100% Schema Parity: All database schemas are fully up to date"]),
                  ],
            },
            theme
      );
}

// ── DB Backup (delegated) ──

export { dbBackupCommand } from "./db-backup-restore.js";

// ── Helpers ──

function getTargetModules(config: any, module?: string, all?: boolean): string[] {
      if (module) return [module];
      if (all) {
            const modulesDir = config.paths.backend.modulesDir;
            if (!existsSync(modulesDir)) return [];
            return readdirSync(modulesDir, { withFileTypes: true })
                  .filter((d: any) => d.isDirectory())
                  .map((d: any) => d.name);
      }
      return [];
}

function getInfraDir(config: any, module: string): string | null {
      const infraDir = join(config.paths.backend.modulesDir, module, `${module}.Infrastructure`);
      return existsSync(infraDir) ? infraDir : null;
}

function extractDbName(connString: string, provider: string): string | null {
      if (provider === "sqlserver") {
            const match = connString.match(/(?:Database|Initial Catalog)=([^;]+)/i);
            return match ? match[1] : null;
      }
      if (provider === "postgresql") {
            const match = connString.match(/Database=([^;]+)/i);
            return match ? match[1] : null;
      }
      return null;
}
