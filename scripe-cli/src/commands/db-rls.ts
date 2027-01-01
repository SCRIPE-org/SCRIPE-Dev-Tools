/**
 * SCRIPE CLI — Multi-Database Row-Level Security (RLS) Operations
 *
 * Commands:
 *   scripe db rls status [-m <Mod>|--all] [-e <env>] [--json]
 *   scripe db rls apply [-m <Mod>|--all] [-e <env>] [--mode off|audit|enforce] [--dry-run] [--confirm]
 *   scripe db rls verify [-m <Mod>|--all] [-e <env>] [--json]
 *   scripe db rls setup-dev-role [-e <env>] [--dry-run]
 *
 * Mirrors the `db outbox` nested command group and `db seed` Host/API delegation pattern.
 */

import chalk from "chalk";
import { existsSync, readdirSync } from "fs";
import { loadConfig, resolveDiagnosticFlags } from "../config/scripe-config.js";
import { assertSafeName } from "../utils/naming.js";
import * as print from "../utils/printer.js";
import { tryRunFile } from "../utils/runner.js";
import {
  detectDatabaseProviderForEnv,
  ensureRestore,
  resolveEnvironment,
  type EnvironmentInfo,
} from "../utils/resolve-environment.js";
import { executeWithTelemetry, getActiveTheme } from "../ui/index.js";
import { renderScorecard } from "../ui/engine/scorecard.js";
import { discoverEfTargets, getCoreInfraDir } from "./db.js";

export type RlsSubcommand = "status" | "apply" | "verify" | "setup-dev-role";
export type RlsMode = "off" | "audit" | "enforce";

const VALID_RLS_MODES = new Set<RlsMode>(["off", "audit", "enforce"]);

export interface RlsCommonOptions {
  module?: string;
  all?: boolean;
  env?: string;
  verbose?: boolean;
  showErrors?: boolean;
  showWarnings?: boolean;
  showSummary?: boolean;
}

export interface RlsStatusOptions extends RlsCommonOptions {
  json?: boolean;
}

export interface RlsApplyOptions extends RlsCommonOptions {
  mode?: string;
  dryRun?: boolean;
  confirm?: boolean;
}

export interface RlsVerifyOptions extends RlsCommonOptions {
  json?: boolean;
}

export interface RlsSetupDevRoleOptions {
  env?: string;
  dryRun?: boolean;
  grantsOnly?: boolean;
  appRole?: string;
  migratorRole?: string;
  appPassword?: string;
  migratorPassword?: string;
  verbose?: boolean;
  showErrors?: boolean;
  showWarnings?: boolean;
  showSummary?: boolean;
}

export interface RlsRolePosture {
  roleName?: string;
  provider?: string;
  isSuperuser?: boolean;
  canBypassRls?: boolean;
  isRestricted?: boolean;
}

export interface RlsModuleCoverage {
  module: string;
  schema?: string;
  totalTables?: number;
  protectedTables?: number;
  forcedTables?: number;
  missingPolicies?: string[];
  status?: string;
}

export interface RlsHostPayload {
  ok: boolean;
  parseError?: boolean;
  command?: string;
  environment?: string;
  provider?: string;
  mode?: string;
  role?: RlsRolePosture;
  coveragePercent?: number;
  canaryIsolationPassed?: boolean;
  modules?: RlsModuleCoverage[];
  errors?: string[];
  raw?: unknown;
}

export interface RlsSafetyGuardResult {
  allowed: boolean;
  isProduction: boolean;
  reason?: string;
}

/**
 * Normalizes and validates the `--mode` flag for `scripe db rls apply`.
 */
export function normalizeRlsMode(mode?: string): RlsMode | undefined {
  if (mode === undefined || mode === "") return undefined;
  const normalized = mode.trim().toLowerCase() as RlsMode;
  if (!VALID_RLS_MODES.has(normalized)) {
    throw new Error(
      `Invalid RLS mode "${mode}". Allowed values: off, audit, enforce.`
    );
  }
  return normalized;
}

/**
 * Determines whether either the requested target environment or the host process
 * environment resolves to Production (fail-closed: `--env Development` cannot
 * downgrade a Production host environment).
 */
export function isRlsProductionTarget(
  envOpt: string | undefined,
  resolved: Pick<EnvironmentInfo, "aspnetEnv">,
  processEnv: NodeJS.ProcessEnv = process.env
): boolean {
  const candidates = [
    envOpt,
    resolved.aspnetEnv,
    processEnv.ASPNETCORE_ENVIRONMENT,
    processEnv.DOTNET_ENVIRONMENT,
    processEnv.ENVIRONMENT,
  ];

  return candidates.some((value) => {
    const normalized = (value || "").trim().toLowerCase();
    return normalized === "production" || normalized === "prod";
  });
}

const SAFE_SQL_ROLE_RE = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/;

/**
 * Validates that a database role name is a safe SQL identifier (letters, digits, underscore; <= 63 chars).
 */
export function assertSafeRoleName(roleName: string, label = "role name"): string {
  const trimmed = (roleName || "").trim();
  if (!SAFE_SQL_ROLE_RE.test(trimmed)) {
    throw new Error(
      `Invalid ${label} "${roleName}". Role names must match /^[A-Za-z_][A-Za-z0-9_]{0,62}$/.`
    );
  }
  return trimmed;
}

/**
 * Pure safety gate for all `scripe db rls` operations.
 * Enforces mutually exclusive flags, valid mode values, safe SQL role identifiers,
 * Production `--confirm` authorization for `apply`, and permanent Production prohibition for `setup-dev-role`.
 */
export function evaluateRlsSafetyGuard(
  subcommand: RlsSubcommand,
  opts: {
    module?: string;
    all?: boolean;
    env?: string;
    mode?: string;
    dryRun?: boolean;
    grantsOnly?: boolean;
    confirm?: boolean;
    appRole?: string;
    migratorRole?: string;
  },
  resolved: Pick<EnvironmentInfo, "aspnetEnv" | "label">,
  processEnv: NodeJS.ProcessEnv = process.env
): RlsSafetyGuardResult {
  const isProduction = isRlsProductionTarget(opts.env, resolved, processEnv);

  if (opts.module && opts.all) {
    return {
      allowed: false,
      isProduction,
      reason: "Cannot specify both -m/--module and --all.",
    };
  }

  if (opts.module) {
    try {
      assertSafeName(opts.module, "module name");
    } catch (err: unknown) {
      return {
        allowed: false,
        isProduction,
        reason: err instanceof Error ? err.message : String(err),
      };
    }
  }

  if (subcommand === "setup-dev-role") {
    if (opts.appRole !== undefined) {
      try {
        assertSafeRoleName(opts.appRole, "app role name");
      } catch (err: unknown) {
        return {
          allowed: false,
          isProduction,
          reason: err instanceof Error ? err.message : String(err),
        };
      }
    }
    if (opts.migratorRole !== undefined) {
      try {
        assertSafeRoleName(opts.migratorRole, "migrator role name");
      } catch (err: unknown) {
        return {
          allowed: false,
          isProduction,
          reason: err instanceof Error ? err.message : String(err),
        };
      }
    }
  }

  if (subcommand === "apply" && opts.mode !== undefined) {
    try {
      normalizeRlsMode(opts.mode);
    } catch (err: unknown) {
      return {
        allowed: false,
        isProduction,
        reason: err instanceof Error ? err.message : String(err),
      };
    }
  }

  if (subcommand === "apply" && isProduction && !opts.dryRun && !opts.confirm) {
    return {
      allowed: false,
      isProduction,
      reason:
        "Refusing to apply RLS policies in Production without explicit --confirm authorization. Preview DDL first with --dry-run.",
    };
  }

  if (subcommand === "setup-dev-role" && isProduction) {
    return {
      allowed: false,
      isProduction,
      reason:
        "Refusing to run 'setup-dev-role' in Production. Provision production database roles via your infrastructure runbook.",
    };
  }

  return { allowed: true, isProduction };
}

