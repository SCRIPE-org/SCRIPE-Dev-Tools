/**
 * Remaining Phase 3 commands:
 * scripe storybook / e2e / restore / deps / analyze / release / locale / health / logs
 */

import chalk from "chalk";
import { loadConfig } from "../config/scripe-config.js";
import { existsSync, readFileSync, writeFileSync, readdirSync } from "fs";
import { join } from "path";
import { run, tryRun } from "../utils/runner.js";
import * as print from "../utils/printer.js";
export { localeAddCommand, localeSyncCommand } from "./advanced-locale.js";

// ── Storybook ──

export async function storybookCommand(opts?: { build?: boolean; port?: string }): Promise<void> {
      const config = loadConfig();
      if (opts?.build) {
            print.header("Building Storybook", "");
            run("pnpm build-storybook", { cwd: config.paths.frontend.root, stdio: "inherit" });
      } else {
            const port = opts?.port ?? "6006";
            print.header("Starting Storybook", "");
            run(`pnpm storybook --port ${port}`, { cwd: config.paths.frontend.root, stdio: "inherit" });
      }
}

// ── E2E Tests ──

export async function e2eCommand(suite?: string, opts?: { headed?: boolean; ui?: boolean; debug?: boolean; updateSnapshots?: boolean }): Promise<void> {
      const config = loadConfig();
      print.header("E2E Tests", "");

      const args: string[] = [];
      if (suite) args.push(suite);
      if (opts?.headed) args.push("--headed");
      if (opts?.ui) args.push("--ui");
      if (opts?.debug) args.push("--debug");
      if (opts?.updateSnapshots) args.push("--update-snapshots");

      run(`pnpm exec playwright test ${args.join(" ")}`, { cwd: config.paths.frontend.root, stdio: "inherit" });
}

// ── Restore ──

export async function restoreCommand(target?: "frontend" | "backend", opts?: { frozen?: boolean }): Promise<void> {
      const config = loadConfig();
      print.header("Restoring Dependencies", "");

      if (!target || target === "backend") {
            console.log(chalk.green("  [Backend] ") + chalk.dim("dotnet restore"));
            run(`dotnet restore "${config.paths.backend.solutionFile}"`, { cwd: config.paths.backend.root, stdio: "inherit" });
            tryRun("dotnet tool restore", { cwd: config.paths.backend.root });
            print.statusLine(true, "Backend", "restored");
      }

      if (!target || target === "frontend") {
            const frozen = opts?.frozen ? " --frozen-lockfile" : "";
            console.log(chalk.blue("  [Frontend] ") + chalk.dim(`pnpm install${frozen}`));
            run(`pnpm install${frozen}`, { cwd: config.paths.frontend.root, stdio: "inherit", env: { CI: "true" } });
            print.statusLine(true, "Frontend", "restored");
      }

      print.done("Dependencies restored");
}

// ── Deps ──

export async function depsCommand(target?: "frontend" | "backend", opts?: { module?: string; tree?: boolean; json?: boolean }): Promise<void> {
      const config = loadConfig();
      print.header("Dependencies", "");

      if (!target || target === "frontend") {
            console.log(chalk.blue("  [Frontend]"));
            const treeFlag = opts?.tree ? "" : " --depth=0";
            const result = tryRun(`pnpm list${treeFlag}`, { cwd: config.paths.frontend.root });
            console.log(result.output);
      }

      if (!target || target === "backend") {
            console.log(chalk.green("  [Backend]"));
            const moduleFlag = opts?.module
                  ? ` "${join(config.paths.backend.modulesDir, opts.module, `${opts.module}.Application`, `${opts.module}.Application.csproj`)}"`
                  : ` "${config.paths.backend.solutionFile}"`;
            const result = tryRun(`dotnet list${moduleFlag} package`, { cwd: config.paths.backend.root });
            console.log(result.output);
      }
}

// ── Analyze ──

export async function analyzeCommand(target?: "frontend" | "backend", opts?: { size?: boolean; deps?: boolean }): Promise<void> {
      const config = loadConfig();
      print.header("Analysis", "");

      if ((!target || target === "frontend") && !opts?.deps) {
            console.log(chalk.blue("  [Frontend] ") + chalk.dim("Next.js bundle analyzer"));
            run("pnpm run build", { cwd: config.paths.frontend.root, stdio: "inherit", env: { ANALYZE: "true" } });
      }

      if ((!target || target === "backend") && !opts?.deps) {
            console.log(chalk.green("  [Backend] ") + chalk.dim(".NET analyzers"));
            run(`dotnet build "${config.paths.backend.solutionFile}" /p:EnableNETAnalyzers=true`, { cwd: config.paths.backend.root, stdio: "inherit" });
      }
}

// ── Release ──

