/**
 * add-bg-service Command
 *
 * Adds a soft-delete cleanup background service to an existing module.
 * Uses the IAutoRegisteredJob pattern jobs are auto-discovered by all providers.
 *
 * Usage:
 *   scripe add-bg-service Products
 *   scripe add-bg-service Products --dry-run
 */

import { join } from "path";
import { existsSync, writeFileSync, mkdirSync } from "fs";
import { loadConfig } from "../config/scripe-config.js";
import { createNamingContext, type NamingContext } from "../utils/naming.js";
import { readFile, createFile, normalizeEndings } from "../utils/file-ops.js";
import { renderTemplate } from "../utils/template-engine.js";
import { log } from "../utils/logger.js";

export interface AddBgServiceOptions {
      dryRun?: boolean;
}

export async function addBgServiceCommand(
      moduleName: string,
      options: AddBgServiceOptions
): Promise<void> {
      const config = loadConfig();
      const naming = createNamingContext(moduleName);
      const dryRun = options.dryRun === true;

      log.header(`Add Background Service: ${naming.name}`);

      // ── Validate module exists ──
      const moduleDir = join(config.paths.backend.modulesDir, naming.name);
      if (!existsSync(moduleDir)) {
            log.error(`Module "${naming.name}" not found at ${moduleDir}`);
            process.exit(1);
      }

      const infraDir = join(moduleDir, `${naming.name}.Infrastructure`);
      if (!existsSync(infraDir)) {
            log.error(`Infrastructure project not found at ${infraDir}`);
            process.exit(1);
      }

      // ── Check if bg service already exists ──
      const bgJobsDir = join(infraDir, "BackgroundJobs");
      const jobFileName = `${naming.name}SoftDeleteCleanupJob.cs`;
      const jobFilePath = join(bgJobsDir, jobFileName);

      if (existsSync(jobFilePath)) {
            log.warn(`Background service already exists: ${jobFilePath}`);
            log.info("Nothing to do.");
            return;
      }

      let createdCount = 0;
      let modifiedCount = 0;

      // ── 1. Create the cleanup job file ──
      if (dryRun) {
            log.dryRun(jobFilePath);
      } else {
            const templateContext = {
                  module: naming,
                  targetFramework: config.defaults.targetFramework,
            };
            const content = renderTemplate(
                  config.paths.cli.templatesDir,
                  "backend/module/SoftDeleteCleanupJob.cs.hbs",
                  templateContext
            );
            const normalized = normalizeEndings(content, true); // CRLF for C#

            if (!existsSync(bgJobsDir)) {
                  mkdirSync(bgJobsDir, { recursive: true });
            }
            createFile(jobFilePath, normalized);
            log.created(jobFilePath);
            createdCount++;
      }

      // ── 2. Wire into DependencyInjection.cs (IAutoRegisteredJob pattern) ──
      const diPath = join(infraDir, "DependencyInjection.cs");
      if (existsSync(diPath)) {
            if (dryRun) {
                  log.dryRun(`MODIFY ${diPath}`);
            } else {
                  try {
                        wireDependencyInjection(diPath, naming);
                        log.modified("DependencyInjection.cs (added bg service + IAutoRegisteredJob registration)");
                        modifiedCount++;
                  } catch (e) {
                        log.warn(`Could not modify DependencyInjection.cs: ${(e as Error).message}`);
                  }
            }
      } else {
 log.warn("DependencyInjection.cs not found skipping DI wiring");
      }

      // ── Summary ──
      if (dryRun) {
 log.info("\nDry run complete no files were changed.");
      } else {
            log.summary(`Background service added to "${naming.name}"!`, [
                  { label: "Files created", value: createdCount },
                  { label: "Files modified", value: modifiedCount },
            ]);
            log.info("");
            log.info("The job is auto-discovered by all providers (Native/Hangfire/Quartz).");
            log.info("No manual registration in BackgroundJobsConfiguration.cs needed.");
            log.info("");
            log.info("Optional: Add per-job settings in appsettings.json:");
            log.info(`  "BackgroundJobs": {`);
            log.info(`    "Jobs": {`);
            log.info(`      "${naming.kebabName}-soft-delete-cleanup": {`);
            log.info(`        "Enabled": true,`);
            log.info(`        "CronExpression": "0 3 * * *"`);
            log.info(`      }`);
            log.info(`    }`);
            log.info(`  }`);
      }
}

// ── Helpers ──

/**
 * Wire the bg service into the module's DependencyInjection.cs
 *
 * Adds:
 * 1. using Core.Infrastructure.BackgroundJobs;
 * 2. using {Module}.Infrastructure.BackgroundJobs;
 * 3. services.AddScoped<{Module}SoftDeleteCleanupJob>();
 * 4. services.AddScoped<IAutoRegisteredJob>(sp => sp.GetRequiredService<{Module}SoftDeleteCleanupJob>());
 */
function wireDependencyInjection(diPath: string, naming: NamingContext): void {
      let content = readFile(diPath);
      const jobType = `${naming.name}SoftDeleteCleanupJob`;
      const moduleUsing = `using ${naming.name}.Infrastructure.BackgroundJobs;`;
      const coreUsing = `using Core.Infrastructure.BackgroundJobs;`;

      // Skip if already wired
      if (content.includes(jobType)) return;

      // 1. Add using statements
      const namespaceIdx = content.indexOf("namespace ");
      if (namespaceIdx !== -1) {
            const beforeNamespace = content.slice(0, namespaceIdx);
            const lastUsing = beforeNamespace.lastIndexOf("using ");
            if (lastUsing !== -1) {
                  const endOfLine = content.indexOf("\n", lastUsing);
                  if (endOfLine !== -1) {
                        let usingsToAdd = "";
                        if (!content.includes(coreUsing)) {
                              usingsToAdd += coreUsing + "\r\n";
                        }
                        if (!content.includes(moduleUsing)) {
                              usingsToAdd += moduleUsing + "\r\n";
                        }
                        if (usingsToAdd) {
                              content = content.slice(0, endOfLine + 1) + usingsToAdd + content.slice(endOfLine + 1);
                        }
                  }
            }
      }

      // 2. Add services.AddScoped<Job>() + services.AddScoped<IAutoRegisteredJob>() registration
      //    Insert before "// Register module in the Module Registry" or before "return services;"
      const registryMarker = "// Register module in the Module Registry";
      const returnMarker = "return services;";
      const insertMarker = content.includes(registryMarker)
            ? registryMarker
            : returnMarker;

      const insertIdx = content.indexOf(insertMarker);
      if (insertIdx !== -1) {
            // Find the indentation of the marker line
            const lineStart = content.lastIndexOf("\n", insertIdx) + 1;
            const indent = content.slice(lineStart, insertIdx).replace(/\S.*/g, "");

            const registrationBlock =
 `${indent}// Register soft-delete cleanup background job (IAutoRegisteredJob auto-discovered by all providers)\r\n` +
                  `${indent}services.AddScoped<${jobType}>();\r\n` +
                  `${indent}services.AddScoped<IAutoRegisteredJob>(sp =>\r\n` +
                  `${indent}    sp.GetRequiredService<${jobType}>());\r\n\r\n`;

            content = content.slice(0, insertIdx) + registrationBlock + content.slice(insertIdx);
      }

      writeFileSync(diPath, content, "utf-8");
}
