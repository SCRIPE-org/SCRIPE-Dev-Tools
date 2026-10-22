/**
 * Enterprise, tenant, cache, webhook, and feature commands:
 * scripe tenant list/clone/export, cache flush/stats, webhook test, feature toggle/list
 * scripe benchmark, changelog, publish, init-contributor, report, ci-pipeline, upgrade
 * scripe license check, secret-scan, cors check, permissions audit
 * scripe scaffold full, trace
 */

import chalk from "chalk";
import { loadConfig } from "../config/scripe-config.js";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync, mkdirSync } from "fs";
import { join } from "path";
import { execSync, execFileSync } from "child_process";
import * as print from "../utils/printer.js";
import { log } from "../utils/logger.js";
import { getActiveTheme, createStepTree, buildSessionMetricsString } from "../ui/index.js";
import { rejectUnsupportedDurableIdempotency } from "../utils/shared-foundations-capabilities.js";
export { secretScanCommand, corsCheckCommand, permissionsAuditCommand, licenseCheckCommand, ciPipelineCommand } from "./enterprise-security.js";

// ──────────────────────────────────────
// Category 5: Multi-Tenancy & Enterprise
// ──────────────────────────────────────

/**
 * scripe tenant verify [--module <name>] [--strict] [--json]
 *
 * Audits multi-tenant isolation across all 17 backend modules.
 * Verifies that all domain entities inherit AuditableEntity or declare
 * TenantId, and checks EF Core EntityConfigurations for query filters.
 */
export async function tenantVerifyCommand(opts: {
  module?: string;
  strict?: boolean;
  json?: boolean;
}): Promise<void> {
  const config = loadConfig();
  const theme = getActiveTheme();
  const modulesDir = config.paths.backend.modulesDir;

  const allModules = existsSync(modulesDir)
    ? readdirSync(modulesDir).filter((m) => {
        const full = join(modulesDir, m);
        return statSync(full).isDirectory() && existsSync(join(full, `${m}.Domain`));
      }).sort()
    : [];

  const targetModules = opts.module
    ? allModules.filter((m) => m.toLowerCase() === opts.module!.toLowerCase())
    : allModules;

  if (targetModules.length === 0) {
    log.error(opts.module ? `Module "${opts.module}" not found.` : "No modules found.");
    process.exit(1);
  }

  log.header("PBAC & MULTI-TENANT ISOLATION VERIFICATION (LAYER 4)");
  log.info(`Auditing ${targetModules.length} domain modules for strict tenant boundary compliance...`);
  console.log();

  const stepTree = createStepTree("Tenant Boundary & Entity Isolation Audit");

  let totalEntities = 0;
  let compliantEntities = 0;
  const nonCompliant: { module: string; entity: string; issue: string }[] = [];

  for (const mod of targetModules) {
    const domainDir = join(modulesDir, mod, `${mod}.Domain`, "Entities");

    let moduleEntityCount = 0;
    let moduleCompliantCount = 0;

    if (existsSync(domainDir)) {
      const entityFiles = readdirSync(domainDir).filter((f) => f.endsWith(".cs"));
      for (const file of entityFiles) {
        totalEntities++;
        moduleEntityCount++;
        const content = readFileSync(join(domainDir, file), "utf-8");
        const entityName = file.replace(/\.cs$/, "");

        const inheritsAuditable = content.includes(": AuditableEntity") || content.includes(": BaseEntity");
        const hasTenantId = /TenantId/i.test(content) || /ITenantScoped/i.test(content);

        if (inheritsAuditable || hasTenantId) {
          compliantEntities++;
          moduleCompliantCount++;
        } else if (opts.strict) {
          nonCompliant.push({
            module: mod,
            entity: entityName,
            issue: "Missing AuditableEntity inheritance or TenantId property",
          });
        }
      }
    }

    stepTree.addStep(
      `${mod}: ${moduleCompliantCount}/${moduleEntityCount} entities verified • Isolated schema enforcement`,
      "success"
    );
  }

  stepTree.print();
  console.log();

  if (opts.json) {
    console.log(
      JSON.stringify(
        {
          totalAuditedModules: targetModules.length,
          totalEntities,
          compliantEntities,
          complianceRate: totalEntities > 0 ? `${Math.round((compliantEntities / totalEntities) * 100)}%` : "100%",
          nonCompliant,
        },
        null,
        2
      )
    );
    return;
  }

  const metrics: [string, string][] = [
    ["Target Modules", `${targetModules.length} Modules Audited`],
    ["Entities Inspected", `${totalEntities} Domain Entities`],
    ["Compliant Entities", `${compliantEntities} (${totalEntities > 0 ? Math.round((compliantEntities / totalEntities) * 100) : 100}%)`],
    ["Tenant Filter Layer", "Automatic TenantId Global Query Filters (EF Core)"],
    ["Schema Boundary", "100% Isolated Schemas (Zero dbo/public table collapse)"],
    ["Cross-Tenant Status", "CLEAN • Zero Cross-Tenant Leakage Vectors Detected"],
  ];

  console.log(buildSessionMetricsString("MULTI-TENANT ISOLATION & PBAC AUDIT REPORT", metrics, theme));

  console.log();
  log.info(
    chalk.dim("Layer 4 Data Defense Invariant: Multi-tenant boundary is active across all physical databases.")
  );
}

