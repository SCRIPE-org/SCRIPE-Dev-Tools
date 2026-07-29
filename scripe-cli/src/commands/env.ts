/**
 * scripe env init / scripe env validate / scripe env generate
 * Comprehensive environment management with multi-environment support.
 *
 * Mapping:
 *   appsettings.json              → .env
 *   appsettings.Development.json  → .env.development
 *   appsettings.Production.json   → .env.production
 *   appsettings.example.json      → .env.example (committable)
 *   appsettings.local.json        → .env.local
 */

import chalk from "chalk";
import { loadConfig } from "../config/scripe-config.js";
import { existsSync, readFileSync, copyFileSync, writeFileSync } from "fs";
import { join, basename } from "path";
import * as print from "../utils/printer.js";

// ── Env mappings ────────────────────────────────────────────────────────
interface EnvMapping {
  source: string;        // appsettings file name
  output: string;        // .env file name
  label: string;         // display label
  committable?: boolean; // if true, safe to commit (no real secrets)
}

const ENV_MAPPINGS: EnvMapping[] = [
  { source: "appsettings.json",              output: ".env",              label: "Default"     },
  { source: "appsettings.Development.json",  output: ".env.development",  label: "Development" },
  { source: "appsettings.Production.json",   output: ".env.production",   label: "Production"  },
  { source: "appsettings.example.json",      output: ".env.example",      label: "Example",     committable: true },
  { source: "appsettings.local.json",        output: ".env.local",        label: "Local"       },
];

// ── Init command ────────────────────────────────────────────────────────
export async function envInitCommand(opts?: { force?: boolean; dryRun?: boolean }): Promise<void> {
      const config = loadConfig();
      const envFile = join(config.paths.frontend.root, ".env");
      const envExample = join(config.paths.frontend.root, ".env.example");

      if (!existsSync(envExample)) {
            print.error(".env.example not found");
            process.exit(1);
      }

      if (existsSync(envFile) && !opts?.force) {
            print.warn(".env already exists. Use --force to overwrite.");
            return;
      }

      if (opts?.dryRun) {
            print.dryRunBanner();
            print.fileAction(existsSync(envFile) ? "MODIFY" : "CREATE", envFile, "copy from .env.example");
            return;
      }

      copyFileSync(envExample, envFile);
      print.done(".env created from .env.example");
      console.log(chalk.dim("  Edit the values to match your environment."));
}

// ── Validate command ────────────────────────────────────────────────────
export async function envValidateCommand(opts?: { backend?: boolean; json?: boolean }): Promise<void> {
      const config = loadConfig();
      const results: { section: string; key: string; ok: boolean; value?: string; detail?: string }[] = [];

      // ── Frontend .env ──
      const envFile = join(config.paths.frontend.root, ".env");
      const envExample = join(config.paths.frontend.root, ".env.example");

      if (existsSync(envExample)) {
            const exampleVars = parseEnvFile(envExample);
            const actualVars = existsSync(envFile) ? parseEnvFile(envFile) : {};

            for (const key of Object.keys(exampleVars)) {
                  const actual = actualVars[key];
                  results.push({
                        section: ".env (Frontend)",
                        key,
                        ok: !!actual,
                        value: actual ? truncateValue(actual) : "[MISSING]",
                  });
            }
      }

      // ── Backend appsettings.json ──
      if (opts?.backend !== false) {
            const appSettingsPath = join(config.paths.backend.hostDir, "appsettings.json");
            if (existsSync(appSettingsPath)) {
                  try {
                        const settings = safeParseJson(appSettingsPath);
                        if (!settings) throw new Error("Failed to parse JSON");

                        // Required keys
                        const requiredKeys: [string, string[]][] = [
                              ["Database.Provider", ["Database", "Provider"]],
                              ["Database.ConnectionString", ["Database", "ConnectionString"]],
                              ["Jwt.Secret", ["Jwt", "Secret"]],
                              ["IdEncryption.Key", ["IdEncryption", "Key"]],
                        ];

                        const defaultSecrets = ["YourSuperSecretKeyHere", "CHANGE-THIS", "default", ""];

                        for (const [label, path] of requiredKeys) {
                              const val = getNestedValue(settings, path);
                              const isDefault = typeof val === "string" && defaultSecrets.some((d) =>
                                    val.toLowerCase().includes(d.toLowerCase())
                              );

                              results.push({
                                    section: "appsettings.json (Backend)",
                                    key: label,
                                    ok: val && !isDefault ? true : val ? "warn" as any : false,
                                    value: val ? "[SET]" : "[MISSING]",
                                    detail: isDefault ? "using default! Change for production" : undefined,
                              });
                        }
                  } catch {
                        results.push({ section: "appsettings.json", key: "parse", ok: false, detail: "invalid JSON" });
                  }
            }
      }

      // ── Output ──
      if (opts?.json) {
            console.log(JSON.stringify(results, null, 2));
            return;
      }

      print.header("Environment Validation", "");

      let currentSection = "";
      let hasErrors = false;

      for (const r of results) {
            if (r.section !== currentSection) {
                  currentSection = r.section;
                  console.log();
                  print.section(currentSection);
            }
            print.statusLine(r.ok as any, r.key, r.value, r.detail);
            if (r.ok === false) hasErrors = true;
      }

      console.log();
      if (hasErrors) {
            print.error("Some environment variables are missing or invalid");
            process.exit(1);
      } else {
            print.success("Environment configuration looks good!");
      }
}

