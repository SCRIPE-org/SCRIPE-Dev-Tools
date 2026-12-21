/**
 * SCRIPE CLI -- Database Backup & Restore Helpers
 *
 * Provider binary discovery, connection string parsing, and format resolution.
 */

import { execFileSync } from "child_process";
import { existsSync } from "fs";
import { join } from "path";
import { loadConfig } from "../config/scripe-config.js";
import { readMergedConfig, resolveEnvironment } from "../utils/resolve-environment.js";

export type DbConnectionRole = "migrator" | "runtime";

export interface ResolveDbTargetOptions {
  preferMigrator?: boolean;
  role?: DbConnectionRole;
}

export interface ResolvedDbTarget {
  provider: "postgresql" | "sqlserver" | "oracle";
  isSingleDb: boolean;
  connString: string;
  connectionSource: "migration" | "runtime";
  host: string;
  port: string;
  database: string;
  user: string;
  password?: string;
  environment: string;
}

export function resolveDbTarget(
  moduleName?: string,
  envFlag?: string,
  opts?: ResolveDbTargetOptions
): ResolvedDbTarget {
  const config = loadConfig();
  const resolvedEnv = resolveEnvironment(envFlag);
  const appSettings = readMergedConfig(config.paths.backend.hostDir, envFlag);
  const db = appSettings?.Database || {};
  const isSingle = (db.Mode || "Single").toLowerCase() === "single";

  const moduleDb = !isSingle && moduleName ? db.Modules?.[moduleName] : null;
  const rawProvider = (moduleDb?.Provider || db.Provider || "PostgreSql").toLowerCase();

  const preferMigrator =
    opts?.role === "runtime"
      ? false
      : opts?.role === "migrator"
      ? true
      : (opts?.preferMigrator ?? false);

  const moduleMigrationEnv =
    !isSingle && moduleName
      ? process.env[`Database__Modules__${moduleName}__MigrationConnectionString`]?.trim()
      : undefined;
  const globalMigrationEnv =
    process.env.Database__MigrationConnectionString?.trim() ||
    process.env.SCRIPE_DB_MIGRATION_CONNECTION_STRING?.trim();
  const moduleMigrationCfg =
    typeof moduleDb?.MigrationConnectionString === "string"
      ? moduleDb.MigrationConnectionString.trim()
      : undefined;
  const globalMigrationCfg =
    typeof db.MigrationConnectionString === "string"
      ? db.MigrationConnectionString.trim()
      : undefined;

  const moduleRuntimeConn =
    typeof moduleDb?.ConnectionString === "string" ? moduleDb.ConnectionString.trim() : "";
  const hasIsolatedModuleDb = !isSingle && moduleRuntimeConn.length > 0;
  const migrationConnString = hasIsolatedModuleDb
    ? moduleMigrationEnv || moduleMigrationCfg || ""
    : moduleMigrationEnv || moduleMigrationCfg || globalMigrationEnv || globalMigrationCfg || "";
  const runtimeConnString = moduleRuntimeConn || db.ConnectionString || "";
  const useMigration = preferMigrator && migrationConnString.length > 0;
  const connString = useMigration ? migrationConnString : runtimeConnString;
  const connectionSource: "migration" | "runtime" = useMigration ? "migration" : "runtime";

  const provider = rawProvider.includes("sqlserver") || rawProvider.includes("mssql")
    ? "sqlserver"
    : rawProvider.includes("oracle")
    ? "oracle"
    : "postgresql";

  let host = "localhost";
  let port = provider === "sqlserver" ? "1433" : "5432";
  let database = "SCRIPE_SHARED";
  let user = provider === "sqlserver" ? "sa" : "postgres";
  let password = "";

  if (provider === "postgresql") {
    host = connString.match(/(?:Host|Server)=([^;]+)/i)?.[1] || "localhost";
    port = connString.match(/Port=([^;]+)/i)?.[1] || "5432";
    database = connString.match(/Database=([^;]+)/i)?.[1] || "SCRIPE_SHARED";
    user = connString.match(/(?:Username|User\s*Id|User)=([^;]+)/i)?.[1] || "postgres";
    password = connString.match(/Password=([^;]+)/i)?.[1] || "";
  } else if (provider === "sqlserver") {
    const srv = connString.match(/Server=([^;]+)/i)?.[1] || "localhost";
    const parts = srv.split(",");
    host = parts[0];
    port = parts[1] || "1433";
    database = connString.match(/(?:Database|Initial Catalog)=([^;]+)/i)?.[1] || "SCRIPE_SHARED";
    user = connString.match(/User Id=([^;]+)/i)?.[1] || "sa";
    password = connString.match(/Password=([^;]+)/i)?.[1] || "";
  }

  return {
    provider,
    isSingleDb: isSingle,
    connString,
    connectionSource,
    host,
    port,
    database,
    user,
    password,
    environment: resolvedEnv.label,
  };
}

