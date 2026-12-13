/**
 * SCRIPE Architecture Compliance -- Permanent Security & Privacy Gates
 *
 * Implements Section 8 regression-prevention rules across Backend (BE-040..BE-045, BE-048)
 * and Frontend (FE-035..FE-036, FE-038) so remediated vulnerability classes cannot regress.
 */

import { existsSync, readdirSync, readFileSync } from "fs";
import { basename, dirname, join, relative, resolve } from "path";
import {
  type Violation,
  hasArchException,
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

      // BE-051: Application EF Core dependency ceiling
      const appCsproj = join(modRoot, `${modName}.Application`, `${modName}.Application.csproj`);
      if (existsSync(appCsproj) && !BE051_APPROVED_EF_APPLICATION_MODULES.has(modName)) {
        const xml = stripXmlCommentsPreserveLines(readFileSync(appCsproj, "utf-8"));
        if (/<PackageReference\b[^>]*\bInclude\s*=\s*["']Microsoft\.EntityFrameworkCore(?:\.[^"']+)?["'][^>]*\/?>/i.test(xml)) {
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
          const cyclePath = [...stack.slice(cycleStart), next].join(" -> ");
          violations.push({
            id: nextId("BE008"),
            severity: "critical",
            module: next,
            rule: "BE-008: Module Dependency Cycle",
            message: `Circular cross-module project reference cycle detected: ${cyclePath}`,
            file: join(modulesDir, node),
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

  violations.push(...scanFrontendDataExchangeGates(frontendRoot, undefined, nextId));
  violations.push(...scanFrontendCoreBoundaryGates(frontendRoot, nextId));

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

export function scanFrontendCoreBoundaryGates(
  frontendRoot: string,
  nextId: (prefix: string) => string = (() => {
    let seq = 0;
    return (prefix: string) => `${prefix}-CORE-${++seq}`;
  })()
): Violation[] {
  const violations: Violation[] = [];
  const srcDir = join(frontendRoot, "src");
  const coreDir = join(srcDir, "core");
  if (!existsSync(coreDir)) return violations;

  const skip = new Set(["node_modules", ".next", "dist", "build", "coverage", ".git", "__tests__"]);
  const coreFiles = walkFiles(coreDir, [".ts", ".tsx"], skip).filter(
    (f) => !/\.(?:test|spec)\.tsx?$/.test(f) && !f.endsWith(".d.ts")
  );
  const normSrcDir = resolve(srcDir).replace(/\\/g, "/");
  const staticValueImportRe =
    /(?:^|\n)\s*import\s+(?!type\b)(?:(?:(?!\bimport\b)[^;])*?\bfrom\s+)?["']((?:@modules\/|@\/modules\/)[^"']+)["']/g;

  for (const file of coreFiles) {
    const normFile = resolve(file).replace(/\\/g, "/");
    const rel = normFile.startsWith(`${normSrcDir}/`)
      ? normFile.slice(normSrcDir.length + 1)
      : relative(srcDir, file).replace(/\\/g, "/");
    const raw = readFileSync(file, "utf-8");
    if (hasArchException(raw)) continue;
    const stripped = stripTsComments(raw);
    const strippedImports = stripTemplateLiteralsPreserveLines(stripped);
    const rawLines = raw.split(/\r?\n/);

    // FE-039: Core -> Module static runtime import guard
    if (!FE039_ALLOWED_CORE_MODULE_REFS.has(rel)) {
      staticValueImportRe.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = staticValueImportRe.exec(strippedImports)) !== null) {
        const offset = m.index + (m[0].startsWith("\n") ? 1 : 0);
        const lineNum = strippedImports.slice(0, offset).split("\n").length;
        if (hasArchException(raw, lineNum, lineNum)) continue;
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

    // FE-040: Core UI primitives must never call API services directly
    if (rel.startsWith("core/ui/")) {
      for (let i = 0; i < rawLines.length; i++) {
        const lineNum = i + 1;
        if (hasArchException(raw, lineNum, lineNum)) continue;
        const strippedLine = stripped.split(/\r?\n/)[i] ?? "";
        if (/\b(?:getModuleApiService|IApiService|apiService)\b/.test(strippedLine)) {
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
          break;
        }
      }
    }

    // FE-041: Core CRUD TanStack Query hooks must scope each queryKey by tenant ID
    if (rel.startsWith("core/crud/hooks/")) {
      const queryCallRe = /\buse(?:Infinite)?Query\b/g;
      let qm: RegExpExecArray | null;
      while ((qm = queryCallRe.exec(stripped)) !== null) {
        let cursor = qm.index + qm[0].length;
        while (cursor < stripped.length && /\s/.test(stripped[cursor])) cursor++;
        // Optional generic type parameters: useQuery<TData, TError>(...)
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

        // Extract balanced (...) call arguments, skipping string/template literals
        const argStart = cursor + 1;
        let parenDepth = 0;
        let argEnd = argStart;
        while (cursor < stripped.length) {
          const ch = stripped[cursor];
          if (ch === "'" || ch === '"' || ch === "`") {
            cursor = advancePastStringLiteral(stripped, cursor);
            continue;
          }
          if (ch === "(") parenDepth++;
          else if (ch === ")") {
            parenDepth--;
            if (parenDepth === 0) {
              argEnd = cursor;
              break;
            }
          }
          cursor++;
        }
        const argsText = stripped.slice(argStart, argEnd);
        const keyPropMatch = /\bqueryKey\s*:\s*/.exec(argsText);
        let keyScoped = false;
        const tenantIdentRe = /\b(?:useCurrentTenantId|tenantId|activeTenantId|currentTenantId|tenantScope)\b/;
        if (keyPropMatch) {
          let kStart = keyPropMatch.index + keyPropMatch[0].length;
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
          const keyExpr = argsText.slice(kStart, kEnd).trim();
          const keyExprNoStrings = stripQuotedStringLiterals(keyExpr);
          if (tenantIdentRe.test(keyExprNoStrings)) {
            keyScoped = true;
          } else if (/^[A-Za-z_$][\w$]*$/.test(keyExpr)) {
            const declRe = new RegExp(`\\b(?:const|let|var)\\s+${keyExpr}\\b[^=]*=([\\s\\S]*?)(?:;|$)`);
            const declMatch = declRe.exec(stripped);
            if (declMatch && tenantIdentRe.test(stripQuotedStringLiterals(declMatch[1]))) {
              keyScoped = true;
            }
          }
        }
        if (!keyScoped) {
          const lineNum = stripped.slice(0, qm.index).split("\n").length;
          if (hasArchException(raw, lineNum, lineNum)) continue;
          violations.push({
            id: nextId("FE041"),
            severity: "warning",
            module: "CoreCRUD",
            rule: "FE-041: Core CRUD Hook Tenant Scoping",
            message: `TanStack Query hook ${rel} executes ${qm[0]} without tenant ID cache key isolation in queryKey.`,
            file,
            line: lineNum,
            expected: "Include useCurrentTenantId() or tenantId inside the queryKey array",
            fix: "Scope queryKey with useCurrentTenantId() to prevent cross-tenant React Query cache leaks.",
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
  const normSrcDir = resolve(srcDir).replace(/\\/g, "/");

  for (const file of srcFiles) {
    const normFile = resolve(file).replace(/\\/g, "/");
    const rel = normFile.startsWith(`${normSrcDir}/`)
      ? normFile.slice(normSrcDir.length + 1)
      : relative(srcDir, file).replace(/\\/g, "/");
    const topSegment = rel.split("/")[0] || "frontend";

    if (opts?.modules?.length && !opts.modules.some((m) => rel.toLowerCase().includes(m.toLowerCase()))) {
      continue;
    }
    if (opts?.exclude?.some((e) => topSegment.toLowerCase().includes(e.toLowerCase()))) {
      continue;
    }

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
    const moduleMatch = rel.match(/^modules\/([^/]+)/);
    const moduleLabel = moduleMatch ? moduleMatch[1] : topSegment === "core" ? "Core" : "Frontend";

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
