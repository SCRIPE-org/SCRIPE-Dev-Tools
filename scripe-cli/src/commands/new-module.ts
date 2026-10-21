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
import { toPascalCase } from "../utils/naming.js";
import { loadBlueprint, entityToFeatureOptions } from "../utils/blueprint.js";
import { newFeatureCommand } from "./new-feature.js";
import { selectPrompt, textPrompt } from "../utils/prompts.js";

interface NewModuleOptions {
      fromBlueprint?: string;
      backendOnly?: boolean;
      frontendOnly?: boolean;
      noCache?: boolean;
      noCleanerBgService?: boolean;
      noCustomFields?: boolean;
      entity?: string;
      withNoEntity?: boolean;
      withWebhooks?: boolean;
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
      if (options.fromBlueprint) {
            try {
                  const { readFileSync } = await import("node:fs");
                  const { upgradeBlueprint } = await import("@scripe/codegen");
                  const content = readFileSync(options.fromBlueprint, "utf-8").replace(/^\uFEFF/, "");
                  const raw = JSON.parse(content);
                  const bp = upgradeBlueprint(raw);
                  const bpModule = toPascalCase(name || bp.module.name);
                  const { fromBlueprint: _ignored, ...rest } = options;
                  await newModuleCommand(bpModule, {
                        ...rest,
                        workspaceType: options.workspaceType ?? (bp.module as any).workspaceType ?? "Module",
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
                              fromBlueprint: options.fromBlueprint,
                              backendOnly: options.backendOnly,
                              frontendOnly: options.frontendOnly,
                              noCache: options.noCache,
                              noCleanerBgService: options.noCleanerBgService,
                              noCustomFields: options.noCustomFields,
                              withWebhooks: options.withWebhooks,
                              paradigm: entity.paradigm === "anemic" ? "standard" : "ddd",
                              stateMachine: entity.stateMachine ? `${entity.stateMachine.field}:${entity.stateMachine.transitions.map((t: any) => `${t.action}=${t.from.join("|")}~${t.to}`).join("/")}` : undefined,
                              dryRun: options.dryRun,
                        });
                  }
                  return;
            } catch (error) {
                  log.error((error as Error).message);
                  process.exit(1);
            }
      }

      const moduleName = toPascalCase(name);
      const config = loadConfig();

      let workspaceType = options.workspaceType || "Module";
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
            const wt = await selectPrompt("Select Workspace Type:", [
                  { value: "Module", label: "Module" },
                  { value: "Admin", label: "Admin" },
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
            if (!wt || !cs || !ff || !hue) {
                  log.warn("Cancelled — no files were created.");
                  return;
            }

            workspaceType = wt;
            contextScope = cs;
            featureFlag = ff;
            colorHue = parseInt(hue, 10);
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

      // ── Backend ──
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
                        workspaceType,
                        contextScope,
                        featureFlag,
                        colorHue,
                        homeRoute,
                        platformHomeRoute: platformHomeRoute || undefined,
                        requiredPermission: requiredPermission || undefined,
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
            log.info("Next steps:");
            console.log("  1. Review generated files");
            console.log(`  2. Add entities: scripe new-feature ${moduleName} <Entity> --properties "..."`);
            console.log("  3. Run: dotnet build (backend) and pnpm build (frontend)");
      }
}
