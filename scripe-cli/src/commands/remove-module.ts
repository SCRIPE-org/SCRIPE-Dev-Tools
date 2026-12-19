/**
 * remove-module Command
 *
 * Removes a module and undoes all auto-wiring (backend + frontend).
 *
 * Usage:
 *   scripe remove-module Products
 *   scripe remove-module Products --dry-run
 *   scripe remove-module Products --confirm           # Skip confirmation prompt
 *   scripe remove-module Products --backend-only      # Only remove backend
 *   scripe remove-module Products --frontend-only     # Only remove frontend
 *   scripe remove-module --last                       # Remove last created module (both)
 */

import { join } from "path";
import { existsSync, rmSync, readFileSync, readdirSync, statSync } from "fs";
import { loadConfig } from "../config/scripe-config.js";
import { createNamingContext, toPascalCase, type NamingContext } from "../utils/naming.js";
import { log } from "../utils/logger.js";
import * as readline from "readline";
import {
      unwireSlnFile, unwireApiCsproj, unwireProgramCs, unwireAppsettings,
      unwireDockerCompose, unwireBackgroundJobs, unwirePermissionSeeder,
      unwireFrontendEnv, unwireFrontendPermissions, unwireFrontendFeaturePermissions,
      unwireModuleRegistry,
} from "./remove-module-unwire.js";
import { resolveFrontendModulePath } from "../utils/scanner.js";

interface RemoveModuleOptions {
      dryRun?: boolean;
      confirm?: boolean;
      last?: boolean;
      backendOnly?: boolean;
      frontendOnly?: boolean;
}

/** Core modules that --last should never auto-select */
export const PROTECTED_MODULES = ["Identity"];
/** Pre-existing frontend modules that --last should never auto-select */
export const PROTECTED_FRONTEND_MODULES = ["_template", "auth", "docs", "home", "profile", "system"];

export function isProtectedModule(moduleNameRaw: string): boolean {
      const clean = moduleNameRaw.trim().toLowerCase();
      return (
            PROTECTED_MODULES.some(p => p.toLowerCase() === clean) ||
            PROTECTED_FRONTEND_MODULES.some(p => p.toLowerCase() === clean)
      );
}

