/**
 * Remaining Phase 3 commands:
 * scripe storybook / e2e / restore / deps / analyze / release / locale / health / logs
 */

import { gzipSync } from "node:zlib";
import chalk from "chalk";
import { loadConfig } from "../config/scripe-config.js";
import { existsSync, readFileSync, writeFileSync, readdirSync } from "fs";
import { join } from "path";
import { run, tryRun, runFile, tryRunFile, validatePortNumber } from "../utils/runner.js";
import { assertSafeName } from "../utils/naming.js";
import * as print from "../utils/printer.js";
import { executeWithTelemetry } from "../ui/index.js";
import { resolveDiagnosticFlags } from "../config/scripe-config.js";
export { localeAddCommand, localeSyncCommand } from "./advanced-locale.js";

// ── Storybook ──

export async function storybookCommand(opts?: { build?: boolean; port?: string }): Promise<void> {
      const config = loadConfig();
      if (opts?.build) {
            const res = await executeWithTelemetry({
                  title: "SCRIPE Storybook Static Build",
                  command: "pnpm",
                  args: ["build-storybook"],
                  mode: "generic",
                  cwd: config.paths.frontend.root,
                  totalEstimatedSteps: 8,
            });
            if (!res.ok) process.exit(res.exitCode || 1);
      } else {
            const port = validatePortNumber(opts?.port ?? "6006", "--port");
            print.header("Starting Storybook", "");
            run(`pnpm storybook --port ${port}`, { cwd: config.paths.frontend.root, stdio: "inherit" });
      }
}

const SAFE_E2E_SUITE_PATTERN = /^[A-Za-z0-9._/@:-]+$/;

function assertSafeE2eSuite(suite: string): string {
      if (!suite || suite.includes("..") || !SAFE_E2E_SUITE_PATTERN.test(suite)) {
            throw new Error(
                  `Invalid E2E suite "${suite}": only letters, digits, ".", "_", "-", "/", "@", and ":" are allowed (no ".." or shell metacharacters).`
            );
      }
      return suite;
}

// ── E2E Tests ──

export async function e2eCommand(
      suite?: string,
      opts?: {
            headed?: boolean;
            ui?: boolean;
            debug?: boolean;
            updateSnapshots?: boolean;
            project?: string;
            showErrors?: boolean;
            showWarnings?: boolean;
            showSummary?: boolean;
      }
): Promise<void> {
      const config = loadConfig();

      const args: string[] = ["exec", "playwright", "test"];
      if (suite) args.push(assertSafeE2eSuite(suite));
      if (opts?.project) args.push("--project", assertSafeName(opts.project, "Playwright project"));
      if (opts?.headed) args.push("--headed");
      if (opts?.ui) args.push("--ui");
      if (opts?.debug) args.push("--debug");
      if (opts?.updateSnapshots) args.push("--update-snapshots");

      if (opts?.ui || opts?.debug) {
            print.header("Interactive E2E Tests", "");
            run(`pnpm ${args.join(" ")}`, { cwd: config.paths.frontend.root, stdio: "inherit" });
            return;
      }

      const diagFlags = resolveDiagnosticFlags(opts);
      const res = await executeWithTelemetry({
            title: `SCRIPE Playwright E2E Suite Verification`,
            command: "pnpm",
            args,
            mode: "generic",
            cwd: config.paths.frontend.root,
            totalEstimatedSteps: 12,
            ...diagFlags,
      });

      if (!res.ok) process.exit(res.exitCode || 1);
}

// ── Restore ──

export async function restoreCommand(target?: "frontend" | "backend" | "docs", opts?: { frozen?: boolean; showErrors?: boolean; showWarnings?: boolean; showSummary?: boolean; verbose?: boolean }): Promise<void> {
      const config = loadConfig();
      const diagFlags = resolveDiagnosticFlags(opts);

      if (!target || target === "backend") {
            const res = await executeWithTelemetry({
                  title: "SCRIPE Backend Solution Dependency Restore",
                  command: "dotnet",
                  args: ["restore", config.paths.backend.solutionFile, "--nologo"],
                  mode: "dotnet-build",
                  cwd: config.paths.backend.root,
                  totalEstimatedSteps: 20,
                  ...diagFlags,
                  verbose: opts?.verbose,
            });

            tryRun("dotnet tool restore", { cwd: config.paths.backend.root });
            if (!res.ok) process.exit(res.exitCode || 1);
      }

      if (!target || target === "frontend") {
            const pnpmArgs = ["install"];
            if (opts?.frozen) pnpmArgs.push("--frozen-lockfile");

            const res = await executeWithTelemetry({
                  title: "SCRIPE Frontend Dependency Installation (pnpm)",
                  command: "pnpm",
                  args: pnpmArgs,
                  mode: "generic",
                  cwd: config.paths.frontend.root,
                  env: { ...process.env, CI: "true" },
                  totalEstimatedSteps: 10,
                  ...diagFlags,
                  verbose: opts?.verbose,
            });

            if (!res.ok) process.exit(res.exitCode || 1);
      }

      if (!target || target === "docs") {
            const pnpmArgs = ["install", "--ignore-workspace"];
            if (opts?.frozen) pnpmArgs.push("--frozen-lockfile");

            const res = await executeWithTelemetry({
                  title: "SCRIPE Docs Portal Dependency Installation (pnpm)",
                  command: "pnpm",
                  args: pnpmArgs,
                  mode: "generic",
                  cwd: config.paths.docs.root,
                  env: { ...process.env, CI: "true" },
                  totalEstimatedSteps: 8,
                  ...diagFlags,
                  verbose: opts?.verbose,
            });

            if (!res.ok) process.exit(res.exitCode || 1);
      }
}

