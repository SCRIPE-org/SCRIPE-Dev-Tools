/**
 * remove-feature Command
 *
 * Removes a CRUD entity (feature) from an existing module (backend + frontend).
 *
 * Usage:
 *   scripe remove-feature Products Invoice
 *   scripe remove-feature Products Invoice --dry-run
 *   scripe remove-feature Products Invoice --confirm        # Skip confirmation
 *   scripe remove-feature Products Invoice --backend-only   # Only remove backend
 *   scripe remove-feature Products Invoice --frontend-only  # Only remove frontend
 *   scripe remove-feature Products --last                   # Remove last created entity
 */

import { join } from "path";
import { existsSync, rmSync, readdirSync } from "fs";
import { loadConfig } from "../config/scripe-config.js";
import { createNamingContext, toPascalCase } from "../utils/naming.js";
import { log } from "../utils/logger.js";
import {
  findLastEntity, findLastFrontendEntity, askConfirmation,
  unwireDbSet, unwireDI, unwirePermissions, unwireFrontendPermissions,
  unwireEntityTypeCatalogEntry, unwireEntityExistenceCheckerEntry, unwireEntityTypeRegistryDI,
  unwireApplicationMappingRule,
} from "./remove-feature-helpers.js";
import { moduleRoutePaths } from "../utils/frontend-routes.js";
import { resolveFrontendModulePath } from "../utils/scanner.js";

interface RemoveFeatureOptions {
      dryRun?: boolean;
      confirm?: boolean;
      last?: boolean;
      backendOnly?: boolean;
      frontendOnly?: boolean;
}

export const PROTECTED_CORE_ENTITIES: Record<string, string[]> = {
  Identity: ["CustomerAccount", "User", "Role", "Tenant", "Permission", "RefreshToken"],
};

export function isProtectedEntity(moduleName: string, entityName: string): boolean {
  const modKey = Object.keys(PROTECTED_CORE_ENTITIES).find(
    k => k.toLowerCase() === moduleName.toLowerCase()
  );
  if (!modKey) return false;
  return PROTECTED_CORE_ENTITIES[modKey].some(
    e => e.toLowerCase() === entityName.toLowerCase()
  );
}