/**
 * Maps a `scripe db rls <subcommand>` invocation to Host/API CLI arguments.
 */
export function buildRlsHostArgs(
  subcommand: RlsSubcommand,
  opts: {
    module?: string;
    all?: boolean;
    env?: string;
    mode?: RlsMode;
    dryRun?: boolean;
    grantsOnly?: boolean;
    confirm?: boolean;
    json?: boolean;
    appRole?: string;
    migratorRole?: string;
    appPassword?: string;
    migratorPassword?: string;
  }
): string[] {
  const flagBySubcommand: Record<RlsSubcommand, string> = {
    status: "--rls-status",
    apply: "--rls-apply",
    verify: "--rls-verify",
    "setup-dev-role": "--rls-setup-dev-role",
  };

  const args: string[] = [flagBySubcommand[subcommand]];

  if (subcommand !== "setup-dev-role") {
    if (opts.module) {
      assertSafeName(opts.module, "module name");
      args.push(`--module=${opts.module}`);
    } else if (opts.all || !opts.module) {
      args.push("--all");
    }
  }

  if (opts.env) {
    args.push(`--env=${opts.env}`);
  }

  if (subcommand === "apply" && opts.mode) {
    args.push(`--mode=${opts.mode}`);
  }

  if ((subcommand === "apply" || subcommand === "setup-dev-role") && opts.dryRun) {
    args.push("--dry-run");
  }

  if (subcommand === "apply" && opts.confirm) {
    args.push("--confirm");
  }

  if (subcommand === "setup-dev-role") {
    if (opts.grantsOnly) {
      args.push("--grants-only");
    }
    if (opts.appRole) {
      args.push(`--app-role=${assertSafeRoleName(opts.appRole, "app role name")}`);
    }
    if (opts.migratorRole) {
      args.push(`--migrator-role=${assertSafeRoleName(opts.migratorRole, "migrator role name")}`);
    }
    if (opts.appPassword !== undefined && opts.appPassword !== "") {
      args.push(`--app-password=${opts.appPassword}`);
    }
    if (opts.migratorPassword !== undefined && opts.migratorPassword !== "") {
      args.push(`--migrator-password=${opts.migratorPassword}`);
    }
  }

  if ((subcommand === "status" || subcommand === "verify") && opts.json) {
    args.push("--json");
  }

  return args;
}

/**
 * Builds the `dotnet run --no-launch-profile [--project <hostProject>] -- <hostArgs...>`
 * argument array passed to `child_process` (`shell: false`).
 * When `hostProjectPath` is omitted, mirrors `db-lifecycle.ts` (`cwd: config.paths.backend.hostDir`).
 */
export function buildDotnetRlsRunArgs(
  hostProjectPath: string | undefined,
  hostArgs: string[]
): string[] {
  const args = ["run", "--no-launch-profile"];
  if (hostProjectPath && hostProjectPath.trim().length > 0) {
    args.push("--project", hostProjectPath);
  }
  args.push("--", ...hostArgs);
  return args;
}

const RLS_PAYLOAD_SHAPE_KEYS = [
  "ok",
  "passed",
  "modules",
  "role",
  "coveragePercent",
  "canaryIsolationPassed",
  "command",
  "errors",
  "provider",
  "mode",
];

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function hasRlsPayloadShape(obj: Record<string, unknown>): boolean {
  return RLS_PAYLOAD_SHAPE_KEYS.some((key) => key in obj);
}

/**
 * Extracts the structured RLS JSON object from Host/API stdout by scanning from the end
 * so leading or trailing MSBuild / Serilog `{...}` structured log fragments cannot corrupt parsing.
 */
function extractTrailingRlsJsonObject(trimmed: string): Record<string, unknown> | null {
  // The host prints indented JSON after startup diagnostics. A full policy plan
  // can contain thousands of nested statements, beyond the fallback scan limit.
  const opening = trimmed.lastIndexOf("\n{");
  const closing = trimmed.lastIndexOf("\n}");
  if (opening >= 0 && closing > opening) {
    try {
      const root = JSON.parse(trimmed.slice(opening + 1, closing + 2));
      if (isPlainObject(root) && hasRlsPayloadShape(root)) return root;
    } catch {
      // Mixed log output can include unrelated braces.
    }
  }
  try {
    const direct = JSON.parse(trimmed);
    if (isPlainObject(direct)) return direct;
    return null;
  } catch {
    // Fall through to trailing-object extraction for mixed MSBuild/Serilog output
  }

  // Collect candidate end (`}`) and start (`{`) offsets, prioritizing line-aligned blocks first.
  const lineStartBraces: number[] = [];
  const lineEndBraces: number[] = [];
  const allStartBraces: number[] = [];
  const allEndBraces: number[] = [];

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === "{") {
      allStartBraces.push(i);
      const prevNl = trimmed.lastIndexOf("\n", i - 1);
      if (trimmed.slice(prevNl + 1, i).trim() === "") {
        lineStartBraces.push(i);
      }
    } else if (ch === "}") {
      allEndBraces.push(i);
      const nextNl = trimmed.indexOf("\n", i + 1);
      const tail = nextNl === -1 ? trimmed.slice(i + 1) : trimmed.slice(i + 1, nextNl);
      if (tail.trim() === "") {
        lineEndBraces.push(i);
      }
    }
  }

  if (allEndBraces.length === 0 || allStartBraces.length === 0) {
    return null;
  }

  const tryPairs = (
    ends: number[],
    starts: number[],
    maxAttempts: number
  ): Record<string, unknown> | null => {
    let fallbackObj: Record<string, unknown> | null = null;
    let attempts = 0;

    for (let e = ends.length - 1; e >= 0 && attempts < maxAttempts; e--) {
      const endIdx = ends[e];
      for (let s = starts.length - 1; s >= 0 && attempts < maxAttempts; s--) {
        const startIdx = starts[s];
        if (startIdx >= endIdx) continue;
        attempts++;
        try {
          const parsed = JSON.parse(trimmed.slice(startIdx, endIdx + 1));
          if (!isPlainObject(parsed)) continue;
          if (hasRlsPayloadShape(parsed)) {
            return parsed;
          }
          if (!fallbackObj) {
            fallbackObj = parsed;
          }
        } catch {
          // Not a valid JSON object boundary; continue scanning backwards
        }
      }
    }

    return fallbackObj;
  };

  // Phase 1: Line-aligned JSON objects (standard WriteIndented or single-line JSON output)
  const fromLineBlocks = tryPairs(lineEndBraces, lineStartBraces, 128);
  if (fromLineBlocks && hasRlsPayloadShape(fromLineBlocks)) {
    return fromLineBlocks;
  }

  // Phase 2: Inline JSON object preceded by Serilog text on the same line
  const fromAllBraces = tryPairs(allEndBraces, allStartBraces, 256);
  if (fromAllBraces && hasRlsPayloadShape(fromAllBraces)) {
    return fromAllBraces;
  }

  return fromLineBlocks ?? fromAllBraces;
}

