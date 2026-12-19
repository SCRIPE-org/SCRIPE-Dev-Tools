/**
 * scripe start Start production servers
 *
 * scripe start frontend pnpm run start
 * scripe start frontend --published (same Node host and dist/)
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

export interface StartOptions {
  browser?: boolean;
  published?: boolean;
  port?: string;
  backendPort?: string;
  docsPort?: string;
  env?: string;
}

/**
 * Resolve frontend port: CLI flag -> frontend .env/.env.local -> PORT env -> fallback 3000.
 * Always validates CLI override against TCP port bounds (1..65535) via validatePortNumber.
 */
export function resolveBackendPort(overridePort?: string): string | undefined {
  if (overridePort) {
    return validatePortNumber(overridePort, "--port / --backend-port");
  }
  return undefined;
}

export function resolveFrontendPort(overridePort?: string): string {
  if (overridePort !== undefined) {
    return validatePortNumber(overridePort, "-p/--port");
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
        if (match) {
          const parsed = Number(match[1]);
          if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 65535) {
            return String(parsed);
          }
        }
      } catch { /* ignore */ }
    }
  }

  if (process.env.PORT) {
    const envPort = Number(process.env.PORT);
    if (Number.isInteger(envPort) && envPort >= 1 && envPort <= 65535) {
      return String(envPort);
    }
  }

  return "3000";
}

export function buildStartInvocation(
  target: "frontend" | "docs",
  opts: StartOptions
): { command: string; port: string } {
  if (target === "docs") {
    const docsPort = opts.port ? validatePortNumber(opts.port, "-p/--port") : "3002";
    // Docs package.json hardcodes `next start -p 3002`; invoke `pnpm exec next start -p <port>` directly to avoid duplicate -p flags.
    return {
      command: `pnpm exec next start -p ${docsPort}`,
      port: docsPort,
    };
  }

  const fePort = resolveFrontendPort(opts.port);
  return {
    command: "pnpm run start",
    port: fePort,
  };
}

export function buildStartAllLaunchSpecs(opts: StartOptions): {
  fePort: string;
  feArgs: string[];
  docsPort: string;
  docsArgs: string[];
  bePort?: string;
} {
  const fePort = resolveFrontendPort(opts.port);
  const docsPort = opts.docsPort ? validatePortNumber(opts.docsPort, "--docs-port") : "3002";
  const bePort = resolveBackendPort(opts.backendPort);

  return {
    fePort,
    feArgs: ["run", "start"],
    docsPort,
    docsArgs: ["exec", "next", "start", "-p", docsPort],
    bePort,
  };
}

