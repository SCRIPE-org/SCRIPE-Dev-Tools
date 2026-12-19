/**
 * SCRIPE CLI -- Architecture Compliance Audit Command
 *
 * Usage:
 *   scripe arch-check                          # Full deep scan
 *   scripe arch-check --target frontend        # Frontend only
 *   scripe arch-check --target backend -m Identity  # Backend specific module
 *   scripe arch-check --depth quick            # Structure-only scan
 *   scripe arch-check --exclude docs,home      # Exclude modules
 *   scripe arch-check --rules FE-001,BE-007    # Specific rules only
 *   scripe arch-check --changed --base origin/development  # PR diff scope only
 *   scripe arch-check --export docx -o ./reports/   # Export DOCX
 *   scripe arch-check --json                   # Raw JSON output
 */

import chalk from "chalk";
import { publicRoute } from "../utils/frontend-routes.js";
import { createHash } from "crypto";
import { writeFileSync, readFileSync, mkdirSync, existsSync, readdirSync } from "fs";
import { basename, dirname, join, relative, resolve } from "path";
import { loadConfig } from "../config/scripe-config.js";
import * as print from "../utils/printer.js";
import { resolveChangedFiles } from "../utils/git-changed-files.js";
import { getActiveTheme } from "../ui/index.js";
import { buildFramedCardString } from "../ui/engine/cards.js";
import { renderScorecard } from "../ui/engine/scorecard.js";
import {
  type Violation,
  type ArchReport,
  type CachedDirEntry,
  type FrontendScanContext,
  type RouteOwnershipDiagnostics,
  buildFrontendRouteOwnershipMap,
  calculateScore,
  createIncompleteAuditViolation,
  discoverFrontendModules, scanFrontendFeature, scanFrontendNamingGovernance, scanFrontendTailwindContrast,
  discoverBackendModules, resolveBackendModuleControllerDirs, scanBackendModule, scanBackendNamingGovernance, scanBackendMigrationAndConfigParity,
  scanMobileApp,
} from "./arch-check-scanner.js";
import {
  filterViolationsByChangedFiles,
  normalizeComparisonPath,
  scanBackendSecurityGates,
  scanFrontendSecurityGates,
} from "./arch-check-security-rules.js";

interface ArchCheckCliOpts {
  target?: string;
  depth?: string;
  module?: string[];
  exclude?: string[];
  rules?: string[];
  changed?: boolean;
  base?: string;
  export?: string;
  output?: string;
  json?: boolean;
  fix?: boolean;
}

// ── Rendering helpers ─────────────────────────────────────────────

function severityIcon(s: string): string {
  return s === "critical" ? chalk.red("✖") : s === "warning" ? chalk.yellow("⚠") : chalk.blue("ℹ");
}

function scoreColor(score: number): typeof chalk {
  if (score >= 80) return chalk.green;
  if (score >= 50) return chalk.yellow;
  return chalk.red;
}

function scoreLabel(score: number): string {
  if (score >= 90) return "Excellent";
  if (score >= 80) return "Good";
  if (score >= 60) return "Needs Work";
  if (score >= 40) return "Poor";
  return "Critical";
}

function printViolation(v: Violation): void {
  const location = v.feature ? `${v.module}/${v.feature}` : v.module;
  console.log("");
  console.log(`    ${severityIcon(v.severity)} ${chalk.bold(v.id)}  ${chalk.gray(location)}`);
  console.log(`      ${v.message}`);
 if (v.file) console.log(` ${chalk.gray(` ${v.file}${v.line ? `:${v.line}` : ""}`)}`);
  if (v.actual) console.log(`      ${chalk.red(`Found: ${v.actual}`)}`);
  if (v.expected) console.log(`      ${chalk.green(`Expected: ${v.expected}`)}`);
 if (v.fix) console.log(` ${chalk.cyan(` ${v.fix}`)}`);
}

// ── Main Command ──────────────────────────────────────────────────

