import { join } from "path";
import { execFileSync } from "child_process";
import { readFileSync, existsSync, readdirSync, statSync } from "fs";
import { loadConfig, resolveDiagnosticFlags } from "../config/scripe-config.js";
import { log } from "../utils/logger.js";
import { toPascalCase, assertSafeName } from "../utils/naming.js";
import { resolveEnvironment, detectDatabaseProviderForEnv, ensureRestore } from "../utils/resolve-environment.js";
import { cleanEnv } from "../utils/runner.js";
import { executeWithTelemetry, renderProgressBar, getActiveTheme, createStepTree, extractActionableError, type ActionableDiagnostic } from "../ui/index.js";

const PROVIDERS = ["SqlServer", "Oracle", "PostgreSql"];

/**
 * If a specific provider is given, validate it and return as single-item array.
 * Otherwise return all providers.
 */
function resolveProviders(providerOpt?: string): string[] {
      if (!providerOpt) return PROVIDERS;
      const match = PROVIDERS.find(p => p.toLowerCase() === providerOpt.toLowerCase());
      if (!match) {
            log.error(`Unknown provider "${providerOpt}". Must be one of: ${PROVIDERS.join(", ")}`);
            process.exit(1);
      }
      return [match];
}

export async function dbAddMigrationCommand(
      name: string,
      moduleNameRaw: string,
      providerOpt?: string,
      envFlag?: string,
      noBuild = false,
) {
      assertSafeName(name, "migration name");
      assertSafeName(moduleNameRaw, "module name");
      const moduleName = toPascalCase(moduleNameRaw);
      const config = loadConfig();
      ensureRestore();

      const providers = resolveProviders(providerOpt);
      const resolved = resolveEnvironment(envFlag);

 log.header(`SCRIPE CLI DB Add-Migration: ${name} for ${moduleName} (${resolved.label})`);

      const moduleDir = join(config.paths.backend.modulesDir, moduleName, `${moduleName}.Infrastructure`);
      const apiProjectDir = config.paths.backend.hostDir;

      for (const provider of providers) {
            const contextName = `${provider}${moduleName}DbContext`;
            const outputDir = `Migrations/${provider}`;
            const args = ["ef", "migrations", "add", name, "--project", moduleDir, "--startup-project", apiProjectDir, "--context", contextName, "--output-dir", outputDir];
            if (noBuild) args.push("--no-build");

            const res = await executeWithTelemetry({
                  title: `EF Core Migration Add [${provider} • ${moduleName}]`,
                  command: "dotnet",
                  args,
                  mode: "dotnet-ef",
                  env: { ...cleanEnv(), ...resolved.envVars },
            });
            if (!res.ok) {
                  log.error(`Failed to generate ${provider} migration.`);
                  process.exit(1);
            }
      }

      log.summary("Multi-Database Migrations added successfully!", [
            { label: "Providers", value: providers.join(", ") },
            { label: "Migration Name", value: name }
      ]);
}

