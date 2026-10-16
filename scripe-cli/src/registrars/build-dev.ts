// ─── Build & Dev Registrar ───────────────────────────────────────
// Registers: build, dev, start, install, clean, restore

import type { Command } from "commander";
import { devAllCommand } from "../commands/dev-all.js";
import { cleanCommand } from "../commands/clean.js";
import { startCommand } from "../commands/start.js";
import { restoreCommand } from "../commands/advanced.js";
import { openBrowser } from "../utils/open-browser.js";
import chalk from "chalk";

import { loadConfig } from "../config/scripe-config.js";

export function registerBuildDevCommands(program: Command): void {
  // ── Build ──
  const build = program.command("build").description("Build backend, frontend, or CLI");
  build.command("backend").description("dotnet build (verify compilation)")
    .action(async () => {
      const { execSync } = await import("child_process");
      const { ensureRestore } = await import("../utils/resolve-environment.js");
      ensureRestore();
      console.log(chalk.cyan("⚡ Building backend..."));
      const backendConfig = loadConfig().paths.backend;
      execSync(`dotnet build "${backendConfig.solutionFile}"`, { stdio: "inherit", cwd: backendConfig.root });
    });
  build.command("frontend").description("Next.js production build")
    .action(async () => {
      const { execSync } = await import("child_process");
      console.log(chalk.cyan("⚡ Building frontend..."));
      execSync("pnpm run build", { stdio: "inherit", cwd: loadConfig().paths.frontend.root });
    });
  build.command("all").description("Build everything")
    .action(async () => {
      const { execSync } = await import("child_process");
      const { ensureRestore } = await import("../utils/resolve-environment.js");
      ensureRestore();
      console.log(chalk.cyan("⚡ Building backend..."));
      const backendConfig = loadConfig().paths.backend;
      execSync(`dotnet build "${backendConfig.solutionFile}"`, { stdio: "inherit", cwd: backendConfig.root });
      console.log(chalk.cyan("⚡ Building frontend..."));
      execSync("pnpm run build", { stdio: "inherit", cwd: loadConfig().paths.frontend.root });
    });
  build.command("cli").description("Rebuild CLI from source")
    .action(async () => {
      const { execSync } = await import("child_process");
      const { resolveDevToolDir } = await import("../config/scripe-config.js");
      console.log(chalk.cyan("⚡ Building CLI..."));
      const cliDir = resolveDevToolDir(loadConfig().rootDir, "scripe-cli");
      execSync("npm run build", { stdio: "inherit", cwd: cliDir });
    });

  // ── Install ──
  program.command("install")
    .description("Install all dependencies")
    .argument("[target]", "frontend | backend (default: all)")
    .action(async (target) => {
      const { execSync } = await import("child_process");
      if (!target || target === "frontend") { execSync("pnpm install", { stdio: "inherit", cwd: loadConfig().paths.frontend.root, env: { ...process.env, CI: "true" } }); }
      if (!target || target === "backend") { execSync("dotnet restore", { stdio: "inherit", cwd: loadConfig().paths.backend.root }); }
    });

  // ── Dev servers ──
  const dev = program.command("dev").description("Start development servers");
  dev.command("frontend").description("Next.js dev server")
    .option("--no-browser", "Don't auto-open browser")
    .action(async (opts) => {
      const { execSync } = await import("child_process");
      execSync("pnpm run dev", { stdio: "inherit", cwd: loadConfig().paths.frontend.root });
      if (opts.browser !== false) openBrowser("http://localhost:3000");
    });
  dev.command("backend").description(".NET dev server")
    .option("-e, --env <environment>", "Target environment (production, development, local)")
    .action(async (opts) => {
      const { execSync } = await import("child_process");
      const { resolveEnvironment, ensureRestore } = await import("../utils/resolve-environment.js");
      const { cleanEnv } = await import("../utils/runner.js");
      ensureRestore();
      const resolved = resolveEnvironment(opts.env);
      execSync("dotnet watch run", { 
        stdio: "inherit", 
        cwd: loadConfig().paths.backend.root,
        env: { ...cleanEnv(), ...resolved.envVars }
      });
    });
  dev.command("all").description("Start both concurrently with labeled output")
    .option("--no-browser", "Don't auto-open browser")
    .option("-e, --env <environment>", "Target environment (production, development, local)")
    .action(async (opts) => { await devAllCommand(opts); });

  // ── Start (production) ──
  program.command("start")
    .description("Start production servers")
    .argument("<target>", "frontend | backend | all")
    .option("--no-browser", "Don't auto-open browser")
    .option("--published", "Start from pre-compiled DLL (backend)")
    .option("-p, --port <port>", "Custom frontend port")
    .option("-e, --env <environment>", "Target environment (production, development, local)")
    .action(async (target, opts) => { await startCommand(target, opts); });



  // ── Clean & Restore ──
  program.command("clean").description("Clean build artifacts and caches")
    .argument("[target]", "backend | frontend | docker (default: all)")
    .option("--deep", "Also remove node_modules + NuGet caches")
    .option("--dry-run", "Preview what would be deleted + total size")
    .action((target, opts) => cleanCommand(target, opts));

  program.command("restore").description("Restore all dependencies (dotnet restore + pnpm install + dotnet tool restore)")
    .argument("[target]", "frontend | backend (default: all)")
    .option("--frozen", "Frozen lockfile mode for CI (pnpm)")
    .action((target, opts) => restoreCommand(target, opts));
}