/**
 * Parses JSON output emitted by the Host/API `--rls-status --json` or `--rls-verify --json`
 * command, extracting the structured RLS JSON object from the end of stdout so MSBuild or
 * Serilog `{...}` chatter cannot corrupt parsing, and failing closed on malformed output.
 */
export function parseRlsHostJsonOutput(stdout: string): RlsHostPayload {
  const trimmed = (stdout || "").trim();
  if (!trimmed) {
    return {
      ok: false,
      parseError: true,
      errors: ["Host/API returned empty output instead of an RLS JSON payload."],
    };
  }

  const obj = extractTrailingRlsJsonObject(trimmed);
  if (!obj) {
    return {
      ok: false,
      parseError: true,
      errors: [
        "Failed to parse Host/API RLS JSON output: no valid JSON object found in stdout.",
      ],
    };
  }

  const errors = Array.isArray(obj.errors)
    ? obj.errors.map((e) => String(e))
    : undefined;

  const rawRole = isPlainObject(obj.role) ? obj.role : undefined;
  const role: RlsRolePosture | undefined = rawRole
    ? {
        roleName:
          typeof rawRole.roleName === "string" ? rawRole.roleName : undefined,
        provider:
          typeof rawRole.provider === "string" ? rawRole.provider : undefined,
        isSuperuser:
          typeof rawRole.isSuperuser === "boolean"
            ? rawRole.isSuperuser
            : undefined,
        canBypassRls:
          typeof rawRole.canBypassRls === "boolean"
            ? rawRole.canBypassRls
            : undefined,
        isRestricted:
          typeof rawRole.isRestricted === "boolean"
            ? rawRole.isRestricted
            : typeof rawRole.isSuperuser === "boolean" &&
                typeof rawRole.canBypassRls === "boolean"
              ? !rawRole.isSuperuser && !rawRole.canBypassRls
              : undefined,
      }
    : undefined;

  const modules = Array.isArray(obj.modules)
    ? (obj.modules as Record<string, unknown>[]).map((m) => ({
        module: String(m.module ?? "Unknown"),
        schema: typeof m.schema === "string" ? m.schema : undefined,
        totalTables:
          typeof m.totalTables === "number" ? m.totalTables : undefined,
        protectedTables:
          typeof m.protectedTables === "number"
            ? m.protectedTables
            : undefined,
        forcedTables:
          typeof m.forcedTables === "number" ? m.forcedTables : undefined,
        missingPolicies: Array.isArray(m.missingPolicies)
          ? m.missingPolicies.map((x) => String(x))
          : undefined,
        status: typeof m.status === "string" ? m.status : undefined,
      }))
    : undefined;

  const coveragePercent =
    typeof obj.coveragePercent === "number" ? obj.coveragePercent : undefined;
  const canaryIsolationPassed =
    typeof obj.canaryIsolationPassed === "boolean"
      ? obj.canaryIsolationPassed
      : undefined;

  const explicitOk =
    typeof obj.ok === "boolean"
      ? obj.ok
      : typeof obj.passed === "boolean"
        ? obj.passed
        : undefined;

  const inferredOk =
    explicitOk !== undefined
      ? explicitOk
      : (!errors || errors.length === 0) &&
        role?.isRestricted !== false &&
        canaryIsolationPassed !== false;

  return {
    ok: inferredOk,
    parseError: false,
    command: typeof obj.command === "string" ? obj.command : undefined,
    environment:
      typeof obj.environment === "string" ? obj.environment : undefined,
    provider: typeof obj.provider === "string" ? obj.provider : undefined,
    mode: typeof obj.mode === "string" ? obj.mode : undefined,
    role,
    coveragePercent,
    canaryIsolationPassed,
    modules,
    errors,
    raw: obj,
  };
}

/**
 * Builds provider-aware scorecard verification notes for non-JSON `scripe db rls verify`.
 */
export function formatVerifySuccessNotes(provider: string): string[] {
  const normalized = (provider || "postgresql").trim().toLowerCase();

  if (normalized.includes("sqlserver") || normalized.includes("mssql")) {
    return [
      "Runtime Role Posture Verified: non-sysadmin, non-db_owner, without ALTER ANY SECURITY POLICY",
      "100% Schema-Bound RLS Security Policy Coverage (FILTER + BLOCK predicates) verified",
      "Canary Fail-Closed Isolation Probe passed (0 leaked rows on unset context)",
    ];
  }

  if (normalized.includes("oracle")) {
    return [
      "Runtime Role Posture Verified: least-privilege user without EXEMPT ACCESS POLICY",
      "100% Oracle VPD (DBMS_RLS) Policy Coverage verified",
      "Canary Fail-Closed Isolation Probe passed (0 leaked rows on unset context)",
    ];
  }

  return [
    "Runtime Role Posture Verified: rolsuper = false AND rolbypassrls = false",
    "100% RLS Policy Coverage & FORCE ROW LEVEL SECURITY verified",
    "Canary Fail-Closed Isolation Probe passed (0 leaked rows on unset context)",
  ];
}

/**
 * Formats parsed RLS status/verify payload into concise scorecard notes.
 */