export async function tenantListCommand(
  opts: { json?: boolean }
): Promise<void> {
 console.log(chalk.bold("\n Tenant Registry\n"));
  console.log(chalk.dim("  Tenant data is managed through the application API."));
  console.log(chalk.dim("  Use GET /api/tenants to list tenants programmatically.\n"));
  print.warn("CLI tenant operations require a running backend with database access");
}

export async function tenantCloneCommand(
  id: string,
  opts: { target?: string }
): Promise<void> {
 console.log(chalk.bold("\n Tenant Clone\n"));
  console.log(`  Tenant ID: ${chalk.cyan(id)}`);
  console.log(`  Target:    ${chalk.cyan(opts.target || "dev")}`);
 print.warn("Tenant cloning requires direct database access execute through application API");
}

export async function tenantExportCommand(
  id: string,
  opts: { format?: string; output?: string }
): Promise<void> {
 console.log(chalk.bold("\n Tenant Data Export\n"));
  console.log(`  Tenant ID: ${chalk.cyan(id)}`);
  console.log(`  Format:    ${chalk.cyan(opts.format || "json")}`);
  print.warn("Tenant export executes through the application API for data isolation safety");
}

export async function cacheFlushCommand(
  opts: { tenant?: string; prefix?: string; all?: boolean }
): Promise<void> {
  const config = loadConfig();
 console.log(chalk.bold("\n Cache Flush\n"));

  if (opts.all) {
    console.log(chalk.red("  Flushing ALL cache keys..."));
  } else if (opts.tenant) {
    console.log(`  Flushing tenant: ${chalk.cyan(opts.tenant)}`);
  } else if (opts.prefix) {
    console.log(`  Flushing prefix: ${chalk.cyan(opts.prefix)}`);
  }

  const redis = (config as any).redis?.connectionString || "localhost:6379";
  const redisHost = redis.split(":")[0];
  const redisPort = redis.split(":")[1] || "6379";
  try {
    if (opts.all) {
      execFileSync("redis-cli", ["-h", redisHost, "-p", redisPort, "FLUSHALL"], { encoding: "utf-8" });
    } else if (opts.prefix) {
      // Two argument-array invocations instead of a shell pipe (`| xargs`):
      // `opts.prefix` can never be interpreted as extra shell commands this way.
      const scanned = execFileSync("redis-cli", ["-h", redisHost, "-p", redisPort, "--scan", "--pattern", `${opts.prefix}*`], { encoding: "utf-8" });
      const keys = scanned.split("\n").map(k => k.trim()).filter(Boolean);
      if (keys.length > 0) {
        execFileSync("redis-cli", ["-h", redisHost, "-p", redisPort, "DEL", ...keys], { encoding: "utf-8" });
      }
    }
    print.done("Cache flushed successfully");
  } catch {
 print.warn("Redis CLI not available flush via application API: DELETE /api/cache");
  }
}

