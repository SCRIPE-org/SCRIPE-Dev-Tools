/**
 * scripe dev all Start frontend + backend concurrently with labeled output
 */

import chalk from "chalk";
import { loadConfig } from "../config/scripe-config.js";
import { spawnPrefixed, validatePortNumber } from "../utils/runner.js";
import * as print from "../utils/printer.js";

export interface DevAllOptions {
      docker?: boolean;
      noBrowser?: boolean;
      env?: string;
      port?: string;
      backendPort?: string;
      frontendPort?: string;
      docsPort?: string;
}

export async function devAllCommand(opts: DevAllOptions): Promise<void> {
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
      const bePort = opts.backendPort ? validatePortNumber(opts.backendPort, "--backend-port") : undefined;
      const beArgs = ["watch", "run"];
      const beEnv: Record<string, string> = { ...resolved.envVars };
      if (bePort) {
            beEnv.ASPNETCORE_URLS = `http://localhost:${bePort}`;
            beEnv.ASPNETCORE_HTTP_PORTS = bePort;
            beArgs.push("--urls", `http://localhost:${bePort}`);
      }
      console.log(chalk.green(`  [BE] `) + chalk.dim(`dotnet watch run ${config.paths.backend.hostDir} [${resolved.label}]${bePort ? ` (Port ${bePort})` : ""}`));
      const backend = spawnPrefixed(
            "dotnet", beArgs,
            { cwd: config.paths.backend.hostDir, prefix: "BE", color: chalk.green, env: beEnv }
      );
      children.push(backend);

      // Start frontend
      const rawFePort = opts.frontendPort || opts.port;
      const fePort = rawFePort ? validatePortNumber(rawFePort, "-p/--port/--frontend-port") : "3000";
      const feArgs = ["run", "dev"];
      if (opts.noBrowser) feArgs.push("--", "--no-open");
      if (rawFePort) {
            if (!feArgs.includes("--")) feArgs.push("--");
            feArgs.push("-p", fePort);
      }
      const fePkgManager = "pnpm";
      console.log(chalk.blue(`  [FE] `) + chalk.dim(`${fePkgManager} dev ${config.paths.frontend.root} (Port ${fePort})`));
      const frontend = spawnPrefixed(
            fePkgManager, feArgs,
            { cwd: config.paths.frontend.root, prefix: "FE", color: chalk.blue, env: { ...process.env, PORT: fePort } as Record<string, string> }
      );
      children.push(frontend);

      // Start docs portal
      const docsPort = opts.docsPort ? validatePortNumber(opts.docsPort, "--docs-port") : "3002";
      const docsArgs = ["run", "dev"];
      if (opts.noBrowser) docsArgs.push("--", "--no-open");
      if (opts.docsPort) {
            if (!docsArgs.includes("--")) docsArgs.push("--");
            docsArgs.push("-p", docsPort);
      }
      console.log(chalk.cyan(`  [DOCS] `) + chalk.dim(`pnpm dev ${config.paths.docs.root} (Port ${docsPort})`));
      const docs = spawnPrefixed(
            "pnpm", docsArgs,
            { cwd: config.paths.docs.root, prefix: "DOCS", color: chalk.cyan, env: { ...process.env, PORT: docsPort } as Record<string, string> }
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
