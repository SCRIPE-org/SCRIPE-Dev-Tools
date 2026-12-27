/**
 * Backend Module Generator
 *
 * Creates the 3-project backend module structure and performs auto-wiring
 * into the solution file, ModuleRegistration.cs, and API.csproj.
 */

import { join } from "path";
import { existsSync, writeFileSync, readFileSync } from "fs";
import { createFile, ensureDir, readFile, insertBefore, insertAfter, normalizeEndings, stripJsonComments } from "../../utils/file-ops.js";
import { renderTemplate } from "../../utils/template-engine.js";
import { createNamingContext, toSingular, toPascalCase, assertSafeName, type NamingContext } from "../../utils/naming.js";
import { addModuleToSln } from "./sln-modifier.js";
import { log } from "../../utils/logger.js";
import type { ResolvedConfig } from "../../config/scripe-config.js";
import { buildDataExchangeTemplateMetadata, isDataExchangeForbiddenTarget } from "@scripe/codegen";
import { blueprintEnablesDataExchange } from "../../utils/shared-foundations-capabilities.js";
import {
  wireApiCsproj, wireProgramCs, wireCleanupJobRegistration,
  wireAppsettingsDatabase, wireDockerCompose, wireServiceDiscovery, wireGatewayDockerEnv, wireFrontendEnv,
} from "./module-wirers.js";

export interface BackendModuleResult {
      filesCreated: string[];
      filesModified: string[];
}

export interface BackendModuleOptions {
      /** Whether queries/commands should include cache interfaces (default: true) */
      cacheable?: boolean;
      /** Whether to generate a soft-delete cleanup background job (default: true) */
      cleanerBgService?: boolean;
      /** Explicit first entity name (overrides auto-singularization) */
      entityName?: string;
 /** Skip first entity creation entirely bare module skeleton */
      withNoEntity?: boolean;
      /** Whether to include IWebhookEmitter on generated CRUD commands */
      withWebhooks?: boolean;
      lookupProvider?: boolean;
      /** Whether to generate Data Exchange provider + permissions on initial entity */
      importExport?: boolean;
      /** Whether to register this module's entity with the cross-module entity-type catalog (default: true) */
      withCustomFields?: boolean;
      workspaceType?: string;
      contextScope?: string;
      featureFlag?: string;
      colorHue?: number;
      homeRoute?: string;
      platformHomeRoute?: string;
      requiredPermission?: string;
      blueprint?: import("@scripe/codegen").BlueprintV1;
}

/**
 * Generate the complete backend module (3-project structure + auto-wiring).
 */
