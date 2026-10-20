import { join } from "path";
import { existsSync } from "fs";
import { createFile, normalizeEndings } from "../../utils/file-ops.js";
import { createNamingContext, toCamelCase } from "../../utils/naming.js";
import { renderTemplate } from "../../utils/template-engine.js";
import { log } from "../../utils/logger.js";
import type { ResolvedConfig } from "../../config/scripe-config.js";
import type { ParsedProperty } from "../../parsers/property-parser.js";
import { renderStateMachineCsharp, validateStateMachine, type StateMachine } from "../../utils/state-machine.js";
import { wireApplicationMappingRule, wireDbContext, wireDI, wirePermissionSeeder, wireWebhookEvents, wireWebhookRegistry, wireMenuProviderItem, wireEntityTypeCatalogEntry, wireEntityExistenceCheckerEntry } from "./feature-wirers.js";

export interface BackendFeatureResult {
      filesCreated: string[];
      filesModified: string[];
}

export interface BackendFeatureOptions {
      /** Whether queries/commands should include cache interfaces (default: true) */
      cacheable?: boolean;
      /** Whether to check for / append to soft-delete cleanup job (default: true) */
      cleanerBgService?: boolean;
      /** Whether to include IWebhookEmitter on generated CRUD commands */
      withWebhooks?: boolean;
      /** Whether to register this module's entity with the cross-module entity-type catalog (default: true) */
      withCustomFields?: boolean;
      requiresTenantContext?: boolean;
      requiresPlatformContext?: boolean;
      featureFlag?: string;
      /** DDD aggregate (default) vs standard AuditableEntity */
      isDdd?: boolean;
      /** Domain actions that transition an enum property (DDD only) */
      stateMachine?: StateMachine;
}

/**
 * Generate a complete CRUD feature (entity) within an existing backend module.
 */