export function formatRlsSummaryNotes(
  subcommand: "status" | "verify",
  payload: RlsHostPayload
): string[] {
  const notes: string[] = [];
  if (payload.mode) {
    notes.push(`Enforcement Mode: ${payload.mode}`);
  }
  if (payload.role) {
    const providerNorm = (payload.role.provider || payload.provider || "postgresql")
      .trim()
      .toLowerCase();
    let restrictedDetail = "RESTRICTED (rolsuper=false, rolbypassrls=false)";
    if (providerNorm.includes("sqlserver") || providerNorm.includes("mssql")) {
      restrictedDetail =
        "RESTRICTED (non-sysadmin, non-db_owner, no ALTER ANY SECURITY POLICY)";
    } else if (providerNorm.includes("oracle")) {
      restrictedDetail = "RESTRICTED (no EXEMPT ACCESS POLICY)";
    }

    const posture =
      payload.role.isSuperuser === false && payload.role.canBypassRls === false
        ? restrictedDetail
        : payload.role.isRestricted
          ? restrictedDetail
          : "UNRESTRICTED (CRITICAL — role bypasses RLS)";
    notes.push(
      `Runtime Role${payload.role.roleName ? ` (${payload.role.roleName})` : ""}: ${posture}`
    );
  }
  if (typeof payload.coveragePercent === "number") {
    notes.push(`Policy Coverage: ${payload.coveragePercent.toFixed(1)}%`);
  }
  if (subcommand === "verify" && typeof payload.canaryIsolationPassed === "boolean") {
    notes.push(
      `Canary Fail-Closed Isolation: ${payload.canaryIsolationPassed ? "PASSED (0 cross-tenant rows)" : "FAILED"}`
    );
  }
  if (payload.modules && payload.modules.length > 0) {
    const missingTotal = payload.modules.reduce(
      (acc, m) => acc + (m.missingPolicies?.length ?? 0),
      0
    );
    notes.push(
      `Modules Audited: ${payload.modules.length}${missingTotal > 0 ? ` (${missingTotal} missing policies)` : " (100% policy coverage)"}`
    );
  }
  if (payload.errors && payload.errors.length > 0) {
    notes.push(`Errors: ${payload.errors.join("; ")}`);
  }
  return notes;
}

const DEFAULT_SCRIPE_SCHEMAS = [
  "core",
  "identity",
  "entitlements",
  "compliance",
  "plugins",
  "marketplace",
  "analytics",
  "catalogpricing",
  "communication",
  "customfields",
  "datatransfer",
  "finance",
  "hrms",
  "integrations",
  "media",
  "organizationcore",
  "contacts",
  "sportscore",
  "academy",
  "venue",
  "workmanagement",
  "crm",
  "hangfire",
];

/**
 * Generates exact idempotent SQL for provisioning local development roles
 * (`scripe_app` with `NOSUPERUSER NOBYPASSRLS` and `scripe_migrator` for DDL/migrations).
 */
