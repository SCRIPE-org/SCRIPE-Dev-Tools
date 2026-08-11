/**
 * Frontend Module Generator
 *
 * Creates the frontend module structure with domain, data, and presentation layers.
 */

import { join } from "path";
import { existsSync, readFileSync, writeFileSync } from "fs";
import { createFile, ensureDir, normalizeEndings } from "../../utils/file-ops.js";
import { renderTemplate } from "../../utils/template-engine.js";
import { createNamingContext, type NamingContext } from "../../utils/naming.js";
import { log } from "../../utils/logger.js";
import type { ResolvedConfig } from "../../config/scripe-config.js";
import { wirePermissionsTs, wireModuleRegistry } from "./module-wirers.js";

export interface FrontendModuleResult {
      filesCreated: string[];
      filesModified: string[];
}

export interface FrontendModuleOptions {
      /** Whether to set entityTypeKey on the generated CrudConfig (default: true) */
      withCustomFields?: boolean;
}

/**
 * Generate the complete frontend module structure.
 */
export async function generateFrontendModule(
      moduleName: string,
      config: ResolvedConfig,
      dryRun = false,
      workspaceName?: string,
      moduleOptions: FrontendModuleOptions = {}
): Promise<FrontendModuleResult> {
      const moduleNaming = createNamingContext(moduleName);
      const entityNaming = createNamingContext(moduleName); // Initial entity = module name (singular)
      const templatesDir = config.paths.cli.templatesDir;
      const withCustomFields = moduleOptions.withCustomFields !== false; // default true

      const workspaceDir = workspaceName || "shared";
      const moduleDir = join(config.paths.frontend.modulesDir, workspaceDir, moduleNaming.kebabName);

      // Wire tsconfig.json paths mapping
      if (!dryRun) {
            const tsConfigPath = join(config.paths.frontend.modulesDir, "..", "..", "tsconfig.json");
            if (existsSync(tsConfigPath)) {
                  try {
                        const tsConfigContent = readFileSync(tsConfigPath, "utf-8");
                        const json = JSON.parse(tsConfigContent);
                        if (!json.compilerOptions) json.compilerOptions = {};
                        if (!json.compilerOptions.paths) json.compilerOptions.paths = {};
                        
                        const key = `@modules/${moduleNaming.kebabName}/*`;
                        const val = [`./src/modules/${workspaceDir}/${moduleNaming.kebabName}/*`];
                        
                        json.compilerOptions.paths[key] = val;
                        writeFileSync(tsConfigPath, JSON.stringify(json, null, 2), "utf-8");
                        log.info(`Added tsconfig.json path mapping: "${key}" -> "${val[0]}"`);
                  } catch (e) {
                        log.warn(`Could not auto-wire tsconfig.json paths mapping: ${(e as Error).message}`);
                  }
            }
      }

      const result: FrontendModuleResult = {
            filesCreated: [],
            filesModified: [],
      };

      const context = {
            module: moduleNaming,
            entity: entityNaming,
            properties: [], // Empty for stub generation
            withCustomFields,
            // Cross-module entity-type key ("workmanagement.work-item"), consumed by the
            // Custom Fields extension via CrudConfig.entityTypeKey. Computed independently
            // here -- deliberately NOT imported from generators/backend/module-generator.ts
            // -- because the backend and frontend generators are separate code paths that
            // only happen to run from the same CLI command. Must stay byte-identical to the
            // backend's convention (see entityTypeKeyFor in generators/backend/feature-wirers.ts
            // and entityTypeModulePrefix in generators/backend/module-generator.ts):
            // `${module.name.toLowerCase()}.${entity.kebabName}` -- no separator on the
            // module segment. Omitted entirely (not an empty string) when withCustomFields
            // is false, so the template's {{#if entityTypeKey}} guard skips the line.
            ...(withCustomFields
                  ? { entityTypeKey: `${moduleNaming.name.toLowerCase()}.${entityNaming.kebabName}` }
                  : {}),
      };

      log.header(`Frontend Module: ${moduleNaming.kebabName}`);

      // ── Module Root ──
      createFrontendFile(moduleDir, "di.ts", "frontend/module/di.ts.hbs", context, templatesDir, result, dryRun);
      createFrontendFile(moduleDir, "permission-constants.ts", "frontend/module/permission-constants.ts.hbs", context, templatesDir, result, dryRun);
      if (dryRun) {
            log.dryRun(join(moduleDir, "index.ts"));
      } else {
            const indexFilePath = join(moduleDir, "index.ts");
            const created = createFile(indexFilePath, 'export * from "./di";\nexport * from "./permission-constants";\nexport * from "./core";\n');
            if (created) {
                  log.created(indexFilePath);
                  result.filesCreated.push(indexFilePath);
            }
      }

      // ── Core Sub-module ──
      const coreDir = join(moduleDir, "core");
      createFrontendFile(coreDir, "index.ts", "frontend/module/index.ts.hbs", context, templatesDir, result, dryRun);

      // ── Domain Layer ──
      const domainDir = join(coreDir, "src", "domain");
      createFrontendFile(
            join(domainDir, "entities"),
            `${entityNaming.name}.ts`,
            "frontend/module/Entity.ts.hbs",
            context,
            templatesDir,
            result,
            dryRun
      );
      createFrontendFile(
            join(domainDir, "interfaces"),
            `I${entityNaming.name}Repository.ts`,
            "frontend/module/IEntityRepository.ts.hbs",
            context,
            templatesDir,
            result,
            dryRun
      );
      createFrontendFile(
            join(domainDir, "interfaces"),
            `I${entityNaming.name}Service.ts`,
            "frontend/module/IEntityService.ts.hbs",
            context,
            templatesDir,
            result,
            dryRun
      );

      // ── Data Layer ──
      const dataDir = join(coreDir, "src", "data");
      createFrontendFile(
            join(dataDir, "models"),
            `${entityNaming.name}Model.ts`,
            "frontend/module/EntityModel.ts.hbs",
            context,
            templatesDir,
            result,
            dryRun
      );
      createFrontendFile(
            join(dataDir, "mappers"),
            `${entityNaming.name}Mapper.ts`,
            "frontend/module/EntityMapper.ts.hbs",
            context,
            templatesDir,
            result,
            dryRun
      );
      createFrontendFile(
            join(dataDir, "repositories"),
            `${entityNaming.name}Repository.ts`,
            "frontend/module/EntityRepository.ts.hbs",
            context,
            templatesDir,
            result,
            dryRun
      );
      createFrontendFile(
            join(dataDir, "services"),
            `${entityNaming.kebabName}.endpoints.ts`,
            "frontend/module/EntityEndpoints.ts.hbs",
            context,
            templatesDir,
            result,
            dryRun
      );
      createFrontendFile(
            join(dataDir, "services"),
            `${entityNaming.name}Service.ts`,
            "frontend/module/EntityService.ts.hbs",
            context,
            templatesDir,
            result,
            dryRun
      );

      // ── Presentation Layer ──
      const presentationDir = join(coreDir, "src", "presentation");
      createFrontendFile(
            join(presentationDir, "viewmodels"),
            `use${entityNaming.name}ViewModel.ts`,
            "frontend/module/useEntityViewModel.ts.hbs",
            context,
            templatesDir,
            result,
            dryRun
      );
      createFrontendFile(
            join(presentationDir, "views"),
            `${entityNaming.name}ListView.tsx`,
            "frontend/module/EntityListView.tsx.hbs",
            context,
            templatesDir,
            result,
            dryRun
      );
      ensureDirLogged(join(presentationDir, "components"), dryRun);

      // ── Co-located Locales (lazy-loaded EN + AR) ──
      const localesDir = join(coreDir, "locales");
      createFrontendFile(
            localesDir,
            `${moduleNaming.kebabName}.en.ts`,
            "frontend/module/module.en.ts.hbs",
            context,
            templatesDir,
            result,
            dryRun
      );
      createFrontendFile(
            localesDir,
            `${moduleNaming.kebabName}.ar.ts`,
            "frontend/module/module.ar.ts.hbs",
            context,
            templatesDir,
            result,
            dryRun
      );
      createFrontendFile(
            localesDir,
            "index.ts",
            "frontend/module/locales-index.ts.hbs",
            context,
            templatesDir,
            result,
            dryRun
      );

      // ── Route Connector ──
      const routeDir = join(config.paths.frontend.appDir, "(modules)", moduleNaming.kebabName);
      createFrontendFile(
            routeDir,
            "page.tsx",
            "frontend/module/page.tsx.hbs",
            context,
            templatesDir,
            result,
            dryRun
      );

      // ── Auto-wire Permissions ──
      if (!dryRun) {
            try {
                  const permissionsPath = join(
                        config.paths.frontend.coreDir,
                        "common", "types", "permissions.ts"
                  );
                  if (existsSync(permissionsPath)) {
                        wirePermissionsTs(permissionsPath, moduleNaming, entityNaming);
                        log.modified("permissions.ts (added module permissions)");
                        result.filesModified.push(permissionsPath);
                  } else {
 log.warn("permissions.ts not found skipping permission wiring");
                  }
            } catch (e) {
                  log.warn(`Could not modify permissions.ts: ${(e as Error).message}`);
            }
      }

      // ── Auto-wire Module Locale Registry (eager loading) ──
      if (!dryRun) {
            try {
                  const registryPath = join(
                        config.paths.frontend.coreDir,
                        "locales", "module-registry.ts"
                  );
                  if (existsSync(registryPath)) {
                        wireModuleRegistry(registryPath, moduleNaming);
                        log.modified("module-registry.ts (added module locale imports)");
                        result.filesModified.push(registryPath);
                  } else {
 log.warn("module-registry.ts not found skipping locale registry wiring");
                  }
            } catch (e) {
                  log.warn(`Could not modify module-registry.ts: ${(e as Error).message}`);
            }
      }

      return result;
}

function createFrontendFile(
      dir: string,
      fileName: string,
      templatePath: string,
      context: Record<string, unknown>,
      templatesDir: string,
      result: FrontendModuleResult,
      dryRun: boolean
): void {
      const filePath = join(dir, fileName);
      const content = renderTemplate(templatesDir, templatePath, context);
      // Frontend files use LF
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

function ensureDirLogged(dir: string, dryRun: boolean): void {
      if (dryRun) {
            log.dryRun(`${dir}/`);
      } else {
            ensureDir(dir);
      }
}

// All wirer functions are in ./module-wirers.ts
