/**
 * scripe check — Pre-push quality gate
 * Runs lint, format, build, test, and locale validation in sequence
 * powered by the SCRIPE UI Theme Engine.
 */

import chalk from "chalk";
import { analyzeViteBuild, asWarning } from "../ui/engine/vite-diagnostics.js";
import { renderWarningBox } from "../ui/engine/warning-box.js";
import { renderDiagnosticBox } from "../ui/engine/diagnostic-box.js";
import { loadConfig, resolveDiagnosticFlags } from "../config/scripe-config.js";
import { tryRun, tryRunFile } from "../utils/runner.js";
import { log } from "../utils/logger.js";
import { getActiveTheme, createStepTree } from "../ui/index.js";
import { extname, join } from "path";
import { existsSync, rmSync } from "fs";
import { isDockerRunning, checkBackendCoverage } from "../utils/coverage-checker.js";
import {
  ALL_TARGETS,
  describeStep,
  gatePlan,
  type QualityRoot,
  type ToolStep,
} from "../utils/quality-plan.js";
import { extensionsForRoot, resolveChangedFiles } from "../utils/git-changed-files.js";
import { checkPendingModelChanges } from "./db.js";
import { runDbSeed } from "./db-lifecycle.js";
import { resolveBackendTestFilter } from "./run-tests.js";
import {
  type CachedDirEntry,
  type FrontendScanContext,
  type RouteOwnershipDiagnostics,
  buildFrontendRouteOwnershipMap,
  createIncompleteAuditViolation,
  discoverBackendModules,
  discoverFrontendModules,
  scanBackendMigrationAndConfigParity,
  scanBackendNamingGovernance,
  scanFrontendFeature,
  scanFrontendNamingGovernance,
  scanFrontendTailwindContrast,
  type Violation,
} from "./arch-check-scanner.js";
import {
  filterViolationsByChangedFiles,
  normalizeComparisonPath,
  scanBackendModularMonolithBoundaries,
  scanBackendSecurityGates,
  scanFrontendSecurityGates,
} from "./arch-check-security-rules.js";

export const CHECK_ARCH_RULES = ["BE-008", "BE-036", "BE-043", "BE-044", "BE-045", "BE-050", "BE-051"] as const;

export const CHECK_FRONTEND_ARCH_RULES = [
  "FE-012",
  "FE-018",
  "FE-034",
  "FE-035",
  "FE-036",
  "FE-037",
  "FE-038",
  "FE-039",
  "FE-040",
  "FE-041",
  "FE-042",
  "FE-043",
  "FE-044",
  "FE-045",
  "FE-046",
  "FE-047",
  "FE-048",
  "FE-049",
  "FE-050",
  "FE-051",
] as const;

export interface BackendArchGateResult {
  ok: boolean;
  criticalCount: number;
  violations: Violation[];
}

export interface FrontendArchGateResult {
  ok: boolean;
  criticalCount: number;
  warningCount: number;
  violations: Violation[];
}

/**
 * Executes the mandatory static backend architecture & RLS security gates
 * (`BE-008`, `BE-036`, `BE-043`, `BE-044`, `BE-045`, `BE-050`, `BE-051`) as part of `scripe check`.
 */
