/**
 * scripe dev all Start frontend + backend concurrently with labeled output
 */

import chalk from "chalk";
import { loadConfig } from "../config/scripe-config.js";
import { spawnPrefixed } from "../utils/runner.js";
import * as print from "../utils/printer.js";

export async function devAllCommand(opts: { docker?: boolean; noBrowser?: boolean; env?: string }): Promise<void> {
      const config = loadConfig();
      const { resolveEnvironment, ensureRestore } = await import("../utils/resolve-environment.js");
      ensureRestore();
      const resolved = resolveEnvironment(opts.env);

      print.header("Starting Development Servers", `[${resolved.label}]`);

      const children: ReturnType<typeof spawnPrefixed>[] = [];

      // Optionally start Docker services first
      if (opts.docker) {
            console.log(chalk.dim("  Starting Docker services..."));
            const docker = spawnPrefixed(
                  "docker", ["compose", "up", "-d", "redis", "rabbitmq"],
                  { cwd: config.rootDir, prefix: "DOCKER", color: chalk.magenta }
            );
            await new Promise<void>((resolve) => docker.on("close", resolve));
            console.log(chalk.green(" Docker services started\n"));
      }

      // Start backend
      console.log(chalk.green(`  [BE] `) + chalk.dim(`dotnet watch run ${config.paths.backend.hostDir} [${resolved.label}]`));
      const backend = spawnPrefixed(
            "dotnet", ["watch", "run"],
            { cwd: config.paths.backend.hostDir, prefix: "BE", color: chalk.green, env: resolved.envVars }
      );
      children.push(backend);

      // Start frontend
      const feArgs = opts.noBrowser ? ["run", "dev", "--", "--no-open"] : ["run", "dev"];
      const fePkgManager = "pnpm";
      console.log(chalk.blue(`  [FE] `) + chalk.dim(`${fePkgManager} dev ${config.paths.frontend.root} (Port 3000)`));
      const frontend = spawnPrefixed(
            fePkgManager, feArgs,
            { cwd: config.paths.frontend.root, prefix: "FE", color: chalk.blue }
      );
      children.push(frontend);

      // Start docs portal
      const docsArgs = opts.noBrowser ? ["run", "dev", "--", "--no-open"] : ["run", "dev"];
      console.log(chalk.cyan(`  [DOCS] `) + chalk.dim(`pnpm dev ${config.paths.docs.root} (Port 3002)`));
      const docs = spawnPrefixed(
            "pnpm", docsArgs,
            { cwd: config.paths.docs.root, prefix: "DOCS", color: chalk.cyan }
      );
      children.push(docs);

      console.log(chalk.dim("\n  Press Ctrl+C to stop all servers\n"));

      // Handle graceful shutdown
      const cleanup = () => {
            console.log(chalk.yellow("\n\n  Stopping servers..."));
            for (const child of children) {
                  try { child.kill("SIGTERM"); } catch { /* ignore */ }
            }
            setTimeout(() => process.exit(0), 2000);
      };

      process.on("SIGINT", cleanup);
      process.on("SIGTERM", cleanup);

      // Wait for either to exit
      await Promise.race(
            children.map((c) => new Promise<void>((resolve) => c.on("close", resolve)))
      );

      cleanup();
}
