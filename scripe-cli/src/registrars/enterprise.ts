// ─── Enterprise Command Registrar ────────────────────────────────
// Registers: tenant, cache, webhook, feature, security, locale, env,
//   validate-locales, secrets, audit, license, secret-scan, cors, permissions

import type { Command } from "commander";
import { mergeCommandOptions } from "../utils/command-options.js";
import { validateLocalesCommand } from "../commands/validate-locales.js";
import { localeAddCommand, localeSyncCommand } from "../commands/advanced.js";
import { localeStatsCommand, localeFixUndefinedCommand, localeExportCommand } from "../commands/locale-commands.js";
import { envInitCommand, envValidateCommand, envGenerateCommand } from "../commands/env.js";
import { secretsGenerateCommand, auditCommand } from "../commands/security.js";
import { tenantListCommand, tenantCloneCommand, tenantExportCommand, tenantVerifyCommand, cacheFlushCommand, cacheStatsCommand, webhookTestCommand, featureToggleCommand, featureListCommand, licenseCheckCommand, secretScanCommand, corsCheckCommand, permissionsAuditCommand } from "../commands/enterprise.js";

import { registerThemeCommands } from "../commands/theme.js";

export function registerEnterpriseCommands(program: Command): void {
  // ── Visual UI Themes (5 Directions) ──
  registerThemeCommands(program);
  // ── Localization ──
  program.command("validate-locales").description("Deep locale health audit: parity, usage, and dead key detection")
    .option("--docs", "Also check docs 7-language parity")
    .option("-m, --module <name>", "Check specific module only")
    .option("--fix", "Auto-add missing AR keys with [MISSING] placeholder")
    .option("--deep", "Show cross-module references and full usage analysis")
    .option("--missing", "Show keys used in code but missing from all locale files")
    .option("--unused", "Show dead keys (defined in locale, never used in code)")
    .option("--report", "Output machine-readable JSON report")
    .option("--dry-run", "Preview what --fix would add without making changes")
    .action((opts) => validateLocalesCommand(opts));

 const locale = program.command("locale").description("Localization management -- add languages, sync keys, audit health");
  locale.command("add").description("Scaffold a new language across all module locale files")
    .argument("<lang>", "Language code (e.g., fr, de, es, zh)")
    .option("--docs", "Also create docs 7-language locale files")
    .option("--dry-run", "Preview files that would be created without writing")
    .action((lang, opts) => localeAddCommand(lang, opts));
  locale.command("sync").description("Sync missing AR keys (delegates to validate-locales --fix)")
    .option("--docs", "Also sync docs 7-language files")
    .option("-m, --module <name>", "Sync specific module only")
    .option("--dry-run", "Preview what would be added without writing")
    .action((opts) => localeSyncCommand(opts));
  locale.command("stats").description("Show locale health dashboard")
    .option("-m, --module <name>", "Filter to specific module")
    .option("--json", "Machine-readable JSON output")
    .action((opts) => localeStatsCommand(opts));
  locale.command("fix-undefined").description("Scaffold undefined keys into EN files with [TODO] placeholder")
    .option("-m, --module <name>", "Fix specific module only")
    .option("--dry-run", "Preview what would be scaffolded without writing")
    .action((opts) => localeFixUndefinedCommand(opts));
  locale.command("export").description("Export the full locale audit report to a JSON file")
    .option("-o, --output <path>", "Output file path (default: ./locale-audit.json)")
    .option("-m, --module <name>", "Export specific module only")
    .action((opts) => localeExportCommand(opts));

  // ── Environment ──
  const env = program.command("env").description("Environment configuration management");
  env.command("init").description("Copy .env.example to .env")
    .option("--force", "Overwrite existing .env")
    .option("--dry-run", "Preview only")
    .action((opts, command: Command) => envInitCommand(mergeCommandOptions(opts, command)));
  env.command("validate").description("Validate .env and appsettings.json required variables")
    .option("--backend", "Only check backend appsettings.json")
    .option("--json", "JSON output")
    .action((opts) => envValidateCommand(opts));
  env.command("generate").description("Generate .env files from appsettings configuration")
    .option("-s, --source <file>", "Source appsettings file (default: appsettings.json)")
    .option("-o, --output <file>", "Output file path (default: .env)")
    .option("--essential", "Generate only essential overrides (secrets and endpoints)")
    .option("--all", "Generate ALL .env variants from all available appsettings files")
    .option("--production", "Generate .env.production from appsettings.Production.json")
    .option("--development", "Generate .env.development from appsettings.Development.json")
    .option("--example", "Generate .env.example from appsettings.example.json (committable)")
    .option("--local", "Generate .env.local from appsettings.local.json")
    .option("-f, --frontend", "Generate environment variables for Frontend only")
    .option("-b, --backend", "Generate environment variables for Backend only")
    .option("--fullstack", "Generate environment variables for both Backend and Frontend (default)")
    .option("--dry-run", "Preview actions only without modifying files")
    .action((opts) => envGenerateCommand(opts));

  // ── Security ──
  const secrets = program.command("secrets").description("Cryptographic secret management");
  secrets.command("generate").description("Generate deployment secrets, HMAC keys, and X.509 PFX certificates")
    .option("--jwt", "JWT secret only")
    .option("--aes", "AES encryption keys only (IdEncryption, CustomFields, DataProtection)")
    .option("--csrf", "CSRF HMAC secret only")
    .option("--relay", "Central Federation SessionRelayHmacSecret (+ SCRIPE_SESSION_RELAY_HMAC_SECRET)")
    .option("--certs", "OpenIddict & SAML X.509 PFX certificates + passwords")
    .option("-k, --key <pattern>", "Filter generatable secrets by key name substring")
    .option("--all", "All generatable secrets")
    .option("-t, --target <env>", "Target environment (production, development, local, example)")
    .option("--apply", "Write to appsettings.json")
    .option("--env", "Write to backend/frontend .env files")
    .option("--dotenv", "Output in Railway / Vercel KEY=VALUE dotenv format")
    .option("--json", "Emit machine-readable JSON output")
    .option("--audit", "Audit secrets configuration across all files")
    .option("--force", "Overwrite existing active secrets without confirmation prompt")
    .option("--dry-run", "Preview only")
    .action((opts, command: Command) => secretsGenerateCommand(mergeCommandOptions(opts, command)));

  program.command("audit").description("Security vulnerability scan (pnpm audit + dotnet --vulnerable)")
    .argument("[target]", "frontend | backend (default: all)")
    .option("--json", "JSON output for CI")
    .option("--fix", "Auto-fix (frontend only)")
    .option("--dry-run", "Preview fixes")
    .action((target, opts) => auditCommand(target, opts));

  program.command("license").description("License management")
    .command("check")
    .description("Audit dependency licenses against permissive commercial standards")
    .action(() => licenseCheckCommand());

  program.command("secret-scan").description("Scan for accidentally committed secrets")
    .action(() => secretScanCommand());

  program.command("cors").description("CORS configuration")
    .command("check")
    .description("Verify allowed CORS origins, headers, and preflight response rules")
    .option("--url <url>", "Target URL")
    .action((opts) => corsCheckCommand(opts));

  program.command("permissions").description("Permission management")
    .command("audit")
    .description("Audit module permissions and detect unmapped or orphaned permission keys")
    .option("-m, --module <name>", "Specific module")
    .action((opts) => permissionsAuditCommand(opts));

  // ── Tenants ──
  const tenant = program.command("tenant").alias("tenants").description("Multi-tenant management");
  tenant.command("list").description("List all tenants")
    .option("--json", "JSON output")
    .action((opts) => tenantListCommand(opts));
  tenant.command("verify").description("Audit multi-tenant boundary and EF query filters across modules")
    .option("-m, --module <name>", "Specific module")
    .option("--strict", "Strict mode (fails on un-scoped entities)")
    .option("--json", "JSON output")
    .action((opts) => tenantVerifyCommand(opts));
  tenant.command("clone").description("Deep clone a tenant for debugging")
    .argument("<id>", "Tenant ID")
    .option("--target <env>", "Target environment", "dev")
    .action((id, opts) => tenantCloneCommand(id, opts));
  tenant.command("export").description("Export tenant-scoped data")
    .argument("<id>", "Tenant ID")
    .option("--format <format>", "Format: json | sql", "json")
    .option("-o, --output <path>", "Output file")
    .action((id, opts) => tenantExportCommand(id, opts));

  // ── Cache ──
  const cache = program.command("cache").description("Redis cache management");
  cache.command("clear").description("Flush/clear cache keys (alias for flush)")
    .option("--tenant <id>", "Tenant-specific flush")
    .option("--prefix <key>", "Key prefix to flush")
    .option("--all", "Flush entire cache")
    .action((opts) => cacheFlushCommand(opts));

  cache.command("flush").description("Flush cache keys")
    .option("--tenant <id>", "Tenant-specific flush")
    .option("--prefix <key>", "Key prefix to flush")
    .option("--all", "Flush entire cache")
    .action((opts) => cacheFlushCommand(opts));
  cache.command("stats").description("Redis memory and key statistics")
    .action(() => cacheStatsCommand());

  // ── Webhooks & Features ──
  program.command("webhook").description("Webhook management")
    .command("test")
    .description("Dispatch test webhook event payload to configured endpoint")
    .argument("<event-type>", "Event type to dispatch")
    .option("--url <url>", "Target webhook URL")
    .action((eventType, opts) => webhookTestCommand(eventType, opts));

  const feature = program.command("feature").description("Feature flag management");
  feature.command("toggle").description("Enable/disable a feature")
    .argument("<feature>", "Feature name")
    .option("--tenant <id>", "Tenant-specific")
    .option("--enable", "Enable the feature")
    .option("--disable", "Disable the feature")
    .option("--value <val>", "Set specific value")
    .action((feat, opts) => featureToggleCommand(feat, opts));
  feature.command("list").description("List all features")
    .option("--tenant <id>", "Tenant-specific")
    .option("--json", "JSON output")
    .action((opts) => featureListCommand(opts));
}
