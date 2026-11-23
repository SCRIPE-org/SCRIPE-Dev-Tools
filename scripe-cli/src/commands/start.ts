/**
 * scripe start Start production servers
 *
 * scripe start frontend next start
 * scripe start frontend --published (same Next.js uses .next/)
 * scripe start backend dotnet run --configuration Release
 * scripe start backend --published dotnet <Host>.dll from published output
 * scripe start all both concurrently
 */

import { existsSync, readdirSync, readFileSync } from "fs";
import { join, resolve } from "path";
import chalk from "chalk";
import { loadConfig } from "../config/scripe-config.js";
import { spawnPrefixed, cleanEnv, validatePortNumber } from "../utils/runner.js";
import { openBrowser } from "../utils/open-browser.js";
import * as print from "../utils/printer.js";
import { spawn } from "child_process";
import { resolveEnvironment, ensureRestore } from "../utils/resolve-environment.js";
import { getActiveTheme } from "../ui/index.js";
import { buildFramedCardString } from "../ui/engine/cards.js";

interface StartOptions {
  browser?: boolean;
  published?: boolean;
  port?: string;
  backendPort?: string;
  env?: string;
}

/**
 * Resolve frontend port: CLI flag config scanning env fallback 3000
 */

function resolveBackendPort(overridePort?: string): string | undefined {
  if (overridePort) {
    return validatePortNumber(overridePort, "--port / --backend-port");
  }
  return undefined;
}

function resolveFrontendPort(overridePort?: string): string {
  if (overridePort) {
    // `port` is later passed to `pnpm` (a Windows .cmd shim spawned through a
    // shell -- see spawnPrefixed), so it must be validated here at the
    // source rather than relying on shell quoting to neutralize it.
    if (!/^\d{1,5}$/.test(overridePort)) {
      console.error(chalk.red(` Invalid --port "${overridePort}": must be a number.`));
      process.exit(1);
    }
    return overridePort;
  }

  // Try to read from frontend .env files
  const config = loadConfig();
  const envPath = join(config.paths.frontend.root, ".env");
  const envLocalPath = join(config.paths.frontend.root, ".env.local");

  for (const path of [envLocalPath, envPath]) {
    if (existsSync(path)) {
      try {
        const content = readFileSync(path, "utf-8");
        const match = content.match(/^PORT=(\d+)/m);
        if (match) return match[1];
      } catch { /* ignore */ }
    }
  }

  return process.env.PORT ?? "3000";
}

