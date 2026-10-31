/**
 * scripe add / scripe remove / scripe outdated Package management
 */

import chalk from "chalk";
import { loadConfig } from "../config/scripe-config.js";
import { existsSync, readdirSync } from "fs";
import { join } from "path";
import { run, tryRun } from "../utils/runner.js";
import * as print from "../utils/printer.js";
import { assertSafePackageSpec, assertSafeName } from "../utils/naming.js";
import { executeWithTelemetry } from "../ui/index.js";

export async function addPackageCommand(
      target: "frontend" | "backend" | "cli",
      packages: string[],
      opts?: { dev?: boolean; module?: string; layer?: string; dryRun?: boolean }
): Promise<void> {
      const config = loadConfig();

      if (packages.length === 0) {
            print.error("No packages specified");
            process.exit(1);
      }

      // pnpm/npm resolve to Windows .cmd shims and can only run through a
      // shell (see runner.ts); validate every package spec up front so none
      // of them can be interpreted as extra shell commands below.
      for (const pkg of packages) assertSafePackageSpec(pkg, "package name");

      if (opts?.dryRun) {
            print.dryRunBanner();
            console.log(`  Would install to ${chalk.bold(target)}: ${packages.join(", ")}`);
            if (target === "backend") {
                  const csproj = resolveCsproj(config, opts.module, opts.layer);
                  console.log(`  Target: ${chalk.dim(csproj)}`);
            }
            return;
      }

      print.header("Adding Packages", "");

      switch (target) {
            case "frontend": {
                  const devArgs = opts?.dev ? ["-D"] : [];
                  const res = await executeWithTelemetry({
                        title: `Installing Frontend Packages: ${packages.join(", ")}`,
                        command: "pnpm",
                        args: ["add", ...devArgs, ...packages],
                        mode: "package-manager",
                        cwd: config.paths.frontend.root,
                  });
                  if (!res.ok) process.exit(res.exitCode || 1);
                  break;
            }
            case "backend": {
                  const csproj = resolveCsproj(config, opts?.module, opts?.layer);
                  for (const pkg of packages) {
                        const res = await executeWithTelemetry({
                              title: `Adding NuGet Package [${pkg}] to ${opts?.module || "Backend"}`,
                              command: "dotnet",
                              args: ["add", csproj, "package", pkg],
                              mode: "package-manager",
                              cwd: config.paths.backend.root,
                        });
                        if (!res.ok) process.exit(res.exitCode || 1);
                  }
                  break;
            }
            case "cli": {
                  const res = await executeWithTelemetry({
                        title: `Installing CLI Packages: ${packages.join(", ")}`,
                        command: "npm",
                        args: ["install", ...packages],
                        mode: "package-manager",
                        cwd: join(config.rootDir, "SCRIPE-Dev-Tools", "scripe-cli"),
                  });
                  if (!res.ok) process.exit(res.exitCode || 1);
                  break;
            }
      }

      print.done(`Added ${packages.length} package(s) to ${target}`);
}

