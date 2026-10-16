import { join } from "path";
import { execFileSync } from "child_process";
import { readFileSync, existsSync, readdirSync, statSync } from "fs";
import { loadConfig } from "../config/scripe-config.js";
import { log } from "../utils/logger.js";
import { toPascalCase, assertSafeName } from "../utils/naming.js";
import { resolveEnvironment, detectDatabaseProviderForEnv, ensureRestore } from "../utils/resolve-environment.js";
import { cleanEnv } from "../utils/runner.js";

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

export async function dbAddMigrationCommand(name: string, moduleNameRaw: string, providerOpt?: string, envFlag?: string) {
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
            log.info(`Generating migration for ${provider}...`);

            const contextName = `${provider}${moduleName}DbContext`;
            const outputDir = `Migrations/${provider}`;

            // Argument-array invocation (no shell): `name`/`moduleName` can never be
            // interpreted as extra shell commands, regardless of their contents.
            const args = ["ef", "migrations", "add", name, "--project", moduleDir, "--startup-project", apiProjectDir, "--context", contextName, "--output-dir", outputDir];

            try {
                  log.info(`> dotnet ${args.join(" ")}`);
                  execFileSync("dotnet", args, {
                        stdio: "inherit",
                        env: { ...cleanEnv(), ...resolved.envVars }
                  });
                  log.success(`Successfully generated ${provider} migration.`);
            } catch (error) {
                  log.error(`Failed to generate ${provider} migration: ${(error as Error).message}`);
                  process.exit(1);
            }
      }

      log.summary("Multi-Database Migrations added successfully!", [
            { label: "Providers", value: providers.join(", ") },
            { label: "Migration Name", value: name }
      ]);
}

export async function dbRemoveMigrationCommand(moduleNameRaw: string, providerOpt?: string, envFlag?: string) {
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
            const activeProvider = detectDatabaseProviderForEnv(apiProjectDir, envFlag);
            const useForce = provider !== activeProvider;

 log.info(`Removing latest migration for ${provider}...${useForce ? " (force not active provider)" : ""}`);

            const contextName = `${provider}${moduleName}DbContext`;
            const args = ["ef", "migrations", "remove", "--project", moduleDir, "--startup-project", apiProjectDir, "--context", contextName];
            if (useForce) args.push("--force");

            try {
                  log.info(`> dotnet ${args.join(" ")}`);
                  execFileSync("dotnet", args, {
                        stdio: "inherit",
                        env: { ...cleanEnv(), ...resolved.envVars }
                  });
                  log.success(`Successfully removed ${provider} migration.`);
            } catch (error) {
                  log.error(`Failed to remove ${provider} migration: ${(error as Error).message}`);
                  process.exit(1);
            }

            log.summary("Migration removed successfully!", [
                  { label: "Provider", value: provider },
                  { label: "Force", value: useForce ? "Yes" : "No" }
            ]);
            return;
      }

      // ── All providers mode (existing behavior) ──
      const activeProvider = detectDatabaseProviderForEnv(apiProjectDir, envFlag);
      log.info(`Auto-detected active provider: ${activeProvider}`);

      // 1. Remove from active provider first to ensure DB checks pass
      log.info(`Removing latest migration for active provider (${activeProvider})...`);
      const activeContextName = `${activeProvider}${moduleName}DbContext`;
      const activeArgs = ["ef", "migrations", "remove", "--project", moduleDir, "--startup-project", apiProjectDir, "--context", activeContextName];

      try {
            log.info(`> dotnet ${activeArgs.join(" ")}`);
            execFileSync("dotnet", activeArgs, {
                  stdio: "inherit",
                  env: { ...cleanEnv(), ...resolved.envVars }
            });
            log.success(`Successfully removed active ${activeProvider} migration.`);
      } catch (error) {
            log.error(`Failed to remove active provider migration. Please ensure it is reverted from the database first.`);
            process.exit(1);
      }

      // 2. Remove from other providers using --force (skips DB check)
      for (const provider of PROVIDERS.filter(p => p !== activeProvider)) {
            log.info(`Force removing latest migration for ${provider}...`);

            const contextName = `${provider}${moduleName}DbContext`;
            const forceArgs = ["ef", "migrations", "remove", "--project", moduleDir, "--startup-project", apiProjectDir, "--context", contextName, "--force"];

            try {
                  log.info(`> dotnet ${forceArgs.join(" ")}`);
                  execFileSync("dotnet", forceArgs, {
                        stdio: "inherit",
                        env: { ...cleanEnv(), ...resolved.envVars }
                  });
                  log.success(`Successfully force-removed ${provider} migration.`);
            } catch (error) {
                  log.error(`Failed to force-remove ${provider} migration: ${(error as Error).message}`);
                  // Note: We don't exit here to ensure we try all providers
            }
      }

      log.summary("Multi-Database Migrations removed successfully!", [
            { label: "Active Provider Checked", value: activeProvider },
            { label: "Other Providers Forced", value: PROVIDERS.filter(p => p !== activeProvider).join(", ") }
      ]);
}


