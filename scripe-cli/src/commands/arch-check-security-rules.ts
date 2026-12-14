/**
 * SCRIPE Architecture Compliance -- Permanent Security & Privacy Gates
 *
 * Implements Section 8 regression-prevention rules across Backend (BE-007..BE-008, BE-040..BE-051)
 * and Frontend (FE-035..FE-036, FE-038..FE-047) so remediated vulnerability and modernization classes cannot regress.
 */

import { existsSync, readdirSync, readFileSync, statSync } from "fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "path";
import {
  type Violation,
  hasArchException,
  hasScopedArchException,
  loadFrontendPathAliases,
  stripTsComments,
  stripTypeScriptCommentsAndStrings,
  stripXmlCommentsPreserveLines,
} from "./arch-check-scanner.js";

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

const APPROVED_RAW_SQL_REL_PATHS = [
  "src/Core/Core.Infrastructure/Database/BaseDbContext.cs",
  "src/Core/Core.Infrastructure/Outbox/OutboxTableInitializer.cs",
  "src/Core/Core.Infrastructure/RowLevelSecurity/RlsProviderSqlAdapter.cs",
  "src/Core/Core.Infrastructure/RowLevelSecurity/RlsRuntimeRoleVerifier.cs",
  "src/Core/Core.Infrastructure/RowLevelSecurity/Provisioning/RlsPolicyProvisioner.cs",
  "src/Core/Core.Infrastructure/RowLevelSecurity/Provisioning/RlsPolicyProvisioner.Postgres.cs",
  "src/Core/Core.Infrastructure/RowLevelSecurity/Provisioning/RlsPolicyProvisioner.SqlServer.cs",
  "src/Core/Core.Infrastructure/RowLevelSecurity/Provisioning/RlsPolicyProvisioner.Oracle.cs",
  "src/Core/Core.Infrastructure/RowLevelSecurity/Provisioning/RlsVerificationProbe.cs",
  "src/Core/Core.Infrastructure/Services/SequenceGenerator.cs",
  "src/Host/API/Seeding/AcademyUatEnvironmentProvisioner.cs",
  "src/Modules/Identity/Identity.Infrastructure/Persistence/Repositories/TenantRepository.HierarchyAndQuota.cs",
  "src/Modules/Identity/Identity.Infrastructure/Persistence/Seeding/GuardianTriggerSeeder.cs",
  "src/Modules/Identity/Identity.Infrastructure/Persistence/Seeding/GuardianTriggerSeeder.Postgres.cs",
  "src/Modules/Identity/Identity.Infrastructure/Persistence/Seeding/GuardianTriggerSeeder.SqlServer.cs",
  "src/Modules/Identity/Identity.Infrastructure/Persistence/Seeding/GuardianTriggerSeeder.Oracle.cs",
  "src/Modules/Identity/Identity.Infrastructure/Persistence/Seeding/GuardianTriggerSeeder.SqliteAndMySql.cs",
];

const APPROVED_RAW_SQL_REL_PATHS_LOWER = new Set(
  APPROVED_RAW_SQL_REL_PATHS.map((p) => p.toLowerCase())
);

/**
 * Strips C# single-line (`//`) and block (`/* ... *\/`) comments while preserving
 * string literals and line numbers so static rules never false-positive on comments.
 * Uses chunked string slicing for O(n) zero-thrash performance across thousands of files.
 */
export function stripCSharpComments(source: string): string {
  if (!source.includes("//") && !source.includes("/*")) {
    return source;
  }

  const parts: string[] = [];
  let chunkStart = 0;
  let i = 0;
  const n = source.length;
  while (i < n) {
    const ch = source[i];
    const next = i + 1 < n ? source[i + 1] : "";

    // Verbatim string @"..."
    if (ch === "@" && next === '"') {
      i += 2;
      while (i < n) {
        if (source[i] === '"' && source[i + 1] === '"') {
          i += 2;
        } else if (source[i] === '"') {
          i += 1;
          break;
        } else {
          i += 1;
        }
      }
      continue;
    }

    // Normal or interpolated string "..."
    if (ch === '"') {
      i += 1;
      while (i < n) {
        if (source[i] === "\\" && i + 1 < n) {
          i += 2;
        } else if (source[i] === '"') {
          i += 1;
          break;
        } else {
          i += 1;
        }
      }
      continue;
    }

    // Char literal '...'
    if (ch === "'") {
      i += 1;
      while (i < n) {
        if (source[i] === "\\" && i + 1 < n) {
          i += 2;
        } else if (source[i] === "'") {
          i += 1;
          break;
        } else {
          i += 1;
        }
      }
      continue;
    }

    // Line comment //
    if (ch === "/" && next === "/") {
      if (i > chunkStart) parts.push(source.slice(chunkStart, i));
      i += 2;
      while (i < n && source[i] !== "\n") {
        i += 1;
      }
      chunkStart = i;
      continue;
    }

    // Block comment /* ... */
    if (ch === "/" && next === "*") {
      if (i > chunkStart) parts.push(source.slice(chunkStart, i));
      i += 2;
      let newlines = 0;
      while (i < n && !(source[i] === "*" && source[i + 1] === "/")) {
        if (source[i] === "\n") newlines++;
        i += 1;
      }
      if (i < n) i += 2;
      if (newlines > 0) parts.push("\n".repeat(newlines));
      chunkStart = i;
      continue;
    }

    i += 1;
  }

  if (chunkStart < n) {
    parts.push(source.slice(chunkStart));
  }
  return parts.join("");
}

/**
 * Validates whether a C# source file is in the explicit repo-relative raw SQL / ADO.NET
 * infrastructure allowlist. Rejects basename spoofing from arbitrary module directories.
 */
