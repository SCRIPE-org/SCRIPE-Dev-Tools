/**
 * scripe docker Docker compose management
 * Subcommands: up, down, build, logs, status
 */

import chalk from "chalk";
import { loadConfig } from "../config/scripe-config.js";
import { existsSync } from "fs";
import { join } from "path";
import { run, tryRun } from "../utils/runner.js";
import * as print from "../utils/printer.js";

type ComposeProfile = "default" | "monolith" | "observability" | "monitoring";

function resolveComposeFile(rootDir: string, profile: ComposeProfile): string {
      const files: Record<ComposeProfile, string> = {
            default: "docker-compose.yml",
            monolith: "docker-compose.monolith.yml",
            observability: "docker-compose.observability.yml",
            monitoring: "docker-compose.monitoring.yml",
      };
      return join(rootDir, files[profile]);
}

function getComposeFiles(rootDir: string, opts: { monolith?: boolean; observability?: boolean; monitoring?: boolean; all?: boolean; file?: string }): string[] {
      if (opts.file) return [opts.file];
      if (opts.all) {
            return (["default", "monolith", "observability", "monitoring"] as ComposeProfile[])
                  .map((p) => resolveComposeFile(rootDir, p))
                  .filter(existsSync);
      }
      if (opts.monolith) return [resolveComposeFile(rootDir, "monolith")];
      if (opts.observability) return [resolveComposeFile(rootDir, "observability")];
      if (opts.monitoring) return [resolveComposeFile(rootDir, "monitoring")];
      return [resolveComposeFile(rootDir, "default")];
}

function composeCmd(files: string[]): string {
      return `docker compose ${files.map((f) => `-f "${f}"`).join(" ")}`;
}

export async function dockerUpCommand(
      services: string[],
      opts: { monolith?: boolean; observability?: boolean; monitoring?: boolean; all?: boolean; detach?: boolean; file?: string; dryRun?: boolean }
): Promise<void> {
      const config = loadConfig();
      const files = getComposeFiles(config.rootDir, opts);
      const detach = opts.detach !== false ? " -d" : "";
      const svcArgs = services.length > 0 ? ` ${services.join(" ")}` : "";
      const cmd = `${composeCmd(files)} up${detach}${svcArgs}`;

      if (opts.dryRun) {
            print.dryRunBanner();
            console.log(`  Would run: ${chalk.dim(cmd)}`);
            return;
      }

      print.header("Docker Up", "");
      run(cmd, { cwd: config.rootDir, stdio: "inherit", label: "Docker" });
      print.done("Docker services started");
}

export async function dockerDownCommand(
      opts: { monolith?: boolean; all?: boolean; volumes?: boolean; dryRun?: boolean }
): Promise<void> {
      const config = loadConfig();
      const files = getComposeFiles(config.rootDir, opts);
      const volFlag = opts.volumes ? " -v" : "";
      const cmd = `${composeCmd(files)} down${volFlag}`;

      if (opts.dryRun) {
            print.dryRunBanner();
            console.log(`  Would run: ${chalk.dim(cmd)}`);
            return;
      }

      print.header("Docker Down", "");
      run(cmd, { cwd: config.rootDir, stdio: "inherit", label: "Docker" });
      print.done("Docker services stopped");
}

export async function dockerBuildCommand(
      service?: string,
      opts?: { noCache?: boolean; dryRun?: boolean }
): Promise<void> {
      const config = loadConfig();
      const file = resolveComposeFile(config.rootDir, "default");
      const cacheFlag = opts?.noCache ? " --no-cache" : "";
      const svc = service ? ` ${service}` : "";
      const cmd = `docker compose -f "${file}" build${cacheFlag}${svc}`;

      if (opts?.dryRun) {
            print.dryRunBanner();
            console.log(`  Would run: ${chalk.dim(cmd)}`);
            return;
      }

      print.header("Docker Build", "");
      run(cmd, { cwd: config.rootDir, stdio: "inherit", label: "Docker" });
      print.done("Docker images built");
}

export async function dockerLogsCommand(
      service?: string,
      opts?: { follow?: boolean; tail?: string }
): Promise<void> {
      const config = loadConfig();
      const file = resolveComposeFile(config.rootDir, "default");
      const follow = opts?.follow ? " -f" : "";
      const tail = opts?.tail ? ` --tail ${opts.tail}` : "";
      const svc = service ? ` ${service}` : "";

      run(`docker compose -f "${file}" logs${follow}${tail}${svc}`, {
            cwd: config.rootDir,
            stdio: "inherit",
            label: "Docker",
      });
}

export async function dockerStatusCommand(opts?: { json?: boolean }): Promise<void> {
      const config = loadConfig();

      const result = tryRun("docker compose ps --format json", { cwd: config.rootDir });

      if (opts?.json) {
            console.log(result.output);
            return;
      }

      print.header("Docker Services", "");

      if (!result.ok || !result.output.trim()) {
            console.log(chalk.dim("  No running containers"));
            return;
      }

      try {
            // docker compose ps --format json outputs one JSON object per line
            const lines = result.output.split("\n").filter(Boolean);
            const containers = lines.map((line) => {
                  try { return JSON.parse(line); } catch { return null; }
            }).filter(Boolean);

            if (containers.length === 0) {
                  console.log(chalk.dim("  No running containers"));
                  return;
            }

            print.table(
                  ["Container", "Status", "Ports", "Health"],
                  containers.map((c: any) => [
                        chalk.bold(c.Name || c.Service || "?"),
                        c.State === "running" ? chalk.green("running") : chalk.red(c.State || "?"),
 c.Ports || c.Publishers?.map((p: any) => p.PublishedPort ? `${p.PublishedPort}:${p.TargetPort}` : String(p.TargetPort)).join(", ") || "",
 c.Health === "healthy" ? chalk.green("") : c.Health === "unhealthy" ? chalk.red("") : chalk.dim(c.Health || ""),
                  ])
            );
      } catch {
            // Fallback to plain text
            const plainResult = tryRun("docker compose ps", { cwd: config.rootDir });
            console.log(plainResult.output);
      }
}