export function findExecutable(names: string[], extraPaths: string[]): string | null {
  for (const name of names) {
    try {
      execFileSync(name, ["--version"], { stdio: "ignore" });
      return name;
    } catch {}
  }
  for (const p of extraPaths) {
    if (existsSync(p)) return p;
  }
  return null;
}

export function findPgDump(): string | null {
  return findExecutable(["pg_dump"], [
    "C:\\Program Files\\PostgreSQL\\18\\bin\\pg_dump.exe",
    "C:\\Program Files\\PostgreSQL\\17\\bin\\pg_dump.exe",
    "C:\\Program Files\\PostgreSQL\\16\\bin\\pg_dump.exe",
    "C:\\Program Files\\PostgreSQL\\15\\bin\\pg_dump.exe",
    "/usr/bin/pg_dump",
    "/usr/local/bin/pg_dump",
  ]);
}

export function findPgRestore(): string | null {
  return findExecutable(["pg_restore"], [
    "C:\\Program Files\\PostgreSQL\\18\\bin\\pg_restore.exe",
    "C:\\Program Files\\PostgreSQL\\17\\bin\\pg_restore.exe",
    "C:\\Program Files\\PostgreSQL\\16\\bin\\pg_restore.exe",
    "C:\\Program Files\\PostgreSQL\\15\\bin\\pg_restore.exe",
    "/usr/bin/pg_restore",
    "/usr/local/bin/pg_restore",
  ]);
}

export function findPsql(): string | null {
  return findExecutable(["psql"], [
    "C:\\Program Files\\PostgreSQL\\18\\bin\\psql.exe",
    "C:\\Program Files\\PostgreSQL\\17\\bin\\psql.exe",
    "C:\\Program Files\\PostgreSQL\\16\\bin\\psql.exe",
    "C:\\Program Files\\PostgreSQL\\15\\bin\\psql.exe",
    "/usr/bin/psql",
    "/usr/local/bin/psql",
  ]);
}

export function findSqlcmd(): string | null {
  return findExecutable(["sqlcmd"], [
    "C:\\Program Files\\Microsoft SQL Server\\Client SDK\\ODBC\\170\\Tools\\Binn\\SQLCMD.EXE",
    "C:\\Program Files\\Microsoft SQL Server\\Client SDK\\ODBC\\180\\Tools\\Binn\\SQLCMD.EXE",
    "C:\\Program Files\\Microsoft SQL Server\\Client SDK\\ODBC\\190\\Tools\\Binn\\SQLCMD.EXE",
  ]);
}

export function getDefaultExtension(provider: string, format?: string): string {
  if (format) {
    const f = format.toLowerCase();
    if (f === "bak") return ".bak";
    if (f === "custom" || f === "dump") return ".dump";
    if (f === "dmp") return ".dmp";
    return ".sql";
  }
  if (provider === "sqlserver") return ".bak";
  if (provider === "oracle") return ".dmp";
  return ".sql";
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