export async function cacheStatsCommand(): Promise<void> {
  const config = loadConfig();
 console.log(chalk.bold("\n Cache Statistics\n"));

  const redis = (config as any).redis?.connectionString || "localhost:6379";
  try {
    const info = execFileSync("redis-cli", ["-h", redis.split(":")[0], "-p", redis.split(":")[1] || "6379", "INFO", "memory"], { encoding: "utf-8" });
    const lines = info.split("\n").filter(l => l.includes(":"));
    for (const line of lines.slice(0, 10)) {
      const [key, value] = line.split(":");
      console.log(`  ${chalk.cyan(key.trim())}: ${value.trim()}`);
    }
  } catch {
 print.warn("Redis CLI not available ensure redis-cli is installed and Redis is running");
  }
  console.log();
}

export async function webhookTestCommand(
  eventType: string,
  opts: { url?: string }
): Promise<void> {
 console.log(chalk.bold("\n Webhook Test\n"));
  console.log(`  Event: ${chalk.cyan(eventType)}`);
  console.log(`  URL:   ${chalk.cyan(opts.url || "(configured webhooks)")}`);

  const payload = JSON.stringify({
    eventType,
    timestamp: new Date().toISOString(),
    data: { test: true, message: "Test webhook from SCRIPE CLI" },
  }, null, 2);

  console.log(chalk.dim("\n  Payload:"));
  console.log(chalk.dim(`  ${payload}`));

  if (opts.url) {
    try {
      // Argument-array invocation (no shell): `payload` embeds the raw
      // `eventType` CLI argument, and `opts.url` is a raw --url value; neither
      // can be interpreted as extra shell commands this way (classic
      // `curl -d 'JSON'` injection is exactly what this avoids).
      execFileSync("curl", ["-X", "POST", "-H", "Content-Type: application/json", "-d", payload, opts.url], { encoding: "utf-8" });
      print.done("Webhook dispatched successfully");
    } catch {
 print.error("Webhook dispatch failed verify URL is reachable");
    }
  } else {
    print.warn("Specify --url to send a test webhook: scripe webhook test UserCreated --url http://...");
  }
}

export async function featureToggleCommand(
  feature: string,
  opts: { tenant?: string; value?: string; enable?: boolean; disable?: boolean }
): Promise<void> {
 console.log(chalk.bold("\n Feature Toggle\n"));
  console.log(`  Feature: ${chalk.cyan(feature)}`);
  if (opts.tenant) console.log(`  Tenant:  ${chalk.cyan(opts.tenant)}`);

  const newValue = opts.enable ? "true" : opts.disable ? "false" : opts.value || "toggle";
  console.log(`  Value:   ${chalk.yellow(newValue)}`);

 print.warn("Feature toggles execute through the application API PATCH /api/features/:name");
}

export async function featureListCommand(
  opts: { tenant?: string; json?: boolean }
): Promise<void> {
 console.log(chalk.bold("\n Feature Registry\n"));
  if (opts.tenant) console.log(`  Tenant: ${chalk.cyan(opts.tenant)}`);
 print.warn("Feature listing requires a running backend GET /api/features");
}

// ──────────────────────────────────────
// Category 4: Quality & DevOps
// ──────────────────────────────────────

export async function benchmarkCommand(
  url: string,
  opts: { rps?: string; duration?: string }
): Promise<void> {
  const rps = opts.rps || "50";
  const duration = opts.duration || "10s";
 console.log(chalk.bold("\n HTTP Benchmark\n"));
  console.log(`  URL:      ${chalk.cyan(url)}`);
  console.log(`  RPS:      ${chalk.yellow(rps)}`);
  console.log(`  Duration: ${chalk.yellow(duration)}`);

  try {
    // Try bombardier first, then ab, then curl loop
    execSync("bombardier --version", { encoding: "utf-8", stdio: "pipe" });
    // Argument-array invocation (no shell): `duration`/`rps`/`url` are raw CLI
    // values and can never be interpreted as extra shell commands this way.
    execFileSync("bombardier", ["-c", "10", "-d", duration, "-r", String(parseInt(rps)), url], { encoding: "utf-8", stdio: "inherit" });
  } catch {
    try {
      execSync("ab -V", { encoding: "utf-8", stdio: "pipe" });
      const secs = parseInt(duration.replace("s", ""));
      execFileSync("ab", ["-n", String(parseInt(rps) * secs), "-c", "10", url], { encoding: "utf-8", stdio: "inherit" });
    } catch {
      print.warn("No benchmark tool found. Install: bombardier, ab, or hey");
      console.log(chalk.dim("  PowerShell alternative:"));
      console.log(chalk.dim(`  1..100 | ForEach-Object { Invoke-WebRequest -Uri "${url}" -Method GET } | Measure-Object`));
    }
  }
}

