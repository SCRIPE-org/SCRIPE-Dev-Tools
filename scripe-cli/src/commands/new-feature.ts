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

import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadConfig } from "../config/scripe-config.js";
import { generateBackendFeature } from "../generators/backend/feature-generator.js";
import { generateFrontendFeature } from "../generators/frontend/feature-generator.js";
import { parseProperties } from "../parsers/property-parser.js";
import { log } from "../utils/logger.js";
import { assertNewPageAvailable } from "../utils/frontend-routes.js";
import { createNamingContext, toPascalCase, toCamelCase } from "../utils/naming.js";
import { runFeatureWizard } from "../prompts/feature-wizard.js";
import { selectPrompt, textPrompt } from "../utils/prompts.js";
import { parseStateMachine } from "../utils/state-machine.js";
import {
      blueprintEnablesDataExchange,
      blueprintEnablesLookupProvider,
      rejectDataExchangeOnFrontendOnly,
      rejectForbiddenDataExchangeTarget,
      rejectUnsupportedBlueprintOptions,
      rejectLookupFieldsWithoutProvider,
      rejectLookupProviderOnFrontendOnly,
      rejectUnsupportedDurableIdempotency,
      UnsupportedCapabilitySelectionError,
} from "../utils/shared-foundations-capabilities.js";
import { BlueprintV1Schema, type PropertySpec, type EntitySpec, type BlueprintV1 } from "@scripe/codegen";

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
      idempotent?: boolean;
      lookupProvider?: boolean;
      lookupDisplayField?: string;
      lookupSearchFields?: string;
      importExport?: boolean;
      requiresTenantContext?: boolean;
      requiresPlatformContext?: boolean;
      featureFlag?: string;
      /** ddd (default) | standard */
      paradigm?: string;
      /** State-machine spec, see utils/state-machine.ts */
      stateMachine?: string;
      dryRun?: boolean;
      withMobile?: boolean;
      permissionPreset?: unknown;
      noTests?: boolean;
}

function readSavedBlueprint(path: string, moduleName: string): BlueprintV1 | undefined {
      try {
            const raw = JSON.parse(readFileSync(path, "utf-8").replace(/^\uFEFF/, ""));
            // A bare Host can legitimately have no entities. Validate the structure without
            // stripping extra metadata that must survive the next blueprint update.
            BlueprintV1Schema.parse(raw);
            if (raw.module.name !== moduleName || raw.entities.some((e: EntitySpec) => "securityPolicy" in e)) {
                  throw new Error("Expected the target module and canonical entity security fields.");
            }
            return raw;
      } catch (error) {
            if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
            throw new UnsupportedCapabilitySelectionError("Invalid saved blueprint for " + moduleName + ": " + (error as Error).message);
      }
}

function checkExistingController(path: string, controllerName: string, required: boolean) {
      if (!existsSync(path)) return;
      const source = readFileSync(path, "utf8");
      // The generator skips existing controllers. Never advertise a guard just because
      // an input requests one, or because a comment or action mentions the attribute.
      const declaration = source.split(/\r?\n/);
      const index = declaration.findIndex(line => line.trim().startsWith("public class " + controllerName + " "));
      const guarded = index > 0 && declaration[index - 1].trim() === "[OperationalUserOnly]";
      if (required !== guarded) {
            throw new UnsupportedCapabilitySelectionError(
                  "Existing controller does not match the requested operational guard. Reconcile " + path + " before regenerating."
            );
      }
}

function propertySpecsToDsl(properties: PropertySpec[]): string {
  return properties.map(p => {
    const parts = [toPascalCase(p.name), p.type];
    if (p.required) parts.push("required");
    if (p.type === "enum" && p.enumValues && p.enumValues.length > 0) parts.push(`enum(${p.enumValues.join("|")})`);
    if (p.maxLength) parts.push(`max(${p.maxLength})`);
    if (p.minLength) parts.push(`min(${p.minLength})`);
    if (p.pattern) parts.push(`pattern(${p.pattern})`);
    if (p.precision) parts.push(`precision(${p.precision[0]},${p.precision[1]})`);
    if (p.autoSequencePattern) parts.push(`seq(${p.autoSequencePattern})`);
    if (p.unique) parts.push("unique");
    if (p.indexed) parts.push("indexed");
    if (p.isPii) parts.push("pii");
    if (p.ui?.pin && p.ui.pin !== "none") parts.push(`pin(${p.ui.pin})`);
    if (p.ui?.searchable) parts.push("searchable");
    if (p.ui?.readOnly) parts.push("readonly");
    if (p.ui?.list === false) parts.push("hidden");
    if (p.ui?.form === false) parts.push("noform");
    return parts.join(":");
  }).join(",");
}