export async function removeFeatureCommand(
      moduleName: string,
      entityName: string | undefined,
      options: RemoveFeatureOptions
): Promise<void> {
      const module = createNamingContext(toPascalCase(moduleName));
      if (entityName && isProtectedEntity(module.name, toPascalCase(entityName))) {
            log.error(`Refusing to remove protected core entity "${toPascalCase(entityName)}" from module "${module.name}". Core platform infrastructure cannot be deleted.`);
            process.exitCode = 1;
            return;
      }
      const config = loadConfig();

      const doBackend = !options.frontendOnly;
      const doFrontend = !options.backendOnly;

      const backendModuleDir = join(config.paths.backend.modulesDir, module.name);
      const frontendModuleDir = resolveFrontendModulePath(config.paths.frontend.modulesDir, module.kebabName);

      // Verify the module exists in at least one stack
      if (doBackend && !existsSync(backendModuleDir) && !doFrontend) {
            log.error(`Backend module "${module.name}" not found at ${backendModuleDir}`);
            return;
      }
      if (doFrontend && !existsSync(frontendModuleDir) && !doBackend) {
            log.error(`Frontend module "${module.name}" not found at ${frontendModuleDir}`);
            return;
      }
      if (!existsSync(backendModuleDir) && !existsSync(frontendModuleDir)) {
            log.error(`Module "${module.name}" not found in backend or frontend.`);
            return;
      }

      // Resolve entity name from --last if not provided
      let resolvedEntity = entityName;
      if (!resolvedEntity && options.last) {
            if (doBackend && existsSync(backendModuleDir)) {
                  resolvedEntity = findLastEntity(backendModuleDir, module.name);
            }
            if (!resolvedEntity && doFrontend && existsSync(frontendModuleDir)) {
                  resolvedEntity = findLastFrontendEntity(frontendModuleDir);
            }
            if (!resolvedEntity) {
                  log.error(`No entities found in module "${module.name}".`);
                  return;
            }
            log.info(`Auto-detected last entity: ${resolvedEntity}`);
      }
      if (!resolvedEntity) {
            log.error("Entity name is required. Use --last to auto-detect.");
            return;
      }

      const entity = createNamingContext(toPascalCase(resolvedEntity));

      if (isProtectedEntity(module.name, entity.name)) {
            log.error(`Refusing to remove protected core entity "${entity.name}" from module "${module.name}". Core platform infrastructure cannot be deleted.`);
            process.exitCode = 1;
            return;
      }

 log.header(`SCRIPE CLI Remove Feature: ${entity.name} from ${module.name}`);

      if (options.dryRun) {
 log.info("DRY RUN no files will be deleted or modified");
            log.blank();
      }

      const domainDir = join(backendModuleDir, `${module.name}.Domain`);
      const appDir = join(backendModuleDir, `${module.name}.Application`);
      const infraDir = join(backendModuleDir, `${module.name}.Infrastructure`);
      const controllersDir = join(config.paths.backend.hostDir, "Controllers", module.name);

      // Cross-module entity-type registration (Custom Fields). Both files are
      // absent on a module generated with --no-custom-fields, so every use below
      // is existsSync-guarded.
      const appServicesDir = join(appDir, "Services");
      const catalogPath = join(appDir, `${module.name}EntityTypeCatalog.cs`);
      const checkerPath = join(appServicesDir, `${module.name}EntityExistenceChecker.cs`);
      const appDiPath = join(appDir, "DependencyInjection.cs");

      // ── Gather files to delete ──
      const filesToDelete: string[] = [];

      if (doBackend) {
            const backendFiles = [
                  // Domain
                  join(domainDir, "Entities", `${entity.name}.cs`),
                  join(domainDir, "Interfaces", `I${entity.name}Repository.cs`),
                  // Commands
                  join(appDir, "Commands", `${entity.name}Commands.cs`),
                  join(appDir, "Commands", `Create${entity.name}CommandHandler.cs`),
                  join(appDir, "Commands", `Update${entity.name}CommandHandler.cs`),
                  join(appDir, "Commands", `Delete${entity.name}CommandHandler.cs`),
                  // Queries
                  join(appDir, "Queries", `${entity.name}Queries.cs`),
                  join(appDir, "Queries", `Get${entity.namePlural}QueryHandler.cs`),
                  join(appDir, "Queries", `Get${entity.name}ByIdQueryHandler.cs`),
                  // DTOs
                  join(appDir, "DTOs", `${entity.name}Response.cs`),
                  join(appDir, "DTOs", `${entity.name}ListResponse.cs`),
                  join(appDir, "DTOs", `Create${entity.name}Request.cs`),
                  join(appDir, "DTOs", `Update${entity.name}Request.cs`),
                  // Mapping
                  join(appDir, "Mapping", `${entity.name}MappingRule.cs`),
                  // Repository
                  join(infraDir, "Persistence", "Repositories", `${entity.name}Repository.cs`),
                  // Entity Configuration
                  join(infraDir, "Persistence", "Configurations", `${entity.name}Configuration.cs`),
                  // Controller
                  join(controllersDir, `${entity.namePlural}Controller.cs`),
            ].filter(f => existsSync(f));

            filesToDelete.push(...backendFiles);
      }

      if (doFrontend) {
            const frontendEntityFiles = [
                  // Domain
                  join(frontendModuleDir, "src", "domain", "entities", `${entity.name}.ts`),
                  join(frontendModuleDir, "src", "domain", "interfaces", `I${entity.name}Repository.ts`),
                  join(frontendModuleDir, "src", "domain", "interfaces", `I${entity.name}Service.ts`),
                  // Data
                  join(frontendModuleDir, "src", "data", "models", `${entity.name}Model.ts`),
                  join(frontendModuleDir, "src", "data", "mappers", `${entity.name}Mapper.ts`),
                  join(frontendModuleDir, "src", "data", "repositories", `${entity.name}Repository.ts`),
                  join(frontendModuleDir, "src", "data", "services", `${entity.name}Service.ts`),
                  // Presentation
                  join(frontendModuleDir, "src", "presentation", "schemas", `${entity.name}Schema.ts`),
                  join(frontendModuleDir, "src", "presentation", "stores", `use${entity.name}Store.ts`),
                  join(frontendModuleDir, "src", "presentation", "viewmodels", `use${entity.name}Queries.ts`),
                  join(frontendModuleDir, "src", "presentation", "viewmodels", `use${entity.name}ViewModel.ts`),
                  join(frontendModuleDir, "src", "presentation", "views", `${entity.name}ListView.tsx`),
                  ...moduleRoutePaths(config.paths.frontend.root, module.kebabName, entity.kebabNamePlural),
                  // Submodule presentation
                  join(frontendModuleDir, entity.kebabName, "src", "presentation", "schemas", `${entity.name}Schema.ts`),
                  join(frontendModuleDir, entity.kebabName, "src", "presentation", "stores", `use${entity.name}Store.ts`),
                  join(frontendModuleDir, entity.kebabName, "src", "presentation", "viewmodels", `use${entity.name}Queries.ts`),
                  join(frontendModuleDir, entity.kebabName, "src", "presentation", "viewmodels", `use${entity.name}ViewModel.ts`),
                  join(frontendModuleDir, entity.kebabName, "src", "presentation", "views", `${entity.name}ListView.tsx`),
            ].filter(f => existsSync(f));

            filesToDelete.push(...frontendEntityFiles);
      }

      // Print what will happen
      log.blank();
      log.header("Files to DELETE:");
      if (filesToDelete.length === 0) {
            log.warn("No entity files found to delete.");
      } else {
            for (const f of filesToDelete) {
 log.info(` ${f}`);
            }
      }

      // ── Gather modifications ──
      const modsToMake: string[] = [];

      if (doBackend) {
            const dbContextPath = join(infraDir, "Persistence", `${module.name}DbContext.cs`);
            if (existsSync(dbContextPath)) modsToMake.push(dbContextPath);

            const diPath = join(infraDir, "DependencyInjection.cs");
            if (existsSync(diPath)) modsToMake.push(diPath);

            const seederPath = join(
                  config.paths.backend.modulesDir,
                  "Identity", "Identity.Infrastructure", "Persistence", "Seeding", "PermissionSeeder.cs"
            );
            if (existsSync(seederPath)) modsToMake.push(seederPath);

            if (existsSync(catalogPath)) modsToMake.push(catalogPath);
            if (existsSync(checkerPath)) modsToMake.push(checkerPath);
            // Application DI also carries the entity's mapping-rule registration,
            // which is wired independently of custom fields being enabled.
            if (existsSync(appDiPath)) modsToMake.push(appDiPath);
      }

      if (doFrontend) {
            const permissionsPath = join(
                  config.paths.frontend.coreDir, "common", "types", "permissions.ts"
            );
            if (existsSync(permissionsPath)) modsToMake.push(permissionsPath);
      }

      log.blank();
      log.header("Files to MODIFY:");
      for (const m of modsToMake) {
 log.info(` ${m.split(/[/\\]/).pop()}`);
      }

      if (filesToDelete.length === 0 && modsToMake.length === 0) {
            log.warn(`Entity "${entity.name}" not found in module "${module.name}".`);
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
 ` This will permanently delete ${entity.name} from ${module.name}. Continue? (y/N) `
            );
            if (!confirmed) {
                  log.info("Aborted.");
                  return;
            }
      }

      // Delete files
      let deletedCount = 0;
      for (const f of filesToDelete) {
            rmSync(f, { force: true });
            log.info(`Deleted: ${f.split(/[/\\]/).pop()}`);
            deletedCount++;
      }

      let modifiedCount = 0;

      // ── Backend unwiring ──
      if (doBackend) {
            // Remove DbSet from DbContext
            const dbContextPath = join(infraDir, "Persistence", `${module.name}DbContext.cs`);
            if (existsSync(dbContextPath)) {
                  try {
                        unwireDbSet(dbContextPath, entity);
                        log.modified(`${module.name}DbContext.cs (removed DbSet)`);
                        modifiedCount++;
                  } catch (e) {
                        log.warn(`Could not modify DbContext: ${(e as Error).message}`);
                  }
            }

            // Remove repository DI
            const diPath = join(infraDir, "DependencyInjection.cs");
            if (existsSync(diPath)) {
                  try {
                        unwireDI(diPath, entity);
                        log.modified("DependencyInjection.cs (removed repository registration)");
                        modifiedCount++;
                  } catch (e) {
                        log.warn(`Could not modify DI: ${(e as Error).message}`);
                  }
            }

            // Remove Application mapping-rule DI registration
            if (existsSync(appDiPath)) {
                  try {
                        if (unwireApplicationMappingRule(appDiPath, entity)) {
                              log.modified("DependencyInjection.cs (removed mapping rule registration)");
                              modifiedCount++;
                        }
                  } catch (e) {
                        log.warn(`Could not modify Application DI: ${(e as Error).message}`);
                  }
            }

            // Remove permissions from seeder
            const seederPath = join(
                  config.paths.backend.modulesDir,
                  "Identity", "Identity.Infrastructure", "Persistence", "Seeding", "PermissionSeeder.cs"
            );
            if (existsSync(seederPath)) {
                  try {
                        unwirePermissions(seederPath, entity);
                        log.modified("PermissionSeeder.cs (removed entity permissions)");
                        modifiedCount++;
                  } catch (e) {
                        log.warn(`Could not modify PermissionSeeder.cs: ${(e as Error).message}`);
                  }
            }

            // Remove the cross-module entity-type registration. The checker is the
            // urgent half: it declares I{Entity}Repository as a primary-constructor
            // parameter, and that interface was deleted a few lines above — left
            // wired, {Module}.Application no longer compiles (CS0246).
            try {
                  const catalog = unwireEntityTypeCatalogEntry(catalogPath, module, entity);
                  if (catalog.changed) {
                        log.modified(
                              catalog.deleted
                                    ? `${module.name}EntityTypeCatalog.cs (deleted last entity type)`
                                    : `${module.name}EntityTypeCatalog.cs (removed entity type)`
                        );
                        modifiedCount++;
                  }

                  const checker = unwireEntityExistenceCheckerEntry(checkerPath, module, entity);
                  if (checker.changed) {
                        log.modified(
                              checker.deleted
                                    ? `${module.name}EntityExistenceChecker.cs (deleted last handled key)`
                                    : `${module.name}EntityExistenceChecker.cs (removed entity case)`
                        );
                        modifiedCount++;
                  }

                  // Only once a class is actually gone does its registration have to
                  // go — the surviving-entity case leaves DI untouched.
                  const diChanged = unwireEntityTypeRegistryDI(
                        appDiPath, module,
                        { catalog: catalog.deleted, checker: checker.deleted },
                        appServicesDir
                  );
                  if (diChanged) {
                        log.modified("DependencyInjection.cs (removed entity-type registry registration)");
                        modifiedCount++;
                  }
            } catch (e) {
                  log.warn(`Could not modify entity-type catalog/checker: ${(e as Error).message}`);
            }
      }

      // ── Frontend unwiring ──
      if (doFrontend) {
            // Remove permissions from permissions.ts
            const permissionsPath = join(
                  config.paths.frontend.coreDir, "common", "types", "permissions.ts"
            );
            if (existsSync(permissionsPath)) {
                  try {
                        unwireFrontendPermissions(permissionsPath, entity);
                        log.modified("permissions.ts (removed entity permissions)");
                        modifiedCount++;
                  } catch (e) {
                        log.warn(`Could not modify permissions.ts: ${(e as Error).message}`);
                  }
            }
      }

      log.summary(`Feature "${entity.name}" removed from "${module.name}"!`, [
            { label: "Files deleted", value: deletedCount },
            { label: "Files modified", value: modifiedCount },
      ]);
}
