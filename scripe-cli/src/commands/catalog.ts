// ─── Catalog Synchronization Commands ─────────────────────────────
// scripe catalog discover / diff / sync — headless essential baseline reconciliation

import chalk from "chalk";
import { existsSync, mkdirSync, readFileSync, unlinkSync } from "fs";
import { join } from "path";
import { tmpdir } from "os";
import { randomUUID } from "crypto";
import { loadConfig } from "../config/scripe-config.js";
import { ensureRestore, resolveEnvironment } from "../utils/resolve-environment.js";
import { buildFramedCardString } from "../ui/engine/cards.js";
import { getActiveTheme } from "../ui/index.js";
import { execFile } from "child_process";

export interface CatalogDomainDiffDto {
  domain: string;
  codeCount: number;
  dbActiveCount: number;
  missingCount: number;
  modifiedCount: number;
  renamedCount: number;
  orphanedCount: number;
}

export interface CatalogDiffReportDto {
  generatedAtUtc: string;
  environment: string;
  hasDrift: boolean;
  totalChanges: number;
  domains: CatalogDomainDiffDto[];
  scripeInternalHealth: {
    tenantExists: boolean;
    isInternalKind: boolean;
    hasInternalEditionName: boolean;
    hasUnlimitedSettings: boolean;
    hasSuperAdminRole: boolean;
    internalRolePermissionCount: number;
    internalTenantPermissionCount: number;
    expectedEligiblePermissionCount: number;
    hasActiveLifetimeInternalSubscription: boolean;
    systemSuperAdminPermissionCount: number;
    expectedSystemSuperAdminPermissionCount: number;
    issues: string[];
  };
}

function runHostCatalogCommand(
  modeFlag: "--catalog-discover" | "--catalog-diff" | "--catalog-sync",
  opts: {
    env?: string;
    noBuild?: boolean;
    pruneOrphans?: boolean;
    dryRun?: boolean;
    failOnDrift?: boolean;
    json?: boolean;
  }
): Promise<{ status: number; payload: any; stdout: string; stderr: string }> {
  const config = loadConfig();
  const hostDir = config.paths.backend.hostDir;
  const apiCsproj = config.paths.backend.apiCsproj;

  ensureRestore();

  const outDir = join(tmpdir(), "scripe-catalog");
  if (!existsSync(outDir)) {
    mkdirSync(outDir, { recursive: true });
  }
  const outFile = join(outDir, `catalog-${randomUUID()}.json`);

  const args = [
    "run",
    "--project",
    apiCsproj,
    ...(opts.noBuild ? ["--no-build"] : []),
    "--no-launch-profile",
    "--",
    ...(modeFlag === "--catalog-discover" ? ["--environment", "Development"] : []),
    modeFlag,
    "--json",
    `--catalog-out=${outFile}`,
  ];
  if (opts.pruneOrphans) args.push("--prune-orphans");
  if (opts.dryRun) args.push("--dry-run");
  if (opts.failOnDrift) args.push("--fail-on-drift");

  const envVars: NodeJS.ProcessEnv = { ...process.env };
  if (modeFlag === "--catalog-discover") {
    envVars.ASPNETCORE_ENVIRONMENT = "Development";
    envVars.DOTNET_ENVIRONMENT = "Development";
  } else if (opts.env) {
    const envInfo = resolveEnvironment(opts.env);
    Object.assign(envVars, envInfo.envVars);
  }

  return new Promise((resolve) => {
    execFile(
      "dotnet",
      args,
      { cwd: hostDir, env: envVars, maxBuffer: 25 * 1024 * 1024 },
      (err, stdout, stderr) => {
        let payload: any = null;
        if (existsSync(outFile)) {
          try {
            payload = JSON.parse(readFileSync(outFile, "utf-8"));
          } catch {
            payload = null;
          }
          try {
            unlinkSync(outFile);
          } catch {
            // ignore cleanup failure
          }
        }
        const status = err && typeof (err as any).code === "number" ? (err as any).code : err ? 1 : 0;
        resolve({ status, payload, stdout: stdout || "", stderr: stderr || "" });
      }
    );
  });
}

