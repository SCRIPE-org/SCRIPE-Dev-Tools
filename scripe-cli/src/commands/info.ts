/**
 * scripe info Platform information dashboard
 */

import chalk from "chalk";
import { loadConfig } from "../config/scripe-config.js";
import { readFileSync, existsSync } from "fs";
import { join } from "path";
import * as print from "../utils/printer.js";
import * as scan from "../utils/scanner.js";
import { getVersion } from "../utils/runner.js";
import { redactForDisplay } from "../utils/secrets.js";
import { getActiveTheme } from "../ui/index.js";
import { buildFramedCardString } from "../ui/engine/cards.js";

export async function infoCommand(opts: { json?: boolean }): Promise<void> {
      const config = loadConfig();

      // Gather data
      const modules = scan.discoverModules(config);
      const routes = scan.scanRoutes(config.paths.frontend.appDir);
      const middleware = scan.scanMiddleware(config.paths.backend.hostDir);
      const bgJobs = scan.scanBackgroundJobs(config.paths.backend.modulesDir);
      const seeders = scan.scanSeeders(config.paths.backend.modulesDir, config.paths.backend.hostDir);
      const events = scan.scanDomainEvents(config.paths.backend.modulesDir);

      // Read versions
      const cliPkg = readPkg(join(config.rootDir, "SCRIPE-Dev-Tools", "scripe-cli", "package.json"));
      const fePkg = readPkg(join(config.paths.frontend.root, "package.json"));
      const docsPkg = readPkg(join(config.paths.docs.root, "package.json"));
      const dotnetVer = getVersion("dotnet", "--version") ?? "unknown";
      const nodeVer = getVersion("node", "--version") ?? "unknown";

      // Read appsettings for db info
      const appSettings = readJson(join(config.paths.backend.hostDir, "appsettings.json"));
      const dbProvider = appSettings?.Database?.Provider ?? "unknown";
      const dbMode = appSettings?.Database?.Mode ?? "Single";
      const bgProvider = appSettings?.BackgroundJobs?.Provider ?? "unknown";

      if (opts.json) {
            console.log(JSON.stringify({
                  rootDir: config.rootDir,
                  isIsolatedWorktree: Boolean(config.isIsolatedWorktree),
                  isolatedTarget: config.isolatedTarget ?? null,
                  paths: {
                        backend: config.paths.backend.root,
                        frontend: config.paths.frontend.root,
                        docs: config.paths.docs.root,
                        mobile: config.paths.mobile.root,
                  },
                  cli: cliPkg?.version,
                  dotnet: dotnetVer,
                  node: nodeVer,
                  frontend: frontendStack(fePkg),
                  docs: docsPkg?.dependencies?.next ? `Next.js ${docsPkg.dependencies.next}` : "unknown",
                  database: { provider: dbProvider, mode: dbMode },
                  backgroundJobs: bgProvider,
                  modules: modules.map((m) => ({
                        name: m.name,
                        backend: m.hasBackend,
                        frontend: m.hasFrontend,
                        entities: m.entities,
                  })),
                  routes: routes.length,
                  middleware: middleware.length,
                  bgJobs: bgJobs.length,
                  seeders: seeders.length,
                  events: events.length,
            }, null, 2));
            return;
      }

      // Themed Output
      const theme = getActiveTheme();

      const workspaceLabel = config.isIsolatedWorktree
            ? `${config.rootDir} (isolated ${config.isolatedTarget} worktree)`
            : config.rootDir;
      const runtimeLines: string[] = [
            `${theme.colors.muted("Workspace Root   :")} ${theme.colors.accent(workspaceLabel)}`,
            `${theme.colors.muted("Backend Runtime  :")} ${theme.colors.highlight(`.NET ${dotnetVer} (C# 13 / Clean Architecture)`)}`,
            `${theme.colors.muted("Frontend Stack   :")} ${theme.colors.primary(`${frontendStack(fePkg)}`)}`,
            `${theme.colors.muted("Docs Portal      :")} ${theme.colors.primary(`Next.js ${docsPkg?.dependencies?.next ?? "?"} / Turbopack (:3002)`)}`,
            `${theme.colors.muted("CLI Engine       :")} ${theme.colors.text(`scripe-cli v${cliPkg?.version ?? "?"}`)}`,
            `${theme.colors.muted("Database Engine  :")} ${theme.colors.accent(`${dbProvider} (${dbMode} Mode)`)}`,
            `${theme.colors.muted("Cache / Bus      :")} ${theme.colors.text(appSettings?.RedisConnectionString ? `Redis (${redactForDisplay("RedisConnectionString", appSettings.RedisConnectionString)})` : "Redis (In-Memory Fallback)")}`,
            `${theme.colors.muted("Background Jobs  :")} ${theme.colors.text(bgProvider)}`,
            `${theme.colors.muted("Active Theme     :")} ${theme.colors.primary(theme.name)} ${theme.colors.muted(`[Direction ${theme.directionNumber}/20]`)}`,
      ];
      console.log();
      console.log(buildFramedCardString("PLATFORM RUNTIME SPECIFICATIONS", runtimeLines, theme));
      console.log();

      const backendMods = modules.filter((m) => m.hasBackend);
      const frontendMods = modules.filter((m) => m.hasFrontend);

      const inventoryLines: string[] = [
            `${theme.colors.muted("Backend Modules  :")} ${theme.colors.highlight(`${backendMods.length} modules`)} ${theme.colors.muted(`(${backendMods.map(m => m.name).join(", ")})`)}`,
            `${theme.colors.muted("Frontend Modules :")} ${theme.colors.highlight(`${frontendMods.length} modules`)} ${theme.colors.muted(`(${frontendMods.map(m => m.name).join(", ")})`)}`,
            `${theme.colors.muted("Docs Knowledge   :")} ${theme.colors.highlight("261+ pages across 7 native locales")}`,
            `${theme.colors.muted("TanStack Routes   :")} ${theme.colors.text(`${routes.length} pages`)}`,
            `${theme.colors.muted("ASP.NET Pipeline :")} ${theme.colors.text(`${middleware.length} middleware components`)}`,
            `${theme.colors.muted("Background Tasks :")} ${theme.colors.text(`${bgJobs.length} workers`)}`,
            `${theme.colors.muted("Database Seeders :")} ${theme.colors.text(`${seeders.length} seeders`)}`,
            `${theme.colors.muted("Domain Events    :")} ${theme.colors.text(`${events.length} event definitions`)}`,
      ];
      console.log(buildFramedCardString("MODULAR MONOLITH INVENTORY", inventoryLines, theme));
      console.log();
}

function readPkg(path: string): any {
      try { return JSON.parse(readFileSync(path, "utf-8")); } catch { return null; }
}

function readJson(path: string): any {
      try {
            let content = readFileSync(path, "utf-8");
            // Strip BOM and comments
            content = content.replace(/^\uFEFF/, "");
            content = content.replace(/\/\/.*$/gm, "");
            return JSON.parse(content);
      } catch { return null; }
}

function frontendStack(pkg: unknown): string {
  const fe = pkg as { dependencies?: Record<string,string>; devDependencies?: Record<string,string> } | undefined;
  const deps = { ...fe?.dependencies, ...fe?.devDependencies };
  return `React ${deps.react ?? "?"} / Vite ${deps.vite ?? "?"} / TanStack Router ${deps["@tanstack/react-router"] ?? "?"}`;
}