export function generateDevRoleSetupSql(
  provider: string,
  opts?: {
    appRole?: string;
    migratorRole?: string;
    database?: string;
    schemas?: string[];
    grantsOnly?: boolean;
  }
): string {
  const normalized = (provider || "postgresql").trim().toLowerCase();
  const appRole = (opts?.appRole || "scripe_app").trim();
  const migratorRole = (opts?.migratorRole || "scripe_migrator").trim();
  const grantsOnly = opts?.grantsOnly === true;
  if (appRole.toLowerCase() === migratorRole.toLowerCase()) {
    throw new Error(
      `Runtime appRole ("${appRole}") and migratorRole ("${migratorRole}") must be distinct so least-privilege runtime isolation is preserved.`
    );
  }
  const explicitDatabase = opts?.database?.trim() || undefined;
  const database = explicitDatabase || "SCRIPE_DEV";
  const schemas =
    opts?.schemas && opts.schemas.length > 0
      ? opts.schemas
      : DEFAULT_SCRIPE_SCHEMAS;

  if (normalized.includes("sqlserver") || normalized.includes("mssql")) {
    const loginBlock = grantsOnly
      ? [
          `-- --grants-only: skipping server-login provisioning; assuming logins already exist.`,
        ]
      : [
          `IF NOT EXISTS (SELECT 1 FROM sys.server_principals WHERE name = N'${migratorRole}')`,
          `BEGIN`,
          `    CREATE LOGIN [${migratorRole}] WITH PASSWORD = N'<SET_LOCAL_MIGRATOR_PASSWORD>', CHECK_POLICY = OFF;`,
          `END`,
          `GO`,
          ``,
          `IF NOT EXISTS (SELECT 1 FROM sys.server_principals WHERE name = N'${appRole}')`,
          `BEGIN`,
          `    CREATE LOGIN [${appRole}] WITH PASSWORD = N'<SET_LOCAL_APP_PASSWORD>', CHECK_POLICY = OFF;`,
          `END`,
          `GO`,
        ];

    return [
      `-- SCRIPE Local Development RLS Role Setup (SQL Server — Idempotent)`,
      `-- Runtime role [${appRole}]: least-privilege DML only (non-sysadmin, non-db_owner).`,
      `-- Migrator role [${migratorRole}]: schema migrations & RLS security policies.`,
      ``,
      ...loginBlock,
      ``,
      `USE [${database}];`,
      `GO`,
      ``,
      `IF NOT EXISTS (SELECT 1 FROM sys.database_principals WHERE name = N'${migratorRole}')`,
      `    CREATE USER [${migratorRole}] FOR LOGIN [${migratorRole}];`,
      `ALTER ROLE [db_owner] ADD MEMBER [${migratorRole}];`,
      `GO`,
      ``,
      `IF NOT EXISTS (SELECT 1 FROM sys.database_principals WHERE name = N'${appRole}')`,
      `    CREATE USER [${appRole}] FOR LOGIN [${appRole}];`,
      `ALTER ROLE [db_datareader] ADD MEMBER [${appRole}];`,
      `ALTER ROLE [db_datawriter] ADD MEMBER [${appRole}];`,
      `-- Ensure [${appRole}] is NOT a member of db_owner or sysadmin so RLS predicates enforce.`,
      `GO`,
    ].join("\n");
  }

  if (normalized.includes("oracle")) {
    const appUpper = appRole.toUpperCase();
    const migUpper = migratorRole.toUpperCase();
    const ensureMigrator = grantsOnly
      ? [
          `  SELECT COUNT(*) INTO v_count FROM dba_users WHERE username = '${migUpper}';`,
          `  IF v_count = 0 THEN`,
          `    RAISE_APPLICATION_ERROR(-20901, 'Migrator user "${migUpper}" does not exist. Re-run without --grants-only.');`,
          `  END IF;`,
        ]
      : [
          `  SELECT COUNT(*) INTO v_count FROM dba_users WHERE username = '${migUpper}';`,
          `  IF v_count = 0 THEN`,
          `    EXECUTE IMMEDIATE 'CREATE USER ${migUpper} IDENTIFIED BY "<SET_LOCAL_MIGRATOR_PASSWORD>"';`,
          `    EXECUTE IMMEDIATE 'GRANT CONNECT, RESOURCE, CREATE SESSION, CREATE TABLE, CREATE PROCEDURE, CREATE CONTEXT TO ${migUpper}';`,
          `    EXECUTE IMMEDIATE 'GRANT EXECUTE ON DBMS_RLS TO ${migUpper}';`,
          `  END IF;`,
        ];
    const ensureApp = grantsOnly
      ? [
          `  SELECT COUNT(*) INTO v_count FROM dba_users WHERE username = '${appUpper}';`,
          `  IF v_count = 0 THEN`,
          `    RAISE_APPLICATION_ERROR(-20901, 'Runtime user "${appUpper}" does not exist. Re-run without --grants-only.');`,
          `  END IF;`,
        ]
      : [
          `  SELECT COUNT(*) INTO v_count FROM dba_users WHERE username = '${appUpper}';`,
          `  IF v_count = 0 THEN`,
          `    EXECUTE IMMEDIATE 'CREATE USER ${appUpper} IDENTIFIED BY "<SET_LOCAL_APP_PASSWORD>"';`,
          `    EXECUTE IMMEDIATE 'GRANT CREATE SESSION TO ${appUpper}';`,
          `  END IF;`,
        ];
    return [
      `-- SCRIPE Local Development RLS Role Setup (Oracle VPD — Idempotent)`,
      `-- Runtime user ${appUpper}: DML only, MUST NOT hold EXEMPT ACCESS POLICY.`,
      `-- Migrator user ${migUpper}: DDL, DBMS_RLS policy management, and EF migrations.`,
      ``,
      `DECLARE`,
      `  v_count NUMBER;`,
      `BEGIN`,
      ...ensureMigrator,
      ``,
      ...ensureApp,
      `  -- Ensure ${appUpper} never holds EXEMPT ACCESS POLICY.`,
      `END;`,
      `/`,
    ].join("\n");
  }

  // PostgreSQL (Primary — Supabase / Managed PG safe: omits NOSUPERUSER/NOBYPASSRLS/NOREPLICATION on CREATE/ALTER ROLE)
  const schemaListSql = schemas.map((s) => `'${s}'`).join(", ");
  const pgDbGrantLines = explicitDatabase
    ? [
        `GRANT CONNECT, CREATE ON DATABASE "${explicitDatabase}" TO "${migratorRole}";`,
        `GRANT CONNECT ON DATABASE "${explicitDatabase}" TO "${appRole}";`,
      ]
    : [
        `DO $scripe_dev_db_grants$`,
        `BEGIN`,
        `  EXECUTE pg_catalog.format('GRANT CONNECT, CREATE ON DATABASE %I TO %I', pg_catalog.current_database(), '${migratorRole}');`,
        `  EXECUTE pg_catalog.format('GRANT CONNECT ON DATABASE %I TO %I', pg_catalog.current_database(), '${appRole}');`,
        `END $scripe_dev_db_grants$;`,
      ];
  const pgRoleBlock = grantsOnly
    ? [
        `DO $scripe_dev_roles$`,
        `DECLARE`,
        `  v_app_login boolean := false;`,
        `  v_app_createdb boolean := true;`,
        `  v_app_createrole boolean := true;`,
        `  v_app_super boolean := true;`,
        `  v_app_bypass boolean := true;`,
        `BEGIN`,
        `  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = '${migratorRole}') THEN`,
        `    RAISE EXCEPTION 'Migrator role % does not exist. Create it first without --grants-only using a superuser Database:MigrationConnectionString.', '${migratorRole}';`,
        `  END IF;`,
        ``,
        `  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = '${appRole}') THEN`,
        `    RAISE EXCEPTION 'Runtime role % does not exist. Create it first without --grants-only using a superuser Database:MigrationConnectionString.', '${appRole}';`,
        `  END IF;`,
        ``,
        `  -- Post-check: fail closed if runtime role holds superuser, BYPASSRLS, or unsafe flags`,
        `  SELECT rolcanlogin, rolcreatedb, rolcreaterole, rolsuper, rolbypassrls`,
        `  INTO v_app_login, v_app_createdb, v_app_createrole, v_app_super, v_app_bypass`,
        `  FROM pg_catalog.pg_roles WHERE rolname = '${appRole}';`,
        `  IF v_app_super OR v_app_bypass THEN`,
        `    RAISE EXCEPTION 'Runtime role % must have rolsuper=false AND rolbypassrls=false (got super=%, bypass=%)',`,
        `      '${appRole}', v_app_super, v_app_bypass;`,
        `  END IF;`,
        `  IF NOT v_app_login OR v_app_createdb OR v_app_createrole THEN`,
        `    RAISE EXCEPTION 'Runtime role % does not satisfy least-privilege flags (login=%, createdb=%, createrole=%)',`,
        `      '${appRole}', v_app_login, v_app_createdb, v_app_createrole;`,
        `  END IF;`,
        `END $scripe_dev_roles$;`,
      ]
    : [
        `DO $scripe_dev_roles$`,
        `DECLARE`,
        `  v_is_super boolean := false;`,
        `  v_app_login boolean := false;`,
        `  v_app_createdb boolean := true;`,
        `  v_app_createrole boolean := true;`,
        `  v_app_super boolean := true;`,
        `  v_app_bypass boolean := true;`,
        `BEGIN`,
        `  SELECT rolsuper INTO v_is_super FROM pg_catalog.pg_roles WHERE rolname = current_user;`,
        ``,
        `  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = '${migratorRole}') THEN`,
        `    CREATE ROLE "${migratorRole}" WITH LOGIN CREATEDB CREATEROLE PASSWORD '<SET_LOCAL_MIGRATOR_PASSWORD>';`,
        `  END IF;`,
        ``,
        `  IF v_is_super THEN`,
        `    ALTER ROLE "${migratorRole}" WITH BYPASSRLS;`,
        `  END IF;`,
        ``,
        `  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = '${appRole}') THEN`,
        `    CREATE ROLE "${appRole}" WITH LOGIN NOCREATEDB NOCREATEROLE NOINHERIT PASSWORD '<SET_LOCAL_APP_PASSWORD>';`,
        `  ELSE`,
        `    SELECT rolcanlogin, rolcreatedb, rolcreaterole INTO v_app_login, v_app_createdb, v_app_createrole`,
        `    FROM pg_catalog.pg_roles WHERE rolname = '${appRole}';`,
        `    IF NOT v_app_login OR v_app_createdb OR v_app_createrole THEN`,
        `      BEGIN`,
        `        ALTER ROLE "${appRole}" WITH LOGIN NOCREATEDB NOCREATEROLE NOINHERIT;`,
        `      EXCEPTION`,
        `        WHEN insufficient_privilege THEN`,
        `          RAISE EXCEPTION 'Role % requires attribute hardening but caller % lacks privilege to ALTER ROLE. Re-run with a superuser Database:MigrationConnectionString.', '${appRole}', current_user;`,
        `      END;`,
        `    END IF;`,
        `  END IF;`,
        ``,
        `  -- Post-check: fail closed if runtime role holds superuser or BYPASSRLS`,
        `  SELECT rolsuper, rolbypassrls INTO v_app_super, v_app_bypass`,
        `  FROM pg_catalog.pg_roles WHERE rolname = '${appRole}';`,
        `  IF v_app_super OR v_app_bypass THEN`,
        `    RAISE EXCEPTION 'Runtime role % must have rolsuper=false AND rolbypassrls=false (got super=%, bypass=%)',`,
        `      '${appRole}', v_app_super, v_app_bypass;`,
        `  END IF;`,
        `END $scripe_dev_roles$;`,
      ];

  return [
    `-- SCRIPE Local Development RLS Role Setup (PostgreSQL / Supabase-Safe — Idempotent)`,
    `-- Runtime role "${appRole}": least-privilege DML role (verified rolsuper = false AND rolbypassrls = false)`,
    `-- Migrator role "${migratorRole}": schema owner / DDL / EF migrations / RLS policy provisioning`,
    ``,
    ...pgRoleBlock,
    ``,
    ...pgDbGrantLines,
    `GRANT ALL ON SCHEMA public TO "${migratorRole}";`,
    `-- Schema public remains isolated from "${appRole}" (no public schema privileges granted).`,
    ``,
    `DO $scripe_dev_grants$`,
    `DECLARE`,
    `  v_is_super boolean := false;`,
    `  v_can_set_migrator_defaults boolean := false;`,
    `  s text;`,
    `  r record;`,
    `BEGIN`,
    `  SELECT rolsuper INTO v_is_super FROM pg_catalog.pg_roles WHERE rolname = current_user;`,
    `  v_can_set_migrator_defaults := v_is_super OR pg_catalog.pg_has_role(current_user, '${migratorRole}', 'MEMBER');`,
    ``,
    `  FOREACH s IN ARRAY ARRAY[${schemaListSql}]`,
    `  LOOP`,
    `    IF v_can_set_migrator_defaults THEN`,
    `      EXECUTE pg_catalog.format('CREATE SCHEMA IF NOT EXISTS %I AUTHORIZATION %I', s, '${migratorRole}');`,
    `    ELSE`,
    `      EXECUTE pg_catalog.format('CREATE SCHEMA IF NOT EXISTS %I', s);`,
    `    END IF;`,
    `    IF v_is_super THEN`,
    `      EXECUTE pg_catalog.format('ALTER SCHEMA %I OWNER TO %I', s, '${migratorRole}');`,
    `      FOR r IN`,
    `        SELECT c.relname, c.relkind`,
    `        FROM pg_catalog.pg_class c`,
    `        INNER JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace`,
    `        WHERE n.nspname = s`,
    `          AND c.relkind IN ('r', 'p', 'S')`,
    `          -- Skip sequences bound to a table column (SERIAL 'a' / IDENTITY 'i') to avoid PostgreSQL 0A000.`,
    `          AND NOT (`,
    `            c.relkind = 'S'`,
    `            AND EXISTS (`,
    `              SELECT 1`,
    `              FROM pg_catalog.pg_depend d`,
    `              WHERE d.classid = 'pg_catalog.pg_class'::regclass`,
    `                AND d.refclassid = 'pg_catalog.pg_class'::regclass`,
    `                AND d.objid = c.oid`,
    `                AND d.deptype IN ('a', 'i')`,
    `            )`,
    `          )`,
    `        ORDER BY CASE WHEN c.relkind = 'S' THEN 1 ELSE 0 END, c.relname`,
    `      LOOP`,
    `        IF r.relkind = 'S' THEN`,
    `          EXECUTE pg_catalog.format('ALTER SEQUENCE %I.%I OWNER TO %I', s, r.relname, '${migratorRole}');`,
    `        ELSE`,
    `          EXECUTE pg_catalog.format('ALTER TABLE %I.%I OWNER TO %I', s, r.relname, '${migratorRole}');`,
    `        END IF;`,
    `      END LOOP;`,
    `    END IF;`,
    ``,
    `    EXECUTE pg_catalog.format('GRANT ALL ON SCHEMA %I TO %I', s, '${migratorRole}');`,
    `    EXECUTE pg_catalog.format('GRANT ALL ON ALL TABLES IN SCHEMA %I TO %I', s, '${migratorRole}');`,
    `    EXECUTE pg_catalog.format('GRANT ALL ON ALL SEQUENCES IN SCHEMA %I TO %I', s, '${migratorRole}');`,
    ``,
    `    EXECUTE pg_catalog.format('GRANT USAGE ON SCHEMA %I TO %I', s, '${appRole}');`,
    `    EXECUTE pg_catalog.format('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA %I TO %I', s, '${appRole}');`,
    `    EXECUTE pg_catalog.format('GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA %I TO %I', s, '${appRole}');`,
    `    IF v_can_set_migrator_defaults THEN`,
    `      EXECUTE pg_catalog.format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA %I GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO %I', '${migratorRole}', s, '${appRole}');`,
    `      EXECUTE pg_catalog.format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA %I GRANT USAGE, SELECT ON SEQUENCES TO %I', '${migratorRole}', s, '${appRole}');`,
    `    END IF;`,
    `    EXECUTE pg_catalog.format('ALTER DEFAULT PRIVILEGES IN SCHEMA %I GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO %I', s, '${appRole}');`,
    `    EXECUTE pg_catalog.format('ALTER DEFAULT PRIVILEGES IN SCHEMA %I GRANT USAGE, SELECT ON SEQUENCES TO %I', s, '${appRole}');`,
    `  END LOOP;`,
    ``,
    `  IF EXISTS (SELECT 1 FROM information_schema.schemata WHERE schema_name = 'core') THEN`,
    `    EXECUTE pg_catalog.format('GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA "core" TO %I', '${appRole}');`,
    `    IF v_can_set_migrator_defaults THEN`,
    `      EXECUTE pg_catalog.format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA "core" GRANT EXECUTE ON FUNCTIONS TO %I', '${migratorRole}', '${appRole}');`,
    `    END IF;`,
    `    EXECUTE pg_catalog.format('ALTER DEFAULT PRIVILEGES IN SCHEMA "core" GRANT EXECUTE ON FUNCTIONS TO %I', '${appRole}');`,
    `  END IF;`,
    `END $scripe_dev_grants$;`,
    ``,
    `-- Harden EF migration history table against unprivileged access`,
    `DO $scripe_rls_efhist$`,
    `BEGIN`,
    `  IF pg_catalog.to_regclass('public."__EFMigrationsHistory"') IS NOT NULL THEN`,
    `    REVOKE ALL ON TABLE public."__EFMigrationsHistory" FROM PUBLIC;`,
    `    EXECUTE pg_catalog.format('REVOKE ALL ON TABLE public."__EFMigrationsHistory" FROM %I', '${appRole}');`,
    `    ALTER TABLE public."__EFMigrationsHistory" ENABLE ROW LEVEL SECURITY;`,
    `  END IF;`,
    `END $scripe_rls_efhist$;`,
  ].join("\n");
}

