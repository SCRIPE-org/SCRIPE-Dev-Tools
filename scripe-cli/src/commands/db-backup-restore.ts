/**
 * SCRIPE CLI -- Real Database Backup and Restore Operations
 *
 * Implements real physical dumps (pg_dump, sqlcmd) and restores across providers.
 */

import { execFileSync } from "child_process";
import { existsSync, mkdirSync, statSync, unlinkSync } from "fs";
import { join, resolve } from "path";
import chalk from "chalk";
import * as print from "../utils/printer.js";
import { loadConfig } from "../config/scripe-config.js";
import {
  resolveDbTarget,
  type DbConnectionRole,
  type ResolvedDbTarget,
  findPgDump,
  findPgRestore,
  findPsql,
  findSqlcmd,
  getDefaultExtension,
  formatBytes,
} from "./db-backup-helpers.js";

export interface DbBackupOptions {
  module?: string;
  all?: boolean;
  output?: string;
  dryRun?: boolean;
  env?: string;
  format?: string;
  tables?: string;
  role?: DbConnectionRole;
}

export interface DbRestoreOptions {
  module?: string;
  env?: string;
  confirm?: boolean;
  dryRun?: boolean;
  role?: DbConnectionRole;
}

export interface DbBackupDeps {
  resolveDbTarget?: typeof resolveDbTarget;
  findPgDump?: typeof findPgDump;
  findSqlcmd?: typeof findSqlcmd;
  execFileSync?: typeof execFileSync;
  loadConfig?: typeof loadConfig;
}

export interface DbRestoreDeps {
  resolveDbTarget?: typeof resolveDbTarget;
  findPgRestore?: typeof findPgRestore;
  findPsql?: typeof findPsql;
  findSqlcmd?: typeof findSqlcmd;
  execFileSync?: typeof execFileSync;
  loadConfig?: typeof loadConfig;
}

export interface DbBackupResult {
  backupFile: string;
  sizeBytes: number;
  durationSeconds: number;
  target: ResolvedDbTarget;
}

export interface DbRestoreResult {
  filePath: string;
  durationSeconds: number;
  target: ResolvedDbTarget;
}

export function escapeTSqlStringLiteral(value: string): string {
  return value.replace(/'/g, "''");
}

function escapeTSqlIdentifier(value: string): string {
  return value.replace(/\]/g, "]]");
}

function assertValidDbRole(role: unknown): asserts role is DbConnectionRole | undefined {
  if (role === undefined || role === "migrator" || role === "runtime") return;
  throw new Error(`Invalid --role value "${String(role)}". Allowed values: migrator, runtime.`);
}

export function extractExecErrorDetail(err: any): string {
  const stderr =
    err?.stderr !== undefined && err?.stderr !== null
      ? Buffer.isBuffer(err.stderr)
        ? err.stderr.toString("utf-8").trim()
        : String(err.stderr).trim()
      : "";
  if (stderr) return stderr;

  const stdout =
    err?.stdout !== undefined && err?.stdout !== null
      ? Buffer.isBuffer(err.stdout)
        ? err.stdout.toString("utf-8").trim()
        : String(err.stdout).trim()
      : "";
  if (stdout) return stdout;

  return err?.message ? String(err.message) : "Failed";
}

function removeEmptyFileIfExists(filePath: string): void {
  try {
    if (existsSync(filePath) && statSync(filePath).size === 0) {
      unlinkSync(filePath);
    }
  } catch {
    // Best-effort cleanup of empty partial dump files.
  }
}

