/**
 * SCRIPE Architecture Compliance -- Permanent Security & Privacy Gates
 *
 * Implements Section 8 regression-prevention rules across Backend (BE-040..BE-042)
 * and Frontend (FE-035..FE-036) so remediated vulnerability classes cannot regress.
 */

import { existsSync, readdirSync, readFileSync } from "fs";
import { join } from "path";
import { type Violation, stripTsComments } from "./arch-check-scanner.js";

function walkFiles(dir: string, exts: string[], skipDirs: Set<string>, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  try {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!skipDirs.has(entry.name)) walkFiles(full, exts, skipDirs, out);
      } else if (entry.isFile() && exts.some((ext) => entry.name.endsWith(ext))) {
        out.push(full);
      }
    }
  } catch {
    // Ignore transient filesystem errors during concurrent builds
  }
  return out;
}

const SENSITIVE_ENTITY_PROPS = new Set([
  "Secret",
  "PreviousSecret",
  "PasswordHash",
  "Challenge",
  "ChallengeToken",
  "OptionsJson",
  "WebhookSecret",
  "ClientSecret",
  "PrivateKey",
  "SmtpPass",
  "TotpSecret",
  "MfaSecret",
  "ActiveCheckoutSessionId",
]);

/**
 * Scans SCRIPE-Backend for permanent security invariants (BE-040, BE-041, BE-042).
 */
