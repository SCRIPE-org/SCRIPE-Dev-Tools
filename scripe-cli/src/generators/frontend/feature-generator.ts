/**
 * Frontend Feature Generator
 *
 * Generates frontend CRUD files for a feature entity within an EXISTING module.
 * Creates a nested sub-module structure: module/feature-name/src/...
 * Wires Service + Repository into the module's DI container.
 */

import { join } from "path";
import { existsSync } from "fs";
import { createFile, normalizeEndings } from "../../utils/file-ops.js";
import { renderTemplate } from "../../utils/template-engine.js";
import { createNamingContext, toCamelCase } from "../../utils/naming.js";
import { log } from "../../utils/logger.js";
import type { ResolvedConfig } from "../../config/scripe-config.js";
import type { ParsedProperty } from "../../parsers/property-parser.js";
import { wireDIContainer, wireEntityPermissions } from "./module-wirers.js";
import { resolveFrontendModulePath } from "../../utils/scanner.js";
import { isDataExchangeForbiddenTarget, type EntitySpec } from "@scripe/codegen";
import { blueprintEnablesDataExchange } from "../../utils/shared-foundations-capabilities.js";

export interface FrontendFeatureResult {
      filesCreated: string[];
      filesModified: string[];
}

export interface FrontendFeatureOptions {
      /** Whether to set entityTypeKey on the generated CrudConfig (default: true) */
      withCustomFields?: boolean;
      /** Optional BlueprintV1 EntitySpec when invoked via --from-blueprint */
      blueprintEntity?: EntitySpec;
      /** Wire GenericCrudView dataExchange toolbar config */
      dataExchange?: boolean;
}

/**
 * Generate frontend CRUD files for a feature entity within an existing module.
 */