export async function startCommand(
  target: string,
  opts: StartOptions
): Promise<void> {
  const config = loadConfig();
  if ((target === "backend" || target === "all") && !opts.published) {
    ensureRestore();
  }
  const port = resolveFrontendPort(opts.port);
  const noBrowser = opts.browser === false;
  const envFlag = opts.env || "production";
  const resolved = resolveEnvironment(envFlag);

  if (!["frontend", "backend", "docs", "all"].includes(target)) {
    console.error(chalk.red(` Unknown target "${target}". Use: frontend | backend | docs | all`));
    process.exit(1);
  }

  if (target === "all") {
    const theme = getActiveTheme();
    const dashboardLines: string[] = [
      `${theme.colors.muted("Mode       :")} ${theme.colors.highlight("PRODUCTION TRIPLE-STACK SERVER (ALL)")}`,
      `${theme.colors.muted("Backend    :")} ${theme.colors.success(`Kestrel (.NET 10) [${resolved.label}]`)}`,
      `${theme.colors.muted("Frontend   :")} ${theme.colors.primary(`Next.js (Port ${port})`)}`,
      `${theme.colors.muted("Docs       :")} ${theme.colors.secondary(`Next.js (Port 3002)`)}`,
      `${theme.colors.muted("Local URL  :")} ${theme.colors.primary(`http://localhost:${port}`)}`,
      `${theme.colors.muted("Docs URL   :")} ${theme.colors.secondary(`http://localhost:3002`)}`,
      `${theme.colors.muted("Theme      :")} ${theme.colors.text(theme.name)} ${theme.colors.muted(`[Direction ${theme.directionNumber}/20]`)}`,
      `${theme.colors.muted("Status     :")} ${theme.colors.success("● ONLINE • LISTENING FOR TRAFFIC")}`,
      `${theme.colors.muted("Control    :")} ${theme.colors.muted("Press Ctrl+C to stop all servers")}`,
    ];
    console.log();
    console.log(buildFramedCardString(`PRODUCTION SERVER MONITOR • ${resolved.label.toUpperCase()}`, dashboardLines, theme));
    console.log();

    const children: ReturnType<typeof spawnPrefixed>[] = [];

    // Backend
    const allBackendPort = resolveBackendPort(opts.backendPort);
    const allBackendEnv: Record<string, string> = {
      ...resolved.envVars,
      ...(allBackendPort
        ? {
            ASPNETCORE_URLS: `http://localhost:${allBackendPort}`,
            ASPNETCORE_HTTP_PORTS: allBackendPort,
          }
        : {}),
    };
    const beLabel = opts.published
      ? `Published DLL (${resolved.label})${allBackendPort ? ` (Port ${allBackendPort})` : ""}`
      : `dotnet run (Release) [${resolved.label}]${allBackendPort ? ` (Port ${allBackendPort})` : ""}`;
    console.log(chalk.green(`  [BE] `) + chalk.dim(beLabel));

    if (opts.published) {
      const publishDir = join(config.paths.backend.hostDir, "bin", "Release");
      const dllName = findPublishedDll(publishDir);
      if (!dllName) {
        console.error(chalk.red(" No published output found. Run `scripe build backend` first."));
        process.exit(1);
      }
      const beArgs = [dllName];
      if (allBackendPort) beArgs.push("--urls", `http://localhost:${allBackendPort}`);
      children.push(spawnPrefixed("dotnet", beArgs, {
        cwd: publishDir,
        prefix: "BE",
        color: chalk.green,
        env: allBackendEnv,
      }));
    } else {
      const beArgs = ["run", "--configuration", "Release"];
      if (allBackendPort) beArgs.push("--urls", `http://localhost:${allBackendPort}`);
      children.push(spawnPrefixed("dotnet", beArgs, {
        cwd: config.paths.backend.hostDir,
        prefix: "BE",
        color: chalk.green,
        env: allBackendEnv,
      }));
    }

    // Frontend
    console.log(chalk.blue(`  [FE] `) + chalk.dim(`next start -p ${port}`));

    if (!existsSync(join(config.paths.frontend.root, ".next", "BUILD_ID"))) {
      console.error(chalk.red(" Frontend not built. Run `scripe build frontend` first."));
      process.exit(1);
    }

    children.push(spawnPrefixed("pnpm", ["start", "-p", port], {
      cwd: config.paths.frontend.root,
      prefix: "FE",
      color: chalk.blue,
      env: resolved.envVars,
    }));

    // Docs Portal
    console.log(chalk.cyan(`  [DOCS] `) + chalk.dim(`next start -p 3002`));

    if (!existsSync(join(config.paths.docs.root, ".next", "BUILD_ID"))) {
      console.error(chalk.red(" Docs portal not built. Run `scripe build docs` first."));
      process.exit(1);
    }

    children.push(spawnPrefixed("pnpm", ["start", "-p", "3002"], {
      cwd: config.paths.docs.root,
      prefix: "DOCS",
      color: chalk.cyan,
      env: resolved.envVars,
    }));

    console.log(chalk.dim(`\n  Press Ctrl+C to stop all servers\n`));

    // Auto-open browser
    if (!noBrowser) {
      setTimeout(() => {
 console.log(chalk.cyan(` Opening http://localhost:${port}...\n`));
        openBrowser(`http://localhost:${port}`);
      }, 5000);
    }

    // Graceful shutdown
    const cleanup = () => {
      console.log(chalk.yellow("\n\n  Stopping servers..."));
      for (const child of children) {
        try { child.kill("SIGTERM"); } catch { /* ignore */ }
      }
      setTimeout(() => process.exit(0), 2000);
    };

    process.on("SIGINT", cleanup);
    process.on("SIGTERM", cleanup);

    await Promise.race(
      children.map((c) => new Promise<void>((resolve) => c.on("close", resolve)))
    );
    cleanup();
    return;
  }

  // ── Single target ──

  if (target === "frontend") {
    if (!existsSync(join(config.paths.frontend.root, ".next", "BUILD_ID"))) {
      console.error(chalk.red(" Frontend not built. Run `scripe build frontend` first."));
      process.exit(1);
    }

    const theme = getActiveTheme();
    const feDashboardLines: string[] = [
      `${theme.colors.muted("Mode       :")} ${theme.colors.highlight("PRODUCTION NEXT.JS SERVER")}`,
      `${theme.colors.muted("Local URL  :")} ${theme.colors.primary(`http://localhost:${port}`)}`,
      `${theme.colors.muted("Directory  :")} ${theme.colors.muted(config.paths.frontend.root)}`,
      `${theme.colors.muted("Theme      :")} ${theme.colors.text(theme.name)} ${theme.colors.muted(`[Direction ${theme.directionNumber}/20]`)}`,
      `${theme.colors.muted("Status     :")} ${theme.colors.success("● ONLINE • SERVING TURBOPACK BUNDLES")}`,
      `${theme.colors.muted("Control    :")} ${theme.colors.muted("Press Ctrl+C to stop server")}`,
    ];
    console.log();
    console.log(buildFramedCardString(`FRONTEND PRODUCTION SERVER • PORT ${port}`, feDashboardLines, theme));
    console.log();

    if (!noBrowser) {
      setTimeout(() => {
 console.log(chalk.cyan(` Opening http://localhost:${port}...\n`));
        openBrowser(`http://localhost:${port}`);
      }, 3000);
    }

    // pnpm resolves to a .cmd/.ps1 shim on Windows and needs a shell to launch;
    // `port` is validated as numeric in resolveFrontendPort() above, so it
    // can't carry shell metacharacters through this shell:true invocation.
    const fe = spawn(`pnpm start -p ${port}`, [], {
      cwd: config.paths.frontend.root,
      stdio: "inherit",
      shell: true,
      env: { ...cleanEnv(), ...resolved.envVars },
    });

    fe.on("error", (err) => {
      console.error(chalk.red("Failed to start frontend:"), err.message);
      process.exit(1);
    });

    await new Promise<void>((resolve) => fe.on("close", resolve));
    return;
  }

  if (target === "docs") {
    if (!existsSync(join(config.paths.docs.root, ".next", "BUILD_ID"))) {
      console.error(chalk.red(" Docs portal not built. Run `scripe build docs` first."));
      process.exit(1);
    }

    const docsPort = opts.port ? validatePortNumber(opts.port, "-p/--port") : "3002";
    const theme = getActiveTheme();
    const docsDashboardLines: string[] = [
      `${theme.colors.muted("Mode       :")} ${theme.colors.highlight("PRODUCTION DOCS PORTAL SERVER")}`,
      `${theme.colors.muted("Local URL  :")} ${theme.colors.primary(`http://localhost:${docsPort}`)}`,
      `${theme.colors.muted("Directory  :")} ${theme.colors.muted(config.paths.docs.root)}`,
      `${theme.colors.muted("Theme      :")} ${theme.colors.text(theme.name)} ${theme.colors.muted(`[Direction ${theme.directionNumber}/20]`)}`,
      `${theme.colors.muted("Status     :")} ${theme.colors.success("● ONLINE • SERVING DOCS PORTAL")}`,
      `${theme.colors.muted("Control    :")} ${theme.colors.muted("Press Ctrl+C to stop server")}`,
    ];
    console.log();
    console.log(buildFramedCardString(`DOCS PRODUCTION SERVER • PORT ${docsPort}`, docsDashboardLines, theme));
    console.log();

    if (!noBrowser) {
      setTimeout(() => {
        console.log(chalk.cyan(` Opening http://localhost:${docsPort}...\n`));
        openBrowser(`http://localhost:${docsPort}`);
      }, 3000);
    }

    const docs = spawn(`pnpm start -p ${docsPort}`, [], {
      cwd: config.paths.docs.root,
      stdio: "inherit",
      shell: true,
      env: { ...cleanEnv(), ...resolved.envVars },
    });

    docs.on("error", (err) => {
      console.error(chalk.red("Failed to start docs portal:"), err.message);
      process.exit(1);
    });

    await new Promise<void>((resolve) => docs.on("close", resolve));
    return;
  }

  if (target === "backend") {
    const backendPort = resolveBackendPort(opts.port || opts.backendPort);
    const theme = getActiveTheme();
    const beDashboardLines: string[] = [
      `${theme.colors.muted("Mode       :")} ${theme.colors.highlight(`PRODUCTION BACKEND SERVER (.NET 10) [${resolved.label}]`)}`,
      `${theme.colors.muted("Execution  :")} ${theme.colors.primary(opts.published ? "Published DLL Binary" : "dotnet run --configuration Release")}`,
      `${theme.colors.muted("Local URL  :")} ${theme.colors.primary(backendPort ? `http://localhost:${backendPort}` : "http://localhost:5000")}`,
      `${theme.colors.muted("Host Dir   :")} ${theme.colors.muted(config.paths.backend.hostDir)}`,
      `${theme.colors.muted("Theme      :")} ${theme.colors.text(theme.name)} ${theme.colors.muted(`[Direction ${theme.directionNumber}/20]`)}`,
      `${theme.colors.muted("Status     :")} ${theme.colors.success("● ONLINE • KESTREL SERVER RUNNING")}`,
      `${theme.colors.muted("Control    :")} ${theme.colors.muted("Press Ctrl+C to stop server")}`,
    ];
    console.log();
    console.log(buildFramedCardString(`BACKEND PRODUCTION SERVER • ${resolved.label.toUpperCase()}${backendPort ? ` • PORT ${backendPort}` : ""}`, beDashboardLines, theme));
    console.log();

    const beEnv: NodeJS.ProcessEnv = {
      ...cleanEnv(),
      ...resolved.envVars,
      ...(backendPort ? { ASPNETCORE_URLS: `http://localhost:${backendPort}`, ASPNETCORE_HTTP_PORTS: backendPort } : {}),
    };

    if (opts.published) {
      const publishDir = join(config.paths.backend.hostDir, "bin", "Release");
      const dllName = findPublishedDll(publishDir);
      if (!dllName) {
        console.error(chalk.red(" No published output found."));
        console.log(chalk.dim("  Run `scripe build backend` or `dotnet publish` first."));
        process.exit(1);
      }

      console.log(chalk.dim(`  Mode: Published DLL (${dllName})`));
      console.log(chalk.dim(`  Dir:  ${publishDir}`));
      if (backendPort) console.log(chalk.dim(`  Port: ${backendPort} (http://localhost:${backendPort})\n`));
      else console.log();

      const beArgs = [dllName];
      if (backendPort) beArgs.push("--urls", `http://localhost:${backendPort}`);

      const be = spawn("dotnet", beArgs, {
        cwd: publishDir,
        stdio: "inherit",
        env: beEnv,
      });

      be.on("error", (err) => {
        console.error(chalk.red("Failed to start backend:"), err.message);
        process.exit(1);
      });

      await new Promise<void>((resolve) => be.on("close", resolve));
    } else {
      console.log(chalk.dim(`  Mode: dotnet run --configuration Release --no-launch-profile`));
      console.log(chalk.dim(`  Dir:  ${config.paths.backend.hostDir}`));
      if (backendPort) console.log(chalk.dim(`  Port: ${backendPort} (http://localhost:${backendPort})\n`));
      else console.log();

      const beArgs = ["run", "--configuration", "Release", "--no-launch-profile"];
      if (backendPort) beArgs.push("--urls", `http://localhost:${backendPort}`);

      const be = spawn("dotnet", beArgs, {
        cwd: config.paths.backend.hostDir,
        stdio: "inherit",
        env: beEnv,
      });

      be.on("error", (err) => {
        console.error(chalk.red("Failed to start backend:"), err.message);
        process.exit(1);
      });

      await new Promise<void>((resolve) => be.on("close", resolve));
    }
  }
}

/**
 * Find a published DLL in the Release output directory.
 * Looks for API.dll or the first .dll that matches the project name.
 */
function findPublishedDll(publishDir: string): string | null {
  if (!existsSync(publishDir)) return null;

  // Walk into the first netX.0 subfolder
  try {
    const entries = readdirSync(publishDir);
    const netFolder = entries.find((e) => e.startsWith("net"));
    const targetDir = netFolder ? join(publishDir, netFolder) : publishDir;

    if (!existsSync(targetDir)) return null;
    const files = readdirSync(targetDir);

    // Prefer API.dll (default host project name)
    if (files.includes("API.dll")) return join(targetDir, "API.dll");

    // Fallback: first .dll that's not a framework DLL
    const dll = files.find((f) => f.endsWith(".dll") && !f.startsWith("Microsoft.") && !f.startsWith("System."));
    return dll ? join(targetDir, dll) : null;
  } catch {
    return null;
  }
}