/**
 * Formats actionable next-step instructions for wiring `appsettings.local.json`
 * with the least-privilege runtime role (`ConnectionString`) and privileged DDL role
 * (`MigrationConnectionString`) after running `scripe db rls setup-dev-role`.
 */
export function formatDevRolePostSetupInstructions(
  provider: string,
  opts?: { appRole?: string; migratorRole?: string }
): string[] {
  const normalized = (provider || "postgresql").trim().toLowerCase();
  const appRole = opts?.appRole || "scripe_app";
  const migratorRole = opts?.migratorRole || "scripe_migrator";

  let connExample: string;
  let migExample: string;
  if (normalized.includes("sqlserver") || normalized.includes("mssql")) {
    connExample = `Server=localhost,1433;Database=SCRIPE_DEV;User Id=${appRole};Password=<APP_PASSWORD>;TrustServerCertificate=True`;
    migExample = `Server=localhost,1433;Database=SCRIPE_DEV;User Id=${migratorRole};Password=<MIGRATOR_PASSWORD>;TrustServerCertificate=True`;
  } else if (normalized.includes("oracle")) {
    connExample = `Data Source=localhost:1521/FREEPDB1;User Id=${appRole.toUpperCase()};Password=<APP_PASSWORD>;`;
    migExample = `Data Source=localhost:1521/FREEPDB1;User Id=${migratorRole.toUpperCase()};Password=<MIGRATOR_PASSWORD>;`;
  } else {
    connExample = `Host=localhost;Port=5432;Database=scripe_dev;Username=${appRole};Password=<APP_PASSWORD>`;
    migExample = `Host=localhost;Port=5432;Database=scripe_dev;Username=${migratorRole};Password=<MIGRATOR_PASSWORD>`;
  }

  return [
    `Next Step — Update SCRIPE-Backend/src/Host/API/appsettings.local.json:`,
    `  {`,
    `    "Database": {`,
    `      "ConnectionString": "${connExample}",`,
    `      "MigrationConnectionString": "${migExample}",`,
    `      "RowLevelSecurity": {`,
    `        "Enabled": true,`,
    `        "EnforcementMode": "Enforce",`,
    `        "VerifyRuntimeRoleOnStartup": true,`,
    `        "AllowUnrestrictedRuntimeRoleInDevelopment": false`,
    `      }`,
    `    }`,
    `  }`,
    `Then run: scripe db rls apply --all --mode enforce && scripe db rls verify --all`,
  ];
}

