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
      const dotnetVer = getVersion("dotnet", "--version") ?? "unknown";
      const nodeVer = getVersion("node", "--version") ?? "unknown";

      // Read appsettings for db info
      const appSettings = readJson(join(config.paths.backend.hostDir, "appsettings.json"));
      const dbProvider = appSettings?.Database?.Provider ?? "unknown";
      const dbMode = appSettings?.Database?.Mode ?? "Single";
      const bgProvider = appSettings?.BackgroundJobs?.Provider ?? "unknown";

      if (opts.json) {
            console.log(JSON.stringify({
                  cli: cliPkg?.version,
                  dotnet: dotnetVer,
                  node: nodeVer,
                  frontend: fePkg?.dependencies?.next ? `Next.js ${fePkg.dependencies.next}` : "unknown",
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

      // Pretty output
      print.header("SCRIPE Platform");

      print.section("Stack");
      print.kv("Backend", `.NET ${dotnetVer} (C#)`, 4);
      print.kv("Frontend", `Next.js ${fePkg?.dependencies?.next ?? "?"} / React ${fePkg?.dependencies?.react ?? "?"} / TypeScript ${fePkg?.devDependencies?.typescript ?? "?"}`, 4);
      print.kv("CLI", `scripe-cli v${cliPkg?.version ?? "?"}`, 4);
      print.kv("Database", `${dbProvider} (${dbMode} mode)`, 4);
      print.kv("Cache", appSettings?.RedisConnectionString ? `Redis (${redactForDisplay("RedisConnectionString", appSettings.RedisConnectionString)})` : "Redis", 4);
      print.kv("Jobs", bgProvider, 4);
      console.log();

      const backendMods = modules.filter((m) => m.hasBackend);
      if (backendMods.length > 0) {
            print.section(`Backend Modules (${backendMods.length})`);
            for (const mod of backendMods) {
 console.log(` ${chalk.dim("")} ${chalk.bold(mod.name)}${chalk.dim(` ${mod.entities.length} entities`)}`);
            }
            console.log();
      }

      const frontendMods = modules.filter((m) => m.hasFrontend);
      if (frontendMods.length > 0) {
            print.section(`Frontend Modules (${frontendMods.length})`);
 console.log(` ${chalk.dim("")} ${frontendMods.map((m) => m.name).join(", ")}`);
            console.log();
      }

      print.section("Infrastructure");
 console.log(` ${chalk.dim("")} ${routes.length} route pages`);
 console.log(` ${chalk.dim("")} ${middleware.length} middleware components`);
 console.log(` ${chalk.dim("")} ${bgJobs.length} background jobs`);
 console.log(` ${chalk.dim("")} ${seeders.length} database seeders`);
 console.log(` ${chalk.dim("")} ${events.length} domain events`);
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
