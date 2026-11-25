/**
 * SCRIPE CLI -- Real Database Backup and Restore Operations
 *
 * Implements real physical dumps (pg_dump, sqlcmd) and restores across providers.
 */

import { execFileSync } from "child_process";
import { existsSync, mkdirSync, statSync } from "fs";
import { join, resolve } from "path";
import chalk from "chalk";
import * as print from "../utils/printer.js";
import { loadConfig } from "../config/scripe-config.js";
import {
  resolveDbTarget,
  findPgDump,
  findPgRestore,
  findPsql,
  findSqlcmd,
  getDefaultExtension,
  formatBytes,
} from "./db-backup-helpers.js";

export function escapeTSqlStringLiteral(value: string): string {
  return value.replace(/'/g, "''");
}

function escapeTSqlIdentifier(value: string): string {
  return value.replace(/\]/g, "]]");
}

export async function dbBackupCommand(opts: {
  module?: string;
  all?: boolean;
  output?: string;
  dryRun?: boolean;
  env?: string;
  format?: string;
  tables?: string;
}): Promise<void> {
  const config = loadConfig();
  const target = resolveDbTarget(opts.module, opts.env);
  const outDir = opts.output ? resolve(opts.output) : join(config.rootDir, "backups");
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-").substring(0, 19);
  const ext = getDefaultExtension(target.provider, opts.format);

  const isDeduplicated = target.isSingleDb && (opts.all || !opts.module);
  const baseName = isDeduplicated ? target.database : (opts.module || target.database);
  const backupFile = join(outDir, `${baseName}_${timestamp}${ext}`);

  if (opts.dryRun) {
    print.dryRunBanner();
    print.fileAction("CREATE", backupFile, `${target.provider.toUpperCase()} backup [${target.environment}]`);
    console.log(chalk.dim(`  Target Database: ${target.database} (${target.host}:${target.port})`));
    return;
  }

  print.header("Database Backup", `[${target.environment}]`);
  if (!existsSync(outDir)) mkdirSync(outDir, { recursive: true });

  console.log(` Backing up ${chalk.bold(target.database)} ${chalk.dim(`-> ${backupFile}`)}`);
  const startTime = Date.now();

  try {
    if (target.provider === "postgresql") {
      const pgDump = findPgDump();
      if (!pgDump) throw new Error("pg_dump not found. Ensure PostgreSQL tools are installed.");

      const args = ["-h", target.host, "-p", target.port, "-U", target.user, "-d", target.database, "-f", backupFile];
      if (opts.format === "custom" || ext === ".dump") args.push("-Fc");
      if (opts.tables) {
        for (const t of opts.tables.split(",")) args.push("-t", t.trim());
      }
      const env = { ...process.env, PGPASSWORD: target.password || "" };
      execFileSync(pgDump, args, { env, stdio: "pipe" });
    } else if (target.provider === "sqlserver") {
      const sqlcmd = findSqlcmd();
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
      execFileSync(sqlcmd, args, { env, stdio: "pipe" });
    } else {
      throw new Error(`Backup not implemented for provider: ${target.provider}`);
    }

    const stat = statSync(backupFile);
    const duration = ((Date.now() - startTime) / 1000).toFixed(1);
    print.statusLine(true, target.database, `${formatBytes(stat.size)} in ${duration}s`);
    print.done(`Backup created successfully: ${backupFile}`);
  } catch (err: any) {
    print.statusLine(false, target.database, err.message || "Failed");
    print.error(`Backup execution failed: ${err.message}`);
    process.exit(1);
  }
}

export async function dbRestoreCommand(
  file: string,
  opts: { module?: string; env?: string; confirm?: boolean; dryRun?: boolean }
): Promise<void> {
  const config = loadConfig();
  const candidates = [
    resolve(file),
    join(config.rootDir, file),
    join(config.rootDir, "backups", file),
  ];
  const filePath = candidates.find((p) => existsSync(p));
  if (!filePath) {
    print.error(`Backup file not found. Checked:\n  - ${candidates.join("\n  - ")}`);
    process.exit(1);
  }

  const target = resolveDbTarget(opts.module, opts.env);

  if (target.environment.toLowerCase().includes("production") && !opts.confirm) {
    print.error("Refusing to restore into Production environment without --confirm.");
    process.exit(1);
  }

  if (opts.dryRun) {
    print.dryRunBanner();
    console.log(chalk.yellow(`  Would restore: ${filePath}`));
    console.log(chalk.yellow(`  Into database: ${target.database} [${target.environment}]`));
    return;
  }

  print.header("Database Restore", `[${target.environment}]`);
  console.log(` Restoring ${chalk.bold(filePath)} ${chalk.dim(`-> ${target.database}`)}`);
  const startTime = Date.now();

  try {
    if (target.provider === "postgresql") {
      const isCustomDump = filePath.endsWith(".dump") || filePath.endsWith(".custom");
      if (isCustomDump) {
        const pgRestore = findPgRestore();
        if (!pgRestore) throw new Error("pg_restore not found.");
        const args = ["-h", target.host, "-p", target.port, "-U", target.user, "-d", target.database, "--clean", "--if-exists", filePath];
        execFileSync(pgRestore, args, { env: { ...process.env, PGPASSWORD: target.password || "" }, stdio: "pipe" });
      } else {
        const psql = findPsql();
        if (!psql) throw new Error("psql not found.");
        const args = ["-h", target.host, "-p", target.port, "-U", target.user, "-d", target.database, "-f", filePath];
        execFileSync(psql, args, { env: { ...process.env, PGPASSWORD: target.password || "" }, stdio: "pipe" });
      }
    } else if (target.provider === "sqlserver") {
      const sqlcmd = findSqlcmd();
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
      execFileSync(sqlcmd, args, { env, stdio: "pipe" });
    } else {
      throw new Error(`Restore not implemented for provider: ${target.provider}`);
    }

    const duration = ((Date.now() - startTime) / 1000).toFixed(1);
    print.done(`Restore completed in ${duration}s for database: ${target.database}`);
  } catch (err: any) {
    print.error(`Restore failed: ${err.message}`);
    process.exit(1);
  }
}