export async function dbRemoveMigrationCommand(moduleNameRaw: string, providerOpt?: string, envFlag?: string, force = false, noBuild = false) {
      assertSafeName(moduleNameRaw, "module name");
      const moduleName = toPascalCase(moduleNameRaw);
      const config = loadConfig();
      ensureRestore();

      const apiProjectDir = config.paths.backend.hostDir;
      const moduleDir = join(config.paths.backend.modulesDir, moduleName, `${moduleName}.Infrastructure`);
      const resolved = resolveEnvironment(envFlag);

 log.header(`SCRIPE CLI DB Remove-Migration for ${moduleName} (${resolved.label})`);

      // ── Single provider mode ──
      if (providerOpt) {
            const providers = resolveProviders(providerOpt);
            const provider = providers[0];

 log.info(`Removing latest migration for ${provider}...${force ? " (explicit force requested)" : ""}`);

            const contextName = `${provider}${moduleName}DbContext`;
            const args = buildDatabaseRemoveMigrationEfArgs({
                  moduleDir,
                  apiProjectDir,
                  contextName,
                  force,
                  noBuild,
            });

            const res = await executeWithTelemetry({
                  title: `EF Core Migration Remove [${provider} • ${moduleName}]`,
                  command: "dotnet",
                  args,
                  mode: "dotnet-ef",
                  env: { ...cleanEnv(), ...resolved.envVars },
            });
            if (!res.ok) {
                  log.error(`Failed to remove ${provider} migration.`);
                  process.exit(1);
            }

            log.summary("Migration removed successfully!", [
                  { label: "Provider", value: provider },
            { label: "Force", value: force ? "Yes (explicit)" : "No" }
            ]);
            return;
      }

      // ── All providers mode (existing behavior) ──
      if (shouldRefuseUnforcedAllProviderMigrationRemoval(providerOpt, force)) {
            log.error("Refusing an all-provider removal without --force because a later provider failure could leave earlier migrations removed. Use -p to remove providers individually, or pass --force only when rollback across selected providers is intended.");
            process.exit(1);
      }

      const activeProvider = detectDatabaseProviderForEnv(apiProjectDir, envFlag);

      // 1. Remove from active provider first unless the caller explicitly skips EF's database check.
      const activeContextName = `${activeProvider}${moduleName}DbContext`;
      const activeArgs = buildDatabaseRemoveMigrationEfArgs({
            moduleDir,
            apiProjectDir,
            contextName: activeContextName,
            force,
            noBuild,
      });

      const activeRes = await executeWithTelemetry({
            title: `EF Core Migration Remove [Active: ${activeProvider} • ${moduleName}]`,
            command: "dotnet",
            args: activeArgs,
            mode: "dotnet-ef",
            env: { ...cleanEnv(), ...resolved.envVars },
      });
      if (!activeRes.ok) {
            log.error(`Failed to remove active provider migration. Please ensure it is reverted from the database first.`);
            process.exit(1);
      }

      // 2. Other providers follow the same explicit-force policy. Without force,
      // EF must verify that the migration is unapplied before removing it.
      for (const provider of PROVIDERS.filter(p => p !== activeProvider)) {
            const contextName = `${provider}${moduleName}DbContext`;
            const args = buildDatabaseRemoveMigrationEfArgs({
                  moduleDir,
                  apiProjectDir,
                  contextName,
                  force,
                  noBuild,
            });

            const res = await executeWithTelemetry({
                  title: `EF Core Migration Remove [${provider} • ${moduleName}]`,
                  command: "dotnet",
                  args,
                  mode: "dotnet-ef",
                  env: { ...cleanEnv(), ...resolved.envVars },
            });
            if (!res.ok) {
                  log.error(`Failed to remove ${provider} migration. Use --force only if database rollback is intended.`);
                  process.exit(1);
            }
      }

      log.summary("Multi-Database Migrations removed successfully!", [
            { label: "Active Provider Checked", value: activeProvider },
            { label: `Other Providers (force: ${force ? "explicit" : "no"})`, value: PROVIDERS.filter(p => p !== activeProvider).join(", ") }
      ]);
}

export function shouldRefuseUnforcedAllProviderMigrationRemoval(providerOpt?: string, force = false): boolean {
      return !providerOpt && !force;
}


export async function dbUpdateCommand(
      moduleNameRaw: string,
      providerOpt: string | undefined,
      migration?: string,
      envFlag?: string,
      confirm?: boolean,
      showErrors?: boolean,
      verbose?: boolean,
      noBuild = false,
) {
      assertSafeName(moduleNameRaw, "module name");
      if (migration) assertSafeName(migration, "migration name");
      const moduleName = toPascalCase(moduleNameRaw);
      const config = loadConfig();
      ensureRestore();

      const apiProjectDir = config.paths.backend.hostDir;
      const provider = providerOpt || detectDatabaseProviderForEnv(apiProjectDir, envFlag);
      const resolved = resolveEnvironment(envFlag);

      if (resolved.aspnetEnv === "Production" && !confirm) {
            log.error(`Refusing to update the PRODUCTION database for "${moduleName}". Use --confirm to proceed.`);
            process.exit(1);
      }

      log.header(`DATABASE SCHEMA UPDATE: ${moduleName.toUpperCase()} (${provider.toUpperCase()})`);

      const moduleDir = join(config.paths.backend.modulesDir, moduleName, `${moduleName}.Infrastructure`);
      const contextName = `${provider}${moduleName}DbContext`;

      const args = buildDatabaseUpdateEfArgs({ migration, moduleDir, apiProjectDir, contextName, noBuild });

      const flags = resolveDiagnosticFlags({ showErrors, verbose });

      const res = await executeWithTelemetry({
            title: `DATABASE SCHEMA UPDATE: ${moduleName.toUpperCase()} (${provider.toUpperCase()})`,
            command: "dotnet",
            args,
            mode: "dotnet-ef",
            cwd: moduleDir,
            env: { ...cleanEnv(), ...resolved.envVars },
            showErrors: flags.showErrors,
            showWarnings: flags.showWarnings,
            showSummary: flags.showSummary,
            verbose,
      });

      if (!res.ok) {
            process.exit(1);
      }
}