export async function removePackageCommand(
      target: "frontend" | "backend" | "cli",
      packages: string[],
      opts?: { module?: string; layer?: string; dryRun?: boolean }
): Promise<void> {
      const config = loadConfig();

      if (packages.length === 0) {
            print.error("No packages specified");
            process.exit(1);
      }

      // pnpm/npm resolve to Windows .cmd shims and can only run through a
      // shell (see runner.ts); validate every package spec up front so none
      // of them can be interpreted as extra shell commands below.
      for (const pkg of packages) assertSafePackageSpec(pkg, "package name");

      if (opts?.dryRun) {
            print.dryRunBanner();
            console.log(`  Would remove from ${chalk.bold(target)}: ${packages.join(", ")}`);
            return;
      }

      switch (target) {
            case "frontend": {
                  const res = await executeWithTelemetry({
                        title: `Removing Frontend Packages: ${packages.join(", ")}`,
                        command: "pnpm",
                        args: ["remove", ...packages],
                        mode: "package-manager",
                        cwd: config.paths.frontend.root,
                  });
                  if (!res.ok) process.exit(res.exitCode || 1);
                  break;
            }
            case "backend": {
                  const csproj = resolveCsproj(config, opts?.module, opts?.layer);
                  for (const pkg of packages) {
                        const res = await executeWithTelemetry({
                              title: `Removing NuGet Package [${pkg}] from ${opts?.module || "Backend"}`,
                              command: "dotnet",
                              args: ["remove", csproj, "package", pkg],
                              mode: "package-manager",
                              cwd: config.paths.backend.root,
                        });
                        if (!res.ok) process.exit(res.exitCode || 1);
                  }
                  break;
            }
            case "cli": {
                  const res = await executeWithTelemetry({
                        title: `Removing CLI Packages: ${packages.join(", ")}`,
                        command: "npm",
                        args: ["uninstall", ...packages],
                        mode: "package-manager",
                        cwd: join(config.rootDir, "SCRIPE-Dev-Tools", "scripe-cli"),
                  });
                  if (!res.ok) process.exit(res.exitCode || 1);
                  break;
            }
      }

      print.done(`Removed ${packages.length} package(s) from ${target}`);
}

export async function outdatedCommand(
      target?: "frontend" | "backend" | "cli",
      opts?: { json?: boolean }
): Promise<void> {
      const config = loadConfig();

      print.header("Outdated Packages", "");

      // Frontend
      if (!target || target === "frontend") {
            console.log(chalk.blue("  [Frontend]"));
            const result = tryRun("pnpm outdated", { cwd: config.paths.frontend.root });
            console.log(result.output || chalk.dim("  All packages up to date"));
            console.log();
      }

      // Backend
      if (!target || target === "backend") {
            console.log(chalk.green("  [Backend]"));
            const csprojFiles = findAllCsprojs(config.paths.backend.modulesDir);
            for (const csproj of csprojFiles) {
                  const result = tryRun(`dotnet list "${csproj}" package --outdated`, { cwd: config.paths.backend.root });
                  if (result.output.includes("has the following updates")) {
                        console.log(result.output);
                  }
            }
            if (csprojFiles.length === 0) {
                  console.log(chalk.dim("  No csproj files found"));
            }
            console.log();
      }

      // CLI
      if (!target || target === "cli") {
            console.log(chalk.magenta("  [CLI]"));
            const result = tryRun("npm outdated", { cwd: join(config.rootDir, "SCRIPE-Dev-Tools", "scripe-cli") });
            console.log(result.output || chalk.dim("  All packages up to date"));
      }
}

// ── Helpers ──

function resolveCsproj(config: any, module?: string, layer?: string): string {
      if (!module) {
            console.error(chalk.red("Backend target requires -m <module>. Example: scripe add backend Serilog -m Identity"));
            process.exit(1);
      }
      assertSafeName(module, "module name");
      if (layer) assertSafeName(layer, "layer name");

      const layerSuffix = layer ?? "Application";
      const csproj = join(
            config.paths.backend.modulesDir,
            module,
            `${module}.${layerSuffix}`,
            `${module}.${layerSuffix}.csproj`
      );

      if (!existsSync(csproj)) {
            console.error(chalk.red(`Project not found: ${csproj}`));
            console.log(chalk.dim(`  Available layers: Domain, Application, Infrastructure`));
            process.exit(1);
      }

      return csproj;
}

function findAllCsprojs(modulesDir: string): string[] {
      const csprojs: string[] = [];
      if (!existsSync(modulesDir)) return csprojs;

      for (const dir of readdirSync(modulesDir, { withFileTypes: true })) {
            if (!dir.isDirectory()) continue;
            const modPath = join(modulesDir, dir.name);
            for (const sub of readdirSync(modPath, { withFileTypes: true })) {
                  if (!sub.isDirectory()) continue;
                  const csproj = join(modPath, sub.name, `${sub.name}.csproj`);
                  if (existsSync(csproj)) csprojs.push(csproj);
            }
      }
      return csprojs;
}
