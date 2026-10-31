/**
 * Database Query Helper for Cryptographic CLI Commands
 *
 * Connects to the active database (PostgreSQL / SQL Server) resolved from appsettings
 * to query real record counts, inspect encrypted sample values, and audit tenant keys.
 */

import { execFileSync } from "child_process";
import { existsSync } from "fs";
import { loadConfig } from "../config/scripe-config.js";
import { readMergedConfig } from "../utils/resolve-environment.js";

export interface DbRecordCountResult {
  success: boolean;
  count: number;
  error?: string;
  provider: string;
}

export interface DbSampleRecordsResult {
  success: boolean;
  records: string[];
  error?: string;
  provider: string;
}

export interface TenantKeyDbResult {
  success: boolean;
  found: boolean;
  activeVersion?: number;
  status?: string;
  lastRotatedAt?: string;
  error?: string;
}

function resolveDbConnection(envFlag?: string): {
  provider: string;
  connString: string;
} {
  const config = loadConfig();
  const appSettings = readMergedConfig(config.paths.backend.hostDir, envFlag);
  const db = appSettings?.Database || {};
  const isSingle = (db.Mode || "Single").toLowerCase() === "single";
  const cfDb = db.Modules?.CustomFields;

  const provider = (isSingle ? db.Provider : (cfDb?.Provider || db.Provider)) || "PostgreSql";
  const connString = (isSingle ? db.ConnectionString : (cfDb?.ConnectionString || db.ConnectionString)) || "";
  return { provider, connString };
}

function getPsqlPath(): string | null {
  const candidates = [
    "psql",
    "C:\\Program Files\\PostgreSQL\\18\\bin\\psql.exe",
    "C:\\Program Files\\PostgreSQL\\17\\bin\\psql.exe",
    "C:\\Program Files\\PostgreSQL\\16\\bin\\psql.exe",
  ];
  for (const p of candidates) {
    if (p === "psql") {
      try {
        execFileSync("psql", ["--version"], { stdio: "ignore" });
        return "psql";
      } catch {}
    } else if (existsSync(p)) {
      return p;
    }
  }
  return null;
}

function parsePgParams(connString: string) {
  const host = connString.match(/Host=([^;]+)/i)?.[1] || "localhost";
  const port = connString.match(/Port=([^;]+)/i)?.[1] || "5432";
  const database = connString.match(/Database=([^;]+)/i)?.[1] || "SCRIPE_SHARED";
  const user = connString.match(/(?:Username|User Id)=([^;]+)/i)?.[1] || "postgres";
  const password = connString.match(/Password=([^;]+)/i)?.[1] || "";
  return { host, port, database, user, password };
}

function executePgQuery(connString: string, sql: string): string {
  const psql = getPsqlPath();
  if (!psql) throw new Error("psql client not found on system.");
  const { host, port, database, user, password } = parsePgParams(connString);
  const env = { ...process.env, PGPASSWORD: password };
  return execFileSync(
    psql,
    ["-U", user, "-h", host, "-p", port, "-d", database, "-t", "-A", "-c", sql],
    { env, encoding: "utf-8", timeout: 8000 }
  ).trim();
}

function executeSqlserverQuery(connString: string, sql: string): string {
  const server = connString.match(/Server=([^;]+)/i)?.[1] || "localhost";
  const database = connString.match(/(?:Database|Initial Catalog)=([^;]+)/i)?.[1] || "SCRIPE_SHARED";
  const user = connString.match(/User Id=([^;]+)/i)?.[1];
  const password = connString.match(/Password=([^;]+)/i)?.[1];

  const args = ["-S", server, "-d", database, "-Q", sql, "-h", "-1", "-W"];
  if (user && password) {
    args.push("-U", user, "-P", password);
  } else {
    args.push("-E");
  }
  return execFileSync("sqlcmd", args, { encoding: "utf-8", timeout: 8000 }).trim();
}

function runDbQuery(connString: string, provider: string, sqlPg: string, sqlMs: string): string {
  if (provider.toLowerCase() === "postgresql") {
    return executePgQuery(connString, sqlPg);
  }
  return executeSqlserverQuery(connString, sqlMs);
}

function resolvePgTable(connString: string, candidates: string[]): string | null {
  for (const candidate of candidates) {
    try {
      const reg = executePgQuery(connString, `SELECT COALESCE(to_regclass('${candidate}')::text, '');`);
      if (reg && reg.trim().length > 0) {
        return candidate;
      }
    } catch {
      // ignore and try next candidate
    }
  }
  return null;
}

