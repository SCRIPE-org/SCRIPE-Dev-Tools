/**
 * scripe check — Pre-push quality gate
 * Runs lint, format, build, test, and locale validation in sequence
 * powered by the SCRIPE UI Theme Engine.
 */

import chalk from "chalk";
import { loadConfig } from "../config/scripe-config.js";
import { tryRun } from "../utils/runner.js";
import { log } from "../utils/logger.js";
import { getActiveTheme, createStepTree } from "../ui/index.js";
import { join } from "path";
import { existsSync, rmSync } from "fs";
import { isDockerRunning, checkBackendCoverage } from "../utils/coverage-checker.js";
import { describeStep, gatePlan, type ToolStep } from "../utils/quality-plan.js";
import { checkPendingModelChanges } from "./db.js";
import { runDbSeed } from "./db-lifecycle.js";

interface StepResult {
  name: string;
  ok: boolean;
  duration: number;
  error?: string;
}

export interface CheckCommandOptions {
  quick?: boolean;
  fix?: boolean;
  json?: boolean;
  verifySeed?: boolean;
  skipDbDiff?: boolean;
  env?: string;
}

export async function checkCommand(opts?: CheckCommandOptions): Promise<void> {
  const config = loadConfig();
  const theme = getActiveTheme();
  const start = Date.now();
  const results: StepResult[] = [];
  const stepTree = createStepTree("Universal Monorepo Quality Gate");
  let backendBuildOk = false;

  // Step 1: Lint — oxlint (frontend + docs) and Roslynator (backend)
  {
    const s = Date.now();
    const plan = gatePlan({ fix: opts?.fix, solutionFile: config.paths.backend.solutionFile });
    const rootFor = (r: ToolStep["root"]) =>
      r === "frontend" ? config.paths.frontend.root : r === "docs" ? config.paths.docs.root : config.paths.backend.root;
    const runs = plan.lint.map((step) => ({ step, res: tryRun(describeStep(step), { cwd: rootFor(step.root) }) }));
    const failed = runs.filter((r) => !r.res.ok).map((r) => r.step.title);

    const ok = failed.length === 0;
    const dur = Date.now() - s;
    results.push({ name: "Lint", ok, duration: dur, error: !ok ? `oxlint/Roslynator reported violations in: ${failed.join(", ")}` : undefined });
    stepTree.addStep("oxlint & Roslynator Code Analysis (Frontend + Docs + Backend)", ok ? "success" : "error", `${(dur / 1000).toFixed(1)}s`);
  }

  // Step 2: Format check — CSharpier (C#). TypeScript is covered by oxlint above.
  {
    const s = Date.now();
    const plan = gatePlan({ fix: opts?.fix, solutionFile: config.paths.backend.solutionFile });
    const runs = plan.format.map((step) => ({ step, res: tryRun(describeStep(step), { cwd: config.paths.backend.root }) }));
    const ok = runs.every((r) => r.res.ok);
    const dur = Date.now() - s;
    results.push({ name: "Format", ok, duration: dur, error: !ok ? "CSharpier formatting deviations found in backend" : undefined });
    stepTree.addStep("CSharpier Formatting Verification (Backend)", ok ? "success" : "error", `${(dur / 1000).toFixed(1)}s`);
  }

  // Step 3: Build
  {
    const s = Date.now();
    const be = tryRun(`dotnet build "${config.paths.backend.solutionFile}" --no-restore`, { cwd: config.paths.backend.root });
    const fe = tryRun("pnpm run build", { cwd: config.paths.frontend.root });
    const docs = tryRun("pnpm run build", { cwd: config.paths.docs.root });

    const ok = be.ok && fe.ok && docs.ok;
    backendBuildOk = be.ok;
    const dur = Date.now() - s;
    results.push({ name: "Build", ok, duration: dur, error: !ok ? "Backend, frontend, or docs compilation failure" : undefined });
    stepTree.addStep("Clean Solution Build (Backend + Frontend + Docs)", ok ? "success" : "error", `${(dur / 1000).toFixed(1)}s`);
  }

  // Step 4: Tests (skip if --quick)
  if (!opts?.quick) {
    const s = Date.now();
    const resultsDir = join(config.paths.backend.root, "TestResults");
    if (existsSync(resultsDir)) {
      rmSync(resultsDir, { recursive: true, force: true });
    }

    const dockerRunning = isDockerRunning();
    let backendCmd = `dotnet test "${config.paths.backend.solutionFile}" --no-build --collect:"XPlat Code Coverage" --results-directory "TestResults"`;
    if (!dockerRunning) {
      backendCmd += ` --filter "FullyQualifiedName!~API.IntegrationTests"`;
    }

    const be = tryRun(backendCmd, { cwd: config.paths.backend.root });
    const fe = tryRun("pnpm exec vitest run --passWithNoTests", { cwd: config.paths.frontend.root });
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
      `Test Suites & 80% Coverage Gate${!dockerRunning ? " (Docker skipped)" : ""}`,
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

  // Render step tree
  console.log();
  console.log(stepTree.render());

  const totalTime = Date.now() - start;
  const allPassed = results.every((r) => r.ok);

  if (opts?.json) {
    console.log(JSON.stringify({ passed: allPassed, results, totalTimeMs: totalTime }, null, 2));
    process.exit(allPassed ? 0 : 1);
  }

  const failedSteps = results.filter((r) => !r.ok);

  log.summary("Universal Monorepo Gate Summary", [
    { label: "Overall Gate Status", value: allPassed ? "100% HEALTHY • READY TO PUSH" : "GATE FAILED" },
    { label: "Execution Duration", value: `${(totalTime / 1000).toFixed(2)}s` },
    { label: "Passed Checks", value: `${results.filter((r) => r.ok).length} / ${results.length}` },
    ...(failedSteps.length > 0
      ? [{ label: "Failed Stages", value: failedSteps.map((f) => f.name).join(", ") }]
      : []),
  ]);

  if (!allPassed) {
    for (const f of failedSteps) {
      log.diagnostic({
        title: `Gate Failure in [${f.name}]`,
        offense: f.error || "Stage returned non-zero exit code",
        suggestion: `Run 'scripe ${f.name.toLowerCase()}' individually to inspect and resolve violations.`,
      });
    }
    process.exit(1);
  }
}
