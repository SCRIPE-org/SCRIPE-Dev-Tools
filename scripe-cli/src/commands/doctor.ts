/**
 * scripe doctor Full prerequisite and health check
 */

import chalk from "chalk";
import { loadConfig } from "../config/scripe-config.js";
import { existsSync, readFileSync, writeFileSync, copyFileSync, readdirSync } from "fs";
import { join } from "path";
import * as print from "../utils/printer.js";
import { getVersion, commandExists, checkPort } from "../utils/runner.js";
import { renderScorecard } from "../ui/engine/scorecard.js";

export async function doctorCommand(opts: { full?: boolean; json?: boolean; fix?: boolean }): Promise<void> {
      const startTime = Date.now();
      const config = loadConfig();
      const results: { category: string; label: string; ok: boolean | "warn"; value?: string; detail?: string }[] = [];

      // ── Prerequisites ──
      const checks: [string, string, string, string?][] = [
            ["Node.js", "node", "20", "--version"],
            ["pnpm", "pnpm", "8", "--version"],
            [".NET SDK", "dotnet", "8", "--version"],
            ["Docker", "docker", "20", "--version"],
            ["Git", "git", "2", "--version"],
      ];

      for (const [label, cmd, minMajor, flag] of checks) {
            const exists = commandExists(cmd);
            const ver = exists ? getVersion(cmd, flag) : null;
            const majorOk = ver ? parseInt(ver.split(".")[0]) >= parseInt(minMajor) : false;
            results.push({
                  category: "Prerequisites",
                  label,
                  ok: exists && majorOk ? true : exists ? "warn" : false,
                  value: ver ?? "not found",
 detail: !exists ? "install required" : !majorOk ? `${minMajor} required` : undefined,
            });
      }

      // EF Core Tools
      const efVer = getVersion("dotnet-ef", "--version") ?? getVersion("dotnet ef", "--version");
      results.push({
            category: "Prerequisites",
            label: "EF Core Tools",
            ok: efVer ? true : "warn",
            value: efVer ?? "not found",
            detail: !efVer ? "install: dotnet tool install -g dotnet-ef" : undefined,
      });

      // ── Configuration & Auto-Healing (--fix) ──
      const fixesApplied: string[] = [];
      const envExample = join(config.paths.frontend.root, ".env.example");
      const envFile = join(config.paths.frontend.root, ".env");
      const feTsconfigPath = join(config.paths.frontend.root, "tsconfig.json");
      const appSettingsPathForFix = join(config.paths.backend.hostDir, "appsettings.json");

      if (opts.fix) {
            if (!existsSync(envExample)) {
                  try {
                        writeFileSync(envExample, "VITE_API_URL=http://localhost:5035/api\n", "utf-8");
                        fixesApplied.push("Created default .env.example");
                  } catch { }
            }
            if (!existsSync(envFile)) {
                  try {
                        if (existsSync(envExample)) {
                              copyFileSync(envExample, envFile);
                              fixesApplied.push("Auto-created .env from .env.example");
                        } else {
                              writeFileSync(envFile, "VITE_API_URL=http://localhost:5035/api\n", "utf-8");
                              fixesApplied.push("Generated default .env file");
                        }
                  } catch { }
            }
            // Auto-heal missing @modules/* alias in frontend tsconfig.json
            if (existsSync(feTsconfigPath)) {
                  try {
                        const rawTs = readFileSync(feTsconfigPath, "utf-8").replace(/^\uFEFF/, "");
                        if (!rawTs.includes('"@modules/*"')) {
                              const parsed = JSON.parse(rawTs);
                              parsed.compilerOptions = parsed.compilerOptions ?? {};
                              parsed.compilerOptions.paths = parsed.compilerOptions.paths ?? {};
                              parsed.compilerOptions.paths["@modules/*"] = ["./src/modules/*"];
                              writeFileSync(feTsconfigPath, JSON.stringify(parsed, null, 2) + "\n", "utf-8");
                              fixesApplied.push("Added missing @modules/* alias in frontend tsconfig.json");
                        }
                  } catch { }
            }
            // Auto-heal missing ServiceDiscovery:Services routes for discovered backend modules
            if (existsSync(appSettingsPathForFix) && existsSync(config.paths.backend.modulesDir)) {
                  try {
                        const rawApp = readFileSync(appSettingsPathForFix, "utf-8")
                              .replace(/^\uFEFF/, "")
                              .replace(/^\s*\/\/.*$/gm, "");
                        const parsedApp = JSON.parse(rawApp);
                        parsedApp.ServiceDiscovery = parsedApp.ServiceDiscovery ?? {};
                        parsedApp.ServiceDiscovery.Services = parsedApp.ServiceDiscovery.Services ?? {};
                        const modDirs = readdirSync(config.paths.backend.modulesDir, { withFileTypes: true })
                              .filter((d) => d.isDirectory())
                              .map((d) => d.name);
                        let addedSvc = 0;
                        let portOffset = 5001;
                        for (const modName of modDirs) {
                              if (!parsedApp.ServiceDiscovery.Services[modName]) {
                                    parsedApp.ServiceDiscovery.Services[modName] = `https://localhost:${portOffset}`;
                                    addedSvc++;
                              }
                              portOffset++;
                        }
                        if (addedSvc > 0) {
                              writeFileSync(appSettingsPathForFix, JSON.stringify(parsedApp, null, 2) + "\n", "utf-8");
                              fixesApplied.push(`Registered ${addedSvc} missing module route(s) in ServiceDiscovery:Services`);
                        }
                  } catch { }
            }
      }

const configFile = config.configPath;
      results.push({
            category: "Configuration",
            label: "Workspace Root",
            ok: existsSync(config.rootDir),
            value: config.rootDir,
            detail: config.isIsolatedWorktree ? `isolated ${config.isolatedTarget} worktree` : "monorepo root",
      });
      results.push({ category: "Configuration", label: "scripe.config.json", ok: existsSync(configFile), value: existsSync(configFile) ? "found" : "missing" });

      const envExists = existsSync(envFile);
      let envVarCount = 0;
      if (envExists) {
            const content = readFileSync(envFile, "utf-8");
            envVarCount = content.split("\n").filter((l) => l.trim() && !l.startsWith("#") && l.includes("=")).length;
      }
      results.push({ category: "Configuration", label: ".env", ok: envExists, value: envExists ? `found (${envVarCount} vars)` : "missing" });

      results.push({ category: "Configuration", label: ".env.example", ok: existsSync(envExample), value: existsSync(envExample) ? "found" : "missing" });

      const appSettingsPath = join(config.paths.backend.hostDir, "appsettings.json");
      let appSettingsOk = false;
      try {
            let content = readFileSync(appSettingsPath, "utf-8")
                  .replace(/^\uFEFF/, "")
                  .replace(/^\s*\/\/.*$/gm, "");
            JSON.parse(content);
            appSettingsOk = true;
      } catch { /* invalid */ }
      results.push({ category: "Configuration", label: "appsettings.json", ok: appSettingsOk, value: appSettingsOk ? "valid JSON" : "invalid" });

      const slnPath = config.paths.backend.solutionFile;
      const isSlnx = slnPath.endsWith(".slnx");
      const slnLabel = isSlnx ? "Backend .slnx" : "Backend .sln";
      results.push({ category: "Configuration", label: slnLabel, ok: existsSync(slnPath), value: existsSync(slnPath) ? "found" : "missing" });

      // ── Locale Integrity ──
      const registryPath = join(config.paths.frontend.root, "src", "core", "locales", "module-registry.ts");
      if (existsSync(registryPath)) {
            const content = readFileSync(registryPath, "utf-8");
            const importCount = (content.match(/import\s+\{/g) || []).length;
            results.push({ category: "Locale Integrity", label: "module-registry.ts", ok: true, value: `${importCount} modules registered` });
      }

      // ── Connectivity (--full) ──
      if (opts.full) {
            const redisOk = await checkPort("localhost", 6379);
            results.push({
                  category: "Connectivity",
                  label: "Redis",
                  ok: redisOk ? true : "warn",
                  value: "localhost:6379",
 detail: redisOk ? "connected" : "not reachable scripe docker up redis",
            });

            const rabbitOk = await checkPort("localhost", 5672);
            results.push({
                  category: "Connectivity",
                  label: "RabbitMQ",
                  ok: rabbitOk ? true : "warn",
                  value: "localhost:5672",
 detail: rabbitOk ? "connected" : "not reachable scripe docker up rabbitmq",
            });

            const sqlOk = await checkPort("localhost", 1433);
            results.push({
                  category: "Connectivity",
                  label: "SQL Server",
                  ok: sqlOk ? true : "warn",
                  value: "localhost:1433",
                  detail: sqlOk ? "connected" : "not reachable",
            });
      }

      // ── Output ──
      if (opts.json) {
            console.log(JSON.stringify(results, null, 2));
            return;
      }

      print.header("SCRIPE Doctor", "");

      let currentCategory = "";
      let hasFailures = false;

      for (const r of results) {
            if (r.category !== currentCategory) {
                  currentCategory = r.category;
                  print.section(currentCategory);
            }
            print.statusLine(r.ok, r.label, r.value, r.detail);
            if (r.ok === false) hasFailures = true;
      }

      console.log();
      const errorsCount = results.filter((r) => r.ok === false).length;
      const warningsCount = results.filter((r) => r.ok === "warn").length;

      if (fixesApplied.length > 0) {
            print.section("Auto-Healing Remediations Applied");
            for (const f of fixesApplied) console.log(chalk.green(`  ✔ ${f}`));
            console.log();
      }

      renderScorecard({
            command: `scripe doctor${opts.full ? " --full" : ""}`,
            durationMs: Date.now() - startTime,
            status: errorsCount > 0 ? "error" : warningsCount > 0 ? "warn" : "success",
            errorsCount,
            warningsCount,
            notes: [
                  `Prerequisites checked: ${results.filter((r) => r.category === "Prerequisites").length}`,
                  `Configuration checks: ${results.filter((r) => r.category === "Configuration").length}`,
                  `Connectivity probes: ${results.filter((r) => r.category === "Connectivity").length}`,
                  ...(fixesApplied.map((f) => "Auto-Healed: " + f)),
            ],
      });

      if (hasFailures) {
            print.error("Some checks failed. Fix the issues above and re-run.");
            process.exit(1);
      } else {
            print.success("All checks passed!");
      }
}
