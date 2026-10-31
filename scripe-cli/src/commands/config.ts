/**
 * SCRIPE CLI — Configuration Management Command
 *
 * Inspect, query, and modify persistent platform configurations and diagnostics
 * defaults in scripe.config.json.
 */

import { readFileSync, writeFileSync } from "fs";
import { join } from "path";
import chalk from "chalk";
import {
  loadConfig,
  loadDiagnosticsConfig,
  getConfigValue,
  setConfigValue,
  findProjectRoot,
  type ScripeConfig,
} from "../config/scripe-config.js";
import { getActiveTheme, buildFramedCardString } from "../ui/index.js";
import { log } from "../utils/logger.js";

export interface ConfigShowOptions {
  resolved?: boolean;
  json?: boolean;
}

/**
 * Display current configuration dashboard with theme framing
 */
export async function configShowCommand(opts: ConfigShowOptions = {}): Promise<void> {
  const config = loadConfig();

  if (opts.json) {
    console.log(JSON.stringify(config, null, 2));
    return;
  }

  const theme = getActiveTheme();
  const diag = loadDiagnosticsConfig();

  log.header("PLATFORM CONFIGURATION DASHBOARD");

  // Section 1: Platform & Defaults
  const platformRows = [
    `Project Root    : ${theme.colors.highlight(config.rootDir)}`,
    `Active Theme    : ${theme.colors.primary(theme.name)} ${theme.colors.muted(`[Direction ${theme.directionNumber}/10]`)}`,
    `Default DB Env  : ${theme.colors.highlight(config.defaults?.env || "Development")}`,
    `Default Provider: ${theme.colors.highlight(config.defaults?.provider || "PostgreSql")}`,
    `Target Framework: ${theme.colors.highlight(config.defaults?.targetFramework || "net9.0")}`,
    `Languages       : ${theme.colors.highlight((config.defaults?.languages || ["en", "ar"]).join(", "))}`,
  ];
  console.log(buildFramedCardString("Platform Defaults & Identity", platformRows, theme));
  console.log();

  // Section 2: Diagnostics & Output Policy
  const formatBool = (val: boolean) =>
    val ? theme.colors.success("Enabled (true)") : theme.colors.muted("Disabled (false)");

  const diagRows = [
    `Show Errors         : ${formatBool(diag.showErrors)}`,
    `Show Warnings       : ${formatBool(diag.showWarnings)}`,
    `Show Info Messages  : ${formatBool(diag.showInfo)}`,
    `Show Vulnerabilities: ${formatBool(diag.showVulnerabilities)}`,
    `Show Audit Summary  : ${formatBool(diag.showSummary)}`,
    `Behavior            : ${theme.colors.muted("Diagnostics are displayed by default on command exit")}`,
    `Opt-out Flags       : ${theme.colors.accent("--no-warnings, --no-errors, --no-summary, -q")}`,
  ];
  console.log(buildFramedCardString("Runtime Diagnostics & Audit Policy", diagRows, theme));
  console.log();

  // Section 3: Paths
  if (opts.resolved) {
    const pathRows = [
      `Backend Root    : ${theme.colors.highlight(config.paths.backend.root)}`,
      `Backend Solution: ${theme.colors.highlight(config.paths.backend.solutionFile)}`,
      `Backend Modules : ${theme.colors.highlight(config.paths.backend.modulesDir)}`,
      `Backend Host API: ${theme.colors.highlight(config.paths.backend.hostDir)}`,
      `Frontend Root   : ${theme.colors.highlight(config.paths.frontend.root)}`,
      `Frontend Modules: ${theme.colors.highlight(config.paths.frontend.modulesDir)}`,
    ];
    console.log(buildFramedCardString("Resolved Absolute Paths", pathRows, theme));
    console.log();
  }

  log.info(
    `Use ${theme.colors.primary("scripe config get <key>")} or ${theme.colors.primary("scripe config set <key> <val>")} to inspect and update preferences.`
  );
  console.log();
}

/**
 * Query a specific dot-notated configuration value
 */
export async function configGetCommand(keyPath: string, opts: { json?: boolean } = {}): Promise<void> {
  const value = getConfigValue(keyPath);
  const theme = getActiveTheme();

  if (opts.json) {
    console.log(JSON.stringify({ key: keyPath, value }, null, 2));
    return;
  }

  if (value === undefined) {
    log.warn(`Configuration key ${chalk.bold(keyPath)} is not set (undefined).`);
    return;
  }

  log.header(`CONFIGURATION VALUE: ${keyPath}`);
  const formattedVal =
    typeof value === "object"
      ? JSON.stringify(value, null, 2)
      : String(value);

  console.log(`  ${theme.colors.primary(theme.glyphs.diamond)} ${theme.colors.muted(keyPath)} = ${theme.colors.highlight(formattedVal)}\n`);
}

/**
 * Set a specific dot-notated configuration value in scripe.config.json
 */
export async function configSetCommand(keyPath: string, rawVal: string): Promise<void> {
  const theme = getActiveTheme();
  const previousValue = getConfigValue(keyPath);
  const { value, configPath } = setConfigValue(keyPath, rawVal);

  log.header("CONFIGURATION UPDATED");

  const rows = [
    `Key Path       : ${theme.colors.primary(keyPath)}`,
    `Previous Value : ${theme.colors.muted(String(previousValue ?? "(not set)"))}`,
    `New Value      : ${theme.colors.success(String(value))}`,
    `Target Config  : ${theme.colors.highlight(configPath)}`,
  ];

  console.log(buildFramedCardString("Configuration Persistence", rows, theme));
  console.log();
  log.success(`Successfully committed "${keyPath}" = ${JSON.stringify(value)} to configuration.`);
  console.log();
}

/**
 * Reset a configuration section to platform baseline defaults
 */
export async function configResetCommand(section?: string): Promise<void> {
  const theme = getActiveTheme();
  const { rootDir, configName } = findProjectRoot();
  const configPath = join(rootDir, configName);
  const raw = readFileSync(configPath, "utf-8");
  const config: ScripeConfig = JSON.parse(raw);

  const targetSection = (section || "diagnostics").toLowerCase();

  if (targetSection === "diagnostics") {
    config.diagnostics = {
      showErrors: true,
      showWarnings: true,
      showInfo: true,
      showVulnerabilities: true,
      showSummary: true,
    };
    writeFileSync(configPath, JSON.stringify(config, null, 6) + "\n", "utf-8");
    log.header("DIAGNOSTICS CONFIGURATION RESET");
    log.success("Diagnostics restored to standard defaults (all categories enabled by default).");
  } else {
    log.warn(`Reset for section "${section}" is not currently supported. Supported sections: "diagnostics".`);
  }
}