export function isApprovedRawSqlFile(filePath: string, backendRoot?: string): boolean {
  let normalized: string;
  if (backendRoot) {
    normalized = relative(backendRoot, filePath).replace(/\\/g, "/");
  } else {
    const fwd = filePath.replace(/\\/g, "/");
    const srcIdx = fwd.toLowerCase().lastIndexOf("/src/");
    normalized = srcIdx >= 0 ? fwd.slice(srcIdx + 1) : fwd.replace(/^\.\//, "");
  }
  return APPROVED_RAW_SQL_REL_PATHS_LOWER.has(normalized.toLowerCase());
}

interface EntityTenantMeta {
  hasDirectTenantId: boolean;
  baseTypes: string[];
}

const TENANT_INTERFACE_RE =
  /\b(?:ITenantAwareEntity|ITenantEntity|IOptionalTenantEntity|IScopedTenantEntity)\b/;
const TENANT_PROP_RE =
  /\bpublic\s+(?:virtual\s+|new\s+|override\s+|required\s+|sealed\s+)*(?:System\.)?Guid\??\s+(?:TenantId|ScopedTenantId|MemberTenantId)\s*(?:\{|=>)/;
const PRIMARY_CTOR_TENANT_PARAM_RE =
  /\b(?:System\.)?Guid\??\s+(?:TenantId|ScopedTenantId|MemberTenantId)\b/;
const TYPE_DECL_RE =
  /\b(?:public|internal)\s+(?:sealed\s+|abstract\s+|partial\s+|static\s+|readonly\s+)*(?:class|record(?:\s+class|\s+struct)?)\s+(\w+)(?:<[^>]+>)?(\s*\([^)]*\))?(?:\s*:\s*([^\{;]+))?/g;

function indexEntityTenantMetadataFromSource(
  raw: string,
  map: Map<string, EntityTenantMeta>,
  preStripped?: string
): void {
  if (!raw.includes("class ") && !raw.includes("record ")) return;
  const stripped = preStripped ?? stripCSharpComments(raw);

  TYPE_DECL_RE.lastIndex = 0;
  const matches: Array<{
    index: number;
    className: string;
    primaryCtor: string;
    baseClause: string;
  }> = [];
  let m: RegExpExecArray | null;
  while ((m = TYPE_DECL_RE.exec(stripped)) !== null) {
    matches.push({
      index: m.index,
      className: m[1],
      primaryCtor: m[2] || "",
      baseClause: m[3] || "",
    });
  }

  for (let idx = 0; idx < matches.length; idx++) {
    const decl = matches[idx];
    const baseTypes = decl.baseClause
      .split(",")
      .map((t) => t.trim().replace(/<.*$/, "").replace(/\(.*$/, "").split(".").pop() || "")
      .filter(Boolean);
    const implementsTenantInterface = TENANT_INTERFACE_RE.test(decl.baseClause);
    const hasPrimaryCtorTenantId =
      decl.primaryCtor.length > 0 && PRIMARY_CTOR_TENANT_PARAM_RE.test(decl.primaryCtor);

    // Slice strictly from this type header up to the next top-level class/record declaration (never to EOF!)
    const nextStartIdx = idx + 1 < matches.length ? matches[idx + 1].index : stripped.length;
    const bodySlice = stripped.slice(decl.index, nextStartIdx);
    const hasDirectProp = TENANT_PROP_RE.test(bodySlice);

    const existing = map.get(decl.className);
    if (existing) {
      existing.hasDirectTenantId =
        existing.hasDirectTenantId ||
        implementsTenantInterface ||
        hasPrimaryCtorTenantId ||
        hasDirectProp;
      for (const b of baseTypes) {
        if (!existing.baseTypes.includes(b)) existing.baseTypes.push(b);
      }
    } else {
      map.set(decl.className, {
        hasDirectTenantId:
          implementsTenantInterface || hasPrimaryCtorTenantId || hasDirectProp,
        baseTypes,
      });
    }
  }
}

function entityHasTenantId(
  entityName: string,
  metaMap: Map<string, EntityTenantMeta>,
  visited = new Set<string>()
): boolean {
  if (visited.has(entityName)) return false;
  visited.add(entityName);
  const meta = metaMap.get(entityName);
  if (!meta) return false;
  if (meta.hasDirectTenantId) return true;
  for (const base of meta.baseTypes) {
    if (entityHasTenantId(base, metaMap, visited)) return true;
  }
  return false;
}

function splitTopLevelArgs(argList: string): string[] {
  const args: string[] = [];
  let current = "";
  let depthParen = 0;
  let depthBracket = 0;
  let depthBrace = 0;
  let inString = false;

  for (let i = 0; i < argList.length; i++) {
    const ch = argList[i];
    if (inString) {
      current += ch;
      if (ch === "\\" && i + 1 < argList.length) {
        current += argList[++i];
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      current += ch;
    } else if (ch === "(") {
      depthParen++;
      current += ch;
    } else if (ch === ")") {
      depthParen--;
      current += ch;
    } else if (ch === "[") {
      depthBracket++;
      current += ch;
    } else if (ch === "]") {
      depthBracket--;
      current += ch;
    } else if (ch === "{") {
      depthBrace++;
      current += ch;
    } else if (ch === "}") {
      depthBrace--;
      current += ch;
    } else if (ch === "," && depthParen === 0 && depthBracket === 0 && depthBrace === 0) {
      args.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }

  if (current.trim().length > 0) {
    args.push(current.trim());
  }
  return args;
}

function extractBalancedParenArgs(source: string, openParenIdx: number): { argsText: string; endIdx: number } | null {
  if (source[openParenIdx] !== "(") return null;
  let depth = 0;
  let inString = false;

  for (let i = openParenIdx; i < source.length; i++) {
    const ch = source[i];
    if (inString) {
      if (ch === "\\" && i + 1 < source.length) {
        i++;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === "(") {
      depth++;
    } else if (ch === ")") {
      depth--;
      if (depth === 0) {
        return { argsText: source.slice(openParenIdx + 1, i), endIdx: i };
      }
    }
  }
  return null;
}

function extractStringLiteral(arg: string): string | null {
  const m = arg.match(/^"([A-Za-z_][A-Za-z0-9_]*)"$/);
  return m ? m[1] : null;
}

/**
 * Extracts explicitly registered RLS entity CLR names from `RlsPolicyRegistry*.cs`
 * using structured spec/helper parsing (never matching arbitrary capitalized string literals).
 */
export function extractRegisteredRlsEntities(rlsDir: string): Set<string> {
  const registered = new Set<string>();
  if (!existsSync(rlsDir)) return registered;
  const registryFiles = readdirSync(rlsDir)
    .filter((f) => /^RlsPolicyRegistry.*\.cs$/.test(f))
    .map((f) => join(rlsDir, f));

  const variadicHelpers = new Set<string>([
    "Strict",
    "Hybrid",
    "HybridSovereign",
    "Global",
    "PlatformOnly",
    "PlatformGlobalWriteFenced",
    "WriteFenced",
    "GlobalWriteFenced",
    "OutboxWriteAppend",
  ]);
  const singleEntityHelpers = new Set<string>(["InheritedRead", "Child"]);

  for (const file of registryFiles) {
    const stripped = stripCSharpComments(readFileSync(file, "utf-8"));

    // 1. Dynamically discover any local variadic or single-entity helpers in BuildAllSpecs
    const variadicDeclRe =
      /\bvoid\s+([A-Z]\w*)\s*\(\s*string\s+\w+\s*,\s*params\s+string\[\]\s+\w+\s*\)/g;
    let dm: RegExpExecArray | null;
    while ((dm = variadicDeclRe.exec(stripped)) !== null) {
      variadicHelpers.add(dm[1]);
    }
    const singleDeclRe =
      /\bvoid\s+([A-Z]\w*)\s*\(\s*string\s+\w+\s*,\s*string\s+\w+/g;
    while ((dm = singleDeclRe.exec(stripped)) !== null) {
      if (!variadicHelpers.has(dm[1])) {
        singleEntityHelpers.add(dm[1]);
      }
    }

    // 2. Strongly-typed typeof(Entity) / nameof(Entity) registrations
    for (const re of [
      /\btypeof\s*\(\s*(?:[\w.]+\.)?([A-Z]\w*)\s*\)/g,
      /\bnameof\s*\(\s*(?:[\w.]+\.)?([A-Z]\w*)\s*\)/g,
    ]) {
      let match: RegExpExecArray | null;
      while ((match = re.exec(stripped)) !== null) {
        registered.add(match[1]);
      }
    }

    // 3. Direct `new RlsEntityPolicySpec(...)` constructor invocations
    const specCtorRe = /\bnew\s+RlsEntityPolicySpec\s*\(/g;
    let sm: RegExpExecArray | null;
    while ((sm = specCtorRe.exec(stripped)) !== null) {
      const openIdx = stripped.indexOf("(", sm.index);
      const balanced = extractBalancedParenArgs(stripped, openIdx);
      if (!balanced) continue;
      const args = splitTopLevelArgs(balanced.argsText);
      const named = args.find((a) => /^EntityClrName\s*:/.test(a));
      if (named) {
        const val = extractStringLiteral(named.replace(/^EntityClrName\s*:\s*/, ""));
        if (val) registered.add(val);
      } else if (args.length > 0) {
        const val = extractStringLiteral(args[0]);
        if (val) registered.add(val);
      }
    }

    // 4. Variadic helper calls: Helper("Module", "Entity1", "Entity2", ...)
    for (const helper of variadicHelpers) {
      const callRe = new RegExp(`(?<!\\bvoid\\s+)\\b${helper}\\s*\\(`, "g");
      let cm: RegExpExecArray | null;
      while ((cm = callRe.exec(stripped)) !== null) {
        const openIdx = stripped.indexOf("(", cm.index);
        const balanced = extractBalancedParenArgs(stripped, openIdx);
        if (!balanced) continue;
        const args = splitTopLevelArgs(balanced.argsText);
        // Skip arg 0 (module name); collect all positional string literal entity names
        for (let i = 1; i < args.length; i++) {
          if (args[i].includes(":")) continue;
          const val = extractStringLiteral(args[i]);
          if (val) registered.add(val);
        }
      }
    }

    // 5. Single-entity helper calls: Helper("Module", "Entity", ...)
    for (const helper of singleEntityHelpers) {
      const callRe = new RegExp(`(?<!\\bvoid\\s+)\\b${helper}\\s*\\(`, "g");
      let cm: RegExpExecArray | null;
      while ((cm = callRe.exec(stripped)) !== null) {
        const openIdx = stripped.indexOf("(", cm.index);
        const balanced = extractBalancedParenArgs(stripped, openIdx);
        if (!balanced) continue;
        const args = splitTopLevelArgs(balanced.argsText);
        if (args.length >= 2) {
          const val = extractStringLiteral(args[1].replace(/^\w+\s*:\s*/, ""));
          if (val) registered.add(val);
        }
      }
    }
  }
  return registered;
}

/**
 * Scans SCRIPE-Backend for permanent security invariants (BE-040..BE-045).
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

  // ── Single-pass scan over SCRIPE-Backend/src/*.cs for BE-041, BE-044 (pool + entity metadata), BE-045 (Raw SQL & TestFixture) ──
  const rlsDir = join(backendRoot, "src", "Core", "Core.Infrastructure", "RowLevelSecurity");
  const rlsRegistryPath = join(rlsDir, "RlsPolicyRegistry.cs");
  const hasRlsRegistry = existsSync(rlsRegistryPath);
  const entityMeta = new Map<string, EntityTenantMeta>();
  const dbContextSources: Array<{ file: string; content: string }> = [];

  const srcFiles = walkFiles(join(backendRoot, "src"), [".cs"], skip);
  for (const file of srcFiles) {
    const content = readFileSync(file, "utf-8");
    const fileBase = basename(file);
    const isDbContext = fileBase.endsWith("DbContext.cs");

    if (hasRlsRegistry && isDbContext) {
      dbContextSources.push({ file, content });
    }

    const hasBe041 =
      content.includes("SqlRaw") ||
      content.includes("DefaultRequestHeaders.Authorization");
    const hasDbContextPool =
      content.includes("AddDbContextPool") ||
      content.includes("AddPooledDbContextFactory");
    const hasRawSql =
      content.includes("FromSql") ||
      content.includes("SqlQuery") ||
      content.includes("ExecuteSql") ||
      content.includes("GetDbConnection") ||
      content.includes("CreateCommand") ||
      content.includes("NpgsqlConnection") ||
      content.includes("SqlConnection") ||
      content.includes("OracleConnection");
    const hasTestFixture = content.includes("RlsElevationReason.TestFixture");

    let strippedCache: string | undefined;

    if (hasRlsRegistry && !isDbContext && (content.includes("class ") || content.includes("record "))) {
      // Only index files that can define domain entities / base classes or tenant-bearing types
      const isLikelyEntityOrBase =
        content.includes("TenantId") ||
        content.includes("ITenant") ||
        content.includes("IScopedTenant") ||
        content.includes("IOptionalTenant") ||
        content.includes("abstract class") ||
        file.includes("Entities") ||
        file.includes("Domain");
      if (isLikelyEntityOrBase) {
        strippedCache = stripCSharpComments(content);
        indexEntityTenantMetadataFromSource(content, entityMeta, strippedCache);
      }
    }

    if (!hasBe041 && !hasDbContextPool && !hasRawSql && !hasTestFixture) {
      continue;
    }

    if (hasBe041) {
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

    if (hasDbContextPool || hasRawSql || hasTestFixture) {
      const stripped = strippedCache ?? stripCSharpComments(content);
      const strippedLines = stripped.split(/\r?\n/);
      const approvedRawSql = hasRawSql ? isApprovedRawSqlFile(file, backendRoot) : true;

      for (let i = 0; i < strippedLines.length; i++) {
        const line = strippedLines[i];

        if (
          hasDbContextPool &&
          /\b(?:AddDbContextPool|AddPooledDbContextFactory)\s*[<(]/.test(line)
        ) {
          violations.push({
            id: nextId("BE044"),
            severity: "critical",
            module: "SecurityGates",
            rule: "BE-044: Tenant Entity RLS Classification & Policy Coverage",
            message:
              "AddDbContextPool / AddPooledDbContextFactory is strictly forbidden because pooled DbContexts break scoped RLS interceptors and tenant isolation.",
            file,
            line: i + 1,
            actual: line.trim(),
            expected: "services.AddDbContext<TContext>(...)",
            fix: "Replace AddDbContextPool / AddPooledDbContextFactory with scoped AddDbContext so per-request RLS interceptors and ICurrentUser stay isolated.",
          });
        }

        if (
          hasRawSql &&
          !approvedRawSql &&
          (/\b(?:FromSqlRaw|FromSqlInterpolated|FromSql|SqlQueryRaw|SqlQuery|ExecuteSqlRaw(?:Async)?|ExecuteSqlInterpolated(?:Async)?|ExecuteSql(?:Async)?)\s*(?:<[^>]+>)?\s*\(/.test(
            line
          ) ||
            /\b(?:GetDbConnection|CreateCommand)\s*\(/.test(line) ||
            /\bnew\s+(?:NpgsqlConnection|SqlConnection|OracleConnection)\s*\(/.test(line))
        ) {
          violations.push({
            id: nextId("BE045"),
            severity: "critical",
            module: "SecurityGates",
            rule: "BE-045: RLS Bypass & Raw SQL Safety Guard",
            message:
              "Raw SQL / direct ADO.NET APIs (FromSql*/SqlQuery*/ExecuteSql*/GetDbConnection/CreateCommand/new *Connection) are restricted to the normalized repo-relative infrastructure allowlist to prevent unverified RLS bypasses.",
            file,
            line: i + 1,
            actual: line.trim(),
            expected: "Typed EF Core LINQ / Ardalis Specification queries or allowlisted Core RLS infrastructure",
            fix: "Replace raw SQL / direct ADO.NET access with typed EF Core queries, or move audited infrastructure SQL into an explicitly allowlisted infrastructure file.",
          });
        }

        if (hasTestFixture && /\bRlsElevationReason\.TestFixture\b/.test(line)) {
          violations.push({
            id: nextId("BE045"),
            severity: "critical",
            module: "SecurityGates",
            rule: "BE-045: RLS Bypass & Raw SQL Safety Guard",
            message:
              "RlsElevationReason.TestFixture (including Begin/BeginAmbient or any non-test reference) is strictly forbidden inside production SCRIPE-Backend/src/ code.",
            file,
            line: i + 1,
            actual: line.trim(),
            expected: "Production RlsElevationReason (or remove TestFixture reference from src/)",
            fix: "Remove all RlsElevationReason.TestFixture references from src/ code; TestFixture is permitted only in test projects.",
          });
        }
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

  // ── BE-044: Tenant Entity RLS Classification & Policy Coverage (RlsPolicyRegistry) ──
  if (hasRlsRegistry) {
    const registeredEntities = extractRegisteredRlsEntities(rlsDir);
    const seenUnregistered = new Set<string>();

    for (const { file: dbCtxFile, content: dbCtxRaw } of dbContextSources) {
      const stripped = stripCSharpComments(dbCtxRaw);
      const lines = stripped.split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        const dbSetMatch = lines[i].match(
          /\bpublic\s+(?:virtual\s+|new\s+|override\s+)*DbSet\s*<\s*(?:[\w.]+\.)?(\w+)\s*>/
        );
        if (!dbSetMatch) continue;
        const entityName = dbSetMatch[1];
        if (!entityHasTenantId(entityName, entityMeta)) continue;
        if (registeredEntities.has(entityName)) continue;

        const key = `${dbCtxFile}::${entityName}`;
        if (seenUnregistered.has(key)) continue;
        seenUnregistered.add(key);

        violations.push({
          id: nextId("BE044"),
          severity: "critical",
          module: "SecurityGates",
          rule: "BE-044: Tenant Entity RLS Classification & Policy Coverage",
          message: `Tenant-scoped DbSet entity '${entityName}' is not registered in RlsPolicyRegistry.cs.`,
          file: dbCtxFile,
          line: i + 1,
          actual: lines[i].trim(),
          expected: `Explicit RlsTableTier classification for '${entityName}' in RlsPolicyRegistry.cs`,
          fix: `Register '${entityName}' with its RlsTableTier in Core.Infrastructure/RowLevelSecurity/RlsPolicyRegistry.cs.`,
        });
      }
    }
  }

  // ── BE-045: Host appsettings RLS Credential, MigrationConnectionString & Disablement Guard ──
  const hostDir = join(backendRoot, "src", "Host");
  const jsonFiles = walkFiles(hostDir, [".json"], skip);
  for (const jsonFile of jsonFiles) {
    const name = basename(jsonFile);
    const isProdOrStaging = /^appsettings\.(?:Production|Staging)(?:\..+)?\.json$/i.test(name);
    const isBaseAppSettings = /^appsettings\.json$/i.test(name);
    if (!isProdOrStaging && !isBaseAppSettings) continue;

    const stripped = stripCSharpComments(readFileSync(jsonFile, "utf-8"));
    const lines = stripped.split(/\r?\n/);

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];

      if (isProdOrStaging && /"MigrationConnectionString"\s*:/i.test(line)) {
        violations.push({
          id: nextId("BE045"),
          severity: "critical",
          module: "SecurityGates",
          rule: "BE-045: RLS Bypass & Raw SQL Safety Guard",
          message:
            "Production/Staging config files must never contain MigrationConnectionString (elevated DDL credentials belong exclusively to CI/migration runners).",
          file: jsonFile,
          line: i + 1,
          actual: line.trim(),
          expected: "Omit MigrationConnectionString from appsettings.Production*.json / appsettings.Staging*.json",
          fix: "Remove MigrationConnectionString from production/staging appsettings files and supply it only in migration pipelines via environment variables.",
        });
      } else if (
        isBaseAppSettings &&
        /"MigrationConnectionString"\s*:\s*"[^"\s]+/i.test(line)
      ) {
        violations.push({
          id: nextId("BE045"),
          severity: "critical",
          module: "SecurityGates",
          rule: "BE-045: RLS Bypass & Raw SQL Safety Guard",
          message:
            "Base appsettings.json must never embed a non-empty MigrationConnectionString credential.",
          file: jsonFile,
          line: i + 1,
          actual: line.trim(),
          expected: 'Empty placeholder "MigrationConnectionString": "" or omit key',
          fix: "Keep MigrationConnectionString empty in base appsettings.json and supply it only via migration-runner environment variables.",
        });
      }

      if (
        /(?:Username|User\s*Id|User|UID)\s*=\s*(?:postgres|scripe_migrator|supabase_admin)\b/i.test(
          line
        ) ||
        /postgres(?:ql)?:\/\/(?:postgres|scripe_migrator|supabase_admin)(?:[:@]|$)/i.test(line)
      ) {
        violations.push({
          id: nextId("BE045"),
          severity: "critical",
          module: "SecurityGates",
          rule: "BE-045: RLS Bypass & Raw SQL Safety Guard",
          message:
            "Committed host config must never use privileged PostgreSQL/Supabase roles (postgres, scripe_migrator, supabase_admin) that bypass RLS.",
          file: jsonFile,
          line: i + 1,
          actual: line.trim(),
          expected: "Restricted runtime role (e.g., Username=scripe_app with NOBYPASSRLS) supplied via env secrets",
          fix: "Use the restricted scripe_app role via runtime environment secrets instead of privileged roles.",
        });
      }

      if (/(?:User\s*Id|UID)\s*=\s*sa\b/i.test(line)) {
        violations.push({
          id: nextId("BE045"),
          severity: "critical",
          module: "SecurityGates",
          rule: "BE-045: RLS Bypass & Raw SQL Safety Guard",
          message:
            "Committed host config must never use SQL Server 'User Id=sa' credentials (bypasses RLS).",
          file: jsonFile,
          line: i + 1,
          actual: line.trim(),
          expected: "Restricted runtime role (e.g., User Id=scripe_app without sysadmin/db_owner)",
          fix: "Use the restricted scripe_app login via runtime environment secrets instead of 'sa'.",
        });
      }
    }

    // Validate Database.RowLevelSecurity section against silent RLS disablement / downgrade flags
    let rlsSection: Record<string, unknown> | null = null;
    try {
      const cleanedJson = stripped.replace(/,\s*([}\]])/g, "$1");
      const parsed = JSON.parse(cleanedJson) as Record<string, unknown>;
      const dbSection = parsed?.Database as Record<string, unknown> | undefined;
      if (dbSection && typeof dbSection.RowLevelSecurity === "object" && dbSection.RowLevelSecurity !== null) {
        rlsSection = dbSection.RowLevelSecurity as Record<string, unknown>;
      }
    } catch {
      // Fallback: inspect explicit RowLevelSecurity block via regex if JSONC could not be parsed
      const rlsBlockMatch = stripped.match(/"RowLevelSecurity"\s*:\s*\{([\s\S]*?)\}/);
      if (rlsBlockMatch) {
        const block = rlsBlockMatch[1];
        rlsSection = {};
        if (/"Enabled"\s*:\s*false\b/i.test(block)) rlsSection.Enabled = false;
        const modeM = block.match(/"EnforcementMode"\s*:\s*"([^"]+)"/i);
        if (modeM) rlsSection.EnforcementMode = modeM[1];
        if (/"VerifyRuntimeRoleOnStartup"\s*:\s*false\b/i.test(block)) {
          rlsSection.VerifyRuntimeRoleOnStartup = false;
        }
        if (/"AllowUnrestrictedRuntimeRoleInDevelopment"\s*:\s*true\b/i.test(block)) {
          rlsSection.AllowUnrestrictedRuntimeRoleInDevelopment = true;
        }
      }
    }

    if (rlsSection) {
      if (rlsSection.Enabled === false) {
        violations.push({
          id: nextId("BE045"),
          severity: "critical",
          module: "SecurityGates",
          rule: "BE-045: RLS Bypass & Raw SQL Safety Guard",
          message: `Config '${name}' disables Database:RowLevelSecurity:Enabled (must remain true).`,
          file: jsonFile,
          actual: '"Enabled": false',
          expected: '"Enabled": true',
          fix: "Set Database:RowLevelSecurity:Enabled to true in base/staging/production appsettings.",
        });
      }
      if (
        typeof rlsSection.EnforcementMode === "string" &&
        /^(?:off|audit)$/i.test(rlsSection.EnforcementMode.trim())
      ) {
        violations.push({
          id: nextId("BE045"),
          severity: "critical",
          module: "SecurityGates",
          rule: "BE-045: RLS Bypass & Raw SQL Safety Guard",
          message: `Config '${name}' weakens Database:RowLevelSecurity:EnforcementMode to '${rlsSection.EnforcementMode}' (must be 'Enforce').`,
          file: jsonFile,
          actual: `"EnforcementMode": "${rlsSection.EnforcementMode}"`,
          expected: '"EnforcementMode": "Enforce"',
          fix: "Set Database:RowLevelSecurity:EnforcementMode to 'Enforce' in base/staging/production appsettings.",
        });
      }
      if (rlsSection.VerifyRuntimeRoleOnStartup === false) {
        violations.push({
          id: nextId("BE045"),
          severity: "critical",
          module: "SecurityGates",
          rule: "BE-045: RLS Bypass & Raw SQL Safety Guard",
          message: `Config '${name}' disables Database:RowLevelSecurity:VerifyRuntimeRoleOnStartup (must remain true).`,
          file: jsonFile,
          actual: '"VerifyRuntimeRoleOnStartup": false',
          expected: '"VerifyRuntimeRoleOnStartup": true',
          fix: "Set Database:RowLevelSecurity:VerifyRuntimeRoleOnStartup to true so privileged runtime roles fail closed at boot.",
        });
      }
      if (rlsSection.AllowUnrestrictedRuntimeRoleInDevelopment === true) {
        violations.push({
          id: nextId("BE045"),
          severity: "critical",
          module: "SecurityGates",
          rule: "BE-045: RLS Bypass & Raw SQL Safety Guard",
          message: `Config '${name}' enables AllowUnrestrictedRuntimeRoleInDevelopment: true outside appsettings.Development.json.`,
          file: jsonFile,
          actual: '"AllowUnrestrictedRuntimeRoleInDevelopment": true',
          expected: '"AllowUnrestrictedRuntimeRoleInDevelopment": false',
          fix: "Keep AllowUnrestrictedRuntimeRoleInDevelopment false in base/staging/production appsettings.",
        });
      }
    }
  }

  violations.push(...scanBackendDataExchangeControllerGates(backendRoot, nextId));
  violations.push(...scanBackendModularMonolithBoundaries(backendRoot, nextId));

  return violations;
}

