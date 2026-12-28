// ─── Database Command Registrar ──────────────────────────────────
// Registers: db add-migration, db update, db remove-migration, db seed,
//            db reset, db status, db rls, db backup, db compare, db snapshot,
//            db history, db generate-seed, db anonymize, db export, db import

import type { Command } from "commander";
import { mergeCommandOptions } from "../utils/command-options.js";
import { dbAddMigrationCommand, dbUpdateCommand, dbRemoveMigrationCommand, dbUpdateAllCommand, dbDiffCommand } from "../commands/db.js";
import { dbSeedCommand, dbReseedCommand, dbResetCommand, dbStatusCommand } from "../commands/db-lifecycle.js";
import { dbBackupCommand, dbRestoreCommand } from "../commands/db-backup-restore.js";
import { dbListBackupsCommand, dbPruneBackupsCommand } from "../commands/db-backup-manage.js";
import { dbCompareCommand, dbSnapshotCommand, dbHistoryCommand, dbGenerateSeedCommand, dbAnonymizeCommand, dbExportCommand, dbImportCommand } from "../commands/db-extended.js";
import { outboxStatusCommand, outboxReplayCommand, outboxPurgeCommand } from "../commands/outbox.js";
import {
  dbRlsStatusCommand,
  dbRlsApplyCommand,
  dbRlsVerifyCommand,
  dbRlsSetupDevRoleCommand,
} from "../commands/db-rls.js";