export async function removeModuleCommand(
      name: string | undefined,
      options: RemoveModuleOptions
): Promise<void> {
      const config = loadConfig();

      const doBackend = !options.frontendOnly;
      const doFrontend = !options.backendOnly;

      // Resolve module name from --last if not provided
      let resolvedName = name;
      if (!resolvedName && options.last) {
            // Use backend dir first, then frontend dir for --last auto-detect
            if (doBackend) {
                  resolvedName = findLastModule(config.paths.backend.modulesDir);
            }
            if (!resolvedName && doFrontend) {
                  resolvedName = findLastFrontendModule(config.paths.frontend.modulesDir);
            }
            if (!resolvedName) {
                  log.error("No removable modules found (Identity is protected).");
                  return;
            }
            log.info(`Auto-detected last module: ${resolvedName}`);
      }
      if (!resolvedName) {
            log.error("Module name is required. Use --last to auto-detect.");
            return;
      }

      const moduleName = toPascalCase(resolvedName);
      const naming = createNamingContext(moduleName);

      if (isProtectedModule(naming.name)) {
            log.error(`Refusing to remove protected core module "${naming.name}". Core platform infrastructure cannot be deleted.`);
            process.exitCode = 1;
            return;
      }

 log.header(`SCRIPE CLI Remove Module: ${naming.name}`);

      if (options.dryRun) {
 log.info("DRY RUN no files will be deleted or modified");
            log.blank();
      }

      // Gather what will be removed
      const removals: string[] = [];
      const modifications: string[] = [];

      // ── Backend removals ──
      if (doBackend) {
            // 1. Module directory
            const moduleDir = join(config.paths.backend.modulesDir, naming.name);
            if (existsSync(moduleDir)) removals.push(moduleDir);

            // 2. Controller files (check for any entity-named controllers in Host)
            const controllersDir = join(config.paths.backend.hostDir, "Controllers", naming.name);
            if (existsSync(controllersDir)) {
                  const controllers = readdirSync(controllersDir);
                  for (const file of controllers) {
                        const filePath = join(controllersDir, file);
                        if (file.endsWith("Controller.cs")) {
                              try {
                                    const content = readFileSync(filePath, "utf-8");
                                    if (content.includes(`[BelongsToModule("${naming.name}")]`)) {
                                          removals.push(filePath);
                                    }
                              } catch { /* ignore read errors */ }
                        }
                  }
            }
      }

      // ── Frontend removals ──
      if (doFrontend) {
            // Frontend module directory
            const frontendModuleDir = resolveFrontendModulePath(config.paths.frontend.modulesDir, naming.kebabName);
            if (existsSync(frontendModuleDir)) removals.push(frontendModuleDir);

            // Frontend route directory
            const frontendRouteDir = resolveFrontendRoutePath(join(config.paths.frontend.root, "src", "routes"), naming.kebabName);
            if (frontendRouteDir && existsSync(frontendRouteDir)) removals.push(frontendRouteDir);
            const leaf = join(config.paths.frontend.root, "src", "routes", "_modules", naming.kebabName + ".tsx");
            if (existsSync(leaf)) removals.push(leaf);
      }

      // Print what will happen
      log.blank();
      log.header("Files to DELETE:");
      for (const r of removals) {
 log.info(` ${r}`);
      }

      // ── Backend modifications ──
      if (doBackend) {
            const backendFiles = [
                  { label: ".sln", path: config.paths.backend.solutionFile },
                  { label: "API.csproj", path: config.paths.backend.apiCsproj },
                  { label: "ModuleRegistration.cs", path: config.paths.backend.moduleRegistrationCs },
                  { label: "appsettings.json", path: join(config.paths.backend.hostDir, "appsettings.json") },
                  { label: "docker-compose.yml", path: join(config.paths.backend.root, "docker-compose.yml") },
                  { label: "BackgroundJobsConfiguration.cs", path: join(config.paths.backend.hostDir, "Extensions", "BackgroundJobsConfiguration.cs") },
                  { label: "PermissionSeeder.cs", path: join(config.paths.backend.modulesDir, "Identity", "Identity.Infrastructure", "Persistence", "Seeding", "PermissionSeeder.cs") },
            ];
            for (const f of backendFiles) {
                  if (existsSync(f.path)) modifications.push(f.path);
            }
      }

      // ── Frontend modifications ──
      if (doFrontend) {
            const frontendFiles = [
                  { label: ".env", path: join(config.paths.frontend.root, ".env") },
                  { label: "api-factory.ts", path: join(config.paths.frontend.root, "src", "core", "services", "api-factory.ts") },
                  { label: "permissions.ts", path: join(config.paths.frontend.coreDir, "common", "types", "permissions.ts") },
                  { label: "module-registry.ts", path: join(config.paths.frontend.coreDir, "locales", "module-registry.ts") },
            ];
            for (const f of frontendFiles) {
                  if (existsSync(f.path)) modifications.push(f.path);
            }
      }

      log.blank();
      log.header("Files to MODIFY:");
      for (const m of modifications) {
            const label = m.split(/[/\\]/).pop() ?? m;
 log.info(` ${label}`);
      }

      if (removals.length === 0 && modifications.length === 0) {
 log.warn(`Module "${naming.name}" not found nothing to remove.`);
            return;
      }

      if (options.dryRun) {
            log.blank();
 log.info("DRY RUN complete no changes made.");
            return;
      }

      // Confirmation
      if (!options.confirm) {
            const confirmed = await askConfirmation(
 ` This will permanently delete the ${naming.name} module. Continue? (y/N) `
            );
            if (!confirmed) {
                  log.info("Aborted.");
                  return;
            }
      }

      let deletedCount = 0;
      let modifiedCount = 0;

      // ── CAPTURE FEATURES ──
      const features: NamingContext[] = [];
      if (doBackend) {
            const entitiesDir = join(config.paths.backend.modulesDir, naming.name, `${naming.name}.Domain`, "Entities");
            if (existsSync(entitiesDir)) {
                  try {
                        const files = readdirSync(entitiesDir);
                        for (const f of files) {
                              if (f.endsWith(".cs") && !f.startsWith("_")) {
                                    features.push(createNamingContext(f.replace(".cs", "")));
                              }
                        }
                  } catch { /* ignore read errors */ }
            }
      } else if (doFrontend) {
            const entitiesDir = join(resolveFrontendModulePath(config.paths.frontend.modulesDir, naming.kebabName), "src", "domain", "entities");
            if (existsSync(entitiesDir)) {
                  try {
                        const files = readdirSync(entitiesDir);
                        for (const f of files) {
                              if (f.endsWith(".ts") && !f.startsWith("_") && !f.startsWith("index")) {
                                    features.push(createNamingContext(f.replace(".ts", "")));
                              }
                        }
                  } catch { /* ignore read errors */ }
            }
      }

      // ── DELETE FILES ──
      // On Windows, files may be locked by VS Code, .NET build, or watchers.
      // We wrap each deletion in try/catch with a retry so the CLI never crashes
      // and always proceeds to unwiring even if deletion partially fails.
      const failedDeletions: string[] = [];

      for (const r of removals) {
            if (existsSync(r)) {
                  const isDir = statSync(r).isDirectory();
                  try {
                        rmSync(r, { recursive: isDir, force: true });
                        log.info(`Deleted: ${r}`);
                        deletedCount++;
                  } catch {
                        // Retry once after a short delay (Windows file lock release)
                        try {
                              await new Promise((resolve) => setTimeout(resolve, 500));
                              rmSync(r, { recursive: isDir, force: true });
                              log.info(`Deleted (retry): ${r}`);
                              deletedCount++;
                        } catch {
                              failedDeletions.push(r);
                              log.warn(`Could not delete: ${r} (files may be locked)`);
                        }
                  }
            }
      }

      // Post-delete: ensure parent module directory is fully cleaned
      if (doBackend) {
            const moduleDir = join(config.paths.backend.modulesDir, naming.name);
            if (existsSync(moduleDir)) {
                  try {
                        await new Promise((resolve) => setTimeout(resolve, 300));
                        rmSync(moduleDir, { recursive: true, force: true });
                        log.info(`Cleaned up remaining files: ${moduleDir}`);
                  } catch {
                        failedDeletions.push(moduleDir);
 log.warn(`Could not fully clean ${moduleDir} delete manually.`);
                  }
            }
      }

      // ── BACKEND UNWIRING ──
      if (doBackend) {
            // Remove from .sln
            try {
                  unwireSlnFile(config.paths.backend.solutionFile, naming.name);
                  log.modified(".sln (removed project references)");
                  modifiedCount++;
            } catch (e) {
                  log.warn(`Could not modify .sln: ${(e as Error).message}`);
            }

            // Remove from API.csproj
            try {
                  unwireApiCsproj(config.paths.backend.apiCsproj, naming.name);
                  log.modified("API.csproj (removed ProjectReferences)");
                  modifiedCount++;
            } catch (e) {
                  log.warn(`Could not modify API.csproj: ${(e as Error).message}`);
            }

            // Remove from Program.cs
            try {
                  unwireProgramCs(config.paths.backend.moduleRegistrationCs, naming.name);
                  log.modified("ModuleRegistration.cs (removed module registration)");
                  modifiedCount++;
            } catch (e) {
                  log.warn(`Could not modify Program.cs: ${(e as Error).message}`);
            }

            // Remove from appsettings.json (Database + ServiceDiscovery)
            try {
                  const appsettingsPath = join(config.paths.backend.hostDir, "appsettings.json");
                  if (existsSync(appsettingsPath)) {
                        unwireAppsettings(appsettingsPath, naming.name);
                        log.modified("appsettings.json (removed module config)");
                        modifiedCount++;
                  }
            } catch (e) {
                  log.warn(`Could not modify appsettings.json: ${(e as Error).message}`);
            }

            // Remove from docker-compose.yml
            try {
                  const dockerPath = join(config.paths.backend.root, "docker-compose.yml");
                  if (existsSync(dockerPath)) {
                        unwireDockerCompose(dockerPath, naming);
                        log.modified("docker-compose.yml (removed module service + gateway env)");
                        modifiedCount++;
                  }
            } catch (e) {
                  log.warn(`Could not modify docker-compose.yml: ${(e as Error).message}`);
            }

            // Remove from BackgroundJobsConfiguration.cs
            try {
                  const bgConfigPath = join(config.paths.backend.hostDir, "Extensions", "BackgroundJobsConfiguration.cs");
                  if (existsSync(bgConfigPath)) {
                        unwireBackgroundJobs(bgConfigPath, naming);
                        log.modified("BackgroundJobsConfiguration.cs (removed cleanup job)");
                        modifiedCount++;
                  }
            } catch (e) {
                  log.warn(`Could not modify BackgroundJobsConfiguration.cs: ${(e as Error).message}`);
            }

            // Remove from PermissionSeeder.cs
            try {
                  const seederPath = join(
                        config.paths.backend.modulesDir,
                        "Identity", "Identity.Infrastructure", "Persistence", "Seeding", "PermissionSeeder.cs"
                  );
                  if (existsSync(seederPath)) {
                        unwirePermissionSeeder(seederPath, naming);
                        for (const feature of features) {
                              unwirePermissionSeeder(seederPath, feature);
                        }
                        log.modified("PermissionSeeder.cs (removed module permissions)");
                        modifiedCount++;
                  }
            } catch (e) {
                  log.warn(`Could not modify PermissionSeeder.cs: ${(e as Error).message}`);
            }
      }

      // ── FRONTEND UNWIRING ──
      if (doFrontend) {
            // Remove from .env and .env.example + api-factory.ts
            try {
                  unwireFrontendEnv(config.paths.frontend.root, naming);
                  log.modified(".env (removed module API URL)");
                  modifiedCount++;
            } catch (e) {
                  log.warn(`Could not modify frontend .env: ${(e as Error).message}`);
            }

            // Remove from permissions.ts
            try {
                  const permissionsPath = join(
                        config.paths.frontend.coreDir, "common", "types", "permissions.ts"
                  );
                  if (existsSync(permissionsPath)) {
                        unwireFrontendPermissions(permissionsPath, naming);
                        for (const feature of features) {
                              unwireFrontendFeaturePermissions(permissionsPath, feature);
                        }
                        log.modified("permissions.ts (removed module permissions)");
                        modifiedCount++;
                  }
            } catch (e) {
                  log.warn(`Could not modify permissions.ts: ${(e as Error).message}`);
            }

            // Remove from module-registry.ts (eager locale loading)
            try {
                  const registryPath = join(
                        config.paths.frontend.coreDir, "locales", "module-registry.ts"
                  );
                  if (existsSync(registryPath)) {
                        unwireModuleRegistry(registryPath, naming);
                        log.modified("module-registry.ts (removed module locale imports)");
                        modifiedCount++;
                  }
            } catch (e) {
                  log.warn(`Could not modify module-registry.ts: ${(e as Error).message}`);
            }
      }

      // Summary
      const summaryItems = [
            { label: "Directories/Files deleted", value: deletedCount },
            { label: "Files modified", value: modifiedCount },
      ];
      log.summary(`Module "${naming.name}" removed!`, summaryItems);

      if (failedDeletions.length > 0) {
            log.warn(`${failedDeletions.length} path(s) could not be deleted (locked files). Delete manually:`);
            for (const f of failedDeletions) {
 log.info(` ${f}`);
            }
      }
}