export async function generateBackendModule(
      moduleName: string,
      config: ResolvedConfig,
      dryRun = false,
      moduleOptions: BackendModuleOptions = {}
): Promise<BackendModuleResult> {
      // Validate BEFORE any path is built from this name: naming.ts derives every
      // path/file-name variant (name, kebabName, ...) from the same raw string, so
      // a single check here closes traversal/absolute-path injection for all of them.
      assertSafeName(moduleName, "module name");
      if (moduleOptions.entityName) assertSafeName(moduleOptions.entityName, "entity name");
      const naming = createNamingContext(moduleName);
      const moduleDir = join(config.paths.backend.modulesDir, naming.name);
      const templatesDir = config.paths.cli.templatesDir;
      const cacheable = moduleOptions.cacheable !== false; // default true
      const cleanerBgService = moduleOptions.cleanerBgService !== false; // default true
      const withNoEntity = moduleOptions.withNoEntity === true;
      const withWebhooks = moduleOptions.withWebhooks === true; // default false
      const lookupProvider = moduleOptions.lookupProvider === true;
      const dataExchange = moduleOptions.importExport === true && !withNoEntity;
      const withCustomFields = moduleOptions.withCustomFields !== false; // default true

      if (moduleOptions.blueprint?.entities?.some((e) => e.security?.idempotent === true)) {
            throw new Error(
                  "Blueprint requests durable idempotency, but the CLI has no module-owned receipt/fingerprint contract. " +
                  "Define operation identity, fingerprint/version, receipt transaction/retention, replay authorization and side-effect policy before generation."
            );
      }

      // Resolve entity naming:
      // 1. Explicit --entity flag wins
      // 2. Otherwise auto-singularize the module name
      let entityNaming: NamingContext | undefined;
      if (!withNoEntity) {
            let resolvedEntityName = moduleOptions.entityName
                  ? toPascalCase(moduleOptions.entityName)
                  : toSingular(naming.name);

            // SAFETY: Entity name MUST differ from module name to avoid C# namespace collision.
            // If singularization didn't change the name, flip it:
            // ── Module "Order"  Entity "Orders" (pluralize) ──
            // ── Module "Orders"  Entity "Order" (already singular, but if same, force trim) ──
            if (resolvedEntityName === naming.name) {
                  // Try the opposite: if module looks plural, force-trim trailing 's'
                  // If module looks singular, force-add 's'
                  if (naming.name.endsWith("s") || naming.name.endsWith("S")) {
                        resolvedEntityName = naming.name.slice(0, -1);
                  } else {
                        resolvedEntityName = naming.name + "s";
                  }
            }

            entityNaming = createNamingContext(resolvedEntityName);
            log.info(`Entity: ${entityNaming.name} (${entityNaming.namePlural})`);
      } else {
            log.info("No initial entity (--with-no-entity)");
      }

      if (dataExchange && entityNaming) {
            if (isDataExchangeForbiddenTarget(naming.name, entityNaming.name)) {
                  throw new Error(`Data Exchange scaffolding is forbidden on entity '${entityNaming.name}' in module '${naming.name}'.`);
            }
            if (moduleOptions.contextScope === "PlatformOnly") {
                  throw new Error(`Data Exchange scaffolding on entity '${entityNaming.name}' requires tenant scope and cannot run with PlatformOnly context.`);
            }
      }

      const result: BackendModuleResult = {
            filesCreated: [],
            filesModified: [],
      };

      const bp = moduleOptions.blueprint;
      const hasRowFilter = bp?.entities.some((e) => e.security?.rowFilter && e.security.rowFilter !== "None") ?? false;
      const permissionEntries: Array<Record<string, unknown>> = [];
      if (bp) {
            for (const ent of bp.entities) {
                  const entNaming = createNamingContext(ent.name);
                  const roleGrantsMap = ent.security?.defaultRoleGrants || ent.security?.rbac || {};
                  const actions: Array<{ action: string; descEn: string; descAr: string; nameEn: string; nameAr: string }> = [
                        {
                              action: "view",
                              descEn: `View the list of ${entNaming.camelNamePlural} and their basic information.`,
                              descAr: `عرض قائمة ${entNaming.namePlural} ومعلوماتهم الأساسية.`,
                              nameEn: `View ${entNaming.namePlural}`,
                              nameAr: `عرض ${entNaming.namePlural}`,
                        },
                        {
                              action: "create",
                              descEn: `Create new ${entNaming.camelName} records.`,
                              descAr: `إنشاء سجلات ${entNaming.name} جديدة.`,
                              nameEn: `Create ${entNaming.name}`,
                              nameAr: `إنشاء ${entNaming.name}`,
                        },
                        {
                              action: "update",
                              descEn: `Modify existing ${entNaming.camelName} details.`,
                              descAr: `تعديل تفاصيل ${entNaming.name} الحالي.`,
                              nameEn: `Update ${entNaming.name}`,
                              nameAr: `تعديل ${entNaming.name}`,
                        },
                        {
                              action: "delete",
                              descEn: `Delete a ${entNaming.camelName} record (soft delete).`,
                              descAr: `حذف سجل ${entNaming.name} (حذف مؤقت).`,
                              nameEn: `Delete ${entNaming.name}`,
                              nameAr: `حذف ${entNaming.name}`,
                        },
                  ];
                  if (moduleOptions.importExport === true || blueprintEnablesDataExchange(ent.enterprise?.dataExchange)) {
                        actions.push(
                              {
                                    action: "import",
                                    descEn: `Import ${entNaming.camelNamePlural} from Excel or CSV via Data Exchange.`,
                                    descAr: `استيراد ${entNaming.namePlural} من ملف إكسل أو CSV عبر تبادل البيانات.`,
                                    nameEn: `Import ${entNaming.namePlural}`,
                                    nameAr: `استيراد ${entNaming.namePlural}`,
                              },
                              {
                                    action: "export",
                                    descEn: `Export ${entNaming.camelNamePlural} to Excel or CSV via Data Exchange.`,
                                    descAr: `تصدير ${entNaming.namePlural} إلى ملف إكسل أو CSV عبر تبادل البيانات.`,
                                    nameEn: `Export ${entNaming.namePlural}`,
                                    nameAr: `تصدير ${entNaming.namePlural}`,
                              },
                        );
                  }
                  for (const act of actions) {
                        const grantedRoles = new Set<string>();
                        for (const [k, vals] of Object.entries(roleGrantsMap)) {
                              if (!Array.isArray(vals)) continue;
                              if (k.toLowerCase() === act.action) {
                                    for (const r of vals) grantedRoles.add(r);
                              } else if (vals.some((v) => v.toLowerCase() === act.action || v === "*")) {
                                    grantedRoles.add(k);
                              }
                        }
                        const rolesArr = Array.from(grantedRoles);
                        permissionEntries.push({
                              resource: entNaming.kebabNamePlural,
                              action: act.action,
                              descriptionEn: act.descEn,
                              descriptionAr: act.descAr,
                              nameEn: act.nameEn,
                              nameAr: act.nameAr,
                              category: `${naming.name} Management`,
                              requiredModule: naming.name,
                              defaultRolesLiteral: rolesArr.length > 0 ? rolesArr.map((r) => `"${r}"`).join(", ") : undefined,
                        });
                  }
            }
      }

      const bpDataExchangeEntities = bp
            ? bp.entities
                    .filter((ent) => moduleOptions.importExport === true || blueprintEnablesDataExchange(ent.enterprise?.dataExchange))
                    .map((ent) => createNamingContext(ent.name).name)
            : [];
      const dxMeta = dataExchange && entityNaming
            ? buildDataExchangeTemplateMetadata([
                    { name: "Name", csharpType: "string", isRequired: true, maxLengthValue: 200 },
                    { name: "Description", csharpType: "string?", isNullable: true, maxLengthValue: 500 },
              ])
            : undefined;
      const dataExchangeEntities = bpDataExchangeEntities.length > 0
            ? bpDataExchangeEntities
            : dataExchange && entityNaming
              ? [entityNaming.name]
              : [];

      const templateContext: Record<string, unknown> = {
            module: naming,
            targetFramework: config.defaults.targetFramework,
            cacheable,
            withNoEntity,
            withWebhooks,
            withCustomFields,
            lookupProvider,
            dataExchange,
            hasDataExchangeEntities: dataExchangeEntities.length > 0,
            dataExchangeEntities: dataExchangeEntities.length > 0 ? dataExchangeEntities : undefined,
            ...(dataExchange && entityNaming
                  ? {
                          dataExchangeEntityKey: `${naming.name.toLowerCase()}.${entityNaming.kebabName}`,
                          isDdd: false,
                          searchProperties: [{ name: "Name" }, { name: "Description" }],
                          ...(dxMeta ?? {}),
                    }
                  : {}),
            lookupDisplayField: "Name",
            lookupHasIsActive: false,
            lookupRepositoryClass: entityNaming ? `${entityNaming.name}Repository` : "EntityRepository",
            lookupSearchProperties: [{ name: "Name", isNullable: false }],
            entityTypeModulePrefix: naming.name.toLowerCase(),
            // The starter entity is rendered by the module index, not a nested feature page.
            menuRoute: "/" + naming.kebabName,
            workspaceType: moduleOptions.workspaceType || "Module",
            contextScope: moduleOptions.contextScope || "TenantOnly",
            featureFlag: moduleOptions.featureFlag || `${naming.name}.Access`,
            colorHue: moduleOptions.colorHue !== undefined ? moduleOptions.colorHue : 220,
            homeRoute: moduleOptions.homeRoute || `/${naming.kebabName}`,
            platformHomeRoute: moduleOptions.platformHomeRoute || null,
            requiredPermission: moduleOptions.requiredPermission || null,
            hasRowFilter,
            permissionEntries: permissionEntries.length > 0 ? permissionEntries : undefined,
            ...(entityNaming ? { entity: entityNaming } : {}),
      };

      log.header(`Backend Module: ${naming.name}`);

      // ── 1. Create Domain Project ──
      const domainDir = join(moduleDir, `${naming.name}.Domain`);
      await createProjectFile(domainDir, `${naming.name}.Domain.csproj`, "backend/module/Domain.csproj.hbs", templateContext, templatesDir, result, dryRun);
      await createProjectFile(domainDir, "GlobalUsings.cs", "backend/module/GlobalUsings.cs.hbs", templateContext, templatesDir, result, dryRun);

      // Domain Entity + Repository Interface (skipped if --with-no-entity)
      if (!withNoEntity && entityNaming) {
            await createProjectFile(
                  join(domainDir, "Entities"),
                  `${entityNaming.name}.cs`,
                  "backend/module/Entity.cs.hbs",
                  templateContext, templatesDir, result, dryRun
            );

            await createProjectFile(
                  join(domainDir, "Interfaces"),
                  `I${entityNaming.name}Repository.cs`,
                  "backend/module/IEntityRepository.cs.hbs",
                  templateContext, templatesDir, result, dryRun
            );

            await createProjectFile(
                  join(domainDir, "Specifications"),
                  `${entityNaming.name}SearchSpec.cs`,
                  "backend/module/EntitySearchSpec.cs.hbs",
                  templateContext, templatesDir, result, dryRun
            );
            if (lookupProvider) {
                  await createProjectFile(
                        join(domainDir, "Specifications"),
                        `${entityNaming.name}LookupSearchSpec.cs`,
                        "backend/module/EntityLookupSearchSpec.cs.hbs",
                        templateContext, templatesDir, result, dryRun
                  );
            }
      }

      // ── 2. Create Application Project ──
      const appDir = join(moduleDir, `${naming.name}.Application`);
      await createProjectFile(appDir, `${naming.name}.Application.csproj`, "backend/module/Application.csproj.hbs", templateContext, templatesDir, result, dryRun);
      await createProjectFile(appDir, "DependencyInjection.cs", "backend/module/ApplicationDI.cs.hbs", templateContext, templatesDir, result, dryRun);

      // Webhook Event Catalog (only when --with-webhooks is specified)
      if (withWebhooks) {
            await createProjectFile(appDir, "WebhookEventCatalog.cs", "backend/module/WebhookEventCatalog.cs.hbs", templateContext, templatesDir, result, dryRun);
      }

      // Entity-Type Catalog + Existence Checker (only when custom fields enabled and an initial entity exists)
      if (withCustomFields && !withNoEntity && entityNaming) {
            await createProjectFile(appDir, `${naming.name}EntityTypeCatalog.cs`, "backend/module/EntityTypeCatalog.cs.hbs", templateContext, templatesDir, result, dryRun);
            await createProjectFile(join(appDir, "Services"), `${naming.name}EntityExistenceChecker.cs`, "backend/module/EntityExistenceChecker.cs.hbs", templateContext, templatesDir, result, dryRun);
      }

      // The opt-in provider uses the generated module entity's explicit Name field and Core FLS resolver.
      if (lookupProvider && entityNaming && !withNoEntity) {
            await createProjectFile(
                  join(appDir, "Services"),
                  `${entityNaming.name}EntityLookupProvider.cs`,
                  "backend/feature/FeatureEntityLookupProvider.cs.hbs",
                  templateContext, templatesDir, result, dryRun
            );
      }

      // Module-Specific Unit of Work Interface (Abstractions)
      await createProjectFile(
            join(appDir, "Abstractions"),
            `I${naming.name}UnitOfWork.cs`,
            "backend/module/IModuleUnitOfWork.cs.hbs",
            templateContext, templatesDir, result, dryRun
      );

      // Commands, Queries, DTOs, and mapping rule (skipped if --with-no-entity)
      if (!withNoEntity && entityNaming) {
            // Commands (SCRIPE)
            const commandsDir = join(appDir, "Commands");
            await createProjectFile(commandsDir, `${entityNaming.name}Commands.cs`, "backend/module/EntityCommands.cs.hbs", templateContext, templatesDir, result, dryRun);
            await createProjectFile(commandsDir, `Create${entityNaming.name}CommandHandler.cs`, "backend/module/CreateEntityCommandHandler.cs.hbs", templateContext, templatesDir, result, dryRun);
            await createProjectFile(commandsDir, `Update${entityNaming.name}CommandHandler.cs`, "backend/module/UpdateEntityCommandHandler.cs.hbs", templateContext, templatesDir, result, dryRun);
            await createProjectFile(commandsDir, `Delete${entityNaming.name}CommandHandler.cs`, "backend/module/DeleteEntityCommandHandler.cs.hbs", templateContext, templatesDir, result, dryRun);

            // Queries (SCRIPE)
            const queriesDir = join(appDir, "Queries");
            await createProjectFile(queriesDir, `${entityNaming.name}Queries.cs`, "backend/module/EntityQueries.cs.hbs", templateContext, templatesDir, result, dryRun);
            await createProjectFile(queriesDir, `Get${entityNaming.namePlural}QueryHandler.cs`, "backend/module/GetEntitiesQueryHandler.cs.hbs", templateContext, templatesDir, result, dryRun);
            await createProjectFile(queriesDir, `Get${entityNaming.name}ByIdQueryHandler.cs`, "backend/module/GetEntityByIdQueryHandler.cs.hbs", templateContext, templatesDir, result, dryRun);

            // DTOs
            const dtosDir = join(appDir, "DTOs");
            await createProjectFile(dtosDir, `${entityNaming.name}ListResponse.cs`, "backend/module/EntityListResponse.cs.hbs", templateContext, templatesDir, result, dryRun);
            await createProjectFile(dtosDir, `${entityNaming.name}Response.cs`, "backend/module/EntityResponse.cs.hbs", templateContext, templatesDir, result, dryRun);
            await createProjectFile(dtosDir, `Create${entityNaming.name}Request.cs`, "backend/module/CreateEntityRequest.cs.hbs", templateContext, templatesDir, result, dryRun);
            await createProjectFile(dtosDir, `Update${entityNaming.name}Request.cs`, "backend/module/UpdateEntityRequest.cs.hbs", templateContext, templatesDir, result, dryRun);

            // Explicit mapping rule
            await createProjectFile(
                  join(appDir, "Mapping"),
                  `${entityNaming.name}MappingRule.cs`,
                  "backend/module/EntityMappingRule.cs.hbs",
                  templateContext, templatesDir, result, dryRun
            );
      }

      // Resources (locale files)
      const resourcesDir = join(appDir, "Resources");
      await createProjectFile(resourcesDir, "en.json", "backend/module/en.json.hbs", templateContext, templatesDir, result, dryRun);
      await createProjectFile(resourcesDir, "ar.json", "backend/module/ar.json.hbs", templateContext, templatesDir, result, dryRun);

      // ── 3. Create Infrastructure Project ──
      const infraDir = join(moduleDir, `${naming.name}.Infrastructure`);
      await createProjectFile(infraDir, `${naming.name}.Infrastructure.csproj`, "backend/module/Infrastructure.csproj.hbs", templateContext, templatesDir, result, dryRun);
      await createProjectFile(infraDir, "DependencyInjection.cs", "backend/module/InfrastructureDI.cs.hbs", templateContext, templatesDir, result, dryRun);
      await createProjectFile(
            join(infraDir, "Persistence"),
            `${naming.name}DbContext.cs`,
            "backend/module/DbContext.cs.hbs",
            templateContext,
            templatesDir,
            result,
            dryRun
      );

      // Enterprise Multi-Database derived contexts
      await createProjectFile(
            join(infraDir, "Persistence"),
            `ProviderDbContexts.cs`,
            "backend/module/ProviderDbContexts.cs.hbs",
            templateContext,
            templatesDir,
            result,
            dryRun
      );

      // Module-Specific Unit of Work Implementation (Persistence)
      await createProjectFile(
            join(infraDir, "Persistence"),
            `${naming.name}UnitOfWork.cs`,
            "backend/module/ModuleUnitOfWork.cs.hbs",
            templateContext,
            templatesDir,
            result,
            dryRun
      );

      // Design-time factory for EF Core migration tools (add-migration, update-database)
      // Without this, migrations fail with "Cannot resolve scoped service from root provider"
      await createProjectFile(
            infraDir,
            `${naming.name}DbContextFactory.cs`,
            "backend/module/DbContextFactory.cs.hbs",
            templateContext,
            templatesDir,
            result,
            dryRun
      );

      // Repository Implementation + Entity Configuration (skipped if --with-no-entity)
      if (!withNoEntity && entityNaming) {
            await createProjectFile(
                  join(infraDir, "Persistence", "Repositories"),
                  `${entityNaming.name}Repository.cs`,
                  "backend/module/EntityRepository.cs.hbs",
                  templateContext, templatesDir, result, dryRun
            );

            await createProjectFile(
                  join(infraDir, "Persistence", "Configurations"),
                  `${entityNaming.name}Configuration.cs`,
                  "backend/module/EntityConfig.cs.hbs",
                  templateContext, templatesDir, result, dryRun
            );

            if (dataExchange) {
                  await createProjectFile(
                        join(infraDir, "DataExchange"),
                        `${entityNaming.name}DataExchangeProvider.cs`,
                        "backend/feature/FeatureEntityDataExchangeProvider.cs.hbs",
                        templateContext, templatesDir, result, dryRun
                  );
            }
      }

      // ── 3b. Background Jobs (Soft-Delete Cleanup) ──
      if (cleanerBgService) {
            await createProjectFile(
                  join(infraDir, "BackgroundJobs"),
                  `${naming.name}SoftDeleteCleanupJob.cs`,
                  "backend/module/SoftDeleteCleanupJob.cs.hbs",
                  templateContext, templatesDir, result, dryRun
            );
      }

      // ── 3c. Module Seeder (CLI seed support) ──
      await createProjectFile(
            join(infraDir, "Persistence"),
            `${naming.name}ModuleSeeder.cs`,
            "backend/module/ModuleSeeder.cs.hbs",
            templateContext, templatesDir, result, dryRun
      );

      // --- 3d. Providers (PermissionProvider + MenuProvider) ---
      // Auto-discovered by DatabaseSeeder via IModulePermissionProvider / IModuleMenuProvider DI.
      // No edits to PermissionSeeder.cs required for new modules.
      const providersDir = join(infraDir, "Providers");
      await createProjectFile(
            providersDir,
            `${naming.name}PermissionProvider.cs`,
            "backend/module/PermissionProvider.cs.hbs",
            templateContext, templatesDir, result, dryRun
      );
      await createProjectFile(
            providersDir,
            `${naming.name}MenuProvider.cs`,
            "backend/module/MenuProvider.cs.hbs",
            templateContext, templatesDir, result, dryRun
      );

      // ── 3e. Create Application Tests Project ──
      const testsProjectName = `${naming.name}.Application.Tests`;
      const testsProjectDir = join(config.paths.backend.root, "tests", testsProjectName);
      await createProjectFile(
            testsProjectDir,
            `${testsProjectName}.csproj`,
            "backend/module/Tests.csproj.hbs",
            templateContext,
            templatesDir,
            result,
            dryRun
      );
      await createProjectFile(
            testsProjectDir,
            "GlobalUsings.cs",
            "backend/module/TestsGlobalUsings.cs.hbs",
            templateContext,
            templatesDir,
            result,
            dryRun
      );

      // Scaffold handler unit tests (skipped if --with-no-entity)
      if (!withNoEntity && entityNaming) {
            await createProjectFile(
                  join(testsProjectDir, "Commands"),
                  `Create${entityNaming.name}CommandHandlerTests.cs`,
                  "backend/module/CreateEntityCommandHandlerTests.cs.hbs",
                  templateContext, templatesDir, result, dryRun
            );
            await createProjectFile(
                  join(testsProjectDir, "Commands"),
                  `Update${entityNaming.name}CommandHandlerTests.cs`,
                  "backend/module/UpdateEntityCommandHandlerTests.cs.hbs",
                  templateContext, templatesDir, result, dryRun
            );
            await createProjectFile(
                  join(testsProjectDir, "Commands"),
                  `Delete${entityNaming.name}CommandHandlerTests.cs`,
                  "backend/module/DeleteEntityCommandHandlerTests.cs.hbs",
                  templateContext, templatesDir, result, dryRun
            );
            await createProjectFile(
                  join(testsProjectDir, "Queries"),
                  `Get${entityNaming.name}ByIdQueryHandlerTests.cs`,
                  "backend/module/GetEntityByIdQueryHandlerTests.cs.hbs",
                  templateContext, templatesDir, result, dryRun
            );
            if (lookupProvider) {
                  await createProjectFile(
                        join(testsProjectDir, "Services"),
                        `${entityNaming.name}EntityLookupProviderTests.cs`,
                        "backend/feature/FeatureEntityLookupProviderTests.cs.hbs",
                        templateContext, templatesDir, result, dryRun
                  );
                  await createProjectFile(
                        join(testsProjectDir, "Persistence"),
                        `${entityNaming.name}LookupRepositoryScopeTests.cs`,
                        "backend/feature/FeatureLookupRepositoryScopeTests.cs.hbs",
                        { ...templateContext, lookupRepositoryClass: `${entityNaming.name}Repository` },
                        templatesDir, result, dryRun
                  );
            }
      }

      // ── 4. Create Controller in Host (skipped if --with-no-entity) ──
      if (!withNoEntity && entityNaming) {
            const controllersDir = join(config.paths.backend.hostDir, "Controllers", naming.name);
            await createProjectFile(
                  controllersDir,
                  `${entityNaming.namePlural}Controller.cs`,
                  "backend/module/EntityController.cs.hbs",
                  templateContext, templatesDir, result, dryRun
            );
      }

      // ── 5. Auto-wiring ──

      if (!dryRun) {
            log.blank();
            log.header("Auto-Wiring");

            // 4a. Add to .sln
            try {
                  addModuleToSln(config.paths.backend.solutionFile, naming.name);
                  log.modified(`${config.paths.backend.solutionFile.split(/[/\\]/).pop()} (added ${naming.name} projects)`);
                  result.filesModified.push(config.paths.backend.solutionFile);
            } catch (e) {
                  log.warn(`Could not modify .sln: ${(e as Error).message}`);
            }

            // 4b. Add ProjectReference to API.csproj
            try {
                  wireApiCsproj(config.paths.backend.apiCsproj, naming.name);
                  log.modified("API.csproj (added ProjectReference)");
                  result.filesModified.push(config.paths.backend.apiCsproj);
            } catch (e) {
                  log.warn(`Could not modify API.csproj: ${(e as Error).message}`);
            }

            // 4c. Add to ModuleRegistration.cs (extracted from Program.cs)
            try {
                  wireProgramCs(config.paths.backend.moduleRegistrationCs, naming.name);
                  log.modified("ModuleRegistration.cs (added module registration)");
                  result.filesModified.push(config.paths.backend.moduleRegistrationCs);
            } catch (e) {
                  log.warn(`Could not modify ModuleRegistration.cs: ${(e as Error).message}`);
            }

            // 4d. Providers generated in Providers/ + registered in InfrastructureDI.
            //     DatabaseSeeder auto-discovers via IModulePermissionProvider / IModuleMenuProvider.
            log.info(`Providers: ${naming.name}PermissionProvider + ${naming.name}MenuProvider (auto-discovered via DI)`);

            // 4e. Wire cleanup job into BackgroundJobsConfiguration.cs
            if (cleanerBgService) {
                  try {
                        const bgConfigPath = join(
                              config.paths.backend.hostDir, "Extensions", "BackgroundJobsConfiguration.cs"
                        );
                        if (existsSync(bgConfigPath)) {
                              wireCleanupJobRegistration(bgConfigPath, naming);
                              log.modified("BackgroundJobsConfiguration.cs (added cleanup job)");
                              result.filesModified.push(bgConfigPath);
                        } else {
 log.warn("BackgroundJobsConfiguration.cs not found skipping cleanup job wiring");
                        }
                  } catch (e) {
                        log.warn(`Could not wire cleanup job: ${(e as Error).message}`);
                  }
            }

            // 4f. Wire database config in appsettings.json
            try {
                  const appsettingsPath = join(config.paths.backend.hostDir, "appsettings.json");
                  if (existsSync(appsettingsPath)) {
                        wireAppsettingsDatabase(appsettingsPath, naming.name);
                        log.modified("appsettings.json (added module database config)");
                        result.filesModified.push(appsettingsPath);
                  } else {
 log.warn("appsettings.json not found skipping database config");
                  }
            } catch (e) {
                  log.warn(`Could not modify appsettings.json: ${(e as Error).message}`);
            }

            // 4g. Wire docker-compose.yml service block (microservice mode)
            try {
                  const dockerPath = join(config.paths.backend.root, "docker-compose.yml");
                  if (existsSync(dockerPath)) {
                        wireDockerCompose(dockerPath, naming);
                        log.modified("docker-compose.yml (added module service)");
                        result.filesModified.push(dockerPath);
                  }
            } catch (e) {
                  log.warn(`Could not modify docker-compose.yml: ${(e as Error).message}`);
            }

            // 4h. Wire ServiceDiscovery in appsettings.json
            let allocatedPort = 0;
            try {
                  const appsettingsPath = join(config.paths.backend.hostDir, "appsettings.json");
                  if (existsSync(appsettingsPath)) {
                        allocatedPort = wireServiceDiscovery(appsettingsPath, naming.name);
                        if (allocatedPort) {
                              log.modified(`appsettings.json (added ServiceDiscovery for ${naming.name} on port ${allocatedPort})`);
                        }
                  }
            } catch (e) {
                  log.warn(`Could not wire ServiceDiscovery: ${(e as Error).message}`);
            }

            // 4i. Wire gateway docker-compose env var
            try {
                  const dockerPath = join(config.paths.backend.root, "docker-compose.yml");
                  if (existsSync(dockerPath)) {
                        wireGatewayDockerEnv(dockerPath, naming);
                  }
            } catch (e) {
                  log.warn(`Could not wire gateway env: ${(e as Error).message}`);
            }

            // 4j. Wire frontend .env with module API URL (includes allocated port)
            try {
                  wireFrontendEnv(config.paths.frontend.root, naming, allocatedPort);
                  log.modified(".env (added module API URL)");
            } catch (e) {
                  log.warn(`Could not wire frontend .env: ${(e as Error).message}`);
            }
      }

      return result;
}

// ── Helpers ──

async function createProjectFile(
      dir: string,
      fileName: string,
      templatePath: string,
      context: Record<string, unknown>,
      templatesDir: string,
      result: BackendModuleResult,
      dryRun: boolean
): Promise<void> {
      const filePath = join(dir, fileName);
      const content = renderTemplate(templatesDir, templatePath, context);
      // C# files use CRLF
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

// All wirer functions are in ./module-wirers.ts