export function runBackendArchSecurityGate(
  backendRoot: string,
  rules: readonly string[] = CHECK_ARCH_RULES
): BackendArchGateResult {
  const ruleSet = new Set(rules);
  const violations: Violation[] = [];

  if (ruleSet.has("BE-036")) {
    violations.push(
      ...scanBackendNamingGovernance(backendRoot, { includeModules: true }).filter(
        (v) => v.rule.startsWith("ARCH-INCOMPLETE:") || ruleSet.has(v.rule.split(":")[0])
      )
    );
  }

  if (ruleSet.has("BE-043")) {
    const coreInfraDir = join(backendRoot, "src", "Core", "Core.Infrastructure");
    if (existsSync(coreInfraDir)) {
      violations.push(
        ...scanBackendMigrationAndConfigParity(coreInfraDir, "Core").filter((v) =>
          ruleSet.has(v.rule.split(":")[0])
        )
      );
    }
    const modulesDir = join(backendRoot, "src", "Modules");
    for (const modName of discoverBackendModules(backendRoot)) {
      const modInfraDir = join(modulesDir, modName, `${modName}.Infrastructure`);
      if (existsSync(modInfraDir)) {
        violations.push(
          ...scanBackendMigrationAndConfigParity(modInfraDir, modName).filter((v) =>
            ruleSet.has(v.rule.split(":")[0])
          )
        );
      }
    }
  }

  if (ruleSet.has("BE-044") || ruleSet.has("BE-045")) {
    violations.push(
      ...scanBackendSecurityGates(backendRoot).filter((v) =>
        ruleSet.has(v.rule.split(":")[0])
      )
    );
  } else if (ruleSet.has("BE-008") || ruleSet.has("BE-050") || ruleSet.has("BE-051")) {
    violations.push(
      ...scanBackendModularMonolithBoundaries(backendRoot).filter((v) =>
        ruleSet.has(v.rule.split(":")[0])
      )
    );
  }

  const criticalCount = violations.filter((v) => v.severity === "critical").length;
  return {
    ok: criticalCount === 0,
    criticalCount,
    violations,
  };
}

/**
 * Executes the static frontend architecture, boundary, Tailwind v4, security, and
 * modernization gates (`FE-012`, `FE-018`, `FE-034`–`FE-051`) as part of `scripe check`.
 */
export function runFrontendArchSecurityGate(
  frontendRoot: string,
  rules: readonly string[] = CHECK_FRONTEND_ARCH_RULES,
  changedFiles?: readonly string[]
): FrontendArchGateResult {
  if (!existsSync(frontendRoot) || (changedFiles !== undefined && changedFiles.length === 0)) {
    return { ok: true, criticalCount: 0, warningCount: 0, violations: [] };
  }

  const ruleSet = new Set(rules);
  const collected: Violation[] = [];
  const seen = new Set<string>();
  const pushRuleFiltered = (items: Violation[]) => {
    for (const v of items) {
      if (!v.rule.startsWith("ARCH-INCOMPLETE:") && !ruleSet.has(v.rule.split(":")[0])) continue;
      const normFile = v.file ? normalizeComparisonPath(v.file) : "";
      const key = `${v.rule}|${normFile}|${v.line ?? 0}|${v.actual ?? ""}|${v.message}`;
      if (seen.has(key)) continue;
      seen.add(key);
      collected.push(v);
    }
  };

  const hasFeaturePass =
    ruleSet.has("FE-012") ||
    ruleSet.has("FE-018") ||
    ruleSet.has("FE-017") ||
    ruleSet.has("FE-022") ||
    ruleSet.has("FE-032");
  if (hasFeaturePass) {
    const feModules = discoverFrontendModules(frontendRoot);
    const needRouteOwnership =
      ruleSet.has("FE-032") || ruleSet.has("FE-017") || ruleSet.has("FE-022");
    const feOwnershipDiagnostics: RouteOwnershipDiagnostics = {};
    const feDirCache = new Map<string, CachedDirEntry[]>();
    const feContext: FrontendScanContext = {
      routeOwnershipMap: needRouteOwnership
        ? buildFrontendRouteOwnershipMap(frontendRoot, feModules, feOwnershipDiagnostics, feDirCache)
        : new Map(),
      skipRouteOwnership: !ruleSet.has("FE-032"),
      skipPageRoutes: !ruleSet.has("FE-017") && !ruleSet.has("FE-022"),
      rules,
      dirCache: feDirCache,
    };
    if (feOwnershipDiagnostics.truncatedDir) {
      pushRuleFiltered([
        createIncompleteAuditViolation("AppRoutes", feOwnershipDiagnostics.truncatedDir, "FE-INCOMPLETE-001"),
      ]);
    }
    for (const mod of feModules) {
      for (const feat of mod.features) {
        pushRuleFiltered(
          scanFrontendFeature(feat.srcPath, feat.name, mod.module, "deep", feat.moduleRoot, feContext)
        );
      }
    }
  }

  if (ruleSet.has("FE-034")) {
    pushRuleFiltered(scanFrontendNamingGovernance(frontendRoot, { includeModuleSrc: true }));
  }

  if (ruleSet.has("FE-037")) {
    pushRuleFiltered(scanFrontendTailwindContrast(frontendRoot, { includeModuleSrc: true }));
  }

  const needsSecurityGates = [
    "FE-035",
    "FE-036",
    "FE-038",
    "FE-039",
    "FE-040",
    "FE-041",
    "FE-042",
    "FE-043",
    "FE-044",
    "FE-045",
    "FE-046",
    "FE-047",
    "FE-048",
    "FE-049",
    "FE-050",
    "FE-051",
  ].some((r) => ruleSet.has(r));

  if (needsSecurityGates) {
    pushRuleFiltered(scanFrontendSecurityGates(frontendRoot, { rules }));
  }

  const finalViolations =
    changedFiles !== undefined
      ? filterViolationsByChangedFiles(collected, changedFiles, frontendRoot)
      : collected;
  const criticalCount = finalViolations.filter((v) => v.severity === "critical").length;
  const warningCount = finalViolations.filter((v) => v.severity === "warning").length;

  return {
    ok: criticalCount === 0,
    criticalCount,
    warningCount,
    violations: finalViolations,
  };
}

