/**
 * scripe locale Localization sub-commands
 *
 * locale stats Dashboard: key counts, parity %, health scores per module
 * locale fix-undefined Scaffold all undefined keys (used in code, not in any locale) into EN files
 * locale export Export the full audit JSON to a file
 */

import chalk from "chalk";
import { existsSync, writeFileSync, readFileSync } from "fs";
import { join, resolve } from "path";
import { loadConfig } from "../config/scripe-config.js";
import * as print from "../utils/printer.js";
import {
  discoverModuleLocales, extractDeepKeys, buildGlobalKeyMap, auditModule, scanUsedKeys,
  type LocaleModuleRecord, type ModuleAuditResult,
} from "../utils/locale-deep-validator.js";
import { buildBar, escapeRegex, findMatchingClose, injectKeyAtNamespace, buildNewNamespaceBlock } from "./locale-commands-helpers.js";

// ── Shared setup ──

async function setupAudit(filterModule?: string) {
  const config = loadConfig();
  const modulesDir = join(config.paths.frontend.root, "src", "modules");
  const coreLocalesDir = join(config.paths.frontend.root, "src", "core", "locales");
  const coreEnPath = join(coreLocalesDir, "en.ts");
  const coreArPath = join(coreLocalesDir, "ar.ts");
  const coreUiDir = join(config.paths.frontend.root, "src", "core");

  const moduleRecords = discoverModuleLocales(modulesDir, filterModule);

  const coreRecord: LocaleModuleRecord = {
    name: "core",
    enPath: existsSync(coreEnPath) ? coreEnPath : null,
    arPath: existsSync(coreArPath) ? coreArPath : null,
    enKeys: extractDeepKeys(coreEnPath),
    arKeys: extractDeepKeys(coreArPath),
    srcDirs: [coreUiDir],
  };

  const globalKeyMap = buildGlobalKeyMap(moduleRecords, coreRecord.enPath, coreRecord.arPath);

  const results: ModuleAuditResult[] = [];
  if (!filterModule) results.push(auditModule(coreRecord, globalKeyMap, []));
  for (const mod of moduleRecords) results.push(auditModule(mod, globalKeyMap, []));

  return { config, modulesDir, coreRecord, moduleRecords, globalKeyMap, results };
}

// ── locale stats ──

