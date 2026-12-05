/**
 * scripe db seed / scripe db reseed / scripe db reset / scripe db status / scripe db backup
 * Extended database lifecycle commands
 */

import chalk from "chalk";
import { loadConfig } from "../config/scripe-config.js";
import { existsSync, readdirSync } from "fs";
import { join } from "path";
import { tryRunFile } from "../utils/runner.js";
import { assertSafeName } from "../utils/naming.js";
import * as print from "../utils/printer.js";
import { resolveEnvironment, ensureRestore, detectDatabaseProviderForEnv, type EnvironmentInfo } from "../utils/resolve-environment.js";

import { executeWithTelemetry, getActiveTheme } from "../ui/index.js";
import { resolveDiagnosticFlags } from "../config/scripe-config.js";
import { StepTree } from "../ui/engine/step-manager.js";
import { renderScorecard } from "../ui/engine/scorecard.js";
import { discoverEfTargets, getCoreInfraDir, resolveEfModuleTarget, type EfCheckTarget } from "./db.js";

function isProductionTarget(envOpt: string | undefined, resolved: EnvironmentInfo): boolean {
      const explicitEnv = (envOpt || "").trim().toLowerCase();
      if (explicitEnv === "production" || explicitEnv === "prod") {
            return true;
      }

      const resolvedEnv = (resolved.aspnetEnv || "").trim().toLowerCase();
      if (resolvedEnv === "production" || resolvedEnv === "prod") {
            return true;
      }

      if (!envOpt) {
            const aspEnv = (process.env.ASPNETCORE_ENVIRONMENT || "").trim().toLowerCase();
            const dotnetEnv = (process.env.DOTNET_ENVIRONMENT || "").trim().toLowerCase();
            const genericEnv = (process.env.ENVIRONMENT || "").trim().toLowerCase();
            if (
                  aspEnv === "production" || aspEnv === "prod" ||
                  dotnetEnv === "production" || dotnetEnv === "prod" ||
                  genericEnv === "production" || genericEnv === "prod"
            ) {
                  return true;
            }
      }

      return false;
}

function resolveCanonicalModuleName(config: any, requestedModule: string): string {
      assertSafeName(requestedModule, "module name");
      if (requestedModule.toLowerCase() === "core" && existsSync(getCoreInfraDir(config))) {
            return "Core";
      }
      const modulesDir = config.paths?.backend?.modulesDir;
      if (!modulesDir || !existsSync(modulesDir)) {
            return requestedModule;
      }

      const existing = readdirSync(modulesDir, { withFileTypes: true })
            .filter((d: any) => d.isDirectory())
            .map((d: any) => d.name);

      if (existing.length === 0) {
            return requestedModule;
      }

      const matched = existing.find((name: string) => name.toLowerCase() === requestedModule.toLowerCase());
      if (!matched) {
            throw new Error(`Module "${requestedModule}" not found in ${modulesDir}. Available: ${existing.join(", ")}`);
      }

      return matched;
}

// ── DB Seed ──

export interface DbSeedOptions {
      module?: string;
      dev?: boolean;
      reset?: boolean;
      verifyIdempotent?: boolean;
      dryRun?: boolean;
      env?: string;
      showErrors?: boolean;
      showWarnings?: boolean;
      showSummary?: boolean;
      verbose?: boolean;
}

/**
 * Executes database seeding (single pass or 2x idempotency check) and returns
 * `{ ok, exitCode }` cleanly without mutating `process.exit`, so orchestrators
 * like `scripe check` can compose it safely.
 */
export async function runDbSeed(opts: DbSeedOptions): Promise<{ ok: boolean; exitCode: number }> {
      const config = loadConfig();
      const resolved = resolveEnvironment(opts.env);

      if (isProductionTarget(opts.env, resolved)) {
            if (opts.reset) {
                  print.error("Database reset/reseed is permanently disabled for production environments.");
                  return { ok: false, exitCode: 1 };
            }
            if (opts.dev) {
                  print.error("Development data seeding (--dev) is permanently disabled for production environments.");
                  return { ok: false, exitCode: 1 };
            }
            if (opts.verifyIdempotent) {
                  print.error("Idempotent seed verification (--verify-idempotent) is permanently disabled for production environments.");
                  return { ok: false, exitCode: 1 };
            }
      }

      if (opts.reset) {
            print.error("The '--reset' flag on 'scripe db seed' has been removed because in-place truncation is unsafe. Use 'scripe db reset -m <module> --confirm' or 'scripe db reseed -m <module> --confirm'.");
            return { ok: false, exitCode: 1 };
      }

      let targetModule: string | undefined;
      if (opts.module) {
            try {
                  targetModule = resolveCanonicalModuleName(config, opts.module);
            } catch (err: any) {
                  print.error(err.message);
                  return { ok: false, exitCode: 1 };
            }
      }

      if (opts.dryRun) {
            print.dryRunBanner();
            console.log(`  Would run database seeders (${resolved.label})`);
            console.log(`  Scope: ${targetModule ?? "ALL modules"}`);
            if (opts.dev) console.log(`  Including: DevDataSeeders (development/UAT test data)`);
            if (opts.verifyIdempotent) console.log(`  Mode: 2x consecutive idempotent seed verification (Pass 1/2 -> Pass 2/2)`);
            return { ok: true, exitCode: 0 };
      }

      ensureRestore();

      const seedFlags: string[] = ["--seed"];
      if (targetModule) seedFlags.push(`--seed-module=${targetModule}`);
      if (opts.dev) seedFlags.push("--seed-dev");

      const diagFlags = resolveDiagnosticFlags(opts);
      const passes = opts.verifyIdempotent ? 2 : 1;

      for (let pass = 1; pass <= passes; pass++) {
            const passLabel = passes > 1 ? ` [Idempotency Pass ${pass}/${passes}]` : "";
            const res = await executeWithTelemetry({
                  title: `SCRIPE Database Seeding — [${resolved.label.toUpperCase()}]${passLabel}`,
                  command: "dotnet",
                  args: ["run", "--no-launch-profile", "--", ...seedFlags],
                  mode: "dotnet-run",
                  cwd: config.paths.backend.hostDir,
                  env: resolved.envVars,
                  totalEstimatedSteps: targetModule ? 4 : 20,
                  showErrors: diagFlags.showErrors,
                  showWarnings: diagFlags.showWarnings,
                  showSummary: diagFlags.showSummary,
                  verbose: opts.verbose,
            });

            if (!res.ok) {
                  if (passes > 1) {
                        print.error(`Idempotent seed verification failed on pass ${pass}/${passes}.`);
                  }
                  return { ok: false, exitCode: res.exitCode || 1 };
            }
      }

      return { ok: true, exitCode: 0 };
}