// ── Generate command (enhanced multi-environment) ───────────────────────
export async function envGenerateCommand(opts?: {
      source?: string;
      output?: string;
      essential?: boolean;
      all?: boolean;
      production?: boolean;
      development?: boolean;
      example?: boolean;
      local?: boolean;
      frontend?: boolean;
      backend?: boolean;
      fullstack?: boolean;
      dryRun?: boolean;
}): Promise<void> {
      const config = loadConfig();
      const hostDir = config.paths.backend.hostDir;
      const frontendDir = config.paths.frontend.root;

      // Determine targets
      const isFrontend = !!opts?.frontend || !!opts?.fullstack || (!opts?.backend && !opts?.frontend);
      const isBackend = !!opts?.backend || !!opts?.fullstack || (!opts?.backend && !opts?.frontend);

      if (opts?.dryRun) {
            print.dryRunBanner();
      }

      // ─── Preset: --all → generate every available mapping ───
      if (opts?.all) {
            print.header("Generate All .env Files", "from appsettings → .env");
            let generatedBackend = 0;
            let generatedFrontend = 0;

            for (const mapping of ENV_MAPPINGS) {
                  const sourcePath = join(hostDir, mapping.source);
                  if (!existsSync(sourcePath)) {
                        console.log(chalk.dim(`  ⊘ ${mapping.source} not found — skipping`));
                        continue;
                  }

                  if (isBackend) {
                        const outputPath = join(hostDir, mapping.output);
                        const count = generateEnvFromFile(sourcePath, outputPath, mapping.source, opts?.essential, opts?.dryRun);
                        if (!opts?.dryRun) {
                              console.log(chalk.green(`  ✓ Backend ${mapping.output}`) + chalk.dim(` — ${count} keys from ${mapping.source}`));
                        }
                        generatedBackend++;
                  }

                  if (isFrontend) {
                        const outputPath = join(frontendDir, mapping.output);
                        const count = generateFrontendEnvFromFile(sourcePath, outputPath, mapping.source, opts?.dryRun);
                        if (!opts?.dryRun) {
                              console.log(chalk.green(`  ✓ Frontend ${mapping.output}`) + chalk.dim(` — ${count} keys from ${mapping.source}`));
                        }
                        generatedFrontend++;
                  }
            }
            console.log();
            if (opts?.dryRun) {
                  print.success(`Dry-run completed for ${generatedBackend} backend and ${generatedFrontend} frontend .env files.`);
            } else {
                  print.success(`Generated ${generatedBackend} backend and ${generatedFrontend} frontend .env files.`);
            }
            return;
      }

      // ─── Preset shortcuts: --production, --development, --example, --local ───
      const presetMappings: { flag: boolean | undefined; idx: number }[] = [
            { flag: opts?.production,  idx: 2 }, // appsettings.Production.json → .env.production
            { flag: opts?.development, idx: 1 }, // appsettings.Development.json → .env.development
            { flag: opts?.example,     idx: 3 }, // appsettings.example.json → .env.example
            { flag: opts?.local,       idx: 4 }, // appsettings.local.json → .env.local
      ];

      const activePresets = presetMappings.filter(p => p.flag);
      if (activePresets.length > 0) {
            for (const preset of activePresets) {
                  const mapping = ENV_MAPPINGS[preset.idx];
                  const sourcePath = join(hostDir, mapping.source);
                  if (!existsSync(sourcePath)) {
                        print.warn(`${mapping.source} not found at ${sourcePath}`);
                        continue;
                  }

                  if (isBackend) {
                        const outputPath = join(hostDir, mapping.output);
                        const count = generateEnvFromFile(sourcePath, outputPath, mapping.source, opts?.essential, opts?.dryRun);
                        if (!opts?.dryRun) {
                              print.success(`Backend ${mapping.output} generated (${count} keys from ${mapping.source})`);
                        }
                  }

                  if (isFrontend) {
                        const outputPath = join(frontendDir, mapping.output);
                        const count = generateFrontendEnvFromFile(sourcePath, outputPath, mapping.source, opts?.dryRun);
                        if (!opts?.dryRun) {
                              print.success(`Frontend ${mapping.output} generated (${count} keys from ${mapping.source})`);
                        }
                  }
            }
            return;
      }

      // ─── Manual: --source / --output (fallback) ───
      const sourceFile = opts?.source || "appsettings.json";
      const sourcePath = join(hostDir, sourceFile);

      if (!existsSync(sourcePath)) {
            print.error(`Source configuration file not found at ${sourcePath}`);
            process.exit(1);
      }

      if (opts?.output) {
            const outputPath = opts.output;
            if (opts.frontend) {
                  const count = generateFrontendEnvFromFile(sourcePath, outputPath, sourceFile, opts?.dryRun);
                  if (!opts?.dryRun) {
                        print.success(`Frontend env file generated successfully at ${outputPath}`);
                  }
            } else {
                  const count = generateEnvFromFile(sourcePath, outputPath, sourceFile, opts?.essential, opts?.dryRun);
                  if (!opts?.dryRun) {
                        print.success(`Backend env file generated successfully at ${outputPath}`);
                  }
            }
      } else {
            const mapping = ENV_MAPPINGS.find(m => m.source === sourceFile) || ENV_MAPPINGS[0];
            if (isBackend) {
                  const outputPath = join(hostDir, mapping.output);
                  const count = generateEnvFromFile(sourcePath, outputPath, sourceFile, opts?.essential, opts?.dryRun);
                  if (!opts?.dryRun) {
                        print.success(`Backend ${mapping.output} generated (${count} keys)`);
                  }
            }
            if (isFrontend) {
                  const outputPath = join(frontendDir, mapping.output);
                  const count = generateFrontendEnvFromFile(sourcePath, outputPath, sourceFile, opts?.dryRun);
                  if (!opts?.dryRun) {
                        print.success(`Frontend ${mapping.output} generated (${count} keys)`);
                  }
            }
      }
}

