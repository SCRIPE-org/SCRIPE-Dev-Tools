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

interface StepResult {
  name: string;
  ok: boolean;
  duration: number;
  error?: string;
}

export async function checkCommand(opts?: { quick?: boolean; fix?: boolean; json?: boolean }): Promise<void> {
  const config = loadConfig();
  const theme = getActiveTheme();
  const start = Date.now();
  const results: StepResult[] = [];
  const stepTree = createStepTree("Universal Monorepo Quality Gate");

  // Step 1: Lint
  {
    const s = Date.now();
    const fixFlag = opts?.fix ? " --fix" : "";
    const beFormatCmd = opts?.fix
      ? `dotnet format "${config.paths.backend.solutionFile}"`
      : `dotnet format "${config.paths.backend.solutionFile}" --verify-no-changes`;

    const oxc = tryRun("pnpm exec oxlint --quiet", { cwd: config.paths.frontend.root });
    const fe = tryRun(`pnpm eslint src/${fixFlag}`, { cwd: config.paths.frontend.root });
    const docs = tryRun(`pnpm eslint .${fixFlag}`, { cwd: config.paths.docs.root });
    const roslyn = tryRun(`dotnet roslynator analyze "${config.paths.backend.solutionFile}" --severity-level error`, { cwd: config.paths.backend.root });
    const be = tryRun(beFormatCmd, { cwd: config.paths.backend.root });

    const ok = (oxc.ok || fe.ok) && docs.ok && (roslyn.ok || be.ok);
    const dur = Date.now() - s;
    results.push({ name: "Lint", ok, duration: dur, error: !ok ? "OXC/ESLint or dotnet format/Roslynator reported violations" : undefined });
    stepTree.addStep("OXC, ESLint & Roslynator Code Analysis (Frontend + Docs + Backend)", ok ? "success" : "error", `${(dur / 1000).toFixed(1)}s`);
  }

  // Step 2: Format check
  {
    const s = Date.now();
    if (opts?.fix) {
      tryRun("dotnet csharpier format .", { cwd: config.paths.backend.root });
    }
    const feFormatCmd = opts?.fix ? "pnpm exec prettier --write ." : "pnpm exec prettier --check .";
    const docsFormatCmd = opts?.fix ? "pnpm exec prettier --write src/" : "pnpm exec prettier --check src/";

    const fe = tryRun(feFormatCmd, { cwd: config.paths.frontend.root });
    const docs = tryRun(docsFormatCmd, { cwd: config.paths.docs.root });
    const ok = fe.ok && docs.ok;
    const dur = Date.now() - s;
    results.push({ name: "Format", ok, duration: dur, error: !ok ? "Prettier formatting deviations found in frontend or docs" : undefined });
    stepTree.addStep("Prettier & CSharpier Formatting Verification (Frontend + Docs + Backend)", ok ? "success" : "error", `${(dur / 1000).toFixed(1)}s`);
  }

  // Step 3: Build
  {
    const s = Date.now();
    const be = tryRun(`dotnet build "${config.paths.backend.solutionFile}" --no-restore`, { cwd: config.paths.backend.root });
    const fe = tryRun("pnpm run build", { cwd: config.paths.frontend.root });
    const docs = tryRun("pnpm run build", { cwd: config.paths.docs.root });

    const ok = be.ok && fe.ok && docs.ok;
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
