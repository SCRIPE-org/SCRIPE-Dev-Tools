/**
 * new-module Command
 *
 * Orchestrates backend + frontend module generation.
 *
 * Usage:
 *   scripe new-module Products
 *   scripe new-module Products --backend-only
 *   scripe new-module Products --frontend-only
 *   scripe new-module Products --dry-run
 */

import { loadConfig } from "../config/scripe-config.js";
import { generateBackendModule } from "../generators/backend/module-generator.js";
import { generateFrontendModule } from "../generators/frontend/module-generator.js";
import { log } from "../utils/logger.js";
import { assertNewPageAvailable } from "../utils/frontend-routes.js";
import { createNamingContext, toPascalCase } from "../utils/naming.js";
import { loadBlueprint, entityToFeatureOptions } from "../utils/blueprint.js";
import { newFeatureCommand } from "./new-feature.js";
import { selectPrompt, textPrompt } from "../utils/prompts.js";
import {
      blueprintEnablesDataExchange,
      blueprintEnablesLookupProvider,
      rejectDataExchangeOnFrontendOnly,
      rejectForbiddenDataExchangeTarget,
      rejectUnsupportedBlueprintOptions,
      rejectLookupProviderOnFrontendOnly,
      rejectUnsupportedDurableIdempotency,
      UnsupportedCapabilitySelectionError,
} from "../utils/shared-foundations-capabilities.js";

interface NewModuleOptions {
      fromBlueprint?: string;
      blueprint?: import("@scripe/codegen").BlueprintV1;
      backendOnly?: boolean;
      frontendOnly?: boolean;
      noCache?: boolean;
      noCleanerBgService?: boolean;
      noCustomFields?: boolean;
      entity?: string;
      withNoEntity?: boolean;
      withWebhooks?: boolean;
      idempotent?: boolean;
      lookupProvider?: boolean;
      importExport?: boolean;
      workspaceType?: string;
      contextScope?: string;
      featureFlag?: string;
      homeRoute?: string;
      platformHomeRoute?: string;
      requiredPermission?: string;
      colorHue?: number;
      dryRun?: boolean;
      workspace?: string;
}

