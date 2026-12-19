import { existsSync } from "fs";
import { loadConfig } from "../config/scripe-config.js";
import { isDockerRunning } from "../utils/coverage-checker.js";
import { executeWithTelemetry, getActiveTheme } from "../ui/index.js";
import { log } from "../utils/logger.js";

export interface BackendTestFilterResolution {
  filter?: string;
  mode: "docker" | "loopback-full" | "loopback-rls" | "skip-integration";
  label: string;
}

/**
 * Resolves the `dotnet test --filter` expression for backend test runs.
 * Even when Docker is unavailable, setting `SCRIPE_API_TEST_POSTGRESQL` runs the full
 * `API.IntegrationTests` suite against loopback PostgreSQL, and setting BOTH
 * `SCRIPE_RLS_APP_POSTGRESQL_TEST` and `SCRIPE_RLS_MIGRATOR_POSTGRESQL_TEST` includes
 * `Category=RlsVerification` tests alongside unit tests.
 */
export function resolveBackendTestFilter(
  dockerRunning: boolean,
  env: NodeJS.ProcessEnv = process.env
): BackendTestFilterResolution {
  if (dockerRunning) {
    return { filter: undefined, mode: "docker", label: "" };
  }

  const hasFullLoopbackPg = Boolean(env.SCRIPE_API_TEST_POSTGRESQL?.trim());
  if (hasFullLoopbackPg) {
    return {
      filter: undefined,
      mode: "loopback-full",
      label: " (loopback PG)",
    };
  }

  const hasRlsLoopbackPg =
    Boolean(env.SCRIPE_RLS_APP_POSTGRESQL_TEST?.trim()) &&
    Boolean(env.SCRIPE_RLS_MIGRATOR_POSTGRESQL_TEST?.trim());
  if (hasRlsLoopbackPg) {
    return {
      filter: "FullyQualifiedName!~API.IntegrationTests|Category=RlsVerification",
      mode: "loopback-rls",
      label: " (loopback RLS)",
    };
  }

  return {
    filter: "FullyQualifiedName!~API.IntegrationTests",
    mode: "skip-integration",
    label: " (Docker skipped)",
  };
}