export function registerDatabaseCommands(program: Command): void {
  const db = program.command("db").description("Manage multi-database EF Core migrations");

  db.command("add-migration")
    .description("Add a new migration (all providers by default, or a specific one with -p)")
    .argument("<name>", "Migration name")
    .requiredOption("-m, --module <module>", "Target backend module name")
    .option("-p, --provider <provider>", "Specific provider (SqlServer, Oracle, PostgreSql)")
    .option("-e, --env <environment>", "Target environment (production, development, local)")
    .option("--no-build", "Use existing build outputs and skip EF's project build")
    .action(async (name: string, opts: Record<string, unknown>) => {
      await dbAddMigrationCommand(
        name,
        opts.module as string,
        opts.provider as string | undefined,
        opts.env as string | undefined,
        opts.noBuild === true || opts.build === false,
      );
    });

  db.command("remove-migration")
    .description("Remove the latest migration for one provider with -p; all-provider removal requires --force")
    .requiredOption("-m, --module <module>", "Target backend module name")
    .option("-p, --provider <provider>", "Specific provider (SqlServer, Oracle, PostgreSql)")
    .option("-e, --env <environment>", "Target environment (production, development, local)")
    .option("--force", "Force removal; may roll back an applied migration in the configured database (destructive)")
    .option("--no-build", "Use existing build outputs and skip EF's project build")
    .action(async (rawOpts: Record<string, unknown>, command: Command) => {
      const opts = mergeCommandOptions(rawOpts, command);
      await dbRemoveMigrationCommand(opts.module as string, opts.provider as string | undefined, opts.env as string | undefined, opts.force as boolean | undefined, opts.noBuild === true || opts.build === false);
    });

  db.command("update")
    .description("Update the database to the latest migration or a specific one")
    .option("-m, --module <module>", "Target backend module name")
    .option("--all", "Update all modules at once")
    .option("-p, --provider <provider>", "Specific provider (SqlServer, Oracle, PostgreSql)")
    .option("-e, --env <environment>", "Target environment (production, development, local)")
    .option("--confirm", "Required when targeting the Production environment")
    .option("--no-build", "Use existing build outputs and skip EF's project build for a single module")
    .option("--show-errors", "Display detailed diagnostic cards and stack traces for failed modules")
    .option("-v, --verbose", "Enable verbose error logs and telemetry")
    .argument("[migration]", "Target migration name (optional)")
    .action(async (migration: string | undefined, rawOpts: Record<string, unknown>, command: Command) => {
      const opts = mergeCommandOptions(rawOpts, command);
      if (!opts.module && !opts.all) { console.error("Error: Either -m/--module or --all must be specified."); process.exit(1); }
      if (opts.module && opts.all) { console.error("Error: Cannot use both -m/--module and --all."); process.exit(1); }
      if (opts.all) {
        await dbUpdateAllCommand(
          opts.provider as string | undefined,
          opts.env as string | undefined,
          opts.confirm as boolean | undefined,
          opts.showErrors as boolean | undefined,
          opts.verbose as boolean | undefined
        );
      } else {
        await dbUpdateCommand(
          opts.module as string,
          opts.provider as string | undefined,
          migration,
          opts.env as string | undefined,
          opts.confirm as boolean | undefined,
          opts.showErrors as boolean | undefined,
          opts.verbose as boolean | undefined,
          opts.noBuild === true || opts.build === false
        );
      }
    });

  db.command("seed").description("Run database seeders")
    .option("-m, --module <name>", "Module-specific seeders only")
    .option("--dev", "Include development/UAT seeders (non-production only)")
    .option("--verify-idempotent", "Execute seeding twice consecutively to verify idempotency (non-production only)")
    .option("--dry-run", "Preview which seeders would run")
    .option("-e, --env <environment>", "Target environment (production, development, local, uat)")
    .action((opts, command: Command) => dbSeedCommand(mergeCommandOptions(opts, command)));

  db.command("reseed").description("Roll back module migrations, reapply schema, and reseed (destructive; non-production only)")
    .option("-m, --module <name>", "Single module")
    .option("--all", "All modules")
    .option("--dev", "Include development/UAT seeders (non-production only)")
    .option("--confirm", "Confirm destructive schema reset and reseed")
    .option("--dry-run", "Preview steps")
    .option("-e, --env <environment>", "Target environment (development, local, uat)")
    .action((opts, command: Command) => dbReseedCommand(mergeCommandOptions(opts, command)));

  db.command("reset").description("Reset selected module migrations and seed data (destructive)")
    .option("-m, --module <name>", "Single module")
    .option("--all", "All modules")
    .option("--confirm", "Skip confirmation prompt")
    .option("--dry-run", "Preview steps")
    .option("-e, --env <environment>", "Target environment (production, development, local)")
    .action((opts, command: Command) => dbResetCommand(mergeCommandOptions(opts, command)));

  db.command("status").description("Show migration status per module")
    .option("-m, --module <name>", "Single module")
    .option("--all", "All modules")
    .option("--json", "JSON output")
    .option("-e, --env <environment>", "Target environment (production, development, local)")
    .action((opts) => dbStatusCommand(opts));

  db.command("diff").description("Inspect schema drift & pending model changes between EF Core model and migrations")
    .option("-m, --module <name>", "Target single module")
    .option("-p, --provider <provider>", "Specific provider (SqlServer, Oracle, PostgreSql)")
    .option("--all-providers", "Audit all 3 providers (SqlServer, PostgreSql, Oracle)")
    .option("-e, --env <environment>", "Target environment (production, development, local)")
    .option("--no-build", "Skip pre-building API host before running EF Core drift checks")
    .action(async (opts) => {
      await dbDiffCommand(opts.module, opts.provider, opts.env, opts.allProviders === true, opts.build === false);
    });

  const outbox = db.command("outbox").description("Inspect and supervise per-module Outbox & Inbox event dispatch queues");
  outbox.command("status").description("Audit outbox queue status and schema topology across modules")
    .option("-m, --module <name>", "Specific module")
    .option("--all", "Audit all modules (default)")
    .option("--json", "Machine-readable JSON output")
    .option("-e, --env <environment>", "Target environment")
    .action((opts) => outboxStatusCommand(opts));
  outbox.command("replay").description("Reset dead-letter messages for automatic redelivery")
    .option("-m, --module <name>", "Specific module")
    .option("--all", "Replay across all modules")
    .option("--id <guid>", "Target specific message ID")
    .option("--dry-run", "Preview affected messages")
    .option("-e, --env <environment>", "Target environment")
    .action((opts) => outboxReplayCommand(opts));
  outbox.command("purge").description("Purge processed outbox and inbox records older than retention threshold (destructive)")
    .option("-m, --module <name>", "Specific module")
    .option("--all", "Purge across all modules")
    .option("--older-than <days>", "Retention days threshold (default: 7)", (v) => parseInt(v, 10))
    .option("--confirm", "Confirm destructive purge")
    .option("--dry-run", "Preview records that would be purged")
    .option("-e, --env <environment>", "Target environment")
    .action((opts, command: Command) => outboxPurgeCommand(mergeCommandOptions(opts, command)));

  const rls = db.command("rls").description("Inspect, apply, verify, and provision Multi-DB Row-Level Security (RLS) policies and roles");
  rls.command("status").description("Inspect RLS policy coverage and runtime database role privilege posture")
    .option("-m, --module <name>", "Specific module")
    .option("--all", "Inspect all modules (default)")
    .option("-e, --env <environment>", "Target environment (production, development, local, uat)")
    .option("--json", "Machine-readable JSON output")
    .action((opts, command: Command) => dbRlsStatusCommand(mergeCommandOptions(opts, command)));
  rls.command("apply").description("Idempotently apply provider RLS policies and FORCE ROW LEVEL SECURITY from EF model metadata")
    .option("-m, --module <name>", "Specific module")
    .option("--all", "Apply across all modules (default)")
    .option("-e, --env <environment>", "Target environment (production, development, local, uat)")
    .option("--mode <mode>", "RLS enforcement mode: off | audit | enforce")
    .option("--dry-run", "Preview DDL without applying changes")
    .option("--confirm", "Required when targeting the Production environment")
    .action((opts, command: Command) => dbRlsApplyCommand(mergeCommandOptions(opts, command)));
  rls.command("verify").description("Verify runtime role (rolsuper=false, rolbypassrls=false), 100% policy coverage, and canary fail-closed isolation")
    .option("-m, --module <name>", "Specific module")
    .option("--all", "Verify all modules (default)")
    .option("-e, --env <environment>", "Target environment (production, development, local, uat)")
    .option("--json", "Machine-readable JSON output")
    .action((opts, command: Command) => dbRlsVerifyCommand(mergeCommandOptions(opts, command)));
  rls.command("setup-dev-role").description("Provision local development scripe_app (least-privilege NOBYPASSRLS) and scripe_migrator roles")
    .option("-e, --env <environment>", "Target environment (development, local, uat)")
    .option("--dry-run", "Print exact idempotent SQL without mutating the database")
    .option("--grants-only", "Skip CREATE/ALTER ROLE and only verify/apply schema, table, sequence, and default-privilege grants")
    .option("--app-role <name>", "Runtime least-privilege role name (default: scripe_app)")
    .option("--migrator-role <name>", "Migrator/DDL role name (default: scripe_migrator)")
    .option("--app-password <password>", "Runtime role password (or SCRIPE_DEV_APP_DB_PASSWORD)")
    .option("--migrator-password <password>", "Migrator role password (or SCRIPE_DEV_MIGRATOR_DB_PASSWORD)")
    .action((opts, command: Command) => dbRlsSetupDevRoleCommand(mergeCommandOptions(opts, command)));

  db.command("backup").description("Backup database (real physical dump via pg_dump / sqlcmd)")
    .option("-m, --module <name>", "Single module")
    .option("--all", "All modules (or shared DB in Single Mode)")
    .option("-o, --output <dir>", "Output directory")
    .option("--format <format>", "Backup format (sql, bak, custom)")
    .option("--tables <tables>", "Comma-separated list of tables to backup")
    .option("--role <role>", "Database connection role: migrator | runtime (default: migrator)")
    .option("--dry-run", "Preview backup command")
    .option("-e, --env <environment>", "Target environment (production, development, local)")
    .action((opts, command: Command) => dbBackupCommand(mergeCommandOptions(opts, command)));

  db.command("restore").description("Restore database from a physical backup file (.sql, .bak, .dump)")
    .argument("<file>", "Backup file to restore")
    .option("-m, --module <name>", "Target module (for multi-db mode)")
    .option("--role <role>", "Database connection role: migrator | runtime (default: migrator)")
    .option("-e, --env <environment>", "Target environment (production, development, local)")
    .option("--confirm", "Skip safety prompt (required for Production)")
    .option("--dry-run", "Preview restore command")
    .action((file, opts, command: Command) => dbRestoreCommand(file, mergeCommandOptions(opts, command)));

  db.command("list-backups").description("List all available database backups and disk usage")
    .option("-o, --output <dir>", "Backups directory")
    .option("--json", "Output as JSON")
    .action((opts) => dbListBackupsCommand(opts));

  db.command("prune-backups").description("Prune old database backups based on retention policy")
    .option("-o, --output <dir>", "Backups directory")
    .option("--older-than <days>", "Delete backups older than N days")
    .option("--keep <count>", "Keep latest N backups and delete older ones")
    .option("--confirm", "Confirm deletion")
    .option("--dry-run", "Preview files to be deleted")
    .action((opts, command: Command) => dbPruneBackupsCommand(mergeCommandOptions(opts, command)));

  db.command("snapshot").description("Point-in-time database backup snapshot")
    .option("-m, --module <name>", "Specific module")
    .option("--role <role>", "Database connection role: migrator | runtime (default: migrator)")
    .option("-e, --env <environment>", "Target environment (production, development, local)")
    .action((opts, command: Command) => dbSnapshotCommand(mergeCommandOptions(opts, command)));

  db.command("history").description("Migration history timeline")
    .option("-m, --module <name>", "Specific module")
    .action((opts) => dbHistoryCommand(opts));

  db.command("generate-seed").description("Scaffold a registered IModuleDevDataSeeder class template (does not read current DB rows)")
    .argument("<module>", "Module name")
    .argument("<entity>", "Entity name")
    .option("--dry-run", "Preview files")
    .action((mod, entity, opts) => dbGenerateSeedCommand(mod, entity, opts));

  db.command("anonymize").description("[NOT YET IMPLEMENTED] Prints the anonymization strategy only -- does not modify the database")
    .option("-m, --module <name>", "Specific module")
    .option("--dry-run", "Preview changes")
    .action((opts) => dbAnonymizeCommand(opts));

  db.command("export").description("Export module schema as SQL (dotnet ef dbcontext script); --format json [default] is NOT YET IMPLEMENTED")
    .option("-m, --module <name>", "Specific module")
    .option("--format <format>", "Format: sql | json", "json")
    .option("-o, --output <path>", "Output directory")
    .option("-e, --env <environment>", "Target environment (production, development, local)")
    .action((opts) => dbExportCommand(opts));

  db.command("import").description("[NOT YET IMPLEMENTED] Validates that <file> exists -- does not parse or execute an import")
    .argument("<file>", "File to import")
    .option("-m, --module <name>", "Target module")
    .action((file, opts) => dbImportCommand(file, opts));

  // Top-level outbox command shortcut (scripe outbox ...)
  const topOutbox = program.command("outbox").description("Inspect and supervise per-module Outbox & Inbox event dispatch queues");
  topOutbox.command("status").description("Audit outbox queue status and schema topology across modules")
    .option("-m, --module <name>", "Specific module")
    .option("--all", "Audit all modules (default)")
    .option("--json", "Machine-readable JSON output")
    .option("-e, --env <environment>", "Target environment")
    .action((opts) => outboxStatusCommand(opts));
  topOutbox.command("replay").description("Reset dead-letter messages for automatic redelivery")
    .option("-m, --module <name>", "Specific module")
    .option("--all", "Replay across all modules")
    .option("--id <guid>", "Target specific message ID")
    .option("--dry-run", "Preview affected messages")
    .option("-e, --env <environment>", "Target environment")
    .action((opts) => outboxReplayCommand(opts));
  topOutbox.command("purge").description("Purge processed outbox and inbox records older than retention threshold (destructive)")
    .option("-m, --module <name>", "Specific module")
    .option("--all", "Purge across all modules")
    .option("--older-than <days>", "Retention days threshold (default: 7)", (v) => parseInt(v, 10))
    .option("--confirm", "Confirm destructive purge")
    .option("--dry-run", "Preview records that would be purged")
    .option("-e, --env <environment>", "Target environment")
    .action((opts, command: Command) => outboxPurgeCommand(mergeCommandOptions(opts, command)));
}