export async function generateFrontendFeature(
      moduleName: string,
      entityName: string,
      properties: ParsedProperty[],
      config: ResolvedConfig,
      dryRun = false,
      featureOptions: FrontendFeatureOptions = {}
): Promise<FrontendFeatureResult> {
      const moduleNaming = createNamingContext(moduleName);
      const entityNaming = createNamingContext(entityName);
      const templatesDir = config.paths.cli.templatesDir;
      const moduleDir = resolveFrontendModulePath(config.paths.frontend.modulesDir, moduleNaming.kebabName);
      const bpEntity = featureOptions.blueprintEntity;
      const withCustomFields = bpEntity?.enterprise?.customFields !== undefined
            ? bpEntity.enterprise.customFields
            : featureOptions.withCustomFields !== false; // default true

      // Validate module exists
      if (!existsSync(moduleDir) && !dryRun) {
            throw new Error(
                  `Frontend module "${moduleNaming.kebabName}" does not exist at ${moduleDir}. ` +
                  `Run "scripe new-module ${moduleNaming.name}" first.`
            );
      }

      const result: FrontendFeatureResult = {
            filesCreated: [],
            filesModified: [],
      };

      // Enrich properties with camelCase names for frontend
      const enrichedProperties = properties.map((p) => {
            const bpProp = bpEntity?.properties.find((bp) => bp.name.toLowerCase() === p.name.toLowerCase());
            const resolvedPin = bpProp?.ui?.pin && bpProp.ui.pin !== "none"
                  ? bpProp.ui.pin
                  : p.pinColumn && p.pinColumn !== "none"
                        ? p.pinColumn
                        : undefined;
            const resolvedRequired = bpProp ? bpProp.required !== false : p.isRequired;
            const resolvedZodType = bpProp && resolvedRequired && !p.isNullable
                  ? p.zodType.replace(/\.optional\(\)$/, "")
                  : p.zodType;
            return {
                  ...p,
                  camelName: toCamelCase(p.name),
                  zodType: resolvedZodType,
                  pin: resolvedPin,
                  ui: {
                        ...bpProp?.ui,
                        ...(resolvedPin ? { pin: resolvedPin } : {}),
                  },
                  isPii: bpProp?.isPii ?? p.isPii,
                  isRequired: resolvedRequired,
                  showInList: bpProp?.ui?.list ?? p.showInList,
                  showInForm: bpProp?.ui?.form ?? p.showInForm,
                  showInDetail: bpProp?.ui?.detail ?? p.showInDetail,
                  isReadOnly: (bpProp?.ui?.readOnly ?? p.isReadOnly) || Boolean(bpProp?.autoSequencePattern ?? p.autoSequencePattern),
                  uiWidget: bpProp?.ui?.widget ?? p.uiWidget,
                  formula: bpProp?.formula ?? p.formula,
                  isComputed: Boolean(bpProp?.formula ?? p.formula),
            };
      });

      const writeProperties = enrichedProperties.filter((p) => !p.isComputed && !p.formula);

      // List properties = first 5 non-FK visible in lists (PII is never listed)
      const listProperties = enrichedProperties
            .filter((p) => !p.isForeignKey && p.showInList !== false && !p.isPii)
            .slice(0, 5);

      // Form fields: showInForm=false hides a field; readOnly fields are not editable
      const formProperties = enrichedProperties.filter((p) => p.showInForm !== false && !p.isReadOnly);

      // First display property
      const firstDisplay = enrichedProperties.find((p) => p.csharpType === "string" && !p.isForeignKey && !p.isPii);
      const firstDisplayProperty = firstDisplay ? toCamelCase(firstDisplay.name) : "id";

      const uiSpec = bpEntity?.ui;
      const hasDataExchange =
            !isDataExchangeForbiddenTarget(moduleNaming.name, entityNaming.name) &&
            (featureOptions.dataExchange === true ||
                  (featureOptions.dataExchange !== false &&
                        blueprintEnablesDataExchange(bpEntity?.enterprise?.dataExchange)));
      const dataExchangeEntityKey = hasDataExchange
            ? `${moduleNaming.name.toLowerCase()}.${entityNaming.kebabName}`
            : undefined;

      const context = {
            module: moduleNaming,
            entity: entityNaming,
            properties: enrichedProperties,
            writeProperties,
            listProperties,
            formProperties,
            firstDisplayProperty,
            withCustomFields,
            ui: uiSpec ? {
                  ...uiSpec,
                  kanbanGroupField: uiSpec.kanbanGroupField ? toCamelCase(uiSpec.kanbanGroupField) : undefined,
                  calendarDateField: uiSpec.calendarDateField ? toCamelCase(uiSpec.calendarDateField) : undefined,
            } : undefined,
            // See the matching comment in generators/frontend/module-generator.ts: computed
            // independently (not imported from the backend generator), must stay
            // byte-identical to the backend's `${module.name.toLowerCase()}.${entity.kebabName}`
            // convention. Omitted entirely (not an empty string) when withCustomFields is false.
            ...(withCustomFields
                  ? { entityTypeKey: `${moduleNaming.name.toLowerCase()}.${entityNaming.kebabName}` }
                  : {}),
            ...(dataExchangeEntityKey ? { dataExchangeEntityKey } : {}),
      };

      log.header(`Frontend Feature: ${entityNaming.name} ${moduleNaming.kebabName}/${entityNaming.kebabName}`);

      // ── Sub-module root ──
      // Feature lives as a nested sub-module: module/feature-name/src/
      const featureDir = join(moduleDir, entityNaming.kebabName);

      // ── Domain Layer ──
      const domainDir = join(featureDir, "src", "domain");
      createFrontendFile(
            join(domainDir, "entities"),
            `${entityNaming.name}.ts`,
            "frontend/feature/FeatureEntity.ts.hbs",
            context, templatesDir, result, dryRun
      );
      createFrontendFile(
            join(domainDir, "interfaces"),
            `I${entityNaming.name}Repository.ts`,
            "frontend/feature/FeatureIRepository.ts.hbs",
            context, templatesDir, result, dryRun
      );
      createFrontendFile(
            join(domainDir, "interfaces"),
            `I${entityNaming.name}Service.ts`,
            "frontend/feature/FeatureIService.ts.hbs",
            context, templatesDir, result, dryRun
      );

      // ── Data Layer ──
      const dataDir = join(featureDir, "src", "data");
      createFrontendFile(
            join(dataDir, "models"),
            `${entityNaming.name}Model.ts`,
            "frontend/feature/FeatureModel.ts.hbs",
            context, templatesDir, result, dryRun
      );
      createFrontendFile(
            join(dataDir, "mappers"),
            `${entityNaming.name}Mapper.ts`,
            "frontend/feature/FeatureMapper.ts.hbs",
            context, templatesDir, result, dryRun
      );
      createFrontendFile(
            join(dataDir, "services"),
            `${entityNaming.kebabName}.endpoints.ts`,
            "frontend/feature/FeatureEndpoints.ts.hbs",
            context, templatesDir, result, dryRun
      );
      createFrontendFile(
            join(dataDir, "services"),
            `${entityNaming.name}Service.ts`,
            "frontend/feature/FeatureService.ts.hbs",
            context, templatesDir, result, dryRun
      );
      createFrontendFile(
            join(dataDir, "repositories"),
            `${entityNaming.name}Repository.ts`,
            "frontend/feature/FeatureRepository.ts.hbs",
            context, templatesDir, result, dryRun
      );

      // ── Presentation Layer ──
      const presentationDir = join(featureDir, "src", "presentation");
      createFrontendFile(
            join(presentationDir, "schemas"),
            `${entityNaming.name}Schema.ts`,
            "frontend/feature/FeatureSchema.ts.hbs",
            context, templatesDir, result, dryRun
      );
      createFrontendFile(
            join(presentationDir, "stores"),
            `use${entityNaming.name}Store.ts`,
            "frontend/feature/FeatureStore.ts.hbs",
            context, templatesDir, result, dryRun
      );
      createFrontendFile(
            join(presentationDir, "viewmodels"),
            `use${entityNaming.name}Queries.ts`,
            "frontend/feature/FeatureQuery.ts.hbs",
            context, templatesDir, result, dryRun
      );
      createFrontendFile(
            join(presentationDir, "viewmodels"),
            `use${entityNaming.name}ViewModel.ts`,
            "frontend/feature/FeatureViewModel.ts.hbs",
            context, templatesDir, result, dryRun
      );
      createFrontendFile(
            join(presentationDir, "views"),
            `${entityNaming.name}ListView.tsx`,
            "frontend/feature/FeatureListView.tsx.hbs",
            context, templatesDir, result, dryRun
      );

      // ── Route Page ──
      const routeDir = join(
            config.paths.frontend.root, "src", "routes", "_modules",
            moduleNaming.kebabName,
            entityNaming.kebabNamePlural
      );
      createFrontendFile(
            routeDir,
            "index.tsx",
            "frontend/feature/FeaturePage.tsx.hbs",
            context, templatesDir, result, dryRun
      );

      // ── Sub-module Locales ──
      const localesDir = join(featureDir, "locales");
      createFrontendFile(
            localesDir,
            `${entityNaming.kebabName}.en.ts`,
            "frontend/feature/FeatureLocalesEn.ts.hbs",
            context, templatesDir, result, dryRun
      );
      createFrontendFile(
            localesDir,
            `${entityNaming.kebabName}.ar.ts`,
            "frontend/feature/FeatureLocalesAr.ts.hbs",
            context, templatesDir, result, dryRun
      );
      createFrontendFile(
            localesDir,
            "index.ts",
            "frontend/feature/FeatureLocalesIndex.ts.hbs",
            context, templatesDir, result, dryRun
      );

      // ── Auto-Wiring ──
      if (!dryRun) {
            log.blank();
            log.header("Auto-Wiring into existing module");

            // Wire DI container (Service + Repository)
            try {
                  wireDIContainer(moduleDir, moduleNaming, entityNaming);
                  log.modified(`di.ts (added ${entityNaming.name}Service + ${entityNaming.name}Repository)`);
                  result.filesModified.push(join(moduleDir, "di.ts"));
            } catch (e) {
                  log.warn(`Could not modify di.ts: ${(e as Error).message}`);
            }

            // Wire permissions.ts
            try {
                  const permissionsPath = join(
                        config.paths.frontend.coreDir,
                        "common", "types", "permissions.ts"
                  );
                  if (existsSync(permissionsPath)) {
                        const { moduleConstantsUpdated } = wireEntityPermissions(moduleDir, permissionsPath, moduleNaming, entityNaming);
                        if (moduleConstantsUpdated) {
                              log.modified("permissions.ts (added entity permissions)");
                              result.filesModified.push(permissionsPath);
                              result.filesModified.push(join(moduleDir, "permission-constants.ts"));
                        } else {
                              log.warn(`permission-constants.ts not found under ${moduleDir} skipping entity permission wiring`);
                        }
                  } else {
                        log.warn("permissions.ts not found skipping permission wiring");
                  }
            } catch (e) {
                  log.warn(`Could not modify permissions.ts: ${(e as Error).message}`);
            }
      }

      return result;
}

// ── Helpers ──

function createFrontendFile(
      dir: string,
      fileName: string,
      templatePath: string,
      context: Record<string, unknown>,
      templatesDir: string,
      result: FrontendFeatureResult,
      dryRun: boolean
): void {
      const filePath = join(dir, fileName);
      const content = renderTemplate(templatesDir, templatePath, context);
      const normalized = normalizeEndings(content, false);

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
