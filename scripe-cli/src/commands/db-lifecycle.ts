/**
 * scripe db seed / scripe db reset / scripe db status / scripe db backup
 * Extended database lifecycle commands
 */

import chalk from "chalk";
import { loadConfig } from "../config/scripe-config.js";
import { existsSync, readFileSync, mkdirSync, readdirSync } from "fs";
import { join } from "path";
import { run, tryRun, tryRunFile } from "../utils/runner.js";
import { assertSafeName } from "../utils/naming.js";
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
      const resolved = resolveEnvironment(opts.env);

      if (!opts.module && !opts.all) {
            print.error("Specify -m <module> or --all");
            process.exitCode = 1;
            process.exit(1);
            return;
      }

      const targetEnv = (opts.env || resolved.aspnetEnv || "").toLowerCase();
      if (targetEnv === "production" || targetEnv === "prod") {
            print.error("Database reset is permanently disabled for production environments.");
            process.exitCode = 1;
            return;
      }

      const modules = getTargetModules(config, opts.module, opts.all);

      if (opts.dryRun) {
            print.dryRunBanner();
            console.log(`  Would reset module-owned schemas for: ${modules.join(", ")} (${resolved.label})`);
            console.log(`  Steps:`);
            console.log(`    1. Roll back each selected module to migration 0`);
            console.log(`    2. Reapply that module's migrations`);
            console.log(`    3. Run seeders`);
            return;
      }

      if (!opts.confirm) {
            print.warn("This will rebuild all migration-owned data for the selected module(s)! Use --confirm to proceed.");
            process.exitCode = 1;
            process.exit(1);
            return;
      }

      ensureRestore();
      const apiProjectDir = config.paths.backend.hostDir;
      const provider = detectDatabaseProviderForEnv(apiProjectDir, opts.env);

      const diagFlags = resolveDiagnosticFlags(opts);

      for (const mod of modules) {
            const infraDir = getInfraDir(config, mod);
            if (!infraDir) { print.warn(`Module ${mod} not found, skipping`); continue; }

            const contextName = `${provider}${mod}DbContext`;

            // Roll back only this module's migration history. A physical database may contain
            // multiple module schemas, so `dotnet ef database drop` here would erase unrelated
            // modules whenever SCRIPE runs in single-database mode.
            const rollbackResult = await executeWithTelemetry({
                  title: `Reset [Roll Back Module Migrations]: ${mod} (${provider})`,
                  command: "dotnet",
                  args: [
                        "ef", "database", "update", "0",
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
            if (!rollbackResult.ok) {
                  process.exitCode = rollbackResult.exitCode || 1;
                  return;
            }

            // Reapply the selected module's migrations after its own Down operations complete.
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
      if (opts.module) assertSafeName(opts.module, "module name");
      const config = loadConfig();
      ensureRestore();
      const resolved = resolveEnvironment(opts.env);
      const modules = getTargetModules(config, opts.module, opts.all);
      const apiProjectDir = config.paths.backend.hostDir;
      const provider = detectDatabaseProviderForEnv(apiProjectDir, opts.env);

      const results: {
            module: string;
            status: "verified" | "unknown";
            error?: string;
            migrations: { name: string; applied: boolean | null }[];
      }[] = [];
      let hasUnknownStatus = false;

      print.header("Migration Status", `[${resolved.label}]`);

      for (const mod of modules) {
            const infraDir = getInfraDir(config, mod);
            if (!infraDir) continue;

            const contextName = `${provider}${mod}DbContext`;
            const result = tryRunFile(
                  "dotnet",
                  [
                        "ef", "migrations", "list",
                        "--project", infraDir,
                        "--startup-project", config.paths.backend.hostDir,
                        "--context", contextName,
                        "--no-build",
                  ],
                  {
                        cwd: config.paths.backend.root,
                        env: resolved.envVars,
                  }
            );

            if (!result.ok) {
                  console.log(chalk.red(`  ${mod}: Failed to list migrations`));
                  results.push({
                        module: mod,
                        status: "unknown",
                        error: "EF Core could not list migration status for this module.",
                        migrations: [],
                  });
                  hasUnknownStatus = true;
                  continue;
            }

            const parsed = parseMigrationStatusOutput(result.output);
            const migrations = parsed.migrations;
            results.push({
                  module: mod,
                  status: parsed.status,
                  ...(parsed.error ? { error: parsed.error } : {}),
                  migrations,
            });
            hasUnknownStatus ||= parsed.status === "unknown";

            if (!opts.json) {
                  const theme = getActiveTheme();
                  const appliedCount = migrations.filter((m) => m.applied).length;
                  const title = `${chalk.bold(mod)} (${provider}) • ${parsed.status === "unknown" ? "status unavailable" : `${appliedCount}/${migrations.length} Applied`}`;
                  const tree = new StepTree(title, theme);
                  for (const m of migrations) {
                        const status = m.applied === null ? "warn" : m.applied ? "success" : "pending";
                        const label = m.applied === null
                              ? `${m.name} [STATUS UNAVAILABLE]`
                              : m.applied ? m.name : `${m.name} [PENDING APPLICATION]`;
                        tree.addStep(label, status);
                  }
                  console.log(tree.render());
            }
      }

      if (opts.json) {
            console.log(JSON.stringify(results, null, 2));
            if (hasUnknownStatus) process.exitCode = 1;
            return;
      }

      // Render Final Themed Audit Scorecard
      const theme = getActiveTheme();
      const allMigrations = results.flatMap((r) => r.migrations);
      const totalPending = allMigrations.filter((m) => m.applied === false).length;
      const totalApplied = allMigrations.filter((m) => m.applied).length;
      const totalUnknown = allMigrations.filter((m) => m.applied === null).length;

      renderScorecard(
            {
                  command: `scripe db status ${opts.module || "--all"}`,
                  durationMs: 0,
                  status: hasUnknownStatus ? "error" : totalPending > 0 ? "warn" : "success",
                  errorsCount: hasUnknownStatus ? Math.max(totalUnknown, results.filter((r) => r.status === "unknown" && r.migrations.length === 0).length) : 0,
                  warningsCount: totalPending,
                  env: resolved.label,
                  provider,
                  notes: [
                        `Analyzed Modules: ${results.length} persistence schemas`,
                        `Migration Status: ${totalApplied} Applied • ${totalPending} Pending • ${totalUnknown} Unknown`,
                        ...(hasUnknownStatus
                              ? ["Action Required: EF Core could not verify migration history for one or more modules; do not treat this status as a pass."]
                              : totalPending > 0
                              ? ["Action Required: Run `scripe db update` to apply pending schema migrations"]
                              : ["100% Schema Parity: All database schemas are fully up to date"]),
                  ],
            },
            theme
      );
}

/**
 * Parse only EF Core migration identifiers. EF can exit successfully while emitting a warning
 * that applied/pending status could not be determined; such output must never be counted as a
 * migration or reported as a verified schema pass.
 */
export function parseMigrationStatusOutput(output: string): {
      status: "verified" | "unknown";
      error?: string;
      migrations: { name: string; applied: boolean | null }[];
} {
      const statusUnavailable = /pending status not shown|unable to determine which migrations have been applied|error occurred while accessing the database|error occurred using the connection to database/i.test(output);
      const migrations = output
            .split(/\r?\n/)
            .map((line) => line.trim())
            .flatMap((line) => {
                  const match = line.match(/^(\d{14}_[A-Za-z0-9_]+)(?:\s+\(Pending\))?$/i);
                  if (!match) return [];
                  const pending = /\(Pending\)$/i.test(line);
                  return [{ name: match[1], applied: statusUnavailable ? null : !pending }];
            });

      if (statusUnavailable) {
            return {
                  status: "unknown",
                  error: "EF Core could not determine which migrations are applied.",
                  migrations,
            };
      }

      if (migrations.length === 0) {
            return {
                  status: "unknown",
                  error: "EF Core returned no recognizable migration identifiers.",
                  migrations,
            };
      }

      return { status: "verified", migrations };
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
