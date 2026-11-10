// ── scripe studio  Launch SCRIPE Studio ──
// Production mode: scripe studio
// Dev mode:        scripe studio --dev
// Build only:      scripe studio build

import { resolve } from "path";
import { execSync, spawn } from "child_process";
import { existsSync } from "fs";
import chalk from "chalk";
import { openBrowser } from "../utils/open-browser.js";
import { cleanEnv } from "../utils/runner.js";
import { findProjectRoot, resolveDevToolDir } from "../config/scripe-config.js";

interface StudioOptions {
  dev?: boolean;
  rebuild?: boolean;
  port?: string;
  enginePort?: string;
  browser?: boolean;
}

function resolveStudioPath(cwd: string = process.cwd()): { studioDir: string; root: string } {
  const cwdCandidates = [
    resolve(cwd, "scripe-studio"),
    resolve(cwd, "SCRIPE-Dev-Tools", "scripe-studio"),
    resolve(cwd, "..", "scripe-studio"),
  ];

  for (const candidate of cwdCandidates) {
    if (existsSync(candidate)) {
      return { studioDir: candidate, root: cwd };
    }
  }

  try {
    const { rootDir } = findProjectRoot();
    const studioDir = resolveDevToolDir(rootDir, "scripe-studio");
    return { studioDir, root: rootDir };
  } catch {
    return { studioDir: resolve(cwd, "SCRIPE-Dev-Tools", "scripe-studio"), root: cwd };
  }
}

