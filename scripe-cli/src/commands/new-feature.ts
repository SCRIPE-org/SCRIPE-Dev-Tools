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
import { toPascalCase } from "../utils/naming.js";
import { runFeatureWizard } from "../prompts/feature-wizard.js";
import { parseStateMachine } from "../utils/state-machine.js";

interface NewFeatureOptions {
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

export async function newFeatureCommand(
      module?: string,
      entity?: string,
      options: Record<string, unknown> = {}
): Promise<void> {
      let opts = options as unknown as NewFeatureOptions;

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
