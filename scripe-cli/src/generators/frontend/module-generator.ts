/**
 * Frontend Module Generator
 *
 * Creates the frontend module structure with domain, data, and presentation layers.
 */

import { join } from "path";
import { existsSync, readFileSync, writeFileSync } from "fs";
import { createFile, ensureDir, normalizeEndings } from "../../utils/file-ops.js";
import { renderTemplate } from "../../utils/template-engine.js";
import { createNamingContext, toSingular, toPascalCase, type NamingContext } from "../../utils/naming.js";
import { log } from "../../utils/logger.js";
import type { ResolvedConfig } from "../../config/scripe-config.js";
import { wirePermissionsTs, wireModuleRegistry } from "./module-wirers.js";
import { isDataExchangeForbiddenTarget } from "@scripe/codegen";

export interface FrontendModuleResult {
      filesCreated: string[];
      filesModified: string[];
}

export interface FrontendModuleOptions {
      /** Whether to set entityTypeKey on the generated CrudConfig (default: true) */
      withCustomFields?: boolean;
      /**
       * Explicit first entity name, as passed to the backend generator's
       * `--entity` flag. Used ONLY to resolve entityTypeKey (see
       * resolveEntityTypeKeyNaming below) so it matches what the backend
       * registers -- does not affect entityNaming or any generated file/class
       * name in this file, which stay keyed off the module name as before.
       */
      entityName?: string;
      /**
       * Whether the module was generated with --with-no-entity. The backend
       * registers no catalog entry at all in that case (module-generator.ts:165
       * gates catalog/checker generation on `!withNoEntity`), so entityTypeKey
       * is omitted here too rather than pointing at an entity type that was
       * never registered anywhere (default: false).
       */
      withNoEntity?: boolean;
      /** Wire GenericCrudView dataExchange toolbar config for the module's initial entity */
      importExport?: boolean;
      blueprint?: import("@scripe/codegen").BlueprintV1;
}

/**
 * Resolves the entity name used ONLY for building entityTypeKey
 * ("widget.widgets"), mirroring generators/backend/module-generator.ts's
 * default-entity resolution (generateBackendModule, ~lines 76-94) exactly: an
 * explicit --entity override wins; otherwise the module name is singularized;
 * if that's a no-op (the module name already looks singular), the result is
 * force-flipped -- trailing "s" added or stripped -- so it never collides with
 * the module name, the same anti-collision rule the backend's own comment
 * documents ("Entity name MUST differ from module name to avoid C# namespace
 * collision").
 *
 * Deliberately separate from `entityNaming` in generateFrontendModule below,
 * which still drives every generated file/class name in this module (Entity.ts,
 * I{Entity}Repository.ts, {Entity}Model.ts, {Entity}ListView.tsx, ...) and stays
 * exactly `createNamingContext(moduleName)` as before -- unrelated to this fix.
 * Reproduced here rather than imported from generators/backend/module-generator.ts
 * because the two generators are separate code paths that only happen to run
 * from the same CLI command (see entityTypeKeyFor in
 * generators/backend/feature-wirers.ts for the backend-side twin).
 */
function resolveEntityTypeKeyNaming(moduleNaming: NamingContext, explicitEntityName?: string): NamingContext {
      let resolvedEntityName = explicitEntityName
            ? toPascalCase(explicitEntityName)
            : toSingular(moduleNaming.name);

      if (resolvedEntityName === moduleNaming.name) {
            resolvedEntityName = moduleNaming.name.endsWith("s") || moduleNaming.name.endsWith("S")
                  ? moduleNaming.name.slice(0, -1)
                  : `${moduleNaming.name}s`;
      }

      return createNamingContext(resolvedEntityName);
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
      const withNoEntity = moduleOptions.withNoEntity === true; // default false, mirrors the backend's idiom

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

      const bp = moduleOptions.blueprint;
      const firstBpEntity = bp?.entities[0];

      const context = {
            module: moduleNaming,
            entity: firstBpEntity ? createNamingContext(firstBpEntity.name) : entityNaming,
            properties: [], // Empty for stub generation
            withCustomFields,
            withNoEntity,
            entityLocales: firstBpEntity?.locales,
            // Cross-module entity-type key ("workmanagement.work-item"), consumed by the
            // Custom Fields extension via CrudConfig.entityTypeKey. Computed independently
            // here -- deliberately NOT imported from generators/backend/module-generator.ts
            // -- because the backend and frontend generators are separate code paths that
            // only happen to run from the same CLI command. Must stay byte-identical to the
            // backend's convention (see entityTypeKeyFor in generators/backend/feature-wirers.ts
            // and entityTypeModulePrefix in generators/backend/module-generator.ts):
            // `${module.name.toLowerCase()}.${entity.kebabName}` -- no separator on the module
            // segment. The entity half is NOT `entityNaming` above (that's always exactly the
            // module name, unrelated to this and unchanged by this fix) -- it's
            // resolveEntityTypeKeyNaming's result, which mirrors the backend's own default/
            // --entity-aware entity resolution so the two sides register/emit the same key.
            // Omitted entirely (not an empty string) when withCustomFields is false, or when
            // withNoEntity is true (the backend registers no catalog entry at all in that case
            // -- see backend module-generator.ts:165's `!withNoEntity` gate -- so there is
            // nothing for this key to match), so the template's {{#if entityTypeKey}} guard
            // skips the line either way.
            ...(withCustomFields && !withNoEntity
                  ? {
                        entityTypeKey: `${moduleNaming.name.toLowerCase()}.${
                              resolveEntityTypeKeyNaming(moduleNaming, moduleOptions.entityName).kebabName
                        }`,
                  }
                  : {}),
            ...(moduleOptions.importExport === true &&
            !withNoEntity &&
            !isDataExchangeForbiddenTarget(
                  moduleNaming.name,
                  resolveEntityTypeKeyNaming(moduleNaming, moduleOptions.entityName).name,
            )
                  ? {
                        dataExchangeEntityKey: `${moduleNaming.name.toLowerCase()}.${
                              resolveEntityTypeKeyNaming(moduleNaming, moduleOptions.entityName).kebabName
                        }`,
                  }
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

      const isBareSkeleton = Boolean(bp && bp.entities.length === 0);
      if (!isBareSkeleton) {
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
                  join(presentationDir, "schemas"),
                  `${entityNaming.name}Schema.ts`,
                  "frontend/module/EntitySchema.ts.hbs",
                  context,
                  templatesDir,
                  result,
                  dryRun
            );
            createFrontendFile(
                  join(presentationDir, "stores"),
                  `use${entityNaming.name}Store.ts`,
                  "frontend/module/EntityStore.ts.hbs",
                  context,
                  templatesDir,
                  result,
                  dryRun
            );
            createFrontendFile(
                  join(presentationDir, "viewmodels"),
                  `use${entityNaming.name}Queries.ts`,
                  "frontend/module/useEntityQueries.ts.hbs",
                  context,
                  templatesDir,
                  result,
                  dryRun
            );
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
      }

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
      const routeDir = join(config.paths.frontend.root, "src", "routes", "_modules", moduleNaming.kebabName);
      createFrontendFile(
            routeDir,
            "index.tsx",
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