export function registerStudioCommand(program: any) {
  const studioCmd = program
    .command("studio")
    .description("Launch SCRIPE Studio (visual developer dashboard)")
    .option("--dev", "Run in development mode with hot-reload")
    .option("--rebuild", "Force clean rebuild of Studio engine and Next.js UI")
    .option("--port <port>", "UI port (default: 4200)", "4200")
    .option("--engine-port <port>", "Engine port (default: 4201)", "4201")
    .option("--no-browser", "Don't auto-open browser")
    .action(async (options: StudioOptions) => {
      const { studioDir, root } = resolveStudioPath(process.cwd());

      if (!existsSync(studioDir)) {
 console.error(chalk.red(" Studio not found at:"), studioDir);
        console.log(chalk.dim("  Make sure you're running from the SCRIPE root or SCRIPE-Dev-Tools directory"));
        process.exit(1);
      }

      const uiDir = resolve(studioDir, "ui");
      const engineDir = resolve(studioDir, "engine");

      // Check dependencies
      if (
        !existsSync(resolve(studioDir, "node_modules")) ||
        !existsSync(resolve(engineDir, "node_modules")) ||
        !existsSync(resolve(uiDir, "node_modules"))
      ) {
        console.log(chalk.cyan(" Installing Studio dependencies..."));
        execSync("pnpm install", { cwd: studioDir, stdio: "inherit", env: { ...cleanEnv(), CI: "true" } });
      }

      const noBrowser = options.browser === false;

      if (options.dev) {
        // ── Dev Mode ──
        console.log(chalk.cyan.bold("\n SCRIPE Studio Dev Mode\n"));
        console.log(chalk.dim("  Engine:  ") + chalk.cyan(`http://127.0.0.1:${options.enginePort}`));
        console.log(chalk.dim("  UI:      ") + chalk.magenta(`http://127.0.0.1:${options.port}`));
        console.log(chalk.dim("  Press Ctrl+C to stop\n"));

        const studio = spawn("pnpm run dev", [], {
          cwd: studioDir,
          stdio: "inherit",
          shell: true,
          env: {
            ...cleanEnv(),
            STUDIO_UI_PORT: options.port,
            STUDIO_ENGINE_PORT: options.enginePort,
            SCRIPE_ROOT: root,
          },
        });

        studio.on("error", (err) => {
          console.error(chalk.red("Failed to start Studio:"), err.message);
          process.exit(1);
        });

        // Auto-open browser after dev server has time to start
        if (!noBrowser) {
          setTimeout(() => {
            console.log(chalk.cyan(`\n Opening http://127.0.0.1:${options.port}...\n`));
            openBrowser(`http://127.0.0.1:${options.port}`);
          }, 5000);
        }
      } else {
        // ── Production Mode ──
        console.log(chalk.cyan("\n Building Studio for production...\n"));

        const buildEnv = { ...cleanEnv() };

        // Build engine
        if (options.rebuild || !existsSync(resolve(engineDir, "dist", "server.js"))) {
          console.log(chalk.dim("  Building engine..."));
          execSync("pnpm run build:engine", { cwd: studioDir, stdio: "inherit", env: buildEnv });
        }

        // Build UI
        if (options.rebuild || !existsSync(resolve(uiDir, ".next", "BUILD_ID"))) {
          console.log(chalk.dim("  Building UI..."));
          execSync("pnpm run build:ui", { cwd: studioDir, stdio: "inherit", env: buildEnv });
        }

        console.log(chalk.green.bold("\n SCRIPE Studio Production Mode\n"));
        console.log(chalk.dim("  Engine:  ") + chalk.cyan(`http://127.0.0.1:${options.enginePort}`));
        console.log(chalk.dim("  UI:      ") + chalk.magenta(`http://127.0.0.1:${options.port}`));
        console.log(chalk.dim("  Press Ctrl+C to stop\n"));

        const studio = spawn("pnpm run start", [], {
          cwd: studioDir,
          stdio: "inherit",
          shell: true,
          env: {
            ...cleanEnv(),
            STUDIO_UI_PORT: options.port,
            STUDIO_ENGINE_PORT: options.enginePort,
            SCRIPE_ROOT: root,
          },
        });

        studio.on("error", (err) => {
          console.error(chalk.red("Failed to start Studio:"), err.message);
          process.exit(1);
        });

        // Auto-open browser after production server has time to start
        if (!noBrowser) {
          setTimeout(() => {
            console.log(chalk.cyan(`\n Opening http://127.0.0.1:${options.port}...\n`));
            openBrowser(`http://127.0.0.1:${options.port}`);
          }, 4000);
        }
      }
    });

  // ── scripe studio build ──
  studioCmd
    .command("build")
    .description("Build Studio engine + UI for production (without starting)")
    .action(async () => {
      const { studioDir } = resolveStudioPath(process.cwd());

      if (!existsSync(studioDir)) {
        console.error(chalk.red(" Studio not found at:"), studioDir);
        process.exit(1);
      }

      const engineDir = resolve(studioDir, "engine");
      const uiDir = resolve(studioDir, "ui");

      // Ensure dependencies
      if (
        !existsSync(resolve(studioDir, "node_modules")) ||
        !existsSync(resolve(engineDir, "node_modules")) ||
        !existsSync(resolve(uiDir, "node_modules"))
      ) {
        console.log(chalk.cyan(" Installing Studio dependencies..."));
        execSync("pnpm install", { cwd: studioDir, stdio: "inherit", env: cleanEnv() });
      }

      console.log(chalk.cyan.bold("\n Building SCRIPE Studio\n"));

      const buildEnv = { ...cleanEnv() };

      // ── Build engine (TypeScript → dist/) ──
      console.log(chalk.dim("  [1/2] Building engine (tsc)..."));
      execSync("pnpm run build:engine", { cwd: studioDir, stdio: "inherit", env: buildEnv });
      console.log(chalk.green(" Engine built\n"));

      // ── Build UI (Next.js → .next/) ──
      console.log(chalk.dim("  [2/2] Building UI (next build)..."));
      execSync("pnpm run build:ui", { cwd: studioDir, stdio: "inherit", env: buildEnv });
      console.log(chalk.green(" UI built\n"));

      console.log(chalk.green.bold(" Studio build complete\n"));
      console.log(chalk.dim("  Run `scripe studio` to start in production mode."));
    });
}
