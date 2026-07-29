/**
 * scripe lint / scripe format Code quality commands
 */

import chalk from "chalk";
import { loadConfig } from "../config/scripe-config.js";
import { run, tryRun } from "../utils/runner.js";
import * as print from "../utils/printer.js";

export async function lintCommand(
      target?: "frontend" | "backend",
      opts?: { fix?: boolean; dryRun?: boolean }
): Promise<void> {
      const config = loadConfig();
      const start = Date.now();
      let hasErrors = false;

      if (opts?.dryRun) {
            print.dryRunBanner();
            if (!target || target === "frontend") {
                  console.log(`  Would run: ${chalk.dim("pnpm eslint src/")}`);
            }
            if (!target || target === "backend") {
                  console.log(`  Would run: ${chalk.dim("dotnet format --verify-no-changes")}`);
            }
            return;
      }

      print.header("Linting", "");

      // Frontend
      if (!target || target === "frontend") {
            console.log(chalk.blue("  [Frontend] ") + chalk.dim("ESLint"));
            const fixFlag = opts?.fix ? " --fix" : "";
            const result = tryRun(`pnpm eslint src/${fixFlag}`, {
                  cwd: config.paths.frontend.root,
                  label: "ESLint",
            });
            if (!result.ok) {
                  hasErrors = true;
                  if (result.output) console.log(result.output);
                  print.statusLine(false, "Frontend lint", undefined, "errors found");
            } else {
                  print.statusLine(true, "Frontend lint", "passed");
            }
      }

      // Backend
      if (!target || target === "backend") {
            console.log(chalk.green("\n  [Backend] ") + chalk.dim("dotnet format"));
            const cmd = opts?.fix
                  ? `dotnet format "${config.paths.backend.solutionFile}"`
                  : `dotnet format "${config.paths.backend.solutionFile}" --verify-no-changes`;
            const result = tryRun(cmd, { cwd: config.paths.backend.root });
            if (!result.ok) {
                  hasErrors = true;
 print.statusLine(false,"Backend format", undefined, opts?.fix ?"fix failed" :"formatting issues found use --fix");
            } else {
                  print.statusLine(true, "Backend format", opts?.fix ? "fixed" : "passed");
            }
      }

      if (hasErrors) {
            print.error("Lint checks failed");
            process.exit(1);
      }
      print.done("All lint checks passed", Date.now() - start);
}

export async function formatCommand(
      target?: "frontend" | "backend",
      opts?: { check?: boolean; dryRun?: boolean }
): Promise<void> {
      const config = loadConfig();
      const start = Date.now();
      let hasErrors = false;

      if (opts?.dryRun) {
            print.dryRunBanner();
            if (!target || target === "frontend") {
                  console.log(`  Would run: ${chalk.dim("pnpm exec prettier --check .")}`);
            }
            if (!target || target === "backend") {
                  console.log(`  Would run: ${chalk.dim("dotnet format --verify-no-changes")}`);
            }
            return;
      }

      print.header("Formatting", "");

      // Frontend
      if (!target || target === "frontend") {
            console.log(chalk.blue("  [Frontend] ") + chalk.dim("Prettier"));
            const cmd = opts?.check ? "pnpm exec prettier --check ." : "pnpm exec prettier --write .";
            const result = tryRun(cmd, { cwd: config.paths.frontend.root });
            if (!result.ok && opts?.check) {
                  hasErrors = true;
 print.statusLine(false,"Frontend format", undefined,"unformatted files run scripe format");
            } else {
                  print.statusLine(true, "Frontend format", opts?.check ? "clean" : "formatted");
            }
      }

      // Backend
      if (!target || target === "backend") {
            console.log(chalk.green("\n  [Backend] ") + chalk.dim("dotnet format"));
            const cmd = opts?.check
                  ? `dotnet format "${config.paths.backend.solutionFile}" --verify-no-changes`
                  : `dotnet format "${config.paths.backend.solutionFile}"`;
            const result = tryRun(cmd, { cwd: config.paths.backend.root });
            if (!result.ok && opts?.check) {
                  hasErrors = true;
 print.statusLine(false,"Backend format", undefined,"unformatted files run scripe format");
            } else {
                  print.statusLine(true, "Backend format", opts?.check ? "clean" : "formatted");
            }
      }

      if (hasErrors) {
            print.error("Format checks failed");
            process.exit(1);
      }
      print.done(opts?.check ? "All files properly formatted" : "Formatting complete", Date.now() - start);
}