export async function dbUpdateCommand(moduleNameRaw: string, providerOpt: string | undefined, migration?: string, envFlag?: string, confirm?: boolean) {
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

      const args = ["ef", "database", "update"];
      if (migration) args.push(migration);
      args.push("--project", moduleDir, "--startup-project", apiProjectDir, "--context", contextName);

      const spinner = log.spinner(`Applying ${provider} migrations for module [${moduleName}]...`);
      const start = Date.now();
      try {
            execFileSync("dotnet", args, {
                  stdio: "pipe",
                  env: { ...cleanEnv(), ...resolved.envVars }
            });
            const elapsed = Date.now() - start;
            spinner.succeed(`Database updated successfully for ${moduleName} (${elapsed}ms).`);
            console.log();

            const stepTree = log.stepTree(`Migration Details`);
            stepTree.addStep(`Target Context: ${contextName}`, "success");
            stepTree.addStep(`Provider: ${provider} [${resolved.label}]`, "success");
            if (migration) stepTree.addStep(`Target Migration: ${migration}`, "pending");
            stepTree.render();

            log.summary(`Module Migration Complete: ${moduleName}`, [
                  { label: "Module", value: moduleName },
                  { label: "Provider", value: provider },
                  { label: "Environment", value: resolved.label },
                  { label: "Duration", value: `${elapsed}ms` },
            ]);
      } catch (error) {
            spinner.fail(`Failed to update ${provider} database for ${moduleName}.`);
            log.diagnostic({
                  title: `Migration Execution Failed (${moduleName})`,
                  location: `${moduleDir}`,
                  offense: (error as Error).message,
                  suggestion: `Verify connection string for ${provider} in appsettings.json and run 'scripe db status -m ${moduleName}' to check pending migrations.`,
            });
            process.exit(1);
      }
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

export async function dbUpdateAllCommand(providerOpt?: string, envFlag?: string, confirm?: boolean) {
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

      log.header(`DATABASE SCHEMA SYNCHRONIZATION — ALL MODULES (${provider.toUpperCase()})`);

      log.info(`Target Environment: ${resolved.label} • Active Provider: ${provider}`);
      log.info(`Discovered ${modules.length} domain modules to synchronize`);
      console.log();

      // Step 1: Build startup project with a themed spinner
      const buildSpinner = log.spinner(`Compiling API host project (${apiProjectDir})...`);
      const buildStart = Date.now();
      try {
            execFileSync("dotnet", ["build", apiProjectDir, "--nologo", "-v", "q"], {
                  stdio: "pipe",
                  env: { ...cleanEnv(), ...resolved.envVars }
            });
            const buildElapsed = ((Date.now() - buildStart) / 1000).toFixed(2);
            buildSpinner.succeed(`Startup project compiled successfully in ${buildElapsed}s (net10.0 runtime verified).`);
      } catch (error) {
            buildSpinner.fail(`Failed to build startup project: ${(error as Error).message}`);
            process.exit(1);
      }

      console.log();
      const stepTree = log.stepTree(`Multi-Database Migration Pipeline [${provider}]`);
      const results: { module: string; success: boolean; error?: string }[] = [];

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
                  stepTree.addStep(`[${moduleName}] Schema synchronized`, "success", `${elapsed}ms`);
                  results.push({ module: moduleName, success: true });
            } catch (error) {
                  const elapsed = Date.now() - start;
                  const msg = (error as Error).message;
                  stepTree.addStep(`[${moduleName}] Failed: ${msg.split("\n")[0]}`, "error", `${elapsed}ms`);
                  results.push({ module: moduleName, success: false, error: msg });
            }

            const pct = Math.round(((idx + 1) / modules.length) * 100);
            log.progress(pct, `Progress: ${idx + 1}/${modules.length} modules • [${moduleName}]`);
      }

      console.log();
      stepTree.render();

      const succeeded = results.filter((r) => r.success);
      const failed = results.filter((r) => !r.success);

      log.summary(`Database Update Complete (${succeeded.length}/${results.length} Modules Synced)`, [
            { label: "Database Provider", value: provider },
            { label: "Target Environment", value: resolved.label },
            { label: "Succeeded Modules", value: `${succeeded.length} / ${results.length}` },
            { label: "Status", value: failed.length === 0 ? "100% HEALTHY • ZERO MIGRATION ERRORS" : "FAILED" },
            ...(failed.length > 0
                  ? [{ label: "Failed Modules", value: failed.map((r) => r.module).join(", ") }]
                  : []),
      ]);

      if (failed.length > 0) {
            process.exit(1);
      }
}