export async function releaseCommand(type: "patch" | "minor" | "major", opts?: { tag?: boolean; changelogOnly?: boolean; dryRun?: boolean }): Promise<void> {
      const config = loadConfig();
      const configPath = join(config.rootDir, "scripe.config.json");
      const cliPkgPath = join(config.rootDir, "SCRIPE-Dev-Tools", "scripe-cli", "package.json");
      const fePkgPath = join(config.paths.frontend.root, "package.json");

      // Read current versions
      const configJson = JSON.parse(readFileSync(configPath, "utf-8"));
      const cliPkg = JSON.parse(readFileSync(cliPkgPath, "utf-8"));

      const currentVersion = cliPkg.version || "1.0.0";
      const [major, minor, patch] = currentVersion.split(".").map(Number);
      const newVersion = type === "major" ? `${major + 1}.0.0`
            : type === "minor" ? `${major}.${minor + 1}.0`
            : `${major}.${minor}.${patch + 1}`;

      // Generate changelog
      const changelog = tryRun('git log --oneline -20 --format="%h %s"', { cwd: config.rootDir });
 const changelogContent = `## v${newVersion} ${new Date().toISOString().substring(0, 10)}\n\n${changelog.output.split("\n").map((l) => `- ${l}`).join("\n")}\n\n`;

      if (opts?.dryRun) {
            print.dryRunBanner();
 console.log(` Version bump: ${chalk.dim(currentVersion)} ${chalk.bold(newVersion)}`);
            console.log(`  Files to update:`);
            print.fileAction("MODIFY", configPath, "version");
            print.fileAction("MODIFY", cliPkgPath, "version");
            print.fileAction("MODIFY", fePkgPath, "version");
            print.fileAction("MODIFY", join(config.rootDir, "CHANGELOG.md"), "prepend entries");
            if (opts.tag) console.log(`  Would create git tag: v${newVersion}`);
            console.log(`\n  Changelog preview:\n${chalk.dim(changelogContent)}`);
            return;
      }

      if (opts?.changelogOnly) {
            const clPath = join(config.rootDir, "CHANGELOG.md");
            const existing = existsSync(clPath) ? readFileSync(clPath, "utf-8") : "";
            writeFileSync(clPath, changelogContent + existing, "utf-8");
            print.done("Changelog updated");
            return;
      }

      print.header("Release", "");

      // Update versions
      cliPkg.version = newVersion;
      writeFileSync(cliPkgPath, JSON.stringify(cliPkg, null, 2) + "\n", "utf-8");
 console.log(` ${chalk.dim("Updated")} scripe-cli/package.json ${newVersion}`);

      if (existsSync(fePkgPath)) {
            const fePkg = JSON.parse(readFileSync(fePkgPath, "utf-8"));
            fePkg.version = newVersion;
            writeFileSync(fePkgPath, JSON.stringify(fePkg, null, 2) + "\n", "utf-8");
 console.log(` ${chalk.dim("Updated")} frontend/package.json ${newVersion}`);
      }

      // Update changelog
      const clPath = join(config.rootDir, "CHANGELOG.md");
      const existing = existsSync(clPath) ? readFileSync(clPath, "utf-8") : "";
      writeFileSync(clPath, changelogContent + existing, "utf-8");
      console.log(`  ${chalk.dim("Updated")} CHANGELOG.md`);

      // Git tag
      if (opts?.tag) {
            tryRun(`git add -A && git commit -m "release: v${newVersion}"`, { cwd: config.rootDir });
            tryRun(`git tag v${newVersion}`, { cwd: config.rootDir });
            tryRun("git push && git push --tags", { cwd: config.rootDir });
            console.log(`  ${chalk.dim("Created")} tag v${newVersion} and pushed`);
      }

      print.done(`Released v${newVersion}`);
}

// ── Health ──

export async function healthCommand(url?: string, opts?: { ready?: boolean; watch?: boolean; json?: boolean }): Promise<void> {
      const baseUrl = url ?? "http://localhost:5000";
      const endpoint = opts?.ready ? "/health/ready" : "/health";
      const fullUrl = `${baseUrl}${endpoint}`;

      const check = async () => {
            try {
                  const response = await fetch(fullUrl, { signal: AbortSignal.timeout(5000) });
                  const body = await response.text();
                  const ok = response.status === 200;

                  if (opts?.json) {
                        console.log(JSON.stringify({ url: fullUrl, status: response.status, ok, body }));
                  } else {
                        print.statusLine(ok, fullUrl, `HTTP ${response.status}`, ok ? "healthy" : "unhealthy");
                  }
                  return ok;
            } catch (err: any) {
                  if (opts?.json) {
                        console.log(JSON.stringify({ url: fullUrl, ok: false, error: err.message }));
                  } else {
                        print.statusLine(false, fullUrl, "unreachable", err.message);
                  }
                  return false;
            }
      };

      if (opts?.watch) {
            print.header("Health Watch", "");
            console.log(chalk.dim("  Polling every 5s. Press Ctrl+C to stop.\n"));
            while (true) {
                  await check();
                  await new Promise((r) => setTimeout(r, 5000));
            }
      } else {
            print.header("Health Check", "");
            const ok = await check();
            if (!ok) process.exit(1);
      }
}

// ── Logs ──

export async function logsCommand(source: "backend" | "docker", service?: string, opts?: { level?: string; since?: string; json?: boolean }): Promise<void> {
      const config = loadConfig();

      if (source === "docker") {
            const svc = service ? ` ${service}` : "";
            const sinceFlag = opts?.since ? ` --since ${opts.since}` : "";
            run(`docker compose logs -f${sinceFlag}${svc}`, { cwd: config.rootDir, stdio: "inherit" });
      } else {
            // Backend Serilog file log
            const logDir = join(config.paths.backend.hostDir, "logs");
            if (!existsSync(logDir)) {
                  print.warn("No log directory found at " + logDir);
                  return;
            }
            const logFiles = readdirSync(logDir).filter((f) => f.endsWith(".log") || f.endsWith(".txt")).sort().reverse();
            if (logFiles.length === 0) {
                  print.warn("No log files found");
                  return;
            }
            const latest = join(logDir, logFiles[0]);
            console.log(chalk.dim(`  Tailing: ${latest}\n`));

            const content = readFileSync(latest, "utf-8");
            const lines = content.split("\n");
            const filtered = opts?.level
                  ? lines.filter((l) => l.toLowerCase().includes(opts.level!.toLowerCase()))
                  : lines;

            const last50 = filtered.slice(-50);
            for (const line of last50) {
                  if (line.includes("ERR") || line.includes("Error")) console.log(chalk.red(line));
                  else if (line.includes("WRN") || line.includes("Warning")) console.log(chalk.yellow(line));
                  else console.log(line);
            }
      }
}
