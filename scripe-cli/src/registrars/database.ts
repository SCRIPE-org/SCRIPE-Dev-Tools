// ─── Database Command Registrar ──────────────────────────────────
// Registers: db add-migration, db update, db remove-migration, db seed,
//            db reset, db status, db backup, db compare, db snapshot,
//            db history, db generate-seed, db anonymize, db export, db import

import type { Command } from "commander";
import { dbAddMigrationCommand, dbUpdateCommand, dbRemoveMigrationCommand, dbUpdateAllCommand } from "../commands/db.js";
import { dbSeedCommand, dbResetCommand, dbStatusCommand } from "../commands/db-lifecycle.js";
import { dbBackupCommand, dbRestoreCommand } from "../commands/db-backup-restore.js";
import { dbListBackupsCommand, dbPruneBackupsCommand } from "../commands/db-backup-manage.js";
import { dbCompareCommand, dbSnapshotCommand, dbHistoryCommand, dbGenerateSeedCommand, dbAnonymizeCommand, dbExportCommand, dbImportCommand } from "../commands/db-extended.js";

export function registerDatabaseCommands(program: Command): void {
  const db = program.command("db").description("Manage multi-database EF Core migrations");

  db.command("add-migration")
    .description("Add a new migration (all providers by default, or a specific one with -p)")
    .argument("<name>", "Migration name")
    .requiredOption("-m, --module <module>", "Target backend module name")
    .option("-p, --provider <provider>", "Specific provider (SqlServer, Oracle, PostgreSql)")
    .option("-e, --env <environment>", "Target environment (production, development, local)")
    .action(async (name: string, opts: Record<string, unknown>) => {
      await dbAddMigrationCommand(name, opts.module as string, opts.provider as string | undefined, opts.env as string | undefined);
    });

  db.command("remove-migration")
    .description("Remove the last migration (all providers by default, or a specific one with -p)")
    .requiredOption("-m, --module <module>", "Target backend module name")
    .option("-p, --provider <provider>", "Specific provider (SqlServer, Oracle, PostgreSql)")
    .option("-e, --env <environment>", "Target environment (production, development, local)")
    .action(async (opts: Record<string, unknown>) => {
      await dbRemoveMigrationCommand(opts.module as string, opts.provider as string | undefined, opts.env as string | undefined);
    });

  db.command("update")
    .description("Update the database to the latest migration or a specific one")
    .option("-m, --module <module>", "Target backend module name")
    .option("--all", "Update all modules at once")
    .option("-p, --provider <provider>", "Specific provider (SqlServer, Oracle, PostgreSql)")
    .option("-e, --env <environment>", "Target environment (production, development, local)")
    .option("--confirm", "Required when targeting the Production environment")
    .argument("[migration]", "Target migration name (optional)")
    .action(async (migration: string | undefined, opts: Record<string, unknown>) => {
      if (!opts.module && !opts.all) { console.error("Error: Either -m/--module or --all must be specified."); process.exit(1); }
      if (opts.module && opts.all) { console.error("Error: Cannot use both -m/--module and --all."); process.exit(1); }
      if (opts.all) { await dbUpdateAllCommand(opts.provider as string | undefined, opts.env as string | undefined, opts.confirm as boolean | undefined); }
      else { await dbUpdateCommand(opts.module as string, opts.provider as string | undefined, migration, opts.env as string | undefined, opts.confirm as boolean | undefined); }
    });

  db.command("seed").description("Run database seeders")
    .option("-m, --module <name>", "Module-specific seeders only")
    .option("--dev", "Include DevSeeder (fake test data)")
    .option("--reset", "Truncate tables first, then seed")
    .option("--dry-run", "Preview which seeders would run")
    .option("-e, --env <environment>", "Target environment (production, development, local)")
    .action((opts) => dbSeedCommand(opts));

  db.command("reseed").description("Reseed database (truncate tables first, then seed)")
    .option("-m, --module <name>", "Module-specific seeders only")
    .option("--dev", "Include DevSeeder (fake test data)")
    .option("--dry-run", "Preview which seeders would run")
    .option("-e, --env <environment>", "Target environment (production, development, local)")
    .action((opts) => dbSeedCommand({ ...opts, reset: true }));

  db.command("reset").description("Drop + recreate + migrate + seed (destructive)")
    .option("-m, --module <name>", "Single module")
    .option("--all", "All modules")
    .option("--confirm", "Skip confirmation prompt")
    .option("--dry-run", "Preview steps")
    .option("-e, --env <environment>", "Target environment (production, development, local)")
    .action((opts) => dbResetCommand(opts));

  db.command("status").description("Show migration status per module")
    .option("-m, --module <name>", "Single module")
    .option("--all", "All modules")
    .option("--json", "JSON output")
    .option("-e, --env <environment>", "Target environment (production, development, local)")
    .action((opts) => dbStatusCommand(opts));

  db.command("backup").description("Backup database (real physical dump via pg_dump / sqlcmd)")
    .option("-m, --module <name>", "Single module")
    .option("--all", "All modules (or shared DB in Single Mode)")
    .option("-o, --output <dir>", "Output directory")
    .option("--format <format>", "Backup format (sql, bak, custom)")
    .option("--tables <tables>", "Comma-separated list of tables to backup")
    .option("--dry-run", "Preview backup command")
    .option("-e, --env <environment>", "Target environment (production, development, local)")
    .action((opts) => dbBackupCommand(opts));

  db.command("restore").description("Restore database from a physical backup file (.sql, .bak, .dump)")
    .argument("<file>", "Backup file to restore")
    .option("-m, --module <name>", "Target module (for multi-db mode)")
    .option("-e, --env <environment>", "Target environment (production, development, local)")
    .option("--confirm", "Skip safety prompt (required for Production)")
    .option("--dry-run", "Preview restore command")
    .action((file, opts) => dbRestoreCommand(file, opts));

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
    .action((opts) => dbPruneBackupsCommand(opts));

  db.command("snapshot").description("Point-in-time database backup snapshot")
    .option("-m, --module <name>", "Specific module")
    .option("-e, --env <environment>", "Target environment (production, development, local)")
    .action((opts) => dbSnapshotCommand(opts));

  db.command("history").description("Migration history timeline")
    .option("-m, --module <name>", "Specific module")
    .action((opts) => dbHistoryCommand(opts));

  db.command("generate-seed").description("Scaffold an empty seeder class template (does not read current DB rows)")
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
}