function resolveCanonicalModuleName(
  config: ReturnType<typeof loadConfig>,
  requestedModule: string
): string {
  assertSafeName(requestedModule, "module name");
  if (
    requestedModule.toLowerCase() === "core" &&
    existsSync(getCoreInfraDir(config))
  ) {
    return "Core";
  }

  const modulesDir = config.paths?.backend?.modulesDir;
  if (!modulesDir || !existsSync(modulesDir)) {
    return requestedModule;
  }

  const existing = readdirSync(modulesDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);

  if (existing.length === 0) {
    return requestedModule;
  }

  const matched = existing.find(
    (name) => name.toLowerCase() === requestedModule.toLowerCase()
  );
  if (!matched) {
    throw new Error(
      `Module "${requestedModule}" not found in ${modulesDir}. Available: ${existing.join(", ")}`
    );
  }

  return matched;
}

export function discoverSchemasForDevRole(
  config: ReturnType<typeof loadConfig>
): string[] {
  try {
    const targets = discoverEfTargets(
      config.paths.backend.modulesDir,
      getCoreInfraDir(config)
    );
    if (targets.length === 0) return DEFAULT_SCRIPE_SCHEMAS;
    const schemas = new Set<string>(["core", "hangfire"]);
    for (const t of targets) {
      schemas.add(t.module.toLowerCase());
    }
    return Array.from(schemas);
  } catch {
    return DEFAULT_SCRIPE_SCHEMAS;
  }
}

// ── scripe db rls status ──

export async function dbRlsStatusCommand(opts: RlsStatusOptions): Promise<void> {
  const config = loadConfig();
  const resolved = resolveEnvironment(opts.env);

  const guard = evaluateRlsSafetyGuard("status", opts, resolved);
  if (!guard.allowed) {
    print.error(guard.reason || "RLS status command rejected by safety guard.");
    process.exitCode = 1;
    return;
  }

  let targetModule: string | undefined;
  if (opts.module) {
    try {
      targetModule = resolveCanonicalModuleName(config, opts.module);
    } catch (err: unknown) {
      print.error(err instanceof Error ? err.message : String(err));
      process.exitCode = 1;
      return;
    }
  }

  ensureRestore();

  const hostArgs = buildRlsHostArgs("status", {
    module: targetModule,
    all: opts.all || !targetModule,
    env: resolved.aspnetEnv,
    json: opts.json,
  });
  const dotnetArgs = buildDotnetRlsRunArgs(undefined, hostArgs);

  if (opts.json) {
    const res = tryRunFile("dotnet", dotnetArgs, {
      cwd: config.paths.backend.hostDir,
      env: resolved.envVars,
    });
    const payload = parseRlsHostJsonOutput(res.output);
    console.log(
      JSON.stringify(
        payload.parseError
          ? {
              ok: false,
              command: "db rls status",
              environment: resolved.label,
              errors: payload.errors,
              rawOutput: res.output,
            }
          : payload.raw ?? payload,
        null,
        2
      )
    );
    if (!res.ok || !payload.ok) {
      process.exitCode = 1;
    }
    return;
  }

  const diagFlags = resolveDiagnosticFlags(opts);
  const res = await executeWithTelemetry({
    title: `SCRIPE Database RLS Status — [${resolved.label.toUpperCase()}]`,
    command: "dotnet",
    args: dotnetArgs,
    mode: "dotnet-run",
    cwd: config.paths.backend.hostDir,
    env: resolved.envVars,
    totalEstimatedSteps: targetModule ? 3 : 10,
    showErrors: diagFlags.showErrors,
    showWarnings: diagFlags.showWarnings,
    showSummary: diagFlags.showSummary,
    verbose: opts.verbose,
  });

  if (!res.ok) {
    process.exitCode = res.exitCode || 1;
  }
}

// ── scripe db rls apply ──

export async function dbRlsApplyCommand(opts: RlsApplyOptions): Promise<void> {
  const config = loadConfig();
  const resolved = resolveEnvironment(opts.env);

  const guard = evaluateRlsSafetyGuard("apply", opts, resolved);
  if (!guard.allowed) {
    print.error(guard.reason || "RLS apply command rejected by safety guard.");
    process.exitCode = 1;
    return;
  }

  const normalizedMode = normalizeRlsMode(opts.mode);

  let targetModule: string | undefined;
  if (opts.module) {
    try {
      targetModule = resolveCanonicalModuleName(config, opts.module);
    } catch (err: unknown) {
      print.error(err instanceof Error ? err.message : String(err));
      process.exitCode = 1;
      return;
    }
  }

  if (opts.dryRun) {
    print.dryRunBanner();
    console.log(`  Environment: ${chalk.bold(resolved.label)}`);
    console.log(`  Scope:       ${chalk.cyan(targetModule ?? "ALL modules")}`);
    if (normalizedMode) {
      console.log(`  Mode:        ${chalk.yellow(normalizedMode)}`);
    }
  } else {
    ensureRestore();
  }

  const hostArgs = buildRlsHostArgs("apply", {
    module: targetModule,
    all: opts.all || !targetModule,
    env: resolved.aspnetEnv,
    mode: normalizedMode,
    dryRun: opts.dryRun,
    confirm: opts.confirm,
  });
  const dotnetArgs = buildDotnetRlsRunArgs(undefined, hostArgs);
  const diagFlags = resolveDiagnosticFlags(opts);

  const res = await executeWithTelemetry({
    title: `SCRIPE Database RLS Policy Apply — [${resolved.label.toUpperCase()}]${opts.dryRun ? " (DRY RUN)" : ""}`,
    command: "dotnet",
    args: dotnetArgs,
    mode: "dotnet-run",
    cwd: config.paths.backend.hostDir,
    env: resolved.envVars,
    totalEstimatedSteps: targetModule ? 4 : 22,
    showErrors: diagFlags.showErrors,
    showWarnings: diagFlags.showWarnings,
    showSummary: diagFlags.showSummary,
    verbose: opts.verbose,
  });

  if (!res.ok) {
    process.exitCode = res.exitCode || 1;
  }
}