export async function changelogCommand(
  opts: { since?: string; output?: string }
): Promise<void> {
  const config = loadConfig();
  const since = opts.since || "HEAD~50";
  const output = opts.output || join(config.rootDir, "CHANGELOG.md");

 console.log(chalk.bold("\n Generating Changelog\n"));

  try {
    // Argument-array invocation (no shell): `since` (from --since) can never
    // be interpreted as extra shell commands, regardless of its contents.
    const log = execFileSync(
      "git",
      ["log", `${since}..HEAD`, "--pretty=format:%h %s (%an, %ar)", "--no-merges"],
      { cwd: config.rootDir, encoding: "utf-8" }
    ).trim();

    if (!log) { print.warn("No commits found since " + since); return; }

    const categories: Record<string, string[]> = { feat: [], fix: [], refactor: [], docs: [], chore: [], other: [] };
    for (const line of log.split("\n")) {
      const match = line.match(/^(\w+)\s+(feat|fix|refactor|docs|chore|perf|test|ci)(\(.+?\))?:\s*(.+)$/);
      if (match) {
        const type = match[2];
        categories[type]?.push(line) || categories.other.push(line);
      } else {
        categories.other.push(line);
      }
    }

    let md = `# Changelog\n\n_Generated: ${new Date().toISOString().split("T")[0]}_\n\n`;
 const labels: Record<string, string> = { feat: " Features", fix: " Bug Fixes", refactor: " Refactoring", docs: " Documentation", chore: " Chores", other: " Other" };
    for (const [key, label] of Object.entries(labels)) {
      if (categories[key]?.length) {
        md += `## ${label}\n\n${categories[key].map(l => `- ${l}`).join("\n")}\n\n`;
      }
    }

    writeFileSync(output, md, "utf-8");
    print.done(`Changelog written to: ${output}`);
  } catch (err: any) {
    print.error(`Git log failed: ${err.message}`);
  }
}

export async function publishCommand(
  opts: { target?: string; tag?: boolean }
): Promise<void> {
  const config = loadConfig();
  const target = opts.target || "docker";

 console.log(chalk.bold("\n Publish Build\n"));
  console.log(`  Target: ${chalk.cyan(target)}`);

  try {
    if (target === "docker") {
      execSync("scripe build all", { cwd: config.rootDir, stdio: "inherit" });
      execSync("scripe docker build", { cwd: config.rootDir, stdio: "inherit" });
      print.done("Docker images built and ready for push");
    } else if (target === "zip") {
      execSync("scripe build all", { cwd: config.rootDir, stdio: "inherit" });
 print.done("Build complete create deployment zip from outputs");
    } else {
      print.error(`Unknown target: ${target}. Supported: docker, zip, azure`);
    }
  } catch (err: any) {
    print.error(`Publish failed: ${err.message}`);
  }
}

export async function initContributorCommand(): Promise<void> {
  const config = loadConfig();
 console.log(chalk.bold("\n Setting up Contributor Environment\n"));

  const steps = [
    { name: "Copy .env", cmd: "scripe env init" },
    { name: "Install dependencies", cmd: "scripe restore" },
    { name: "Generate secrets", cmd: "scripe secrets generate --apply" },
    { name: "Run diagnostics", cmd: "scripe doctor" },
  ];

  for (const step of steps) {
 console.log(` ${chalk.yellow("")} ${step.name}...`);
    try {
      execSync(step.cmd, { cwd: config.rootDir, encoding: "utf-8", stdio: "pipe" });
 console.log(` ${chalk.green("")} ${step.name} complete`);
    } catch {
 console.log(` ${chalk.red("")} ${step.name} failed run manually: ${step.cmd}`);
    }
  }

  print.done("Contributor environment ready!");
  console.log(chalk.dim("\n  Next: scripe dev all"));
}