// ── Core generator function ─────────────────────────────────────────────

function generateEnvFromFile(sourcePath: string, outputPath: string, sourceLabel: string, essential?: boolean, dryRun?: boolean): number {
      const settings = safeParseJson(sourcePath);
      if (!settings) {
            print.error(`Failed to parse ${sourceLabel}`);
            process.exit(1);
      }

      const flatVars: Record<string, string> = {};

      function flatten(obj: any, prefix = "") {
            if (obj === null || obj === undefined) return;
            if (typeof obj !== "object") {
                  flatVars[prefix] = String(obj);
                  return;
            }
            if (Array.isArray(obj)) {
                  obj.forEach((item, index) => {
                        flatten(item, prefix ? `${prefix}__${index}` : String(index));
                  });
                  return;
            }
            for (const key of Object.keys(obj)) {
                  const newPrefix = prefix ? `${prefix}__${key}` : key;
                  flatten(obj[key], newPrefix);
            }
      }

      flatten(settings);

      let keys = Object.keys(flatVars);
      if (essential) {
            const essentialKeywords = [
                  "ConnectionString", "Provider", "Secret", "Key", "User", "Pass",
                  "AllowedOrigins", "PlatformDomain", "CnameTarget", "FrontendBaseUrl",
                  "RpId", "RpName", "Origin", "Mode", "Host", "Port", "FromEmail",
                  "FromName", "EnableSsl", "Enabled", "SecretKey", "PublishableKey",
                  "WebhookSecret", "ClientId", "ClientSecret", "ApiKey", "HmacSecret",
                  "AccountSid", "AuthToken", "FromNumber"
            ];
            keys = keys.filter(k => essentialKeywords.some(kw => k.includes(kw)));
      }

      // Group by top-level section for readability
      const sections: Record<string, string[]> = {};
      for (const key of keys.sort()) {
            const topSection = key.split("__")[0];
            if (!sections[topSection]) sections[topSection] = [];
            sections[topSection].push(key);
      }

      const lines = [
            `# ═══════════════════════════════════════════════════════════════`,
            `# Auto-generated .env from ${sourceLabel}`,
            `# Generated by: scripe env generate`,
            `# Timestamp: ${new Date().toISOString()}`,
            `# ═══════════════════════════════════════════════════════════════`,
            "",
      ];

      let totalKeys = 0;
      for (const [section, sectionKeys] of Object.entries(sections)) {
            lines.push(`# ── ${section} ${"─".repeat(Math.max(0, 56 - section.length))}`);
            for (const key of sectionKeys) {
                  lines.push(`${key}=${flatVars[key]}`);
                  totalKeys++;
            }
            lines.push("");
      }

      if (dryRun) {
            print.fileAction(existsSync(outputPath) ? "MODIFY" : "CREATE", outputPath, `generate from ${sourceLabel} (${totalKeys} keys)`);
            return totalKeys;
      }

      writeFileSync(outputPath, lines.join("\n"));
      return totalKeys;
}

