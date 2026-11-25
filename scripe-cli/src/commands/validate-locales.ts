/**
 * scripe validate-locales Deep locale health checker + auto-fixer
 *
 * Replaces the old flat regex-based parity checker with a fully accurate deep audit.
 *
 * NEW capabilities:
 * Full dot-path key extraction (admin.role.assigned, not just "role" or "assigned")
 * Usage audit finds t() keys used in code that don't exist in ANY locale
 * Cross-module reference tracking (informational)
 * Dead key detection (defined in locale, never used)
 * Core locale (en.ts ar.ts) validation
 * --fix actually writes missing keys to AR files
 * --deep enables full usage/definition cross-reference
 * --report outputs machine-readable JSON
 */

import chalk from "chalk";
import { loadConfig } from "../config/scripe-config.js";
import { existsSync } from "fs";
import { join } from "path";
import * as print from "../utils/printer.js";
import {
  discoverModuleLocales, extractDeepKeys, buildGlobalKeyMap, auditModule, validateDocsLocales,
  type LocaleModuleRecord, type ModuleAuditResult,
} from "../utils/locale-deep-validator.js";
import { renderResults, applyFixes, renderWhatWouldFix, buildReport } from "./validate-locales-helpers.js";

// ── Command Entry Point ──

export async function validateLocalesCommand(opts?: {
  docs?: boolean;
  module?: string;
  fix?: boolean;
  deep?: boolean;
  unused?: boolean;
  missing?: boolean;
  report?: boolean;
  dryRun?: boolean;
}): Promise<void> {
  const config = loadConfig();
  const start = Date.now();

  print.header("Locale Deep Audit", "");

  const modulesDir = join(config.paths.frontend.root, "src", "modules");
  const coreLocalesDir = join(config.paths.frontend.root, "src", "core", "locales");
  const coreEnPath = join(coreLocalesDir, "en.ts");
  const coreArPath = join(coreLocalesDir, "ar.ts");
  const coreUiDir = join(config.paths.frontend.root, "src", "core");

  // ── 1. Discover all module locales ──
  const moduleRecords = discoverModuleLocales(modulesDir, opts?.module);

  if (moduleRecords.length === 0 && opts?.module) {
    print.error(`No locales found for module filter: "${opts.module}"`);
    process.exit(1);
  }

  // ── 2. Build core locale record ──
  const coreRecord: LocaleModuleRecord = {
    name: "core",
    enPath: existsSync(coreEnPath) ? coreEnPath : null,
    arPath: existsSync(coreArPath) ? coreArPath : null,
    enKeys: extractDeepKeys(coreEnPath),
    arKeys: extractDeepKeys(coreArPath),
    srcDirs: [coreUiDir],
  };

  // ── 3. Build global key map (all modules + core) ──
  const globalKeyMap = buildGlobalKeyMap(
    moduleRecords,
    coreRecord.enPath,
    coreRecord.arPath
  );

  console.log(
    chalk.dim(
      `  Discovered ${moduleRecords.length} module locale pairs ` +
        `| ${globalKeyMap.size} total keys in global registry`
    )
  );
  console.log();

  // ── 4. Run parity audit on all modules ──
  const results: ModuleAuditResult[] = [];

  // Core parity (always run unless filtering a specific module)
  if (!opts?.module) {
    results.push(auditModule(coreRecord, globalKeyMap, []));
  }

  // Module parity
  for (const mod of moduleRecords) {
    results.push(auditModule(mod, globalKeyMap, []));
  }

  // ── 5. Docs locales (optional) ──
  if (opts?.docs) {
    const docsRoot = config.paths.docs?.root ?? join(config.rootDir, "SCRIPE-Docs-Portal");
    const docsLocalesDir = join(docsRoot, "src", "locales");
    if (existsSync(docsLocalesDir)) {
      const docsDiffs = validateDocsLocales(docsLocalesDir);
      for (const diff of docsDiffs) {
        if (diff.lang === "ar") {
          results.push({
            name: diff.module,
            missingInAr: diff.missingKeys,
            extraInAr: [],
            usage: { undefinedKeys: [], crossModuleRefs: [], deadKeys: [] },
          });
        }
      }
    }
  }

  // ── 6. Render output ──
  const showDeep = opts?.deep || opts?.missing || opts?.unused;
  const hasProblem = renderResults(results, { showDeep, showUnused: opts?.unused });

  // ── 7. JSON report ──
  if (opts?.report) {
    const report = buildReport(results);
    console.log("\n" + JSON.stringify(report, null, 2));
    return;
  }

  // ── 8. Dry-run banner ──
  if (opts?.dryRun) {
    print.dryRunBanner();
    renderWhatWouldFix(results, moduleRecords, coreRecord);
    return;
  }

  // ── 9. Fix mode ──
  if (opts?.fix) {
    applyFixes(results, moduleRecords, coreRecord);
  }

  // ── 10. Final verdict ──
  if (!hasProblem) {
 print.done("All locale files are healthy", Date.now() - start);
  } else {
    if (!opts?.fix) {
      console.log(chalk.dim("\n  Run with --fix to auto-add missing AR keys"));
      console.log(chalk.dim("  Run with --deep to see usage/definition cross-reference"));
    }
    process.exit(1);
  }
}