interface StepResult {
  name: string;
  ok: boolean;
  duration: number;
  error?: string;
}

export interface CheckCommandOptions {
  quick?: boolean;
  fix?: boolean;
  changed?: boolean;
  base?: string;
  json?: boolean;
  verifySeed?: boolean;
  skipDbDiff?: boolean;
  env?: string;
}

function runToolStep(step: ToolStep, cwd: string): { ok: boolean; output: string } {
  const isWindowsShellCmd = process.platform === "win32" && step.command === "pnpm";
  if (isWindowsShellCmd) {
    return tryRun(describeStep(step), { cwd });
  }
  return tryRunFile(step.command, step.args, { cwd });
}

export async function checkCommand(opts?: CheckCommandOptions): Promise<void> {
  const config = loadConfig();
  const theme = getActiveTheme();
  const start = Date.now();
  const results: StepResult[] = [];
  const stepTree = createStepTree("Universal Monorepo Quality Gate");
  let backendBuildOk = false;
  let frontendBuild: ReturnType<typeof analyzeViteBuild>;

  const isScoped = Boolean(opts?.changed || opts?.base);
  let changedFiles: Partial<Record<QualityRoot, string[]>> | undefined;
  let frontendArchChangedFiles: string[] | undefined;
  const resolvedBases: Partial<Record<QualityRoot, string>> = {};

  if (isScoped) {
    changedFiles = {};
    const rootMap: Record<QualityRoot, string> = {
      frontend: config.paths.frontend.root,
      docs: config.paths.docs.root,
      backend: config.paths.backend.root,
      mobile: config.paths.mobile.root,
    };
    for (const root of ALL_TARGETS) {
      try {
        if (root === "frontend") {
          // Resolve unfiltered architecture scope (including deleted boundary files and tracked bin/* files) once inside preflight.
          const resolvedArch = resolveChangedFiles({
            cwd: rootMap[root],
            base: opts?.base,
            includeDeleted: true,
            allowHeadFallback: false,
            excludeBuildDirs: false,
          });
          frontendArchChangedFiles = resolvedArch.files;
          const feExts = new Set(extensionsForRoot("frontend").map((e) => e.toLowerCase()));
          const lintIgnoredSegmentRe = /(^|\/)(bin|obj|node_modules|\.next|dist|dist-integration|build-server|\.tanstack|coverage)\//i;
          changedFiles[root] = resolvedArch.files.filter(
            (rel) =>
              !lintIgnoredSegmentRe.test(rel) &&
              feExts.has(extname(rel).toLowerCase()) &&
              existsSync(join(rootMap[root], rel))
          );
          resolvedBases[root] = resolvedArch.baseRef;
        } else {
          const resolved = resolveChangedFiles({
            cwd: rootMap[root],
            base: opts?.base,
            extensions: extensionsForRoot(root),
          });
          changedFiles[root] = resolved.files;
          resolvedBases[root] = resolved.baseRef;
        }
      } catch (err: any) {
        const message = err?.message || String(err);
        if (opts?.json) {
          console.log(
            JSON.stringify({ passed: false, error: message, results: [], totalTimeMs: Date.now() - start }, null, 2)
          );
        } else {
          log.diagnostic({
            title: "Scoped Gate Resolution Failed",
            offense: message,
            suggestion: "Pass a valid git ref with --base <ref> (e.g. origin/development).",
          });
        }
        process.exit(1);
      }
    }
  }

  const hasOxfmt = (rootDir: string): boolean => {
    const binName = process.platform === "win32" ? "oxfmt.cmd" : "oxfmt";
    return existsSync(join(rootDir, "node_modules", ".bin", binName)) || existsSync(join(config.rootDir, "node_modules", ".bin", binName));
  };
  const qualityPlan = gatePlan({
    fix: opts?.fix,
    solutionFile: config.paths.backend.solutionFile,
    changedFiles,
    oxfmtTargets: {
      frontend: hasOxfmt(config.paths.frontend.root),
      docs: hasOxfmt(config.paths.docs.root),
    },
  });

  const rootFor = (r: ToolStep["root"]) =>
    r === "frontend"
      ? config.paths.frontend.root
      : r === "docs"
        ? config.paths.docs.root
        : r === "mobile"
          ? config.paths.mobile.root
          : config.paths.backend.root;

  // Step 1: Lint — oxlint (frontend + docs) and Roslynator (backend)
  {
    const s = Date.now();
    const runs = qualityPlan.lint.map((step) => ({ step, res: runToolStep(step, rootFor(step.root)) }));
    const failedRuns = runs.filter((r) => !r.res.ok);
    const failed = failedRuns.map((r) => r.step.title);

    const ok = failed.length === 0;
    const dur = Date.now() - s;
    const detailSnippet = failedRuns
      .map((r) => r.res.output?.split(/\r?\n/).slice(0, 8).join("\n"))
      .filter(Boolean)
      .join("\n---\n");
    results.push({
      name: "Lint",
      ok,
      duration: dur,
      error: !ok
        ? `oxlint/Roslynator reported violations in: ${failed.join(", ")}${detailSnippet ? `\n${detailSnippet}` : ""}`
        : undefined,
    });
    const lintScope = isScoped
      ? `oxlint scoped vs ${resolvedBases.frontend || "base"} + Roslynator`
      : "Frontend + Docs + Backend";
    stepTree.addStep(`oxlint & Roslynator Code Analysis (${lintScope})`, ok ? "success" : "error", `${(dur / 1000).toFixed(1)}s`);
  }

  // Step 2: Format check — oxfmt (TypeScript, when installed) + CSharpier (C#).
  {
    const s = Date.now();
    const backendCount = changedFiles?.backend?.length ?? 0;
    const backendBase = resolvedBases.backend || opts?.base || "base";

    if (isScoped && qualityPlan.format.length === 0) {
      const dur = Date.now() - s;
      results.push({ name: "Format", ok: true, duration: dur });
      stepTree.addStep(
        `Formatting Verification (0 changed files vs ${backendBase})`,
        "info",
        `${(dur / 1000).toFixed(1)}s`
      );
    } else {
      const runs = qualityPlan.format.map((step) => ({ step, res: runToolStep(step, rootFor(step.root)) }));
      const failedRuns = runs.filter((r) => !r.res.ok);
      const ok = failedRuns.length === 0;
      const dur = Date.now() - s;
      const detailSnippet = failedRuns
        .map((r) => r.res.output?.split(/\r?\n/).slice(0, 8).join("\n"))
        .filter(Boolean)
        .join("\n---\n");
      results.push({
        name: "Format",
        ok,
        duration: dur,
        error: !ok
          ? `Formatting deviations found in: ${failedRuns.map((r) => r.step.title).join(", ")}${detailSnippet ? `\n${detailSnippet}` : ""}`
          : undefined,
      });
      const formatLabel = isScoped
        ? `Formatting Verification (Backend ${backendCount} changed file${backendCount === 1 ? "" : "s"} vs ${backendBase}, ${qualityPlan.format.length} batch${qualityPlan.format.length === 1 ? "" : "es"})`
        : "Formatting Verification (oxfmt + CSharpier)";
      stepTree.addStep(formatLabel, ok ? "success" : "error", `${(dur / 1000).toFixed(1)}s`);
    }
  }

  // Step 3: Build
  {
    const s = Date.now();
    const be = tryRun(`dotnet build "${config.paths.backend.solutionFile}" --no-restore`, { cwd: config.paths.backend.root });
    // Capture stderr on success as well. Vite writes its recommendations there.
    const fe = tryRun("pnpm run build 2>&1 && pnpm run typecheck 2>&1", { cwd: config.paths.frontend.root });
    frontendBuild = analyzeViteBuild(fe.output.split(/[\r\n]+/));
    if (!fe.ok && !frontendBuild.errors.length) frontendBuild.errors.push("Frontend build or type check failed. Run scripe build frontend and pnpm typecheck.");
    const docs = tryRun("pnpm run build", { cwd: config.paths.docs.root });

    const ok = be.ok && fe.ok && docs.ok;
    backendBuildOk = be.ok;
    const dur = Date.now() - s;
    results.push({ name: "Build", ok, duration: dur, error: !ok ? "Backend, frontend, or docs compilation failure" : undefined });
    stepTree.addStep("Solution Build (Backend + Frontend + Docs)", ok ? "success" : "error", `${(dur / 1000).toFixed(1)}s`);
  }

  // Step 4: Tests (skip if --quick)
  if (!opts?.quick) {
    const s = Date.now();
    const resultsDir = join(config.paths.backend.root, "TestResults");
    if (existsSync(resultsDir)) {
      rmSync(resultsDir, { recursive: true, force: true });
    }

    const dockerRunning = isDockerRunning();
    const filterRes = resolveBackendTestFilter(dockerRunning);
    const backendTestArgs = [
      "test",
      config.paths.backend.solutionFile,
      "--no-build",
      "--collect:XPlat Code Coverage",
      "--results-directory",
      "TestResults",
    ];
    if (filterRes.filter) {
      backendTestArgs.push("--filter", filterRes.filter);
    }

    const be = tryRunFile("dotnet", backendTestArgs, { cwd: config.paths.backend.root });
    const fe = tryRun("pnpm run test run", { cwd: config.paths.frontend.root });
    const docs = tryRun("pnpm exec vitest run", { cwd: config.paths.docs.root });

    let testsOk = be.ok && fe.ok && docs.ok;
    let coverageError: string | undefined;

    if (be.ok) {
      const report = checkBackendCoverage(resultsDir, 80.0);
      if (!report.passed) {
        testsOk = false;
        coverageError = `Coverage gate failed: ${report.percent.toFixed(2)}% < 80%`;
      }
    }

    const dur = Date.now() - s;
    results.push({ name: "Tests", ok: testsOk, duration: dur, error: coverageError });
    stepTree.addStep(
      `Test Suites & 80% Coverage Gate${filterRes.label}`,
      testsOk ? "success" : "error",
      `${(dur / 1000).toFixed(1)}s`
    );
  } else {
    results.push({ name: "Tests", ok: true, duration: 0 });
    stepTree.addStep("Test Suites (Skipped via --quick)", "info", "0.0s");
  }

  // Step 5: Locale validation
  {
    const s = Date.now();
    try {
      const { validateLocalesCommand } = await import("./validate-locales.js");
      let localeOk = true;
      const oldExit = process.exit.bind(process);
      (process as any).exit = (code?: number) => {
        if (code !== 0) localeOk = false;
      };
      await validateLocalesCommand({ missing: true });
      (process as any).exit = oldExit;

      const dur = Date.now() - s;
      results.push({ name: "Locales", ok: localeOk, duration: dur });
      stepTree.addStep("Bilingual Locale Parity (EN/AR)", localeOk ? "success" : "error", `${(dur / 1000).toFixed(1)}s`);
    } catch {
      const dur = Date.now() - s;
      results.push({ name: "Locales", ok: false, duration: dur, error: "Locale validation threw" });
      stepTree.addStep("Bilingual Locale Parity (EN/AR)", "error", `${(dur / 1000).toFixed(1)}s`);
    }
  }

  // Step 5b: Static Backend Architecture & RLS Security Gates (BE-008, BE-036, BE-043, BE-044, BE-045, BE-050, BE-051)
  {
    const s = Date.now();
    const archGate = runBackendArchSecurityGate(config.paths.backend.root, CHECK_ARCH_RULES);
    const dur = Date.now() - s;
    const summarySnippet = archGate.violations
      .filter((v) => v.severity === "critical")
      .slice(0, 5)
      .map((v) => `[${v.rule.split(":")[0]}] ${v.message}${v.file ? ` (${v.file}${v.line ? `:${v.line}` : ""})` : ""}`)
      .join("\n");
    results.push({
      name: "ArchCheck",
      ok: archGate.ok,
      duration: dur,
      error: archGate.ok
        ? undefined
        : `${archGate.criticalCount} critical violation(s) in ${CHECK_ARCH_RULES.join(", ")}:\n${summarySnippet}`,
    });
    stepTree.addStep(
      `Architecture & RLS Security Gates (${CHECK_ARCH_RULES.join(", ")})`,
      archGate.ok ? "success" : "error",
      `${(dur / 1000).toFixed(1)}s`
    );
  }

  // Step 5c: Static Frontend Architecture, Security & Modernization Gates (FE-012..FE-051)
  {
    const s = Date.now();
    try {
      const feGate = runFrontendArchSecurityGate(
        config.paths.frontend.root,
        CHECK_FRONTEND_ARCH_RULES,
        isScoped ? frontendArchChangedFiles : undefined
      );
      const dur = Date.now() - s;
      const summarySnippet = feGate.violations
        .filter((v) => v.severity === "critical")
        .slice(0, 5)
        .map((v) => `[${v.rule.split(":")[0]}] ${v.message}${v.file ? ` (${v.file}${v.line ? `:${v.line}` : ""})` : ""}`)
        .join("\n");
      results.push({
        name: "FrontendArchCheck",
        ok: feGate.ok,
        duration: dur,
        error: feGate.ok
          ? undefined
          : `${feGate.criticalCount} critical violation(s) in ${CHECK_FRONTEND_ARCH_RULES.join(", ")}:\n${summarySnippet}`,
      });
      stepTree.addStep(
        `Frontend Architecture & Security Gates (${CHECK_FRONTEND_ARCH_RULES.length} rules${feGate.warningCount > 0 ? `, ${feGate.warningCount} warn` : ""})`,
        feGate.ok ? (feGate.warningCount > 0 ? "warn" : "success") : "error",
        `${(dur / 1000).toFixed(1)}s`
      );
    } catch (err: unknown) {
      const dur = Date.now() - s;
      const message = err instanceof Error ? err.message : String(err);
      results.push({
        name: "FrontendArchCheck",
        ok: false,
        duration: dur,
        error: message,
      });
      stepTree.addStep(
        `Frontend Architecture & Security Gates (${CHECK_FRONTEND_ARCH_RULES.length} rules)`,
        "error",
        `${(dur / 1000).toFixed(1)}s`
      );
    }
  }

  // Step 6: Dynamic EF Core pending model changes check across all 3 providers (Core + Modules)
  if (!opts?.quick && !opts?.skipDbDiff && backendBuildOk) {
    const s = Date.now();
    const diffSummary = await checkPendingModelChanges({
      modulesDir: config.paths.backend.modulesDir,
      coreInfraDir: join(config.paths.backend.coreDir, "Core.Infrastructure"),
      apiProjectDir: config.paths.backend.hostDir,
      providers: ["SqlServer", "PostgreSql", "Oracle"],
      noBuild: true,
    });
    const dur = Date.now() - s;
    const errorDetail = diffSummary.ok
      ? undefined
      : `Pending EF Core model changes detected: ${diffSummary.failures.map((f) => `${f.module} (${f.provider})`).join(", ")}`;
    results.push({ name: "Migrations", ok: diffSummary.ok, duration: dur, error: errorDetail });
    stepTree.addStep(
      `EF Core Pending Model Changes (${diffSummary.checkedCount} DbContexts)`,
      diffSummary.ok ? "success" : "error",
      `${(dur / 1000).toFixed(1)}s`
    );
  } else {
    const reason = opts?.quick ? "Skipped via --quick" : opts?.skipDbDiff ? "Skipped via --skip-db-diff" : "Skipped (backend build failed)";
    results.push({ name: "Migrations", ok: true, duration: 0 });
    stepTree.addStep(`EF Core Pending Model Changes (${reason})`, "info", "0.0s");
  }

  // Step 7: Dynamic 2x Idempotent Clean-Seed Gate (opt-in via --verify-seed, non-production only)
  if (!opts?.quick && opts?.verifySeed) {
    const s = Date.now();
    const seedRes = await runDbSeed({ dev: true, verifyIdempotent: true, env: opts.env });
    const seedOk = seedRes.ok;
    const dur = Date.now() - s;
    results.push({
      name: "SeedIdempotency",
      ok: seedOk,
      duration: dur,
      error: seedOk ? undefined : "2x consecutive clean-seed verification failed",
    });
    stepTree.addStep("2x Consecutive Idempotent Clean-Seed Gate", seedOk ? "success" : "error", `${(dur / 1000).toFixed(1)}s`);
  } else {
    const reason = opts?.quick ? "Skipped via --quick" : "Skipped (pass --verify-seed)";
    results.push({ name: "SeedIdempotency", ok: true, duration: 0 });
    stepTree.addStep(`2x Idempotent Clean-Seed Gate (${reason})`, "info", "0.0s");
  }

  if (!opts?.json) {
    const flags = resolveDiagnosticFlags();
    if (flags.showWarnings) for (const item of frontendBuild.warnings) {
      renderWarningBox(asWarning(item, process.argv.includes("--verbose")));
    }
    if (flags.showErrors) for (const offense of frontendBuild.errors.slice(0, 3)) {
      renderDiagnosticBox({ title: "Frontend build", offense, suggestion: "Review the frontend build and type check." });
    }
  }
  // Render step tree
  if (!opts?.json) console.log(stepTree.render());

  const totalTime = Date.now() - start;
  const allPassed = results.every((r) => r.ok);

  if (opts?.json) {
    console.log(JSON.stringify({ passed: allPassed, results, frontendBuild, totalTimeMs: totalTime }, null, 2));
    process.exit(allPassed ? 0 : 1);
  }

  const failedSteps = results.filter((r) => !r.ok);

  log.summary("Universal Monorepo Gate Summary", [
    { label: "Overall Gate Status", value: !allPassed ? "GATE FAILED" : frontendBuild.warnings.length ? "PASSED WITH VITE WARNINGS" : "PASSED" },
    { label: "Frontend warning groups", value: String(frontendBuild.warnings.length) },
    { label: "Execution Duration", value: `${(totalTime / 1000).toFixed(2)}s` },
    { label: "Passed Checks", value: `${results.filter((r) => r.ok).length} / ${results.length}` },
    ...(failedSteps.length > 0
      ? [{ label: "Failed Stages", value: failedSteps.map((f) => f.name).join(", ") }]
      : []),
  ]);

  if (!allPassed) {
    for (const f of failedSteps) {
      const scopedFormatHint =
        f.name === "Format" && isScoped
          ? `Run 'scripe format backend --changed${opts?.base ? ` --base ${opts.base}` : ""}' to auto-format PR files.`
          : f.name === "ArchCheck"
            ? `Run 'scripe arch-check --target backend --rules ${CHECK_ARCH_RULES.join(",")}' to inspect and resolve violations.`
            : f.name === "FrontendArchCheck"
              ? `Run 'scripe arch-check --target frontend${isScoped ? ` --changed${opts?.base ? ` --base ${opts.base}` : ""}` : ""} --rules ${CHECK_FRONTEND_ARCH_RULES.join(",")}' to inspect and resolve violations.`
              : `Run 'scripe ${f.name.toLowerCase()}' individually to inspect and resolve violations.`;
      log.diagnostic({
        title: `Gate Failure in [${f.name}]`,
        offense: f.error || "Stage returned non-zero exit code",
        suggestion: scopedFormatHint,
      });
    }
    process.exit(1);
  }
}
