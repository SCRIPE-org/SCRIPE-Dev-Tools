// ─── Command Registry ────────────────────────────────────────────
// Central barrel that registers all command groups onto a Commander program.
// Each registrar is a self-contained, single-responsibility module.

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { loadConfig } from "../config/scripe-config.js";
import type { Command } from "commander";
import { registerScaffoldingCommands } from "./scaffolding.js";
import { registerDatabaseCommands } from "./database.js";
import { registerCodegenCommands } from "./codegen.js";
import { registerBuildDevCommands } from "./build-dev.js";
import { registerQualityCommands } from "./quality.js";
import { registerInfraCommands } from "./infrastructure.js";
import { registerEnterpriseCommands } from "./enterprise.js";
import { registerCryptoCommands } from "./crypto.js";
import { registerMobileCommands } from "./mobile.js";
import { registerCatalogCommands } from "./catalog.js";
import { registerPrCommands } from "./pr.js";

/**
 * Registers all CLI commands onto the given Commander program.
 * 11 domain registrars × SRP = each file owns one concern.
 */
export function registerAllCommands(program: Command): void {
  registerFrontendRouteHooks(program);
  registerScaffoldingCommands(program);   // new-module, new-feature, remove-*, rebrand
  registerDatabaseCommands(program);      // db add-migration, update, seed, reset, backup
  registerCatalogCommands(program);       // catalog discover, diff, sync
  registerCodegenCommands(program);       // new-event, new-spec, new-dto, new-controller...
  registerBuildDevCommands(program);      // build, dev, start, install, clean, restore
  registerQualityCommands(program);       // test, lint, format, check, packages, e2e
  registerInfraCommands(program);         // docker, release, health, monitoring, arch
  registerPrCommands(program);            // pr create, pr status
  registerEnterpriseCommands(program);    // locale, env, secrets, tenants, cache, security
  registerCryptoCommands(program);        // crypto status, rotate, rewrap, verify, revoke, all
  registerMobileCommands(program);        // mobile check, new-bloc, new-screen
}

/** Refresh generated TanStack routes only when a successful write changed page ownership. */
export function registerFrontendRouteHooks(program: Command, getRoot = () => loadConfig().paths.frontend.root): void {
  const writers = new Set(["new-page", "new-module", "new-feature", "remove-module", "remove-feature", "undo"]);
  const pending = new WeakMap<Command, { root: string; script: string; pages: string }>();
  const snapshot = (root: string) => {
    const app = join(root, "src", "app");
    return existsSync(app) ? readdirSync(app, { recursive: true, encoding: "utf8" })
      .filter(path => /(?:^|[\\/])(?:layout|page|loading|error|not-found)\.tsx$/.test(path))
      .sort().join("\n") : "";
  };
  program.hook("preAction", (_, command) => {
    const options = command.optsWithGlobals();
    if (!writers.has(command.name()) || options.dryRun || options.backendOnly) return;
    const root = getRoot();
    const script = join(root, "build-tools", "generate-routes.mjs");
    if (existsSync(script)) pending.set(command, { root, script, pages: snapshot(root) });
  });
  program.hook("postAction", (_, command) => {
    const change = pending.get(command);
    pending.delete(command);
    if (!change || snapshot(change.root) === change.pages) return;
    for (const args of [[], ["--check"]]) {
      execFileSync(process.execPath, [change.script, ...args], { cwd: change.root, stdio: "inherit" });
    }
    console.log("Review app-route-manifest.ts, menu destinations, PAGE_PERMISSIONS and EN/AR locales. Run scripe build frontend.");
  });
}
