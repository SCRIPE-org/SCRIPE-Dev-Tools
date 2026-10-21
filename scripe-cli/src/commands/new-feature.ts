/**
 * new-feature Command
 *
 * Generates complete CRUD files for a new entity within an existing module.
 *
 * Usage:
 *   scripe new-feature Products Invoice --properties "Title:string:required:max(200),Amount:decimal:required:min(0)"
 *   scripe new-feature Products Invoice --properties "Title:string:required" --backend-only
 *   scripe new-feature Products Invoice --properties "Title:string:required" --dry-run
 */

import { loadConfig } from "../config/scripe-config.js";
import { generateBackendFeature } from "../generators/backend/feature-generator.js";
import { generateFrontendFeature } from "../generators/frontend/feature-generator.js";
import { parseProperties } from "../parsers/property-parser.js";
import { log } from "../utils/logger.js";
import { toPascalCase, toCamelCase } from "../utils/naming.js";
import { runFeatureWizard } from "../prompts/feature-wizard.js";
import { parseStateMachine } from "../utils/state-machine.js";
import type { PropertySpec, EntitySpec, BlueprintV1 } from "@scripe/codegen";

interface NewFeatureOptions {
      fromBlueprint?: string;
      entity?: string;
      properties?: string;
      backendOnly?: boolean;
      frontendOnly?: boolean;
      noController?: boolean;
      noCache?: boolean;
      noCleanerBgService?: boolean;
      noCustomFields?: boolean;
      withWebhooks?: boolean;
      requiresTenantContext?: boolean;
      requiresPlatformContext?: boolean;
      featureFlag?: string;
      /** ddd (default) | standard */
      paradigm?: string;
      /** State-machine spec, see utils/state-machine.ts */
      stateMachine?: string;
      dryRun?: boolean;
}

function propertySpecsToDsl(properties: PropertySpec[]): string {
  return properties.map(p => {
    const parts = [toPascalCase(p.name), p.type];
    if (p.required) parts.push("required");
    if (p.type === "enum" && p.enumValues && p.enumValues.length > 0) parts.push(`enum(${p.enumValues.join("|")})`);
    if (p.maxLength) parts.push(`max(${p.maxLength})`);
    if (p.minLength) parts.push(`min(${p.minLength})`);
    if (p.pattern) parts.push(`pattern(${p.pattern})`);
    if (p.unique) parts.push("unique");
    if (p.indexed) parts.push("indexed");
    return parts.join(":");
  }).join(",");
}