// ── Deps ──

export async function depsCommand(target?: "frontend" | "backend" | "docs", opts?: { module?: string; tree?: boolean; json?: boolean }): Promise<void> {
      const config = loadConfig();
      print.header("Dependencies", "");

      if (!target || target === "frontend") {
            console.log(chalk.blue("  [Frontend]"));
            const treeFlag = opts?.tree ? "" : " --depth=0";
            const result = tryRun(`pnpm list${treeFlag}`, { cwd: config.paths.frontend.root });
            console.log(result.output);
      }

      if (!target || target === "docs") {
            console.log(chalk.cyan("  [Docs Portal]"));
            const treeFlag = opts?.tree ? "" : " --depth=0";
            const result = tryRun(`pnpm list${treeFlag}`, { cwd: config.paths.docs.root });
            console.log(result.output);
      }

      if (!target || target === "backend") {
            console.log(chalk.green("  [Backend]"));
            const targetPath = opts?.module
                  ? (() => {
                        const mod = assertSafeName(opts.module!, "module name");
                        return join(config.paths.backend.modulesDir, mod, `${mod}.Application`, `${mod}.Application.csproj`);
                  })()
                  : config.paths.backend.solutionFile;
            const result = tryRunFile("dotnet", ["list", targetPath, "package"], { cwd: config.paths.backend.root });
            console.log(result.output);
      }
}

// ── Analyze ──

export async function analyzeCommand(target?: "frontend" | "backend", opts?: { size?: boolean; deps?: boolean }): Promise<void> {
      const config = loadConfig();
      print.header("Analysis", "");

      if ((!target || target === "frontend") && !opts?.deps) {
            const built = await executeWithTelemetry({
                  title: "Vite client and Node host analysis",
                  command: "pnpm",
                  args: ["run", "build"],
                  mode: "pnpm-build",
                  cwd: config.paths.frontend.root,
                  totalEstimatedSteps: 20,
            });
            if (!built.ok) throw new Error("Frontend build failed");
            const root = config.paths.frontend.root;
            const assets = join(root, "dist", "assets");
            let bytes = 0, gzip = 0;
            for (const file of readdirSync(assets).filter(file => /\.(m?js|css)$/.test(file))) {
                  const data = readFileSync(join(assets, file));
                  bytes += data.length;
                  gzip += gzipSync(data).length;
            }
            console.log(`JS and CSS: ${bytes} bytes (${gzip} gzip). Node host: ${readFileSync(join(root, "build-server", "host.mjs")).length} bytes.`);
      }

      if ((!target || target === "backend") && !opts?.deps) {
            await executeWithTelemetry({
                  title: "SCRIPE Backend .NET Quality & Security Analyzers",
                  command: "dotnet",
                  args: ["build", config.paths.backend.solutionFile, "/p:EnableNETAnalyzers=true", "--nologo"],
                  mode: "dotnet-build",
                  cwd: config.paths.backend.root,
                  totalEstimatedSteps: 24,
            });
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
      const baseUrl = url ?? "http://localhost:5035";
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
            const dockerArgs = ["compose", "logs", "-f"];
            if (opts?.since) {
                  if (!/^[A-Za-z0-9.:+-]+$/.test(opts.since)) {
                        throw new Error(`Invalid --since value "${opts.since}": contains disallowed characters.`);
                  }
                  dockerArgs.push("--since", opts.since);
            }
            if (service) {
                  dockerArgs.push(assertSafeName(service, "docker service"));
            }
            runFile("docker", dockerArgs, { cwd: config.rootDir, stdio: "inherit" });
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
