// ─── Build & Dev Registrar ───────────────────────────────────────
// Registers: build, dev, start, install, clean, restore

import type { Command } from "commander";
import { mergeCommandOptions } from "../utils/command-options.js";
import { devAllCommand } from "../commands/dev-all.js";
import { cleanCommand } from "../commands/clean.js";
import { startCommand } from "../commands/start.js";
import { restoreCommand } from "../commands/advanced.js";
import { openBrowser } from "../utils/open-browser.js";
import { validatePortNumber } from "../utils/runner.js";
import chalk from "chalk";

import { loadConfig } from "../config/scripe-config.js";
import { buildBackendCommand, buildBackendWithRetry } from "../commands/build.js";

export function registerBuildDevCommands(program: Command): void {
  // ── Build ──
  const build = program.command("build").description("Build backend, frontend, or CLI");
  build.command("backend").description("dotnet build (verify compilation)")
    .option("--release", "Build in Release configuration")
    .option("--no-restore", "Skip implicit restore")
    .action(async (opts: Record<string, unknown>) => {
      await buildBackendCommand(opts);
    });

  build.command("frontend").description("Next.js production build")
    .action(async () => {
      const { executeWithTelemetry } = await import("../ui/index.js");
      const res = await executeWithTelemetry({
        title: "SCRIPE Frontend Production Build (Turbopack)",
        command: "pnpm",
        args: ["run", "build"],
        mode: "pnpm-build",
        cwd: loadConfig().paths.frontend.root,
      });
      if (!res.ok) process.exit(res.exitCode);
    });

  build.command("docs").description("Next.js documentation portal build")
    .action(async () => {
      const { executeWithTelemetry } = await import("../ui/index.js");
      const res = await executeWithTelemetry({
        title: "SCRIPE Docs Portal Production Build (Turbopack)",
        command: "pnpm",
        args: ["run", "build"],
        mode: "pnpm-build",
        cwd: loadConfig().paths.docs.root,
      });
      if (!res.ok) process.exit(res.exitCode);
    });

  build.command("mobile").description("Flutter Coach App compilation & analysis")
    .option("--apk", "Build Android APK")
    .option("--ios", "Build iOS bundle")
    .action(async (opts: Record<string, unknown>) => {
      const { executeWithTelemetry } = await import("../ui/index.js");
      const mobileConfig = loadConfig().paths.mobile;
      const args = opts.apk ? ["build", "apk"] : opts.ios ? ["build", "ios", "--no-codesign"] : ["analyze", "--no-fatal-infos"];
      const res = await executeWithTelemetry({
        title: "SCRIPE Coach App Build (Flutter)",
        command: "flutter",
        args,
        mode: "generic",
        cwd: mobileConfig.root,
      });
      if (!res.ok) process.exit(res.exitCode);
    });

  build.command("all").description("Build backend, frontend, and docs with unified telemetry")
    .option("--release", "Build backend in Release configuration")
    .action(async (opts: Record<string, unknown>) => {
      const beRes = await buildBackendWithRetry({ release: opts.release as boolean });
      if (!beRes.ok) process.exit(beRes.exitCode);

      const { executeWithTelemetry } = await import("../ui/index.js");

      const feRes = await executeWithTelemetry({
        title: "SCRIPE Frontend Production Build (Turbopack)",
        command: "pnpm",
        args: ["run", "build"],
        mode: "pnpm-build",
        cwd: loadConfig().paths.frontend.root,
      });
      if (!feRes.ok) process.exit(feRes.exitCode);

      const docsRes = await executeWithTelemetry({
        title: "SCRIPE Docs Portal Production Build (Turbopack)",
        command: "pnpm",
        args: ["run", "build"],
        mode: "pnpm-build",
        cwd: loadConfig().paths.docs.root,
      });
      if (!docsRes.ok) process.exit(docsRes.exitCode);
    });

  build.command("cli").description("Rebuild CLI from source (or self-update dependencies and link)")
    .option("--update", "Perform full self-update (bundle templates, sanitize deps, build, link, and verify)")
    .option("--clean", "Perform clean reinstall by purging existing node_modules")
    .option("--pull", "Pull latest git changes before updating")
    .option("--studio", "Also install dependencies and build SCRIPE Studio")
    .action(async (opts: { update?: boolean; clean?: boolean; pull?: boolean; studio?: boolean }) => {
      const { resolveDevToolDir } = await import("../config/scripe-config.js");
      const rootDir = loadConfig().rootDir;
      const cliDir = resolveDevToolDir(rootDir, "scripe-cli");

      if (opts.update || opts.clean || opts.pull || opts.studio) {
        const { spawnSync } = await import("child_process");
        const path = await import("path");
        const setupScript = path.resolve(cliDir, "..", "setup.js");
        const args = [setupScript];
        if (opts.clean) args.push("--clean");
        if (opts.pull) args.push("--pull");
        if (opts.studio) args.push("--studio");
        const res = spawnSync(process.execPath, args, { stdio: "inherit", cwd: path.dirname(setupScript) });
        if (res.status !== 0) process.exit(res.status || 1);
        return;
      }

      const { executeWithTelemetry } = await import("../ui/index.js");
      const res = await executeWithTelemetry({
        title: "SCRIPE CLI TypeScript Compilation",
        command: "npm",
        args: ["run", "build"],
        mode: "generic",
        cwd: cliDir,
      });
      if (!res.ok) process.exit(res.exitCode);
    });

  // ── Install ──
  program.command("install")
    .description("Install all dependencies with active theme telemetry")
    .argument("[target]", "frontend | backend | docs (default: all)")
    .option("--frozen", "Frozen lockfile mode for CI (pnpm)")
    .action(async (target, rawOpts, command: Command) => {
      await restoreCommand(target as any, mergeCommandOptions(rawOpts, command));
    });

  // ── Dev servers ──
  const dev = program.command("dev").description("Start development servers");
  dev.command("frontend").description("Next.js dev server")
    .option("--no-browser", "Don't auto-open browser")
    .option("-p, --port <port>", "Port to listen on (default: 3000)")
    .action(async (opts: { browser?: boolean; port?: string }) => {
      const { execSync } = await import("child_process");
      const port = opts.port ? validatePortNumber(opts.port, "-p/--port") : "3000";
      const feCmd = opts.port ? `pnpm run dev -- -p ${port}` : "pnpm run dev";
      execSync(feCmd, { 
        stdio: "inherit", 
        cwd: loadConfig().paths.frontend.root,
        env: { ...process.env, PORT: port }
      });
      if (opts.browser !== false) openBrowser(`http://localhost:${port}`);
    });

  dev.command("docs").description("Docs portal Next.js dev server (port 3002)")
    .option("--no-browser", "Don't auto-open browser")
    .option("-p, --port <port>", "Port to listen on (default: 3002)")
    .action(async (opts: { browser?: boolean; port?: string }) => {
      const { execSync } = await import("child_process");
      const port = opts.port ? validatePortNumber(opts.port, "-p/--port") : "3002";
      const docsCmd = opts.port ? `pnpm run dev -- -p ${port}` : "pnpm run dev";
      execSync(docsCmd, { 
        stdio: "inherit", 
        cwd: loadConfig().paths.docs.root,
        env: { ...process.env, PORT: port }
      });
      if (opts.browser !== false) openBrowser(`http://localhost:${port}`);
    });

  dev.command("backend").description(".NET dev server")
    .option("--no-browser", "Don't auto-open browser")
    .option("-p, --port <port>", "Port to listen on (default: 5000)")
    .option("-e, --env <environment>", "Target environment (production, development, local)")
    .action(async (opts: { browser?: boolean; env?: string; port?: string }) => {
      const { execSync } = await import("child_process");
      const { resolveEnvironment, ensureRestore } = await import("../utils/resolve-environment.js");
      const { cleanEnv } = await import("../utils/runner.js");
      ensureRestore();
      const resolved = resolveEnvironment(opts.env);
      const env: NodeJS.ProcessEnv = { ...cleanEnv(), ...resolved.envVars };
      let runCmd = "dotnet watch run";
      if (opts.browser === false) {
        env.DOTNET_WATCH_SUPPRESS_LAUNCH_BROWSER = "1";
      }
      if (opts.port) {
        const port = validatePortNumber(opts.port, "-p/--port");
        env.ASPNETCORE_URLS = `http://localhost:${port}`;
        env.ASPNETCORE_HTTP_PORTS = port;
        runCmd += ` --urls http://localhost:${port}`;
        console.log(chalk.green(`  [BE] `) + chalk.dim(`Configured backend to listen on port ${port} (http://localhost:${port})`));
      }
      execSync(runCmd, { 
        stdio: "inherit", 
        cwd: loadConfig().paths.backend.hostDir,
        env
      });
    });

  dev.command("all").description("Start backend, frontend, and docs concurrently with labeled output")
    .option("--no-browser", "Don't auto-open browser")
    .option("-p, --port <port>", "Custom frontend port (default: 3000)")
    .option("--backend-port <port>", "Custom backend port (default: 5000)")
    .option("--docs-port <port>", "Custom docs portal port (default: 3002)")
    .option("-e, --env <environment>", "Target environment (production, development, local)")
    .action(async (opts) => { await devAllCommand(opts); });

  // ── Start (production) ──
  program.command("start")
    .description("Start production servers")
    .argument("<target>", "frontend | backend | docs | all")
    .option("--no-browser", "Don't auto-open browser")
    .option("--published", "Start from pre-compiled DLL (backend)")
    .option("-p, --port <port>", "Custom port (backend, frontend, or docs)")
    .option("--backend-port <port>", "Custom backend port (for start all)")
    .option("-e, --env <environment>", "Target environment (production, development, local)")
    .action(async (target, opts) => { await startCommand(target, opts); });

  // ── Clean & Restore ──
  program.command("clean").description("Clean build artifacts and caches")
    .argument("[target]", "backend | frontend | docs | docker (default: all)")
    .option("--deep", "Also remove node_modules + NuGet caches")
    .option("--dry-run", "Preview what would be deleted + total size")
    .action((target, opts) => cleanCommand(target, opts));

  program.command("restore").description("Restore all dependencies (dotnet restore + pnpm install + dotnet tool restore)")
    .argument("[target]", "frontend | backend | docs (default: all)")
    .option("--frozen", "Frozen lockfile mode for CI (pnpm)")
    .action((target, rawOpts, command: Command) => restoreCommand(target, mergeCommandOptions(rawOpts, command)));
}