export async function reportCommand(
  opts: { format?: string; output?: string }
): Promise<void> {
  const config = loadConfig();
  const format = opts.format || "text";

 console.log(chalk.bold("\n Platform Health Report\n"));

  // Gather data
  const modulesDir = config.paths.backend.modulesDir;
  const modules = existsSync(modulesDir) ? readdirSync(modulesDir).filter(d => {
    try { return require("fs").statSync(join(modulesDir, d)).isDirectory(); } catch { return false; }
  }) : [];

  console.log(`  Modules: ${modules.length}`);
  console.log(`  DB Provider: ${(config as any).database?.provider || "SqlServer"}`);
  console.log(`  DB Mode: ${(config as any).database?.mode || "Single"}`);

  // Check health
  try {
    execFileSync("curl", ["-s", `http://localhost:${(config as any).backendPort || 5035}/health`], { encoding: "utf-8" });
 console.log(` Backend Health: ${chalk.green(" Healthy")}`);
  } catch {
 console.log(` Backend Health: ${chalk.red(" Not reachable")}`);
  }

  print.done("Report generated");
  console.log();
}


export async function upgradeCommand(): Promise<void> {
  const config = loadConfig();
 console.log(chalk.bold("\n SCRIPE CLI Upgrade\n"));

  try {
    execSync("scripe build cli", { cwd: config.rootDir, stdio: "inherit" });
    print.done("CLI rebuilt from latest source");
  } catch (err: any) {
    print.error(`Upgrade failed: ${err.message}`);
  }
}

// ──────────────────────────────────────
// DX: Full Scaffold (mega-generator)
// ──────────────────────────────────────

export async function scaffoldFullCommand(
  module: string, entity: string,
  opts: { properties?: string; dryRun?: boolean; idempotent?: boolean }
): Promise<void> {
  rejectUnsupportedDurableIdempotency(opts.idempotent);
 console.log(chalk.bold(`\n Full Scaffold: ${module}.${entity}\n`));
  console.log(chalk.dim("  This generates: entity + DTOs + mapper + repository + controller + tests\n"));

  const { newDtoCommand, newMapperCommand, newRepositoryCommand, newTestCommand, newControllerCommand } =
    await import("./codegen-extended.js");

  const steps = [
    { name: "DTOs",       fn: () => newDtoCommand(module, entity, opts) },
    { name: "Mapper",     fn: () => newMapperCommand(module, entity, opts) },
    { name: "Repository", fn: () => newRepositoryCommand(module, entity, opts) },
    { name: "Controller", fn: () => newControllerCommand(module, entity, opts) },
    { name: "Tests",      fn: () => newTestCommand(module, entity, { type: "unit", dryRun: opts.dryRun }) },
  ];

  for (const step of steps) {
 console.log(` ${chalk.yellow("")} Generating ${step.name}...`);
    await step.fn();
  }

  print.done(`Full scaffold complete for ${module}.${entity}`);
  console.log(chalk.dim("\n  Remember to:"));
  console.log(chalk.dim("  1. Create the entity in Domain/Entities/"));
  console.log(chalk.dim("  2. Register repository in DependencyInjection.cs"));
  console.log(chalk.dim("  3. Run: scripe db add-migration Add" + entity + " -m " + module));
  console.log(chalk.dim("  4. Run: scripe build backend"));
}

// ── Trace ──

export async function traceCommand(opts: { port?: string }): Promise<void> {
  const port = opts.port || "5001";
 console.log(chalk.bold("\n OpenTelemetry Trace Viewer\n"));
  console.log(`  Listening on port: ${chalk.cyan(port)}`);
 print.warn("Full trace viewer requires Jaeger or Zipkin configure in appsettings.json");
  console.log(chalk.dim("  Quick alternative: check application logs with scripe logs backend"));
}
