/**
 * scripe dev all Start frontend + backend concurrently with labeled output
 */

import chalk from "chalk";
import { frontendDevLaunch } from "../utils/frontend-dev.js";
import { loadConfig } from "../config/scripe-config.js";
import { spawnPrefixed, validatePortNumber } from "../utils/runner.js";
import * as print from "../utils/printer.js";

export interface DevAllOptions {
      docker?: boolean;
      browser?: boolean;
      noBrowser?: boolean;
      env?: string;
      port?: string;
      backendPort?: string;
      frontendPort?: string;
      docsPort?: string;
}

export function buildDevAllLaunchSpecs(opts: DevAllOptions, frontendRoot?: string): {
      beArgs: string[];
      bePort?: string;
      suppressBrowser: boolean;
      feArgs: string[];
      fePort: string;
      docsArgs: string[];
      docsPort: string;
} {
      const suppressBrowser = opts.browser === false || opts.noBrowser === true;
      const bePort = opts.backendPort ? validatePortNumber(opts.backendPort, "--backend-port") : undefined;
      const beArgs = ["watch", "run"];
      if (bePort) {
            beArgs.push("--urls", `http://localhost:${bePort}`);
      }

      const rawFePort = opts.frontendPort || opts.port;
      const { port: fePort, args: feArgs } = frontendDevLaunch(frontendRoot, rawFePort);

      const docsPort = opts.docsPort ? validatePortNumber(opts.docsPort, "--docs-port") : "3002";
      const docsArgs = opts.docsPort ? ["exec", "next", "dev", "-p", docsPort] : ["run", "dev"];

      return { beArgs, bePort, suppressBrowser, feArgs, fePort, docsArgs, docsPort };
}

export async function devAllCommand(opts: DevAllOptions): Promise<void> {
      const config = loadConfig();
      const { resolveEnvironment, ensureRestore } = await import("../utils/resolve-environment.js");
      ensureRestore();
      const resolved = resolveEnvironment(opts.env);

      print.header("Starting Development Servers", `[${resolved.label}]`);

      const children: ReturnType<typeof spawnPrefixed>[] = [];
      const specs = buildDevAllLaunchSpecs(opts, config.paths.frontend.root);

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
      const beEnv: Record<string, string> = { ...resolved.envVars };
      if (specs.suppressBrowser) {
            beEnv.DOTNET_WATCH_SUPPRESS_LAUNCH_BROWSER = "1";
      }
      if (specs.bePort) {
            beEnv.ASPNETCORE_URLS = `http://localhost:${specs.bePort}`;
            beEnv.ASPNETCORE_HTTP_PORTS = specs.bePort;
      }
      console.log(chalk.green(`  [BE] `) + chalk.dim(`dotnet watch run ${config.paths.backend.hostDir} [${resolved.label}]${specs.bePort ? ` (Port ${specs.bePort})` : ""}`));
      const backend = spawnPrefixed(
            "dotnet", specs.beArgs,
            { cwd: config.paths.backend.hostDir, prefix: "BE", color: chalk.green, env: beEnv }
      );
      children.push(backend);

      // Start frontend
      const fePkgManager = "pnpm";
      console.log(chalk.blue(`  [FE] `) + chalk.dim(`${fePkgManager} dev ${config.paths.frontend.root} (Port ${specs.fePort})`));
      const frontend = spawnPrefixed(
            fePkgManager, specs.feArgs,
            { cwd: config.paths.frontend.root, prefix: "FE", color: chalk.blue, env: { ...process.env, PORT: specs.fePort } as Record<string, string> }
      );
      children.push(frontend);

      // Start docs portal
      console.log(chalk.cyan(`  [DOCS] `) + chalk.dim(`pnpm dev ${config.paths.docs.root} (Port ${specs.docsPort})`));
      const docs = spawnPrefixed(
            "pnpm", specs.docsArgs,
            { cwd: config.paths.docs.root, prefix: "DOCS", color: chalk.cyan, env: { ...process.env, PORT: specs.docsPort } as Record<string, string> }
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