export async function executeDbBackup(
  opts: DbBackupOptions,
  deps?: DbBackupDeps
): Promise<DbBackupResult> {
  assertValidDbRole(opts.role);
  const config = (deps?.loadConfig ?? loadConfig)();
  const target = (deps?.resolveDbTarget ?? resolveDbTarget)(opts.module, opts.env, {
    preferMigrator: opts.role !== "runtime",
    role: opts.role,
  });
  const outDir = opts.output ? resolve(opts.output) : join(config.rootDir, "backups");
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-").substring(0, 19);
  const ext = getDefaultExtension(target.provider, opts.format);

  const isDeduplicated = target.isSingleDb && (opts.all || !opts.module);
  const baseName = isDeduplicated ? target.database : (opts.module || target.database);
  const backupFile = join(outDir, `${baseName}_${timestamp}${ext}`);

  if (opts.dryRun) {
    print.dryRunBanner();
    print.fileAction("CREATE", backupFile, `${target.provider.toUpperCase()} backup [${target.environment}]`);
    console.log(chalk.dim(`  Target Database: ${target.database} (${target.host}:${target.port}) [${target.connectionSource}]`));
    return { backupFile, sizeBytes: 0, durationSeconds: 0, target };
  }

  print.header("Database Backup", `[${target.environment}]`);
  if (target.provider === "postgresql" && target.connectionSource === "runtime") {
    print.warn(
      "Using runtime DB connection for PostgreSQL backup. RLS runtime roles (e.g. scripe_app) may fail on __EFMigrationsHistory or emit RLS-filtered dumps. Configure Database:MigrationConnectionString or pass --role migrator."
    );
  }
  if (!existsSync(outDir)) mkdirSync(outDir, { recursive: true });

  console.log(` Backing up ${chalk.bold(target.database)} ${chalk.dim(`-> ${backupFile}`)}`);
  const startTime = Date.now();
  const runExecFileSync = deps?.execFileSync ?? execFileSync;

  try {
    if (target.provider === "postgresql") {
      const pgDump = (deps?.findPgDump ?? findPgDump)();
      if (!pgDump) throw new Error("pg_dump not found. Ensure PostgreSQL tools are installed.");

      const args = ["-h", target.host, "-p", target.port, "-U", target.user, "-d", target.database, "-f", backupFile];
      if (opts.format === "custom" || ext === ".dump") args.push("-Fc");
      if (opts.tables) {
        for (const t of opts.tables.split(",")) args.push("-t", t.trim());
      }
      const env = { ...process.env, PGPASSWORD: target.password || "" };
      runExecFileSync(pgDump, args, { env, stdio: "pipe" });
    } else if (target.provider === "sqlserver") {
      const sqlcmd = (deps?.findSqlcmd ?? findSqlcmd)();
      if (!sqlcmd) throw new Error("sqlcmd not found. Ensure Microsoft SQL Server CLI is installed.");

      const safeDb = escapeTSqlIdentifier(target.database);
      const safeBackupFile = escapeTSqlStringLiteral(backupFile);
      const sql = `BACKUP DATABASE [${safeDb}] TO DISK='${safeBackupFile}' WITH INIT, STATS = 10;`;
      const args = ["-S", `${target.host},${target.port}`, "-d", target.database, "-Q", sql];
      const env: NodeJS.ProcessEnv = { ...process.env };
      if (target.user) {
        args.push("-U", target.user);
        if (target.password) env.SQLCMDPASSWORD = target.password;
      }
      runExecFileSync(sqlcmd, args, { env, stdio: "pipe" });
    } else {
      throw new Error(`Backup not implemented for provider: ${target.provider}`);
    }

    if (!existsSync(backupFile)) {
      throw new Error(`Backup command finished without creating file: ${backupFile}`);
    }
    const stat = statSync(backupFile);
    if (stat.size === 0) {
      removeEmptyFileIfExists(backupFile);
      throw new Error(`Backup produced an empty (0-byte) file and was removed: ${backupFile}`);
    }

    const durationSeconds = (Date.now() - startTime) / 1000;
    print.statusLine(true, target.database, `${formatBytes(stat.size)} in ${durationSeconds.toFixed(1)}s`);
    print.done(`Backup created successfully: ${backupFile}`);
    return { backupFile, sizeBytes: stat.size, durationSeconds, target };
  } catch (err: any) {
    removeEmptyFileIfExists(backupFile);
    const detail = extractExecErrorDetail(err);
    print.statusLine(false, target.database, detail);
    throw new Error(detail);
  }
}

export async function dbBackupCommand(opts: DbBackupOptions): Promise<void> {
  try {
    await executeDbBackup(opts);
  } catch (err: any) {
    print.error(`Backup execution failed: ${err.message}`);
    process.exit(1);
  }
}

