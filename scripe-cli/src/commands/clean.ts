/**
 * scripe clean Clean build artifacts and caches
 */

import chalk from "chalk";
import { loadConfig } from "../config/scripe-config.js";
import { existsSync, rmSync, readdirSync } from "fs";
import { join } from "path";
import * as print from "../utils/printer.js";
import { dirSize } from "../utils/scanner.js";
import { run } from "../utils/runner.js";

interface CleanTarget {
      label: string;
      path: string;
      exists: boolean;
      size: number;
}

export async function cleanCommand(
      target?: "backend" | "frontend" | "docker",
      opts?: { deep?: boolean; dryRun?: boolean }
): Promise<void> {
      const config = loadConfig();
      const targets: CleanTarget[] = [];

      const shouldClean = (t?: string) => !target || target === t;

      // Backend: bin/ + obj/ dirs
      if (shouldClean("backend")) {
            const walk = (dir: string) => {
                  if (!existsSync(dir)) return;
                  for (const entry of readdirSync(dir, { withFileTypes: true })) {
                        if (!entry.isDirectory()) continue;
                        const full = join(dir, entry.name);
                        if (entry.name === "bin" || entry.name === "obj") {
                              targets.push({
                                    label: `Backend ${entry.name}/`,
                                    path: full,
                                    exists: true,
                                    size: dirSize(full),
                              });
                        } else if (!entry.name.startsWith(".") && entry.name !== "node_modules") {
                              walk(full);
                        }
                  }
            };
            walk(config.paths.backend.root);
      }

      // Frontend: .next/ + .cache/
      if (shouldClean("frontend")) {
            const nextDir = join(config.paths.frontend.root, ".next");
            if (existsSync(nextDir)) {
                  targets.push({ label: "Frontend .next/", path: nextDir, exists: true, size: dirSize(nextDir) });
            }

            const cacheDir = join(config.paths.frontend.root, "node_modules", ".cache");
            if (existsSync(cacheDir)) {
                  targets.push({ label: "Frontend .cache/", path: cacheDir, exists: true, size: dirSize(cacheDir) });
            }

            // Deep: also clean node_modules
            if (opts?.deep) {
                  const nmDir = join(config.paths.frontend.root, "node_modules");
                  if (existsSync(nmDir)) {
                        targets.push({ label: "Frontend node_modules/", path: nmDir, exists: true, size: dirSize(nmDir) });
                  }
            }
      }

      if (targets.length === 0) {
            print.success("Nothing to clean!");
            return;
      }

      // Calculate total
      const totalSize = targets.reduce((sum, t) => sum + t.size, 0);

      if (opts?.dryRun) {
            print.dryRunBanner();
            print.header("Clean Preview", "");
            for (const t of targets) {
                  print.fileAction("DELETE", t.path, print.formatBytes(t.size));
            }
            console.log(`\n  ${chalk.bold("Total:")} ${chalk.white(print.formatBytes(totalSize))} would be freed`);
            console.log(chalk.dim("\n  Run without --dry-run to apply."));
            return;
      }

      print.header("Cleaning", "");

      for (const t of targets) {
            try {
                  rmSync(t.path, { recursive: true, force: true });
                  console.log(`  ${chalk.red("DELETE")} ${t.label} ${chalk.dim(`(${print.formatBytes(t.size)})`)}`);
            } catch (err: any) {
                  console.log(`  ${chalk.yellow("SKIP")}   ${t.label} ${chalk.dim(`(${err.message})`)}`);
            }
      }

      // Docker prune
      if (shouldClean("docker")) {
            try {
                  console.log(`  ${chalk.dim("Running docker system prune...")}`);
                  run("docker system prune -f", { cwd: config.rootDir, stdio: "pipe" });
                  console.log(`  ${chalk.red("DELETE")} Docker unused resources`);
            } catch {
                  console.log(`  ${chalk.yellow("SKIP")}   Docker (not available)`);
            }
      }

      print.done(`Cleaned ${print.formatBytes(totalSize)}`);
}