export function buildDatabaseUpdateEfArgs({
      migration,
      moduleDir,
      apiProjectDir,
      contextName,
      noBuild = false,
}: {
      migration?: string;
      moduleDir: string;
      apiProjectDir: string;
      contextName: string;
      noBuild?: boolean;
}): string[] {
      const args = ["ef", "database", "update"];
      if (migration) args.push(migration);
      if (noBuild) args.push("--no-build");
      args.push("--project", moduleDir, "--startup-project", apiProjectDir, "--context", contextName);
      return args;
}

export function buildDatabaseRemoveMigrationEfArgs({
      moduleDir,
      apiProjectDir,
      contextName,
      force = false,
      noBuild = false,
}: {
      moduleDir: string;
      apiProjectDir: string;
      contextName: string;
      force?: boolean;
      noBuild?: boolean;
}): string[] {
      const args = ["ef", "migrations", "remove"];
      if (force) args.push("--force");
      if (noBuild) args.push("--no-build");
      args.push("--project", moduleDir, "--startup-project", apiProjectDir, "--context", contextName);
      return args;
}


/**
 * Discover all backend modules by scanning the Modules directory.
 * A valid module has a {Name}.Infrastructure subdirectory.
 */
function discoverModules(modulesDir: string): string[] {
      if (!existsSync(modulesDir)) return [];

      return readdirSync(modulesDir)
            .filter((name) => {
                  const fullPath = join(modulesDir, name);
                  if (!statSync(fullPath).isDirectory()) return false;
                  const infraDir = join(fullPath, `${name}.Infrastructure`);
                  return existsSync(infraDir) && statSync(infraDir).isDirectory();
            })
            .sort();
}