export function scanBackendSecurityGates(backendRoot: string): Violation[] {
  const violations: Violation[] = [];
  let seq = 0;
  const nextId = (prefix: string) => `${prefix}-SEC-${++seq}`;
  const skip = new Set(["bin", "obj", ".git", "Migrations", "node_modules"]);

  // ── BE-040: AuditableEntity sensitive property [AuditRedacted] enforcement ──
  const entityDirs = [
    join(backendRoot, "src", "Core", "Core.Domain", "Entities"),
  ];
  const modulesDir = join(backendRoot, "src", "Modules");
  if (existsSync(modulesDir)) {
    for (const mod of readdirSync(modulesDir, { withFileTypes: true })) {
      if (mod.isDirectory()) {
        entityDirs.push(join(modulesDir, mod.name, `${mod.name}.Domain`, "Entities"));
      }
    }
  }

  for (const dir of entityDirs) {
    for (const file of walkFiles(dir, [".cs"], skip)) {
      const content = readFileSync(file, "utf-8");
      if (!/\bAuditableEntity\s*</.test(content)) continue;
      const lines = content.split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        const propMatch = lines[i].match(
          /^\s*public\s+(?:virtual\s+|new\s+|override\s+|required\s+)*[\w<>?[\],.]+\s+(\w+)\s*\{\s*get;/
        );
        if (!propMatch) continue;
        const propName = propMatch[1];
        if (!SENSITIVE_ENTITY_PROPS.has(propName)) continue;

        let hasAuditRedacted = false;
        for (let k = i - 1; k >= Math.max(0, i - 8); k--) {
          const prev = lines[k].trim();
          if (prev.includes("[AuditRedacted")) {
            hasAuditRedacted = true;
            break;
          }
          if (prev.endsWith("}") || prev.endsWith(";") || prev.includes("class ")) break;
        }
        if (!hasAuditRedacted) {
          violations.push({
            id: nextId("BE040"),
            severity: "critical",
            module: "SecurityGates",
            rule: "BE-040: Sensitive Entity Audit Redaction",
            message: `Auditable entity property '${propName}' must declare [AuditRedacted] to prevent secret leakage into AuditLogs.`,
            file,
            line: i + 1,
            actual: lines[i].trim(),
            expected: `[AuditRedacted] on ${propName}`,
            fix: "Decorate the sensitive property with [AuditRedacted] (Core.Domain.Abstractions).",
          });
        }
      }
    }
  }

  // ── BE-041: Raw SQL interpolation & shared HttpClient DefaultRequestHeaders guard ──
  const srcFiles = walkFiles(join(backendRoot, "src"), [".cs"], skip);
  for (const file of srcFiles) {
    const content = readFileSync(file, "utf-8");
    if (
      !content.includes("SqlRaw") &&
      !content.includes("DefaultRequestHeaders.Authorization")
    ) {
      continue;
    }
    const lines = content.split(/\r?\n/);
    let ef1002Suppressed = false;
    const hasTokenLock = /\bSemaphoreSlim\b/.test(content);
    const isDiConfig = /(?:DependencyInjection|Configuration|Extensions)\.cs$/i.test(file);

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (/^\s*#pragma\s+warning\s+disable\b.*\bEF1002\b/.test(line)) ef1002Suppressed = true;
      if (/^\s*#pragma\s+warning\s+restore\b.*\bEF1002\b/.test(line)) ef1002Suppressed = false;

      if (!ef1002Suppressed && /\b(?:ExecuteSqlRaw(?:Async)?|FromSqlRaw)\s*\(/.test(line)) {
        const callWindow = lines.slice(i, Math.min(lines.length, i + 4)).join(" ");
        if (/\b(?:ExecuteSqlRaw(?:Async)?|FromSqlRaw)\s*\(\s*\$["@]/.test(callWindow)) {
          violations.push({
            id: nextId("BE041"),
            severity: "critical",
            module: "SecurityGates",
            rule: "BE-041: Raw SQL & Shared HttpClient Guard",
            message: "Interpolated string passed directly to *SqlRaw* without parameterized SQL or audited EF1002 SqlIdentifier guard.",
            file,
            line: i + 1,
            actual: line.trim(),
            expected: "ExecuteSqlInterpolatedAsync / FromSqlInterpolated or parameterized SQL",
            fix: "Replace *SqlRaw($\"...\") with *SqlInterpolated($\"...\") or bind parameters.",
          });
        }
      }

      if (!isDiConfig && !hasTokenLock && /\.DefaultRequestHeaders\.Authorization\s*=/.test(line)) {
        violations.push({
          id: nextId("BE041"),
          severity: "critical",
          module: "SecurityGates",
          rule: "BE-041: Raw SQL & Shared HttpClient Guard",
          message: "Mutating shared HttpClient.DefaultRequestHeaders.Authorization causes cross-request credential races.",
          file,
          line: i + 1,
          actual: line.trim(),
          expected: "request.Headers.Authorization = new AuthenticationHeaderValue(...)",
          fix: "Attach Authorization headers to a per-request HttpRequestMessage instead of DefaultRequestHeaders.",
        });
      }
    }
  }

  // ── BE-042: Host header suppression, non-root Dockerfile, .dockerignore, NuGetAudit ──
  const hostConfigPath = join(backendRoot, "src", "Host", "API", "Extensions", "HostConfiguration.cs");
  if (existsSync(hostConfigPath)) {
    const hostCfg = readFileSync(hostConfigPath, "utf-8");
    if (!/\bAddServerHeader\s*=\s*false\b/.test(hostCfg)) {
      violations.push({
        id: nextId("BE042"),
        severity: "critical",
        module: "SecurityGates",
        rule: "BE-042: Host, Container & NuGet Hardening",
        message: "Kestrel must suppress the Server response header (options.AddServerHeader = false).",
        file: hostConfigPath,
        fix: "Set options.AddServerHeader = false in ConfigureKestrel.",
      });
    }
  }

  const dockerfilePath = join(backendRoot, "Dockerfile");
  if (existsSync(dockerfilePath)) {
    const dockerfile = readFileSync(dockerfilePath, "utf-8");
    if (!/^\s*USER\s+(?!root\b|0\b)\S+/m.test(dockerfile)) {
      violations.push({
        id: nextId("BE042"),
        severity: "critical",
        module: "SecurityGates",
        rule: "BE-042: Host, Container & NuGet Hardening",
        message: "Backend runtime container stage must drop root privileges via USER $APP_UID.",
        file: dockerfilePath,
        fix: "Add USER $APP_UID after chowning writable runtime directories in Dockerfile.",
      });
    }
  }

  const dockerignorePath = join(backendRoot, ".dockerignore");
  if (existsSync(dockerignorePath)) {
    const dockerignore = readFileSync(dockerignorePath, "utf-8");
    if (!dockerignore.includes(".env") || !dockerignore.includes("appsettings.Secrets.json")) {
      violations.push({
        id: nextId("BE042"),
        severity: "critical",
        module: "SecurityGates",
        rule: "BE-042: Host, Container & NuGet Hardening",
        message: ".dockerignore must exclude .env* and secret appsettings.*.json files from Docker build context.",
        file: dockerignorePath,
        fix: "Add **/.env, **/.env.*, and **/appsettings.{local,Secrets,Development}.json to .dockerignore.",
      });
    }
  }

  const buildPropsPath = join(backendRoot, "Directory.Build.props");
  if (existsSync(buildPropsPath)) {
    const buildProps = readFileSync(buildPropsPath, "utf-8");
    if (!/<NuGetAudit>\s*true\s*<\/NuGetAudit>/i.test(buildProps)) {
      violations.push({
        id: nextId("BE042"),
        severity: "critical",
        module: "SecurityGates",
        rule: "BE-042: Host, Container & NuGet Hardening",
        message: "Directory.Build.props must enforce <NuGetAudit>true</NuGetAudit>.",
        file: buildPropsPath,
        fix: "Add <NuGetAudit>true</NuGetAudit> and <NuGetAuditMode>all</NuGetAuditMode> to Directory.Build.props.",
      });
    }
  }

  return violations;
}

const SECRET_PUBLIC_ENV_RE =
  /\bNEXT_PUBLIC_[A-Z0-9_]*(?:SECRET|PRIVATE_KEY|PASSWORD|DATABASE_URL|WEBHOOK_SECRET|HMAC|CLIENT_SECRET|API_SECRET|JWT_SECRET|SMTP_PASS|AUTH_TOKEN)\b/;

/**
 * Scans SCRIPE-Frontend for permanent bundle, HTML-sink, and postMessage security gates (FE-035, FE-036).
 */
export function scanFrontendSecurityGates(frontendRoot: string): Violation[] {
  const violations: Violation[] = [];
  let seq = 0;
  const nextId = (prefix: string) => `${prefix}-SEC-${++seq}`;
  const skip = new Set(["node_modules", ".next", "dist", "coverage", ".git", "__tests__"]);

  const nextConfigPath = join(frontendRoot, "next.config.ts");
  if (existsSync(nextConfigPath)) {
    const nextCfg = stripTsComments(readFileSync(nextConfigPath, "utf-8"));
    if (/\bproductionBrowserSourceMaps\s*:\s*true\b/.test(nextCfg)) {
      violations.push({
        id: nextId("FE035"),
        severity: "critical",
        module: "SecurityGates",
        rule: "FE-035: Client Bundle Secret & Raw HTML Guard",
        message: "next.config.ts must never enable productionBrowserSourceMaps: true in production.",
        file: nextConfigPath,
        fix: "Set productionBrowserSourceMaps: false in next.config.ts.",
      });
    }
  }

  const srcFiles = walkFiles(join(frontendRoot, "src"), [".ts", ".tsx"], skip).filter(
    (f) => !/\.(?:test|spec)\.tsx?$/.test(f)
  );

  for (const file of srcFiles) {
    const raw = readFileSync(file, "utf-8");
    if (
      !raw.includes("NEXT_PUBLIC_") &&
      !raw.includes("dangerouslySetInnerHTML") &&
      !raw.includes("postMessage") &&
      !raw.includes("addEventListener")
    ) {
      continue;
    }
    const stripped = stripTsComments(raw);
    const lines = stripped.split(/\r?\n/);

    // FE-036 file-level message listener origin check
    if (/\baddEventListener\s*\(\s*["']message["']/.test(stripped)) {
      const checksOrigin =
        /\.origin\b/.test(stripped) ||
        /\b(?:isTrustedSameOrigin|verifyOrigin|validateOrigin)\w*\s*\(/.test(stripped);
      if (!checksOrigin) {
        violations.push({
          id: nextId("FE036"),
          severity: "critical",
          module: "SecurityGates",
          rule: "FE-036: Cross-Origin postMessage Guard",
          message: "window.addEventListener('message', ...) handler must verify MessageEvent.origin before trusting payload.",
          file,
          fix: "Validate event.origin against an explicit expected origin before reading event.data.",
        });
      }
    }

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];

      const secretEnvMatch = line.match(SECRET_PUBLIC_ENV_RE);
      if (secretEnvMatch) {
        violations.push({
          id: nextId("FE035"),
          severity: "critical",
          module: "SecurityGates",
          rule: "FE-035: Client Bundle Secret & Raw HTML Guard",
          message: `Secret-named env var '${secretEnvMatch[0]}' must never use NEXT_PUBLIC_ prefix (inlined into browser bundles).`,
          file,
          line: i + 1,
          actual: secretEnvMatch[0],
          fix: "Move server secrets to non-NEXT_PUBLIC_ server-only environment variables.",
        });
      }

      if (/\bdangerouslySetInnerHTML\s*=/.test(line)) {
        const snippet = lines.slice(Math.max(0, i - 2), Math.min(lines.length, i + 5)).join(" ");
        const isSafeSink =
          /\b(?:sanitize\w*|DOMPurify\.sanitize)\s*\(/.test(snippet) ||
          /__html\s*:\s*[A-Z][A-Z0-9_]{3,}\b/.test(snippet);
        if (!isSafeSink) {
          violations.push({
            id: nextId("FE035"),
            severity: "critical",
            module: "SecurityGates",
            rule: "FE-035: Client Bundle Secret & Raw HTML Guard",
            message: "Unsanitized dangerouslySetInnerHTML sink detected without DOMPurify/sanitize* wrapper.",
            file,
            line: i + 1,
            actual: line.trim(),
            fix: "Wrap HTML/CSS in sanitizeRichHtml() / sanitizeCss() or use safe React JSX nodes.",
          });
        }
      }

      if (/\.postMessage\s*\([^)]*,\s*["']\*["']\s*\)/.test(line)) {
        violations.push({
          id: nextId("FE036"),
          severity: "critical",
          module: "SecurityGates",
          rule: "FE-036: Cross-Origin postMessage Guard",
          message: "postMessage wildcard targetOrigin '*' leaks messages to untrusted frames.",
          file,
          line: i + 1,
          actual: line.trim(),
          fix: "Pass an explicit targetOrigin (e.g., window.location.origin or validated pluginOrigin).",
        });
      }
    }
  }

  return violations;
}
