/**
 * scripe secrets generate Cryptographic secret generation
 * scripe audit Security vulnerability scan
 */

import chalk from "chalk";
import { randomBytes } from "crypto";
import { execFileSync } from "child_process";
import { loadConfig } from "../config/scripe-config.js";
import { existsSync, readFileSync, writeFileSync } from "fs";
import { join } from "path";
import readline from "readline";
import { tryRun } from "../utils/runner.js";
import * as print from "../utils/printer.js";
import { executeWithTelemetry, getActiveTheme } from "../ui/index.js";
import { buildFramedCardString } from "../ui/engine/cards.js";

// ── Secret Registry Definition ──

export interface SecretDefinition {
      key: string;
      label: string;
      category: string;
      bytes?: number;      // default: 32
      format?: "base64" | "hex"; // default: base64
      generatable: boolean; // true for crypto keys, false for API keys/tokens
      frontendEnvKey?: string; // optional companion env key for shared S2S secrets (e.g., Next.js BFF relay)
}

export const SECRET_REGISTRY: SecretDefinition[] = [
      // Generatable secrets
      {
            key: "Jwt.Secret",
            label: "JWT Signing Secret",
            category: "Authentication",
            bytes: 32,
            format: "base64",
            generatable: true
      },
      {
            key: "Jwt.RefreshSecret",
            label: "Refresh Token Secret",
            category: "Authentication",
            bytes: 32,
            format: "base64",
            generatable: true
      },
      {
            key: "IdEncryption.Key",
            label: "AES ID Encryption Key",
            category: "Encryption",
            bytes: 32,
            format: "base64",
            generatable: true
      },
      {
            key: "Csrf.Secret",
            label: "CSRF HMAC Secret",
            category: "CSRF",
            bytes: 32,
            format: "base64",
            generatable: true
      },
      {
            key: "SignupSecurity.HmacKey",
            label: "Signup HMAC Key",
            category: "Signup",
            bytes: 32,
            format: "base64",
            generatable: true
      },
      {
            key: "Verification.VerifierKey",
            label: "OTP Verification HMAC Key",
            category: "Authentication",
            bytes: 32,
            format: "hex",
            generatable: true
      },
      {
            key: "Authentication.CentralFederation.SessionRelayHmacSecret",
            label: "Central Federation Session Relay HMAC Secret",
            category: "Authentication",
            bytes: 32,
            format: "hex",
            generatable: true,
            frontendEnvKey: "SCRIPE_SESSION_RELAY_HMAC_SECRET"
      },
      {
            key: "Security.InternalApiKey",
            label: "Internal S2S API Key",
            category: "Authentication",
            bytes: 32,
            format: "hex",
            generatable: true
      },
      {
            key: "CustomFields.EncryptionKey",
            label: "Custom Fields AES Encryption Key",
            category: "Encryption",
            bytes: 32,
            format: "base64",
            generatable: true
      },
      {
            key: "GeoIp.OriginVerificationSecret",
            label: "Edge Origin Verification Secret",
            category: "Security",
            bytes: 32,
            format: "hex",
            generatable: true
      },
      // User-provided secrets
      {
            key: "Stripe.SecretKey",
            label: "Stripe Secret Key",
            category: "Payment",
            generatable: false
      },
      {
            key: "Stripe.WebhookSecret",
            label: "Stripe Webhook Secret",
            category: "Payment",
            generatable: false
      },
      {
            key: "Stripe.ConnectWebhookSecret",
            label: "Stripe Connect Webhook Secret",
            category: "Payment",
            generatable: false
      },
      {
            key: "PayPal.ClientSecret",
            label: "PayPal Client Secret",
            category: "Payment",
            generatable: false
      },
      {
            key: "Paymob.ApiKey",
            label: "Paymob API Key",
            category: "Payment",
            generatable: false
      },
      {
            key: "Paymob.HmacSecret",
            label: "Paymob HMAC Secret",
            category: "Payment",
            generatable: false
      },
      {
            key: "Email.Pass",
            label: "Email SMTP Password",
            category: "Email",
            generatable: false
      },
      {
            key: "SmsProvider.Twilio.AuthToken",
            label: "Twilio Auth Token",
            category: "SMS",
            generatable: false
      },
      {
            key: "ExternalAuth.Google.ClientSecret",
            label: "Google OAuth Secret",
            category: "OAuth",
            generatable: false
      },
      {
            key: "ExternalAuth.Facebook.AppSecret",
            label: "Facebook App Secret",
            category: "OAuth",
            generatable: false
      },
      {
            key: "ExternalAuth.Microsoft.ClientSecret",
            label: "Microsoft OAuth Secret",
            category: "OAuth",
            generatable: false
      },
      {
            key: "Email.Resend.ApiKey",
            label: "Resend Email API Key",
            category: "Email",
            generatable: false
      },
      {
            key: "BlobStorage.AwsAccessKey",
            label: "Blob Storage S3 Access Key",
            category: "Storage",
            generatable: false
      },
      {
            key: "BlobStorage.AwsSecretKey",
            label: "Blob Storage S3 Secret Key",
            category: "Storage",
            generatable: false
      },
      {
            key: "Database.ConnectionString",
            label: "Primary Database Connection String",
            category: "Database",
            generatable: false
      }
];

