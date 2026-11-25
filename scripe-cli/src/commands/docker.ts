/**
 * scripe docker Docker compose management
 * Subcommands: up, down, build, logs, status
 */

import chalk from "chalk";
import { loadConfig } from "../config/scripe-config.js";
import { existsSync } from "fs";
import { join } from "path";
import { runFile, tryRunFile } from "../utils/runner.js";
import { assertSafeName } from "../utils/naming.js";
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

function composeBaseArgs(files: string[]): string[] {
      const args = ["compose"];
      for (const f of files) {
            args.push("-f", f);
      }
      return args;
}

function formatDockerCmd(args: string[]): string {
      return `docker ${args.map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(" ")}`;
}

export async function dockerUpCommand(
      services: string[],
      opts: { monolith?: boolean; observability?: boolean; monitoring?: boolean; all?: boolean; detach?: boolean; file?: string; dryRun?: boolean }
): Promise<void> {
      const config = loadConfig();
      const files = getComposeFiles(config.rootDir, opts);
      const args = [...composeBaseArgs(files), "up"];
      if (opts.detach !== false) args.push("-d");
      for (const svc of services) {
            args.push(assertSafeName(svc, "docker service"));
      }

      if (opts.dryRun) {
            print.dryRunBanner();
            console.log(`  Would run: ${chalk.dim(formatDockerCmd(args))}`);
            return;
      }

      print.header("Docker Up", "");
      runFile("docker", args, { cwd: config.rootDir, stdio: "inherit", label: "Docker" });
      print.done("Docker services started");
}

export async function dockerDownCommand(
      opts: { monolith?: boolean; all?: boolean; volumes?: boolean; dryRun?: boolean }
): Promise<void> {
      const config = loadConfig();
      const files = getComposeFiles(config.rootDir, opts);
      const args = [...composeBaseArgs(files), "down"];
      if (opts.volumes) args.push("-v");

      if (opts.dryRun) {
            print.dryRunBanner();
            console.log(`  Would run: ${chalk.dim(formatDockerCmd(args))}`);
            return;
      }

      print.header("Docker Down", "");
      runFile("docker", args, { cwd: config.rootDir, stdio: "inherit", label: "Docker" });
      print.done("Docker services stopped");
}

export async function dockerBuildCommand(
      service?: string,
      opts?: { noCache?: boolean; dryRun?: boolean }
): Promise<void> {
      const config = loadConfig();
      const file = resolveComposeFile(config.rootDir, "default");
      const args = [...composeBaseArgs([file]), "build"];
      if (opts?.noCache) args.push("--no-cache");
      if (service) args.push(assertSafeName(service, "docker service"));

      if (opts?.dryRun) {
            print.dryRunBanner();
            console.log(`  Would run: ${chalk.dim(formatDockerCmd(args))}`);
            return;
      }

      print.header("Docker Build", "");
      runFile("docker", args, { cwd: config.rootDir, stdio: "inherit", label: "Docker" });
      print.done("Docker images built");
}

export async function dockerLogsCommand(
      service?: string,
      opts?: { follow?: boolean; tail?: string }
): Promise<void> {
      const config = loadConfig();
      const file = resolveComposeFile(config.rootDir, "default");
      const args = [...composeBaseArgs([file]), "logs"];
      if (opts?.follow) args.push("-f");
      if (opts?.tail) {
            if (!/^(?:all|\d+)$/i.test(opts.tail)) {
                  throw new Error(`Invalid --tail value "${opts.tail}": must be a positive integer or "all".`);
            }
            args.push("--tail", opts.tail);
      }
      if (service) args.push(assertSafeName(service, "docker service"));

      runFile("docker", args, {
            cwd: config.rootDir,
            stdio: "inherit",
            label: "Docker",
      });
}

export async function dockerStatusCommand(opts?: { json?: boolean }): Promise<void> {
      const config = loadConfig();

      const result = tryRunFile("docker", ["compose", "ps", "--format", "json"], { cwd: config.rootDir });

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
            const plainResult = tryRunFile("docker", ["compose", "ps"], { cwd: config.rootDir });
            console.log(plainResult.output);
      }
}