export function applyArchitectureFixes(
  violations: Violation[],
  frontendRoot: string
): { fixedCount: number; actions: string[]; advisories: string[] } {
  let fixedCount = 0;
  const actions: string[] = [];
  const advisories: string[] = [];

  for (const v of violations) {
    try {
      const ruleId = v.rule.split(":")[0];

      // 1. FE-015: Missing index.ts barrel export at module root
      if (ruleId === "FE-015") {
        const modRoot = join(frontendRoot, "src", "modules", v.module);
        const indexPath = join(modRoot, "index.ts");
        if (existsSync(modRoot) && !existsSync(indexPath)) {
          const entries = readdirSync(modRoot, { withFileTypes: true });
          const exportsList: string[] = [];
          if (existsSync(join(modRoot, "di.ts"))) {
            exportsList.push(`export * from "./di";`);
          }
          for (const e of entries) {
            if (e.isDirectory() && !e.name.startsWith("_") && existsSync(join(modRoot, e.name, "index.ts"))) {
              exportsList.push(`export * from "./${e.name}";`);
            }
          }
          const barrelContent = exportsList.length > 0
            ? `${exportsList.join("\n")}\n`
            : `// Auto-generated barrel export for ${v.module}\nexport {};\n`;
          writeFileSync(indexPath, barrelContent, "utf-8");
          fixedCount++;
          actions.push(`[${v.id}] Created missing barrel export ${indexPath}`);
          continue;
        }
      }

      // 2. BE-022: Background Job DI Registration
      if (ruleId === "BE-022" && v.file && existsSync(v.file)) {
        const jobMatch = v.message.match(/Job class '(\w+)'/);
        if (jobMatch) {
          const jobName = jobMatch[1];
          let diContent = readFileSync(v.file, "utf-8");
          const concreteLine = `        services.AddScoped<${jobName}>();`;
          const factoryLine = `        services.AddScoped<IAutoRegisteredJob>(sp => sp.GetRequiredService<${jobName}>());`;
          if (!diContent.includes(`AddScoped<${jobName}>`)) {
            diContent = diContent.replace(
              /(\s*return\s+services\s*;)/,
              `\n${concreteLine}\n${factoryLine}$1`
            );
            writeFileSync(v.file, diContent, "utf-8");
            fixedCount++;
            actions.push(`[${v.id}] Registered ${jobName} + IAutoRegisteredJob factory delegate in ${v.file}`);
            continue;
          }
        }
      }

      // 3. BE-015: Virtual Navigation property
      if (ruleId === "BE-015" && v.file && existsSync(v.file) && v.actual && v.expected) {
        const content = readFileSync(v.file, "utf-8");
        if (content.includes(v.actual)) {
          writeFileSync(v.file, content.replace(v.actual, v.expected), "utf-8");
          fixedCount++;
          actions.push(`[${v.id}] Marked navigation property virtual in ${v.file}`);
          continue;
        }
      }

      // 4. BE-019: String property initialization
      if (ruleId === "BE-019" && v.file && existsSync(v.file) && v.actual && v.expected) {
        const content = readFileSync(v.file, "utf-8");
        if (content.includes(v.actual)) {
          writeFileSync(v.file, content.replace(v.actual, v.expected), "utf-8");
          fixedCount++;
          actions.push(`[${v.id}] Initialized string property with string.Empty in ${v.file}`);
          continue;
        }
      }

      // 5. BE-024: DateTime.Now -> DateTime.UtcNow
      if (ruleId === "BE-024" && v.file && existsSync(v.file)) {
        const content = readFileSync(v.file, "utf-8");
        const updated = content.replace(/\bDateTime\.Now\b/g, "DateTime.UtcNow");
        if (updated !== content) {
          writeFileSync(v.file, updated, "utf-8");
          fixedCount++;
          actions.push(`[${v.id}] Replaced DateTime.Now with DateTime.UtcNow in ${v.file}`);
          continue;
        }
      }

      // 6. BE-029: Sealed CQRS Handlers
      if (ruleId === "BE-029" && v.file && existsSync(v.file) && v.actual) {
        const content = readFileSync(v.file, "utf-8");
        const sealedLine = v.actual.replace(/\bpublic\s+class\s+/, "public sealed class ");
        if (sealedLine !== v.actual && content.includes(v.actual)) {
          writeFileSync(v.file, content.replace(v.actual, sealedLine), "utf-8");
          fixedCount++;
          actions.push(`[${v.id}] Marked CQRS Handler class as sealed in ${v.file}`);
          continue;
        }
      }

      // 7. FE-026: Exported Member JSDoc
      if (ruleId === "FE-026" && v.file && existsSync(v.file) && v.actual) {
        const content = readFileSync(v.file, "utf-8");
        if (content.includes(v.actual)) {
          writeFileSync(
            v.file,
            content.replace(v.actual, `/** Auto-documented exported member. */\n${v.actual}`),
            "utf-8"
          );
          fixedCount++;
          actions.push(`[${v.id}] Added JSDoc comment in ${v.file}`);
          continue;
        }
      }

      // 8. BE-032: Public Member XML Docs
      if (ruleId === "BE-032" && v.file && existsSync(v.file) && v.actual) {
        const content = readFileSync(v.file, "utf-8");
        if (content.includes(v.actual)) {
          writeFileSync(
            v.file,
            content.replace(v.actual, `/// <summary>Auto-documented public type.</summary>\n${v.actual}`),
            "utf-8"
          );
          fixedCount++;
          actions.push(`[${v.id}] Added XML doc summary in ${v.file}`);
          continue;
        }
      }

      if (v.fix) {
        advisories.push(`[${v.id}] ${v.message} -> ${v.fix}`);
      }
    } catch {
      // Ignore individual file write errors during auto-remediation
    }
  }

  return { fixedCount, actions, advisories };
}