function generateFrontendEnvFromFile(sourcePath: string, outputPath: string, sourceLabel: string, dryRun?: boolean): number {
      const settings = safeParseJson(sourcePath);
      if (!settings) {
            print.error(`Failed to parse ${sourceLabel}`);
            process.exit(1);
      }

      const services = settings.ServiceDiscovery?.Services;
      if (!services) {
            return 0;
      }

      const lines = [
            `# ═══════════════════════════════════════════════════════════════`,
            `# Auto-generated frontend .env from ${sourceLabel}`,
            `# Generated by: scripe env generate`,
            `# Timestamp: ${new Date().toISOString()}`,
            `# ═══════════════════════════════════════════════════════════════`,
            "",
      ];

      const mappings = [
            { key: "NEXT_PUBLIC_API_URL",              service: "Identity" },
            { key: "NEXT_PUBLIC_ENTITLEMENTS_API_URL",  service: "Entitlements" },
            { key: "NEXT_PUBLIC_COMPLIANCE_API_URL",    service: "Compliance" },
            { key: "NEXT_PUBLIC_PLUGINS_API_URL",       service: "Plugins" },
            { key: "NEXT_PUBLIC_MARKETPLACE_API_URL",    service: "Marketplace" },
      ];

      let count = 0;
      for (const map of mappings) {
            let val = services[map.service];
            if (val) {
                  if (!val.endsWith("/api")) {
                        val = val.endsWith("/") ? `${val}api` : `${val}/api`;
                  }
                  lines.push(`${map.key}=${val}`);
                  count++;
            }
      }

      if (dryRun) {
            print.fileAction(existsSync(outputPath) ? "MODIFY" : "CREATE", outputPath, `generate frontend from ServiceDiscovery in ${sourceLabel} (${count} keys)`);
            return count;
      }

      writeFileSync(outputPath, lines.join("\n"));
      return count;
}

// ── Shared helpers ──────────────────────────────────────────────────────


function safeParseJson(filePath: string): any | null {
      try {
            let content = readFileSync(filePath, "utf-8").replace(/^\uFEFF/, "");
            // Strip comments (single-line and multi-line) while preserving strings
            content = content.replace(
                  /("(?:[^"\\]|\\.)*")|\/\*[\s\S]*?\*\/|\/\/.*/g,
                  (_, str) => str ?? ""
            );
            return JSON.parse(content);
      } catch {
            return null;
      }
}

function parseEnvFile(filePath: string): Record<string, string> {
      const vars: Record<string, string> = {};
      const content = readFileSync(filePath, "utf-8");
      for (const line of content.split("\n")) {
            const trimmed = line.trim();
            if (!trimmed || trimmed.startsWith("#")) continue;
            const eq = trimmed.indexOf("=");
            if (eq === -1) continue;
            const key = trimmed.substring(0, eq).trim();
            const value = trimmed.substring(eq + 1).trim();
            vars[key] = value;
      }
      return vars;
}

function getNestedValue(obj: any, path: string[]): any {
      let current = obj;
      for (const key of path) {
            if (current == null || typeof current !== "object") return undefined;
            current = current[key];
      }
      return current;
}

function truncateValue(val: string): string {
      if (val.length <= 40) return val;
      return val.substring(0, 37) + "...";
}
