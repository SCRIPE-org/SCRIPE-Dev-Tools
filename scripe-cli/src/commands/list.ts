/**
 * scripe list Resource discovery (modules, features, routes, permissions, etc.)
 */

import chalk from "chalk";
import { loadConfig } from "../config/scripe-config.js";
import * as print from "../utils/printer.js";
import * as scan from "../utils/scanner.js";

type ListType = "modules" | "features" | "routes" | "permissions" | "endpoints" | "events" | "migrations" | "seeders" | "middleware" | "bg-jobs";

export async function listCommand(type: ListType, target?: string, opts?: { json?: boolean }): Promise<void> {
      const config = loadConfig();

      const handlers: Record<ListType, () => void> = {
            modules: () => listModules(config, opts),
            features: () => listFeatures(config, target!, opts),
            routes: () => listRoutes(config, opts),
            permissions: () => listPermissions(config, opts),
            endpoints: () => listEndpoints(config, opts),
            events: () => listEvents(config, opts),
            migrations: () => { console.log(chalk.yellow("Use: scripe db status --all")); },
            seeders: () => listSeeders(config, opts),
            middleware: () => listMiddleware(config, opts),
            "bg-jobs": () => listBgJobs(config, opts),
      };

      const handler = handlers[type];
      if (!handler) {
            console.error(chalk.red(`Unknown type: ${type}`));
            console.log(`Available: ${Object.keys(handlers).join(", ")}`);
            process.exit(1);
      }

      handler();
}

function listModules(config: any, opts?: { json?: boolean }) {
      const modules = scan.discoverModules(config);
      if (opts?.json) { console.log(JSON.stringify(modules, null, 2)); return; }

      print.header("Modules", "");
      print.table(
            ["Module", "Backend", "Frontend", "Entities"],
            modules.map((m) => [
                  chalk.bold(m.name),
                  m.hasBackend ? chalk.green("✓") : chalk.dim("-"),
                  m.hasFrontend ? chalk.green("✓") : chalk.dim("-"),
                  m.entities.length > 0 ? String(m.entities.length) : chalk.dim("0"),
            ])
      );
      console.log(`\n  ${chalk.dim(`Total: ${modules.length} modules`)}`);
}

function listFeatures(config: any, module: string, opts?: { json?: boolean }) {
      if (!module) { console.error(chalk.red("Usage: scripe list features <module>")); process.exit(1); }
      const modules = scan.discoverModules(config);
      const mod = modules.find((m) => m.name.toLowerCase() === module.toLowerCase());
      if (!mod) { console.error(chalk.red(`Module not found: ${module}`)); process.exit(1); }

      if (opts?.json) { console.log(JSON.stringify(mod.entities, null, 2)); return; }

      print.header(`Features -- ${mod.name}`, "");
      if (mod.entities.length === 0) {
            console.log(chalk.dim("  No entities found"));
      } else {
            print.bulletList(mod.entities.map((e) => chalk.white(e)));
      }
      console.log(`\n  ${chalk.dim(`Total: ${mod.entities.length} entities`)}`);
}

function listRoutes(config: any, opts?: { json?: boolean }) {
      const routes = scan.scanRoutes(config.paths.frontend.appDir);
      if (opts?.json) { console.log(JSON.stringify(routes, null, 2)); return; }

      print.header("Routes", "");
      for (const route of routes.sort()) {
            console.log(`  ${chalk.dim("GET")} ${chalk.white(route || "/")}`);
      }
      console.log(`\n  ${chalk.dim(`Total: ${routes.length} pages`)}`);
}

function listPermissions(config: any, opts?: { json?: boolean }) {
      const perms = scan.scanPermissions(config.paths.frontend.coreDir, config.paths.backend?.modulesDir);
      if (opts?.json) { console.log(JSON.stringify(perms, null, 2)); return; }

      print.header("Permissions", "");
      for (const p of perms.sort()) {
            const parts = p.split(".");
            const category = parts[0];
            const action = parts.slice(1).join(".");
            console.log(`  ${chalk.cyan(category)}${chalk.dim(".")}${chalk.white(action)}`);
      }
      console.log(`\n  ${chalk.dim(`Total: ${perms.length} permissions`)}`);
}

function listEndpoints(config: any, opts?: { json?: boolean }) {
      const endpoints = scan.scanEndpoints(config.paths.backend.hostDir);
      if (opts?.json) { console.log(JSON.stringify(endpoints, null, 2)); return; }

      print.header("API Endpoints", "");
      const colors: Record<string, (s: string) => string> = {
            GET: chalk.green, POST: chalk.yellow, PUT: chalk.blue, DELETE: chalk.red, PATCH: chalk.magenta,
      };
      for (const ep of endpoints) {
            const method = (colors[ep.method] || chalk.white)(ep.method.padEnd(7));
            console.log(` ${method} ${chalk.white(ep.path)} ${chalk.dim(` ${ep.controller}`)}`);
      }
      console.log(`\n  ${chalk.dim(`Total: ${endpoints.length} endpoints`)}`);
}

function listEvents(config: any, opts?: { json?: boolean }) {
      const events = scan.scanDomainEvents(config.paths.backend.modulesDir);
      if (opts?.json) { console.log(JSON.stringify(events, null, 2)); return; }

      print.header("Domain Events", "");
      for (const ev of events) {
            console.log(` ${chalk.dim(ev.module)} ${chalk.white(ev.event)}`);
      }
      console.log(`\n  ${chalk.dim(`Total: ${events.length} events`)}`);
}

function listSeeders(config: any, opts?: { json?: boolean }) {
      const seeders = scan.scanSeeders(config.paths.backend.modulesDir, config.paths.backend.hostDir);
      if (opts?.json) { console.log(JSON.stringify(seeders, null, 2)); return; }

      print.header("Database Seeders", "");
      for (const s of seeders) {
            console.log(` ${chalk.dim(s.location)} ${chalk.white(s.name)}`);
      }
      console.log(`\n  ${chalk.dim(`Total: ${seeders.length} seeders`)}`);
}

function listMiddleware(config: any, opts?: { json?: boolean }) {
      const mw = scan.scanMiddleware(config.paths.backend.hostDir);
      if (opts?.json) { console.log(JSON.stringify(mw, null, 2)); return; }

      print.header("Middleware", "");
      print.bulletList(mw.map((m) => chalk.white(m)));
      console.log(`\n  ${chalk.dim(`Total: ${mw.length} middleware`)}`);
}

function listBgJobs(config: any, opts?: { json?: boolean }) {
      const jobs = scan.scanBackgroundJobs(config.paths.backend.modulesDir);
      if (opts?.json) { console.log(JSON.stringify(jobs, null, 2)); return; }

      print.header("Background Jobs", "");
      for (const j of jobs) {
            console.log(` ${chalk.dim(j.module)} ${chalk.white(j.job)}`);
      }
      console.log(`\n  ${chalk.dim(`Total: ${jobs.length} jobs`)}`);
}