export async function dbUpdateAllCommand(
      providerOpt?: string,
      envFlag?: string,
      confirm?: boolean,
      showErrors?: boolean,
      verbose?: boolean,
) {
      const config = loadConfig();
      ensureRestore();
      const apiProjectDir = config.paths.backend.hostDir;
      const provider = providerOpt || detectDatabaseProviderForEnv(apiProjectDir, envFlag);
      const resolved = resolveEnvironment(envFlag);

      if (resolved.aspnetEnv === "Production" && !confirm) {
            log.error("Refusing to update ALL module databases in PRODUCTION. Use --confirm to proceed.");
            process.exit(1);
      }

      const modules = discoverModules(config.paths.backend.modulesDir);

      if (modules.length === 0) {
            log.error("No modules found in the backend Modules directory.");
            process.exit(1);
      }

      const pipelineStart = Date.now();
      const flags = resolveDiagnosticFlags({ showErrors, verbose });

      log.header(`DATABASE SCHEMA SYNCHRONIZATION — ALL MODULES (${provider.toUpperCase()})`);

      log.info(`Target Environment: ${resolved.label} • Active Provider: ${provider}`);
      log.info(`Discovered ${modules.length} domain modules to synchronize`);
      console.log();

      // Step 1: Build startup project with UTSI telemetry
      const buildRes = await executeWithTelemetry({
            title: "API Host Startup Project Compilation",
            command: "dotnet",
            args: ["build", apiProjectDir, "--nologo"],
            mode: "dotnet-build",
            cwd: apiProjectDir,
            env: { ...cleanEnv(), ...resolved.envVars },
            totalEstimatedSteps: 12,
            showErrors: flags.showErrors,
            showWarnings: flags.showWarnings,
            showSummary: false,
            verbose,
      });

      if (!buildRes.ok) {
            log.error("Failed to compile API startup project.");
            process.exit(1);
      }

      console.log();
      const stepTree = log.stepTree(`Multi-Database Migration Pipeline [${provider}]`);
      const results: {
            module: string;
            success: boolean;
            diagnostic?: ActionableDiagnostic;
            rawError?: string;
      }[] = [];
      const isTTY = Boolean(process.stdout.isTTY);

      for (let idx = 0; idx < modules.length; idx++) {
            const moduleName = modules[idx];
            const moduleDir = join(config.paths.backend.modulesDir, moduleName, `${moduleName}.Infrastructure`);
            const contextName = `${provider}${moduleName}DbContext`;

            const args = ["ef", "database", "update", "--no-build", "--project", moduleDir, "--startup-project", apiProjectDir, "--context", contextName];

            const start = Date.now();
            try {
                  execFileSync("dotnet", args, {
                        stdio: "pipe",
                        env: { ...cleanEnv(), ...resolved.envVars }
                  });
                  const elapsed = Date.now() - start;
                  stepTree.addStep(`[${moduleName}] Schema synchronized (${provider})`, "success", `${elapsed}ms`);
                  results.push({ module: moduleName, success: true });
            } catch (error: any) {
                  const elapsed = Date.now() - start;
                  const stdout = error.stdout ? error.stdout.toString("utf8") : "";
                  const stderr = error.stderr ? error.stderr.toString("utf8") : "";
                  const diagnostic = extractActionableError(stderr, stdout, {
                        module: moduleName,
                        provider,
                        projectPath: moduleDir,
                        command: `dotnet ${args.join(" ")}`,
                  });
                  const offenseSummary = (diagnostic.offense || "Migration execution error").split("\n")[0];
                  stepTree.addStep(`[${moduleName}] Failed: ${offenseSummary}`, "error", `${elapsed}ms`);
                  results.push({
                        module: moduleName,
                        success: false,
                        diagnostic,
                        rawError: (stderr + "\n" + stdout).trim(),
                  });
            }

            const pct = Math.round(((idx + 1) / modules.length) * 100);
            if (isTTY) {
                  const bar = renderProgressBar(pct, {
                        width: 26,
                        label: `Synchronizing: ${idx + 1}/${modules.length} • [${moduleName}]`,
                  });
                  process.stdout.write(`\r  ${bar}`);
            }
      }

      if (isTTY) {
            process.stdout.write(`\r${" ".repeat(85)}\r`);
      }

      console.log();
      console.log(stepTree.render());

      const succeeded = results.filter((r) => r.success);
      const failed = results.filter((r) => !r.success);

      if (failed.length > 0) {
            console.log();
            if (flags.showErrors) {
                  for (const fail of failed) {
                        if (fail.diagnostic) {
                              log.diagnostic({
                                    title: `Database Migration Failed: ${fail.module} (${provider})`,
                                    location: fail.diagnostic.location || join(config.paths.backend.modulesDir, fail.module, `${fail.module}.Infrastructure`),
                                    offense: fail.diagnostic.offense,
                                    suggestion: fail.diagnostic.suggestion,
                                    codeSnippet: fail.diagnostic.rawSnippet || fail.rawError,
                              });
                        }
                  }
            }
      }

      if (flags.showSummary) {
            log.scorecard({
                  command: `scripe db update --all --provider ${provider}`,
                  durationMs: Date.now() - pipelineStart,
                  status: failed.length === 0 ? "success" : "error",
                  errorsCount: failed.length,
                  warningsCount: 0,
                  env: resolved.label,
                  provider: provider,
                  notes: failed.length > 0
                        ? [`Failed module(s): ${failed.map(f => f.module).join(", ")}. Diagnostic callout(s) rendered above.`]
                        : [`All ${succeeded.length} domain modules synchronized successfully.`],
            });
      } else {
            log.summary(`Database Update Complete (${succeeded.length}/${results.length} Modules Synced)`, [
                  { label: "Database Provider", value: provider },
                  { label: "Target Environment", value: resolved.label },
                  { label: "Succeeded Modules", value: `${succeeded.length} / ${results.length}` },
                  { label: "Status", value: failed.length === 0 ? "100% HEALTHY • ZERO MIGRATION ERRORS" : "FAILED" },
                  ...(failed.length > 0
                        ? [{ label: "Failed Modules", value: failed.map((r) => r.module).join(", ") }]
                        : []),
            ]);
      }

      if (failed.length > 0) {
            process.exit(1);
      }
}

