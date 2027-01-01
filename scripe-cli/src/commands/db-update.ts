import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadConfig } from "../config/scripe-config.js";
import { cleanEnv } from "../utils/runner.js";
import { readMergedConfig, resolveEnvironment } from "../utils/resolve-environment.js";
import { stripJsonComments } from "../utils/file-ops.js";
import { buildDatabaseUpdateEfArgs, discoverEfTargets, getCoreInfraDir } from "./db.js";
import { parseRlsHostJsonOutput } from "./db-rls.js";

export interface UpdateOptions {
  module?: string;
  all?: boolean;
  env?: string;
  provider?: string;
  confirm?: boolean;
  build?: boolean;
  dryRun?: boolean;
  verifyIdempotent?: boolean;
  seed?: "system" | "dev" | "none";
  migrationOnly?: boolean;
  verbose?: boolean;
  showErrors?: boolean;
}

export function buildUpdatePlan(opts: UpdateOptions, migration?: string, ambient = process.env) {
  if (!!opts.all === !!opts.module) throw new Error("Specify exactly one of --all and --module.");
  if (migration !== undefined && (opts.all || !/^[a-zA-Z0-9_]+$/.test(migration)))
    throw new Error("Use a single module and a valid migration name or 0.");
  const sources = [opts.env, ambient.ASPNETCORE_ENVIRONMENT, ambient.DOTNET_ENVIRONMENT, ambient.ENVIRONMENT]
    .filter((x): x is string => x !== undefined);
  const labels = sources.map(x => {
    if (!x.trim()) throw new Error("Empty environment");
    return resolveEnvironment(x.trim()).label;
  });
  const environment = labels[0] ?? "Development";
  const dev = environment === "Development" || environment === "Local";
  const production = environment === "Production";
  if (labels.some(label => label !== environment && !(dev && ["Development", "Local"].includes(label))))
    throw new Error("Conflicting environment selections. Clear conflicting variables before updating.");
  if (production && !opts.confirm && !opts.dryRun) throw new Error("Production requires --confirm.");
  const migrationOnly = !!opts.migrationOnly || migration !== undefined;
  if (migrationOnly && opts.seed && opts.seed !== "none") throw new Error("Cannot seed a migration-only update.");
  const seed = migrationOnly ? "none" : opts.seed ?? (dev ? "dev" : "system");
  if (!["system", "dev", "none"].includes(seed)) throw new Error("Expected --seed system, dev or none.");
  if (production && (seed === "dev" || opts.verifyIdempotent))
    throw new Error("Production prohibits development data and repeat seeding.");
  if (opts.verifyIdempotent && seed === "none") throw new Error("Repeat verification requires a seed.");
  return { environment, grants: dev && !migrationOnly, seed, migrationOnly,
    passes: seed === "none" ? 0 : opts.verifyIdempotent ? 2 : 1 };
}

type Runner = (args: string[], env: NodeJS.ProcessEnv, cwd: string) => string;
const dotnet: Runner = (args, env, cwd) =>
  execFileSync("dotnet", args, { cwd, env, encoding: "utf8", stdio: "pipe", maxBuffer: 64 * 1024 * 1024 });

function providerName(value: string) {
  const name = ["PostgreSql", "SqlServer", "Oracle"].find(x => x.toLowerCase() === value.toLowerCase());
  if (!name) throw new Error("Expected SqlServer, PostgreSql or Oracle.");
  return name;
}