export async function newFeatureCommand(
      module?: string,
      entity?: string,
      options: Record<string, unknown> = {}
): Promise<void> {
      let opts = options as unknown as NewFeatureOptions;

      let loadedBlueprintEntity: EntitySpec | undefined;
      let loadedBlueprint: BlueprintV1 | undefined;
      if (opts?.fromBlueprint) {
            try {
                  const { readFileSync } = await import("node:fs");
                  const { upgradeBlueprint } = await import("@scripe/codegen");
                  const content = readFileSync(opts.fromBlueprint, "utf-8").replace(/^\uFEFF/, "");
                  const bp = upgradeBlueprint(JSON.parse(content));
                  loadedBlueprint = bp;
                  const targetEntity = entity || opts.entity || bp.entities[0]?.name;
                  const found = bp.entities.find(e => e.name.toLowerCase() === targetEntity?.toLowerCase());
                  if (!found) {
                        log.error(`Entity "${targetEntity}" not found in blueprint "${opts.fromBlueprint}".`);
                        process.exit(1);
                  }
                  loadedBlueprintEntity = found;
                  entity = found.name;
                  if (!module) module = bp.module.name;
                  opts = {
                        ...opts,
                        properties: propertySpecsToDsl(found.properties),
                        paradigm: found.paradigm === "anemic" ? "standard" : "ddd",
                        stateMachine: found.stateMachine ? `${found.stateMachine.field}:${found.stateMachine.transitions.map(t => `${t.action}=${t.from.join("|")}~${t.to}`).join("/")}` : undefined,
                  };
            } catch (err) {
                  log.error(`Failed to load blueprint: ${(err as Error).message}`);
                  process.exit(1);
            }
      }

      if (!opts?.properties || !module || !entity) {
            if (process.stdout.isTTY && !process.env.CI) {
                  const wizardResult = await runFeatureWizard(module, entity);
                  if (!wizardResult) {
                        return;
                  }
                  return newFeatureCommand(wizardResult.module, wizardResult.entity, {
                        ...options,
                        ...wizardResult,
                  });
            } else {
                  log.error("Module, entity, and properties (-p, --properties) are required in non-interactive environments.");
                  process.exit(1);
            }
      }

      const moduleName = toPascalCase(module);
      const entityName = toPascalCase(entity);
      const config = loadConfig();

 log.header(`SCRIPE CLI New Feature: ${entityName} in ${moduleName}`);

      // Parse properties
      let properties;
      try {
            properties = parseProperties(opts.properties);
            log.success(`Parsed ${properties.length} properties`);
            for (const p of properties) {
                  const flags = [
                        p.isRequired ? "required" : "optional",
 p.isForeignKey ? `FK${p.fkEntity}` : null,
                        p.isEnum ? `enum(${p.enumValues?.join("|")})` : null,
                        ...p.constraints.map((c) => `${c.type}(${c.value ?? ""})`),
                  ].filter(Boolean);
                  log.info(`  ${p.name}: ${p.csharpType} [${flags.join(", ")}]`);
            }
      } catch (error) {
            log.error(`Property parsing failed: ${(error as Error).message}`);
            process.exit(1);
      }

      if (opts.dryRun) {
            log.blank();
 log.info("DRY RUN no files will be created or modified");
            log.blank();
      }

      if (opts.paradigm !== undefined && opts.paradigm !== "ddd" && opts.paradigm !== "standard") {
            log.error(`Unknown paradigm "${opts.paradigm}". Use ddd or standard.`);
            process.exit(1);
      }
      const isDdd = opts.paradigm !== "standard";
      let stateMachine;
      if (opts.stateMachine) {
            try {
                  stateMachine = parseStateMachine(opts.stateMachine);
            } catch (error) {
                  log.error(`State machine: ${(error as Error).message}`);
                  process.exit(1);
            }
      }

      const cacheable = !opts.noCache;

      const cleanerBgService = !opts.noCleanerBgService;
      const withCustomFields = !opts.noCustomFields;

      let backendCount = 0;
      let frontendCount = 0;
      let modifiedCount = 0;

      // ── Backend ──
      if (!opts.frontendOnly) {
            try {
                  const result = await generateBackendFeature(
                        moduleName,
                        entityName,
                        properties,
                        config,
                        opts.dryRun,
                        {
                              cacheable,
                              cleanerBgService,
                              withWebhooks: opts.withWebhooks,
                              withCustomFields,
                              requiresTenantContext: opts.requiresTenantContext,
                              requiresPlatformContext: opts.requiresPlatformContext,
                              featureFlag: opts.featureFlag,
                              isDdd,
                              stateMachine,
                        }
                  );
                  backendCount = result.filesCreated.length;
                  modifiedCount += result.filesModified.length;
            } catch (error) {
                  log.error(`Backend generation failed: ${(error as Error).message}`);
                  process.exit(1);
            }
      }

      // ── Frontend ──
      if (!opts.backendOnly) {
            try {
                  const result = await generateFrontendFeature(
                        moduleName,
                        entityName,
                        properties,
                        config,
                        opts.dryRun,
                        { withCustomFields }
                  );
                  frontendCount = result.filesCreated.length;
                  modifiedCount += result.filesModified.length;
            } catch (error) {
                  log.error(`Frontend generation failed: ${(error as Error).message}`);
                  process.exit(1);
            }
      }

      // ── Summary ──
      const summaryItems = [];

      if (!opts.frontendOnly) {
            summaryItems.push({ label: "Backend files created", value: backendCount });
      }
      if (!opts.backendOnly) {
            summaryItems.push({ label: "Frontend files created", value: frontendCount });
      }
      summaryItems.push({ label: "Existing files modified", value: modifiedCount });
      summaryItems.push({ label: "Properties parsed", value: properties.length });

      log.summary(`Feature "${entityName}" generated in "${moduleName}"!`, summaryItems);

      if (!opts.dryRun) {
            // Persist or update .scripe/blueprints/{ModuleName}.blueprint.json
            try {
                  const { readFileSync, writeFileSync, existsSync, mkdirSync } = await import("node:fs");
                  const { join } = await import("node:path");
                  const { upgradeBlueprint, addEntity, updateEntity } = await import("@scripe/codegen");
                  const blueprintDir = join(config.rootDir, ".scripe", "blueprints");
                  mkdirSync(blueprintDir, { recursive: true });
                  const bpPath = join(blueprintDir, `${moduleName}.blueprint.json`);
                  let bp: any;
                  if (existsSync(bpPath)) {
                        bp = upgradeBlueprint(JSON.parse(readFileSync(bpPath, "utf-8").replace(/^\uFEFF/, "")));
                  } else {
                        bp = {
                              version: 1,
                              module: { name: moduleName, stack: "full" },
                              entities: [],
                              capabilities: {},
                        };
                  }
                  let newEntSpec: EntitySpec;
                  if (loadedBlueprintEntity) {
                        newEntSpec = {
                              ...loadedBlueprintEntity,
                              name: entityName,
                              paradigm: (isDdd ? "ddd" : "anemic"),
                              properties: loadedBlueprintEntity.properties.map(p => ({
                                    ...p,
                                    name: toPascalCase(p.name),
                              })),
                        };
                  } else {
                        newEntSpec = {
                              name: entityName,
                              paradigm: (isDdd ? "ddd" : "anemic"),
                              properties: properties.map(p => ({
                                    name: toPascalCase(p.name),
                                    type: (p.isEnum ? "enum" : (p.csharpType === "int" ? "int" : p.csharpType === "decimal" ? "decimal" : p.csharpType === "bool" ? "bool" : p.csharpType === "DateTime" ? "datetime" : p.csharpType === "Guid" ? "guid" : "string")) as any,
                                    required: p.isRequired,
                                    enumValues: p.enumValues,
                              })),
                              relations: [],
                        };
                  }
                  const existingIdx = bp.entities.findIndex((e: any) => e.name.toLowerCase() === entityName.toLowerCase());
                  if (existingIdx >= 0) {
                        bp = updateEntity(bp, entityName, newEntSpec);
                  } else {
                        bp = addEntity(bp, newEntSpec);
                  }
                  writeFileSync(bpPath, JSON.stringify(bp, null, 2) + "\n", "utf-8");
            } catch {
                  // Non-critical blueprint sync failure
            }

            // Warn if module has no background service
            try {
                  const { join } = await import("path");
                  const { existsSync } = await import("fs");
                  const bgJobsDir = join(
                        config.paths.backend.modulesDir,
                        moduleName,
                        `${moduleName}.Infrastructure`,
                        "BackgroundJobs"
                  );
                  if (!existsSync(bgJobsDir)) {
                        log.blank();
                        log.warn(
                              `Module "${moduleName}" has no background service.\n` +
                              `  Soft-deleted ${entityName} records won't be auto-cleaned.\n` +
                              `  Run: scripe add-bg-service ${moduleName}`
                        );
                  }
            } catch {
                  // ── Non-critical  skip the warning ──
            }

            log.info("Next steps:");
            console.log("  1. Review generated files for any customizations");
            console.log("  2. Run: dotnet build (backend)");
            console.log("  3. Run: pnpm build (frontend)");
      }
}