/**
 * scripe db diff [-m <module>] [-p <provider>] [-e <env>]
 *
 * Inspects EF Core DbContext model snapshots against compiled domain entities
 * to detect un-migrated schema changes before deployment.
 */
export async function dbDiffCommand(moduleOpt?: string, providerOpt?: string, envFlag?: string) {
      const config = loadConfig();
      ensureRestore();
      const apiProjectDir = config.paths.backend.hostDir;
      const provider = providerOpt || detectDatabaseProviderForEnv(apiProjectDir, envFlag);
      const resolved = resolveEnvironment(envFlag);

      const allModules = discoverModules(config.paths.backend.modulesDir);
      const targetModules = moduleOpt
            ? allModules.filter(m => m.toLowerCase() === moduleOpt.toLowerCase())
            : allModules;

      if (targetModules.length === 0) {
            log.error(moduleOpt ? `Module "${moduleOpt}" not found.` : "No backend modules discovered.");
            process.exit(1);
      }

      log.header(`DATABASE SCHEMA DRIFT & MODEL DIFF INSPECTOR (${provider.toUpperCase()})`);
      log.info(`Target Environment: ${resolved.label} • Active Provider: ${provider}`);
      log.info(`Auditing ${targetModules.length} domain modules for un-migrated model changes...`);
      console.log();

      const theme = getActiveTheme();
      const stepTree = createStepTree("EF Core Model Snapshot vs Entity Alignment");

      const driftedModules: string[] = [];
      const cleanModules: string[] = [];

      for (const mod of targetModules) {
            const moduleDir = join(config.paths.backend.modulesDir, mod, `${mod}.Infrastructure`);
            const contextName = `${provider}${mod}DbContext`;

            // Execute dotnet ef migrations has-pending-model-changes
            const args = [
                  "ef", "migrations", "has-pending-model-changes",
                  "--project", moduleDir,
                  "--startup-project", apiProjectDir,
                  "--context", contextName,
                  "--no-build"
            ];

            const res = await executeWithTelemetry({
                  title: `Audit Schema Drift [${mod}]`,
                  command: "dotnet",
                  args,
                  mode: "dotnet-ef",
                  cwd: moduleDir,
                  env: { ...cleanEnv(), ...resolved.envVars },
            });

            if (res.ok) {
                  cleanModules.push(mod);
                  stepTree.addStep(`${mod}: In Sync • 0 pending model changes`, "success");
            } else {
                  driftedModules.push(mod);
                  stepTree.addStep(`${mod}: Model Drift Detected • Un-migrated entity changes found`, "error");
            }
      }

      console.log();
      stepTree.print();

      console.log();

      if (driftedModules.length === 0) {
            log.summary("Database Schema Drift Audit Passed", [
                  { label: "Audited Modules", value: `${cleanModules.length} Modules in Total Sync` },
                  { label: "Drift Status", value: "ZERO SCHEMA DRIFT • All EF snapshots match entity models" },
                  { label: "Active Provider", value: provider },
                  { label: "Environment", value: resolved.label },
            ]);
      } else {
            log.diagnostic({
                  title: `Schema Drift Detected in ${driftedModules.length} Module(s)`,
                  location: driftedModules.map(m => `src/Modules/${m}`).join(", "),
                  offense: `Domain entity models have diverged from the latest EF Core migration snapshots.`,
                  suggestion: `Run 'scripe db add-migration <Name> -m <Module>' for each drifted module before committing.`,
            });
            process.exit(1);
      }
}