// ── Helper Functions ──

function generateRandomSecret(bytes = 32, format: "base64" | "hex" = "base64"): string {
      const buf = randomBytes(bytes);
      return format === "hex" ? buf.toString("hex") : buf.toString("base64");
}

function cleanJson(jsonStr: string): string {
      // Remove single-line comments while preserving strings
      let clean = jsonStr.replace(/("(?:[^"\\]|\\.)*")|\/\*[\s\S]*?\*\/|\/\/.*/g, (_, str) => str ?? "");
      // Remove trailing commas before closing braces/brackets
      clean = clean.replace(/,(\s*[\]}])/g, "$1");
      return clean;
}

function getValueFromJson(jsonStr: string, keyPath: string): any {
      try {
            const clean = cleanJson(jsonStr);
            const obj = JSON.parse(clean);
            const parts = keyPath.split(".");
            let current = obj;
            for (const p of parts) {
                  if (current && typeof current === "object" && p in current) {
                        current = current[p];
                  } else {
                        return undefined;
                  }
            }
            return current;
      } catch {
            // Fallback: regex search
            const parts = keyPath.split(".");
            if (parts.length === 2) {
                  const regex = new RegExp(`"${parts[1]}"\\s*:\\s*"([^"]*)"`);
                  const match = jsonStr.match(regex);
                  if (match) return match[1];
            }
            return undefined;
      }
}

function replaceJsonValue(content: string, keyPath: string, newValue: string): string {
      const parts = keyPath.split(".");
      if (parts.length === 1) {
            const regex = new RegExp(`("${parts[0]}"\\s*:\\s*)"[^"]*"`, "g");
            return content.replace(regex, `$1"${newValue}"`);
      }
      if (parts.length === 2) {
            const parent = parts[0];
            const child = parts[1];
            const regex = new RegExp(`("${parent}"\\s*:\\s*\\{[^{}]*?"${child}"\\s*:\\s*)"[^"]*"`, "gi");
            if (regex.test(content)) {
                  return content.replace(regex, `$1"${newValue}"`);
            }
      }
      if (parts.length === 3) {
            const grandParent = parts[0];
            const parent = parts[1];
            const child = parts[2];
            const regex = new RegExp(`("${grandParent}"\\s*:\\s*\\{[^{}]*?"${parent}"\\s*:\\s*\\{[^{}]*?"${child}"\\s*:\\s*)"[^"]*"`, "gi");
            if (regex.test(content)) {
                  return content.replace(regex, `$1"${newValue}"`);
            }
      }
      const lastPart = parts[parts.length - 1];
      const fallbackRegex = new RegExp(`("${lastPart}"\\s*:\\s*)"[^"]*"`, "g");
      return content.replace(fallbackRegex, `$1"${newValue}"`);
}