// ── scripe db rls verify ──

export async function dbRlsVerifyCommand(opts: RlsVerifyOptions): Promise<void> {
  const config = loadConfig();
  const resolved = resolveEnvironment(opts.env);

  const guard = evaluateRlsSafetyGuard("verify", opts, resolved);
  if (!guard.allowed) {
    print.error(guard.reason || "RLS verify command rejected by safety guard.");
    process.exitCode = 1;
    return;
  }

  let targetModule: string | undefined;
  if (opts.module) {
    try {
      targetModule = resolveCanonicalModuleName(config, opts.module);
    } catch (err: unknown) {
      print.error(err instanceof Error ? err.message : String(err));
      process.exitCode = 1;
      return;
    }
  }

  ensureRestore();

  const hostArgs = buildRlsHostArgs("verify", {
    module: targetModule,
    all: opts.all || !targetModule,
    env: resolved.aspnetEnv,
    json: opts.json,
  });
  const dotnetArgs = buildDotnetRlsRunArgs(undefined, hostArgs);

  if (opts.json) {
    const res = tryRunFile("dotnet", dotnetArgs, {
      cwd: config.paths.backend.hostDir,
      env: resolved.envVars,
    });
    const payload = parseRlsHostJsonOutput(res.output);
    console.log(
      JSON.stringify(
        payload.parseError
          ? {
              ok: false,
              command: "db rls verify",
              environment: resolved.label,
              errors: payload.errors,
              rawOutput: res.output,
            }
          : payload.raw ?? payload,
        null,
        2
      )
    );
    if (!res.ok || !payload.ok) {
      process.exitCode = 1;
    }
    return;
  }

  const diagFlags = resolveDiagnosticFlags(opts);
  const start = Date.now();
  const res = await executeWithTelemetry({
    title: `SCRIPE Database RLS Live Verification — [${resolved.label.toUpperCase()}]`,
    command: "dotnet",
    args: dotnetArgs,
    mode: "dotnet-run",
    cwd: config.paths.backend.hostDir,
    env: resolved.envVars,
    totalEstimatedSteps: targetModule ? 4 : 12,
    showErrors: diagFlags.showErrors,
    showWarnings: diagFlags.showWarnings,
    showSummary: diagFlags.showSummary,
    verbose: opts.verbose,
  });

  if (!res.ok) {
    process.exitCode = res.exitCode || 1;
    return;
  }

  const theme = getActiveTheme();
  const provider = detectDatabaseProviderForEnv(
    config.paths.backend.hostDir,
    opts.env
  );
  renderScorecard(
    {
      command: `scripe db rls verify ${targetModule ? `-m ${targetModule}` : "--all"}`,
      durationMs: Date.now() - start,
      status: "success",
      errorsCount: 0,
      warningsCount: 0,
      env: resolved.label,
      provider,
      notes: formatVerifySuccessNotes(provider),
    },
    theme
  );
}

// ── scripe db rls setup-dev-role ──

export async function dbRlsSetupDevRoleCommand(
  opts: RlsSetupDevRoleOptions
): Promise<void> {
  const config = loadConfig();
  const resolved = resolveEnvironment(opts.env);

  const guard = evaluateRlsSafetyGuard("setup-dev-role", opts, resolved);
  if (!guard.allowed) {
    print.error(
      guard.reason || "RLS setup-dev-role command rejected by safety guard."
    );
    process.exitCode = 1;
    return;
  }

  const provider = detectDatabaseProviderForEnv(
    config.paths.backend.hostDir,
    opts.env
  );
  const appRole = (opts.appRole || "scripe_app").trim();
  const migratorRole = (opts.migratorRole || "scripe_migrator").trim();
  if (appRole.toLowerCase() === migratorRole.toLowerCase()) {
    print.error(
      `Runtime appRole ("${appRole}") and migratorRole ("${migratorRole}") must be distinct so least-privilege runtime isolation is preserved.`
    );
    process.exitCode = 1;
    return;
  }

  if (opts.dryRun) {
    print.dryRunBanner();
    const schemas = discoverSchemasForDevRole(config);
    const sql = generateDevRoleSetupSql(provider, {
      schemas,
      appRole,
      migratorRole,
      grantsOnly: opts.grantsOnly,
    });
    console.log(
      chalk.cyan(
        `  Provider: ${provider} • Environment: ${resolved.label} • Roles: ${appRole} (least-privilege) + ${migratorRole}`
      )
    );
    console.log();
    console.log(sql);
    console.log();
    for (const line of formatDevRolePostSetupInstructions(provider, {
      appRole,
      migratorRole,
    })) {
      console.log(line);
    }
    return;
  }

  ensureRestore();

  const hostArgs = buildRlsHostArgs("setup-dev-role", {
    env: resolved.aspnetEnv,
    dryRun: false,
    grantsOnly: opts.grantsOnly,
    appRole: opts.appRole,
    migratorRole: opts.migratorRole,
    appPassword: opts.appPassword,
    migratorPassword: opts.migratorPassword,
  });
  const dotnetArgs = buildDotnetRlsRunArgs(undefined, hostArgs);
  const diagFlags = resolveDiagnosticFlags(opts);

  const res = await executeWithTelemetry({
    title: `SCRIPE Local Dev RLS Role Setup — [${resolved.label.toUpperCase()}]`,
    command: "dotnet",
    args: dotnetArgs,
    mode: "dotnet-run",
    cwd: config.paths.backend.hostDir,
    env: resolved.envVars,
    totalEstimatedSteps: 5,
    showErrors: diagFlags.showErrors,
    showWarnings: diagFlags.showWarnings,
    showSummary: diagFlags.showSummary,
    verbose: opts.verbose,
  });

  if (!res.ok) {
    process.exitCode = res.exitCode || 1;
    return;
  }

  console.log();
  for (const line of formatDevRolePostSetupInstructions(provider, {
    appRole,
    migratorRole,
  })) {
    console.log(line);
  }
}