// Keep credentials inside configuration resolution. Never export file contents
// to child processes or include connection strings in previews and diagnostics.
function databaseSettings(host: string, environment: string) {
  const development = environment !== "Production";
  const aspnet = environment === "Local" ? "Development" : environment;
  const config = readMergedConfig(host, aspnet, true);
  const base = config.Database;
  const file = join(host, "appsettings.local.json");
  const variables = new Map<string, string>();
  const dotenv = (name: string) => {
    const path = join(host, name);
    if (!existsSync(path)) return;
    for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
      const split = line.indexOf("=");
      if (split < 1) continue;
      const key = line.slice(0, split).trim().replaceAll(":", "__").toLowerCase();
      if (!/^database__(mode|provider|connectionstring|modules__\w+__provider)$/.test(key)) continue;
      variables.set(key, line.slice(split + 1).trim().replace(/^(["'])(.*)\1$/, "$2"));
    }
  };
  const overlay = ".env." + aspnet.toLowerCase();
  if (!development || !existsSync(join(host, overlay))) dotenv(".env");
  dotenv(overlay);
  if (development && existsSync(file)) {
    const local = JSON.parse(stripJsonComments(readFileSync(file, "utf8").replace(/^\uFEFF/, ""))).Database;
    for (const key of ["Provider", "Mode", "ConnectionString"]) {
      if (local?.[key] != null) variables.set("database__" + key.toLowerCase(), local[key]);
    }
    for (const module of Object.keys(local?.Modules ?? {})) {
      const value = local.Modules[module]?.Provider;
      if (value) variables.set("database__modules__" + module.toLowerCase() + "__provider", value);
    }
  }
  if (development) dotenv(".env.local");
  const prefix = (config.Branding?.EnvironmentPrefix ?? "SCRIPE_").toLowerCase();
  for (const p of ["", prefix]) {
    for (const [key, value] of Object.entries(process.env)) {
      if (value !== undefined && key.toLowerCase().startsWith(p + "database__"))
        variables.set(key.slice(p.length).toLowerCase(), value);
    }
  }
  const setting = (key: string) => variables.get("database__" + key.toLowerCase()) ?? base?.[key];
  const mode = String(setting("Mode") ?? "Multi").toLowerCase();
  if (!["single", "multi"].includes(mode)) throw new Error("Invalid Database.Mode");
  return { mode, provider(module: string) {
    const key = "database__modules__" + module.toLowerCase() + "__provider";
    const specific = variables.get(key) ?? base?.Modules?.[module]?.Provider;
    if (mode === "multi" && specific && !/^auto$/i.test(specific)) return providerName(specific);
    const shared = setting("Provider") ?? "Auto";
    if (!/^auto$/i.test(shared)) return providerName(shared);
    const connection = setting("ConnectionString") ?? "";
    if (!connection) throw new Error("Cannot resolve Database.Provider without a connection.");
    return inferProvider(connection);
  }};
}

// Match DatabaseOptions.DetectProvider without treating text inside a quoted
// value (for example a password containing a semicolon) as a provider hint.
function inferProvider(connection: string) {
  const fields = new Map<string, string>();
  const entries = /(?:^|;)\s*([^;=]+?)\s*=\s*("(?:[^"]|"")*"|'(?:[^']|'')*'|[^;]*)/g;
  for (const [, key, value] of connection.matchAll(entries)) {
    fields.set(key.trim().toLowerCase(), value.trim().replace(/^["']|["']$/g, ""));
  }
  if (fields.has("host") || fields.get("port") === "5432") return "PostgreSql";
  const sqlKeys = ["server", "database", "initial catalog", "integrated security",
    "trusted_connection", "trustservercertificate", "multipleactiveresultsets"];
  if (!fields.has("data source") || sqlKeys.some(k => fields.has(k))) return "SqlServer";
  if (fields.has("user id") && /\/|\(DESCRIPTION\s*=/i.test(fields.get("data source")!)) return "Oracle";
  throw new Error("Ambiguous Data Source. Set Database.Provider to SqlServer or Oracle explicitly.");
}

function migrationState(output: string) {
  // EF may emit design-time logging before the JSON document.
  const json = output.trim().match(/(?:^|\n)\s*(\[\s*(?:\{[\s\S]*\})?\s*\])$/)?.[1];
  if (!json) throw new Error("EF migration list did not return JSON.");
  const rows: { id: string; name?: string; applied: boolean }[] = JSON.parse(json);
  if (!rows.length || rows.some(r => !r?.id || typeof r.applied !== "boolean"))
    throw new Error("Missing migrations or unknown database status. Check connectivity and credentials.");
  return rows;
}

export async function runUnifiedUpdate(opts: UpdateOptions, migration?: string, run: Runner = dotnet) {
  const plan = buildUpdatePlan(opts, migration);
  const config = loadConfig();
  const { modulesDir, hostDir } = config.paths.backend;
  const db = databaseSettings(hostDir, plan.environment);
  const targets = discoverEfTargets(modulesDir, getCoreInfraDir(config))
    .filter(t => opts.all || t.module.toLowerCase() === opts.module?.toLowerCase())
    .map(t => {
      const provider = db.provider(t.module);
      if (opts.provider && providerName(opts.provider) !== provider)
        throw new Error("Provider conflicts with configured target for " + t.module);
      return { ...t, provider, contextName: provider + t.module + "DbContext" };
    });
  if (!targets.length) throw new Error("No matching EF persistence target.");
  const scope = opts.all ? "--all" : "--module=" + targets[0].module;
  console.log([plan.environment, db.mode, ...targets.map(t => t.module + "/" + t.provider)].join(" | "));
  console.log("Migration " + (migration ?? "latest") + (plan.migrationOnly ? " only" :
    " → enforce RLS" + (plan.grants ? " → development grants" : "") + " → verify RLS → seed " +
    plan.seed + " x" + plan.passes + (plan.passes ? " → verify RLS" : "")) + " → migration status");
  if (opts.dryRun) return;

  const env = { ...cleanEnv(), ...resolveEnvironment(plan.environment).envVars,
    SeedDatabase__SeedDevData: "false", SeedDatabase__IncludeDevData: "false", SeedDatabase__TargetModule: "" };
  const lock = join(hostDir, ".scripe-db-update.lock");
  try {
    writeFileSync(lock, String(process.pid), { flag: "wx" });
  } catch {
    throw new Error("Cannot acquire " + lock + ". Check for a running update before removing a stale lock.");
  }
  let stage = "preflight";
  let warnings = 0;
  function execute(label: string, args: string[]) {
    stage = label;
    console.log("→ " + label);
    if (opts.verbose) console.log("dotnet", ...args);
    const output = run(args, env, hostDir);
    warnings += output.match(/: warning [A-Z]+\d+/g)?.length ?? 0;
    return output;
  }
  function rls(action: string, extra: string[] = []) {
    const output = execute("RLS " + action, ["run", "--no-build", "--no-launch-profile", "--",
      "--rls-" + action, scope, "--env=" + plan.environment, "--json", ...extra]);
    const report = parseRlsHostJsonOutput(output);
    const raw = report.raw as { ok?: boolean } | undefined;
    if (raw?.ok !== true || !report.ok || report.errors?.length || (action === "verify" &&
        (report.coveragePercent !== 100 || report.canaryIsolationPassed !== true || report.role?.isRestricted === false)))
      throw new Error("RLS evidence did not pass validation. Inspect scripe db rls " + action + " for this scope.");
  }
  function list(target: typeof targets[number]) {
    return migrationState(execute("Migration status " + target.module, ["ef", "migrations", "list", "--json",
      "--no-build", "--project", target.moduleDir, "--startup-project", hostDir, "--context", target.contextName]));
  }
  try {
    execute("SDK", ["--version"]);
    execute("EF tools", ["ef", "--version"]);
    if (opts.build !== false) execute("Build API", ["build", hostDir, "--nologo"]);
    for (const target of targets) {
      const rows = list(target);
      if (migration && migration !== "0" && !rows.some(r => r.id === migration || r.name === migration))
        throw new Error("Unknown target migration.");
    }
    for (const target of targets) {
      execute("Update " + target.module, buildDatabaseUpdateEfArgs({
        ...target, migration, apiProjectDir: hostDir, noBuild: true,
      }));
    }
    if (!plan.migrationOnly) {
      rls("apply", ["--mode=enforce", ...(opts.confirm ? ["--confirm"] : [])]);
      if (plan.grants) rls("setup-dev-role", ["--grants-only"]);
      rls("verify");
      for (let pass = 1; pass <= plan.passes; pass++) {
        execute("Seed " + pass + "/" + plan.passes, ["run", "--no-build", "--no-launch-profile", "--",
          "--seed", "--seed-after-update", ...(opts.all ? [] : ["--seed-module=" + targets[0].module]),
          ...(plan.seed === "dev" ? ["--seed-dev"] : [])]);
      }
      if (plan.passes) rls("verify");
    }
    let applied = 0;
    for (const target of targets) {
      const rows = list(target);
      const end = migration === undefined ? rows.length - 1 : migration === "0" ? -1 :
        rows.findIndex(r => r.id === migration || r.name === migration);
      if ((end < 0 && migration !== "0") || rows.some((r, index) => r.applied !== (index <= end)))
        throw new Error("Migration status does not match the requested target.");
      applied += end + 1;
    }
    console.log("Verified " + targets.length + " targets, " + applied + " migrations applied, " +
      plan.passes + " seed passes, " + warnings + " compiler warning lines.");
  } catch (error) {
    const child = error as { stdout?: string; stderr?: string; message?: string };
    const sqlState = [child.stdout, child.stderr].join("\n").match(/(?:PostgresException[^\n]*?:\s*|SQLSTATE(?:\s*[:=])?\s*)([0-9A-Z]{5})\b/i)?.[1];
    const reasons: Record<string, string> = {
      "23505": "duplicate key violates a unique constraint",
      "23503": "foreign key constraint violation",
      "23502": "required column is null",
      "42501": "insufficient privileges",
      "42P01": "missing relation",
    };
    const diagnostics = (opts.verbose || opts.showErrors) && [child.stdout, child.stderr]
      .join("\n").split(/\r?\n/)
      .filter(line => /\berror [A-Z]+\d+\b|permission denied for (schema|table)|\bat [\w.]+\(/i.test(line))
      .filter(line => !/password|pwd\s*=|secret|token|credential|user id|connectionstring|api[_-]?key|bearer|:\/\//i.test(line))
      .slice(0, opts.verbose ? 20 : 5).map(line => line.slice(0, 400)).join("\n");
    const detail = sqlState ? "SQLSTATE " + sqlState + " " + (reasons[sqlState] ?? "database error")
      : diagnostics || (child.stdout !== undefined || child.stderr !== undefined
      ? ((child.stdout ?? "") + (child.stderr ?? "")).match(/(?:error [A-Z]+\d+|permission denied for (?:schema|table) \w+|[A-Z]\w+Exception|[A-Z]{2,5}\d{4,5})/i)?.[0] ?? "dotnet exited unsuccessfully"
      : child.message);
    throw new Error(stage + " failed. " + detail + " Correct the cause and rerun the same scope.");
  } finally {
    try {
      if (readFileSync(lock, "utf8") === String(process.pid)) unlinkSync(lock);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") console.warn("Check update lock " + lock);
    }
  }
}