// ── Helpers ──

/**
 * Find the most recently created module directory (by birthtime).
 * Excludes protected modules like Identity.
 */
function findLastModule(modulesDir: string): string | undefined {
      if (!existsSync(modulesDir)) return undefined;

      const entries = readdirSync(modulesDir)
            .filter((name) => {
                  const fullPath = join(modulesDir, name);
                  return (
                        statSync(fullPath).isDirectory() &&
                        !PROTECTED_MODULES.includes(name)
                  );
            })
            .map((name) => ({
                  name,
                  birthtime: statSync(join(modulesDir, name)).birthtimeMs,
            }))
            .sort((a, b) => b.birthtime - a.birthtime);

      return entries[0]?.name;
}

function findLastFrontendModule(modulesDir: string): string | undefined {
      if (!existsSync(modulesDir)) return undefined;

      const entries: { name: string; birthtime: number }[] = [];
      
      const scanDir = (dir: string) => {
            for (const name of readdirSync(dir)) {
                  const fullPath = join(dir, name);
                  if (!statSync(fullPath).isDirectory()) continue;
                  
                  const isModule = existsSync(join(fullPath, "di.ts")) || 
                                   existsSync(join(fullPath, "src")) ||
                                   existsSync(join(fullPath, "index.ts"));
                                   
                  if (isModule) {
                        if (!PROTECTED_FRONTEND_MODULES.includes(name)) {
                              entries.push({
                                    name: toPascalCase(name),
                                    birthtime: statSync(fullPath).birthtimeMs,
                              });
                        }
                  } else if (!name.startsWith("_") && !name.startsWith(".")) {
                        scanDir(fullPath);
                  }
            }
      };

      scanDir(modulesDir);
      entries.sort((a, b) => b.birthtime - a.birthtime);
      return entries[0]?.name;
}

function resolveFrontendRoutePath(appDir: string, namingKebab: string): string | undefined {
      const modulesDir = join(appDir, "_modules");
      if (!existsSync(modulesDir)) return undefined;

      const direct = join(modulesDir, namingKebab);
      if (existsSync(direct)) return direct;

      for (const entry of readdirSync(modulesDir, { withFileTypes: true })) {
            if (!entry.isDirectory() || !entry.name.startsWith("_")) continue;
            const fullPath = join(modulesDir, entry.name);
            const subPath = join(fullPath, namingKebab);
            if (existsSync(subPath)) {
                  return subPath;
            }
      }
      return undefined;
}

async function askConfirmation(prompt: string): Promise<boolean> {
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      return new Promise((resolve) => {
            rl.question(prompt, (answer) => {
                  rl.close();
                  resolve(answer.toLowerCase() === "y" || answer.toLowerCase() === "yes");
            });
      });
}