function renderDiffCard(title: string, report: CatalogDiffReportDto): void {
  const theme = getActiveTheme();
  const lines: string[] = [
    `${theme.colors.muted("Environment :")} ${theme.colors.highlight(report.environment)}`,
    `${theme.colors.muted("Drift State :")} ${report.hasDrift ? chalk.yellow(`${report.totalChanges} pending change(s)`) : chalk.green("In Sync (0 changes)")}`,
    "",
  ];

  for (const d of report.domains) {
    const delta = `+${d.missingCount} ~${d.modifiedCount} >${d.renamedCount} -${d.orphanedCount}`;
    const state = d.missingCount + d.modifiedCount + d.renamedCount + d.orphanedCount > 0 ? chalk.yellow(delta) : chalk.green("✓ Synced");
    lines.push(`${theme.colors.text(d.domain.padEnd(18))} Code=${String(d.codeCount).padEnd(4)} DB=${String(d.dbActiveCount).padEnd(4)} ${state}`);
  }

  const h = report.scripeInternalHealth;
  lines.push("");
  lines.push(
    `${theme.colors.muted("SCRIPE Internal :")} Role=${h.internalRolePermissionCount}/${h.expectedEligiblePermissionCount}, TenantPool=${h.internalTenantPermissionCount}/${h.expectedEligiblePermissionCount}, SA=${h.systemSuperAdminPermissionCount}/${h.expectedSystemSuperAdminPermissionCount}, LifetimeSub=${h.hasActiveLifetimeInternalSubscription ? "Active" : "Missing"}`
  );
  if (h.issues.length > 0) {
    lines.push(`${chalk.red("Issues:")} ${h.issues.join("; ")}`);
  }

  console.log();
  console.log(buildFramedCardString(title, lines, theme));
  console.log();
}

export async function catalogDiscoverCommand(opts: { json?: boolean; noBuild?: boolean }): Promise<void> {
  const res = await runHostCatalogCommand("--catalog-discover", opts);
  if (!res.payload) {
    if (res.stderr) console.error(chalk.red(res.stderr.trim()));
    process.exit(res.status || 1);
  }
  if (opts.json) {
    console.log(JSON.stringify(res.payload, null, 2));
    return;
  }
  const s = res.payload.summary;
  const theme = getActiveTheme();
  const lines = [
    `Permissions      : ${s.permissions} (SCRIPE-Eligible: ${s.scripeInternalEligiblePermissions}, PlatformOnly: ${s.platformOnlyPermissions})`,
    `Features         : ${s.features} (across ${s.featureProviders} providers)`,
    `System Editions  : ${s.editions}`,
    `Workspaces/Menus : ${s.workspaces} workspaces, ${s.menuItems} menu items`,
    `Module Seeders   : ${s.moduleSeeders} IModuleSeeder registrations`,
  ];
  console.log();
  console.log(buildFramedCardString("SCRIPE ESSENTIAL CATALOG DISCOVERY", lines, theme));
  console.log();
}

export async function catalogDiffCommand(opts: { env?: string; json?: boolean; failOnDrift?: boolean; noBuild?: boolean }): Promise<void> {
  const res = await runHostCatalogCommand("--catalog-diff", opts);
  if (!res.payload) {
    if (res.stderr) console.error(chalk.red(res.stderr.trim()));
    process.exit(res.status || 1);
  }
  if (opts.json) {
    console.log(JSON.stringify(res.payload, null, 2));
  } else {
    renderDiffCard("SCRIPE ESSENTIAL CATALOG DIFF", res.payload);
  }
  if (opts.failOnDrift && res.payload.hasDrift) {
    process.exit(1);
  }
}

export async function catalogSyncCommand(opts: {
  env?: string;
  pruneOrphans?: boolean;
  dryRun?: boolean;
  confirm?: boolean;
  json?: boolean;
  noBuild?: boolean;
}): Promise<void> {
  const isProd = (opts.env || "").trim().toLowerCase() === "production" || (opts.env || "").trim().toLowerCase() === "prod";
  if (isProd && opts.pruneOrphans && !opts.dryRun && !opts.confirm) {
    console.error(chalk.red("✖ Refusing --prune-orphans against Production without --confirm. Run dry-run or pass --confirm explicitly."));
    process.exit(1);
  }

  const res = await runHostCatalogCommand("--catalog-sync", opts);
  if (!res.payload) {
    if (res.stderr) console.error(chalk.red(res.stderr.trim()));
    process.exit(res.status || 1);
  }
  if (opts.json) {
    console.log(JSON.stringify(res.payload, null, 2));
    return;
  }
  renderDiffCard(opts.dryRun ? "SCRIPE CATALOG SYNC DRY-RUN" : "SCRIPE CATALOG SYNC COMPLETE", res.payload.after);
}