export async function generateBackendFeature(
      moduleName: string,
      entityName: string,
      properties: ParsedProperty[],
      config: ResolvedConfig,
      dryRun = false,
      featureOptions: BackendFeatureOptions = {}
): Promise<BackendFeatureResult> {
      const moduleNaming = createNamingContext(moduleName);
      const entityNaming = createNamingContext(entityName);
      const moduleDir = join(config.paths.backend.modulesDir, moduleNaming.name);
      const templatesDir = config.paths.cli.templatesDir;
      const cacheable = featureOptions.cacheable !== false; // default true
      const cleanerBgService = featureOptions.cleanerBgService !== false; // default true
      const withWebhooks = featureOptions.withWebhooks === true; // default false
      const withCustomFields = featureOptions.withCustomFields !== false; // default true

      // Validate module exists
      if (!existsSync(moduleDir) && !dryRun) {
            throw new Error(
                  `Module "${moduleNaming.name}" does not exist at ${moduleDir}. ` +
                  `Run "scripe new-module ${moduleNaming.name}" first.`
            );
      }

      const result: BackendFeatureResult = {
            filesCreated: [],
            filesModified: [],
      };

      // Build template context with property information
      const isDdd = featureOptions.isDdd !== false; // default true
      const enrichedProperties = properties.map((p) => {
            const enumCsharpType = p.isEnum ? `${entityNaming.name}${p.name}` : p.csharpType;
            return {
                  ...p,
                  camelName: toCamelCase(p.name),
                  csharpType: p.isEnum ? enumCsharpType : p.csharpType,
                  csharpResponseType: p.isEnum ? "string" : p.csharpType,
                  // FK navigation + HasOne only for intra-module FKs (cross-module = logical Guid, no physical FK)
                  isPhysicalFk: p.isForeignKey && p.relationshipType !== "cross-module-guid",
                  hasPrecision: p.precision !== undefined || p.scale !== undefined,
                  precisionValue: p.precision ?? 18,
                  scaleValue: p.scale ?? 2,
                  maxLengthValue: p.csharpType.startsWith("string")
                        ? p.constraints.find((c) => c.type === "max" || c.type === "maxLength")?.value
                        : undefined,
            };
      });

      // Search: every [searchable] string property; fallback to the first string property, then "Name"
      const explicitSearchable = properties.filter((p) => p.isSearchable && p.csharpType.startsWith("string") && !p.isForeignKey);
      const firstSearchable = properties.find(
            (p) => p.csharpType === "string" && !p.isForeignKey
      );
      const searchProperties = (explicitSearchable.length > 0 ? explicitSearchable : firstSearchable ? [firstSearchable] : [])
            .map((p) => ({ name: p.name }));
      const firstSearchableProperty = searchProperties[0]?.name ?? "Name";

      // For list response, select first 5 non-FK properties that are visible in lists (PII is never listed)
      const listProperties = enrichedProperties
            .filter((p) => !p.isForeignKey && p.showInList !== false && !p.isPii)
            .slice(0, 5);

      const hasEnums = enrichedProperties.some((p) => p.isEnum);
      const enumProperties = enrichedProperties.filter((p) => p.isEnum);

      let stateMachineCode = "";
      if (featureOptions.stateMachine) {
            if (!isDdd) throw new Error("State machines require the DDD aggregate paradigm");
            validateStateMachine(featureOptions.stateMachine, properties);
            stateMachineCode = renderStateMachineCsharp(
                  featureOptions.stateMachine,
                  `${entityNaming.name}${featureOptions.stateMachine.field}`,
                  entityNaming.name
            );
      }

      const context = {
            module: moduleNaming,
            entity: entityNaming,
            properties: enrichedProperties,
            listProperties,
            searchProperties,
            firstSearchableProperty,
            hasEnums,
            cacheable,
            withWebhooks,
            withCustomFields,
            entityTypeModulePrefix: moduleNaming.name.toLowerCase(),
            isDdd,
            stateMachineCode,
      };

 log.header(`Feature: ${entityNaming.name} ${moduleNaming.name}`);

      // ── Domain Layer ──
      const domainDir = join(moduleDir, `${moduleNaming.name}.Domain`);

      // Domain Events
      await createFeatureFile(
            join(domainDir, "Events"),
            `${entityNaming.name}Events.cs`,
            "backend/feature/FeatureDomainEvents.cs.hbs",
            context, templatesDir, result, dryRun
      );

      // Domain Enums
      for (const p of enumProperties) {
            const enumName = `${entityNaming.name}${p.name}`;
            const enumContext = {
                  ...context,
                  enumName,
                  name: p.name,
                  enumValues: p.enumValues || [],
            };
            await createFeatureFile(
                  join(domainDir, "Enums"),
                  `${enumName}.cs`,
                  "backend/feature/FeatureEnum.cs.hbs",
                  enumContext, templatesDir, result, dryRun
            );
      }

      await createFeatureFile(
            join(domainDir, "Entities"),
            `${entityNaming.name}.cs`,
            "backend/feature/FeatureEntity.cs.hbs",
            context, templatesDir, result, dryRun
      );

      await createFeatureFile(
            join(domainDir, "Interfaces"),
            `I${entityNaming.name}Repository.cs`,
            "backend/feature/FeatureIRepository.cs.hbs",
            context, templatesDir, result, dryRun
      );

      await createFeatureFile(
            join(domainDir, "Specifications"),
            `${entityNaming.name}SearchSpec.cs`,
            "backend/feature/FeatureSearchSpec.cs.hbs",
            context, templatesDir, result, dryRun
      );

      // ── Application Layer ──
      const appDir = join(moduleDir, `${moduleNaming.name}.Application`);

      // Commands
      const commandsDir = join(appDir, "Commands");
      await createFeatureFile(commandsDir, `${entityNaming.name}Commands.cs`, "backend/feature/FeatureCommands.cs.hbs", context, templatesDir, result, dryRun);
      await createFeatureFile(commandsDir, `Create${entityNaming.name}CommandHandler.cs`, "backend/feature/FeatureCreateHandler.cs.hbs", context, templatesDir, result, dryRun);
      await createFeatureFile(commandsDir, `Update${entityNaming.name}CommandHandler.cs`, "backend/feature/FeatureUpdateHandler.cs.hbs", context, templatesDir, result, dryRun);
      await createFeatureFile(commandsDir, `Delete${entityNaming.name}CommandHandler.cs`, "backend/feature/FeatureDeleteHandler.cs.hbs", context, templatesDir, result, dryRun);

      // Queries
      const queriesDir = join(appDir, "Queries");
      await createFeatureFile(queriesDir, `${entityNaming.name}Queries.cs`, "backend/feature/FeatureQueries.cs.hbs", context, templatesDir, result, dryRun);
      await createFeatureFile(queriesDir, `Get${entityNaming.namePlural}QueryHandler.cs`, "backend/feature/FeatureGetAllHandler.cs.hbs", context, templatesDir, result, dryRun);
      await createFeatureFile(queriesDir, `Get${entityNaming.name}ByIdQueryHandler.cs`, "backend/feature/FeatureGetByIdHandler.cs.hbs", context, templatesDir, result, dryRun);

      // DTOs
      const dtosDir = join(appDir, "DTOs");
      await createFeatureFile(dtosDir, `${entityNaming.name}ListResponse.cs`, "backend/feature/FeatureListResponse.cs.hbs", context, templatesDir, result, dryRun);
      await createFeatureFile(dtosDir, `${entityNaming.name}Response.cs`, "backend/feature/FeatureResponse.cs.hbs", context, templatesDir, result, dryRun);
      await createFeatureFile(dtosDir, `Create${entityNaming.name}Request.cs`, "backend/feature/FeatureCreateRequest.cs.hbs", context, templatesDir, result, dryRun);
      await createFeatureFile(dtosDir, `Update${entityNaming.name}Request.cs`, "backend/feature/FeatureUpdateRequest.cs.hbs", context, templatesDir, result, dryRun);

      // Explicit mapping rule
      await createFeatureFile(
            join(appDir, "Mapping"),
            `${entityNaming.name}MappingRule.cs`,
            "backend/feature/FeatureMappingRule.cs.hbs",
            context, templatesDir, result, dryRun
      );

      // ── Infrastructure Layer ──
      const infraDir = join(moduleDir, `${moduleNaming.name}.Infrastructure`);

      // Entity Configuration
      await createFeatureFile(
            join(infraDir, "Persistence", "Configurations"),
            `${entityNaming.name}Configuration.cs`,
            "backend/feature/FeatureEntityConfig.cs.hbs",
            context, templatesDir, result, dryRun
      );

      // Repository Implementation
      await createFeatureFile(
            join(infraDir, "Persistence", "Repositories"),
            `${entityNaming.name}Repository.cs`,
            "backend/feature/FeatureRepository.cs.hbs",
            context, templatesDir, result, dryRun
      );

      // ── Controller ──
      const controllersDir = join(config.paths.backend.hostDir, "Controllers", moduleNaming.name);
      await createFeatureFile(
            controllersDir,
            `${entityNaming.namePlural}Controller.cs`,
            "backend/feature/FeatureController.cs.hbs",
            context, templatesDir, result, dryRun
      );

      // ── Scaffolding Unit Tests for Feature ──
      const testsProjectDir = join(config.paths.backend.root, "tests", `${moduleNaming.name}.Application.Tests`);
      await createFeatureFile(
            join(testsProjectDir, "Commands"),
            `Create${entityNaming.name}CommandHandlerTests.cs`,
            "backend/feature/FeatureCreateHandlerTests.cs.hbs",
            context, templatesDir, result, dryRun
      );
      await createFeatureFile(
            join(testsProjectDir, "Commands"),
            `Update${entityNaming.name}CommandHandlerTests.cs`,
            "backend/feature/FeatureUpdateHandlerTests.cs.hbs",
            context, templatesDir, result, dryRun
      );
      await createFeatureFile(
            join(testsProjectDir, "Commands"),
            `Delete${entityNaming.name}CommandHandlerTests.cs`,
            "backend/module/DeleteEntityCommandHandlerTests.cs.hbs",
            context, templatesDir, result, dryRun
      );
      await createFeatureFile(
            join(testsProjectDir, "Queries"),
            `Get${entityNaming.name}ByIdQueryHandlerTests.cs`,
            "backend/module/GetEntityByIdQueryHandlerTests.cs.hbs",
            context, templatesDir, result, dryRun
      );

      // ── Auto-Wiring ──
      if (!dryRun) {
            log.blank();
            log.header("Auto-Wiring into existing module");

            // ── 1. Wire DbContext  add DbSet ──
            try {
                  wireDbContext(infraDir, moduleNaming, entityNaming);
                  log.modified(`${moduleNaming.name}DbContext.cs (added DbSet<${entityNaming.name}>)`);
                  result.filesModified.push(join(infraDir, "Persistence", `${moduleNaming.name}DbContext.cs`));
            } catch (e) {
                  log.warn(`Could not modify DbContext: ${(e as Error).message}`);
            }

            // ── 2. Wire DI  add repository registration ──
            try {
                  wireDI(infraDir, moduleNaming, entityNaming);
                  log.modified(`DependencyInjection.cs (added I${entityNaming.name}Repository)`);
                  result.filesModified.push(join(infraDir, "DependencyInjection.cs"));
            } catch (e) {
                  log.warn(`Could not modify DI: ${(e as Error).message}`);
            }

            // 2b. Wire Application DI: add mapping rule registration
            try {
                  wireApplicationMappingRule(appDir, moduleNaming, entityNaming);
                  log.modified(`Application/DependencyInjection.cs (added ${entityNaming.name}MappingRule)`);
                  result.filesModified.push(join(appDir, "DependencyInjection.cs"));
            } catch (e) {
                  log.warn(`Could not modify Application DI: ${(e as Error).message}`);
            }

            // 3. Seed permissions in Identity's PermissionSeeder.cs
            try {
                  const seederPath = join(
                        config.paths.backend.modulesDir,
                        "Identity", "Identity.Infrastructure", "Persistence", "Seeding", "PermissionSeeder.cs"
                  );
                  if (existsSync(seederPath)) {
                        wirePermissionSeeder(seederPath, entityNaming, moduleNaming.name);
                        log.modified("PermissionSeeder.cs (added entity permissions)");
                        result.filesModified.push(seederPath);
                  } else {
 log.warn("PermissionSeeder.cs not found skipping permission seeding");
                  }
            } catch (e) {
                  log.warn(`Could not modify PermissionSeeder.cs: ${(e as Error).message}`);
            }

            // 4. Check for existing cleanup job and inform about the new entity
            if (cleanerBgService) {
                  const cleanupJobPath = join(
                        infraDir, "BackgroundJobs",
                        `${moduleNaming.name}SoftDeleteCleanupJob.cs`
                  );
                  if (existsSync(cleanupJobPath)) {
                        log.success(
 `${moduleNaming.name}SoftDeleteCleanupJob auto-discovers ${entityNaming.name} no changes needed`
                        );
                  } else {
                        log.warn(
                              `No SoftDeleteCleanupJob found for ${moduleNaming.name}. ` +
                              `Soft-deleted ${entityNaming.namePlural} will NOT be permanently cleaned up. ` +
                              `Re-create the module with cleanup, or add a job manually.`
                        );
                  }
            }

            // 5. Wire webhook event registration (when --with-webhooks)
            if (withWebhooks) {
                  try {
                        const appDiPath = join(appDir, "DependencyInjection.cs");
                        if (existsSync(appDiPath)) {
                              wireWebhookEvents(appDiPath, moduleNaming, entityNaming);
                              log.modified(`WebhookEventCatalog.cs (registered ${entityNaming.name} webhook events)`);
                              result.filesModified.push(join(appDir, "WebhookEventCatalog.cs"));
                        }
                  } catch (e) {
                        log.warn(`Could not register webhook events: ${(e as Error).message}`);
                  }
                  try {
                        const infraDiPath = join(infraDir, "DependencyInjection.cs");
                        if (existsSync(infraDiPath)) {
                              wireWebhookRegistry(infraDiPath, moduleNaming);
                              log.modified(`Infrastructure/DependencyInjection.cs (wired IWebhookEventRegistry)`);
                        }
                  } catch (e) {
                        log.warn(`Could not wire webhook registry: ${(e as Error).message}`);
                  }
            }

            // ── 6. Wire menu item in MenuProvider ──
            try {
                  const menuProviderPath = join(
                        infraDir, "Providers", `${moduleNaming.name}MenuProvider.cs`
                  );
                  if (existsSync(menuProviderPath)) {
                        wireMenuProviderItem(
                              menuProviderPath,
                              entityNaming,
                              featureOptions.requiresTenantContext ?? false,
                              featureOptions.requiresPlatformContext ?? false,
                              featureOptions.featureFlag || null
                        );
                        log.modified(`${moduleNaming.name}MenuProvider.cs (added menu item)`);
                        result.filesModified.push(menuProviderPath);
                  }
            } catch (e) {
                  log.warn(`Could not modify MenuProvider: ${(e as Error).message}`);
            }

            // ── 7. Wire entity-type catalog + existence checker entry (when custom fields enabled) ──
            // Guarded on withCustomFields alone: unlike step 5's webhook wirers,
            // these two handle the file-does-not-exist case themselves (a module
            // generated before Phase 6, or with --no-custom-fields, has neither
            // file yet), so an existsSync pre-check here would skip exactly the
            // case they exist to cover.
            if (withCustomFields) {
                  try {
                        const catalogPath = join(appDir, `${moduleNaming.name}EntityTypeCatalog.cs`);
                        wireEntityTypeCatalogEntry(catalogPath, moduleNaming, entityNaming);
                        log.modified(`${moduleNaming.name}EntityTypeCatalog.cs (registered ${entityNaming.name})`);
                        result.filesModified.push(catalogPath);
                  } catch (e) {
                        log.warn(`Could not wire entity-type catalog: ${(e as Error).message}`);
                  }
                  try {
                        const checkerPath = join(appDir, "Services", `${moduleNaming.name}EntityExistenceChecker.cs`);
                        wireEntityExistenceCheckerEntry(checkerPath, moduleNaming, entityNaming);
                        log.modified(`${moduleNaming.name}EntityExistenceChecker.cs (added ${entityNaming.name} case)`);
                        result.filesModified.push(checkerPath);
                  } catch (e) {
                        log.warn(`Could not wire entity existence checker: ${(e as Error).message}`);
                  }
            }
      }

      return result;
}

// ── Helpers ──

async function createFeatureFile(
      dir: string,
      fileName: string,
      templatePath: string,
      context: Record<string, unknown>,
      templatesDir: string,
      result: BackendFeatureResult,
      dryRun: boolean
): Promise<void> {
      const filePath = join(dir, fileName);
      const content = renderTemplate(templatesDir, templatePath, context);
      const normalized = normalizeEndings(content, fileName.endsWith(".cs"));

      if (dryRun) {
            log.dryRun(filePath);
      } else {
            const created = createFile(filePath, normalized);
            if (created) {
                  log.created(filePath);
                  result.filesCreated.push(filePath);
            } else {
                  log.skipped(filePath);
            }
      }
}

// All wirer functions are in ./feature-wirers.ts