const BE051_APPROVED_EF_APPLICATION_MODULES = new Set([
  "CatalogPricing",
  "CustomFields",
  "Entitlements",
  "Finance",
]);

const BE051_APPROVED_ASPNET_APPLICATION_MODULES = new Set([
  "CRM",
  "DataTransfer",
]);

/**
 * Enforces Modular Monolith Clean Architecture boundaries across SCRIPE-Backend:
 * - BE-008: Acyclic module project dependency graph
 * - BE-050: Zero IServiceProvider service locator injection in Application handlers
 * - BE-051: Application projects must not depend on Microsoft.EntityFrameworkCore (outside tracked exceptions)
 * - BE-007 (Host unmapped controllers): Thin controller DI check across all Host/API/Controllers subdirs
 */
export function scanBackendModularMonolithBoundaries(
  backendRoot: string,
  nextId: (prefix: string) => string = (() => {
    let seq = 0;
    return (prefix: string) => `${prefix}-MM-${++seq}`;
  })()
): Violation[] {
  const violations: Violation[] = [];
  const skip = new Set(["bin", "obj", ".git", "Migrations", "node_modules"]);
  const modulesDir = join(backendRoot, "src", "Modules");

  if (existsSync(modulesDir)) {
    const moduleAdj = new Map<string, Set<string>>();
    for (const modEntry of readdirSync(modulesDir, { withFileTypes: true })) {
      if (!modEntry.isDirectory()) continue;
      const modName = modEntry.name;
      const modRoot = join(modulesDir, modName);
      if (!moduleAdj.has(modName)) moduleAdj.set(modName, new Set());

      // Cycle graph edges & dependency direction checks from csproj ProjectReferences
      for (const csproj of walkFiles(modRoot, [".csproj"], skip)) {
        const xml = stripXmlCommentsPreserveLines(readFileSync(csproj, "utf-8"));
        const isAppCsproj = basename(csproj).toLowerCase() === `${modName.toLowerCase()}.application.csproj`;
        for (const m of xml.matchAll(/<ProjectReference\b[^>]*\bInclude\s*=\s*["']([^"']+)["'][^>]*\/?>/gi)) {
          const refNorm = m[1].replace(/\\/g, "/");
          const targetAbs = resolve(dirname(csproj), refNorm);
          const relToModules = relative(modulesDir, targetAbs).replace(/\\/g, "/");
          const targetModule =
            relToModules !== ".." && !relToModules.startsWith("../")
              ? relToModules.split("/")[0]
              : null;
          if (targetModule && targetModule !== modName) {
            moduleAdj.get(modName)!.add(targetModule);
            if (isAppCsproj) {
              violations.push({
                id: nextId("BE008"),
                severity: "critical",
                module: modName,
                rule: "BE-008: Cross-Module Reference",
                message: `Application project references another module project '${basename(refNorm)}'`,
                file: csproj,
                actual: refNorm,
                fix: "Communicate via Core contracts or Outbox events instead of cross-module ProjectReference.",
              });
            }
          }
          if (isAppCsproj && (refNorm.includes(`${modName}.Infrastructure`) || refNorm.includes("Infrastructure.csproj"))) {
            violations.push({
              id: nextId("BE008"),
              severity: "critical",
              module: modName,
              rule: "BE-008: Dependency Direction",
              message: "Application references Infrastructure (violates Clean Architecture)",
              file: csproj,
              actual: refNorm,
              fix: "Remove Infrastructure project reference from Application.csproj",
            });
          }
        }
      }

      // BE-051: Application EF Core & AspNetCore framework dependency ceilings
      const appCsproj = join(modRoot, `${modName}.Application`, `${modName}.Application.csproj`);
      if (existsSync(appCsproj)) {
        const xml = stripXmlCommentsPreserveLines(readFileSync(appCsproj, "utf-8"));
        if (
          !BE051_APPROVED_EF_APPLICATION_MODULES.has(modName) &&
          /<PackageReference\b[^>]*\bInclude\s*=\s*["']Microsoft\.EntityFrameworkCore(?:\.[^"']+)?["'][^>]*\/?>/i.test(xml)
        ) {
          violations.push({
            id: nextId("BE051"),
            severity: "critical",
            module: modName,
            rule: "BE-051: Application EF Core Boundary",
            message: `${modName}.Application.csproj references Microsoft.EntityFrameworkCore directly outside approved exceptions.`,
            file: appCsproj,
            expected: "Persistence-free Application layer using Domain repository/UoW abstractions",
            fix: `Move EF Core queries/DbUpdateException handling into ${modName}.Infrastructure.`,
          });
        }
        if (
          !BE051_APPROVED_ASPNET_APPLICATION_MODULES.has(modName) &&
          /<FrameworkReference\b[^>]*\bInclude\s*=\s*["']Microsoft\.AspNetCore\.App["'][^>]*\/?>/i.test(xml)
        ) {
          violations.push({
            id: nextId("BE051"),
            severity: "critical",
            module: modName,
            rule: "BE-051: Application AspNetCore Framework Boundary",
            message: `${modName}.Application.csproj declares FrameworkReference Microsoft.AspNetCore.App outside approved legacy exceptions.`,
            file: appCsproj,
            expected: "HTTP/Framework-free Application layer communicating via interfaces/DTOs",
            fix: `Move ASP.NET Core HTTP abstractions into API controllers and remove Microsoft.AspNetCore.App from ${modName}.Application.csproj.`,
          });
        }
      }

      // BE-050: Handler IServiceProvider service-locator prohibition
      const appDir = join(modRoot, `${modName}.Application`);
      if (existsSync(appDir)) {
        for (const csFile of walkFiles(appDir, [".cs"], skip)) {
          if (!basename(csFile).includes("Handler")) continue;
          const raw = readFileSync(csFile, "utf-8");
          if (hasArchException(raw)) continue;
          const stripped = stripCSharpComments(raw);
          if (!stripped.includes("IServiceProvider")) continue;
          const lines = stripped.split(/\r?\n/);
          const rawLines = raw.split(/\r?\n/);
          for (let i = 0; i < lines.length; i++) {
            const lineNum = i + 1;
            if (hasArchException(raw, lineNum, lineNum)) continue;
            if (/\bIServiceProvider\b/.test(lines[i])) {
              violations.push({
                id: nextId("BE050"),
                severity: "critical",
                module: modName,
                rule: "BE-050: Handler Service Locator Prohibited",
                message: `Application handler ${basename(csFile)} injects IServiceProvider (anti-pattern hiding explicit dependencies).`,
                file: csFile,
                line: lineNum,
                actual: (rawLines[i] ?? lines[i]).trim(),
                expected: "Explicit constructor-injected Domain/Core interfaces",
                fix: "Replace IServiceProvider.GetService/GetRequiredService with explicit constructor dependencies.",
              });
              break;
            }
          }
        }
      }
    }

    // Detect cycles in moduleAdj (DFS 3-color)
    const state = new Map<string, number>(); // 0=unvisited, 1=visiting, 2=done
    const stack: string[] = [];
    const dfs = (node: string) => {
      state.set(node, 1);
      stack.push(node);
      for (const next of moduleAdj.get(node) ?? []) {
        const st = state.get(next) ?? 0;
        if (st === 1) {
          const cycleStart = stack.indexOf(next);
          const cycleModules = stack.slice(cycleStart);
          const cyclePath = [...cycleModules, next].join(" -> ");
          violations.push({
            id: nextId("BE008"),
            severity: "critical",
            module: next,
            rule: "BE-008: Module Dependency Cycle",
            message: `Circular cross-module project reference cycle detected: ${cyclePath}`,
            file: join(modulesDir, node),
            contributingFiles: cycleModules.map((m) => join(modulesDir, m)),
            fix: "Break cross-module references using Core contracts and domain events.",
          });
        } else if (st === 0) {
          dfs(next);
        }
      }
      stack.pop();
      state.set(node, 2);
    };
    for (const modName of moduleAdj.keys()) {
      if ((state.get(modName) ?? 0) === 0) dfs(modName);
    }
  }

  // Host controllers outside mapped module folder names (e.g., System/Plugins/Shared/Payments)
  const hostControllersDir = join(backendRoot, "src", "Host", "API", "Controllers");
  if (existsSync(hostControllersDir)) {
    const knownModules = existsSync(modulesDir)
      ? new Set(readdirSync(modulesDir, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name.toLowerCase()))
      : new Set<string>();
    const unauthPatterns = [
      { re: /\breadonly\s+\w*DbContext\b/, ctor: /(?:^|[,\s])(?:\w+\.)*\w*DbContext\s+\w+/, name: "DbContext" },
      { re: /\breadonly\s+I\w*Repository\b/, ctor: /(?:^|[,\s])(?:\w+\.)*I\w*Repository\s+\w+/, name: "Repository" },
      { re: /\breadonly\s+I(?!IdEncryptionService\b|CurrentAdmin\b|CurrentUser\b|Logger\b|Configuration\b|UploadService\b|DownloadService\b|FileService\b|SamlClientService\b|SamlServerService\b|CacheService\b|JwtService\b)\w*Service\b/, ctor: /(?:^|[,\s])(?:\w+\.)*I(?!IdEncryptionService\b|CurrentAdmin\b|CurrentUser\b|Logger\b|Configuration\b|UploadService\b|DownloadService\b|FileService\b|SamlClientService\b|SamlServerService\b|CacheService\b|JwtService\b)\w*Service\s+\w+/, name: "Service" },
    ];
    for (const file of walkFiles(hostControllersDir, [".cs"], skip)) {
      const rel = relative(hostControllersDir, file).replace(/\\/g, "/");
      const topFolder = rel.split("/")[0]?.toLowerCase() ?? "";
      if (knownModules.has(topFolder) || ["auth", "tenancy"].includes(topFolder)) continue;
      const raw = readFileSync(file, "utf-8");
      if (raw.includes("CQRS-EXCEPTION") || hasArchException(raw)) continue;
      const stripped = stripCSharpComments(raw);
      const primaryCtor = stripped.match(/\bclass\s+\w+Controller\s*\(([\s\S]*?)\)/)?.[1] ?? "";
      for (const item of unauthPatterns) {
        if (item.re.test(stripped) || (primaryCtor && item.ctor.test(primaryCtor))) {
          violations.push({
            id: nextId("BE007"),
            severity: "critical",
            module: topFolder || "Host",
            rule: "BE-007: Controller Injection",
            message: `Host controller ${basename(file)} directly injects a ${item.name} instead of dispatching via ISender`,
            file,
            fix: `Remove ${item.name} injection and dispatch commands/queries via ISender.`,
          });
        }
      }
    }
  }

  return violations;
}

const BE048_DIRECT_RENDER_RE =
  /\b(?:QuestPDF|ClosedXML|DocumentFormat\.OpenXml|XLWorkbook|SpreadsheetDocument)\b/;
const BE048_STRINGBUILDER_DECL_RE =
  /\b(?:new\s+(?:System\.Text\.)?StringBuilder\s*\(|(?:System\.Text\.)?StringBuilder\s+\w+\s*=)/;
const BE048_CSV_CONTEXT_RE =
  /(?:"text\/csv"|\.csv\b|\bcsv\b|\bAppendLine\s*\(|\bCsvFormulaGuard\b|\bFile\s*\()/i;

/**
 * Scans `SCRIPE-Backend/src/Host/API/Controllers` for BE-048 violations:
 * controller-inline `StringBuilder` CSV construction or direct QuestPDF/ClosedXML/OpenXml rendering.
 */
export function scanBackendDataExchangeControllerGates(
  backendRoot: string,
  nextId: (prefix: string) => string = (() => {
    let seq = 0;
    return (prefix: string) => `${prefix}-DX-${++seq}`;
  })()
): Violation[] {
  const violations: Violation[] = [];
  const controllersDir = join(backendRoot, "src", "Host", "API", "Controllers");
  if (!existsSync(controllersDir)) return violations;

  const skip = new Set(["bin", "obj", ".git", "Migrations", "node_modules"]);
  const controllerFiles = walkFiles(controllersDir, [".cs"], skip).filter(
    (f) => !f.endsWith(".g.cs")
  );

  for (const file of controllerFiles) {
    const raw = readFileSync(file, "utf-8");
    if (
      !raw.includes("StringBuilder") &&
      !raw.includes("QuestPDF") &&
      !raw.includes("ClosedXML") &&
      !raw.includes("DocumentFormat.OpenXml") &&
      !raw.includes("XLWorkbook") &&
      !raw.includes("SpreadsheetDocument")
    ) {
      continue;
    }
    if (hasArchException(raw)) continue;

    const stripped = stripCSharpComments(raw);
    const lines = stripped.split(/\r?\n/);
    const rawLines = raw.split(/\r?\n/);

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const lineNum = i + 1;
      if (hasArchException(raw, lineNum, lineNum)) continue;

      const renderMatch = line.match(BE048_DIRECT_RENDER_RE);
      if (renderMatch) {
        violations.push({
          id: nextId("BE048"),
          severity: "critical",
          module: "DataTransfer",
          rule: "BE-048: Controller Binary/CSV Rendering Boundary",
          message: `Controller ${basename(file)} directly references '${renderMatch[0]}'. Controllers must remain thin and delegate document rendering to Application queries/commands via IDocumentGenerationService.`,
          file,
          line: lineNum,
          actual: (rawLines[i] ?? line).trim(),
          expected: "Thin ISender dispatch returning File(...) from Application query/command",
          fix: "Move PDF/XLSX rendering into Core.Infrastructure/Documents orchestrated by an Application handler.",
        });
        continue;
      }

      if (BE048_STRINGBUILDER_DECL_RE.test(line)) {
        const windowText = lines
          .slice(Math.max(0, i - 3), Math.min(lines.length, i + 25))
          .join("\n");
        if (BE048_CSV_CONTEXT_RE.test(windowText)) {
          violations.push({
            id: nextId("BE048"),
            severity: "critical",
            module: "DataTransfer",
            rule: "BE-048: Controller Binary/CSV Rendering Boundary",
            message: `Controller ${basename(file)} constructs CSV/binary output inline with StringBuilder instead of delegating to DataTransfer / IDocumentGenerationService.`,
            file,
            line: lineNum,
            actual: (rawLines[i] ?? line).trim(),
            expected: "Dispatch Application query/command backed by DataTransfer or IDocumentGenerationService",
            fix: "Remove inline StringBuilder CSV generation from the controller and delegate to a governed Application query/command.",
          });
        }
      }
    }
  }

  return violations;
}

const SECRET_PUBLIC_ENV_RE =
  /\bNEXT_PUBLIC_[A-Z0-9_]*(?:SECRET|PRIVATE_KEY|PASSWORD|DATABASE_URL|WEBHOOK_SECRET|HMAC|CLIENT_SECRET|API_SECRET|JWT_SECRET|SMTP_PASS|AUTH_TOKEN)\b/;

/**
 * Scans SCRIPE-Frontend for permanent bundle, HTML-sink, postMessage, boundary, and modernization gates (`FE-035`..`FE-047`).
 */
export function scanFrontendSecurityGates(
  frontendRoot: string,
  opts?: { modules?: string[]; exclude?: string[] }
): Violation[] {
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

  const srcDir = join(frontendRoot, "src");
  const srcFiles = existsSync(srcDir)
    ? walkFiles(srcDir, [".ts", ".tsx"], skip).filter(
        (f) => !/\.(?:test|spec)\.tsx?$/.test(f) && !f.endsWith(".d.ts")
      )
    : [];

  for (const file of srcFiles) {
    const raw = readFileSync(file, "utf-8");
    const rawLower = raw.toLowerCase();
    if (
      !raw.includes("NEXT_PUBLIC_") &&
      !raw.includes("dangerouslySetInnerHTML") &&
      !raw.includes("postMessage") &&
      !raw.includes("addEventListener") &&
      !rawLower.includes("<iframe") &&
      !rawLower.includes("sandbox")
    ) {
      continue;
    }
    const stripped = stripTsComments(raw);
    const lines = stripped.split(/\r?\n/);
    const rawLines = raw.split(/\r?\n/);

    // FE-035 iframe sandbox guard (never combine allow-scripts with allow-same-origin)
    if (rawLower.includes("<iframe") || rawLower.includes("sandbox")) {
      for (const hit of findUnsafeIframeSandboxes(stripped)) {
        if (hasScopedArchException(raw, "FE-035", hit.lineNum, hit.lineNum)) continue;
        violations.push({
          id: nextId("FE035"),
          severity: "critical",
          module: "SecurityGates",
          rule: "FE-035: Client Bundle Secret & Raw HTML Guard",
          message:
            "Iframe sandbox combines 'allow-scripts' and 'allow-same-origin', allowing embedded scripts to strip their own sandbox and access the parent origin.",
          file,
          line: hit.lineNum,
          actual: (rawLines[hit.lineNum - 1] ?? hit.snippet).trim(),
          expected: "allow-scripts without allow-same-origin, or strict srcdoc/static allow-same-origin without scripts",
          fix: "Remove 'allow-same-origin' when 'allow-scripts' is enabled on <iframe> sandbox attributes.",
        });
      }
    }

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

  violations.push(...scanFrontendDataExchangeGates(frontendRoot, opts, nextId));
  violations.push(...scanFrontendCoreBoundaryGates(frontendRoot, opts, nextId));
  violations.push(...scanFrontendModernizationGates(frontendRoot, opts, nextId));

  return violations;
}

const FE039_ALLOWED_CORE_MODULE_REFS = new Set([
  "core/locales/module-registry.ts",
  "core/common/types/permissions.ts",
  // Section 8 governed auth surfaces & bridges
  "core/auth/index.ts",
  "core/components/auth-surfaces.ts",
  "core/hooks/use-auth-bridge.ts",
  "core/hooks/use-authorization-sync.ts",
  "core/hooks/useTenantContextSwitcher.ts",
  "core/providers/app-provider.tsx",
  "core/providers/service-provider.tsx",
  "core/providers/tenant-context-provider.tsx",
  "core/store/useAppStore.ts",
  "core/ui/layout/shared/tenant-context-banner.tsx",
  "core/ui/user-profile-dropdown.tsx",
]);

/**
 * Enforces Clean Architecture / MVVM boundaries inside `SCRIPE-Frontend/src/core`:
 * - FE-039: `core/` must not hold static runtime imports from `@modules/*` or `@/modules/*` outside governed bridges/registries
 * - FE-040: `core/ui/` must never call `getModuleApiService`, `IApiService`, or `apiService` directly
 * - FE-041: `core/crud/hooks/` queries must scope TanStack Query keys by current tenant ID
 */
/**
 * Blanks out quoted/template literal bodies while preserving newlines (and backticks/quotes)
 * so import regexes never treat template-literal example code as runtime ES imports.
 */
function stripTemplateLiteralsPreserveLines(source: string): string {
  if (!source.includes("`")) return source;
  const out: string[] = [];
  let i = 0;
  let quote: "'" | '"' | "`" | null = null;
  while (i < source.length) {
    const ch = source[i];
    if (quote !== null) {
      if (ch === "\\" && i + 1 < source.length) {
        if (quote === "`") {
          out.push(" ", source[i + 1] === "\n" ? "\n" : " ");
        } else {
          out.push(ch, source[i + 1]);
        }
        i += 2;
        continue;
      }
      if (ch === quote) {
        out.push(ch);
        quote = null;
        i++;
        continue;
      }
      if (quote === "`") {
        out.push(ch === "\n" ? "\n" : " ");
      } else {
        out.push(ch);
      }
      i++;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      quote = ch;
    }
    out.push(ch);
    i++;
  }
  return out.join("");
}

/**
 * Strips contents of `'...'`, `"..."`, and backtick literals while preserving newlines
 * so identifier checks (e.g. FE-041 tenantId) cannot match constant string keys like `"tenantId"`.
 */
function stripQuotedStringLiterals(source: string): string {
  const out: string[] = [];
  let i = 0;
  let quote: "'" | '"' | "`" | null = null;
  while (i < source.length) {
    const ch = source[i];
    if (quote !== null) {
      if (ch === "\\" && i + 1 < source.length) {
        out.push(" ", source[i + 1] === "\n" ? "\n" : " ");
        i += 2;
        continue;
      }
      if (ch === quote) {
        out.push(ch);
        quote = null;
        i++;
        continue;
      }
      out.push(ch === "\n" ? "\n" : " ");
      i++;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      quote = ch;
    }
    out.push(ch);
    i++;
  }
  return out.join("");
}

function advancePastStringLiteral(source: string, startIdx: number): number {
  const quote = source[startIdx];
  let i = startIdx + 1;
  while (i < source.length) {
    const ch = source[i];
    if (ch === "\\") {
      i += 2;
      continue;
    }
    if (ch === quote) {
      return i + 1;
    }
    i++;
  }
  return source.length;
}

function toNormalizedRelPath(srcDir: string, file: string): string {
  const normSrcDir = resolve(srcDir).replace(/\\/g, "/");
  const normFile = resolve(file).replace(/\\/g, "/");
  return normFile.startsWith(`${normSrcDir}/`)
    ? normFile.slice(normSrcDir.length + 1)
    : relative(srcDir, file).replace(/\\/g, "/");
}

function shouldIncludeFrontendFile(
  rel: string,
  opts?: { modules?: string[]; exclude?: string[] }
): boolean {
  const topSegment = rel.split("/")[0] || "frontend";
  if (opts?.modules?.length && !opts.modules.some((m) => rel.toLowerCase().includes(m.toLowerCase()))) {
    return false;
  }
  if (opts?.exclude?.some((e) => topSegment.toLowerCase().includes(e.toLowerCase()))) {
    return false;
  }
  return true;
}

function deriveModuleLabel(rel: string): string {
  const topSegment = rel.split("/")[0] || "Frontend";
  const moduleMatch = rel.match(/^modules\/([^/]+)/);
  return moduleMatch ? moduleMatch[1] : topSegment === "core" ? "Core" : "Frontend";
}

function findUseQueryCalls(
  stripped: string
): Array<{ hookName: string; index: number; argsText: string }> {
  const results: Array<{ hookName: string; index: number; argsText: string }> = [];
  const queryCallRe = /\buse(?:Infinite)?Query\b/g;
  let qm: RegExpExecArray | null;
  while ((qm = queryCallRe.exec(stripped)) !== null) {
    let cursor = qm.index + qm[0].length;
    while (cursor < stripped.length && /\s/.test(stripped[cursor])) cursor++;
    if (stripped[cursor] === "<") {
      let angleDepth = 0;
      while (cursor < stripped.length) {
        const ch = stripped[cursor];
        if (ch === "<") angleDepth++;
        else if (ch === ">") {
          angleDepth--;
          if (angleDepth === 0) {
            cursor++;
            break;
          }
        }
        cursor++;
      }
      while (cursor < stripped.length && /\s/.test(stripped[cursor])) cursor++;
    }
    if (stripped[cursor] !== "(") continue;
    results.push({
      hookName: qm[0],
      index: qm.index,
      argsText: extractJsCallArgs(stripped, cursor),
    });
  }
  return results;
}

function extractJsxOpeningTag(
  source: string,
  tagStartIdx: number
): { tagText: string; endIdx: number } | null {
  if (source[tagStartIdx] !== "<") return null;
  let braceDepth = 0;
  let i = tagStartIdx + 1;
  while (i < source.length) {
    const ch = source[i];
    if (ch === "'" || ch === '"' || ch === "`") {
      i = advancePastStringLiteral(source, i);
      continue;
    }
    if (ch === "{") {
      braceDepth++;
    } else if (ch === "}") {
      if (braceDepth > 0) braceDepth--;
    } else if (ch === ">" && braceDepth === 0) {
      return { tagText: source.slice(tagStartIdx, i + 1), endIdx: i + 1 };
    }
    i++;
  }
  return null;
}

function hasUnsafeIframeSandboxValue(rawValue: string): boolean {
  const hasBothTokens = (text: string): boolean =>
    /\ballow-scripts\b/i.test(text) && /\ballow-same-origin\b/i.test(text);

  const withoutStrings = stripQuotedStringLiterals(rawValue);
  if (withoutStrings.includes("?") && withoutStrings.includes(":")) {
    const literals = rawValue.match(/"[^"]*"|'[^']*'|`[^`]*`/g) ?? [];
    return literals.some((lit) => hasBothTokens(lit));
  }
  return hasBothTokens(rawValue);
}

function findUnsafeIframeSandboxes(
  stripped: string
): Array<{ lineNum: number; snippet: string }> {
  const hits: Array<{ lineNum: number; snippet: string }> = [];
  const iframeRe = /<iframe\b/gi;
  let m: RegExpExecArray | null;
  while ((m = iframeRe.exec(stripped)) !== null) {
    const tag = extractJsxOpeningTag(stripped, m.index);
    if (!tag) continue;
    const sandboxMatch = /(?:^|\s)sandbox\s*=\s*/i.exec(tag.tagText);
    if (!sandboxMatch) continue;
    let valStart = sandboxMatch.index + sandboxMatch[0].length;
    while (valStart < tag.tagText.length && /\s/.test(tag.tagText[valStart])) valStart++;
    let valText = "";
    const ch = tag.tagText[valStart];
    if (ch === '"' || ch === "'" || ch === "`") {
      const end = advancePastStringLiteral(tag.tagText, valStart);
      valText = tag.tagText.slice(valStart, end);
    } else if (ch === "{") {
      let depth = 0;
      let cursor = valStart;
      while (cursor < tag.tagText.length) {
        const c = tag.tagText[cursor];
        if (c === "'" || c === '"' || c === "`") {
          cursor = advancePastStringLiteral(tag.tagText, cursor);
          continue;
        }
        if (c === "{") depth++;
        else if (c === "}") {
          depth--;
          if (depth === 0) {
            valText = tag.tagText.slice(valStart + 1, cursor);
            break;
          }
        }
        cursor++;
      }
    }
    if (valText && hasUnsafeIframeSandboxValue(valText)) {
      hits.push({
        lineNum: stripped.slice(0, m.index).split("\n").length,
        snippet: tag.tagText,
      });
    }
  }

  const setAttrRe = /\.setAttribute\s*\(\s*["']sandbox["']\s*,/gi;
  while ((m = setAttrRe.exec(stripped)) !== null) {
    const openIdx = stripped.indexOf("(", m.index);
    if (openIdx < 0) continue;
    const args = extractJsCallArgs(stripped, openIdx);
    const commaIdx = args.indexOf(",");
    const valArg = commaIdx >= 0 ? args.slice(commaIdx + 1) : args;
    if (hasUnsafeIframeSandboxValue(valArg)) {
      hits.push({
        lineNum: stripped.slice(0, m.index).split("\n").length,
        snippet: m[0] + args + ")",
      });
    }
  }

  return hits;
}

/**
 * Normalizes a filesystem path for comparison while preserving case sensitivity
 * on POSIX systems (Linux) so distinct `Widget.tsx` vs `widget.tsx` never collide.
 */
export function normalizeComparisonPath(filePath: string, rootDir?: string): string {
  const abs = (
    isAbsolute(filePath) ? resolve(filePath) : resolve(rootDir ?? process.cwd(), filePath)
  ).replace(/\\/g, "/");
  return process.platform === "win32" || process.platform === "darwin" ? abs.toLowerCase() : abs;
}

/**
 * Filters architecture violations down to those touching the supplied changed file paths
 * (matching `v.file`, any `v.contributingFiles`, or directory-level boundary alerts).
 */
export function filterViolationsByChangedFiles(
  violations: Violation[],
  changedFiles: readonly string[],
  rootDir?: string
): Violation[] {
  if (changedFiles.length === 0) return [];
  const normList = changedFiles.map((f) => normalizeComparisonPath(f, rootDir));
  const changedSet = new Set(normList);
  return violations.filter((v) => {
    const paths = [
      ...(v.file ? [v.file] : []),
      ...(v.contributingFiles ?? []),
    ];
    if (paths.length === 0) return false;
    return paths.some((p) => {
      const normP = normalizeComparisonPath(p, rootDir);
      return changedSet.has(normP) || normList.some((cf) => cf.startsWith(`${normP}/`));
    });
  });
}

export function scanFrontendCoreBoundaryGates(
  frontendRoot: string,
  opts?: { modules?: string[]; exclude?: string[] },
  nextId: (prefix: string) => string = (() => {
    let seq = 0;
    return (prefix: string) => `${prefix}-CORE-${++seq}`;
  })()
): Violation[] {
  const violations: Violation[] = [];
  const srcDir = join(frontendRoot, "src");
  if (!existsSync(srcDir)) return violations;

  const skip = new Set(["node_modules", ".next", "dist", "build", "coverage", ".git", "__tests__"]);
  const coreDir = join(srcDir, "core");
  const modulesDir = join(srcDir, "modules");
  const targetFiles = [
    ...(existsSync(coreDir) ? walkFiles(coreDir, [".ts", ".tsx"], skip) : []),
    ...(existsSync(modulesDir) ? walkFiles(modulesDir, [".ts", ".tsx"], skip) : []),
  ].filter((f) => !/\.(?:test|spec)\.tsx?$/.test(f) && !f.endsWith(".d.ts"));

  const staticValueImportRe =
    /(?:^|\n)\s*import\s+(?!type\b)(?:(?:(?!\bimport\b)[^;])*?\bfrom\s+)?["']((?:@modules\/|@\/modules\/)[^"']+)["']/g;
  const unsafeScopeFallbackRe = /(?:\?\?|\|\|)\s*["'`](?:platform|host|default|global)["'`]/i;
  const tenantIdentRe =
    /\b(?:useCurrentTenantId|tenantId|activeTenantId|currentTenantId|tenantScope|effectiveScopeKey|effectiveSecurityScope|securityScopeKey|useEffectiveSecurityScope|resolveSecurityScopeKey|useEffectiveTenantId|useQueryScopeKey|effectiveTenant\w*|authScopeKey|sessionScopeKey|organizationId|orgId|cacheScope|scopeKey|scopeState|tenantSegment|scopeToken|queryContextKey|useEffectiveQueryScope|useModuleQueryScope|useActiveTenantScopeKey)\b/;

  const findIdentUnsafeFallback = (source: string, ident: string): string | null => {
    const escaped = ident.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const declRe = new RegExp(`\\b(?:const|let|var)\\s+${escaped}\\b[^=\\n;]*=(?!=)([\\s\\S]*?)(?:;|$)`, "gm");
    let dm: RegExpExecArray | null;
    while ((dm = declRe.exec(source)) !== null) {
      const firstLine = dm[1].split("\n")[0] ?? dm[1];
      const hit = firstLine.match(unsafeScopeFallbackRe) ?? dm[1].match(unsafeScopeFallbackRe);
      if (hit && !firstLine.includes(";") && dm[1].split("\n").length <= 6) {
        return `${ident} = ... ${hit[0]}`;
      }
      if (firstLine.match(unsafeScopeFallbackRe)) {
        return `${ident} = ... ${firstLine.match(unsafeScopeFallbackRe)![0]}`;
      }
    }
    const assignRe = new RegExp(`(?<![.\\w$])${escaped}\\s*(?::\\s*[^=\\n]+)?=(?!=)([^\\n;]+)`, "g");
    let am: RegExpExecArray | null;
    while ((am = assignRe.exec(source)) !== null) {
      const hit = am[1].match(unsafeScopeFallbackRe);
      if (hit) return `${ident} = ... ${hit[0]}`;
    }
    return null;
  };

  for (const file of targetFiles) {
    const rel = toNormalizedRelPath(srcDir, file);
    if (!shouldIncludeFrontendFile(rel, opts)) continue;

    const raw = readFileSync(file, "utf-8");
    const stripped = stripTsComments(raw);
    const strippedImports = stripTemplateLiteralsPreserveLines(stripped);
    const strippedLines = stripped.split(/\r?\n/);
    const rawLines = raw.split(/\r?\n/);

    // FE-039: Core -> Module static runtime import guard
    if (rel.startsWith("core/") && !FE039_ALLOWED_CORE_MODULE_REFS.has(rel)) {
      staticValueImportRe.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = staticValueImportRe.exec(strippedImports)) !== null) {
        const offset = m.index + (m[0].startsWith("\n") ? 1 : 0);
        const lineNum = strippedImports.slice(0, offset).split("\n").length;
        if (hasScopedArchException(raw, "FE-039", lineNum, lineNum)) continue;
        violations.push({
          id: nextId("FE039"),
          severity: "critical",
          module: "CoreBoundary",
          rule: "FE-039: Core→Module Runtime Boundary",
          message: `Core file ${rel} holds static runtime import '${m[1]}' from a feature module.`,
          file,
          line: lineNum,
          actual: (rawLines[lineNum - 1] ?? m[0]).trim(),
          expected: "Core depends only on Core abstractions or async dynamic bridges in @core/services/module-bridges",
          fix: "Move shared interfaces to @core or resolve module capabilities lazily via dynamic import() in @core/services/module-bridges.",
        });
      }
    }

    // FE-040: Core UI primitives must never call API services or Core container directly
    if (rel.startsWith("core/ui/")) {
      let flaggedDirectApi = false;
      let flaggedContainer = false;
      for (let i = 0; i < rawLines.length; i++) {
        const lineNum = i + 1;
        if (hasScopedArchException(raw, "FE-040", lineNum, lineNum)) continue;
        const strippedLine = strippedLines[i] ?? "";
        if (!flaggedDirectApi && /\b(?:getModuleApiService|IApiService|apiService)\b/.test(strippedLine)) {
          flaggedDirectApi = true;
          violations.push({
            id: nextId("FE040"),
            severity: "critical",
            module: "CoreUI",
            rule: "FE-040: Core UI Direct API Prohibited",
            message: `Presentation primitive ${rel} directly references ApiService/getModuleApiService.`,
            file,
            line: lineNum,
            actual: rawLines[i].trim(),
            expected: "Pure UI primitive receiving callbacks/data via props or Core hooks",
            fix: "Inject callbacks or state via props / Core ViewModel hooks rather than importing API services into core/ui.",
          });
        }
        if (!flaggedContainer && /\bgetCoreContainer\b/.test(strippedLine)) {
          flaggedContainer = true;
          violations.push({
            id: nextId("FE040"),
            severity: "warning",
            module: "CoreUI",
            rule: "FE-040: Core UI Direct Container Prohibited",
            message: `Core UI file ${rel} calls getCoreContainer() directly, bypassing Core hooks/ViewModel DI injection.`,
            file,
            line: lineNum,
            actual: rawLines[i].trim(),
            expected: "Pure UI primitive receiving callbacks/repositories via props or @core/hooks/*",
            fix: "Move getCoreContainer() access out of src/core/ui into a Core hook or presentation ViewModel.",
          });
        }
        if (flaggedDirectApi && flaggedContainer) break;
      }
    }

    // FE-041: Effective Security-Scope Query Key Isolation across Core & Module hooks/viewmodels
    const inFe041Scope =
      rel.startsWith("core/crud/hooks/") ||
      rel.startsWith("core/hooks/") ||
      (rel.startsWith("modules/") && !rel.startsWith("modules/shared/auth/"));
    if (inFe041Scope) {
      const moduleLabel = rel.startsWith("core/crud/hooks/")
        ? "CoreCRUD"
        : rel.startsWith("core/hooks/")
          ? "CoreHooks"
          : deriveModuleLabel(rel);

      for (const call of findUseQueryCalls(stripped)) {
        const argsText = call.argsText;
        const keyPropMatch = /(?:\bqueryKey\s*:\s*|\bqueryKey(?=\s*(?:,|\}|$)))/.exec(argsText);
        let keyScoped = false;
        let unsafeFallbackDetail: string | null = null;

        if (keyPropMatch) {
          let keyExpr: string;
          if (keyPropMatch[0].includes(":")) {
            const kStart = keyPropMatch.index + keyPropMatch[0].length;
            let kEnd = kStart;
            let depth = 0;
            while (kEnd < argsText.length) {
              const ch = argsText[kEnd];
              if (ch === "'" || ch === '"' || ch === "`") {
                kEnd = advancePastStringLiteral(argsText, kEnd);
                continue;
              }
              if (ch === "[" || ch === "(" || ch === "{") depth++;
              else if (ch === "]" || ch === ")" || ch === "}") {
                if (depth === 0) break;
                depth--;
              } else if (ch === "," && depth === 0) {
                break;
              }
              kEnd++;
            }
            keyExpr = argsText.slice(kStart, kEnd).trim();
          } else {
            keyExpr = "queryKey";
          }

          const beforeCall = stripped.slice(0, call.index);
          const unsafeInline = keyExpr.match(unsafeScopeFallbackRe);
          if (unsafeInline) {
            unsafeFallbackDetail = unsafeInline[0];
          } else {
            const identMatches = Array.from(
              new Set(stripQuotedStringLiterals(keyExpr).match(/\b[A-Za-z_$][\w$]*\b/g) ?? [])
            );
            for (const ident of identMatches) {
              const hit = findIdentUnsafeFallback(beforeCall, ident) ?? findIdentUnsafeFallback(stripped, ident);
              if (hit) {
                unsafeFallbackDetail = hit;
                break;
              }
            }
          }

          if (!unsafeFallbackDetail) {
            const keyExprNoStrings = stripQuotedStringLiterals(keyExpr);
            if (tenantIdentRe.test(keyExprNoStrings)) {
              keyScoped = true;
            } else {
              const identMatches = Array.from(
                new Set(keyExprNoStrings.match(/\b[A-Za-z_$][\w$]*\b/g) ?? [])
              );
              for (const ident of identMatches) {
                const escaped = ident.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
                const declRe = new RegExp(`\\b(?:const|let|var)\\s+${escaped}\\b[^=\\n;]*=([\\s\\S]*?)(?:;|$)`, "g");
                let lastMatchBefore: RegExpExecArray | null = null;
                let dm: RegExpExecArray | null;
                while ((dm = declRe.exec(beforeCall)) !== null) {
                  lastMatchBefore = dm;
                }
                const declMatch = lastMatchBefore ?? new RegExp(`\\b(?:const|let|var)\\s+${escaped}\\b[^=\\n;]*=([\\s\\S]*?)(?:;|$)`).exec(stripped);
                if (declMatch && tenantIdentRe.test(stripQuotedStringLiterals(declMatch[1]))) {
                  keyScoped = true;
                  break;
                }
              }
            }
          }
        }

        if (unsafeFallbackDetail || !keyScoped) {
          const lineNum = stripped.slice(0, call.index).split("\n").length;
          if (hasScopedArchException(raw, "FE-041", lineNum, lineNum)) continue;
          violations.push({
            id: nextId("FE041"),
            severity: "warning",
            module: moduleLabel,
            rule: "FE-041: Effective Security-Scope Query Key Isolation",
            message: unsafeFallbackDetail
              ? `TanStack Query hook ${rel} uses unsafe fallback '${unsafeFallbackDetail}' in ${call.hookName} queryKey, risking host/platform vs tenant cache collisions.`
              : `TanStack Query hook ${rel} executes ${call.hookName} without effective security-scope / tenant cache key isolation in queryKey.`,
            file,
            line: lineNum,
            actual: (rawLines[lineNum - 1] ?? call.hookName).trim(),
            expected: "Scope queryKey by UX-DEC-04 effective security scope / useCurrentTenantId() with zero ?? \"host\" or ?? \"platform\" fallback",
            fix: "Replace host/platform string fallbacks with UX-DEC-04 effective security-scope keys (or tenantId from useCurrentTenantId()).",
          });
        }
      }
    }
  }

  return violations;
}

const FE038_WINDOW_OPEN_RE = /(?:globalThis\s*\.\s*)?window\s*\??\.\s*open\s*\(/g;
const FE038_API_DOWNLOAD_PATH_RE = /(?:\/api\/|\/v1\/)/;
const FE038_RAW_FETCH_RE = /(?<![.\w$])(?:(?:window|globalThis)\s*\.\s*)?fetch\s*\(/g;
const FE038_AUTH_BFF_TARGET_RE = /^["'`]\/api\/auth\/[^"'`]*["'`]$/;
const FE038_BINARY_RESPONSE_RE = /\.(?:blob|arrayBuffer)\s*\(/;
const FE038_CREATE_OBJECT_URL_RE = /\bURL\s*\.\s*createObjectURL\s*\(/g;
const FE038_SPREADSHEET_ML_RE = /schemas-microsoft-com:office:spreadsheet/i;

const FE038_ALLOWED_OBJECT_URL_REL_PATHS = new Set([
  "core/common/file-download.ts",
  "core/ui/image-upload-field.tsx",
]);
const FE038_ALLOWED_OBJECT_URL_BASENAMES = new Set([
  "image-upload-field.tsx",
  "useAvatarViewModel.ts",
]);

function extractJsCallArgs(source: string, openParenIdx: number): string {
  if (source[openParenIdx] !== "(") return "";
  let depth = 0;
  let i = openParenIdx;
  while (i < source.length) {
    const ch = source[i];
    if (ch === "'" || ch === '"' || ch === "`") {
      const quote = ch;
      i++;
      while (i < source.length) {
        if (source[i] === "\\" && i + 1 < source.length) {
          i += 2;
          continue;
        }
        if (source[i] === quote) {
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    if (ch === "(") depth++;
    else if (ch === ")") {
      depth--;
      if (depth === 0) return source.slice(openParenIdx + 1, i);
    }
    i++;
  }
  return source.slice(openParenIdx + 1);
}

/**
 * Scans `SCRIPE-Frontend/src` for FE-038 Data Exchange & Download Hygiene violations:
 * - `window.open(` targeting `/api/` or `/v1/` downloads
 * - raw `fetch(` calls inside `src/modules/`
 * - `URL.createObjectURL(` outside `src/core/common/file-download.ts` (allowing `image-upload-field.tsx` / `useAvatarViewModel.ts`)
 * - legacy SpreadsheetML `.xls` XML builders (`schemas-microsoft-com:office:spreadsheet`)
 */
export function scanFrontendDataExchangeGates(
  frontendRoot: string,
  opts?: { modules?: string[]; exclude?: string[] },
  nextId: (prefix: string) => string = (() => {
    let seq = 0;
    return (prefix: string) => `${prefix}-DX-${++seq}`;
  })()
): Violation[] {
  const violations: Violation[] = [];
  const srcDir = join(frontendRoot, "src");
  if (!existsSync(srcDir)) return violations;

  const skip = new Set(["node_modules", ".next", "dist", "build", "coverage", ".git", "__tests__"]);
  const srcFiles = walkFiles(srcDir, [".ts", ".tsx"], skip).filter(
    (f) => !/\.(?:test|spec)\.tsx?$/.test(f) && !f.endsWith(".d.ts")
  );

  for (const file of srcFiles) {
    const rel = toNormalizedRelPath(srcDir, file);
    if (!shouldIncludeFrontendFile(rel, opts)) continue;

    const raw = readFileSync(file, "utf-8");
    const hasWindowOpen = raw.includes("window") && raw.includes("open(");
    const hasFetch = raw.includes("fetch(") || /\bfetch\s*\(/.test(raw);
    const hasCreateObjectUrl = raw.includes("createObjectURL");
    const hasSpreadsheetMl = raw.toLowerCase().includes("schemas-microsoft-com:office:spreadsheet");

    if (!hasWindowOpen && !hasFetch && !hasCreateObjectUrl && !hasSpreadsheetMl) {
      continue;
    }
    if (hasArchException(raw)) continue;

    const rawLines = raw.split(/\r?\n/);
    const commentStripped = stripTsComments(raw);
    const commentLines = commentStripped.split(/\r?\n/);
    const moduleLabel = deriveModuleLabel(rel);

    // 1. window.open targeting /api/ or /v1/
    if (hasWindowOpen) {
      FE038_WINDOW_OPEN_RE.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = FE038_WINDOW_OPEN_RE.exec(commentStripped)) !== null) {
        const openIdx = commentStripped.indexOf("(", m.index);
        const argsText = extractJsCallArgs(commentStripped, openIdx);
        const lineNum = commentStripped.slice(0, m.index).split("\n").length;
        if (hasArchException(raw, lineNum, lineNum)) continue;

        let targetsApiDownload = FE038_API_DOWNLOAD_PATH_RE.test(argsText);
        if (!targetsApiDownload) {
          const firstArg = argsText.split(",")[0]?.trim() ?? "";
          if (/^[A-Za-z_$][\w$]*$/.test(firstArg)) {
            const prevWindow = commentLines
              .slice(Math.max(0, lineNum - 9), lineNum - 1)
              .join("\n");
            const varAssignRe = new RegExp(`\\b${firstArg}\\s*=\\s*[^;\\n]*(?:\\/api\\/|\\/v1\\/)`);
            if (varAssignRe.test(prevWindow)) {
              targetsApiDownload = true;
            }
          }
        }

        if (targetsApiDownload) {
          violations.push({
            id: nextId("FE038"),
            severity: "critical",
            module: moduleLabel,
            rule: "FE-038: Data Exchange & Download Hygiene",
            message: `Unauthenticated window.open(...) targets an API/v1 download endpoint in ${basename(file)}.`,
            file,
            line: lineNum,
            actual: (rawLines[lineNum - 1] ?? m[0]).trim(),
            expected: "Authenticated download via @core/common/file-download (downloadBlobFile / downloadViaApiService)",
            fix: "Replace window.open('/api/...') or window.open('/v1/...') with authenticated Blob download via @core/common/file-download.",
          });
        }
      }
    }

    // 2. SpreadsheetML .xls XML builders
    if (hasSpreadsheetMl) {
      for (let i = 0; i < commentLines.length; i++) {
        const lineNum = i + 1;
        if (hasArchException(raw, lineNum, lineNum)) continue;
        if (FE038_SPREADSHEET_ML_RE.test(commentLines[i])) {
          violations.push({
            id: nextId("FE038"),
            severity: "critical",
            module: moduleLabel,
            rule: "FE-038: Data Exchange & Download Hygiene",
            message: `Legacy SpreadsheetML (.xls XML) builder detected in ${basename(file)}. Client-side XML spreadsheet generation is prohibited.`,
            file,
            line: lineNum,
            actual: (rawLines[i] ?? commentLines[i]).trim(),
            expected: "Server-side governed XLSX/PDF/CSV generation via DataTransfer / ReportExportDialog",
            fix: "Remove SpreadsheetML XML construction and delegate workbook generation to backend DataTransfer / Reporting APIs.",
          });
        }
      }
    }

    // 3 & 4. Raw fetch() in src/modules/ & URL.createObjectURL() outside allowed files
    const isInModules = rel.startsWith("modules/");
    const relLower = rel.toLowerCase();
    const base = basename(file);
    const isObjectUrlAllowed =
      FE038_ALLOWED_OBJECT_URL_REL_PATHS.has(relLower) ||
      FE038_ALLOWED_OBJECT_URL_BASENAMES.has(base);

    if ((isInModules && hasFetch) || (!isObjectUrlAllowed && hasCreateObjectUrl)) {
      const codeStripped = stripTypeScriptCommentsAndStrings(raw);

      if (isInModules && hasFetch) {
        FE038_RAW_FETCH_RE.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = FE038_RAW_FETCH_RE.exec(codeStripped)) !== null) {
          const lineNum = codeStripped.slice(0, m.index).split("\n").length;
          if (hasArchException(raw, lineNum, lineNum)) continue;
          const openIdx = codeStripped.indexOf("(", m.index);
          const argsText = extractJsCallArgs(commentStripped, openIdx);
          const firstArg = argsText.split(",")[0]?.trim() ?? "";
          const afterWindow = commentLines.slice(Math.max(0, lineNum - 1), lineNum + 8).join("\n");
          if (FE038_AUTH_BFF_TARGET_RE.test(firstArg) && !FE038_BINARY_RESPONSE_RE.test(afterWindow)) {
            continue;
          }
          violations.push({
            id: nextId("FE038"),
            severity: "critical",
            module: moduleLabel,
            rule: "FE-038: Data Exchange & Download Hygiene",
            message: `Raw fetch(...) call in src/modules/ (${basename(file)}) bypasses ApiService auth/CSRF/download hygiene.`,
            file,
            line: lineNum,
            actual: (rawLines[lineNum - 1] ?? m[0]).trim(),
            expected: "Injected IApiService / IPublicApiService or @core/services/* / @core/common/file-download",
            fix: "Route HTTP and file-download calls through Service/Repository using IApiService or @core/common/file-download.",
          });
        }
      }

      if (!isObjectUrlAllowed && hasCreateObjectUrl) {
        FE038_CREATE_OBJECT_URL_RE.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = FE038_CREATE_OBJECT_URL_RE.exec(codeStripped)) !== null) {
          const lineNum = codeStripped.slice(0, m.index).split("\n").length;
          if (hasArchException(raw, lineNum, lineNum)) continue;
          violations.push({
            id: nextId("FE038"),
            severity: "critical",
            module: moduleLabel,
            rule: "FE-038: Data Exchange & Download Hygiene",
            message: `Direct URL.createObjectURL(...) outside src/core/common/file-download.ts in ${basename(file)}.`,
            file,
            line: lineNum,
            actual: (rawLines[lineNum - 1] ?? m[0]).trim(),
            expected: "Centralized downloadBlobFile(...) in @core/common/file-download",
            fix: "Use downloadBlobFile() from @core/common/file-download instead of calling URL.createObjectURL directly.",
          });
        }
      }
    }
  }

  return violations;
}

const FE042_CLIENT_PARAMS_RECEIVER_RE =
  /(?:^|[.\w$])(?:searchParams|hashParams|urlParams|nextParams|queryParams|params|headers|formData|cookies|storage|store|cache|map|set|timers|listeners|refs|errors)$/i;
const FE042_API_DELETE_RECEIVER_RE =
  /(?:apiService|httpClient|axios|fetch|Service|Client|Api|Repository|Repo)$/i;
const FE043_SHORTCUT_KEY_RE =
  /(?:\be|\bev|\bevent)\s*\.\s*key(?:\s*\.\s*toLowerCase\s*\(\s*\))?\s*===\s*["']([a-zA-Z])["']|["']([a-zA-Z])["']\s*===\s*(?:\be|\bev|\bevent)\s*\.\s*key(?:\s*\.\s*toLowerCase\s*\(\s*\))?/;
const FE043_PHYSICAL_MARGIN_PAD_RE =
  /(?<=[\s"'`])(?:ml|mr|pl|pr)-(?:\d+(?:\.\d+)?|px|\[[^\]]+\])\b/;
const FE043_PHYSICAL_EDGE_RE =
  /(?<=[\s"'`])(?:border-[lr]|rounded-[lr])(?=$|[\s"'`]|-(?:\d+|px|sm|md|lg|xl|2xl|full|\[[^\]]+\])\b)/;
const FE043_STICKY_PHYSICAL_RE =
  /(?<=[\s"'`])sticky\b[^\n"'`]*\b(?:left|right)-0\b|(?<=[\s"'`])(?:left|right)-0\b[^\n"'`]*\bsticky\b/;
const FE043_SPACE_X_RE = /(?<=[\s"'`])space-x-(?:\d+|px|\[[^\]]+\])\b/;

function scanGlobalsCssStagger(
  srcDir: string,
  nextId: (prefix: string) => string
): Violation[] {
  const violations: Violation[] = [];
  const globalsPath = join(srcDir, "app", "globals.css");
  if (!existsSync(globalsPath)) return violations;

  const raw = readFileSync(globalsPath, "utf-8");
  const rawLines = raw.split(/\r?\n/);
  const stripped = raw.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
  const blockStack: Array<{ selector: string; startIdx: number; bodyStart: number }> = [];
  let tokenStart = 0;

  for (let i = 0; i < stripped.length; i++) {
    const ch = stripped[i];
    if (ch === "'" || ch === '"') {
      i = advancePastStringLiteral(stripped, i) - 1;
      continue;
    }
    if (ch === "{") {
      const selector = stripped.slice(tokenStart, i).trim();
      blockStack.push({ selector, startIdx: tokenStart, bodyStart: i + 1 });
      tokenStart = i + 1;
    } else if (ch === "}") {
      const popped = blockStack.pop();
      tokenStart = i + 1;
      if (!popped) continue;
      const body = stripped.slice(popped.bodyStart, i);
      if (!/\[data-animation\s*=\s*["'](?:moderate|high)["']\]/i.test(popped.selector)) {
        continue;
      }
      const targetsStaggerNode = /\.(?:card|grid|space-y-)|tbody\s+tr|ul\s*>\s*li/.test(popped.selector);
      const hidesOrStaggers =
        /(?:^|[;\s{])opacity\s*:\s*0(?:\s|;|!|$)/i.test(body) ||
        /\b(?:nxFade\w*|nxScaleIn\w*|nxSlideIn\w*)\b/.test(body) ||
        /animation-fill-mode\s*:\s*both\b/i.test(body) ||
        (targetsStaggerNode && /\banimation(?:-delay)?\s*:/i.test(body));
      if (hidesOrStaggers) {
        const selNonWsOffset = stripped.slice(popped.startIdx, popped.bodyStart).search(/\S/);
        const absOffset = popped.startIdx + Math.max(0, selNonWsOffset);
        const lineNum = stripped.slice(0, absOffset).split("\n").length;
        if (hasScopedArchException(raw, "FE-042", lineNum, lineNum)) continue;
        violations.push({
          id: nextId("FE042"),
          severity: "warning",
          module: "Styling",
          rule: "FE-042: Mount-Time Write & Global Opacity-0 Stagger Guard",
          message:
            "globals.css applies data-animation moderate/high opacity-0 stagger rule that can hide elements before paint or stall animations.",
          file: globalsPath,
          line: lineNum,
          actual: (rawLines[lineNum - 1] ?? popped.selector).trim(),
          expected: "Zero :root[data-animation=\"moderate\"|\"high\"] global opacity-0 stagger cascades in globals.css",
          fix: "Remove global moderate/high stagger rules from globals.css and opt specific motion primitives in explicitly without opacity: 0 traps.",
        });
      }
    } else if (ch === ";" && blockStack.length === 0) {
      tokenStart = i + 1;
    }
  }

  return violations;
}

function collectDeferredEventCallbackSpans(argsText: string): Array<[number, number]> {
  const spans: Array<[number, number]> = [];
  const registeredListenerNames = new Set<string>();
  const addListenerRe = /\.addEventListener\s*\(/g;
  let am: RegExpExecArray | null;
  while ((am = addListenerRe.exec(argsText)) !== null) {
    const openIdx = argsText.indexOf("(", am.index);
    const callArgs = extractJsCallArgs(argsText, openIdx);
    const callEnd = openIdx + 1 + callArgs.length + 1;
    spans.push([am.index, callEnd]);
    const commaIdx = callArgs.indexOf(",");
    if (commaIdx >= 0) {
      const rest = callArgs.slice(commaIdx + 1);
      const argName = /^\s*([A-Za-z_$][\w$]*)\s*(?:,|$)/.exec(rest)?.[1];
      if (argName) registeredListenerNames.add(argName);
    }
  }

  for (const fnName of registeredListenerNames) {
    const escaped = fnName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    // Only exempt non-IIFE listener helper declarations when not directly invoked at mount.
    const directInvokeRe = new RegExp(`\\b${escaped}\\s*\\(`);
    const arrowDeclRe = new RegExp(
      `\\b(?:const|let|var)\\s+${escaped}\\s*(?::[^=]+)?=\\s*(?:async\\s*)?(?:\\([^)]*\\)|[A-Za-z_$][\\w$]*)\\s*=>\\s*`,
      "g"
    );
    let fnMatch: RegExpExecArray | null;
    while ((fnMatch = arrowDeclRe.exec(argsText)) !== null) {
      const bodyStart = fnMatch.index + fnMatch[0].length;
      let bodyEnd = bodyStart;
      if (argsText[bodyStart] === "{") {
        const bodyText = extractBalancedBlock(argsText, bodyStart, "{", "}");
        bodyEnd = bodyStart + 1 + bodyText.length + 1;
      } else {
        let pDepth = 0;
        let bDepth = 0;
        let kDepth = 0;
        while (bodyEnd < argsText.length) {
          const ch = argsText[bodyEnd];
          if (ch === "'" || ch === '"' || ch === "`") {
            bodyEnd = advancePastStringLiteral(argsText, bodyEnd);
            continue;
          }
          if (ch === "(") pDepth++;
          else if (ch === ")" && pDepth > 0) pDepth--;
          else if (ch === "{") bDepth++;
          else if (ch === "}" && bDepth > 0) bDepth--;
          else if (ch === "[") kDepth++;
          else if (ch === "]" && kDepth > 0) kDepth--;
          else if (pDepth === 0 && bDepth === 0 && kDepth === 0 && (ch === ";" || ch === "\n")) {
            break;
          }
          bodyEnd++;
        }
      }
      const outsideSelf = argsText.slice(0, fnMatch.index) + argsText.slice(bodyEnd);
      if (!directInvokeRe.test(outsideSelf)) {
        spans.push([bodyStart, bodyEnd]);
      }
    }
    const fnDeclRe = new RegExp(`\\b(?:async\\s+)?function\\s+${escaped}\\s*\\([^)]*\\)\\s*\\{`, "g");
    while ((fnMatch = fnDeclRe.exec(argsText)) !== null) {
      const braceStart = fnMatch.index + fnMatch[0].length - 1;
      const bodyText = extractBalancedBlock(argsText, braceStart, "{", "}");
      const bodyEnd = braceStart + 1 + bodyText.length + 1;
      const outsideSelf = argsText.slice(0, fnMatch.index) + argsText.slice(bodyEnd);
      if (!directInvokeRe.test(outsideSelf)) {
        spans.push([braceStart, bodyEnd]);
      }
    }
  }

  return spans;
}

function scanUseEffectMountWrites(
  file: string,
  rel: string,
  moduleLabel: string,
  raw: string,
  stripped: string,
  rawLines: string[],
  nextId: (prefix: string) => string
): Violation[] {
  const violations: Violation[] = [];
  if (!raw.includes("useEffect")) return violations;

  const effectRe = /\buseEffect\s*\(/g;
  let em: RegExpExecArray | null;
  while ((em = effectRe.exec(stripped)) !== null) {
    const openIdx = stripped.indexOf("(", em.index);
    const argsText = extractJsCallArgs(stripped, openIdx);
    const baseLine = stripped.slice(0, em.index).split("\n").length;
    const deferredSpans = collectDeferredEventCallbackSpans(argsText);
    const inDeferredEventCallback = (offset: number) =>
      deferredSpans.some(([s, e]) => offset >= s && offset <= e);

    const namedPatterns: Array<{ re: RegExp; desc: string }> = [
      { re: /\bupdateCurrentAdminSettings\s*\(/, desc: "updateCurrentAdminSettings(...)" },
      { re: /\bsetActiveWorkflow\s*\(/, desc: "setActiveWorkflow(...)" },
      {
        re: /\bdispatchEvent\s*\(\s*new\s+CustomEvent\s*\(\s*["']settings-changed["']/,
        desc: 'dispatchEvent(new CustomEvent("settings-changed", ...))',
      },
    ];
    for (const pat of namedPatterns) {
      const m = pat.re.exec(argsText);
      if (!m || inDeferredEventCallback(m.index)) continue;
      const lineNum = baseLine + argsText.slice(0, m.index).split("\n").length - 1;
      if (hasScopedArchException(raw, "FE-042", lineNum, lineNum)) continue;
      violations.push({
        id: nextId("FE042"),
        severity: "warning",
        module: moduleLabel,
        rule: "FE-042: Mount-Time Write & Global Opacity-0 Stagger Guard",
        message: `${rel} triggers unsolicited mount-time state mutation ${pat.desc} inside useEffect.`,
        file,
        line: lineNum,
        actual: (rawLines[lineNum - 1] ?? pat.desc).trim(),
        expected: "User-initiated action or event-driven mutation instead of mount-time useEffect write",
        fix: "Move preference/workflow mutation into an explicit user handler or document justified initialization with // @arch-exception FE-042: <reason>.",
      });
    }

    const putPatchRe = /\.(?:put|patch)\s*\(/g;
    let wm: RegExpExecArray | null;
    while ((wm = putPatchRe.exec(argsText)) !== null) {
      if (inDeferredEventCallback(wm.index)) continue;
      const lineNum = baseLine + argsText.slice(0, wm.index).split("\n").length - 1;
      if (hasScopedArchException(raw, "FE-042", lineNum, lineNum)) continue;
      violations.push({
        id: nextId("FE042"),
        severity: "warning",
        module: moduleLabel,
        rule: "FE-042: Mount-Time Write & Global Opacity-0 Stagger Guard",
        message: `${rel} executes HTTP write '${wm[0]}' inside useEffect on mount/render.`,
        file,
        line: lineNum,
        actual: (rawLines[lineNum - 1] ?? wm[0]).trim(),
        expected: "User-triggered mutation (TanStack useMutation) outside passive useEffect",
        fix: "Move write operation to an explicit user event handler or add // @arch-exception FE-042: <reason> if a justified OAuth/invite callback.",
      });
    }

    const deleteCallRe = /([A-Za-z_$][\w$.]*)\s*\.\s*delete\s*\(/g;
    let dm: RegExpExecArray | null;
    while ((dm = deleteCallRe.exec(argsText)) !== null) {
      const receiver = dm[1];
      if (FE042_CLIENT_PARAMS_RECEIVER_RE.test(receiver)) continue;
      if (inDeferredEventCallback(dm.index)) continue;
    const callArgs = extractJsCallArgs(argsText, dm.index + dm[0].length - 1);
      const isUrlOrIdCall =
        FE042_API_DELETE_RECEIVER_RE.test(receiver) || /["'`][^"'`]*\/[^"'`]*["'`]/.test(callArgs);
      if (!isUrlOrIdCall) continue;
      const lineNum = baseLine + argsText.slice(0, dm.index).split("\n").length - 1;
      if (hasScopedArchException(raw, "FE-042", lineNum, lineNum)) continue;
      violations.push({
        id: nextId("FE042"),
        severity: "warning",
        module: moduleLabel,
        rule: "FE-042: Mount-Time Write & Global Opacity-0 Stagger Guard",
        message: `${rel} calls API delete '${receiver}.delete(...)' inside useEffect.`,
        file,
        line: lineNum,
        actual: (rawLines[lineNum - 1] ?? dm[0]).trim(),
        expected: "User-triggered deletion outside passive useEffect",
        fix: "Trigger delete operations from explicit user actions rather than useEffect mount hooks.",
      });
    }
  }

  return violations;
}

function scanRtlAndShortcutHygiene(
  file: string,
  rel: string,
  moduleLabel: string,
  raw: string,
  stripped: string,
  rawLines: string[],
  nextId: (prefix: string) => string
): Violation[] {
  const violations: Violation[] = [];
  const strippedLines = stripped.split(/\r?\n/);
  let ltrBlockDepth = 0;

  for (let i = 0; i < strippedLines.length; i++) {
    const lineNum = i + 1;
    const line = strippedLines[i] ?? "";
    const trimmed = line.trim();
    if (!trimmed || /^\s*import\b/.test(line)) continue;

    const isExcepted = hasScopedArchException(raw, "FE-043", lineNum, lineNum);

    if (/\bdir\s*=\s*(?:"ltr"|'ltr'|\{\s*["']ltr["']\s*\})|<bdi\b/i.test(line)) {
      if (!/\/>/.test(line) && !/<\/(?:div|span|p|section|code|pre|bdi|input|td|th)\s*>/.test(line)) {
        ltrBlockDepth++;
      }
      continue;
    }
    if (ltrBlockDepth > 0) {
      if (/<\/(?:div|span|p|section|code|pre|bdi|input|td|th)\s*>/.test(line)) {
        ltrBlockDepth = Math.max(0, ltrBlockDepth - 1);
      }
      continue;
    }
    if (isExcepted) continue;

    const keyMatch = FE043_SHORTCUT_KEY_RE.exec(line);
    if (keyMatch) {
      const ctxWindow = strippedLines
        .slice(Math.max(0, i - 3), Math.min(strippedLines.length, i + 4))
        .join("\n");
      if (/\b(?:metaKey|ctrlKey)\b/.test(ctxWindow)) {
        const letter = (keyMatch[1] ?? keyMatch[2] ?? "").toUpperCase();
        violations.push({
          id: nextId("FE043"),
          severity: "warning",
          module: moduleLabel,
          rule: "FE-043: Arabic RTL Physical CSS & Physical-Key Shortcut Guard",
          message: `${rel} matches physical keyboard shortcut via e.key ('${keyMatch[1] ?? keyMatch[2]}') which breaks on Arabic/non-Latin layouts.`,
          file,
          line: lineNum,
          actual: (rawLines[i] ?? line).trim(),
          expected: `Layout-independent e.code === "Key${letter}" check`,
          fix: `Replace e.key check with e.code === "Key${letter}" so Cmd/Ctrl shortcuts work identically under Arabic and Latin IMEs.`,
        });
      }
    }

    if (/\brotate-90\b/.test(line) && /\brtl:-rotate-90\b/.test(line)) {
      violations.push({
        id: nextId("FE043"),
        severity: "warning",
        module: moduleLabel,
        rule: "FE-043: Arabic RTL Physical CSS & Physical-Key Shortcut Guard",
        message: `${rel} pairs 'rotate-90' with 'rtl:-rotate-90' without directional chevron parity.`,
        file,
        line: lineNum,
        actual: (rawLines[i] ?? line).trim(),
        expected: "Logical RTL icon orientation using rtl:rotate-180 or rotate-90 matching flipped base chevron",
        fix: "Verify chevron base direction under RTL (rtl:rotate-180 when collapsed, uniform expanded orientation).",
      });
    }

    const hasStringOrClassContext = /["'`]|\bclassName\b/.test(line);
    if (!hasStringOrClassContext) continue;

    const physicalHit =
      FE043_STICKY_PHYSICAL_RE.exec(line) ??
      FE043_PHYSICAL_MARGIN_PAD_RE.exec(line) ??
      FE043_PHYSICAL_EDGE_RE.exec(line);
    if (physicalHit) {
      violations.push({
        id: nextId("FE043"),
        severity: "warning",
        module: moduleLabel,
        rule: "FE-043: Arabic RTL Physical CSS & Physical-Key Shortcut Guard",
        message: `${rel} uses physical directional utility '${physicalHit[0].trim()}' instead of RTL-logical CSS utility.`,
        file,
        line: lineNum,
        actual: (rawLines[i] ?? line).trim(),
        expected: "Logical CSS properties (ms-*, me-*, ps-*, pe-*, border-s*, border-e*, rounded-s*, rounded-e*, sticky start-0/end-0)",
        fix: "Replace physical left/right utilities with logical ms-/me-/ps-/pe-/start-/end-/border-s/border-e/rounded-s/rounded-e equivalents.",
      });
    }

    const spaceXMatch = FE043_SPACE_X_RE.exec(line);
    if (spaceXMatch) {
      const ctxWindow = strippedLines
        .slice(Math.max(0, i - 2), Math.min(strippedLines.length, i + 3))
        .join(" ");
      if (!/\brtl:space-x-reverse\b/.test(ctxWindow)) {
        violations.push({
          id: nextId("FE043"),
          severity: "warning",
          module: moduleLabel,
          rule: "FE-043: Arabic RTL Physical CSS & Physical-Key Shortcut Guard",
          message: `${rel} uses '${spaceXMatch[0].trim()}' without 'rtl:space-x-reverse' (or logical gap-*) for RTL layouts.`,
          file,
          line: lineNum,
          actual: (rawLines[i] ?? line).trim(),
          expected: "Flex/grid gap-* or space-x-* paired with rtl:space-x-reverse",
          fix: "Prefer 'gap-*' over 'space-x-*', or add 'rtl:space-x-reverse' on the same element.",
        });
      }
    }
  }

  return violations;
}

function scanQueryLoadingAndSpinners(
  file: string,
  rel: string,
  moduleLabel: string,
  raw: string,
  stripped: string,
  rawLines: string[],
  nextId: (prefix: string) => string
): Violation[] {
  const violations: Violation[] = [];

  // FE-044: TanStack Query v5 conditional `isLoading` trap (evaluated per query call)
  if (raw.includes("useQuery") || raw.includes("useInfiniteQuery")) {
    const conditionalCalls = findUseQueryCalls(stripped).filter((c) => /\benabled\s*:/.test(c.argsText));
    if (conditionalCalls.length > 0) {
      const emittedLines = new Set<number>();
      for (const call of conditionalCalls) {
        const prefixSlice = stripped.slice(Math.max(0, call.index - 240), call.index);
        const destructuredMatch = /\b(?:const|let|var)\s*(\{[^}]*\})\s*(?::[^=]+)?=\s*(?:await\s+)?$/.exec(prefixSlice);
        const identMatch = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:await\s+)?$/.exec(prefixSlice);
        let hitLineNum: number | null = null;
        let hitToken = "isLoading";

        if (destructuredMatch) {
          const lhs = destructuredMatch[1];
          const hasUnifiedInLhs = /\b(?:isPending|resolveQueryUiState|useQueryUiState|useQueryLoadingState)\b/.test(lhs);
          if (!hasUnifiedInLhs && /\bisLoading\b/.test(lhs)) {
            const absOffset =
              call.index - prefixSlice.length + destructuredMatch.index + destructuredMatch[0].indexOf(lhs);
            hitLineNum = stripped.slice(0, absOffset).split("\n").length;
            hitToken = lhs.trim();
          }
        } else if (identMatch) {
          const qVar = identMatch[1];
          const escapedVar = qVar.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          const varUnifiedRe = new RegExp(
            `(?:\\b${escapedVar}\\s*\\.\\s*isPending\\b|\\b(?:resolveQueryUiState|useQueryUiState|useQueryLoadingState)\\s*\\([^)]*\\b${escapedVar}\\b)`
          );
          if (!varUnifiedRe.test(stripped)) {
            const varLoadingRe = new RegExp(`\\b${escapedVar}\\s*\\.\\s*isLoading\\b`);
            const vm = varLoadingRe.exec(stripped);
            if (vm) {
              hitLineNum = stripped.slice(0, vm.index).split("\n").length;
              hitToken = vm[0];
            } else {
              const varDestructRe = new RegExp(
                `\\b(?:const|let|var)\\s*(\\{[^}]*\\bisLoading\\b[^}]*\\})\\s*=\\s*${escapedVar}\\b`
              );
              const dm = varDestructRe.exec(stripped);
              if (dm && !/\bisPending\b/.test(dm[1])) {
                hitLineNum = stripped.slice(0, dm.index).split("\n").length;
                hitToken = dm[1];
              }
            }
          }
        } else {
          const hasUnifiedState = /\b(?:isPending|resolveQueryUiState|useQueryUiState|useQueryLoadingState)\b/.test(stripped);
          const isLoadingRefRe = /(?:\.\s*isLoading\b|\{\s*[^}]*\bisLoading\b[^}]*\})/;
          const lm = isLoadingRefRe.exec(stripped);
          if (!hasUnifiedState && lm !== null) {
            hitLineNum = stripped.slice(0, lm.index).split("\n").length;
            hitToken = lm[0];
          }
        }

        if (hitLineNum !== null && !emittedLines.has(hitLineNum) && !hasScopedArchException(raw, "FE-044", hitLineNum, hitLineNum)) {
          emittedLines.add(hitLineNum);
          violations.push({
            id: nextId("FE044"),
            severity: "warning",
            module: moduleLabel,
            rule: "FE-044: TanStack Query v5 Conditional isLoading Trap Guard",
            message: `${rel} pairs conditional ${call.hookName} (enabled:) with raw 'isLoading' instead of unified query-state / isPending semantics.`,
            file,
            line: hitLineNum,
            actual: (rawLines[hitLineNum - 1] ?? hitToken).trim(),
            expected: "resolveQueryUiState / useQueryUiState or explicit isPending / isFetching handling",
            fix: "Adopt UX-DEC-02 resolveQueryUiState / useQueryUiState (or check isPending vs disabled idle state).",
          });
        }
      }
    }
  }

  // FE-045: Bare <LoadingSpinner> view hijack
  const isFe045Target =
    /(?:^|\/)presentation\/views\/.*View\.tsx$/.test(rel) ||
    /^app\/(?:.*\/)?loading\.tsx$/.test(rel) ||
    rel === "core/crud/components/generic-crud-view.tsx";
  if (isFe045Target && raw.includes("LoadingSpinner")) {
    const spinnerRe = /<LoadingSpinner\b/g;
    let sm: RegExpExecArray | null;
    while ((sm = spinnerRe.exec(stripped)) !== null) {
      const tag = extractJsxOpeningTag(stripped, sm.index);
      if (!tag) continue;
      const isInline =
        /(?:^|\s)inline(?:\s*=\s*\{\s*true\s*\}|(?!\s*=)(?=\s|\/?>))/.test(tag.tagText) ||
        /(?:^|\s)size\s*=\s*(?:["']inline["']|\{\s*["']inline["']\s*\})/.test(tag.tagText);
      if (isInline) continue;
      const lineNum = stripped.slice(0, sm.index).split("\n").length;
      if (hasScopedArchException(raw, "FE-045", lineNum, lineNum)) continue;
      violations.push({
        id: nextId("FE045"),
        severity: "warning",
        module: moduleLabel,
        rule: "FE-045: Bare LoadingSpinner View Hijack Prohibition",
        message: `${rel} renders full-view <LoadingSpinner> without size="inline"/inline prop, hijacking the entire viewport.`,
        file,
        line: lineNum,
        actual: (rawLines[lineNum - 1] ?? tag.tagText).trim(),
        expected: "Structural PageSkeleton / TableSkeleton / LoadingRegion or inline LoadingSpinner (size=\"inline\")",
        fix: "Replace full-view <LoadingSpinner> with a structural skeleton wrapped in <LoadingRegion>, or mark small control spinners with size=\"inline\".",
      });
    }
  }

  return violations;
}

const FE046_EXCLUDED_BASENAMES = new Set(["skeleton.tsx", "section-state.tsx", "loading-region.tsx"]);

function scanLoadingAccessibilityAndBoundaries(
  srcDir: string,
  srcFiles: string[],
  opts: { modules?: string[]; exclude?: string[] } | undefined,
  nextId: (prefix: string) => string
): Violation[] {
  const violations: Violation[] = [];

  for (const file of srcFiles) {
    const rel = toNormalizedRelPath(srcDir, file);
    if (!shouldIncludeFrontendFile(rel, opts)) continue;
    const base = basename(file);
    if (FE046_EXCLUDED_BASENAMES.has(base)) continue;

    const isLoadingFile = /(?:^|\/)loading\.tsx$/.test(rel);
    const isSkeletonFile = /Skeleton[^/]*\.tsx$/.test(base);
    if (!isLoadingFile && !isSkeletonFile) continue;

    const raw = readFileSync(file, "utf-8");
    const stripped = stripTsComments(raw);
    const rawLines = raw.split(/\r?\n/);

    const firstReturnMatch =
      /\breturn\s*(?:\(\s*)?(<(?:[A-Za-z]|>))/.exec(stripped) ??
      /=>\s*(?:\(\s*)?(<(?:[A-Za-z]|>))/.exec(stripped);
    if (!firstReturnMatch) continue;

    const rootTagOffset =
      firstReturnMatch.index + firstReturnMatch[0].indexOf(firstReturnMatch[1]);
    const rootTag = extractJsxOpeningTag(stripped, rootTagOffset);
    const moduleLabel = rel.startsWith("app/") ? "AppRoutes" : deriveModuleLabel(rel);

    if (rootTag && /\baria-hidden\s*(?:=\s*(?:"true"|'true'|\{\s*true\s*\})|(?=\s|>))/.test(rootTag.tagText)) {
      const lineNum = stripped.slice(0, rootTagOffset).split("\n").length;
      if (!hasScopedArchException(raw, "FE-046", lineNum, lineNum)) {
        violations.push({
          id: nextId("FE046"),
          severity: "warning",
          module: moduleLabel,
          rule: "FE-046: Accessible Loading Region & Workspace Boundary Hygiene",
          message: `${rel} sets aria-hidden="true" on its root loading/skeleton element, hiding loading feedback from screen readers.`,
          file,
          line: lineNum,
          actual: (rawLines[lineNum - 1] ?? rootTag.tagText).trim(),
          expected: "Accessible <LoadingRegion>, <PageSkeleton>, or role=\"status\" container with aria-busy",
          fix: "Remove aria-hidden from the root wrapper and expose status via <LoadingRegion>, <PageSkeleton>, or role=\"status\" + aria-busy.",
        });
      }
    }

    const hasA11yStatus =
      /<LoadingRegion\b/.test(stripped) ||
      /<PageSkeleton\b/.test(stripped) ||
      /<ModulesLoadingSkeleton\b/.test(stripped) ||
      /\brole\s*=\s*(?:["']status["']|\{\s*["']status["']\s*\})/.test(stripped) ||
      (/<output\b/.test(stripped) && /\baria-busy\b/.test(stripped));
    if (!hasA11yStatus) {
      const lineNum = stripped.slice(0, rootTagOffset).split("\n").length;
      if (!hasScopedArchException(raw, "FE-046", lineNum, lineNum)) {
        violations.push({
          id: nextId("FE046"),
          severity: "warning",
          module: moduleLabel,
          rule: "FE-046: Accessible Loading Region & Workspace Boundary Hygiene",
          message: `${rel} lacks an accessible loading status landmark (<LoadingRegion>, <PageSkeleton>, role="status", or <output aria-busy>).`,
          file,
          line: lineNum,
          actual: (rawLines[lineNum - 1] ?? rel).trim(),
          expected: "<LoadingRegion>, <PageSkeleton>, role=\"status\", or <output> with aria-busy",
          fix: "Wrap the skeleton view in <LoadingRegion> or <PageSkeleton> (or add role=\"status\" aria-busy).",
        });
      }
    }

    if (/^app\/.*\(workspace-[^)]+\)\/loading\.tsx$/.test(rel) && rootTag) {
      const hasOuterP6 = /\bclassName\s*=\s*(?:["'][^"']*\bp-6\b[^"']*["']|\{[^}]*["'`][^"'`]*\bp-6\b[^"'`]*["'`][^}]*\})/.test(
        rootTag.tagText
      );
      if (hasOuterP6) {
        const lineNum = stripped.slice(0, rootTagOffset).split("\n").length;
        if (!hasScopedArchException(raw, "FE-046", lineNum, lineNum)) {
          violations.push({
            id: nextId("FE046"),
            severity: "warning",
            module: "AppRoutes",
            rule: "FE-046: Accessible Loading Region & Workspace Boundary Hygiene",
            message: `${rel} applies outer 'p-6' padding inside a workspace loading boundary that already receives shell padding.`,
            file,
            line: lineNum,
            actual: (rawLines[lineNum - 1] ?? rootTag.tagText).trim(),
            expected: "No redundant outer p-6 on (workspace-*)/loading.tsx root",
            fix: "Remove outer p-6 from (workspace-*)/loading.tsx or delegate directly to <ModulesLoadingSkeleton />.",
          });
        }
      }
    }
  }

  const modulesAppDir = join(srcDir, "app", "(modules)");
  if (existsSync(modulesAppDir)) {
    for (const entry of readdirSync(modulesAppDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || !/^\(workspace-[^)]+\)$/.test(entry.name)) continue;
      const wsRel = `app/(modules)/${entry.name}`;
      if (!shouldIncludeFrontendFile(wsRel, opts)) continue;
      const wsDir = join(modulesAppDir, entry.name);
      const loadingPath = join(wsDir, "loading.tsx");
      const errorPath = join(wsDir, "error.tsx");

      if (!existsSync(loadingPath)) {
        violations.push({
          id: nextId("FE046"),
          severity: "warning",
          module: "AppRoutes",
          rule: "FE-046: Accessible Loading Region & Workspace Boundary Hygiene",
          message: `Workspace route group ${entry.name} is missing loading.tsx boundary.`,
          file: wsDir,
          actual: `${wsRel}/loading.tsx (missing)`,
          expected: `${wsRel}/loading.tsx with accessible <ModulesLoadingSkeleton /> or <LoadingRegion>`,
          fix: `Add ${wsRel}/loading.tsx rendering an accessible workspace skeleton.`,
        });
      }
      if (!existsSync(errorPath)) {
        violations.push({
          id: nextId("FE046"),
          severity: "warning",
          module: "AppRoutes",
          rule: "FE-046: Accessible Loading Region & Workspace Boundary Hygiene",
          message: `Workspace route group ${entry.name} is missing error.tsx boundary.`,
          file: wsDir,
          actual: `${wsRel}/error.tsx (missing)`,
          expected: `${wsRel}/error.tsx ("use client") Next.js App Router error boundary`,
          fix: `Add ${wsRel}/error.tsx to isolate runtime failures inside this workspace.`,
        });
      }
    }
  }

  return violations;
}

function isPathWithinFrontendRoot(candidatePath: string, frontendRoot: string): boolean {
  const normRoot = resolve(frontendRoot).replace(/\\/g, "/");
  const normCandidate = resolve(candidatePath).replace(/\\/g, "/");
  return normCandidate === normRoot || normCandidate.startsWith(`${normRoot}/`);
}

function resolveFrontendSpecifier(
  specifier: string,
  fromFile: string,
  frontendRoot: string,
  aliases: Array<{ prefix: string; targetDir: string }>
): string | null {
  let candidate: string | null = null;
  if (specifier.startsWith(".")) {
    candidate = resolve(dirname(fromFile), specifier);
  } else {
    for (const { prefix, targetDir } of aliases) {
      if (specifier.startsWith(prefix)) {
        candidate = resolve(targetDir, specifier.slice(prefix.length));
        break;
      }
    }
    if (!candidate && specifier.startsWith("@core/")) {
      candidate = resolve(join(frontendRoot, "src", "core"), specifier.slice("@core/".length));
    }
  }
  if (!candidate || !isPathWithinFrontendRoot(candidate, frontendRoot)) {
    return null;
  }
  return candidate.replace(/\\/g, "/");
}

function extractBalancedBlock(source: string, openIdx: number, openChar: string, closeChar: string): string {
  let depth = 0;
  let i = openIdx;
  while (i < source.length) {
    const ch = source[i];
    if (ch === "'" || ch === '"' || ch === "`") {
      i = advancePastStringLiteral(source, i);
      continue;
    }
    if (ch === openChar) depth++;
    else if (ch === closeChar) {
      depth--;
      if (depth === 0) return source.slice(openIdx + 1, i);
    }
    i++;
  }
  return source.slice(openIdx + 1);
}

function parseTopLevelObjectEntries(
  objBody: string
): { spreads: string[]; entries: Array<{ key: string; valueText: string }> } {
  const spreads: string[] = [];
  const entries: Array<{ key: string; valueText: string }> = [];
  let i = 0;

  while (i < objBody.length) {
    while (i < objBody.length && /[\s,]/.test(objBody[i])) i++;
    if (i >= objBody.length) break;

    if (objBody.startsWith("...", i)) {
      i += 3;
      while (i < objBody.length && /\s/.test(objBody[i])) i++;
      const m = /^[A-Za-z_$][\w$]*/.exec(objBody.slice(i));
      if (m) {
        spreads.push(m[0]);
        i += m[0].length;
      } else {
        i++;
      }
      continue;
    }

    const keyMatch = /^(?:(["'])([^"']+)\1|([A-Za-z_$][\w$]*))\s*:/.exec(objBody.slice(i));
    if (!keyMatch) {
      i++;
      continue;
    }
    const keyName = keyMatch[2] ?? keyMatch[3];
    i += keyMatch[0].length;
    while (i < objBody.length && /\s/.test(objBody[i])) i++;
    const valStart = i;
    let braceDepth = 0;
    let bracketDepth = 0;
    let parenDepth = 0;
    while (i < objBody.length) {
      const ch = objBody[i];
      if (ch === "'" || ch === '"' || ch === "`") {
        i = advancePastStringLiteral(objBody, i);
        continue;
      }
      if (ch === "{") braceDepth++;
      else if (ch === "}") {
        if (braceDepth === 0) break;
        braceDepth--;
      } else if (ch === "[") bracketDepth++;
      else if (ch === "]") {
        if (bracketDepth > 0) bracketDepth--;
      } else if (ch === "(") parenDepth++;
      else if (ch === ")") {
        if (parenDepth > 0) parenDepth--;
      } else if (ch === "," && braceDepth === 0 && bracketDepth === 0 && parenDepth === 0) {
        break;
      }
      i++;
    }
    const rawVal = objBody.slice(valStart, i).trim().replace(/^["']|["']$/g, "");
    entries.push({ key: keyName, valueText: rawVal });
  }

  return { spreads, entries };
}

function collectObjectDefsInSource(source: string): Map<string, string> {
  const defs = new Map<string, string>();
  const constRe = /\b(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*\{/g;
  let m: RegExpExecArray | null;
  while ((m = constRe.exec(source)) !== null) {
    const openIdx = m.index + m[0].length - 1;
    defs.set(m[1], extractBalancedBlock(source, openIdx, "{", "}"));
  }
  return defs;
}

function resolveImportToExistingTsFile(baseResolved: string, frontendRoot: string): string | null {
  const candidates = [
    baseResolved,
    `${baseResolved}.ts`,
    `${baseResolved}.tsx`,
    join(baseResolved, "index.ts").replace(/\\/g, "/"),
    join(baseResolved, "index.tsx").replace(/\\/g, "/"),
  ];
  for (const candidate of candidates) {
    if (!isPathWithinFrontendRoot(candidate, frontendRoot)) continue;
    try {
      if (existsSync(candidate) && statSync(candidate).isFile()) {
        return candidate;
      }
    } catch {
      // Ignore unreadable candidate paths
    }
  }
  return null;
}

function scanLocaleRegistryAndPermissionCollisions(
  frontendRoot: string,
  srcDir: string,
  opts: { modules?: string[]; exclude?: string[] } | undefined,
  nextId: (prefix: string) => string
): Violation[] {
  const violations: Violation[] = [];
  const aliases = loadFrontendPathAliases(frontendRoot);

  // FE-047(a): Alias-aware eager locale registry completeness
  const registryPath = join(srcDir, "core", "locales", "module-registry.ts");
  const modulesDir = join(srcDir, "modules");
  if (
    existsSync(registryPath) &&
    existsSync(modulesDir) &&
    !opts?.exclude?.some((e) => e.toLowerCase() === "core")
  ) {
    const registryRaw = readFileSync(registryPath, "utf-8");
    const registryStripped = stripTemplateLiteralsPreserveLines(stripTsComments(registryRaw));
    if (!hasScopedArchException(registryRaw, "FE-047")) {
      const registeredLocaleDirs = new Set<string>();
      const importSpecRe = /(?:\bfrom\s+|import\s*\(\s*|import\s+)["']([^"']+)["']/g;
      let im: RegExpExecArray | null;
      while ((im = importSpecRe.exec(registryStripped)) !== null) {
        const resolved = resolveFrontendSpecifier(im[1], registryPath, frontendRoot, aliases);
        if (!resolved) continue;
        const cleanResolved = resolved.replace(/\.(?:tsx?|js)$/, "");
        const localesMatch = cleanResolved.match(/^(.*\/locales)(?:\/.*)?$/);
        if (localesMatch) {
          registeredLocaleDirs.add(localesMatch[1].toLowerCase());
        } else if (existsSync(join(cleanResolved, "locales"))) {
          registeredLocaleDirs.add(join(cleanResolved, "locales").replace(/\\/g, "/").toLowerCase());
        }
      }

      const skip = new Set(["node_modules", ".next", "dist", "coverage", ".git", "__tests__"]);
      const localeIndexFiles = walkFiles(modulesDir, [".ts"], skip).filter((f) =>
        /(?:^|[\\/])locales[\\/]index\.ts$/.test(f)
      );
      for (const localeFile of localeIndexFiles) {
        const rel = toNormalizedRelPath(srcDir, localeFile);
        if (!shouldIncludeFrontendFile(rel, opts)) continue;
        const localeDirNorm = dirname(resolve(localeFile)).replace(/\\/g, "/").toLowerCase();
        if (!registeredLocaleDirs.has(localeDirNorm)) {
          violations.push({
            id: nextId("FE047"),
            severity: "warning",
            module: deriveModuleLabel(rel),
            rule: "FE-047: Eager Locale Registry & Permission Key Integrity",
            message: `Locale barrel ${rel} is not imported in src/core/locales/module-registry.ts.`,
            file: localeFile,
            contributingFiles: [registryPath],
            expected: "Eager or explicitly imported entry in src/core/locales/module-registry.ts",
            fix: `Register ${rel} in src/core/locales/module-registry.ts (resolving via @modules/* tsconfig alias).`,
          });
        }
      }
    }
  }

  // FE-047(b): Static SYSTEM_PERMISSIONS collision guard
  const permPath = join(srcDir, "core", "common", "types", "permissions.ts");
  if (existsSync(permPath) && !opts?.exclude?.some((e) => e.toLowerCase() === "core")) {
    const permRaw = readFileSync(permPath, "utf-8");
    const permStripped = stripTsComments(permRaw);
    const localDefs = collectObjectDefsInSource(permStripped);
    const sysMatch = /\bexport\s+const\s+SYSTEM_PERMISSIONS\b[^=]*=\s*\{/.exec(permStripped);
    if (sysMatch && !hasScopedArchException(permRaw, "FE-047")) {
      const importedSourceCache = new Map<
        string,
        { file: string; exportName: string; defs: Map<string, string> }
      >();
      const importDeclRe = /import\s+\{([^}]+)\}\s+from\s+["']([^"']+)["']/g;
      let impMatch: RegExpExecArray | null;
      while ((impMatch = importDeclRe.exec(permStripped)) !== null) {
        const baseSpec = resolveFrontendSpecifier(impMatch[2], permPath, frontendRoot, aliases);
        const resolvedFile = baseSpec ? resolveImportToExistingTsFile(baseSpec, frontendRoot) : null;
        if (!resolvedFile) continue;
        const fileDefs = collectObjectDefsInSource(stripTsComments(readFileSync(resolvedFile, "utf-8")));
        for (const item of impMatch[1].split(",")) {
          const aliasPair = item.trim().split(/\s+as\s+/);
          const origName = aliasPair[0]?.trim();
          const localName = (aliasPair[1] ?? aliasPair[0])?.trim();
          if (localName && origName && fileDefs.has(origName)) {
            importedSourceCache.set(localName, {
              file: resolvedFile,
              exportName: origName,
              defs: fileDefs,
            });
          }
        }
      }

      const sysBody = extractBalancedBlock(
        permStripped,
        sysMatch.index + sysMatch[0].length - 1,
        "{",
        "}"
      );
      const seenKeys = new Map<string, { valueText: string; source: string; sourceFile: string }>();

      const inspectObject = (
        body: string,
        sourceName: string,
        sourceFile: string,
        defsPool: Map<string, string>,
        depth = 0
      ) => {
        if (depth > 3) return;
        const parsed = parseTopLevelObjectEntries(body);
        for (const spreadIdent of parsed.spreads) {
          if (defsPool.has(spreadIdent)) {
            inspectObject(
              defsPool.get(spreadIdent)!,
              `${sourceName}->${spreadIdent}`,
              sourceFile,
              defsPool,
              depth + 1
            );
          } else if (depth === 0 && importedSourceCache.has(spreadIdent)) {
            const imported = importedSourceCache.get(spreadIdent)!;
            const bodyFromImport = imported.defs.get(imported.exportName);
            if (bodyFromImport) {
              inspectObject(
                bodyFromImport,
                `${basename(imported.file)}:${imported.exportName}`,
                imported.file,
                imported.defs,
                depth + 1
              );
            }
          }
        }
        for (const entry of parsed.entries) {
          const prev = seenKeys.get(entry.key);
          if (prev) {
            if (prev.valueText !== entry.valueText) {
              const contributingFiles = Array.from(new Set([permPath, prev.sourceFile, sourceFile]));
              if (
                opts?.modules?.length &&
                !contributingFiles.some((cf) =>
                  shouldIncludeFrontendFile(toNormalizedRelPath(srcDir, cf), opts)
                )
              ) {
                continue;
              }
              const sysLine = permStripped.slice(0, sysMatch.index).split("\n").length;
              violations.push({
                id: nextId("FE047"),
                severity: "critical",
                module: "CorePermissions",
                rule: "FE-047: Eager Locale Registry & Permission Key Integrity",
                message: `SYSTEM_PERMISSIONS key '${entry.key}' collides with conflicting values across ${prev.source} ("${prev.valueText}") and ${sourceName} ("${entry.valueText}").`,
                file: permPath,
                contributingFiles,
                line: sysLine,
                actual: `${entry.key}: "${entry.valueText}" (overwrites "${prev.valueText}" from ${prev.source})`,
                expected: "Unique permission keys (or identical aliased values) across spreads merged into SYSTEM_PERMISSIONS",
                fix: "Namespace permission constant keys cleanly by module/resource before spreading into SYSTEM_PERMISSIONS.",
              });
            }
          } else {
            seenKeys.set(entry.key, { valueText: entry.valueText, source: sourceName, sourceFile });
          }
        }
      };

      inspectObject(sysBody, "SYSTEM_PERMISSIONS", permPath, localDefs);
    }
  }

  return violations;
}

/**
 * Scans `SCRIPE-Frontend` for permanent UX, RTL/a11y, query-state, loading-boundary,
 * and governance modernization gates (`FE-042`–`FE-047`).
 */
export function scanFrontendModernizationGates(
  frontendRoot: string,
  opts?: { modules?: string[]; exclude?: string[] },
  nextId: (prefix: string) => string = (() => {
    let seq = 0;
    return (prefix: string) => `${prefix}-MOD-${++seq}`;
  })()
): Violation[] {
  const violations: Violation[] = [];
  const srcDir = join(frontendRoot, "src");
  if (!existsSync(srcDir)) return violations;

  const skip = new Set(["node_modules", ".next", "dist", "build", "coverage", ".git", "__tests__"]);
  const srcFiles = walkFiles(srcDir, [".ts", ".tsx"], skip).filter(
    (f) => !/\.(?:test|spec)\.tsx?$/.test(f) && !f.endsWith(".d.ts")
  );

  if (shouldIncludeFrontendFile("app/globals.css", opts)) {
    violations.push(...scanGlobalsCssStagger(srcDir, nextId));
  }

  for (const file of srcFiles) {
    const rel = toNormalizedRelPath(srcDir, file);
    if (!shouldIncludeFrontendFile(rel, opts)) continue;

    const raw = readFileSync(file, "utf-8");
    const stripped = stripTsComments(raw);
    const rawLines = raw.split(/\r?\n/);
    const moduleLabel = deriveModuleLabel(rel);

    violations.push(...scanUseEffectMountWrites(file, rel, moduleLabel, raw, stripped, rawLines, nextId));
    violations.push(...scanRtlAndShortcutHygiene(file, rel, moduleLabel, raw, stripped, rawLines, nextId));
    violations.push(...scanQueryLoadingAndSpinners(file, rel, moduleLabel, raw, stripped, rawLines, nextId));
  }

  violations.push(...scanLoadingAccessibilityAndBoundaries(srcDir, srcFiles, opts, nextId));
  violations.push(...scanLocaleRegistryAndPermissionCollisions(frontendRoot, srcDir, opts, nextId));

  return violations;
}
