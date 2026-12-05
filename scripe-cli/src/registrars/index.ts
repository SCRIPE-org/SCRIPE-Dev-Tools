// ─── Command Registry ────────────────────────────────────────────
// Central barrel that registers all command groups onto a Commander program.
// Each registrar is a self-contained, single-responsibility module.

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
