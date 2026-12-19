// ─── Build & Dev Registrar ───────────────────────────────────────
// Registers: build, dev, start, install, clean, restore

import type { Command } from "commander";
import { mergeCommandOptions } from "../utils/command-options.js";
import { frontendDevLaunch } from "../utils/frontend-dev.js";
import { devAllCommand } from "../commands/dev-all.js";
import { cleanCommand } from "../commands/clean.js";
import { startCommand } from "../commands/start.js";
import { restoreCommand } from "../commands/advanced.js";
import { openBrowser } from "../utils/open-browser.js";
import { validatePortNumber } from "../utils/runner.js";
import chalk from "chalk";

import { loadConfig } from "../config/scripe-config.js";
import { buildBackendCommand, buildBackendWithRetry } from "../commands/build.js";

export interface DevCommandInvocation {
  command: string;
  port?: string;
  env: NodeJS.ProcessEnv;
}

/**
 * Resolves options across `scripe dev [parent-opts] <target> [subcommand-opts]`
 * so both `scripe dev frontend -p 3000` and `scripe dev -p 3000 frontend` work reliably,
 * including boolean `--no-browser` negation flags in either position.
 */
export function resolveDevCommandOptions<T extends { browser?: boolean; port?: string; env?: string }>(
  rawOpts: T,
  command?: Command
): T {
  const merged = mergeCommandOptions(rawOpts, command) as T;
  if (!command) return merged;

  const parent = command.parent;
  const subSource = (key: string) =>
    typeof command.getOptionValueSource === "function" ? command.getOptionValueSource(key) : undefined;
  const parentSource = (key: string) =>
    parent && typeof parent.getOptionValueSource === "function" ? parent.getOptionValueSource(key) : undefined;

  const subOpts = command.opts() as Record<string, unknown>;
  const parentOpts = (parent?.opts() ?? {}) as Record<string, unknown>;

  const port =
    subSource("port") === "cli"
      ? (subOpts.port as string | undefined)
      : parentSource("port") === "cli"
        ? (parentOpts.port as string | undefined)
        : merged.port;

  const env =
    subSource("env") === "cli"
      ? (subOpts.env as string | undefined)
      : parentSource("env") === "cli"
        ? (parentOpts.env as string | undefined)
        : merged.env;

  const browser =
    subSource("browser") === "cli"
      ? (subOpts.browser as boolean | undefined)
      : parentSource("browser") === "cli"
        ? (parentOpts.browser as boolean | undefined)
        : merged.browser;

  return {
    ...merged,
    ...(port !== undefined ? { port } : {}),
    ...(env !== undefined ? { env } : {}),
    ...(browser !== undefined ? { browser } : {}),
  };
}

/**
 * Builds the exact shell command, validated port, and environment variables for `scripe dev <target>`.
 */
export function buildDevInvocation(
  target: "frontend" | "docs" | "backend",
  opts: { browser?: boolean; port?: string },
  baseEnv: NodeJS.ProcessEnv = process.env,
  frontendRoot?: string
): DevCommandInvocation {
  if (target === "frontend") {
    const { port, args } = frontendDevLaunch(frontendRoot, opts.port);
    return {
      command: `pnpm ${args.join(" ")}`,
      port,
      env: { ...baseEnv, PORT: port },
    };
  }

  if (target === "docs") {
    const port = opts.port ? validatePortNumber(opts.port, "-p/--port") : "3002";
    return {
      // Docs package.json hardcodes `next dev -p 3002`, so invoke `next dev -p <port>` directly when overriding.
      command: opts.port ? `pnpm exec next dev -p ${port}` : "pnpm run dev",
      port,
      env: { ...baseEnv, PORT: port },
    };
  }

  const env: NodeJS.ProcessEnv = { ...baseEnv };
  let command = "dotnet watch run";
  if (opts.browser === false) {
    env.DOTNET_WATCH_SUPPRESS_LAUNCH_BROWSER = "1";
  }
  let port: string | undefined;
  if (opts.port) {
    port = validatePortNumber(opts.port, "-p/--port");
    env.ASPNETCORE_URLS = `http://localhost:${port}`;
    env.ASPNETCORE_HTTP_PORTS = port;
    command += ` --urls http://localhost:${port}`;
  }
  return { command, port, env };
}