export async function newFeatureCommand(
      module?: string,
      entity?: string,
      options: Record<string, unknown> = {}
): Promise<void> {
      let opts = options as unknown as NewFeatureOptions;

      const preset = opts.permissionPreset;
      if (preset !== undefined && preset !== "tenant" && preset !== "user") {
            throw new UnsupportedCapabilitySelectionError(
                  "Unsupported --permission-preset. Use tenant (standard PBAC) or user (adds OperationalUserOnly). Coach and public controllers are not supported."
            );
      }
      if (preset !== undefined && (opts.frontendOnly || opts.noController)) {
            throw new UnsupportedCapabilitySelectionError("--permission-preset requires a generated backend controller. Remove --frontend-only or --no-controller.");
      }
      rejectUnsupportedDurableIdempotency(opts.idempotent);
      rejectLookupProviderOnFrontendOnly(opts.lookupProvider, opts.frontendOnly);
      rejectDataExchangeOnFrontendOnly(opts.importExport, opts.frontendOnly);
      rejectLookupFieldsWithoutProvider(
            opts.lookupProvider,
            opts.lookupDisplayField,
            opts.lookupSearchFields,
      );

      let loadedBlueprintEntity: EntitySpec | undefined;
      let loadedBlueprint: BlueprintV1 | undefined;
      if (opts?.fromBlueprint) {
            try {
                  const { upgradeBlueprint } = await import("@scripe/codegen");
                  const cleanBlueprintPath = opts.fromBlueprint.replace(/^["']|["']$/g, "");
                  const content = readFileSync(cleanBlueprintPath, "utf-8").replace(/^\uFEFF/, "");
                  const bp = upgradeBlueprint(JSON.parse(content));
                  rejectUnsupportedBlueprintOptions(bp);
                  loadedBlueprint = bp;
                  const targetEntity = entity || opts.entity || bp.entities[0]?.name;
                  const found = bp.entities.find(e => e.name.toLowerCase() === targetEntity?.toLowerCase());
                  if (!found) {
                        log.error(`Entity "${targetEntity}" not found in blueprint "${cleanBlueprintPath}".`);
                        process.exit(1);
                  }
                  if (found.security?.idempotent === true) {
                        throw new Error(
                              `Blueprint entity '${found.name}' requests durable idempotency, but no module-owned receipt/fingerprint contract exists. ` +
                              "Generation is refused until the operation, fingerprint/version, transaction/retention, replay authorization and side-effect policies are defined."
                        );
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
                  if (err instanceof UnsupportedCapabilitySelectionError) throw err;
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
      const blueprintDir = join(config.rootDir, ".scripe", "blueprints");
      const bpPath = join(blueprintDir, moduleName + ".blueprint.json");
      const saved = readSavedBlueprint(bpPath, moduleName);
      const matches = saved?.entities.filter(e => e.name.toLowerCase() === entityName.toLowerCase()) ?? [];
      const savedSecurity = matches[0]?.security;
      const savedWorkspace = saved?.module.workspaceType;
      const importedWorkspace = loadedBlueprint?.module.workspaceType;
      const importedGuard = loadedBlueprintEntity?.security?.operationalUserOnly;
      const savedGuard = savedSecurity?.operationalUserOnly;
      if (matches.length > 1 || (savedWorkspace && importedWorkspace && savedWorkspace !== importedWorkspace) ||
            (savedGuard !== undefined && importedGuard !== undefined && savedGuard !== importedGuard)) {
            throw new UnsupportedCapabilitySelectionError("The saved blueprint conflicts with the requested workspace or entity guard.");
      }
      const workspaceType = savedWorkspace ?? importedWorkspace;
      const declaredGuard = savedGuard ?? importedGuard;
      if (workspaceType === "Host" && declaredGuard === false) {
            throw new UnsupportedCapabilitySelectionError("Host workspaces require operationalUserOnly. Check the saved blueprint and imported security policy.");
      }
      if (preset === "tenant" && (opts.requiresPlatformContext || loadedBlueprint?.module.contextScope === "Global" ||
            saved?.module.contextScope === "Global")) {
            throw new UnsupportedCapabilitySelectionError("--permission-preset tenant conflicts with platform-only scope.");
      }
      if ((preset === "tenant" && (workspaceType === "Host" || declaredGuard === true)) ||
            (preset === "user" && declaredGuard === false)) {
            throw new UnsupportedCapabilitySelectionError("--permission-preset conflicts with the blueprint's operationalUserOnly guard.");
      }
      const requireOperationalUser = preset === "user" || workspaceType === "Host" || declaredGuard === true;

      const controllerName = createNamingContext(entityName).namePlural + "Controller";
      const controllerPath = join(config.paths.backend.hostDir, "Controllers", moduleName, controllerName + ".cs");
      checkExistingController(controllerPath, controllerName, requireOperationalUser);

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
      const bpDataExchange = loadedBlueprintEntity?.enterprise?.dataExchange;
      const dataExchange =
            opts.importExport === true ||
            (opts.importExport !== false && blueprintEnablesDataExchange(bpDataExchange));
      rejectDataExchangeOnFrontendOnly(dataExchange, opts.frontendOnly);
      rejectForbiddenDataExchangeTarget(
            dataExchange,
            moduleName,
            entityName,
            opts.requiresPlatformContext,
            (loadedBlueprint?.module as { contextScope?: string } | undefined)?.contextScope,
      );
      const bpLookup = loadedBlueprintEntity?.enterprise?.lookupProvider;
      const bpLookupObj = typeof bpLookup === "object" && bpLookup !== null ? bpLookup : undefined;
      let lookupProvider = opts.lookupProvider === true || blueprintEnablesLookupProvider(bpLookup);
      rejectLookupProviderOnFrontendOnly(lookupProvider, opts.frontendOnly);
      let lookupDisplayField = opts.lookupDisplayField ?? bpLookupObj?.displayField;
      let lookupSearchFields = opts.lookupSearchFields ?? bpLookupObj?.searchFields?.join(",");
      if (opts.lookupProvider === undefined && bpLookup === undefined && process.stdout.isTTY && !process.env.CI) {
            const choice = await selectPrompt(
                  "Will another module need to select this entity? The generic substring picker is for small reference catalogs; larger entities need a module-owned indexed query plan. Search/display fields must be explicit and non-PII.",
                  [{ value: "no", label: "No (recommended default)" }, { value: "yes", label: "Yes, generate scoped lookup" }],
                  "no"
            );
            if (choice === undefined) return;
            lookupProvider = choice === "yes";
      }
      if (lookupProvider && process.stdout.isTTY && !process.env.CI) {
            const safeStringFields = properties.filter((p) => p.csharpType.replace(/\?$/, "") === "string" && !p.isPii && !p.isForeignKey);
            const suggestedSearchFields = safeStringFields.filter((p) => p.isSearchable === true).map((p) => p.name).join(",");
            if (!lookupDisplayField) {
                  lookupDisplayField = await textPrompt("Explicit lookup display field (non-PII string property):", {
                        placeholder: safeStringFields.map((p) => p.name).join(", "),
                        validate: (value) => safeStringFields.some((p) => p.name.toLowerCase() === value.trim().toLowerCase())
                              ? undefined : "Choose a declared non-PII string property.",
                  });
            }
            if (!lookupSearchFields) {
                  lookupSearchFields = await textPrompt("Explicit lookup search fields (comma-separated, non-PII strings):", {
                        initialValue: suggestedSearchFields,
                        placeholder: safeStringFields.map((p) => p.name).join(", "),
                        validate: (value) => value.trim().length > 0 ? undefined : "Choose at least one searchable field.",
                  });
            }
            if (!lookupDisplayField || !lookupSearchFields) {
                  log.warn("Cancelled — lookup fields were not selected.");
                  return;
            }
      }
      if (lookupProvider && !withCustomFields) {
            log.error("--lookup-provider requires an entity-type catalog. Remove --no-custom-fields so the target key is registered.");
            process.exit(1);
      }

      let backendCount = 0;
      let frontendCount = 0;
      let modifiedCount = 0;

      // ── Backend ──
      if (!opts.backendOnly) assertNewPageAvailable(config.paths.frontend.root, `${createNamingContext(moduleName).kebabName}/${createNamingContext(entityName).kebabNamePlural}`);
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
                              withWebhooks: opts.withWebhooks ?? loadedBlueprintEntity?.enterprise?.webhooks,
                              withCustomFields: loadedBlueprintEntity?.enterprise?.customFields ?? withCustomFields,
                              lookupProvider,
                              lookupDisplayField,
                              lookupSearchFields: lookupSearchFields?.split(",").map((field) => field.trim()).filter(Boolean),
                              requiresTenantContext: opts.requiresTenantContext ?? loadedBlueprintEntity?.enterprise?.multiTenant,
                              requiresPlatformContext: opts.requiresPlatformContext,
                              featureFlag: opts.featureFlag ?? loadedBlueprint?.module.featureFlag ?? undefined,
                              isDdd,
                              stateMachine,
                              workspaceType,
                              savedSecurity,
                              operationalUserOnly: requireOperationalUser,
                              blueprintEntity: loadedBlueprintEntity,
                              dataExchange,
                        }
                  );
                  backendCount = result.filesCreated.length;
                  modifiedCount += result.filesModified.length;
            } catch (error) {
                  log.error(`Backend generation failed: ${(error as Error).message}`);
                  process.exit(1);
            }
      }

      // ── Mobile (SCRIPE-Coach-App) ──
      let mobileCount = 0;
      if (opts.withMobile) {
            try {
                  const { newScreenCommand, newBlocCommand } = await import("./mobile.js");
                  const blocRes = await newBlocCommand(moduleName, entityName, { dryRun: opts.dryRun });
                  const screenRes = await newScreenCommand(moduleName, entityName, { dryRun: opts.dryRun });
                  mobileCount = blocRes.filesCreated.length + screenRes.filesCreated.length;
            } catch (error) {
                  log.error(`Mobile generation failed: ${(error as Error).message}`);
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
                        {
                              withCustomFields: loadedBlueprintEntity?.enterprise?.customFields ?? withCustomFields,
                              blueprintEntity: loadedBlueprintEntity,
                              dataExchange,
                        }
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
      if (opts.withMobile) {
            summaryItems.push({ label: "Mobile files created", value: mobileCount });
      }
      summaryItems.push({ label: "Existing files modified", value: modifiedCount });
      summaryItems.push({ label: "Properties parsed", value: properties.length });

      if (!opts.dryRun) {
            const { addEntity, updateEntity } = await import("@scripe/codegen");
            mkdirSync(blueprintDir, { recursive: true });
            // Serialize the short read/merge/rename interval across CLI processes. Another
            // writer must retry instead of replacing a policy using a stale snapshot.
            const pending = bpPath + ".pending";
            writeFileSync(pending, "", { flag: "wx" });
            try {
                  const current = readSavedBlueprint(bpPath, moduleName);
                  const currentMatches = current?.entities.filter(e => e.name.toLowerCase() === entityName.toLowerCase()) ?? [];
                  if (JSON.stringify(currentMatches) !== JSON.stringify(matches) ||
                        current?.module.workspaceType !== savedWorkspace ||
                        saved?.module.contextScope !== current?.module.contextScope) {
                        throw new UnsupportedCapabilitySelectionError("The module policy or target entity changed during generation. Review the saved blueprint and retry.");
                  }
                  checkExistingController(controllerPath, controllerName, requireOperationalUser);
                  let bp: BlueprintV1 = current ?? {
                        version: 1,
                        module: { name: moduleName, stack: "full" },
                        entities: [],
                  };
                  if (workspaceType) bp.module.workspaceType = workspaceType;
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
                              properties: properties
                                    .filter(p => !p.isForeignKey)
                                    .map(p => {
                                          const maxLen = p.constraints.find(c => c.type === "maxLength")?.value;
                                          const minLen = p.constraints.find(c => c.type === "minLength")?.value;
                                          const minVal = p.constraints.find(c => c.type === "min")?.value;
                                          const maxVal = p.constraints.find(c => c.type === "max")?.value;
                                          const regexPattern = p.constraints.find(c => c.type === "regex")?.pattern;
                                          const cleanCsharp = p.csharpType.replace(/\?$/, "");
                                          return {
                                                name: toPascalCase(p.name),
                                                type: (p.isEnum
                                                      ? "enum"
                                                      : cleanCsharp === "int"
                                                      ? "int"
                                                      : cleanCsharp === "decimal"
                                                      ? "decimal"
                                                      : cleanCsharp === "bool"
                                                      ? "bool"
                                                      : cleanCsharp === "DateTime"
                                                      ? "datetime"
                                                      : cleanCsharp === "Guid"
                                                      ? "guid"
                                                      : "string") as any,
                                                required: p.isRequired,
                                                unique: p.isUnique,
                                                indexed: p.isIndexed,
                                                maxLength: maxLen,
                                                minLength: minLen,
                                                min: minVal,
                                                max: maxVal,
                                                pattern: regexPattern,
                                                precision: p.precision !== undefined ? [p.precision, p.scale ?? 2] : undefined,
                                                scale: p.scale,
                                                defaultValue: p.defaultValue,
                                                isPii: p.isPii,
                                                enumValues: p.enumValues,
                                                autoSequencePattern: p.autoSequencePattern,
                                                ui:
                                                      p.pinColumn !== undefined ||
                                                      p.isSearchable !== undefined ||
                                                      p.isReadOnly !== undefined ||
                                                      p.showInList !== undefined ||
                                                      p.showInForm !== undefined
                                                            ? {
                                                                    pin: p.pinColumn,
                                                                    searchable: p.isSearchable,
                                                                    readOnly: p.isReadOnly,
                                                                    list: p.showInList,
                                                                    form: p.showInForm,
                                                              }
                                                            : undefined,
                                          };
                                    }),
                              relations: properties
                                    .filter(p => p.isForeignKey && p.fkEntity)
                                    .map(p => ({
                                          name: toPascalCase(p.name.replace(/Id$/i, "") || p.fkEntity!),
                                          target: { entity: toPascalCase(p.fkEntity!) },
                                          kind: "ManyToOne" as const,
                                          required: p.isRequired,
                                    })),
                              stateMachine: stateMachine
                                    ? {
                                            field: stateMachine.field,
                                            transitions: stateMachine.transitions.map(t => ({
                                                  action: t.action,
                                                  from: t.from,
                                                  to: t.to,
                                            })),
                                      }
                                    : undefined,
                              enterprise: {
                                    multiTenant: opts.requiresTenantContext ?? true,
                                    softDelete: cleanerBgService,
                                    auditTrail: true,
                                    customFields: withCustomFields,
                                    webhooks: !!opts.withWebhooks,
                                    cache: cacheable,
                                    dataExchange: dataExchange || undefined,
                                    lookupProvider: lookupProvider
                                          ? {
                                                  enabled: true,
                                                  displayField: lookupDisplayField,
                                                  searchFields: lookupSearchFields?.split(",").map(s => s.trim()).filter(Boolean),
                                            }
                                          : undefined,
                              },
                        };
                  }
                  if (savedSecurity) {
                        newEntSpec.security = { ...savedSecurity, ...newEntSpec.security };
                  }
                  if (requireOperationalUser) {
                        newEntSpec.security = { ...newEntSpec.security, operationalUserOnly: true };
                  }
                  if (matches[0]) {
                        bp = updateEntity(bp, matches[0].name, newEntSpec);
                  } else {
                        bp = addEntity(bp, newEntSpec);
                  }
                  writeFileSync(pending, JSON.stringify(bp, null, 2) + "\n", "utf-8");
                  renameSync(pending, bpPath);
            } catch (error) {
                  unlinkSync(pending);
                  throw error;
            }
      }

      log.summary(`Feature "${entityName}" generated in "${moduleName}"!`, summaryItems);

      if (!opts.dryRun) {
            // Warn if module has no background service
            try {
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