export async function runTestsCommand(
  target?: "backend" | "frontend" | "docs" | "mobile" | "e2e" | "all",
  options: { watch?: boolean; coverage?: boolean } = {}
) {
  const scope = (target || "all").toLowerCase() as "backend" | "frontend" | "docs" | "mobile" | "e2e" | "all";
  const config = loadConfig();
  const theme = getActiveTheme();
  let hasError = false;
  const testResults: { name: string; passed: boolean; duration: string }[] = [];

  // 1. Backend Tests
  if (scope === "all" || scope === "backend") {
    const buildRes = await executeWithTelemetry({
      title: "Backend Test Pre-Compilation",
      command: "dotnet",
      args: ["build", config.paths.backend.solutionFile, "--nologo"],
      mode: "dotnet-build",
      cwd: config.paths.backend.root,
      totalEstimatedSteps: 24,
    });

    if (!buildRes.ok) {
      log.error("Backend pre-build failed before test execution.");
      process.exit(1);
    }

    const testArgs = ["test", config.paths.backend.solutionFile, "--no-build", "--nologo"];
    if (options.coverage) {
      testArgs.push("--collect:XPlat Code Coverage", "--results-directory", "TestResults");
    }
    const filterRes = resolveBackendTestFilter(isDockerRunning());
    if (filterRes.mode === "skip-integration") {
      log.warn("Docker daemon not detected. Skipping integration tests.");
    } else if (filterRes.mode === "loopback-full") {
      log.info("Docker daemon not detected; running API.IntegrationTests via SCRIPE_API_TEST_POSTGRESQL.");
    } else if (filterRes.mode === "loopback-rls") {
      log.info(
        "Docker daemon not detected; including Category=RlsVerification via SCRIPE_RLS_APP_POSTGRESQL_TEST + SCRIPE_RLS_MIGRATOR_POSTGRESQL_TEST."
      );
    }
    if (filterRes.filter) {
      testArgs.push("--filter", filterRes.filter);
    }

    const testRes = await executeWithTelemetry({
      title: "SCRIPE Backend Test Suites Execution",
      command: "dotnet",
      args: testArgs,
      mode: "dotnet-test",
      cwd: config.paths.backend.root,
    });

    testResults.push({
      name: "Backend Tests",
      passed: testRes.ok,
      duration: `${(testRes.durationMs / 1000).toFixed(2)}s`,
    });

    if (!testRes.ok) hasError = true;
  }

  // 2. Frontend Unit Tests
  if (scope === "all" || scope === "frontend") {
    const vitestArgs = options.watch ? [] : ["run"];
    if (options.coverage) vitestArgs.push("--coverage");

    const feRes = await executeWithTelemetry({
      title: "SCRIPE Frontend Vitest Suites",
      command: "pnpm",
      // Let the package generate its ignored route tree before Vitest.
      args: ["run", "test", ...vitestArgs],
      mode: "generic",
      cwd: config.paths.frontend.root,
    });

    testResults.push({
      name: "Frontend Unit Tests",
      passed: feRes.ok,
      duration: `${(feRes.durationMs / 1000).toFixed(2)}s`,
    });

    if (!feRes.ok) hasError = true;
  }

  // 3. Docs Portal Unit Tests
  if (scope === "all" || scope === "docs") {
    const vitestArgs = options.watch ? [] : ["run"];
    if (options.coverage) vitestArgs.push("--coverage");

    const docsRes = await executeWithTelemetry({
      title: "SCRIPE Docs Portal Vitest Suites",
      command: "pnpm",
      args: ["exec", "vitest", ...vitestArgs],
      mode: "generic",
      cwd: config.paths.docs.root,
    });

    testResults.push({
      name: "Docs Portal Tests",
      passed: docsRes.ok,
      duration: `${(docsRes.durationMs / 1000).toFixed(2)}s`,
    });

    if (!docsRes.ok) hasError = true;
  }

  // 4. Mobile Flutter Tests
  if (scope === "all" || scope === "mobile") {
    if (existsSync(config.paths.mobile.root)) {
      const flutterArgs = ["test"];
      if (options.coverage) flutterArgs.push("--coverage");

      const mobRes = await executeWithTelemetry({
        title: "SCRIPE Coach App Flutter Test Suites",
        command: "flutter",
        args: flutterArgs,
        mode: "generic",
        cwd: config.paths.mobile.root,
      });

      testResults.push({
        name: "Mobile Flutter Tests",
        passed: mobRes.ok,
        duration: `${(mobRes.durationMs / 1000).toFixed(2)}s`,
      });

      if (!mobRes.ok) hasError = true;
    }
  }

  // 5. E2E Tests
  if (scope === "all" || scope === "e2e") {
    const playwrightArgs = ["playwright", "test"];
    if (options.watch) playwrightArgs.push("--ui");

    const e2eRes = await executeWithTelemetry({
      title: "SCRIPE Playwright E2E Verification",
      command: "pnpm",
      args: ["exec", ...playwrightArgs],
      mode: "generic",
      cwd: config.paths.frontend.root,
    });

    testResults.push({
      name: "Playwright E2E",
      passed: e2eRes.ok,
      duration: `${(e2eRes.durationMs / 1000).toFixed(2)}s`,
    });

    if (!e2eRes.ok) hasError = true;
  }

  // Final Execution Summary
  log.summary("Test Execution Overview", [
    { label: "Target Scope", value: scope.toUpperCase() },
    { label: "Overall Result", value: !hasError ? "100% SUITES PASSED" : "TEST FAILURES DETECTED" },
    ...testResults.map((r) => ({
      label: r.name,
      value: `${r.passed ? theme.colors.success("PASSED") : theme.colors.error("FAILED")} (${r.duration})`,
    })),
  ]);

  if (hasError) {
    process.exit(1);
  }
}
