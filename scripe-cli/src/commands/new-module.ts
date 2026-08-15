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
import inquirer from "inquirer";

interface NewModuleOptions {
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
            const answers = await inquirer.prompt([
                  {
                        type: "list",
                        name: "workspaceType",
                        message: "Select Workspace Type:",
                        choices: ["Module", "Admin"],
                        default: "Module",
                  },
                  {
                        type: "list",
                        name: "contextScope",
                        message: "Select Context Scope:",
                        choices: ["TenantOnly", "PlatformOnly", "Both"],
                        default: "TenantOnly",
                  },
                  {
                        type: "input",
                        name: "featureFlag",
                        message: "Feature flag gating key:",
                        default: `${moduleName}.Access`,
                  },
                  {
                        type: "input",
                        name: "colorHue",
                        message: "Color hue (0-360, hit Enter for random):",
                        default: () => Math.floor(Math.random() * 360).toString(),
                        validate: (input: string) => {
                              const num = parseInt(input, 10);
                              return (!isNaN(num) && num >= 0 && num <= 360) || "Must be 0-360";
                        },
                  },
            ]);

            workspaceType = answers.workspaceType;
            contextScope = answers.contextScope;
            featureFlag = answers.featureFlag;
            colorHue = parseInt(answers.colorHue, 10);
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