export async function executeDbRestore(
  file: string,
  opts: DbRestoreOptions,
  deps?: DbRestoreDeps
): Promise<DbRestoreResult> {
  assertValidDbRole(opts.role);
  const config = (deps?.loadConfig ?? loadConfig)();
  const candidates = [
    resolve(file),
    join(config.rootDir, file),
    join(config.rootDir, "backups", file),
  ];
  const filePath = candidates.find((p) => existsSync(p));
  if (!filePath) {
    throw new Error(`Backup file not found. Checked:\n  - ${candidates.join("\n  - ")}`);
  }

  const target = (deps?.resolveDbTarget ?? resolveDbTarget)(opts.module, opts.env, {
    preferMigrator: opts.role !== "runtime",
    role: opts.role,
  });

  if (target.environment.toLowerCase().includes("production") && !opts.confirm) {
    throw new Error("Refusing to restore into Production environment without --confirm.");
  }

  if (opts.dryRun) {
    print.dryRunBanner();
    console.log(chalk.yellow(`  Would restore: ${filePath}`));
    console.log(chalk.yellow(`  Into database: ${target.database} [${target.environment}] [${target.connectionSource}]`));
    return { filePath, durationSeconds: 0, target };
  }

  print.header("Database Restore", `[${target.environment}]`);
  if (target.provider === "postgresql" && target.connectionSource === "runtime") {
    print.warn(
      "Using runtime DB connection for PostgreSQL restore. RLS runtime roles (e.g. scripe_app) may lack DDL/restore privileges. Configure Database:MigrationConnectionString or pass --role migrator."
    );
  }
  console.log(` Restoring ${chalk.bold(filePath)} ${chalk.dim(`-> ${target.database}`)}`);
  const startTime = Date.now();
  const runExecFileSync = deps?.execFileSync ?? execFileSync;

  try {
    if (target.provider === "postgresql") {
      const isCustomDump = filePath.endsWith(".dump") || filePath.endsWith(".custom");
      if (isCustomDump) {
        const pgRestore = (deps?.findPgRestore ?? findPgRestore)();
        if (!pgRestore) throw new Error("pg_restore not found.");
        const args = ["-h", target.host, "-p", target.port, "-U", target.user, "-d", target.database, "--clean", "--if-exists", filePath];
        runExecFileSync(pgRestore, args, { env: { ...process.env, PGPASSWORD: target.password || "" }, stdio: "pipe" });
      } else {
        const psql = (deps?.findPsql ?? findPsql)();
        if (!psql) throw new Error("psql not found.");
        const args = ["-h", target.host, "-p", target.port, "-U", target.user, "-d", target.database, "-v", "ON_ERROR_STOP=1", "-f", filePath];
        runExecFileSync(psql, args, { env: { ...process.env, PGPASSWORD: target.password || "" }, stdio: "pipe" });
      }
    } else if (target.provider === "sqlserver") {
      const sqlcmd = (deps?.findSqlcmd ?? findSqlcmd)();
      if (!sqlcmd) throw new Error("sqlcmd not found.");
      const safeDb = escapeTSqlIdentifier(target.database);
      const safeFilePath = escapeTSqlStringLiteral(filePath);
      const sql = `ALTER DATABASE [${safeDb}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; RESTORE DATABASE [${safeDb}] FROM DISK='${safeFilePath}' WITH REPLACE; ALTER DATABASE [${safeDb}] SET MULTI_USER;`;
      const args = ["-S", `${target.host},${target.port}`, "-Q", sql];
      const env: NodeJS.ProcessEnv = { ...process.env };
      if (target.user) {
        args.push("-U", target.user);
        if (target.password) env.SQLCMDPASSWORD = target.password;
      }
      runExecFileSync(sqlcmd, args, { env, stdio: "pipe" });
    } else {
      throw new Error(`Restore not implemented for provider: ${target.provider}`);
    }

    const durationSeconds = (Date.now() - startTime) / 1000;
    print.done(`Restore completed in ${durationSeconds.toFixed(1)}s for database: ${target.database}`);
    return { filePath, durationSeconds, target };
  } catch (err: any) {
    throw new Error(extractExecErrorDetail(err));
  }
}

export async function dbRestoreCommand(
  file: string,
  opts: DbRestoreOptions
): Promise<void> {
  try {
    await executeDbRestore(file, opts);
  } catch (err: any) {
    print.error(`Restore failed: ${err.message}`);
    process.exit(1);
  }
}