export async function localeStatsCommand(opts?: {
  module?: string;
  json?: boolean;
}): Promise<void> {
  print.header("Locale Health Dashboard", "");

  const { results, globalKeyMap, moduleRecords } = await setupAudit(opts?.module);

  const totalKeys = globalKeyMap.size;
  const totalModules = results.length;
  const totalMissingAr = results.reduce((s, r) => s + r.missingInAr.length, 0);
  const totalUndefined = results.reduce((s, r) => {
    return s + new Set(r.usage.undefinedKeys.map((u) => u.key)).size;
  }, 0);
  const totalDead = results.reduce((s, r) => s + r.usage.deadKeys.length, 0);
  const totalExtraAr = results.reduce((s, r) => s + r.extraInAr.length, 0);

  const healthyModules = results.filter(
    (r) => r.missingInAr.length === 0 && r.usage.undefinedKeys.length === 0
  ).length;

  const parityPercent =
    totalKeys > 0 ? Math.round(((totalKeys - totalMissingAr) / totalKeys) * 100) : 100;
  const usageHealth =
    totalKeys > 0 ? Math.round(((totalKeys - totalUndefined) / totalKeys) * 100) : 100;

  if (opts?.json) {
    console.log(
      JSON.stringify({
        summary: {
          totalModules,
          healthyModules,
          totalKeys,
          parityPercent,
          usageHealth,
          missingAr: totalMissingAr,
          undefinedKeys: totalUndefined,
          deadKeys: totalDead,
          extraInAr: totalExtraAr,
        },
        modules: results.map((r) => ({
          name: r.name,
 enKeys: r.missingInAr.length + r.extraInAr.length === 0 ? "" : "",
          missingAr: r.missingInAr.length,
          extraAr: r.extraInAr.length,
          undefinedUsed: new Set(r.usage.undefinedKeys.map((u) => u.key)).size,
          deadKeys: r.usage.deadKeys.length,
        })),
      }, null, 2)
    );
    return;
  }

  // ── Scorecard ──
  console.log(chalk.bold("  Platform Locale Scorecard"));
 console.log(chalk.dim(" "));
  console.log(`  ${chalk.bold("Total locale keys:")}     ${chalk.cyan(totalKeys.toLocaleString())}`);
  console.log(`  ${chalk.bold("Modules with locales:")} ${chalk.cyan(totalModules)}`);
  console.log(
    `  ${chalk.bold("Healthy modules:")}      ` +
      (healthyModules === totalModules
 ? chalk.green(`${healthyModules}/${totalModules} `)
        : chalk.yellow(`${healthyModules}/${totalModules}`))
  );
  console.log();
 console.log(chalk.bold(" Parity (ENAR)"));
 console.log(chalk.dim(" "));
  const parityBar = buildBar(parityPercent);
  console.log(
    `  ${parityBar} ${parityPercent >= 95 ? chalk.green(`${parityPercent}%`) : chalk.yellow(`${parityPercent}%`)}` +
 (totalMissingAr > 0 ? chalk.red(` ${totalMissingAr} missing`) : "")
  );
  console.log();
  console.log(chalk.bold("  Usage Integrity (all t() keys defined)"));
 console.log(chalk.dim(" "));
  const usageBar = buildBar(usageHealth);
  console.log(
    `  ${usageBar} ${usageHealth >= 95 ? chalk.green(`${usageHealth}%`) : chalk.red(`${usageHealth}%`)}` +
 (totalUndefined > 0 ? chalk.red(` ${totalUndefined} undefined`) : "")
  );
  console.log();

  // ── Per-module table ──
  console.log(chalk.bold("  Module Breakdown"));
  console.log(
    chalk.dim(
      `  ${"Module".padEnd(35)} ${"Missing AR".padEnd(12)} ${"Undefined".padEnd(12)} ${"Dead".padEnd(8)}`
    )
  );
 console.log(chalk.dim(" " + "".repeat(70)));

  for (const r of results.sort((a, b) => {
    // Sort worst first
    const aScore = a.missingInAr.length + new Set(a.usage.undefinedKeys.map((u: { key: string }) => u.key)).size;
    const bScore = b.missingInAr.length + new Set(b.usage.undefinedKeys.map((u: { key: string }) => u.key)).size;
    return bScore - aScore;
  })) {
    const uniqueUndefined = new Set(r.usage.undefinedKeys.map((u) => u.key)).size;
    const isHealthy = r.missingInAr.length === 0 && uniqueUndefined === 0;
 const icon = isHealthy ? chalk.green("") : r.missingInAr.length > 0 ? chalk.red("") : chalk.yellow(" ");

    const name = r.name.slice(0, 33).padEnd(35);
    const missing =
      r.missingInAr.length > 0
        ? chalk.red(String(r.missingInAr.length).padEnd(12))
 : chalk.dim(" ");
    const undef =
      uniqueUndefined > 0
        ? chalk.red(String(uniqueUndefined).padEnd(12))
 : chalk.dim(" ");
    const dead =
      r.usage.deadKeys.length > 0
        ? chalk.dim(String(r.usage.deadKeys.length).padEnd(8))
 : chalk.dim(" ");

    console.log(`  ${icon} ${name} ${missing} ${undef} ${dead}`);
  }

  console.log();
  if (totalDead > 0) {
 console.log(chalk.dim(` ${totalDead} dead keys (defined but never used) run: scripe validate-locales --unused`));
  }
  if (totalMissingAr > 0) {
 console.log(chalk.dim(` ${totalMissingAr} missing AR keys run: scripe validate-locales --fix`));
  }
  if (totalUndefined > 0) {
 console.log(chalk.dim(` ${totalUndefined} undefined keys run: scripe locale fix-undefined`));
  }
  if (totalMissingAr === 0 && totalUndefined === 0) {
 print.done("All locale files are healthy");
  }
}