export async function newModuleCommand(
      name: string,
      options: NewModuleOptions
): Promise<void> {
      rejectUnsupportedDurableIdempotency(options.idempotent);
      rejectLookupProviderOnFrontendOnly(options.lookupProvider, options.frontendOnly);
      rejectDataExchangeOnFrontendOnly(options.importExport, options.frontendOnly);
      if (options.frontendOnly && options.blueprint?.entities.some((entity) =>
            blueprintEnablesLookupProvider(entity.enterprise?.lookupProvider))) {
            rejectLookupProviderOnFrontendOnly(true, true);
      }
      if (options.frontendOnly && options.blueprint?.entities.some((entity) =>
            blueprintEnablesDataExchange(entity.enterprise?.dataExchange))) {
            rejectDataExchangeOnFrontendOnly(true, true);
      }
      if (options.blueprint?.entities.some((entity) => entity.security?.idempotent === true)) {
            throw new Error(
                  "Blueprint requests durable idempotency, but no module-owned receipt/fingerprint contract exists. " +
                  "Generation is refused until operation identity, fingerprint/version, transaction/retention, replay authorization and side-effect policies are defined."
            );
      }
      if (options.fromBlueprint) {
            if (options.lookupProvider) {
                  log.error("Blueprint lookup fields are entity-owned. Generate the module without --lookup-provider, then add each provider with new-feature and explicit field selections.");
                  process.exit(1);
            }
            try {
                  const { readFileSync } = await import("node:fs");
                  const { upgradeBlueprint } = await import("@scripe/codegen");
                  const cleanBlueprintPath = options.fromBlueprint.replace(/^["']|["']$/g, "");
                  const content = readFileSync(cleanBlueprintPath, "utf-8").replace(/^\uFEFF/, "");
                  const raw = JSON.parse(content);
                  const bp = upgradeBlueprint(raw);
                  rejectUnsupportedBlueprintOptions(bp);
                  if (options.frontendOnly && bp.entities.some((entity) =>
                        blueprintEnablesLookupProvider(entity.enterprise?.lookupProvider))) {
                        rejectLookupProviderOnFrontendOnly(true, true);
                  }
                  if (options.frontendOnly && bp.entities.some((entity) =>
                        blueprintEnablesDataExchange(entity.enterprise?.dataExchange))) {
                        rejectDataExchangeOnFrontendOnly(true, true);
                  }
                  const bpContextScope = options.contextScope ?? (bp.module as any).contextScope ?? "TenantOnly";
                  for (const entity of bp.entities) {
                        const entityDx = options.importExport === true || blueprintEnablesDataExchange(entity.enterprise?.dataExchange);
                        rejectForbiddenDataExchangeTarget(
                              entityDx,
                              bp.module.name || name,
                              entity.name,
                              bpContextScope === "PlatformOnly",
                              bpContextScope,
                        );
                  }
                  if (bp.entities.some((entity) => entity.security?.idempotent === true)) {
                        throw new Error(
                              "Blueprint requests durable idempotency, but no module-owned receipt/fingerprint contract exists. " +
                              "Generation is refused until operation identity, fingerprint/version, transaction/retention, replay authorization and side-effect policies are defined."
                        );
                  }
                  const bpModule = toPascalCase(name || bp.module.name);
                  if (!options.backendOnly) {
                        const root = loadConfig().paths.frontend.root;
                        const prefix = createNamingContext(bpModule).kebabName;
                        const planned = new Set<string>();
                        for (const entity of bp.entities) {
                              const route = `${prefix}/${createNamingContext(entity.name).kebabNamePlural}`;
                              assertNewPageAvailable(root, route);
                              if (planned.has(route)) throw new Error(`Duplicate blueprint route /${route}`);
                              planned.add(route);
                        }
                  }
                  const { fromBlueprint: _ignored, ...rest } = options;
                  await newModuleCommand(bpModule, {
                        ...rest,
                        blueprint: bp,
                        workspaceType: options.workspaceType ?? (bp.module.workspaceType === "Host" ? "User" : "Module"),
                        contextScope: options.contextScope ?? (bp.module as any).contextScope ?? "TenantOnly",
                        featureFlag: (options.featureFlag ?? bp.module.featureFlag) ?? undefined,
                        colorHue: (options.colorHue ?? bp.module.colorHue) ?? undefined,
                        withNoEntity: true,
                  });
                  for (const entity of bp.entities) {
                        const propDsl = entity.properties.map((p: any) => {
                              const parts = [toPascalCase(p.name), p.type];
                              if (p.required) parts.push("required");
                              if (p.type === "enum" && p.enumValues?.length) parts.push(`enum(${p.enumValues.join("|")})`);
                              if (p.maxLength) parts.push(`max(${p.maxLength})`);
                              if (p.minLength) parts.push(`min(${p.minLength})`);
                              if (p.pattern) parts.push(`pattern(${p.pattern})`);
                              if (p.unique) parts.push("unique");
                              if (p.indexed) parts.push("indexed");
                              return parts.join(":");
                        }).join(",");
                        await newFeatureCommand(bpModule, entity.name, {
                              properties: propDsl,
                              fromBlueprint: cleanBlueprintPath,
                              backendOnly: options.backendOnly,
                              frontendOnly: options.frontendOnly,
                              noCache: options.noCache,
                              noCleanerBgService: options.noCleanerBgService,
                              noCustomFields: options.noCustomFields,
                              withWebhooks: options.withWebhooks,
                              lookupProvider: options.lookupProvider,
                              importExport: options.importExport ?? (blueprintEnablesDataExchange(entity.enterprise?.dataExchange) || undefined),
                              paradigm: entity.paradigm === "anemic" ? "standard" : "ddd",
                              stateMachine: entity.stateMachine ? `${entity.stateMachine.field}:${entity.stateMachine.transitions.map((t: any) => `${t.action}=${t.from.join("|")}~${t.to}`).join("/")}` : undefined,
                              dryRun: options.dryRun,
                        });
                  }
                  return;
            } catch (error) {
                  if (error instanceof UnsupportedCapabilitySelectionError) throw error;
                  log.error((error as Error).message);
                  process.exit(1);
            }
      }

      const moduleName = toPascalCase(name);
      const config = loadConfig();

      let workspaceType = options.workspaceType ?? "Module";
      if (workspaceType !== "Module" && workspaceType !== "User") {
            throw new Error("Workspace type must be Module or User");
      }
      let contextScope = options.contextScope || "TenantOnly";
      let featureFlag = options.featureFlag || `${moduleName}.Access`;
      let colorHue = options.colorHue !== undefined ? options.colorHue : Math.floor(Math.random() * 360);
      let homeRoute = options.homeRoute || `/${moduleName.toLowerCase()}`;
      let platformHomeRoute = options.platformHomeRoute || "";
      let requiredPermission = options.requiredPermission || "";

      const isInteractive = process.stdout.isTTY &&
            !options.workspaceType &&
            !options.contextScope &&
            !options.backendOnly &&
            !options.frontendOnly;

      if (isInteractive) {
            log.info(
                  "Host/Core supplies tenant/auth/PBAC, validation/error, feature/quota and observability hooks where the active host composes them. " +
                  "A generated CRUD entity does not imply durable idempotency, multilingual indexes, or event-consumer deduplication."
            );
            const wt = await selectPrompt("Select Workspace Type:", [
                  { value: "Module", label: "Module" },
                  { value: "User", label: "User" },
            ], "Module");
            const cs = wt && await selectPrompt("Select Context Scope:", [
                  { value: "TenantOnly", label: "TenantOnly" },
                  { value: "PlatformOnly", label: "PlatformOnly" },
                  { value: "Both", label: "Both" },
            ], "TenantOnly");
            const ff = cs && await textPrompt("Feature flag gating key:", { initialValue: `${moduleName}.Access` });
            const hue = ff && await textPrompt("Color hue (0-360, hit Enter for random):", {
                  initialValue: colorHue.toString(),
                  validate: (input) => {
                        const num = parseInt(input, 10);
                        return !isNaN(num) && num >= 0 && num <= 360 ? undefined : "Must be 0-360";
                  },
            });
            const lookupChoice = hue && !options.withNoEntity ? await selectPrompt(
                  "Will another module need to select this entity? Generate the Name picker only for a small reference catalog: substring search can scan its authorized rows. Tenant scope and field restrictions are enforced.",
                  [{ value: "no", label: "No (recommended default)" }, { value: "yes", label: "Yes, generate Name lookup" }],
                  "no"
            ) : "no";
            if (!wt || !cs || !ff || !hue || lookupChoice === null) {
                  log.warn("Cancelled — no files were created.");
                  return;
            }

            workspaceType = wt;
            contextScope = cs;
            featureFlag = ff;
            colorHue = parseInt(hue, 10);
            if (lookupChoice === "yes") options.lookupProvider = true;
      }

      log.header(`SCRIPE CLI New Module: ${moduleName}`);

      if (options.dryRun) {
            log.info("DRY RUN no files will be created or modified");
            log.blank();
      }

      let backendCount = 0;
      let frontendCount = 0;
      let modifiedCount = 0;
      // Shared by both the backend and frontend generator calls below (the frontend
      // side derives its own entityTypeKey from this same flag; see
      // generators/frontend/module-generator.ts), so it's hoisted above both
      // `if` blocks rather than declared inside the backend-only block.
      const withCustomFields = !options.noCustomFields;
      if (options.lookupProvider && options.withNoEntity) {
            log.error("--lookup-provider requires an initial entity. Omit --with-no-entity or add the provider with a later feature.");
            process.exit(1);
      }
      if (options.lookupProvider && options.noCustomFields) {
            log.error("--lookup-provider requires an entity-type catalog. Remove --no-custom-fields or add an explicit catalog registration.");
            process.exit(1);
      }
      if (options.importExport && options.withNoEntity) {
            log.error("--import-export requires an initial entity. Omit --with-no-entity or add Data Exchange on a feature later.");
            process.exit(1);
      }
      rejectForbiddenDataExchangeTarget(
            options.importExport,
            moduleName,
            options.entity || moduleName,
            contextScope === "PlatformOnly",
            contextScope,
      );

      // ── Backend ──
      if (!options.backendOnly) assertNewPageAvailable(config.paths.frontend.root, createNamingContext(moduleName).kebabName);
      if (!options.frontendOnly) {
            try {
                  const cacheable = !options.noCache;
                  const cleanerBgService = !options.noCleanerBgService;
                  const result = await generateBackendModule(moduleName, config, options.dryRun, {
                        cacheable,
                        cleanerBgService,
                        entityName: options.entity,
                        withNoEntity: options.withNoEntity,
                        withWebhooks: options.withWebhooks,
                        withCustomFields,
                        lookupProvider: options.lookupProvider,
                        importExport: options.importExport,
                        workspaceType,
                        contextScope,
                        featureFlag,
                        colorHue,
                        homeRoute,
                        platformHomeRoute: platformHomeRoute || undefined,
                        requiredPermission: requiredPermission || undefined,
                        blueprint: options.blueprint,
                  });
                  backendCount = result.filesCreated.length;
                  modifiedCount += result.filesModified.length;
            } catch (error) {
                  log.error(`Backend generation failed: ${(error as Error).message}`);
                  process.exit(1);
            }
      }

      // ── Frontend ──
      if (!options.backendOnly) {
            try {
                  // entityName/withNoEntity: same values passed to the backend call above --
                  // needed so the frontend's entityTypeKey resolution (see
                  // resolveEntityTypeKeyNaming in generators/frontend/module-generator.ts)
                  // agrees with what the backend registers for this exact invocation.
                  const result = await generateFrontendModule(moduleName, config, options.dryRun, options.workspace, {
                        withCustomFields,
                        entityName: options.entity,
                        withNoEntity: options.withNoEntity,
                        importExport: options.importExport,
                        blueprint: options.blueprint,
                  });
                  frontendCount = result.filesCreated.length;
                  modifiedCount += result.filesModified.length;
            } catch (error) {
                  log.error(`Frontend generation failed: ${(error as Error).message}`);
                  process.exit(1);
            }
      }

      // ── Summary ──
      const summaryItems = [];

      if (!options.frontendOnly) {
            summaryItems.push({ label: "Backend files created", value: backendCount });
      }
      if (!options.backendOnly) {
            summaryItems.push({ label: "Frontend files created", value: frontendCount });
      }
      summaryItems.push({ label: "Existing files modified", value: modifiedCount });

      log.summary(`Module "${moduleName}" generated successfully!`, summaryItems);

      if (!options.dryRun) {
            try {
                  const { writeFileSync, mkdirSync } = await import("node:fs");
                  const { join } = await import("node:path");
                  const blueprintDir = join(config.rootDir, ".scripe", "blueprints");
                  mkdirSync(blueprintDir, { recursive: true });
                  const bpPath = join(blueprintDir, `${moduleName}.blueprint.json`);
                  const defaultEntityName = toPascalCase(options.entity || moduleName.replace(/s$/, ""));
                  const persistedBp = options.blueprint
                        ? {
                              ...options.blueprint,
                              module: {
                                    ...options.blueprint.module,
                                    name: moduleName,
                              },
                        }
                        : {
                              version: 1 as const,
                              source: "cli" as const,
                              module: {
                                    name: moduleName,
                                    stack: options.backendOnly ? ("backend" as const) : options.frontendOnly ? ("frontend" as const) : ("full" as const),
                                    workspaceType: workspaceType === "User" ? ("Host" as const) : ("Module" as const),
                                    contextScope: contextScope === "PlatformOnly" ? ("Global" as const) : contextScope === "Both" ? ("CrossTenant" as const) : ("TenantOnly" as const),
                                    featureFlag: featureFlag || null,
                                    colorHue,
                                    homeRoute: homeRoute || null,
                                    platformHomeRoute: platformHomeRoute || null,
                                    requiredPermission: requiredPermission || null,
                              },
                              entities: options.withNoEntity
                                    ? []
                                    : [
                                          {
                                                name: defaultEntityName,
                                                paradigm: "ddd" as const,
                                                properties: [
                                                      { name: "Name", type: "string" as const, required: true, maxLength: 200 },
                                                      { name: "Description", type: "string" as const, required: false, maxLength: 1000 },
                                                ],
                                                relations: [],
                                                enterprise: {
                                                      multiTenant: contextScope !== "PlatformOnly",
                                                      softDelete: !options.noCleanerBgService,
                                                      auditTrail: true,
                                                      customFields: withCustomFields,
                                                      webhooks: !!options.withWebhooks,
                                                      cache: !options.noCache,
                                                      dataExchange: options.importExport ? true : undefined,
                                                      lookupProvider: options.lookupProvider ? { enabled: true, displayField: "Name", searchFields: ["Name"] } : undefined,
                                                },
                                          },
                                    ],
                        };
                  writeFileSync(bpPath, JSON.stringify(persistedBp, null, 2) + "\n", "utf-8");
            } catch {
                  // Non-critical blueprint persistence failure
            }

            log.info("Next steps:");
            console.log("  1. Review generated files");
            console.log(`  2. Add entities: scripe new-feature ${moduleName} <Entity> --properties "..."`);
            console.log("  3. Run: dotnet build (backend) and pnpm build (frontend)");
      }
}