export async function getRealCustomFieldsCount(
  envFlag?: string,
  tenant?: string
): Promise<DbRecordCountResult> {
  try {
    const { provider, connString } = resolveDbConnection(envFlag);
    const filter = tenant ? `WHERE tenant_id = '${tenant}' OR tenant_code = '${tenant}'` : "";
    const filterMs = tenant ? `WHERE [TenantId] = '${tenant}'` : "";

    if (provider.toLowerCase() === "postgresql") {
      const table = resolvePgTable(connString, [
        "custom_fields.custom_field_values",
        "customfields.custom_field_values",
        "public.custom_field_values",
      ]);
      if (!table) {
        return { success: true, count: 0, provider };
      }
      const raw = executePgQuery(connString, `SELECT COUNT(*) FROM ${table} ${filter};`);
      const count = parseInt(raw, 10);
      return { success: true, count: isNaN(count) ? 0 : count, provider };
    }

    const sqlMs = `SELECT COUNT(*) FROM [custom_fields].[CustomFieldValues] ${filterMs};`;
    const raw = executeSqlserverQuery(connString, sqlMs);
    const count = parseInt(raw, 10);
    return { success: true, count: isNaN(count) ? 0 : count, provider };
  } catch (err: any) {
    return { success: false, count: 0, error: err.message, provider: "Unknown" };
  }
}

export async function getRealEncryptedSamples(
  sampleSize: number,
  envFlag?: string,
  tenant?: string
): Promise<DbSampleRecordsResult> {
  try {
    const { provider, connString } = resolveDbConnection(envFlag);
    const tenantFilter = tenant ? `AND tenant_id = '${tenant}'` : "";
    const tenantFilterMs = tenant ? `AND [TenantId] = '${tenant}'` : "";

    if (provider.toLowerCase() === "postgresql") {
      const table = resolvePgTable(connString, [
        "custom_fields.custom_field_values",
        "customfields.custom_field_values",
        "public.custom_field_values",
      ]);
      if (!table) {
        return { success: true, records: [], provider };
      }
      const raw = executePgQuery(
        connString,
        `SELECT value_text FROM ${table} WHERE value_text LIKE 'AgAA%' ${tenantFilter} LIMIT ${sampleSize};`
      );
      const lines = raw ? raw.split("\n").map((l) => l.trim()).filter(Boolean) : [];
      return { success: true, records: lines, provider };
    }

    const sqlMs = `SELECT TOP (${sampleSize}) [ValueText] FROM [custom_fields].[CustomFieldValues] WHERE [ValueText] LIKE 'AgAA%' ${tenantFilterMs};`;
    const raw = executeSqlserverQuery(connString, sqlMs);
    const lines = raw ? raw.split("\n").map((l) => l.trim()).filter(Boolean) : [];
    return { success: true, records: lines, provider };
  } catch (err: any) {
    return { success: false, records: [], error: err.message, provider: "Unknown" };
  }
}

export async function getRealTenantKey(
  tenant: string,
  envFlag?: string
): Promise<TenantKeyDbResult> {
  try {
    const { provider, connString } = resolveDbConnection(envFlag);
    if (provider.toLowerCase() === "postgresql") {
      const table = resolvePgTable(connString, [
        "custom_fields.custom_field_tenant_encryption_keys",
        "customfields.custom_field_tenant_encryption_keys",
        "public.custom_field_tenant_encryption_keys",
      ]);
      if (!table) return { success: true, found: false };
      const sqlPg = `SELECT active_version, status, last_rotated_at FROM ${table} WHERE tenant_code = '${tenant}' OR tenant_id::text = '${tenant}' ORDER BY active_version DESC LIMIT 1;`;
      const raw = executePgQuery(connString, sqlPg);
      if (!raw) return { success: true, found: false };
      const parts = raw.split("|").map((p) => p.trim());
      const activeVersion = parseInt(parts[0], 10);
      return {
        success: true,
        found: true,
        activeVersion: isNaN(activeVersion) ? 1 : activeVersion,
        status: parts[1] === "1" ? "Active" : "Retained",
        lastRotatedAt: parts[2] || undefined,
      };
    }

    const sqlMs = `SELECT TOP (1) [ActiveVersion], [Status], [LastRotatedAt] FROM [custom_fields].[CustomFieldTenantEncryptionKeys] WHERE [TenantCode] = '${tenant}' OR [TenantId] = '${tenant}' ORDER BY [ActiveVersion] DESC;`;
    const raw = executeSqlserverQuery(connString, sqlMs);
    if (!raw) return { success: true, found: false };

    const parts = raw.split("|").map((p) => p.trim());
    const activeVersion = parseInt(parts[0], 10);
    return {
      success: true,
      found: true,
      activeVersion: isNaN(activeVersion) ? 1 : activeVersion,
      status: parts[1] === "1" ? "Active" : "Retained",
      lastRotatedAt: parts[2] || undefined,
    };
  } catch (err: any) {
    return { success: false, found: false, error: err.message };
  }
}
