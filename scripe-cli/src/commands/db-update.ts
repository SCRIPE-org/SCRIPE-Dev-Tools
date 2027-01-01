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

function databaseSettings(host: string, environment: string) {
  const development = ["Local", "Development"].includes(environment);
  const base = readMergedConfig(host, development ? "Development" : environment, true).Database;
  // Design-time factories load local overrides last for development.
  const file = join(host, "appsettings.local.json");
  const local = development && existsSync(file)
    ? JSON.parse(stripJsonComments(readFileSync(file, "utf8").replace(/^\uFEFF/, ""))).Database : undefined;
  const variables = new Map(Object.entries(process.env).map(([k, v]) => [k.toLowerCase(), v]));
  const setting = (key: string) => variables.get("database__" + key.toLowerCase()) ?? local?.[key] ?? base?.[key];
  const mode = String(setting("Mode") ?? "Multi").toLowerCase();
  if (!["single", "multi"].includes(mode)) throw new Error("Invalid Database.Mode");
  return { mode, provider(module: string) {
    const key = "database__modules__" + module.toLowerCase() + "__provider";
    const specific = variables.get(key) ?? local?.Modules?.[module]?.Provider ?? base?.Modules?.[module]?.Provider;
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
  return fields.has("data source") && fields.has("user id") && !sqlKeys.some(k => fields.has(k))
    ? "Oracle" : "SqlServer";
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
    const diagnostics = (opts.verbose || opts.showErrors) && [child.stdout, child.stderr]
      .join("\n").split(/\r?\n/)
      .filter(line => /\berror [A-Z]+\d+\b|permission denied for (schema|table)|\bat [\w.]+\(/i.test(line))
      .filter(line => !/password|pwd\s*=|secret|token|credential|user id|connectionstring|api[_-]?key|bearer|:\/\//i.test(line))
      .slice(0, opts.verbose ? 20 : 5).map(line => line.slice(0, 400)).join("\n");
    const detail = diagnostics || (child.stdout !== undefined || child.stderr !== undefined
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