/** Reject incomplete releases before launching any sibling process. */
export function assertFrontendBuild(root: string): void {
  const index = join(root, "dist", "index.html");
  if (!existsSync(index) || !existsSync(join(root, "build-server", "host.mjs"))) {
    throw new Error("Missing frontend client or Node host. Run scripe build frontend.");
  }
  const html = readFileSync(index, "utf8");
  const assets = [...html.matchAll(/(?:src|href)=["']\/(assets\/[\w.-]+)["']/g)];
  if (!assets.some(([, file]) => file.endsWith(".js")) ||
      assets.some(([, file]) => !existsSync(join(root, "dist", file)))) {
    throw new Error("Incomplete Vite assets. Run scripe build frontend.");
  }
}

export async function startCommand(
  target: string,
  opts: StartOptions
): Promise<void> {
  if (!["frontend", "backend", "docs", "all"].includes(target)) {
    console.error(chalk.red(` Unknown target "${target}". Use: frontend | backend | docs | all`));
    process.exit(1);
  }

  const config = loadConfig();
  if (target === "frontend" || target === "all") assertFrontendBuild(config.paths.frontend.root);
  if ((target === "docs" || target === "all") && !existsSync(join(config.paths.docs.root, ".next", "BUILD_ID"))) {
    throw new Error("Docs portal not built. Run scripe build docs first.");
  }
  if ((target === "backend" || target === "all") && !opts.published) {
    ensureRestore();
  }
  const noBrowser = opts.browser === false;
  const envFlag = opts.env || "production";
  const resolved = resolveEnvironment(envFlag);

  if (target === "all") {
    const specs = buildStartAllLaunchSpecs(opts);
    const port = specs.fePort;
    const docsPort = specs.docsPort;
    const theme = getActiveTheme();
    const dashboardLines: string[] = [
      `${theme.colors.muted("Mode       :")} ${theme.colors.highlight("PRODUCTION TRIPLE-STACK SERVER (ALL)")}`,
      `${theme.colors.muted("Backend    :")} ${theme.colors.success(`Kestrel (.NET 10) [${resolved.label}]`)}`,
      `${theme.colors.muted("Frontend   :")} ${theme.colors.primary(`Node host (Port ${port})`)}`,
      `${theme.colors.muted("Docs       :")} ${theme.colors.secondary(`Next.js (Port ${docsPort})`)}`,
      `${theme.colors.muted("Local URL  :")} ${theme.colors.primary(`http://localhost:${port}`)}`,
      `${theme.colors.muted("Docs URL   :")} ${theme.colors.secondary(`http://localhost:${docsPort}`)}`,
      `${theme.colors.muted("Theme      :")} ${theme.colors.text(theme.name)} ${theme.colors.muted(`[Direction ${theme.directionNumber}/20]`)}`,
      `${theme.colors.muted("Status     :")} ${theme.colors.success("STARTING SERVICES")}`,
      `${theme.colors.muted("Control    :")} ${theme.colors.muted("Press Ctrl+C to stop all servers")}`,
    ];
    console.log();
    console.log(buildFramedCardString(`PRODUCTION SERVER MONITOR • ${resolved.label.toUpperCase()}`, dashboardLines, theme));
    console.log();

    const children: ReturnType<typeof spawnPrefixed>[] = [];

    // Backend
    const allBackendPort = specs.bePort;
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
    console.log(chalk.blue(`  [FE] `) + chalk.dim(`PORT=${port} pnpm run start`));


    children.push(spawnPrefixed("pnpm", specs.feArgs, {
      cwd: config.paths.frontend.root,
      prefix: "FE",
      color: chalk.blue,
      env: { ...resolved.envVars, PORT: port },
    }));

    // Docs Portal
    console.log(chalk.cyan(`  [DOCS] `) + chalk.dim(`next start -p ${docsPort}`));


    children.push(spawnPrefixed("pnpm", specs.docsArgs, {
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

    const feInvocation = buildStartInvocation("frontend", opts);
    const port = feInvocation.port;
    const theme = getActiveTheme();
    const feDashboardLines: string[] = [
      `${theme.colors.muted("Mode       :")} ${theme.colors.highlight("PRODUCTION NODE HOST")}`,
      `${theme.colors.muted("Local URL  :")} ${theme.colors.primary(`http://localhost:${port}`)}`,
      `${theme.colors.muted("Directory  :")} ${theme.colors.muted(config.paths.frontend.root)}`,
      `${theme.colors.muted("Theme      :")} ${theme.colors.text(theme.name)} ${theme.colors.muted(`[Direction ${theme.directionNumber}/20]`)}`,
      `${theme.colors.muted("Status     :")} ${theme.colors.success("STARTING NODE HOST")}`,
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
    // `port` is validated via validatePortNumber() (1..65535) in buildStartInvocation().
    const fe = spawn(feInvocation.command, [], {
      cwd: config.paths.frontend.root,
      stdio: "inherit",
      shell: true,
      env: { ...cleanEnv(), ...resolved.envVars, PORT: port },
    });

    fe.on("error", (err) => {
      console.error(chalk.red("Failed to start frontend:"), err.message);
      process.exit(1);
    });

    process.exitCode = await new Promise<number>((resolve) => fe.on("close", code => resolve(code ?? 1)));
    return;
  }

  if (target === "docs") {

    const docsInvocation = buildStartInvocation("docs", opts);
    const docsPort = docsInvocation.port;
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

    const docs = spawn(docsInvocation.command, [], {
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
