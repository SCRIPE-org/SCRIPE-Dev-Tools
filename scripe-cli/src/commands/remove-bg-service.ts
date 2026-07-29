/**
 * remove-bg-service Command
 *
 * Removes the soft-delete cleanup background service from an existing module.
 * Cleans up both the job file and the IAutoRegisteredJob DI registrations.
 *
 * Usage:
 *   scripe remove-bg-service Products
 *   scripe remove-bg-service Products --dry-run
 *   scripe remove-bg-service Products --confirm   # Skip confirmation prompt
 */

import { join } from "path";
import { existsSync, writeFileSync, rmSync } from "fs";
import { loadConfig } from "../config/scripe-config.js";
import { createNamingContext, type NamingContext } from "../utils/naming.js";
import { readFile } from "../utils/file-ops.js";
import { log } from "../utils/logger.js";
import * as readline from "readline";

export interface RemoveBgServiceOptions {
      dryRun?: boolean;
      confirm?: boolean;
}

export async function removeBgServiceCommand(
      moduleName: string,
      options: RemoveBgServiceOptions
): Promise<void> {
      const config = loadConfig();
      const naming = createNamingContext(moduleName);
      const dryRun = options.dryRun === true;

      log.header(`Remove Background Service: ${naming.name}`);

      // ── Validate module exists ──
      const moduleDir = join(config.paths.backend.modulesDir, naming.name);
      if (!existsSync(moduleDir)) {
            log.error(`Module "${naming.name}" not found at ${moduleDir}`);
            process.exit(1);
      }

      const infraDir = join(moduleDir, `${naming.name}.Infrastructure`);
      const bgJobsDir = join(infraDir, "BackgroundJobs");
      const jobFileName = `${naming.name}SoftDeleteCleanupJob.cs`;
      const jobFilePath = join(bgJobsDir, jobFileName);

      if (!existsSync(jobFilePath)) {
            log.warn(`No background service found for module "${naming.name}"`);
            log.info("Nothing to do.");
            return;
      }

      // ── Confirmation prompt ──
      if (!dryRun && !options.confirm) {
            log.warn(`This will remove the background service from "${naming.name}".`);
            log.info("Files that will be deleted:");
            log.info(`  - ${jobFilePath}`);
            log.info("Files that will be modified:");
            log.info("  - DependencyInjection.cs");
            log.blank();

            const confirmed = await askConfirmation(
                  `Remove background service from "${naming.name}"? (y/N) `
            );
            if (!confirmed) {
                  log.info("Aborted.");
                  return;
            }
      }

      let deletedCount = 0;
      let modifiedCount = 0;

      // ── 1. Delete the job file ──
      if (dryRun) {
            log.dryRun(`DELETE ${jobFilePath}`);
      } else {
            try {
                  rmSync(jobFilePath, { force: true });
                  log.success(`Deleted ${jobFilePath}`);
                  deletedCount++;

                  // If BackgroundJobs/ directory is now empty, remove it too
                  const { readdirSync } = await import("fs");
                  if (existsSync(bgJobsDir) && readdirSync(bgJobsDir).length === 0) {
                        rmSync(bgJobsDir, { recursive: true, force: true });
                        log.success(`Deleted empty directory ${bgJobsDir}/`);
                  }
            } catch (e) {
                  log.warn(`Could not delete job file: ${(e as Error).message}`);
            }
      }

      // ── 2. Unwire from DependencyInjection.cs ──
      const diPath = join(infraDir, "DependencyInjection.cs");
      if (existsSync(diPath)) {
            if (dryRun) {
                  log.dryRun(`MODIFY ${diPath}`);
            } else {
                  try {
                        unwireDependencyInjection(diPath, naming);
                        log.modified("DependencyInjection.cs (removed bg service + IAutoRegisteredJob registration)");
                        modifiedCount++;
                  } catch (e) {
                        log.warn(`Could not modify DependencyInjection.cs: ${(e as Error).message}`);
                  }
            }
      }

      // ── Summary ──
      if (dryRun) {
 log.info("\nDry run complete no files were changed.");
      } else {
            log.summary(`Background service removed from "${naming.name}"!`, [
                  { label: "Files deleted", value: deletedCount },
                  { label: "Files modified", value: modifiedCount },
            ]);
            log.info("");
 log.info("No BackgroundJobsConfiguration.cs changes needed ");
            log.info("auto-discovery will automatically stop scheduling this job.");
      }
}

// ── Helpers ──

function askConfirmation(prompt: string): Promise<boolean> {
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      return new Promise((resolve) => {
            rl.question(prompt, (answer) => {
                  rl.close();
                  resolve(answer.toLowerCase() === "y" || answer.toLowerCase() === "yes");
            });
      });
}

/**
 * Remove bg service registration from the module's DependencyInjection.cs
 *
 * Removes:
 * 1. using {Module}.Infrastructure.BackgroundJobs;
 * 2. services.AddScoped<{Module}SoftDeleteCleanupJob>(); + its comment
 * 3. services.AddScoped<IAutoRegisteredJob>(sp => sp.GetRequiredService<{Module}SoftDeleteCleanupJob>());
 */
function unwireDependencyInjection(diPath: string, naming: NamingContext): void {
      let content = readFile(diPath);
      const jobType = `${naming.name}SoftDeleteCleanupJob`;

      // Remove using statement (only if no other BackgroundJobs references remain)
      const usingPattern = new RegExp(
            `\\r?\\nusing ${naming.name}\\.Infrastructure\\.BackgroundJobs;`, ""
      );

      // Remove the registration block: comment + AddScoped<Job>() + AddScoped<IAutoRegisteredJob>(...)
      // Pattern handles both single-line and multi-line IAutoRegisteredJob registration
      const registrationPattern = new RegExp(
            `\\r?\\n\\s*// Register soft-delete cleanup background job[^\\r\\n]*\\r?\\n` +
            `\\s*services\\.AddScoped<${jobType}>\\(\\);\\r?\\n` +
            `(?:\\s*services\\.AddScoped<IAutoRegisteredJob>\\(sp =>\\r?\\n` +
            `\\s*sp\\.GetRequiredService<${jobType}>\\(\\)\\);\\r?\\n)?`,
            ""
      );
      content = content.replace(registrationPattern, "\r\n");

      // Check if any other BackgroundJobs references remain before removing the using
      const otherBgJobsRefs = content.match(new RegExp(`${naming.name}\\.Infrastructure\\.BackgroundJobs`, "g"));
      if (!otherBgJobsRefs || otherBgJobsRefs.length === 0) {
            content = content.replace(usingPattern, "");
      }

      // Clean up any resulting double blank lines
      content = content.replace(/(\r?\n){3,}/g, "\r\n\r\n");

      writeFileSync(diPath, content, "utf-8");
}