function parseEnvFile(filePath: string): Record<string, string> {
      if (!existsSync(filePath)) return {};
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

function getEnvValue(
      envVars: Record<string, string>,
      keyPath: string,
      extraEnvKeys: string[] = []
): { envKey: string; value: string } | undefined {
      const parts = keyPath.split(".");
      const candidates = [
            parts.join("__"),
            parts.join("__").toUpperCase(),
            parts.join("_").toUpperCase(),
            ...extraEnvKeys
      ];
      for (const c of candidates) {
            if (envVars[c] !== undefined) {
                  return { envKey: c, value: envVars[c] };
            }
      }
      return undefined;
}

function updateEnvContent(
      content: string,
      keyPath: string,
      value: string,
      extraEnvKeys: string[] = []
): string {
      const parts = keyPath.split(".");
      const envKey = parts.join("__");
      const candidates = [
            parts.join("__"),
            parts.join("__").toUpperCase(),
            parts.join("_").toUpperCase()
      ];
      let next = content;
      let matchedPrimary = false;
      for (const c of candidates) {
            const regex = new RegExp(`^${c}=.*`, "m");
            if (regex.test(next)) {
                  next = next.replace(regex, `${c}=${value}`);
                  matchedPrimary = true;
                  break;
            }
      }
      if (!matchedPrimary) {
            const topSection = parts[0];
            const sectionMarker = `# ── ${topSection}`;
            const idx = next.indexOf(sectionMarker);
            if (idx !== -1) {
                  const nextLineIdx = next.indexOf("\n", idx);
                  if (nextLineIdx !== -1) {
                        next = next.slice(0, nextLineIdx + 1) + `${envKey}=${value}\n` + next.slice(nextLineIdx + 1);
                  } else {
                        next = next + `\n${envKey}=${value}`;
                  }
            } else {
                  next = next + `\n${envKey}=${value}`;
            }
      }
      for (const extraKey of extraEnvKeys) {
            const extraRegex = new RegExp(`^${extraKey}=.*`, "m");
            if (extraRegex.test(next)) {
                  next = next.replace(extraRegex, `${extraKey}=${value}`);
            } else {
                  next = next.endsWith("\n") ? `${next}${extraKey}=${value}\n` : `${next}\n${extraKey}=${value}\n`;
            }
      }
      return next;
}

const PLACEHOLDERS = [
      "change-this",
      "placeholder",
      "replace_with",
      "your_",
      "development-default",
      "production-default",
      "sk_test_your_secret_key",
      "pk_test_your_publishable_key",
      "whsec_your_webhook_secret",
      "whsec_your_connect_webhook_secret",
      "your_gmail_app_password",
      "your_twilio_account_sid",
      "your_twilio_auth_token",
      "your_server",
      "your_db",
      "your_user",
      "your_password"
];

function isPlaceholder(val: any): boolean {
      if (typeof val !== "string") return false;
      const v = val.toLowerCase();
      return PLACEHOLDERS.some(p => v.includes(p)) || val.trim() === "";
}

function askConfirmation(query: string): Promise<boolean> {
      const rl = readline.createInterface({
            input: process.stdin,
            output: process.stdout
      });
      return new Promise(resolve => rl.question(query, answer => {
            rl.close();
            resolve(answer.trim().toLowerCase() === "y" || answer.trim().toLowerCase() === "yes");
      }));
}

async function confirmOverwrites(keys: string[], force?: boolean): Promise<boolean> {
      if (keys.length === 0 || force) return true;
      if (!process.stdin.isTTY) {
            print.error("Error: Overwriting existing secrets requires the --force flag in non-interactive environments.");
            process.exit(1);
      }
      console.log(chalk.yellow(`\n  ⚠️  Warning: The following keys already have active (non-placeholder) secrets:`));
      for (const k of keys) {
            console.log(`    - ${chalk.bold(k)}`);
      }
      const confirmed = await askConfirmation(chalk.cyan("\n  Do you want to overwrite them? (y/N): "));
      return confirmed;
}

// ── Secrets Generate Command ──

export async function secretsGenerateCommand(opts: {
      jwt?: boolean;
      aes?: boolean;
      csrf?: boolean;
      all?: boolean;
      apply?: boolean;
      env?: boolean;
      target?: string;
      audit?: boolean;
      dryRun?: boolean;
      force?: boolean;
}): Promise<void> {
      const config = loadConfig();
      
      if (opts.audit) {
            runSecretsAudit(config);
            return;
      }

      // Determine target filenames
      let fileName = "appsettings.json";
      let envFileName = ".env";
      
      if (opts.target) {
            const tgt = opts.target.toLowerCase();
            if (tgt === "production") {
                  fileName = "appsettings.Production.json";
                  envFileName = ".env.production";
            } else if (tgt === "development") {
                  fileName = "appsettings.Development.json";
                  envFileName = ".env.development";
            } else if (tgt === "local") {
                  fileName = "appsettings.local.json";
                  envFileName = ".env.local";
            } else if (tgt === "example") {
                  fileName = "appsettings.example.json";
                  envFileName = ".env.example";
            } else if (tgt.includes("oracle")) {
                  fileName = "appsettings.Oracle.example.json";
                  envFileName = ".env.example"; // standard fallback for DB examples
            } else if (tgt.includes("postgres")) {
                  fileName = "appsettings.PostgreSQL.example.json";
                  envFileName = ".env.example";
            } else {
                  fileName = `appsettings.${opts.target}.json`;
                  envFileName = `.env.${opts.target}`;
            }
      }

      const hostDir = config.paths.backend.hostDir;
      const frontendDir = config.paths.frontend.root;
      
      const appSettingsPath = join(hostDir, fileName);
      const envPath = join(frontendDir, envFileName);

      // Filter secrets to generate
      const filterAll = opts.all || (!opts.jwt && !opts.aes && !opts.csrf);
      const toGenerate = SECRET_REGISTRY.filter(s => s.generatable && (
            filterAll ||
            (opts.jwt && s.key.startsWith("Jwt.")) ||
            (opts.aes && s.key === "IdEncryption.Key") ||
            (opts.csrf && s.key === "Csrf.Secret")
      ));

      if (toGenerate.length === 0) {
            print.warn("No generatable secrets selected.");
            return;
      }

      // Overwrite protection & checks
      const overwrittenKeys: string[] = [];
      let appsettingsContent = "";
      let envContent = "";

      if (opts.apply && existsSync(appSettingsPath)) {
            appsettingsContent = readFileSync(appSettingsPath, "utf-8");
            for (const s of toGenerate) {
                  const currentVal = getValueFromJson(appsettingsContent, s.key);
                  if (currentVal && !isPlaceholder(currentVal)) {
                        overwrittenKeys.push(`${fileName} → ${s.key}`);
                  }
            }
      }

      if (opts.env && existsSync(envPath)) {
            envContent = readFileSync(envPath, "utf-8");
            const envVars = parseEnvFile(envPath);
            for (const s of toGenerate) {
                  const match = getEnvValue(envVars, s.key, s.frontendEnvKey ? [s.frontendEnvKey] : []);
                  if (match && !isPlaceholder(match.value)) {
                        overwrittenKeys.push(`${envFileName} → ${match.envKey}`);
                  }
            }
      }

      // Dry run mode
      if (opts.dryRun) {
            print.dryRunBanner();
            for (const s of toGenerate) {
                  console.log(`  Would generate: ${chalk.bold(s.label)}`);
                  console.log(`    Key: ${s.key}`);
                  console.log(`    Value: [random ${s.bytes ?? 32} bytes ${s.format ?? "base64"}]`);
            }
            if (opts.apply) console.log(chalk.yellow(`\n  Would apply to: ${fileName}`));
            if (opts.env) console.log(chalk.yellow(`  Would apply to: ${envFileName}`));
            return;
      }

      // Confirm overwrites
      if (overwrittenKeys.length > 0) {
            const confirmed = await confirmOverwrites(overwrittenKeys, opts.force);
            if (!confirmed) {
                  print.warn("Cancelled by user. No secrets were written.");
                  return;
            }
      }

      // Generate values
      const secrets = toGenerate.map(s => {
            const val = generateRandomSecret(s.bytes, s.format);
            return { ...s, value: val };
      });

      print.header("Secret Generation", "🔑");

      console.log(chalk.blue("  ── Generatable Secrets ──"));
      const redactStdout = Boolean(opts.apply || opts.env);
      for (const s of secrets) {
            console.log(`\n  ✓ ${chalk.bold(s.label)}`);
            console.log(`    ${chalk.dim("Key:")} ${s.key}`);
            const renderedValue = redactStdout
                  ? "[REDACTED — written directly to target configuration]"
                  : s.value;
            console.log(`    ${chalk.green("Value:")} ${renderedValue}`);
      }

      console.log(chalk.blue("\n  ── User-Provided Secrets (not auto-generated) ──"));
      const userProvided = SECRET_REGISTRY.filter(s => !s.generatable);
      for (const s of userProvided) {
            console.log(`  ○ ${s.label.padEnd(28)} → ${chalk.dim(s.key)}`);
      }

      // Apply to JSON config
      if (opts.apply) {
            try {
                  if (!existsSync(appSettingsPath)) {
                        print.error(`Target file ${fileName} does not exist at ${appSettingsPath}`);
                  } else {
                        let updated = appsettingsContent || readFileSync(appSettingsPath, "utf-8");
                        for (const s of secrets) {
                              updated = replaceJsonValue(updated, s.key, s.value);
                        }
                        writeFileSync(appSettingsPath, updated, "utf-8");
                        print.success(`Secrets successfully written to ${fileName}`);
                  }
            } catch (err: any) {
                  print.error(`Failed to update ${fileName}: ${err.message}`);
            }
      }

      // Apply to env file
      if (opts.env) {
            try {
                  if (!existsSync(envPath)) {
                        let content = `# Env file targeted: ${envFileName}\n`;
                        for (const s of secrets) {
                              content = updateEnvContent(content, s.key, s.value, s.frontendEnvKey ? [s.frontendEnvKey] : []);
                        }
                        writeFileSync(envPath, content, "utf-8");
                        print.success(`Secrets successfully written to new file ${envFileName}`);
                  } else {
                        let updated = envContent || readFileSync(envPath, "utf-8");
                        for (const s of secrets) {
                              updated = updateEnvContent(updated, s.key, s.value, s.frontendEnvKey ? [s.frontendEnvKey] : []);
                        }
                        writeFileSync(envPath, updated, "utf-8");
                        print.success(`Secrets successfully written to ${envFileName}`);
                  }
            } catch (err: any) {
                  print.error(`Failed to update ${envFileName}: ${err.message}`);
            }
      }

      if (!opts.apply && !opts.env) {
            console.log(chalk.dim(`\n  Use --apply to write to appsettings.json, --env for .env`));
            console.log(chalk.dim(`  Use --target <env> to specify target (e.g. production, example)`));
      }
}

// ── Secrets Audit Command ──

function runSecretsAudit(config: any): void {
      print.header("Secrets Configuration Audit", "🔒");
      
      const hostDir = config.paths.backend.hostDir;
      const frontendDir = config.paths.frontend.root;
      
      const filesToAudit = [
            { name: "appsettings.json", path: join(hostDir, "appsettings.json"), type: "json" },
            { name: "appsettings.Production.json", path: join(hostDir, "appsettings.Production.json"), type: "json" },
            { name: "appsettings.Development.json", path: join(hostDir, "appsettings.Development.json"), type: "json" },
            { name: "appsettings.local.json", path: join(hostDir, "appsettings.local.json"), type: "json" },
            { name: "appsettings.example.json", path: join(hostDir, "appsettings.example.json"), type: "json" },
            { name: "appsettings.Oracle.example.json", path: join(hostDir, "appsettings.Oracle.example.json"), type: "json" },
            { name: "appsettings.PostgreSQL.example.json", path: join(hostDir, "appsettings.PostgreSQL.example.json"), type: "json" },
            
            { name: ".env", path: join(hostDir, ".env"), type: "env", side: "Backend" },
            { name: ".env.production", path: join(hostDir, ".env.production"), type: "env", side: "Backend" },
            { name: ".env.development", path: join(hostDir, ".env.development"), type: "env", side: "Backend" },
            { name: ".env.local", path: join(hostDir, ".env.local"), type: "env", side: "Backend" },
            { name: ".env.example", path: join(hostDir, ".env.example"), type: "env", side: "Backend" },

            { name: ".env", path: join(frontendDir, ".env"), type: "env", side: "Frontend" },
            { name: ".env.production", path: join(frontendDir, ".env.production"), type: "env", side: "Frontend" },
            { name: ".env.local", path: join(frontendDir, ".env.local"), type: "env", side: "Frontend" },
            { name: ".env.example", path: join(frontendDir, ".env.example"), type: "env", side: "Frontend" }
      ];
      
      let totalIssues = 0;
      
      for (const file of filesToAudit) {
            if (!existsSync(file.path)) {
                  continue;
            }
            
            const fileLabel = file.side ? `[${file.side}] ${file.name}` : file.name;
            print.section(fileLabel);
            
            const isExampleFile = file.name.toLowerCase().includes("example");
            
            if (file.type === "json") {
                  try {
                        const content = readFileSync(file.path, "utf-8");
                        for (const s of SECRET_REGISTRY) {
                              const val = getValueFromJson(content, s.key);
                              if (val === undefined) {
                                    if (isExampleFile) {
                                          print.statusLine(true, s.label, "[MISSING]", "expected in example file");
                                    } else {
                                          print.statusLine(false, s.label, "[MISSING]", `key path '${s.key}' not found`);
                                          totalIssues++;
                                    }
                              } else if (isPlaceholder(val)) {
                                    if (isExampleFile) {
                                          print.statusLine(true, s.label, "[PLACEHOLDER]", "expected placeholder");
                                    } else {
                                          print.statusLine("warn", s.label, "[PLACEHOLDER]", `unsafe default value: "${val}"`);
                                          totalIssues++;
                                    }
                              } else {
                                    print.statusLine(true, s.label, "[SET]", s.generatable ? "valid random secret" : "configured");
                              }
                        }
                  } catch (err: any) {
                        print.statusLine(false, "JSON File Parse", "[ERROR]", err.message);
                        totalIssues++;
                  }
            } else {
                  try {
                        const envVars = parseEnvFile(file.path);
                        for (const s of SECRET_REGISTRY) {
                              const match = getEnvValue(envVars, s.key, s.frontendEnvKey ? [s.frontendEnvKey] : []);
                              if (!match) {
                                    if (isExampleFile) {
                                          print.statusLine(true, s.label, "[MISSING]", "expected in example file");
                                    } else {
                                          if (file.side === "Frontend" && !s.key.startsWith("ServiceDiscovery") && s.category !== "Authentication") {
                                                continue;
                                          }
                                          print.statusLine(false, s.label, "[MISSING]", `env key matching '${s.key}' not found`);
                                          totalIssues++;
                                    }
                              } else if (isPlaceholder(match.value)) {
                                    if (isExampleFile) {
                                          print.statusLine(true, s.label, "[PLACEHOLDER]", "expected placeholder");
                                    } else {
                                          print.statusLine("warn", s.label, "[PLACEHOLDER]", `unsafe default value: "${match.value}"`);
                                          totalIssues++;
                                    }
                              } else {
                                    print.statusLine(true, s.label, "[SET]", `${match.envKey} configured`);
                              }
                        }
                  } catch (err: any) {
                        print.statusLine(false, "Env File Parse", "[ERROR]", err.message);
                        totalIssues++;
                  }
            }
            console.log();
      }
      
      if (totalIssues > 0) {
            print.warn(`Audit finished: ${totalIssues} potential configuration issues/placeholders detected.`);
      } else {
            print.done("Audit complete: All active configuration files have valid secrets!");
      }
}

// ── Dependency Vulnerability Audit Command ──

export interface PnpmAuditSummary {
      low: number;
      moderate: number;
      high: number;
      critical: number;
      total: number;
      parseError: boolean;
      error?: string;
}

export function parsePnpmAuditJson(rawOutput: string, stderrHint = ""): PnpmAuditSummary {
      try {
            const jsonStart = rawOutput.indexOf("{");
            if (jsonStart < 0) {
                  return {
                        low: 0,
                        moderate: 0,
                        high: 0,
                        critical: 0,
                        total: 0,
                        parseError: true,
                        error: (stderrHint || rawOutput || "pnpm audit returned no JSON payload").trim().slice(0, 300),
                  };
            }
            const parsed = JSON.parse(rawOutput.slice(jsonStart));
            const v = parsed?.metadata?.vulnerabilities;
            if (!v || typeof v !== "object") {
                  return {
                        low: 0,
                        moderate: 0,
                        high: 0,
                        critical: 0,
                        total: 0,
                        parseError: true,
                        error: (parsed?.error?.summary || parsed?.message || stderrHint || "Missing metadata.vulnerabilities in pnpm audit output")
                              .toString()
                              .trim()
                              .slice(0, 300),
                  };
            }
            const low = Number(v.low ?? 0);
            const moderate = Number(v.moderate ?? 0);
            const high = Number(v.high ?? 0);
            const critical = Number(v.critical ?? 0);
            return {
                  low,
                  moderate,
                  high,
                  critical,
                  total: low + moderate + high + critical,
                  parseError: false,
            };
      } catch (err: any) {
            return {
                  low: 0,
                  moderate: 0,
                  high: 0,
                  critical: 0,
                  total: 0,
                  parseError: true,
                  error: (stderrHint || err?.message || "Malformed JSON from pnpm audit").toString().trim().slice(0, 300),
            };
      }
}

export interface DotnetVulnerablePackage {
      project: string;
      id: string;
      resolvedVersion: string;
      severity: string;
}

export interface DotnetAuditSummary {
      vulnerabilities: DotnetVulnerablePackage[];
      parseError: boolean;
      error?: string;
}

export function parseDotnetVulnerableJson(rawOutput: string, stderrHint = ""): DotnetAuditSummary {
      const results: DotnetVulnerablePackage[] = [];
      try {
            const jsonStart = rawOutput.indexOf("{");
            if (jsonStart < 0) {
                  return {
                        vulnerabilities: [],
                        parseError: true,
                        error: (stderrHint || rawOutput || "dotnet list package returned no JSON payload").trim().slice(0, 300),
                  };
            }
            const parsed = JSON.parse(rawOutput.slice(jsonStart));
            if (!Array.isArray(parsed?.projects)) {
                  return {
                        vulnerabilities: [],
                        parseError: true,
                        error: (stderrHint || "Missing projects[] array in dotnet vulnerability JSON").trim().slice(0, 300),
                  };
            }
            for (const proj of parsed.projects) {
                  for (const fw of proj?.frameworks ?? []) {
                        const pkgs = [...(fw?.topLevelPackages ?? []), ...(fw?.transitivePackages ?? [])];
                        for (const pkg of pkgs) {
                              for (const vuln of pkg?.vulnerabilities ?? []) {
                                    results.push({
                                          project: String(proj.path ?? ""),
                                          id: String(pkg.id ?? ""),
                                          resolvedVersion: String(pkg.resolvedVersion ?? ""),
                                          severity: String(vuln.severity ?? "Unknown"),
                                    });
                              }
                        }
                  }
            }
            return { vulnerabilities: results, parseError: false };
      } catch (err: any) {
            return {
                  vulnerabilities: [],
                  parseError: true,
                  error: (stderrHint || err?.message || "Malformed JSON from dotnet list package").toString().trim().slice(0, 300),
            };
      }
}

function runPnpmAuditRaw(cwd: string): { exitCode: number; stdout: string; stderr: string } {
      const pnpmCmd = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
      try {
            const stdout = execFileSync(pnpmCmd, ["audit", "--json"], {
                  cwd,
                  encoding: "utf-8",
                  stdio: ["ignore", "pipe", "pipe"],
                  shell: process.platform === "win32",
            });
            return { exitCode: 0, stdout, stderr: "" };
      } catch (err: any) {
            return {
                  exitCode: typeof err?.status === "number" ? err.status : 1,
                  stdout: String(err?.stdout ?? ""),
                  stderr: String(err?.stderr ?? err?.message ?? ""),
            };
      }
}

function runDotnetVulnJson(backendRoot: string, solutionFile: string): DotnetAuditSummary {
      try {
            const stdout = execFileSync(
                  "dotnet",
                  ["list", solutionFile, "package", "--vulnerable", "--include-transitive", "--format", "json"],
                  { cwd: backendRoot, encoding: "utf-8", stdio: ["ignore", "pipe", "pipe"] }
            );
            return parseDotnetVulnerableJson(stdout);
      } catch (err: any) {
            return parseDotnetVulnerableJson(
                  String(err?.stdout ?? ""),
                  String(err?.stderr ?? err?.message ?? "")
            );
      }
}

export async function auditCommand(
      target?: "frontend" | "backend",
      opts?: { json?: boolean; fix?: boolean; dryRun?: boolean }
): Promise<void> {
      const config = loadConfig();
      const theme = getActiveTheme();

      if (opts?.dryRun) {
            const dryRunLines: string[] = [
                  `${theme.colors.muted("Target Scope :")} ${theme.colors.highlight((target || "all").toUpperCase())}`,
                  `${theme.colors.muted("Frontend     :")} ${theme.colors.text("pnpm audit" + (opts?.fix ? " --fix" : ""))}`,
                  `${theme.colors.muted("Workspace    :")} ${theme.colors.text("pnpm audit (root)")}`,
                  `${theme.colors.muted("Backend      :")} ${theme.colors.text("dotnet list package --vulnerable --include-transitive")}`,
                  "",
                  `${theme.colors.accent(theme.glyphs.diamond)} ${theme.colors.muted("Dry-run preview mode. Zero dependency scans executed.")}`,
            ];
            if (opts?.json) {
                  console.log(JSON.stringify({ dryRun: true, target: target || "all" }, null, 2));
                  return;
            }
            console.log();
            console.log(buildFramedCardString("SECURITY VULNERABILITY AUDIT DRY-RUN PREVIEW", dryRunLines, theme));
            console.log();
            return;
      }

      if (opts?.json) {
            const feRaw = !target || target === "frontend"
                  ? runPnpmAuditRaw(config.paths.frontend.root)
                  : null;
            const frontend = feRaw ? parsePnpmAuditJson(feRaw.stdout, feRaw.stderr) : null;
            const wsRaw = !target && existsSync(join(config.rootDir, "pnpm-lock.yaml"))
                  ? runPnpmAuditRaw(config.rootDir)
                  : null;
            const workspace = wsRaw ? parsePnpmAuditJson(wsRaw.stdout, wsRaw.stderr) : null;
            const backendAudit = !target || target === "backend"
                  ? runDotnetVulnJson(config.paths.backend.root, config.paths.backend.solutionFile)
                  : null;

            const hasParseFailure =
                  Boolean(frontend?.parseError) ||
                  Boolean(workspace?.parseError) ||
                  Boolean(backendAudit?.parseError);
            const blockingFrontend = (frontend?.high ?? 0) + (frontend?.critical ?? 0) + (frontend?.moderate ?? 0);
            const blockingWorkspace = (workspace?.high ?? 0) + (workspace?.critical ?? 0);
            const blockingBackend = backendAudit?.vulnerabilities.length ?? 0;
            const ok =
                  !hasParseFailure &&
                  blockingFrontend === 0 &&
                  blockingWorkspace === 0 &&
                  blockingBackend === 0;

            console.log(
                  JSON.stringify(
                        {
                              timestamp: new Date().toISOString(),
                              ok,
                              frontend,
                              workspace,
                              backend: backendAudit
                                    ? {
                                            count: backendAudit.vulnerabilities.length,
                                            parseError: backendAudit.parseError,
                                            ...(backendAudit.error ? { error: backendAudit.error } : {}),
                                            vulnerabilities: backendAudit.vulnerabilities,
                                      }
                                    : null,
                        },
                        null,
                        2
                  )
            );
            if (!ok) {
                  process.exitCode = 1;
            }
            return;
      }

      // Frontend
      if (!target || target === "frontend") {
            const fix = opts?.fix ? ["--fix"] : [];
            const res = await executeWithTelemetry({
                  title: "Frontend Dependencies Security Vulnerability Audit (pnpm)",
                  command: "pnpm",
                  args: ["audit", ...fix],
                  mode: "generic",
                  cwd: config.paths.frontend.root,
                  totalEstimatedSteps: 12,
            });
            if (!res.ok && !opts?.fix) {
                  process.exit(res.exitCode || 1);
            }
      }

      // Backend (include transitive + inspect JSON because dotnet list exits 0 even with CVEs)
      if (!target || target === "backend") {
            const res = await executeWithTelemetry({
                  title: "Backend NuGet Package Security Vulnerability Audit (dotnet)",
                  command: "dotnet",
                  args: ["list", config.paths.backend.solutionFile, "package", "--vulnerable", "--include-transitive"],
                  mode: "dotnet-build",
                  cwd: config.paths.backend.root,
                  totalEstimatedSteps: 24,
            });
            if (!res.ok) {
                  process.exit(res.exitCode || 1);
            }
            const backendAudit = runDotnetVulnJson(config.paths.backend.root, config.paths.backend.solutionFile);
            if (backendAudit.parseError || backendAudit.vulnerabilities.length > 0) {
                  print.error(
                        backendAudit.parseError
                              ? "Failed to parse NuGet vulnerability report (failing closed)."
                              : `Detected ${backendAudit.vulnerabilities.length} vulnerable NuGet package advisory(ies) across solution.`
                  );
                  process.exit(1);
            }
      }
}
