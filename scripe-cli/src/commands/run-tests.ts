
import chalk from "chalk";
import { execSync, execFileSync } from "child_process";
import { loadConfig } from "../config/scripe-config.js";
import { isDockerRunning } from "../utils/coverage-checker.js";

export async function runTestsCommand(
      target: "backend" | "frontend" | "e2e" | "all",
      options: { watch?: boolean; coverage?: boolean }
) {
      const config = loadConfig();
      let hasError = false;

      // 1. Backend Tests
      if (target === "all" || target === "backend") {
 console.log(chalk.blue.bold("\n Running Backend Tests..."));
            try {
                  // dotnet test doesn't support watch in the same way, but 'dotnet watch test' does.
                  // For now we stick to standard test.
                  // Argument-array invocation (no shell): the solution path is a config
                  // value, not a hardcoded literal, so it can't be interpreted as extra
                  // shell commands this way.
                  if (!options.watch) {
                        // Build as its own step, checked on its own exit code. `dotnet test
                        // <sln>` on a multi-project solution can exit 0 even when one test
                        // project fails to build -- the aggregate exit code only reflects the
                        // projects that did build and run, so a compile error (e.g. CS2012)
                        // can go unreported. Building first means a build failure fails this
                        // command by itself, independent of that aggregate.
                        execFileSync("dotnet", ["build", config.paths.backend.solutionFile, "--verbosity", "normal"], {
                              cwd: config.paths.backend.root,
                              stdio: "inherit"
                        });
                  }

                  const args = options.watch
                        ? ["watch", "test", "--project", config.paths.backend.solutionFile]
                        : ["test", config.paths.backend.solutionFile, "--no-build", "--verbosity", "normal"];

                  if (options.coverage) {
                        args.push("--collect:XPlat Code Coverage", "--results-directory", "TestResults");
                  }

                  if (!isDockerRunning()) {
                        console.log(chalk.yellow("  ⚠ Docker daemon not detected. Skipping integration tests to avoid failures."));
                        args.push("--filter", "FullyQualifiedName!~API.IntegrationTests");
                  }

                  execFileSync("dotnet", args, {
                        cwd: config.paths.backend.root,
                        stdio: "inherit"
                  });
 console.log(chalk.green(" Backend tests passed"));
            } catch (e) {
 console.error(chalk.red(" Backend tests failed"));
                  hasError = true;
            }
      }

      // 2. Frontend Unit Tests
      if (target === "all" || target === "frontend") {
 console.log(chalk.blue.bold("\n Running Frontend Unit Tests..."));
            let cmd = options.watch ? "npx vitest" : "npx vitest run";
            if (options.coverage) cmd += " --coverage";

            try {
                  execSync(cmd, {
                        cwd: config.paths.frontend.root,
                        stdio: "inherit"
                  });
 console.log(chalk.green(" Frontend tests passed"));
            } catch (e) {
 console.error(chalk.red(" Frontend tests failed"));
                  hasError = true;
            }
      }

      // 3. E2E Tests
      if (target === "all" || target === "e2e") {
 console.log(chalk.blue.bold("\n Running E2E Tests..."));
            // E2E usually doesn't watch in CLI, but has --ui
            const cmd = options.watch ? "npx playwright test --ui" : "npx playwright test";

            try {
                  execSync(cmd, {
                        cwd: config.paths.frontend.root,
                        stdio: "inherit"
                  });
 console.log(chalk.green(" E2E tests passed"));
            } catch (e) {
 console.error(chalk.red(" E2E tests failed"));
                  hasError = true;
            }
      }

      if (hasError) {
            process.exit(1);
      }
}