export async function archCheckCommand(opts: ArchCheckCliOpts): Promise<void> {
  const config = loadConfig();
  const scripeRoot = process.cwd();

  if (!opts.json) {
    console.log("");
    console.log(chalk.bold("️ SCRIPE Architecture Compliance Auditor"));
    console.log(chalk.gray("━".repeat(50)));
    console.log("");
  }

  const target = (opts.target as "all" | "frontend" | "backend" | "mobile") ?? "all";
  const depth  = (opts.depth  as "quick" | "standard" | "deep") ?? "deep";

  if (!opts.json) {
    console.log(chalk.gray(`  Target: ${chalk.white(target)}  |  Depth: ${chalk.white(depth)}`));
    if (opts.module?.length)  console.log(chalk.gray(`  Modules: ${chalk.white(opts.module.join(", "))}`));
    if (opts.exclude?.length) console.log(chalk.gray(`  Exclude: ${chalk.white(opts.exclude.join(", "))}`));
    console.log("");
    console.log(chalk.gray("  Scanning..."));
    console.log("");
  }

  const startTime = Date.now();
  const allViolations: Violation[] = [];
  const moduleScores: ArchReport["modules"] = [];

  const seenViolationKeys = new Set<string>();
  const pushDeduped = (bucket: Violation[], items: Violation[]) => {
    for (const v of items) {
      const normFile = v.file ? normalizeComparisonPath(v.file) : "";
      const key = `${v.rule}|${normFile}|${v.line ?? 0}|${v.actual ?? ""}|${v.message}`;
      if (seenViolationKeys.has(key)) continue;
      seenViolationKeys.add(key);
      bucket.push(v);
    }
  };
  const appendExtraScores = (extra: Violation[], targetType: "frontend" | "backend") => {
    if (extra.length === 0) return;
    const grouped = new Map<string, Violation[]>();
    for (const v of extra) {
      const list = grouped.get(v.module) ?? [];
      list.push(v);
      grouped.set(v.module, list);
    }
    for (const [modKey, items] of grouped.entries()) {
      const s = calculateScore(items);
      const c = items.filter(v => v.severity === "critical").length;
      const w = items.filter(v => v.severity === "warning").length;
      const i = items.filter(v => v.severity === "info").length;
      moduleScores.push({
        module: modKey,
        target: targetType,
        score: s,
        criticalCount: c,
        warningCount: w,
        infoCount: i,
        featureScores: [{ feature: modKey, score: s, criticalCount: c, warningCount: w, infoCount: i }],
      });
    }
  };
  const rulesFilter = opts.rules?.length ? opts.rules.flatMap(r => r.split(",")) : null;
  const isChangedScoped = Boolean(opts.changed || opts.base);
  const changedByTarget: Partial<Record<"frontend" | "backend" | "mobile", string[]>> = {};
  const baseRefsByTarget: Partial<Record<"frontend" | "backend" | "mobile", string>> = {};

  if (isChangedScoped) {
    const scopeRoots: Array<{ key: "frontend" | "backend" | "mobile"; root: string }> = [];
    if ((target === "all" || target === "frontend") && existsSync(config.paths.frontend.root)) {
      scopeRoots.push({ key: "frontend", root: config.paths.frontend.root });
    }
    if ((target === "all" || target === "backend") && existsSync(config.paths.backend.root)) {
      scopeRoots.push({ key: "backend", root: config.paths.backend.root });
    }
    if ((target === "all" || target === "mobile") && existsSync(config.paths.mobile.root)) {
      scopeRoots.push({ key: "mobile", root: config.paths.mobile.root });
    }

    for (const { key, root } of scopeRoots) {
      try {
        const resolved = resolveChangedFiles({
          cwd: root,
          base: opts.base,
          includeDeleted: true,
          allowHeadFallback: false,
          excludeBuildDirs: false,
        });
        changedByTarget[key] = resolved.files;
        baseRefsByTarget[key] = resolved.baseRef;
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        if (opts.json) {
          console.log(JSON.stringify({ error: message, totalViolations: 0, bySeverity: { critical: 0, warning: 0, info: 0 } }, null, 2));
        } else {
          print.error(`Architecture check --changed failed (${key}): ${message}`);
        }
        process.exitCode = 2;
        return;
      }
    }

    if (!opts.json) {
      const totalChanged = Object.values(changedByTarget).reduce((acc, list) => acc + (list?.length ?? 0), 0);
      console.log(chalk.gray(`  Changed Scope: ${chalk.white(`${totalChanged} file(s)`)} ${opts.base ? `(base: ${opts.base})` : ""}`));
      console.log("");
    }
  }

  const rootByTarget: Record<"frontend" | "backend" | "mobile", string> = {
    frontend: config.paths.frontend.root,
    backend: config.paths.backend.root,
    mobile: config.paths.mobile.root,
  };

  const filterTargetList = (
    items: Violation[],
    targetKey: "frontend" | "backend" | "mobile"
  ): Violation[] => {
    const list = rulesFilter
      ? items.filter(v => v.rule.startsWith("ARCH-INCOMPLETE:") || rulesFilter.includes(v.rule.split(":")[0]))
      : items;
    if (!isChangedScoped) return list;
    return filterViolationsByChangedFiles(
      list,
      changedByTarget[targetKey] ?? [],
      rootByTarget[targetKey]
    );
  };

  const dirHasChangedFiles = (
    dirPath: string,
    changedFiles: string[] | undefined,
    rootDir: string
  ): boolean => {
    if (!changedFiles || changedFiles.length === 0) return false;
    const normDir = normalizeComparisonPath(dirPath, rootDir);
    return changedFiles.some((f) => {
      const nf = normalizeComparisonPath(f, rootDir);
      return nf === normDir || nf.startsWith(`${normDir}/`);
    });
  };

  try {
    // ── Frontend Scan ──
    if (
      (target === "all" || target === "frontend") &&
      (!isChangedScoped || (changedByTarget.frontend?.length ?? 0) > 0)
    ) {
      const feOwnershipDiagnostics: RouteOwnershipDiagnostics = {};
      const feDirCache = new Map<string, CachedDirEntry[]>();
      const frontendModules = discoverFrontendModules(config.paths.frontend.root);
      const needRouteOwnership =
        depth !== "quick" &&
        (!rulesFilter ||
          rulesFilter.includes("FE-032") ||
          rulesFilter.includes("FE-017") ||
          rulesFilter.includes("FE-022"));
      const FRONTEND_FEATURE_SCAN_RULES = new Set([
        "FE-001", "FE-002", "FE-003", "FE-004", "FE-005", "FE-006", "FE-007", "FE-008",
        "FE-009", "FE-010", "FE-011", "FE-012", "FE-013", "FE-015", "FE-016", "FE-017",
        "FE-018", "FE-019", "FE-020", "FE-021", "FE-022", "FE-023", "FE-024", "FE-025",
        "FE-026", "FE-027", "FE-030", "FE-031", "FE-032", "FE-033", "FE-034", "FE-037",
      ]);
      const needsFeatureScan =
        !rulesFilter || rulesFilter.some((r) => FRONTEND_FEATURE_SCAN_RULES.has(r));
      const frontendContext: FrontendScanContext = {
        routeOwnershipMap: needRouteOwnership
          ? buildFrontendRouteOwnershipMap(
              config.paths.frontend.root,
              frontendModules,
              feOwnershipDiagnostics,
              feDirCache
            )
          : new Map(),
        skipRouteOwnership: depth === "quick" || Boolean(rulesFilter && !rulesFilter.includes("FE-032")),
        skipPageRoutes:
          depth === "quick" ||
          Boolean(rulesFilter && !rulesFilter.includes("FE-017") && !rulesFilter.includes("FE-022")),
        rules: rulesFilter ?? undefined,
        dirCache: feDirCache,
      };
      const feExtra: Violation[] = [];
      if (feOwnershipDiagnostics.truncatedDir) {
        pushDeduped(feExtra, [
          createIncompleteAuditViolation("AppRoutes", feOwnershipDiagnostics.truncatedDir, "FE-INCOMPLETE-001"),
        ]);
      }
      const normRoutesDir = normalizeComparisonPath(join(config.paths.frontend.root, "src", "routes"), config.paths.frontend.root);
      const normAppDir = normalizeComparisonPath(
        join(config.paths.frontend.root, "src", "app"),
        config.paths.frontend.root
      );
      const tsconfigPath = join(config.paths.frontend.root, "tsconfig.json");
      for (const mod of needsFeatureScan ? frontendModules : []) {
        if (opts.module?.length  && !opts.module.some(m => mod.module.toLowerCase().includes(m.toLowerCase()))) continue;
        if (opts.exclude?.some(e => mod.module.toLowerCase().includes(e.toLowerCase()))) continue;
        const featureHasChanges = (feat: (typeof mod.features)[number]) => {
          if (dirHasChangedFiles(feat.moduleRoot, changedByTarget.frontend, config.paths.frontend.root)) {
            return true;
          }
          const ownedRoutes = frontendContext.routeOwnershipMap.get(`${mod.module}::${feat.name}`) ?? [];
          if (
            ownedRoutes.some(
              (entry) =>
                (entry.usesAlias && dirHasChangedFiles(tsconfigPath, changedByTarget.frontend, config.paths.frontend.root)) ||
                entry.pagePaths.some((p) =>
                  dirHasChangedFiles(p, changedByTarget.frontend, config.paths.frontend.root)
                )
            )
          ) {
            return true;
          }
          if (!needRouteOwnership) return false;
          const nameLower = feat.name.toLowerCase();
          const pluralLower = `${nameLower}s`;
          return (changedByTarget.frontend ?? []).some((cf) => {
            const normCf = normalizeComparisonPath(cf, config.paths.frontend.root);
            if (normCf.startsWith(`${normRoutesDir}/`) && /\.tsx?$/.test(normCf)) {
              const name = publicRoute(normCf.slice(normRoutesDir.length + 1))?.split("/").at(-1)?.toLowerCase();
              return name === nameLower || name === pluralLower;
            }
            if (!normCf.startsWith(`${normAppDir}/`) || !normCf.endsWith("/page.tsx")) return false;
            const folderName = basename(dirname(normCf)).toLowerCase();
            return folderName === nameLower || folderName === pluralLower;
          });
        };
        if (isChangedScoped && !mod.features.some(featureHasChanges)) {
          continue;
        }

        const modViolations: Violation[] = [];
        const featureScores: ArchReport["modules"][0]["featureScores"] = [];

        for (const feat of mod.features) {
          if (isChangedScoped && !featureHasChanges(feat)) continue;
          const fv = filterTargetList(
            scanFrontendFeature(feat.srcPath, feat.name, mod.module, depth, feat.moduleRoot, frontendContext),
            "frontend"
          );
          pushDeduped(modViolations, fv);
          featureScores.push({
            feature: feat.name,
            score: calculateScore(fv),
            criticalCount: fv.filter(v => v.severity === "critical").length,
            warningCount:  fv.filter(v => v.severity === "warning").length,
            infoCount:     fv.filter(v => v.severity === "info").length,
          });
        }

        allViolations.push(...modViolations);
        moduleScores.push({
          module: mod.module, target: "frontend",
          score: calculateScore(modViolations),
          criticalCount: modViolations.filter(v => v.severity === "critical").length,
          warningCount:  modViolations.filter(v => v.severity === "warning").length,
          infoCount:     modViolations.filter(v => v.severity === "info").length,
          featureScores,
        });
      }

      if (!rulesFilter || rulesFilter.includes("FE-034")) {
        const feNaming = filterTargetList(
          scanFrontendNamingGovernance(config.paths.frontend.root, {
            includeModuleSrc: true,
            modules: opts.module,
            exclude: opts.exclude,
          }),
          "frontend"
        );
        pushDeduped(feExtra, feNaming);
      }
      if (depth !== "quick" && (!rulesFilter || rulesFilter.includes("FE-037"))) {
        const feTailwind = filterTargetList(
          scanFrontendTailwindContrast(config.paths.frontend.root, {
            includeModuleSrc: false,
            modules: opts.module,
            exclude: opts.exclude,
          }),
          "frontend"
        );
        pushDeduped(feExtra, feTailwind);
      }
      if (depth !== "quick") {
        let feSec = scanFrontendSecurityGates(config.paths.frontend.root, {
          modules: opts.module,
          exclude: opts.exclude,
          rules: rulesFilter ?? undefined,
        });
        const matchesFrontendFilter = (v: Violation, needles: string[]): boolean => {
          const paths = [
            ...(v.file ? [v.file] : []),
            ...(v.contributingFiles ?? []),
          ];
          const text = paths
            .map((p) => relative(config.paths.frontend.root, p).replace(/\\/g, "/"))
            .join(" ") + " " + v.module;
          return needles.some((n) => text.toLowerCase().includes(n.toLowerCase()));
        };
        if (opts.module?.length) {
          feSec = feSec.filter((v) => matchesFrontendFilter(v, opts.module!));
        }
        if (opts.exclude?.length) {
          feSec = feSec.filter((v) => !matchesFrontendFilter(v, opts.exclude!));
        }
        feSec = filterTargetList(feSec, "frontend");
        pushDeduped(feExtra, feSec);
      }
      allViolations.push(...feExtra);
      appendExtraScores(feExtra, "frontend");
    }

    // ── Backend Scan ──
    if (
      (target === "all" || target === "backend") &&
      (!isChangedScoped || (changedByTarget.backend?.length ?? 0) > 0)
    ) {
      const backendModules = discoverBackendModules(config.paths.backend.root);
      const modulesDir = join(config.paths.backend.root, "src", "Modules");

      for (const modName of backendModules) {
        if (opts.module?.length  && !opts.module.some(m => modName.toLowerCase().includes(m.toLowerCase()))) continue;
        if (opts.exclude?.some(e => modName.toLowerCase().includes(e.toLowerCase()))) continue;
        const modScanDirs = [
          join(modulesDir, modName),
          ...resolveBackendModuleControllerDirs(config.paths.backend.root, modName),
        ];
        if (
          isChangedScoped &&
          !modScanDirs.some((dir) =>
            dirHasChangedFiles(dir, changedByTarget.backend, config.paths.backend.root)
          )
        ) {
          continue;
        }

        const mv = filterTargetList(scanBackendModule(modulesDir, modName, depth, scripeRoot), "backend");
        const dedupedMv: Violation[] = [];
        pushDeduped(dedupedMv, mv);
        allViolations.push(...dedupedMv);
        const s = calculateScore(dedupedMv);
        const c = dedupedMv.filter(v => v.severity === "critical").length;
        const w = dedupedMv.filter(v => v.severity === "warning").length;
        const i = dedupedMv.filter(v => v.severity === "info").length;
        moduleScores.push({
          module: modName, target: "backend", score: s,
          criticalCount: c, warningCount: w, infoCount: i,
          featureScores: [{ feature: modName, score: s, criticalCount: c, warningCount: w, infoCount: i }],
        });
      }

      const beExtra: Violation[] = [];
      if (!rulesFilter || rulesFilter.includes("BE-036")) {
        const beNaming = filterTargetList(
          scanBackendNamingGovernance(config.paths.backend.root, {
            includeModules: false,
            modules: opts.module,
            exclude: opts.exclude,
          }),
          "backend"
        );
        pushDeduped(beExtra, beNaming);
      }
      const coreInfraDir = join(config.paths.backend.coreDir, "Core.Infrastructure");
      const includeCore =
        (!opts.module?.length || opts.module.some(m => m.toLowerCase() === "core")) &&
        !opts.exclude?.some(e => e.toLowerCase() === "core");
      if (depth !== "quick" && includeCore && existsSync(coreInfraDir)) {
        const coreBe043 = filterTargetList(
          scanBackendMigrationAndConfigParity(coreInfraDir, "Core"),
          "backend"
        );
        pushDeduped(beExtra, coreBe043);
      }
      if (depth !== "quick") {
        let beSec = scanBackendSecurityGates(config.paths.backend.root, { exclude: opts.exclude });
        const matchesBackendFilter = (v: Violation, needles: string[]): boolean => {
          const paths = [
            ...(v.file ? [v.file] : []),
            ...(v.contributingFiles ?? []),
          ];
          const text = paths
            .map((p) => relative(config.paths.backend.root, p).replace(/\\/g, "/"))
            .join(" ") + " " + v.module;
          return needles.some((n) => text.toLowerCase().includes(n.toLowerCase()));
        };
        if (opts.module?.length) {
          beSec = beSec.filter((v) => matchesBackendFilter(v, opts.module!));
        }
        if (opts.exclude?.length) {
          beSec = beSec.filter((v) => !matchesBackendFilter(v, opts.exclude!));
        }
        beSec = filterTargetList(beSec, "backend");
        pushDeduped(beExtra, beSec);
      }
      allViolations.push(...beExtra);
      appendExtraScores(beExtra, "backend");
    }

    // ── Mobile Scan (SCRIPE-Coach-App) ──
    if (
      (target === "all" || target === "mobile") &&
      (!isChangedScoped || (changedByTarget.mobile?.length ?? 0) > 0)
    ) {
      if (existsSync(config.paths.mobile.root)) {
        const mobViolations = filterTargetList(scanMobileApp(config.paths.mobile.root), "mobile");
        allViolations.push(...mobViolations);
        if (mobViolations.length > 0 || target === "mobile") {
          const ms = calculateScore(mobViolations);
          const mc = mobViolations.filter(v => v.severity === "critical").length;
          const mw = mobViolations.filter(v => v.severity === "warning").length;
          const mi = mobViolations.filter(v => v.severity === "info").length;
          moduleScores.push({
            module: "CoachApp", target: "mobile", score: ms,
            criticalCount: mc, warningCount: mw, infoCount: mi,
            featureScores: [{ feature: "CoachApp", score: ms, criticalCount: mc, warningCount: mw, infoCount: mi }],
          });
        }
      }
    }

    const durationMs = Date.now() - startTime;

    // ── Build report ──
    const feMods = moduleScores.filter(m => m.target === "frontend");
    const beMods = moduleScores.filter(m => m.target === "backend");
    const moMods = moduleScores.filter(m => m.target === "mobile");
    const feScore = feMods.length > 0 ? Math.round(feMods.reduce((s, m) => s + m.score, 0) / feMods.length) : null;
    const beScore = beMods.length > 0 ? Math.round(beMods.reduce((s, m) => s + m.score, 0) / beMods.length) : null;
    const moScore = moMods.length > 0 ? Math.round(moMods.reduce((s, m) => s + m.score, 0) / moMods.length) : null;
    const scores = [feScore, beScore, moScore].filter((s): s is number => s !== null);
    const overallScore = scores.length > 0 ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : 100;

    const totalChangedCount = Object.values(changedByTarget).reduce((acc, list) => acc + (list?.length ?? 0), 0);
    const scopeTargets: NonNullable<ArchReport["scope"]>["targets"] = isChangedScoped
      ? Object.fromEntries(
          Object.entries(changedByTarget).map(([k, list]) => [
            k,
            {
              baseRef: baseRefsByTarget[k as "frontend" | "backend" | "mobile"] ?? opts.base ?? "HEAD",
              changedFiles: list?.length ?? 0,
            },
          ])
        )
      : undefined;

    const report: ArchReport = {
      timestamp: new Date().toISOString(),
      duration_ms: durationMs,
      options: { target, depth, modules: opts.module, exclude: opts.exclude },
      scope: isChangedScoped
        ? {
            changed: true,
            baseRef: opts.base ?? Object.values(baseRefsByTarget).find(Boolean),
            scopedFileCount: totalChangedCount,
            targets: scopeTargets,
          }
        : { changed: false, scopedFileCount: 0 },
      overallScore,
      frontendScore: feScore,
      backendScore:  beScore,
      totalViolations: allViolations.length,
      bySeverity: {
        critical: allViolations.filter(v => v.severity === "critical").length,
        warning:  allViolations.filter(v => v.severity === "warning").length,
        info:     allViolations.filter(v => v.severity === "info").length,
      },
      modules:    moduleScores.sort((a, b) => a.score - b.score),
      violations: allViolations.sort((a, b) => {
        const sev: Record<string, number> = { critical: 0, warning: 1, info: 2 };
        return (sev[a.severity] ?? 2) - (sev[b.severity] ?? 2);
      }),
    };

    // ── JSON output ──
    if (opts.json) {
      console.log(JSON.stringify(report, null, 2));
      process.exitCode = report.bySeverity.critical > 0 ? 1 : 0;
      return;
    }

    // ── Themed Executive Scorecard ──
    const theme = getActiveTheme();
    renderScorecard({
      command: `scripe arch-check --target ${target} --depth ${depth}${isChangedScoped ? " --changed" : ""}`,
      durationMs: report.duration_ms,
      status: report.bySeverity.critical > 0 ? "error" : report.bySeverity.warning > 0 ? "warn" : "success",
      errorsCount: report.bySeverity.critical,
      warningsCount: report.bySeverity.warning,
      notes: [
        `Overall Compliance Score: ${report.overallScore}/100 (${scoreLabel(report.overallScore)})`,
        ...(isChangedScoped
          ? [
              `Scoped (--changed): ${totalChangedCount} changed file(s)${
                totalChangedCount === 0
                  ? " (0 changed files in scope — not an unscoped full-repo certification)"
                  : ""
              }`,
            ]
          : []),
        ...(report.frontendScore !== null ? [`Frontend Score: ${report.frontendScore}/100`] : []),
        ...(report.backendScore !== null ? [`Backend Score: ${report.backendScore}/100`] : []),
        `Total Violations Flagged: ${report.totalViolations} (${report.bySeverity.info} informational)`,
      ],
    }, theme);

    // ── Auto-Remediation (--fix) ──
    if (opts.fix && report.violations.length > 0) {
      console.log(chalk.cyan.bold("  ⚡ Architecture Auto-Remediation"));
      console.log(chalk.gray("  " + "─".repeat(50)));
      const { fixedCount, actions, advisories } = applyArchitectureFixes(report.violations, config.paths.frontend.root);
      for (const action of actions) {
        console.log(chalk.green(`  ✔ Fixed: ${action}`));
      }
      for (const advisory of advisories) {
        console.log(chalk.yellow(`  ℹ Manual action required: ${advisory}`));
      }
      if (fixedCount > 0) {
        console.log(chalk.cyan(`  ✨ Successfully remediated ${fixedCount} architecture violation(s).`));
        console.log("");
      } else if (advisories.length > 0) {
        console.log("");
      }
    }

    // ── Module table ──
    if (report.modules.length > 0) {
      console.log(chalk.bold("  Module Scores"));
      console.log(chalk.gray("  " + "─".repeat(60)));
 console.log(chalk.gray(` ${"Module".padEnd(25)} ${"Target".padEnd(10)} ${"Score".padEnd(8)} ${"".padEnd(5)} ${"".padEnd(5)} `));
      console.log(chalk.gray("  " + "─".repeat(60)));
      for (const m of report.modules) {
        const msc = scoreColor(m.score);
        console.log(`  ${chalk.white(m.module.padEnd(25))} ${m.target.padEnd(10)} ${msc.bold(String(m.score).padEnd(8))} ${String(m.criticalCount).padEnd(5)} ${String(m.warningCount).padEnd(5)} ${m.infoCount}`);
      }
      console.log(chalk.gray("  " + "─".repeat(60)));
      console.log("");
    }

    // ── Violations ──
    if (report.violations.length > 0) {
      const criticals = report.violations.filter(v => v.severity === "critical");
      if (criticals.length > 0) {
 console.log(chalk.red.bold(` CRITICAL VIOLATIONS (${criticals.length})`));
        console.log(chalk.gray("  " + "━".repeat(50)));
        for (const v of criticals) printViolation(v);
        console.log("");
      }
      const warnings = report.violations.filter(v => v.severity === "warning");
      if (warnings.length > 0) {
 console.log(chalk.yellow.bold(` WARNINGS (${warnings.length})`));
        console.log(chalk.gray("  " + "━".repeat(50)));
        for (const v of warnings) printViolation(v);
        console.log("");
      }
      const infos = report.violations.filter(v => v.severity === "info");
      if (infos.length > 0) {
 console.log(chalk.blue.bold(` INFO (${infos.length})`));
        console.log(chalk.gray("  " + "━".repeat(50)));
        for (const v of infos) printViolation(v);
        console.log("");
      }
    } else if (isChangedScoped) {
      if (totalChangedCount === 0) {
        console.log(chalk.yellow.bold(" ℹ No changed files matched the requested scope -- no files were scanned (not an unscoped full-compliance certification)."));
      } else {
        console.log(chalk.green.bold(` ✅ No violations found in changed scope (${totalChangedCount} file(s) scanned).`));
      }
      console.log("");
    } else {
      console.log(chalk.green.bold(" ✅ No violations found -- architecture is fully compliant!"));
      console.log("");
    }

    // ── Export ──
    if (opts.export) {
      const outputDir = resolve(opts.output ?? "./reports");
      if (!existsSync(outputDir)) mkdirSync(outputDir, { recursive: true });
      const dateStr = new Date().toISOString().slice(0, 10);
      const format  = opts.export.toLowerCase();
      const scopeBaseTag = (() => {
        const entries = Object.entries(baseRefsByTarget)
          .filter(([, ref]) => Boolean(ref))
          .sort(([a], [b]) => a.localeCompare(b));
        if (entries.length === 0) return "unscoped";
        const uniqueRefs = Array.from(new Set(entries.map(([, ref]) => ref!)));
        const rawSlug =
          (uniqueRefs.length === 1 ? uniqueRefs[0] : entries.map(([k, r]) => `${k}-${r}`).join("_"))
            .replace(/[^A-Za-z0-9._-]+/g, "-")
            .replace(/^-+|-+$/g, "")
            .slice(0, 40) || "ref";
        const digest = createHash("sha256")
          .update(JSON.stringify({ target, baseRefsByTarget }))
          .digest("hex")
          .slice(0, 8);
        return `${rawSlug}-${digest}`;
      })();
      const exportName = isChangedScoped
        ? `arch-report-changed-${scopeBaseTag}-${dateStr}.json`
        : `arch-report-${dateStr}.json`;

      if (format === "json") {
        const filePath = join(outputDir, exportName);
        writeFileSync(filePath, JSON.stringify(report, null, 2));
 console.log(chalk.green(` JSON report saved to: ${filePath}`));
      } else {
        console.log(chalk.yellow(`  ⚠️  DOCX/HTML export is available via Studio (scripe studio → Quality → Architecture Compliance → Export)`));
        const filePath = join(outputDir, exportName);
        writeFileSync(filePath, JSON.stringify(report, null, 2));
 console.log(chalk.green(` JSON fallback saved to: ${filePath}`));
      }
      console.log("");
    }

    process.exitCode = report.bySeverity.critical > 0 ? 1 : 0;

  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    print.error(`Architecture check failed: ${message}`);
    process.exitCode = 2;
  }
}
