import { readFile } from "node:fs/promises";
import { loadConfig, resolveDiagnosticFlags } from "../config/scripe-config.js";
import { executeWithTelemetry } from "../ui/index.js";
import { renderWarningBox } from "../ui/engine/warning-box.js";
import { renderDiagnosticBox } from "../ui/engine/diagnostic-box.js";
import { analyzeViteBuild, asWarning, type BuildReport } from "../ui/engine/vite-diagnostics.js";
import chalk from "chalk";

interface Options {
  fromLog?: string;
  json?: boolean;
  strict?: boolean;
  verbose?: boolean;
}

export async function frontendBuild(opts: Options): Promise<number> {
  let report: BuildReport;
  let exitCode = 0;
  if (opts.fromLog) {
    try {
      const raw = await readFile(opts.fromLog);
      const text = raw.toString(raw[0] === 255 && raw[1] === 254 ? "utf16le" : "utf8");
      report = analyzeViteBuild(text.split(/[\r\n]+/));
      if (!report.builds.length && !report.errors.length) {
        report.errors.push("No completed Vite build found. Capture the full output including stderr.");
      }
    } catch (error) {
      report = { builds: [], warnings: [], errors: [String(error)] };
    }
    if (report.errors.length) exitCode = 1;
    if (!opts.json) {
      const flags = resolveDiagnosticFlags(opts);
      if (flags.showErrors) for (const offense of report.errors) {
        renderDiagnosticBox({ title: "Build log", offense, suggestion: /failed to resolve import|could not resolve/i.test(offense)
          ? "Verify the file, case and alias on this branch. If the file exists, restart Vite after config or branch changes."
          : "Check the first failure and rerun the build." });
      }
      if (flags.showWarnings) for (const item of report.warnings) renderWarningBox(asWarning(item, opts.verbose));
      if (flags.showSummary) {
        const color = exitCode ? chalk.red : report.warnings.length ? chalk.yellow : chalk.green;
        console.log(color("  Saved log  ·  " + report.errors.length + " error lines  ·  " +
          report.warnings.length + " warning groups  ·  " + report.builds.join("  ·  ")));
      }
    }
  } else {
    const result = await executeWithTelemetry({
      title: "SCRIPE Frontend Production Build (Vite + Node)",
      command: "pnpm",
      args: ["run", "build"],
      mode: "pnpm-build",
      cwd: loadConfig().paths.frontend.root,
      captureOnly: opts.json,
    });
    exitCode = result.exitCode;
    report = result.buildReport ?? { builds: [], warnings: [], errors: [] };
    if (!result.ok && !report.errors.length) report.errors.push(...result.errors.map(e => e.offense || e.title));
  }

  if (!exitCode && opts.strict && report.warnings.length) exitCode = 2;
  if (opts.json) {
    console.log(JSON.stringify({ source: opts.fromLog ? "log" : "build", exitCode, ...report }));
  } else if (exitCode === 2 && opts.strict && report.warnings.length) {
    console.error(chalk.yellow("  Strict mode rejected build warnings."));
  }
  return exitCode;
}