// ── locale fix-undefined ──

/**
 * Scans all src files for t("key") calls that don't exist in any locale,
 * then scaffolds those keys into the correct module's EN locale file with
 * a `"[TODO]"` placeholder so translators can fill them in.
 *
 * This is the counterpart to `--fix` (which handles missing AR keys).
 * fix-undefined handles MISSING keys (used in code but not defined anywhere).
 */
export async function localeFixUndefinedCommand(opts?: {
  module?: string;
  dryRun?: boolean;
}): Promise<void> {
  print.header("Fix Undefined Locale Keys", "");

  const { moduleRecords, coreRecord, globalKeyMap, results } = await setupAudit(opts?.module);

  let totalFixed = 0;
  let totalSkipped = 0;

  for (const result of results) {
    const uniqueUndefined = new Map<string, { file: string; line: number }>();
    for (const u of result.usage.undefinedKeys) {
      if (!uniqueUndefined.has(u.key)) uniqueUndefined.set(u.key, u);
    }

    if (uniqueUndefined.size === 0) continue;

    // Find the locale record for this module
    const record =
      result.name === "core"
        ? coreRecord
        : moduleRecords.find((m) => m.name === result.name);

    if (!record?.enPath) {
 console.log(chalk.yellow(` ${result.name}: no EN file to write to skipping ${uniqueUndefined.size} keys`));
      totalSkipped += uniqueUndefined.size;
      continue;
    }

    console.log(`\n  ${chalk.bold(result.name)}`);
 console.log(chalk.dim(` ${uniqueUndefined.size} undefined key${uniqueUndefined.size !== 1 ? "s" : ""} ${record.enPath}`));

    if (opts?.dryRun) {
      for (const [key] of uniqueUndefined) {
        console.log(chalk.dim(`      + ${key}: "[TODO]"`));
      }
      totalFixed += uniqueUndefined.size;
      continue;
    }

    let enContent: string;
    try {
      enContent = readFileSync(record.enPath, "utf-8");
    } catch {
 console.log(chalk.red(` Cannot read ${record.enPath}`));
      continue;
    }

    // Group undefined keys by their top-level namespace
    // ── Keys like "admin.syncSuccess"  namespace "admin" ──
    // ── Keys like "tenant.days"  namespace "tenant" ──
    const byNamespace = new Map<string, string[]>();
    for (const [key] of uniqueUndefined) {
      const parts = key.split(".");
      const ns = parts[0];
      if (!byNamespace.has(ns)) byNamespace.set(ns, []);
      byNamespace.get(ns)!.push(key);
    }

    // For each key, try to inject into the correct location.
    // ── For keys that have a namespace matching an existing block  inject inside. ──
    // ── For completely new namespaces  append a new block before closing `};` ──
    let modified = enContent;
    let fixedCount = 0;

    for (const [ns, keys] of byNamespace) {
      // Check if namespace block exists
      const nsBlockPattern = new RegExp(`([\"']?${escapeRegex(ns)}[\"']?\\s*:\\s*\\{)`, "g");
      const hasBlock = nsBlockPattern.test(modified);

      if (hasBlock) {
        // Inject individual leaf keys inside the existing block
        for (const key of keys) {
          const parts = key.split(".");
          const leaf = parts[parts.length - 1];
          const injected = injectKeyAtNamespace(modified, key, `"[TODO] ${key}"`);
          if (injected !== null) {
            modified = injected;
            fixedCount++;
            console.log(chalk.dim(`      + ${key}: "[TODO]"`));
          } else {
            console.log(chalk.dim(`      ~ ${key}: could not inject (manual fix needed)`));
            totalSkipped++;
          }
        }
      } else {
        // ── New namespace  append a block for all keys in this namespace ──
        const block = buildNewNamespaceBlock(ns, keys);
        // Insert before the closing `};` at the end of the file
        const lastClose = modified.lastIndexOf("};");
        if (lastClose === -1) {
 console.log(chalk.yellow(` Could not find closing }; in EN file skipping namespace "${ns}"`));
          totalSkipped += keys.length;
          continue;
        }
        modified = modified.slice(0, lastClose) + block + modified.slice(lastClose);
        fixedCount += keys.length;
        for (const key of keys) {
          console.log(chalk.dim(`      + ${key}: "[TODO]"`));
        }
      }
    }

    if (fixedCount > 0) {
      try {
        writeFileSync(record.enPath, modified, "utf-8");
        print.fileAction("MODIFY", record.enPath, `+${fixedCount} TODO keys scaffolded`);
        totalFixed += fixedCount;
      } catch {
 console.log(chalk.red(` Failed to write ${record.enPath}`));
      }
    }
  }

  console.log();
  if (opts?.dryRun) {
    print.dryRunBanner();
    console.log(`  Would scaffold ${totalFixed} TODO keys into EN locale files`);
  } else if (totalFixed > 0) {
    print.done(
      `Scaffolded ${totalFixed} undefined keys as "[TODO]" in EN files` +
        (totalSkipped > 0 ? ` (${totalSkipped} needed manual fix)` : "")
    );
    console.log(chalk.dim("  Next steps:"));
    console.log(chalk.dim("  1. Fill in the [TODO] values in each EN file"));
    console.log(chalk.dim("  2. Run: scripe validate-locales --fix   (to propagate to AR)"));
    console.log(chalk.dim("  3. Hand AR files to your translator"));
  } else if (totalSkipped === 0) {
 print.success("No undefined keys found nothing to scaffold");
  }
}