export async function dbSeedCommand(opts: DbSeedOptions): Promise<void> {
      const result = await runDbSeed(opts);
      if (!result.ok) {
            process.exitCode = result.exitCode;
            if (opts.verifyIdempotent || (!opts.reset && !opts.dev && opts.module === undefined)) {
                  process.exit(result.exitCode);
            }
            // Preserve non-throwing exitCode semantics for guard paths while failing dotnet execution immediately
            if (result.exitCode !== 1) {
                  process.exit(result.exitCode);
            }
      }
}

// ── DB Reseed ──

export async function dbReseedCommand(opts: {
      module?: string;
      all?: boolean;
      dev?: boolean;
      confirm?: boolean;
      dryRun?: boolean;
      env?: string;
      showErrors?: boolean;
      showWarnings?: boolean;
      showSummary?: boolean;
      verbose?: boolean;
}): Promise<void> {
      return dbResetCommand(opts);
}

// ── DB Reset ──

export async function dbResetCommand(opts: {
      module?: string;
      all?: boolean;
      dev?: boolean;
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

      if (opts.module && opts.all) {
            print.error("Cannot specify both -m/--module and --all.");
            process.exitCode = 1;
            return;
      }

      if (isProductionTarget(opts.env, resolved)) {
            print.error("Database reset is permanently disabled for production environments.");
            process.exitCode = 1;
            return;
      }

      let targetModule: string | undefined;
      if (opts.module) {
            try {
                  targetModule = resolveCanonicalModuleName(config, opts.module);
            } catch (err: any) {
                  print.error(err.message);
                  process.exitCode = 1;
                  return;
            }
      }

      const targets = getTargetEfContexts(config, targetModule, opts.all);

      if (opts.dryRun) {
            print.dryRunBanner();
            console.log(`  Would reset module-owned schemas for: ${targets.map((t) => t.module).join(", ")} (${resolved.label})`);
            console.log(`  Steps:`);
            console.log(`    1. Roll back each selected module to migration 0`);
            console.log(`    2. Reapply that module's migrations`);
            console.log(`    3. Run seeders${opts.dev ? " (including dev data)" : ""}`);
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

      for (const target of targets) {
            const mod = target.module;
            const infraDir = target.moduleDir;
            if (!existsSync(infraDir)) { print.warn(`Module ${mod} not found, skipping`); continue; }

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

      // 3. Run seeders (module-scoped when -m is given, full when --all is given)
      await dbSeedCommand({
            module: targetModule,
            dev: opts.dev,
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
      const targets = getTargetEfContexts(config, opts.module, opts.all);
      const apiProjectDir = config.paths.backend.hostDir;
      const provider = detectDatabaseProviderForEnv(apiProjectDir, opts.env);

      if (opts.module && (targets.length === 0 || !existsSync(targets[0].moduleDir))) {
            print.error(`EF Core persistence project not found for module "${opts.module}".`);
            process.exitCode = 1;
            return;
      }

      const results: {
            module: string;
            status: "verified" | "unknown";
            error?: string;
            migrations: { name: string; applied: boolean | null }[];
      }[] = [];
      let hasUnknownStatus = false;

      print.header("Migration Status", `[${resolved.label}]`);

      for (const target of targets) {
            const mod = target.module;
            const infraDir = target.moduleDir;
            if (!existsSync(infraDir)) continue;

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
                  const rawLines = (result.output || "")
                        .split(/\r?\n/)
                        .map((l) => l.trim())
                        .filter(Boolean);
                  const detail = rawLines.find((l) => /error|exception|unable|failed|not found|timed out/i.test(l)) || rawLines[0];
                  const errorMsg = detail
                        ? `EF Core could not list migration status for ${mod}: ${detail}`
                        : "EF Core could not list migration status for this module.";
                  if (!opts.json) {
                        console.log(chalk.red(`  ${mod}: Failed to list migrations${detail ? ` — ${detail}` : ""}`));
                  }
                  results.push({
                        module: mod,
                        status: "unknown",
                        error: errorMsg,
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

function getTargetEfContexts(config: any, module?: string, all?: boolean): EfCheckTarget[] {
      if (module) {
            return [resolveEfModuleTarget(config, module)];
      }
      if (all) {
            return discoverEfTargets(config.paths.backend.modulesDir, getCoreInfraDir(config));
      }
      return [];
}
