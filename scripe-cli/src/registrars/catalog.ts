// ─── Catalog Command Registrar ───────────────────────────────────

import type { Command } from "commander";
import { mergeCommandOptions } from "../utils/command-options.js";
import { catalogDiffCommand, catalogDiscoverCommand, catalogSyncCommand } from "../commands/catalog.js";

export function registerCatalogCommands(program: Command): void {
  const catalog = program
    .command("catalog")
    .description("Discover, compare, and synchronize essential baseline platform catalogs");

  catalog
    .command("discover")
    .description("Discover all code-defined permissions, features, editions, workspaces, menus, and internal tenant specs")
    .option("--no-build", "Skip dotnet build before running backend catalog discovery")
    .action(async (rawOpts: Record<string, unknown>, command: Command) => {
      const opts = mergeCommandOptions(rawOpts, command);
      await catalogDiscoverCommand({
        json: opts.json === true,
        noBuild: opts.noBuild === true || opts.build === false,
      });
    });

  catalog
    .command("diff")
    .description("Compare code-defined essential catalogs against persisted database state (read-only)")
    .option("-e, --env <environment>", "Target environment (production, development, local)")
    .option("--fail-on-drift", "Exit non-zero if any catalog drift is detected")
    .option("--no-build", "Skip dotnet build before running diff")
    .action(async (rawOpts: Record<string, unknown>, command: Command) => {
      const opts = mergeCommandOptions(rawOpts, command);
      await catalogDiffCommand({
        env: opts.env as string | undefined,
        json: opts.json === true,
        failOnDrift: opts.failOnDrift === true,
        noBuild: opts.noBuild === true || opts.build === false,
      });
    });

  catalog
    .command("sync")
    .description("Reconcile essential production baseline catalogs (permissions, roles, features, editions, workspaces, menus, SCRIPE internal)")
    .option("-e, --env <environment>", "Target environment (production, development, local)")
    .option("--prune-orphans", "Soft-retire orphaned system permissions, features, workspaces, and menus absent from providers")
    .option("--dry-run", "Preview changes without modifying the database")
    .option("--confirm", "Explicitly authorize --prune-orphans on Production")
    .option("--no-build", "Skip dotnet build before running sync")
    .action(async (rawOpts: Record<string, unknown>, command: Command) => {
      const opts = mergeCommandOptions(rawOpts, command);
      await catalogSyncCommand({
        env: opts.env as string | undefined,
        pruneOrphans: opts.pruneOrphans === true,
        dryRun: opts.dryRun === true,
        confirm: opts.confirm === true,
        json: opts.json === true,
        noBuild: opts.noBuild === true || opts.build === false,
      });
    });
}