export function registerBuildDevCommands(program: Command): void {
  // ── Build ──
  const build = program.command("build").description("Build backend, frontend, or CLI");
  build.command("backend").description("dotnet build (verify compilation)")
    .option("--release", "Build in Release configuration")
    .option("--no-restore", "Skip implicit restore")
    .action(async (opts: Record<string, unknown>) => {
      await buildBackendCommand(opts);
    });

  build.command("frontend").description("Vite client and Node host build")
    .option("--from-log <path>", "Read a saved Vite build log without starting a build")
    .option("--json", "Emit structured build diagnostics for CI")
    .option("--strict", "Return exit code 2 for a successful build with warnings")
    .action(async (opts, command) => {
      const { frontendBuild } = await import("../commands/frontend-build.js");
      process.exitCode = await frontendBuild(mergeCommandOptions(opts, command));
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
        title: "SCRIPE Frontend Production Build (Vite + Node)",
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
  const dev = program.command("dev").description("Start development servers")
    .option("--no-browser", "Don't auto-open browser")
    .option("-p, --port <port>", "Custom port for the selected target")
    .option("-e, --env <environment>", "Target environment (production, development, local)");

  dev.command("frontend").description("Vite dev server")
    .option("--no-browser", "Don't auto-open browser")
    .option("-p, --port <port>", "Port to listen on (default: 3000)")
    .action(async (rawOpts: { browser?: boolean; port?: string }, command: Command) => {
      const opts = resolveDevCommandOptions(rawOpts, command);
      const { execSync } = await import("child_process");
      const frontendRoot = loadConfig().paths.frontend.root;
      const invocation = buildDevInvocation("frontend", opts, process.env, frontendRoot);
      if (opts.browser !== false && invocation.port) {
        setTimeout(() => openBrowser(`http://localhost:${invocation.port}`), 3000).unref();
      }
      execSync(invocation.command, {
        stdio: "inherit",
        cwd: frontendRoot,
        env: invocation.env,
      });
    });

  dev.command("docs").description("Docs portal Next.js dev server (port 3002)")
    .option("--no-browser", "Don't auto-open browser")
    .option("-p, --port <port>", "Port to listen on (default: 3002)")
    .action(async (rawOpts: { browser?: boolean; port?: string }, command: Command) => {
      const opts = resolveDevCommandOptions(rawOpts, command);
      const { execSync } = await import("child_process");
      const invocation = buildDevInvocation("docs", opts);
      if (opts.browser !== false && invocation.port) {
        setTimeout(() => openBrowser(`http://localhost:${invocation.port}`), 3000).unref();
      }
      execSync(invocation.command, {
        stdio: "inherit",
        cwd: loadConfig().paths.docs.root,
        env: invocation.env,
      });
    });

  dev.command("backend").description(".NET dev server")
    .option("--no-browser", "Don't auto-open browser")
    .option("-p, --port <port>", "Port to listen on (default: 5000)")
    .option("-e, --env <environment>", "Target environment (production, development, local)")
    .action(async (rawOpts: { browser?: boolean; env?: string; port?: string }, command: Command) => {
      const opts = resolveDevCommandOptions(rawOpts, command);
      const { execSync } = await import("child_process");
      const { resolveEnvironment, ensureRestore } = await import("../utils/resolve-environment.js");
      const { cleanEnv } = await import("../utils/runner.js");
      ensureRestore();
      const resolved = resolveEnvironment(opts.env);
      const invocation = buildDevInvocation("backend", opts, { ...cleanEnv(), ...resolved.envVars });
      if (invocation.port) {
        console.log(chalk.green(`  [BE] `) + chalk.dim(`Configured backend to listen on port ${invocation.port} (http://localhost:${invocation.port})`));
      }
      execSync(invocation.command, {
        stdio: "inherit",
        cwd: loadConfig().paths.backend.hostDir,
        env: invocation.env,
      });
    });

  dev.command("all").description("Start backend, frontend, and docs concurrently with labeled output")
    .option("--no-browser", "Don't auto-open browser")
    .option("-p, --port <port>", "Custom frontend port (default: 3000)")
    .option("--backend-port <port>", "Custom backend port (default: 5000)")
    .option("--docs-port <port>", "Custom docs portal port (default: 3002)")
    .option("-e, --env <environment>", "Target environment (production, development, local)")
    .action(async (rawOpts, command: Command) => {
      await devAllCommand(resolveDevCommandOptions(rawOpts, command));
    });

  // ── Start (production) ──
  program.command("start")
    .description("Start production servers")
    .argument("<target>", "frontend | backend | docs | all")
    .option("--no-browser", "Don't auto-open browser")
    .option("--published", "Start from pre-compiled DLL (backend)")
    .option("-p, --port <port>", "Custom port (backend, frontend, or docs)")
    .option("--backend-port <port>", "Custom backend port (for start all)")
    .option("--docs-port <port>", "Custom docs portal port (for start all)")
    .option("-e, --env <environment>", "Target environment (production, development, local)")
    .action(async (target, rawOpts, command: Command) => {
      await startCommand(target, mergeCommandOptions(rawOpts, command));
    });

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
