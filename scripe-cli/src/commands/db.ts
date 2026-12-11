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

export function getCoreInfraDir(config: ReturnType<typeof loadConfig>): string {
      return join(config.paths.backend.coreDir, "Core.Infrastructure");
}

/**
 * Resolves a backend module name (case-insensitively) or "Core" to its canonical
 * EF Core persistence target and Infrastructure directory.
 */
export function resolveEfModuleTarget(
      config: ReturnType<typeof loadConfig>,
      moduleNameRaw: string,
): EfCheckTarget {
      assertSafeName(moduleNameRaw, "module name");
      const coreInfraDir = getCoreInfraDir(config);
      if (moduleNameRaw.toLowerCase() === "core") {
            return { module: "Core", moduleDir: coreInfraDir };
      }

      const modulesDir = config.paths.backend.modulesDir;
      const existing = discoverModules(modulesDir);
      const matched = existing.find((m) => m.toLowerCase() === moduleNameRaw.toLowerCase());
      const moduleName = matched ?? toPascalCase(moduleNameRaw);
      return {
            module: moduleName,
            moduleDir: join(modulesDir, moduleName, `${moduleName}.Infrastructure`),
      };
}

export async function dbAddMigrationCommand(
      name: string,
      moduleNameRaw: string,
      providerOpt?: string,
      envFlag?: string,
      noBuild = false,
) {
      assertSafeName(name, "migration name");
      const config = loadConfig();
      ensureRestore();

      const target = resolveEfModuleTarget(config, moduleNameRaw);
      const moduleName = target.module;
      const moduleDir = target.moduleDir;
      const providers = resolveProviders(providerOpt);
      const resolved = resolveEnvironment(envFlag);

      log.header(`SCRIPE CLI DB Add-Migration: ${name} for ${moduleName} (${resolved.label})`);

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
      const config = loadConfig();
      ensureRestore();

      const target = resolveEfModuleTarget(config, moduleNameRaw);
      const moduleName = target.module;
      const apiProjectDir = config.paths.backend.hostDir;
      const moduleDir = target.moduleDir;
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
      if (migration) assertSafeName(migration, "migration name");
      const config = loadConfig();
      ensureRestore();

      const target = resolveEfModuleTarget(config, moduleNameRaw);
      const moduleName = target.module;
      const apiProjectDir = config.paths.backend.hostDir;
      const provider = providerOpt || detectDatabaseProviderForEnv(apiProjectDir, envFlag);
      const resolved = resolveEnvironment(envFlag);

      if (resolved.aspnetEnv === "Production" && !confirm) {
            log.error(`Refusing to update the PRODUCTION database for "${moduleName}". Use --confirm to proceed.`);
            process.exit(1);
      }

      log.header(`DATABASE SCHEMA UPDATE: ${moduleName.toUpperCase()} (${provider.toUpperCase()})`);

      const moduleDir = target.moduleDir;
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

function hasEfPersistence(infraDir: string): boolean {
      if (!existsSync(infraDir)) return false;
      if (existsSync(join(infraDir, "Migrations"))) return true;
      const persistenceDir = join(infraDir, "Persistence");
      if (!existsSync(persistenceDir)) return false;
      return readdirSync(persistenceDir).some((f) => f.endsWith("DbContext.cs"));
}

/**
 * Discovers backend modules that own EF Core migrations or a DbContext
 * (excludes non-EF modules without a DbContext or Migrations directory).
 */
export function discoverEfModules(modulesDir: string): string[] {
      return discoverModules(modulesDir).filter((mod) =>
            hasEfPersistence(join(modulesDir, mod, `${mod}.Infrastructure`))
      );
}

export interface EfCheckTarget {
      module: string;
      moduleDir: string;
}

/**
 * Discovers all EF Core persistence targets (all EF-owning modules plus optional Core.Infrastructure).
 */
export function discoverEfTargets(modulesDir: string, coreInfraDir?: string): EfCheckTarget[] {
      const targets: EfCheckTarget[] = [];
      if (coreInfraDir && hasEfPersistence(coreInfraDir)) {
            targets.push({ module: "Core", moduleDir: coreInfraDir });
      }
      for (const mod of discoverEfModules(modulesDir)) {
            targets.push({ module: mod, moduleDir: join(modulesDir, mod, `${mod}.Infrastructure`) });
      }
      return targets;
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

      const targets = discoverEfTargets(config.paths.backend.modulesDir, getCoreInfraDir(config));

      if (targets.length === 0) {
            log.error("No EF Core persistence modules discovered.");
            process.exit(1);
      }

      const pipelineStart = Date.now();
      const flags = resolveDiagnosticFlags({ showErrors, verbose });

      log.header(`DATABASE SCHEMA SYNCHRONIZATION — ALL MODULES (${provider.toUpperCase()})`);

      log.info(`Target Environment: ${resolved.label} • Active Provider: ${provider}`);
      log.info(`Discovered ${targets.length} EF Core persistence target(s) to synchronize`);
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

      for (let idx = 0; idx < targets.length; idx++) {
            const { module: moduleName, moduleDir } = targets[idx];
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

            const pct = Math.round(((idx + 1) / targets.length) * 100);
            if (isTTY) {
                  const bar = renderProgressBar(pct, {
                        width: 26,
                        label: `Synchronizing: ${idx + 1}/${targets.length} • [${moduleName}]`,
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
                              const failTarget = targets.find((t) => t.module === fail.module);
                              log.diagnostic({
                                    title: `Database Migration Failed: ${fail.module} (${provider})`,
                                    location: fail.diagnostic.location || failTarget?.moduleDir || join(config.paths.backend.modulesDir, fail.module, `${fail.module}.Infrastructure`),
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

export interface PendingModelCheckFailure {
      module: string;
      provider: string;
      reason: string;
}

export interface PendingModelCheckSummary {
      ok: boolean;
      checkedCount: number;
      cleanChecks: Array<{ module: string; provider: string }>;
      failures: PendingModelCheckFailure[];
}

export type PendingModelEfRunner = (opts: {
      module: string;
      provider: string;
      moduleDir: string;
      apiProjectDir: string;
      contextName: string;
      args: string[];
      env: NodeJS.ProcessEnv;
}) => Promise<{ ok: boolean; error?: string }>;

/**
 * Runs `dotnet ef migrations has-pending-model-changes` across the given modules and providers.
 * Dynamic EF Core runtime/design-time gate — kept strictly outside static `scripe arch-check`.
 */
export async function checkPendingModelChanges(opts: {
      modulesDir: string;
      apiProjectDir: string;
      providers: string[];
      modules?: string[];
      coreInfraDir?: string;
      targets?: EfCheckTarget[];
      env?: NodeJS.ProcessEnv;
      noBuild?: boolean;
      runner?: PendingModelEfRunner;
}): Promise<PendingModelCheckSummary> {
      const targets: EfCheckTarget[] = opts.targets
            ? opts.targets
            : opts.modules
                  ? opts.modules.map((mod) => ({
                          module: mod,
                          moduleDir:
                                mod.toLowerCase() === "core" && opts.coreInfraDir
                                      ? opts.coreInfraDir
                                      : join(opts.modulesDir, mod, `${mod}.Infrastructure`),
                    }))
                  : discoverEfTargets(opts.modulesDir, opts.coreInfraDir);
      const cleanChecks: Array<{ module: string; provider: string }> = [];
      const failures: PendingModelCheckFailure[] = [];
      const env = opts.env ?? cleanEnv();
      const noBuild = opts.noBuild !== false;

      for (const target of targets) {
            const mod = target.module;
            const moduleDir = target.moduleDir;
            for (const provider of opts.providers) {
                  const contextName = `${provider}${mod}DbContext`;
                  const args = [
                        "ef", "migrations", "has-pending-model-changes",
                        "--project", moduleDir,
                        "--startup-project", opts.apiProjectDir,
                        "--context", contextName,
                        ...(noBuild ? ["--no-build"] : []),
                  ];

                  let res: { ok: boolean; error?: string };
                  if (opts.runner) {
                        res = await opts.runner({
                              module: mod,
                              provider,
                              moduleDir,
                              apiProjectDir: opts.apiProjectDir,
                              contextName,
                              args,
                              env,
                        });
                  } else {
                        const execRes = await executeWithTelemetry({
                              title: `Audit Schema Drift [${mod} • ${provider}]`,
                              command: "dotnet",
                              args,
                              mode: "dotnet-ef",
                              cwd: moduleDir,
                              env,
                        });
                        res = {
                              ok: execRes.ok,
                              error: execRes.ok ? undefined : (execRes.stderr || execRes.stdout || "Pending model changes detected"),
                        };
                  }

                  if (res.ok) {
                        cleanChecks.push({ module: mod, provider });
                  } else {
                        failures.push({
                              module: mod,
                              provider,
                              reason: res.error || "Un-migrated entity changes found",
                        });
                  }
            }
      }

      return {
            ok: failures.length === 0,
            checkedCount: targets.length * opts.providers.length,
            cleanChecks,
            failures,
      };
}

/**
 * scripe db diff [-m <module>] [-p <provider>] [-e <env>] [--all-providers] [--no-build]
 *
 * Inspects EF Core DbContext model snapshots against compiled domain entities
 * to detect un-migrated schema changes before deployment.
 */
export async function dbDiffCommand(
      moduleOpt?: string,
      providerOpt?: string,
      envFlag?: string,
      allProviders = false,
      noBuild = false
) {
      if (moduleOpt) assertSafeName(moduleOpt, "module name");
      const config = loadConfig();
      ensureRestore();
      const apiProjectDir = config.paths.backend.hostDir;
      const coreInfraDir = join(config.paths.backend.coreDir, "Core.Infrastructure");
      const providers = allProviders
            ? [...PROVIDERS]
            : providerOpt
                  ? resolveProviders(providerOpt)
                  : [detectDatabaseProviderForEnv(apiProjectDir, envFlag)];
      const resolved = resolveEnvironment(envFlag);
      const flags = resolveDiagnosticFlags();

      const allTargets = discoverEfTargets(config.paths.backend.modulesDir, coreInfraDir);
      let targetList: EfCheckTarget[];
      if (moduleOpt) {
            if (moduleOpt.toLowerCase() === "core" && hasEfPersistence(coreInfraDir)) {
                  targetList = [{ module: "Core", moduleDir: coreInfraDir }];
            } else {
                  const matchedMod = discoverModules(config.paths.backend.modulesDir).find(
                        (m) => m.toLowerCase() === moduleOpt.toLowerCase()
                  );
                  targetList = matchedMod
                        ? [{ module: matchedMod, moduleDir: join(config.paths.backend.modulesDir, matchedMod, `${matchedMod}.Infrastructure`) }]
                        : [];
            }
      } else {
            targetList = allTargets;
      }

      if (targetList.length === 0) {
            log.error(moduleOpt ? `Module "${moduleOpt}" not found.` : "No EF Core backend modules discovered.");
            process.exit(1);
            return;
      }

      log.header(`DATABASE SCHEMA DRIFT & MODEL DIFF INSPECTOR (${providers.join(", ").toUpperCase()})`);
      log.info(`Target Environment: ${resolved.label} • Providers: ${providers.join(", ")}`);
      log.info(`Auditing ${targetList.length} EF Core persistence context(s) for pending model changes...`);
      console.log();

      const env = { ...cleanEnv(), ...resolved.envVars };
      if (!noBuild) {
            const buildRes = await executeWithTelemetry({
                  title: "API Host Startup Project Compilation",
                  command: "dotnet",
                  args: ["build", apiProjectDir, "--nologo"],
                  mode: "dotnet-build",
                  cwd: apiProjectDir,
                  env,
                  totalEstimatedSteps: 12,
                  showErrors: flags.showErrors,
                  showWarnings: flags.showWarnings,
                  showSummary: false,
            });
            if (!buildRes.ok) {
                  log.error("Failed to compile API startup project.");
                  process.exit(1);
                  return;
            }
      }

      const stepTree = createStepTree("EF Core Model Snapshot vs Entity Alignment");
      const summary = await checkPendingModelChanges({
            modulesDir: config.paths.backend.modulesDir,
            apiProjectDir,
            providers,
            targets: targetList,
            env,
            noBuild: true,
      });

      for (const okCheck of summary.cleanChecks) {
            stepTree.addStep(`${okCheck.module} (${okCheck.provider}): In Sync • 0 pending model changes`, "success");
      }
      for (const fail of summary.failures) {
            stepTree.addStep(`${fail.module} (${fail.provider}): Model Drift Detected • ${fail.reason}`, "error");
      }

      console.log();
      stepTree.print();
      console.log();

      if (summary.ok) {
            log.summary("Database Schema Drift Audit Passed", [
                  { label: "Audited Checks", value: `${summary.checkedCount} DbContext(s) in Total Sync` },
                  { label: "Drift Status", value: "ZERO SCHEMA DRIFT • All EF snapshots match entity models" },
                  { label: "Providers", value: providers.join(", ") },
                  { label: "Environment", value: resolved.label },
            ]);
      } else {
            const driftedModules = [...new Set(summary.failures.map(f => f.module))];
            log.diagnostic({
                  title: `Schema Drift Detected in ${driftedModules.length} Module(s)`,
                  location: driftedModules.map(m => m.toLowerCase() === "core" ? "src/Core/Core.Infrastructure" : `src/Modules/${m}`).join(", "),
                  offense: `Domain entity models have diverged from EF Core migration snapshots (${summary.failures.map(f => `${f.module}/${f.provider}`).join(", ")}).`,
                  suggestion: `Run 'scripe db add-migration <Name> -m <Module>' for each drifted module before committing.`,
            });
            process.exit(1);
      }
}