// ── locale export ──

export async function localeExportCommand(opts?: {
  output?: string;
  module?: string;
}): Promise<void> {
  print.header("Exporting Locale Audit", "");

  const { results, globalKeyMap } = await setupAudit(opts?.module);

  const totalKeys = globalKeyMap.size;
  const totalMissingAr = results.reduce((s, r) => s + r.missingInAr.length, 0);
  const totalUndefined = results.reduce((s, r) => {
    return s + new Set(r.usage.undefinedKeys.map((u) => u.key)).size;
  }, 0);
  const totalDead = results.reduce((s, r) => s + r.usage.deadKeys.length, 0);

  const report = {
    generatedAt: new Date().toISOString(),
    summary: {
      totalKeys,
      totalModules: results.length,
      missingAr: totalMissingAr,
      undefinedKeys: totalUndefined,
      deadKeys: totalDead,
      healthy: totalMissingAr === 0 && totalUndefined === 0,
    },
    modules: results.map((r) => ({
      name: r.name,
      missingInAr: r.missingInAr,
      extraInAr: r.extraInAr,
      undefinedKeys: r.usage.undefinedKeys.map((u) => ({
        key: u.key,
        file: u.file,
        line: u.line,
      })),
      deadKeys: r.usage.deadKeys,
      crossModuleRefs: r.usage.crossModuleRefs.map((x) => ({
        key: x.key,
        file: x.file,
        definedIn: x.definedIn,
      })),
    })),
  };

  const outputPath = opts?.output
    ? resolve(opts.output)
    : resolve("locale-audit.json");

  writeFileSync(outputPath, JSON.stringify(report, null, 2), "utf-8");
  print.fileAction("CREATE", outputPath);
  print.done(
 `Locale audit exported ${outputPath}` +
      `\n  ${results.length} modules | ${totalMissingAr} missing AR | ${totalUndefined} undefined keys`
  );
}

// ── Helpers ──
