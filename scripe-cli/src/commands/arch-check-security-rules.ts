/**
 * SCRIPE Architecture Compliance -- Permanent Security & Privacy Gates
 *
 * Implements Section 8 regression-prevention rules across Backend (BE-007..BE-008, BE-040..BE-051)
 * and Frontend (FE-035..FE-036, FE-038..FE-051) so remediated vulnerability and modernization classes cannot regress.
 */

import { routeSources, type RouteSource } from "./arch-check-route-sources.js";
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from "fs";
import { basename, dirname, isAbsolute, join, posix, relative, resolve, win32 } from "path";
import {
  type Violation,
  hasArchException,
  hasLocalFetchBinding,
  hasScopedArchException,
  isGlobalFetchCall,
  loadFrontendPathAliases,
  RAW_FETCH_CALL_RE,
  stripTsComments,
  stripTypeScriptCommentsAndStrings,
  stripXmlCommentsPreserveLines,
} from "./arch-check-scanner.js";

function walkFiles(
  dir: string,
  exts: string[],
  skipDirs: Set<string>,
  out: string[] = [],
  symlinkOpts?: { containmentRoot: string; visitedRealDirs: Set<string> }
): string[] {
  if (!existsSync(dir)) return out;
  try {
    if (symlinkOpts) {
      const realDir = normalizeContainmentPath(realpathSync(dir));
      const realRoot = normalizeContainmentPath(realpathSync(symlinkOpts.containmentRoot));
      if (realDir !== realRoot && !realDir.startsWith(`${realRoot}/`)) return out;
      if (symlinkOpts.visitedRealDirs.has(realDir)) return out;
      symlinkOpts.visitedRealDirs.add(realDir);
    }
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      let isDir = entry.isDirectory();
      let isFile = entry.isFile();
      if (entry.isSymbolicLink() && symlinkOpts) {
        try {
          const lst = lstatSync(full);
          if (!lst.isSymbolicLink()) continue;
          const realTarget = realpathSync(full);
          const realTargetNorm = normalizeContainmentPath(realTarget);
          const realRootNorm = normalizeContainmentPath(realpathSync(symlinkOpts.containmentRoot));
          if (realTargetNorm !== realRootNorm && !realTargetNorm.startsWith(`${realRootNorm}/`)) continue;
          const st = statSync(realTarget);
          isDir = st.isDirectory();
          isFile = st.isFile();
        } catch {
          continue;
        }
      }
      if (isDir) {
        if (!skipDirs.has(entry.name)) walkFiles(full, exts, skipDirs, out, symlinkOpts);
      } else if (isFile && exts.some((ext) => entry.name.endsWith(ext))) {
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
export function scanBackendSecurityGates(
  backendRoot: string,
  opts?: { exclude?: string[] }
): Violation[] {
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
  violations.push(...scanBackendModularMonolithBoundaries(backendRoot, nextId, opts));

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
  })(),
  opts?: { exclude?: string[] }
): Violation[] {
  const violations: Violation[] = [];
  const skip = new Set(["bin", "obj", ".git", "Migrations", "node_modules"]);
  const excludedNeedles = opts?.exclude ?? [];
  const isExcludedModule = (name: string): boolean =>
    excludedNeedles.some((needle) => name.toLowerCase().includes(needle.toLowerCase()));
  const modulesDir = join(backendRoot, "src", "Modules");

  if (existsSync(modulesDir)) {
    const moduleAdj = new Map<string, Set<string>>();
    for (const modEntry of readdirSync(modulesDir, { withFileTypes: true })) {
      if (!modEntry.isDirectory()) continue;
      const modName = modEntry.name;
      if (isExcludedModule(modName)) continue;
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
            if (!isExcludedModule(targetModule)) {
              moduleAdj.get(modName)!.add(targetModule);
            }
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

    // Detect cycles in moduleAdj using Tarjan's SCC so overlapping cycles and arbitrary
    // traversal orders include every participating cycle module in contributingFiles.
    const sortedModules = [...moduleAdj.keys()].sort();
    const indexMap = new Map<string, number>();
    const lowlinkMap = new Map<string, number>();
    const onStack = new Set<string>();
    const tarjanStack: string[] = [];
    const sccs: string[][] = [];
    let currentIndex = 0;

    const strongConnect = (node: string) => {
      indexMap.set(node, currentIndex);
      lowlinkMap.set(node, currentIndex);
      currentIndex++;
      tarjanStack.push(node);
      onStack.add(node);

      const neighbors = [...(moduleAdj.get(node) ?? [])].sort();
      for (const next of neighbors) {
        if (!indexMap.has(next)) {
          strongConnect(next);
          lowlinkMap.set(node, Math.min(lowlinkMap.get(node)!, lowlinkMap.get(next)!));
        } else if (onStack.has(next)) {
          lowlinkMap.set(node, Math.min(lowlinkMap.get(node)!, indexMap.get(next)!));
        }
      }

      if (lowlinkMap.get(node) === indexMap.get(node)) {
        const component: string[] = [];
        while (tarjanStack.length > 0) {
          const w = tarjanStack.pop()!;
          onStack.delete(w);
          component.push(w);
          if (w === node) break;
        }
        if (component.length >= 2) {
          sccs.push(component.sort());
        }
      }
    };

    for (const modName of sortedModules) {
      if (!indexMap.has(modName)) strongConnect(modName);
    }

    const buildWitnessCyclePath = (scc: string[]): string => {
      const sccSet = new Set(scc);
      const start = scc[0];
      const parent = new Map<string, string>();
      const queue: string[] = [];
      for (const nb of [...(moduleAdj.get(start) ?? [])].sort()) {
        if (!sccSet.has(nb)) continue;
        if (nb === start) return `${start} -> ${start}`;
        parent.set(nb, start);
        queue.push(nb);
      }
      while (queue.length > 0) {
        const cur = queue.shift()!;
        for (const nb of [...(moduleAdj.get(cur) ?? [])].sort()) {
          if (!sccSet.has(nb)) continue;
          if (nb === start) {
            const path = [start];
            let trace: string | undefined = cur;
            const tail: string[] = [];
            while (trace && trace !== start) {
              tail.push(trace);
              trace = parent.get(trace);
            }
            path.push(...tail.reverse(), start);
            return path.join(" -> ");
          }
          if (!parent.has(nb)) {
            parent.set(nb, cur);
            queue.push(nb);
          }
        }
      }
      return scc.join(" <-> ");
    };

    for (const scc of sccs.sort((a, b) => a[0].localeCompare(b[0]))) {
      const witnessPath = buildWitnessCyclePath(scc);
      violations.push({
        id: nextId("BE008"),
        severity: "critical",
        module: scc[0],
        rule: "BE-008: Module Dependency Cycle",
        message:
          scc.length === 2
            ? `Circular cross-module project reference cycle detected: ${witnessPath}`
            : `Circular cross-module project reference cycle detected among [${scc.join(", ")}] (e.g., ${witnessPath})`,
        file: join(modulesDir, scc[0]),
        contributingFiles: scc.map((m) => join(modulesDir, m)),
        fix: "Break cross-module references using Core contracts and domain events.",
      });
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
  /\b(?:NEXT_PUBLIC_|VITE_)[A-Z0-9_]*(?:SECRET|PRIVATE_KEY|PASSWORD|DATABASE_URL|WEBHOOK_SECRET|HMAC|CLIENT_SECRET|API_SECRET|JWT_SECRET|SMTP_PASS|AUTH_TOKEN)\b/;

/**
 * Scans SCRIPE-Frontend for permanent bundle, HTML-sink, postMessage, boundary, and modernization gates (`FE-035`..`FE-051`).
 */
export function scanFrontendSecurityGates(
  frontendRoot: string,
  opts?: { modules?: string[]; exclude?: string[]; rules?: readonly string[] }
): Violation[] {
  const violations: Violation[] = [];
  let seq = 0;
  const nextId = (prefix: string) => `${prefix}-SEC-${++seq}`;
  const skip = new Set(["node_modules", ".next", "dist", "coverage", ".git", "__tests__"]);
  const ruleSet = opts?.rules?.length ? new Set(opts.rules) : null;
  const wantFe035 = !ruleSet || ruleSet.has("FE-035");
  const wantFe036 = !ruleSet || ruleSet.has("FE-036");

  if (wantFe035 || wantFe036) {
    // Inspect the browser build configuration separately from the Node host.
    for (const name of ["vite.config.ts", "vite.config.mts", "vite.config.js", "vite.config.mjs"]) {
      const file = join(frontendRoot, name);
      if (!wantFe035 || !existsSync(file) || !isPathWithinFrontendRoot(file, frontendRoot)) continue;
      const source = stripTsComments(readFileSync(file, "utf-8"));
      const publicSecret = SECRET_PUBLIC_ENV_RE.test(source);
      const environment = /["']process\.env["']\s*:\s*(?:JSON\.stringify\(\s*)?([\w$]+)/.exec(source)?.[1];
      const exposesAlias = environment && [...source.matchAll(/\b(?:const|let|var)\s+([\w$]+)\s*=\s*(?:process\.env\b(?!\.)|loadEnv\s*\()/g)]
        .some(([, name]) => name === environment);
      const exposesEnvironment = exposesAlias ||
        /["']process\.env["']\s*:\s*(?:JSON\.stringify\(\s*)?(?:process\.env\b|loadEnv\()|\.\.\.process\.env\b|\benvPrefix\s*:\s*(?:["'](?:SCRIPE_|)["']|\[[^\]]*["'](?:SCRIPE_|)["'][^\]]*\])/.test(source);
      if (publicSecret || exposesEnvironment || /\bsourcemap\s*:\s*(?:true\b|["'](?:hidden|inline)["'])/.test(source)) {
        violations.push({
          id: nextId("FE035"), severity: "critical", module: "SecurityGates",
          rule: "FE-035: Client Bundle Secret & Raw HTML Guard",
          message: "Vite config enables production source maps or exposes sensitive environment data.",
          file, fix: "Keep maps disabled and restrict browser values to approved public variables.",
        });
      }
    }
    const nextConfigPath = join(frontendRoot, "next.config.ts");
    if (wantFe035 && existsSync(nextConfigPath) && isPathWithinFrontendRoot(nextConfigPath, frontendRoot)) {
      const linkedTargets = expandInRootLinkedTargets([nextConfigPath], frontendRoot);
      try {
        const nextCfg = stripTsComments(readFileSync(nextConfigPath, "utf-8"));
        if (/\bproductionBrowserSourceMaps\s*:\s*true\b/.test(nextCfg)) {
          violations.push({
            id: nextId("FE035"),
            severity: "critical",
            module: "SecurityGates",
            rule: "FE-035: Client Bundle Secret & Raw HTML Guard",
            message: "next.config.ts must never enable productionBrowserSourceMaps: true in production.",
            file: nextConfigPath,
            contributingFiles: linkedTargets,
            fix: "Set productionBrowserSourceMaps: false in next.config.ts.",
          });
        }
      } catch (err: unknown) {
        const detail = err instanceof Error ? err.message : String(err);
        violations.push({
          id: nextId("FE035"),
          severity: "critical",
          module: "SecurityGates",
          rule: "FE-035: Client Bundle Secret & Raw HTML Guard",
          message: `Unable to read in-root next.config.ts to verify productionBrowserSourceMaps is disabled (${detail}).`,
          file: nextConfigPath,
          contributingFiles: linkedTargets,
          fix: "Ensure next.config.ts is readable and sets productionBrowserSourceMaps: false.",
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
        !raw.includes("NEXT_PUBLIC_") && !raw.includes("VITE_") &&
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
      if (wantFe035 && (rawLower.includes("<iframe") || rawLower.includes("sandbox"))) {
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
      if (wantFe036 && /\baddEventListener\s*\(\s*["']message["']/.test(stripped)) {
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

        if (wantFe035) {
          const secretEnvMatch = line.match(SECRET_PUBLIC_ENV_RE);
          if (secretEnvMatch) {
            violations.push({
              id: nextId("FE035"),
              severity: "critical",
              module: "SecurityGates",
              rule: "FE-035: Client Bundle Secret & Raw HTML Guard",
              message: `Secret-named env var '${secretEnvMatch[0]}' must never use a public environment prefix (inlined into browser bundles).`,
              file,
              line: i + 1,
              actual: secretEnvMatch[0],
              fix: "Move server secrets to unprefixed server-only environment variables.",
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
        }

        if (wantFe036 && /\.postMessage\s*\([^)]*,\s*["']\*["']\s*\)/.test(line)) {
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
  }

  if (!ruleSet || ruleSet.has("FE-038")) {
    violations.push(...scanFrontendDataExchangeGates(frontendRoot, opts, nextId));
  }
  if (!ruleSet || ruleSet.has("FE-039") || ruleSet.has("FE-040") || ruleSet.has("FE-041")) {
    violations.push(...scanFrontendCoreBoundaryGates(frontendRoot, opts, nextId));
  }
  if (
    !ruleSet ||
    ["FE-042", "FE-043", "FE-044", "FE-045", "FE-046", "FE-047", "FE-048", "FE-049", "FE-050", "FE-051"].some(
      (r) => ruleSet.has(r)
    )
  ) {
    violations.push(...scanFrontendModernizationGates(frontendRoot, opts, nextId));
  }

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

const JS_REGEX_PRECEDING_WORDS = new Set([
  "return",
  "yield",
  "else",
  "case",
  "await",
  "typeof",
  "void",
  "delete",
  "throw",
  "in",
  "instanceof",
  "of",
  "new",
  "do",
]);

function isRegexLiteralStart(source: string, idx: number): boolean {
  const next = source[idx + 1] ?? "";
  if (next === "/" || next === "*" || !next || next === "\n" || next === "\r") {
    return false;
  }
  let k = idx - 1;
  while (k >= 0 && /[ \t\r\n]/.test(source[k])) k--;
  if (k < 0) return true;
  const prev = source[k];
  if (prev === "+" && k > 0 && source[k - 1] === "+") return false;
  if (prev === "-" && k > 0 && source[k - 1] === "-") return false;
  if (prev === "!") {
    let bangIdx = k;
    while (bangIdx > 0 && source[bangIdx - 1] === "!") bangIdx--;
    let beforeBangIdx = bangIdx - 1;
    while (beforeBangIdx >= 0 && /[ \t\r\n]/.test(source[beforeBangIdx])) beforeBangIdx--;
    if (beforeBangIdx >= 0) {
      const bb = source[beforeBangIdx];
      if (/[A-Za-z0-9_$]/.test(bb)) {
        let wordStart = beforeBangIdx;
        while (wordStart > 0 && /[A-Za-z0-9_$]/.test(source[wordStart - 1])) wordStart--;
        const word = source.slice(wordStart, beforeBangIdx + 1);
        // Postfix non-null assertion `value! / 2` follows an operand identifier, never a prefix keyword
        if (!JS_REGEX_PRECEDING_WORDS.has(word)) return false;
      } else if (")]}\"'`".includes(bb)) {
        return false;
      }
    }
    return true;
  }
  if ("([,{:?&|=;~+-*%^<>".includes(prev)) return true;
  if (/[A-Za-z0-9_$]/.test(prev)) {
    let wordStart = k;
    while (wordStart > 0 && /[A-Za-z0-9_$]/.test(source[wordStart - 1])) wordStart--;
    const word = source.slice(wordStart, k + 1);
    return JS_REGEX_PRECEDING_WORDS.has(word);
  }
  return false;
}

function advancePastRegexLiteral(source: string, startIdx: number): number {
  let i = startIdx + 1;
  let inCharClass = false;
  while (i < source.length) {
    const ch = source[i];
    if (ch === "\\") {
      if (i + 1 >= source.length || source[i + 1] === "\n" || source[i + 1] === "\r") {
        return startIdx + 1;
      }
      i += 2;
      continue;
    }
    if (ch === "\n" || ch === "\r") {
      return startIdx + 1;
    }
    if (inCharClass) {
      if (ch === "]") inCharClass = false;
      i++;
      continue;
    }
    if (ch === "[") {
      inCharClass = true;
      i++;
      continue;
    }
    if (ch === "/") {
      i++;
      while (i < source.length && /[a-z]/i.test(source[i])) i++;
      return i;
    }
    i++;
  }
  return startIdx + 1;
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
    } else if (ch === "/" && braceDepth > 0 && isRegexLiteralStart(source, i)) {
      i = advancePastRegexLiteral(source, i);
      continue;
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

function extractTopLevelJsxAttributes(
  tagText: string
): Array<{ name: string; value: string }> {
  const attrs: Array<{ name: string; value: string }> = [];
  const firstSpace = tagText.search(/\s/);
  if (firstSpace < 0) return attrs;
  const end = tagText.endsWith("/>") ? tagText.length - 2 : tagText.length - 1;
  let i = firstSpace;

  while (i < end) {
    while (i < end && /\s/.test(tagText[i])) i++;
    if (i >= end) break;

    if (tagText[i] === "{") {
      // Skip JSX spread attributes `{...props}` cleanly
      let depth = 0;
      while (i < end) {
        const c = tagText[i];
        if (c === "'" || c === '"' || c === "`") {
          i = advancePastStringLiteral(tagText, i);
          continue;
        }
        if (c === "{") depth++;
        else if (c === "}") {
          depth--;
          i++;
          if (depth === 0) break;
          continue;
        }
        i++;
      }
      continue;
    }

    const nameMatch = /^[A-Za-z_:][\w:.-]*/.exec(tagText.slice(i, end));
    if (!nameMatch) {
      i++;
      continue;
    }
    const name = nameMatch[0];
    i += name.length;
    while (i < end && /\s/.test(tagText[i])) i++;

    let value = "";
    if (i < end && tagText[i] === "=") {
      i++;
      while (i < end && /\s/.test(tagText[i])) i++;
      const ch = tagText[i];
      if (ch === '"' || ch === "'" || ch === "`") {
        const strEnd = advancePastStringLiteral(tagText, i);
        value = tagText.slice(i, strEnd);
        i = strEnd;
      } else if (ch === "{") {
        const valStart = i;
        let depth = 0;
        while (i < end) {
          const c = tagText[i];
          if (c === "'" || c === '"' || c === "`") {
            i = advancePastStringLiteral(tagText, i);
            continue;
          }
          if (c === "{") depth++;
          else if (c === "}") {
            depth--;
            if (depth === 0) {
              value = tagText.slice(valStart + 1, i);
              i++;
              break;
            }
          }
          i++;
        }
      } else {
        const start = i;
        while (i < end && !/\s/.test(tagText[i])) i++;
        value = tagText.slice(start, i);
      }
    }

    attrs.push({ name, value });
  }

  return attrs;
}

function collectRealJsxAndExprSlices(
  stripped: string,
  tagMatcher?: (tagName: string) => boolean
): { matches: Array<{ offset: number; tagName: string }>; jsExprSlices: string[] } {
  const matches: Array<{ offset: number; tagName: string }> = [];
  const jsExprSlices: string[] = [];
  const len = stripped.length;
  // Stack entries track JS expressions (with brace depth at entry), JSX opening tags, or JSX children
  type ModeFrame =
    | { kind: "js"; braceDepthAtEntry: number; sliceStart: number }
    | { kind: "tag" }
    | { kind: "jsx" };
  const modeStack: ModeFrame[] = [{ kind: "js", braceDepthAtEntry: 0, sliceStart: 0 }];
  let templateBraces: number[] = [];
  let braceDepth = 0;
  let i = 0;

  const flushJsSlice = (frame: ModeFrame, endIdx: number) => {
    if (frame.kind === "js" && endIdx > frame.sliceStart) {
      jsExprSlices.push(stripped.slice(frame.sliceStart, endIdx));
      frame.sliceStart = endIdx;
    }
  };

  const resetTopJsSliceStart = (pos: number) => {
    const top = modeStack[modeStack.length - 1];
    if (top?.kind === "js") {
      top.sliceStart = pos;
    }
  };

  const isJsxTagStart = (idx: number): boolean => {
    const chNext = stripped[idx + 1] ?? "";
    if (!/[A-Za-z_/>]/.test(chNext)) return false;
    let k = idx - 1;
    while (k >= 0 && /[ \t\r\n]/.test(stripped[k])) k--;
    if (k < 0) return true;
    const prev = stripped[k];
    if ("([,{:?!&|=".includes(prev)) return true;
    if (prev === ">" && k > 0 && stripped[k - 1] === "=") return true; // after `=>`
    if (prev === ";" && modeStack[modeStack.length - 1].kind === "js") return true;
    if (/[A-Za-z0-9_$]/.test(prev)) {
      let wordStart = k;
      while (wordStart > 0 && /[A-Za-z0-9_$]/.test(stripped[wordStart - 1])) wordStart--;
      const word = stripped.slice(wordStart, k + 1);
      return word === "return" || word === "yield" || word === "else" || word === "case" || word === "await";
    }
    return false;
  };

  const enterJsxOpeningTag = (tagIdx: number): number | null => {
    const nameMatch = /^<([A-Za-z_][A-Za-z0-9_.:-]*)/.exec(stripped.slice(tagIdx));
    if (!nameMatch) return null;
    const tagName = nameMatch[1];
    if (!tagMatcher || tagMatcher(tagName)) {
      matches.push({ offset: tagIdx, tagName });
    }
    let cursor = tagIdx + 1 + tagName.length;
    // Skip optional TSX explicit generic type argument list on JSX element (`<Modal<string> ... />`)
    if (stripped[cursor] === "<") {
      let angleDepth = 1;
      cursor++;
      while (cursor < len && angleDepth > 0) {
        const tc = stripped[cursor];
        if (tc === "'" || tc === '"' || tc === "`") {
          cursor = advancePastStringLiteral(stripped, cursor);
          continue;
        }
        if (tc === "<") angleDepth++;
        else if (tc === ">") angleDepth--;
        cursor++;
      }
    }
    modeStack.push({ kind: "tag" });
    return cursor;
  };

  while (i < len) {
    const frame = modeStack[modeStack.length - 1];
    const ch = stripped[i];

    if (frame.kind === "tag") {
      if (ch === "'" || ch === '"') {
        i = advancePastStringLiteral(stripped, i);
        continue;
      }
      if (ch === "{") {
        braceDepth++;
        modeStack.push({ kind: "js", braceDepthAtEntry: braceDepth, sliceStart: i + 1 });
        i++;
        continue;
      }
      if (ch === "/" && stripped[i + 1] === ">") {
        modeStack.pop();
        i += 2;
        resetTopJsSliceStart(i);
        continue;
      }
      if (ch === ">") {
        modeStack[modeStack.length - 1] = { kind: "jsx" };
        i++;
        continue;
      }
      i++;
      continue;
    }

    if (frame.kind === "jsx") {
      if (ch === "{") {
        braceDepth++;
        modeStack.push({ kind: "js", braceDepthAtEntry: braceDepth, sliceStart: i + 1 });
        i++;
        continue;
      }
      if (ch === "<") {
        if (stripped.startsWith("</", i)) {
          const closeGt = stripped.indexOf(">", i + 2);
          i = closeGt >= 0 ? closeGt + 1 : len;
          if (modeStack.length > 1) modeStack.pop();
          resetTopJsSliceStart(i);
          continue;
        }
        if (stripped.startsWith("<>", i)) {
          modeStack.push({ kind: "jsx" });
          i += 2;
          continue;
        }
        if (/[A-Za-z_]/.test(stripped[i + 1] ?? "")) {
          const nextCursor = enterJsxOpeningTag(i);
          if (nextCursor !== null) {
            i = nextCursor;
            continue;
          }
        }
      }
      i++;
      continue;
    }

    // JS / TS expression mode
    if (ch === "}" && templateBraces.length > 0 && braceDepth === templateBraces[templateBraces.length - 1]) {
      flushJsSlice(frame, i);
      templateBraces.pop();
      braceDepth--;
      i++;
      while (i < len) {
        if (stripped[i] === "\\") {
          i += 2;
          continue;
        }
        if (stripped[i] === "$" && stripped[i + 1] === "{") {
          i += 2;
          braceDepth++;
          templateBraces.push(braceDepth);
          break;
        }
        if (stripped[i] === "`") {
          i++;
          break;
        }
        i++;
      }
      frame.sliceStart = i;
      continue;
    }

    if (ch === "'" || ch === '"') {
      flushJsSlice(frame, i);
      i = advancePastStringLiteral(stripped, i);
      frame.sliceStart = i;
      continue;
    }

    if (ch === "/" && isRegexLiteralStart(stripped, i)) {
      flushJsSlice(frame, i);
      i = advancePastRegexLiteral(stripped, i);
      frame.sliceStart = i;
      continue;
    }

    if (ch === "`") {
      flushJsSlice(frame, i);
      i++;
      while (i < len) {
        if (stripped[i] === "\\") {
          i += 2;
          continue;
        }
        if (stripped[i] === "$" && stripped[i + 1] === "{") {
          i += 2;
          braceDepth++;
          templateBraces.push(braceDepth);
          break;
        }
        if (stripped[i] === "`") {
          i++;
          break;
        }
        i++;
      }
      frame.sliceStart = i;
      continue;
    }

    if (ch === "{") {
      braceDepth++;
      i++;
      continue;
    }
    if (ch === "}") {
      if (modeStack.length > 1 && braceDepth === frame.braceDepthAtEntry) {
        flushJsSlice(frame, i);
        modeStack.pop();
        if (braceDepth > 0) braceDepth--;
        i++;
        continue;
      }
      if (braceDepth > 0) braceDepth--;
      i++;
      continue;
    }

    if (ch === "<" && isJsxTagStart(i)) {
      if (stripped.startsWith("<>", i)) {
        flushJsSlice(frame, i);
        modeStack.push({ kind: "jsx" });
        i += 2;
        continue;
      }
      if (!stripped.startsWith("</", i) && /[A-Za-z_]/.test(stripped[i + 1] ?? "")) {
        flushJsSlice(frame, i);
        const nextCursor = enterJsxOpeningTag(i);
        if (nextCursor !== null) {
          i = nextCursor;
          continue;
        }
      }
    }

    i++;
  }

  const finalFrame = modeStack[modeStack.length - 1];
  if (finalFrame) {
    flushJsSlice(finalFrame, len);
  }

  return { matches, jsExprSlices };
}

function collectRealJsxElementMatches(
  stripped: string,
  tagMatcher?: (tagName: string) => boolean
): Array<{ offset: number; tagName: string }> {
  return collectRealJsxAndExprSlices(stripped, tagMatcher).matches;
}

function collectRealJsxIframeOffsets(stripped: string): number[] {
  return collectRealJsxElementMatches(stripped, (tagName) => tagName.toLowerCase() === "iframe").map(
    (m) => m.offset
  );
}

function findUnsafeIframeSandboxes(
  stripped: string
): Array<{ lineNum: number; snippet: string }> {
  const hits: Array<{ lineNum: number; snippet: string }> = [];
  for (const offset of collectRealJsxIframeOffsets(stripped)) {
    const tag = extractJsxOpeningTag(stripped, offset);
    if (!tag) continue;
    const attrs = extractTopLevelJsxAttributes(tag.tagText);
    const sandboxAttr = attrs.find((a) => a.name.toLowerCase() === "sandbox");
    if (sandboxAttr && sandboxAttr.value && hasUnsafeIframeSandboxValue(sandboxAttr.value)) {
      hits.push({
        lineNum: stripped.slice(0, offset).split("\n").length,
        snippet: tag.tagText,
      });
    }
  }

  const setAttrRe = /\.setAttribute\s*\(\s*["']sandbox["']\s*,/gi;
  let m: RegExpExecArray | null;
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
export function normalizeComparisonPath(
  filePath: string,
  rootDir?: string,
  platform: NodeJS.Platform = process.platform
): string {
  const pathApi = platform === "win32" ? win32 : posix;
  const rawAbs = pathApi.isAbsolute(filePath)
    ? pathApi.resolve(filePath)
    : pathApi.resolve(rootDir ?? process.cwd(), filePath);
  const abs = platform === "win32" ? rawAbs.replace(/\\/g, "/") : rawAbs;
  return platform === "win32" || platform === "darwin" ? abs.toLowerCase() : abs;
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
    if (v.rule.startsWith("ARCH-INCOMPLETE:")) return true;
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

function extractTopLevelObjectPropertyExpr(argsText: string, propName: string): string | null {
  let i = 0;
  while (i < argsText.length && /\s/.test(argsText[i])) i++;
  if (argsText[i] !== "{") return null;
  const body = extractBalancedBlock(argsText, i, "{", "}");
  let cursor = 0;
  const skipToComma = () => {
    let bDepth = 0;
    let kDepth = 0;
    let pDepth = 0;
    while (cursor < body.length) {
      const ch = body[cursor];
      if (ch === "'" || ch === '"' || ch === "`") {
        cursor = advancePastStringLiteral(body, cursor);
        continue;
      }
      if (ch === "{") bDepth++;
      else if (ch === "}" && bDepth > 0) bDepth--;
      else if (ch === "[") kDepth++;
      else if (ch === "]" && kDepth > 0) kDepth--;
      else if (ch === "(") pDepth++;
      else if (ch === ")" && pDepth > 0) pDepth--;
      else if (ch === "," && bDepth === 0 && kDepth === 0 && pDepth === 0) break;
      cursor++;
    }
  };

  while (cursor < body.length) {
    while (cursor < body.length && /[\s,]/.test(body[cursor])) cursor++;
    if (cursor >= body.length) break;

    if (body.startsWith("...", cursor)) {
      cursor += 3;
      skipToComma();
      continue;
    }

    const keyMatch = /^(?:async\s+)?(?:(["'])([^"']+)\1|([A-Za-z_$][\w$]*)\b)/.exec(body.slice(cursor));
    if (!keyMatch) {
      skipToComma();
      continue;
    }

    const keyName = keyMatch[2] ?? keyMatch[3];
    const isAsyncMethod = keyMatch[0].startsWith("async");
    cursor += keyMatch[0].length;
    while (cursor < body.length && /\s/.test(body[cursor])) cursor++;

    if (!isAsyncMethod && body[cursor] === ":") {
      cursor++;
      while (cursor < body.length && /\s/.test(body[cursor])) cursor++;
      const valStart = cursor;
      skipToComma();
      if (keyName === propName) {
        return body.slice(valStart, cursor).trim();
      }
      continue;
    }

    if (!isAsyncMethod && (cursor >= body.length || body[cursor] === ",")) {
      if (keyName === propName) return propName;
      continue;
    }

    skipToComma();
  }
  return null;
}

export function scanFrontendCoreBoundaryGates(
  frontendRoot: string,
  opts?: { modules?: string[]; exclude?: string[]; rules?: readonly string[] },
  nextId: (prefix: string) => string = (() => {
    let seq = 0;
    return (prefix: string) => `${prefix}-CORE-${++seq}`;
  })()
): Violation[] {
  const violations: Violation[] = [];
  const srcDir = join(frontendRoot, "src");
  if (!existsSync(srcDir)) return violations;

  const ruleSet = opts?.rules?.length ? new Set(opts.rules) : null;
  const wantFe039 = !ruleSet || ruleSet.has("FE-039");
  const wantFe040 = !ruleSet || ruleSet.has("FE-040");
  const wantFe041 = !ruleSet || ruleSet.has("FE-041");
  if (!wantFe039 && !wantFe040 && !wantFe041) return violations;

  const skip = new Set(["node_modules", ".next", "dist", "build", "coverage", ".git", "__tests__"]);
  const coreDir = join(srcDir, "core");
  const modulesDir = join(srcDir, "modules");
  const targetFiles = [
    ...(existsSync(coreDir) ? walkFiles(coreDir, [".ts", ".tsx"], skip) : []),
    ...(wantFe041 && existsSync(modulesDir) ? walkFiles(modulesDir, [".ts", ".tsx"], skip) : []),
  ].filter((f) => !/\.(?:test|spec)\.tsx?$/.test(f) && !f.endsWith(".d.ts"));

  const staticValueImportRe =
    /(?:^|\n)\s*import\s+(?!type\b)(?:(?:(?!\bimport\b)[^;])*?\bfrom\s+)?["']((?:@modules\/|@\/modules\/)[^"']+)["']/g;
  const unsafeScopeFallbackRe = /(?:\?\?|\|\|)\s*["'`](?:platform|host|default|global)["'`]/i;
  const tenantIdentRe =
    /\b(?:useCurrentTenantId|tenantId|activeTenantId|currentTenantId|tenantScope|effectiveScopeKey|effectiveSecurityScope|securityScopeKey|useEffectiveSecurityScope|resolveSecurityScopeKey|useEffectiveTenantId|useQueryScopeKey|effectiveTenant\w*|authScopeKey|sessionScopeKey|organizationId|orgId|cacheScope|scopeKey|scopeState|tenantSegment|scopeToken|queryContextKey|useEffectiveQueryScope|useModuleQueryScope|useActiveTenantScopeKey)\b/;

  const readInitializerFromEq = (source: string, eqIdx: number, limitOffset: number): { expr: string; end: number } => {
    let cursor = eqIdx + 1;
    const exprStart = cursor;
    let pDepth = 0;
    let bDepth = 0;
    let kDepth = 0;
    while (cursor < limitOffset) {
      const c = source[cursor];
      if (c === "'" || c === '"' || c === "`") {
        cursor = advancePastStringLiteral(source, cursor);
        continue;
      }
      if (c === "(") pDepth++;
      else if (c === ")" && pDepth > 0) pDepth--;
      else if (c === "{") bDepth++;
      else if (c === "}" && bDepth > 0) bDepth--;
      else if (c === "[") kDepth++;
      else if (c === "]" && kDepth > 0) kDepth--;
      else if (pDepth === 0 && bDepth === 0 && kDepth === 0) {
        if (c === ";" || c === ",") break;
        if (c === "\n") {
          const soFar = source.slice(exprStart, cursor).trimEnd();
          if (soFar.length > 0) {
            const endsWithContinuation =
              /(?:[+\-*/%&|^!<>=?:.,]|=>|\?\?|\|\||&&|\b(?:typeof|await|new|as|satisfies))\s*$/.test(soFar);
            const nextToken = source.slice(cursor + 1).replace(/^[ \t]*(?:\r?\n[ \t]*)*/, "");
            const startsWithContinuation =
              /^(?:\?\.|\.\b|[?:,*/%]|\?\?|\|\||&&|=>|\.(?=[A-Za-z_$])|(?:as|satisfies)\b)/.test(nextToken);
            if (!endsWithContinuation && !startsWithContinuation) {
              break;
            }
          }
        }
      }
      cursor++;
    }
    return { expr: source.slice(exprStart, cursor), end: cursor };
  };

  const scanDirectDeclarationsInSpan = (
    source: string,
    spanStart: number,
    spanEnd: number,
    ident: string
  ): { initializers: string[]; shadowed: boolean } => {
    const escaped = ident.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const identWordRe = new RegExp(`\\b${escaped}\\b`);
    const initializers: string[] = [];
    let shadowed = false;
    let i = spanStart;

    while (i < spanEnd) {
      const ch = source[i];
      if (ch === "'" || ch === '"' || ch === "`") {
        i = advancePastStringLiteral(source, i);
        continue;
      }
      if (ch === "{") {
        // Skip child blocks (nested control-flow / sibling functions) so their locals cannot leak out
        const body = extractBalancedBlock(source, i, "{", "}");
        i += 1 + body.length + 1;
        continue;
      }

      const kwMatch = /^(const|let|var)\b/.exec(source.slice(i, spanEnd));
      if (kwMatch && (i === spanStart || !/[A-Za-z0-9_$]/.test(source[i - 1]))) {
        let cursor = i + kwMatch[0].length;
        while (cursor < spanEnd && /[ \t]/.test(source[cursor])) cursor++;

        if (source[cursor] === "{" || source[cursor] === "[") {
          const openPat = source[cursor];
          const closePat = openPat === "{" ? "}" : "]";
          const patBody = extractBalancedBlock(source, cursor, openPat, closePat);
          cursor += 1 + patBody.length + 1;
          while (cursor < spanEnd && /[ \t]/.test(source[cursor])) cursor++;
          // Advance past optional `: TypeAnnotation` on destructuring
          if (source[cursor] === ":") {
            cursor++;
            let tP = 0;
            let tB = 0;
            let tK = 0;
            let tA = 0;
            while (cursor < spanEnd) {
              const tc = source[cursor];
              if (tc === "'" || tc === '"' || tc === "`") {
                cursor = advancePastStringLiteral(source, cursor);
                continue;
              }
              if (tc === "(") tP++;
              else if (tc === ")" && tP > 0) tP--;
              else if (tc === "{") tB++;
              else if (tc === "}" && tB > 0) tB--;
              else if (tc === "[") tK++;
              else if (tc === "]" && tK > 0) tK--;
              else if (tc === "<") tA++;
              else if (tc === ">" && tA > 0) tA--;
              else if (tP === 0 && tB === 0 && tK === 0 && tA === 0 && tc === "=" && source[cursor + 1] !== ">") {
                break;
              }
              cursor++;
            }
          }
          if (source[cursor] === "=" && source[cursor + 1] !== "=" && source[cursor + 1] !== ">") {
            const rhs = readInitializerFromEq(source, cursor, spanEnd);
            if (identWordRe.test(patBody)) {
              if (tenantIdentRe.test(stripQuotedStringLiterals(rhs.expr)) || tenantIdentRe.test(patBody)) {
                initializers.push(rhs.expr);
                shadowed = false;
              } else {
                initializers.length = 0;
                shadowed = true;
              }
            }
            i = rhs.end;
            continue;
          }
          if (identWordRe.test(patBody)) {
            initializers.length = 0;
            shadowed = true;
          }
          i = cursor;
          continue;
        }

        const declHeadRe = /^[A-Za-z_$][\w$]*/.exec(source.slice(cursor, spanEnd));
        if (declHeadRe) {
          const declName = declHeadRe[0];
          cursor += declName.length;
          while (cursor < spanEnd && /[ \t]/.test(source[cursor])) cursor++;
          if (source[cursor] === ":") {
            cursor++;
            let tP = 0;
            let tB = 0;
            let tK = 0;
            let tA = 0;
            while (cursor < spanEnd) {
              const tc = source[cursor];
              if (tc === "'" || tc === '"' || tc === "`") {
                cursor = advancePastStringLiteral(source, cursor);
                continue;
              }
              if (tc === "(") tP++;
              else if (tc === ")" && tP > 0) tP--;
              else if (tc === "{") tB++;
              else if (tc === "}" && tB > 0) tB--;
              else if (tc === "[") tK++;
              else if (tc === "]" && tK > 0) tK--;
              else if (tc === "<") tA++;
              else if (tc === ">" && tA > 0) tA--;
              else if (tP === 0 && tB === 0 && tK === 0 && tA === 0) {
                if (tc === "=" && source[cursor + 1] !== ">" && source[cursor + 1] !== "=") break;
                if (tc === ";" || tc === "\n" || tc === ",") break;
              }
              cursor++;
            }
          }
          if (source[cursor] === "=" && source[cursor + 1] !== "=" && source[cursor + 1] !== ">") {
            const rhs = readInitializerFromEq(source, cursor, spanEnd);
            if (declName === ident) {
              initializers.push(rhs.expr);
              shadowed = true;
            }
            i = rhs.end;
            continue;
          }
          if (declName === ident) {
            initializers.length = 0;
            shadowed = true;
          }
          i = cursor;
          continue;
        }
      }

      i++;
    }

    return { initializers, shadowed };
  };

  const blockShadowsViaParams = (source: string, openBraceIdx: number, ident: string): boolean => {
    const escaped = ident.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const identWordRe = new RegExp(`\\b${escaped}\\b`);
    const prefix = source.slice(Math.max(0, openBraceIdx - 400), openBraceIdx);
    const trimmed = prefix.trimEnd();
    let closeParenIdx = -1;
    if (trimmed.endsWith(")")) {
      closeParenIdx = openBraceIdx - (prefix.length - trimmed.length) - 1;
    } else if (trimmed.endsWith("=>")) {
      const beforeArrow = trimmed.slice(0, -2).trimEnd();
      if (beforeArrow.endsWith(")")) {
        closeParenIdx = openBraceIdx - (prefix.length - beforeArrow.length) - 1;
      } else {
        const bareParamMatch = /\b([A-Za-z_$][\w$]*)$/.exec(beforeArrow);
        return bareParamMatch?.[1] === ident;
      }
    } else {
      // Handle `function foo(queryKey: string[]): ReturnType {`
      const arrowMatch = /\)\s*(?::[^=>{]+)?(?:=>)?\s*$/.exec(prefix);
      if (arrowMatch) {
        closeParenIdx = openBraceIdx - (prefix.length - arrowMatch.index);
      }
    }
    if (closeParenIdx < 0) return false;
    let depth = 0;
    let openParenIdx = closeParenIdx;
    while (openParenIdx >= 0) {
      const c = source[openParenIdx];
      if (c === ")") depth++;
      else if (c === "(") {
        depth--;
        if (depth === 0) break;
      }
      openParenIdx--;
    }
    if (openParenIdx < 0) return false;
    const beforeParen = source.slice(Math.max(0, openParenIdx - 24), openParenIdx).trimEnd();
    if (/\b(?:if|for|while|switch|with|typeof|return)$/.test(beforeParen)) return false;
    const paramText = stripQuotedStringLiterals(source.slice(openParenIdx + 1, closeParenIdx));
    return identWordRe.test(paramText);
  };

  const resolveLexicalInitializers = (source: string, callOffset: number, ident: string): string[] => {
    // Collect open ancestor `{` blocks at callOffset (innermost last)
    const stack: number[] = [];
    let i = 0;
    while (i < callOffset && i < source.length) {
      const ch = source[i];
      if (ch === "'" || ch === '"' || ch === "`") {
        i = advancePastStringLiteral(source, i);
        continue;
      }
      if (ch === "{") stack.push(i);
      else if (ch === "}" && stack.length > 0) stack.pop();
      i++;
    }

    // Climb innermost block -> outermost block -> module top-level
    for (let sIdx = stack.length - 1; sIdx >= 0; sIdx--) {
      const openIdx = stack[sIdx];
      const { initializers, shadowed } = scanDirectDeclarationsInSpan(source, openIdx + 1, callOffset, ident);
      if (initializers.length > 0) {
        return [initializers[initializers.length - 1]];
      }
      if (shadowed || blockShadowsViaParams(source, openIdx, ident)) {
        return [];
      }
    }

    const moduleBefore = scanDirectDeclarationsInSpan(source, 0, callOffset, ident);
    if (moduleBefore.initializers.length > 0) {
      return [moduleBefore.initializers[moduleBefore.initializers.length - 1]];
    }
    if (moduleBefore.shadowed) return [];

    // Hoisted module-level top-level declarations (excludes all function/hook brace bodies)
    const moduleAfter = scanDirectDeclarationsInSpan(source, callOffset, source.length, ident);
    return moduleAfter.initializers.length > 0 ? [moduleAfter.initializers[0]] : [];
  };

  const findIdentUnsafeFallback = (
    source: string,
    callOffset: number,
    ident: string
  ): string | null => {
    const escaped = ident.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    for (const initExpr of resolveLexicalInitializers(source, callOffset, ident)) {
      const hit = initExpr.match(unsafeScopeFallbackRe);
      if (hit) return `${ident} = ... ${hit[0]}`;
    }
    const assignRe = new RegExp(`(?<![.\\w$])${escaped}\\s*(?::\\s*[^=\\n]+)?=(?![=>])([^\\n;]+)`, "g");
    let am: RegExpExecArray | null;
    while ((am = assignRe.exec(source.slice(0, callOffset))) !== null) {
      const hit = am[1].match(unsafeScopeFallbackRe);
      if (hit) return `${ident} = ... ${hit[0]}`;
    }
    return null;
  };

  for (const file of targetFiles) {
    const rel = toNormalizedRelPath(srcDir, file);
    if (!shouldIncludeFrontendFile(rel, opts)) continue;

    const isCoreFile = rel.startsWith("core/");
    const inFe039Scope = wantFe039 && isCoreFile && !FE039_ALLOWED_CORE_MODULE_REFS.has(rel);
    const inFe040Scope = wantFe040 && rel.startsWith("core/ui/");
    const inFe041Scope =
      wantFe041 &&
      (rel.startsWith("core/crud/hooks/") ||
        rel.startsWith("core/hooks/") ||
        (rel.startsWith("modules/") && !rel.startsWith("modules/shared/auth/")));
    if (!inFe039Scope && !inFe040Scope && !inFe041Scope) continue;

    const raw = readFileSync(file, "utf-8");
    const stripped = stripTsComments(raw);
    const strippedImports = stripTemplateLiteralsPreserveLines(stripped);
    const strippedLines = stripped.split(/\r?\n/);
    const rawLines = raw.split(/\r?\n/);

    // FE-039: Core -> Module static runtime import guard
    if (inFe039Scope) {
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
    if (inFe040Scope) {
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
    if (inFe041Scope) {
      const moduleLabel = rel.startsWith("core/crud/hooks/")
        ? "CoreCRUD"
        : rel.startsWith("core/hooks/")
          ? "CoreHooks"
          : deriveModuleLabel(rel);

      for (const call of findUseQueryCalls(stripped)) {
        const argsText = call.argsText;
        const extractedKeyExpr = extractTopLevelObjectPropertyExpr(argsText, "queryKey");
        const fallbackPropMatch =
          extractedKeyExpr !== null
            ? null
            : /(?:(?:\bqueryKey|(["'])queryKey\1)\s*:\s*|\bqueryKey(?=\s*(?:,|\}|$)))/.exec(argsText);
        let keyScoped = false;
        let unsafeFallbackDetail: string | null = null;

        if (extractedKeyExpr !== null || fallbackPropMatch) {
          let keyExpr: string;
          if (extractedKeyExpr !== null) {
            keyExpr = extractedKeyExpr;
          } else if (fallbackPropMatch![0].includes(":")) {
            const kStart = fallbackPropMatch!.index + fallbackPropMatch![0].length;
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

          const unsafeInline = keyExpr.match(unsafeScopeFallbackRe);
          if (unsafeInline) {
            unsafeFallbackDetail = unsafeInline[0];
          } else {
            const identMatches = Array.from(
              new Set(stripQuotedStringLiterals(keyExpr).match(/\b[A-Za-z_$][\w$]*\b/g) ?? [])
            );
            for (const ident of identMatches) {
              const hit = findIdentUnsafeFallback(stripped, call.index, ident);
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
                const scopedInits = resolveLexicalInitializers(stripped, call.index, ident);
                if (
                  scopedInits.some((init) => tenantIdentRe.test(stripQuotedStringLiterals(init)))
                ) {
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
        const localFetchBound = hasLocalFetchBinding(codeStripped);
        RAW_FETCH_CALL_RE.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = RAW_FETCH_CALL_RE.exec(codeStripped)) !== null) {
          if (!isGlobalFetchCall(codeStripped, m, localFetchBound)) continue;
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
  frontendRoot: string,
  srcDir: string,
  nextId: (prefix: string) => string
): Violation[] {
  const violations: Violation[] = [];
  const globalsPath = join(srcDir, "shell", "globals.css");
  if (!existsSync(globalsPath) || !isPathWithinFrontendRoot(globalsPath, frontendRoot)) {
    return violations;
  }
  const linkedTargets = expandInRootLinkedTargets([globalsPath], frontendRoot);
  let raw: string;
  try {
    raw = readFileSync(globalsPath, "utf-8");
  } catch (err: unknown) {
    const detail = err instanceof Error ? err.message : String(err);
    violations.push({
      id: nextId("FE042"),
      severity: "warning",
      module: "Styling",
      rule: "FE-042: Mount-Time Write & Global Opacity-0 Stagger Guard",
      message: `Unable to read in-root shell/globals.css to verify stagger safety (${detail}).`,
      file: globalsPath,
      contributingFiles: linkedTargets,
      expected: "Readable shell/globals.css without global moderate/high opacity-0 stagger cascades",
      fix: "Ensure shell/globals.css is readable and contains no global moderate/high stagger cascades.",
    });
    return violations;
  }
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
          contributingFiles: linkedTargets,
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
    const callArgsStart = openIdx + 1;
    let firstComma = -1;
    let pDepth = 0;
    let bDepth = 0;
    let kDepth = 0;
    for (let i = 0; i < callArgs.length; i++) {
      const ch = callArgs[i];
      if (ch === "'" || ch === '"' || ch === "`") {
        i = advancePastStringLiteral(callArgs, i) - 1;
        continue;
      }
      if (ch === "(") pDepth++;
      else if (ch === ")" && pDepth > 0) pDepth--;
      else if (ch === "{") bDepth++;
      else if (ch === "}" && bDepth > 0) bDepth--;
      else if (ch === "[") kDepth++;
      else if (ch === "]" && kDepth > 0) kDepth--;
      else if (ch === "," && pDepth === 0 && bDepth === 0 && kDepth === 0) {
        firstComma = i;
        break;
      }
    }
    if (firstComma < 0) continue;

    let arg2Start = firstComma + 1;
    while (arg2Start < callArgs.length && /\s/.test(callArgs[arg2Start])) arg2Start++;
    let arg2End = arg2Start;
    pDepth = 0;
    bDepth = 0;
    kDepth = 0;
    while (arg2End < callArgs.length) {
      const ch = callArgs[arg2End];
      if (ch === "'" || ch === '"' || ch === "`") {
        arg2End = advancePastStringLiteral(callArgs, arg2End);
        continue;
      }
      if (ch === "(") pDepth++;
      else if (ch === ")" && pDepth > 0) pDepth--;
      else if (ch === "{") bDepth++;
      else if (ch === "}" && bDepth > 0) bDepth--;
      else if (ch === "[") kDepth++;
      else if (ch === "]" && kDepth > 0) kDepth--;
      else if (ch === "," && pDepth === 0 && bDepth === 0 && kDepth === 0) break;
      arg2End++;
    }
    const listenerExpr = callArgs.slice(arg2Start, arg2End).trimEnd();
    const arrowHead = /^(?:async\s*)?(?:\([^)]*\)(?:\s*:[^=>{]+)?|[A-Za-z_$][\w$]*)\s*=>\s*/.exec(listenerExpr);
    const fnExprHead = /^(?:async\s+)?function(?:\s+[A-Za-z_$][\w$]*)?\s*\([^)]*\)(?:\s*:[^=>{]+)?\s*\{/.exec(listenerExpr);
    if (arrowHead) {
      spans.push([callArgsStart + arg2Start + arrowHead[0].length, callArgsStart + arg2End]);
    } else if (fnExprHead) {
      spans.push([callArgsStart + arg2Start + fnExprHead[0].length - 1, callArgsStart + arg2End]);
    } else {
      const argName = /^([A-Za-z_$][\w$]*)$/.exec(listenerExpr)?.[1];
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
      { re: /\bupdateCurrentAdminSettings\s*\(/g, desc: "updateCurrentAdminSettings(...)" },
      { re: /\bsetActiveWorkflow\s*\(/g, desc: "setActiveWorkflow(...)" },
      {
        re: /\bdispatchEvent\s*\(\s*new\s+CustomEvent\s*\(\s*["']settings-changed["']/g,
        desc: 'dispatchEvent(new CustomEvent("settings-changed", ...))',
      },
    ];
    for (const pat of namedPatterns) {
      pat.re.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = pat.re.exec(argsText)) !== null) {
        if (inDeferredEventCallback(m.index)) continue;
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
    const resolveEnclosingBlockBounds = (offset: number): { start: number; end: number } => {
      const stack: number[] = [];
      let i = 0;
      while (i < offset && i < stripped.length) {
        const ch = stripped[i];
        if (ch === "'" || ch === '"' || ch === "`") {
          i = advancePastStringLiteral(stripped, i);
          continue;
        }
        if (ch === "{") stack.push(i);
        else if (ch === "}" && stack.length > 0) stack.pop();
        i++;
      }
      if (stack.length > 0) {
        const openIdx = stack[stack.length - 1];
        const body = extractBalancedBlock(stripped, openIdx, "{", "}");
        return { start: openIdx + 1, end: openIdx + 1 + body.length };
      }
      return { start: 0, end: stripped.length };
    };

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
          const declOffset = call.index - prefixSlice.length + identMatch.index;
          const block = resolveEnclosingBlockBounds(declOffset);
          const scanStart = Math.max(block.start, call.index);
          let scanEnd = block.end;
          // Stop before any same-scope redeclaration of the same variable name
          const redeclRe = new RegExp(`\\b(?:const|let|var)\\s+${escapedVar}\\b`);
          const afterCallText = stripped.slice(scanStart, scanEnd);
          const rm = redeclRe.exec(afterCallText);
          if (rm) scanEnd = scanStart + rm.index;
          const scopeSlice = stripped.slice(scanStart, scanEnd);

          const varUnifiedRe = new RegExp(
            `(?:\\b${escapedVar}\\s*\\.\\s*isPending\\b|\\b(?:resolveQueryUiState|useQueryUiState|useQueryLoadingState)\\s*\\([^)]*\\b${escapedVar}\\b)`
          );
          if (!varUnifiedRe.test(scopeSlice)) {
            const varLoadingRe = new RegExp(`\\b${escapedVar}\\s*\\.\\s*isLoading\\b`);
            const vm = varLoadingRe.exec(scopeSlice);
            if (vm) {
              hitLineNum = stripped.slice(0, scanStart + vm.index).split("\n").length;
              hitToken = vm[0];
            } else {
              const varDestructRe = new RegExp(
                `\\b(?:const|let|var)\\s*(\\{[^}]*\\bisLoading\\b[^}]*\\})\\s*=\\s*${escapedVar}\\b`
              );
              const dm = varDestructRe.exec(scopeSlice);
              if (dm && !/\bisPending\b/.test(dm[1])) {
                hitLineNum = stripped.slice(0, scanStart + dm.index).split("\n").length;
                hitToken = dm[1];
              }
            }
          }
        } else {
          const block = resolveEnclosingBlockBounds(call.index);
          const scopeSlice = stripped.slice(block.start, block.end);
          const hasUnifiedState = /\b(?:isPending|resolveQueryUiState|useQueryUiState|useQueryLoadingState)\b/.test(scopeSlice);
          const isLoadingRefRe = /(?:\.\s*isLoading\b|\{\s*[^}]*\bisLoading\b[^}]*\})/;
          const lm = isLoadingRefRe.exec(scopeSlice);
          if (!hasUnifiedState && lm !== null) {
            hitLineNum = stripped.slice(0, block.start + lm.index).split("\n").length;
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
    /^shell\/(?:.*\/)?loading\.tsx$/i.test(rel) ||
    /^routes\/.+\.tsx$/.test(rel) ||
    /(?:^|\/)[^/]*Pending\.tsx$/.test(rel) ||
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

function isStaticStatusRoleValue(rawValue: string | undefined): boolean {
  if (!rawValue) return false;
  const trimmed = rawValue.trim();
  if (/^(?:"status"|'status'|`status`)$/.test(trimmed)) return true;
  const braceMatch = /^\{\s*([\s\S]+?)\s*\}$/.exec(trimmed);
  if (!braceMatch) return false;
  return /^(?:"status"|'status'|`status`)$/.test(braceMatch[1].trim());
}

interface ComponentBodySlice {
  bodyStart: number;
  bodyText: string;
  isBlock: boolean;
}

interface LexicalScope {
  helpers: Map<string, ComponentBodySlice>;
  bindings: Map<string, { slice: string; baseOffset: number }>;
  parent: LexicalScope | null;
}

function skipBalancedPair(source: string, idx: number, openChar: string, closeChar: string): number {
  if (source[idx] !== openChar) return idx;
  let depth = 0;
  let i = idx;
  while (i < source.length) {
    const ch = source[i];
    if (ch === "'" || ch === '"' || ch === "`") {
      i = advancePastStringLiteral(source, i);
      continue;
    }
    if (ch === openChar) depth++;
    else if (ch === closeChar) {
      depth--;
      if (depth === 0) return i + 1;
    }
    i++;
  }
  return source.length;
}

function skipWsInSource(source: string, pos: number): number {
  while (pos < source.length && /\s/.test(source[pos])) pos++;
  return pos;
}

function readIdentWordAt(source: string, pos: number): { word: string; next: number } | null {
  if (pos >= source.length || !/[A-Za-z_$]/.test(source[pos])) return null;
  let end = pos + 1;
  while (end < source.length && /[\w$]/.test(source[end])) end++;
  return { word: source.slice(pos, end), next: end };
}

function findFunctionBlockOpenBraceIn(source: string, startIdx: number): number | null {
  let i = skipWsInSource(source, startIdx);
  if (source[i] === "<") i = skipWsInSource(source, skipBalancedPair(source, i, "<", ">"));
  if (source[i] !== "(") return null;
  i = skipBalancedPair(source, i, "(", ")");
  while (i < source.length) {
    i = skipWsInSource(source, i);
    const ch = source[i];
    if (!ch || ch === ";") return null;
    if (ch === "{") return i;
    if (ch === "<") {
      i = skipBalancedPair(source, i, "<", ">");
      continue;
    }
    if (ch === "(") {
      i = skipBalancedPair(source, i, "(", ")");
      continue;
    }
    if (ch === "[") {
      i = skipBalancedPair(source, i, "[", "]");
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      i = advancePastStringLiteral(source, i);
      continue;
    }
    i++;
  }
  return null;
}

function readStatementExpressionEnd(
  source: string,
  exprStart: number,
  options: { stopAtOuterParenComma?: boolean; stopAtUnclosedBrace?: boolean } = {}
): number {
  const outerCloseParen = Boolean(options.stopAtOuterParenComma);
  const stopAtBrace = Boolean(options.stopAtUnclosedBrace);
  let i = exprStart;
  let pDepth = 0;
  let bDepth = 0;
  let kDepth = 0;
  let jsxDepth = 0;
  let sawValue = false;

  const isJsxOpeningHere = (pos: number): boolean => {
    const chNext = source[pos + 1] ?? "";
    if (!/[A-Za-z_/>]/.test(chNext)) return false;
    let k = pos - 1;
    while (k >= exprStart && /[ \t\r\n]/.test(source[k])) k--;
    if (k < exprStart) return true;
    const prev = source[k];
    return "([,{:?!&|=".includes(prev) || (prev === ">" && k > exprStart && source[k - 1] === "=");
  };

  while (i < source.length) {
    const ch = source[i];
    if (ch === "'" || ch === '"' || ch === "`") {
      sawValue = true;
      i = advancePastStringLiteral(source, i);
      continue;
    }
    if (ch === "/" && isRegexLiteralStart(source, i)) {
      sawValue = true;
      i = advancePastRegexLiteral(source, i);
      continue;
    }
    if (ch === "<" && bDepth === 0 && (jsxDepth > 0 || isJsxOpeningHere(i))) {
      sawValue = true;
      if (source[i + 1] === "/") {
        const closeGt = source.indexOf(">", i + 2);
        i = closeGt >= 0 ? closeGt + 1 : source.length;
        if (jsxDepth > 0) jsxDepth--;
        continue;
      }
      if (source[i + 1] === ">") {
        jsxDepth++;
        i += 2;
        continue;
      }
      const tag = extractJsxOpeningTag(source, i);
      if (tag) {
        if (!tag.tagText.endsWith("/>")) {
          jsxDepth++;
        }
        i = tag.endIdx;
        continue;
      }
    }
    if (!/\s/.test(ch)) sawValue = true;
    if (ch === "(") pDepth++;
    else if (ch === ")") {
      if (pDepth === 0 && outerCloseParen) break;
      if (pDepth > 0) pDepth--;
    } else if (ch === "{") bDepth++;
    else if (ch === "}") {
      if (bDepth === 0 && stopAtBrace) break;
      if (bDepth > 0) bDepth--;
    } else if (ch === "[") kDepth++;
    else if (ch === "]" && kDepth > 0) kDepth--;
    else if (pDepth === 0 && bDepth === 0 && kDepth === 0 && jsxDepth === 0) {
      if (ch === ";") break;
      if (outerCloseParen && ch === ",") break;
      if (
        !outerCloseParen &&
        ch === "\n" &&
        sawValue &&
        /^[ \t\r\n]*(?:export|import|const|let|var|function|class|type|interface|enum|return|if|switch|for|while)\b/.test(
          source.slice(i + 1)
        )
      ) {
        break;
      }
    }
    i++;
  }
  return i;
}

function extractArrowOrFnFromRhsIn(
  source: string,
  baseOffset: number,
  exprStart: number,
  outerCloseParen = false
): { slice: ComponentBodySlice; endIdx: number } | null {
  let i = skipWsInSource(source, exprStart);
  const wrapMatch = /^(?:React\s*\.\s*)?(?:memo|forwardRef)\b/.exec(source.slice(i));
  if (wrapMatch) {
    i = skipWsInSource(source, i + wrapMatch[0].length);
    if (source[i] === "<") i = skipWsInSource(source, skipBalancedPair(source, i, "<", ">"));
    if (source[i] === "(") {
      const inner = extractArrowOrFnFromRhsIn(source, baseOffset, i + 1, true);
      if (inner) return { slice: inner.slice, endIdx: skipBalancedPair(source, i, "(", ")") };
      return null;
    }
  }

  const asyncMatch = /^async\b/.exec(source.slice(i));
  if (asyncMatch && !/[\w$]/.test(source[i + 5] ?? "")) {
    i = skipWsInSource(source, i + 5);
  }

  if (source.startsWith("function", i) && !/[\w$]/.test(source[i + 8] ?? "")) {
    let p = skipWsInSource(source, i + 8);
    const maybeName = readIdentWordAt(source, p);
    if (maybeName) p = maybeName.next;
    const braceIdx = findFunctionBlockOpenBraceIn(source, p);
    if (braceIdx !== null) {
      const bodyText = extractBalancedBlock(source, braceIdx, "{", "}");
      return {
        slice: { bodyStart: baseOffset + braceIdx + 1, bodyText, isBlock: true },
        endIdx: braceIdx + bodyText.length + 2,
      };
    }
    return null;
  }

  if (source[i] === "<") i = skipWsInSource(source, skipBalancedPair(source, i, "<", ">"));
  if (source[i] === "(") {
    i = skipBalancedPair(source, i, "(", ")");
  } else {
    const singleParam = readIdentWordAt(source, i);
    if (!singleParam) return null;
    i = singleParam.next;
  }

  while (i < source.length) {
    const ch = source[i];
    if (ch === "'" || ch === '"' || ch === "`") {
      i = advancePastStringLiteral(source, i);
      continue;
    }
    if (ch === "{") {
      i = skipBalancedPair(source, i, "{", "}");
      continue;
    }
    if (ch === "(") {
      i = skipBalancedPair(source, i, "(", ")");
      continue;
    }
    if (ch === "[") {
      i = skipBalancedPair(source, i, "[", "]");
      continue;
    }
    if (ch === "=" && source[i + 1] === ">") {
      i += 2;
      break;
    }
    if (ch === ";" || ch === "\n") return null;
    i++;
  }
  if (i > source.length || source.slice(i - 2, i) !== "=>") return null;
  i = skipWsInSource(source, i);
  if (source[i] === "{") {
    const bodyText = extractBalancedBlock(source, i, "{", "}");
    return {
      slice: { bodyStart: baseOffset + i + 1, bodyText, isBlock: true },
      endIdx: i + bodyText.length + 2,
    };
  }

  const exprBodyStart = i;
  const endIdx = readStatementExpressionEnd(source, exprBodyStart, {
    stopAtOuterParenComma: outerCloseParen,
  });
  return {
    slice: { bodyStart: baseOffset + exprBodyStart, bodyText: source.slice(exprBodyStart, endIdx), isBlock: false },
    endIdx,
  };
}

function findDeclAssignmentEqIdx(source: string, afterDeclIdent: number): number {
  let eqScan = afterDeclIdent;
  while (eqScan < source.length) {
    const ec = source[eqScan];
    if (ec === "'" || ec === '"' || ec === "`") {
      eqScan = advancePastStringLiteral(source, eqScan);
      continue;
    }
    if (ec === "{") {
      eqScan = skipBalancedPair(source, eqScan, "{", "}");
      continue;
    }
    if (ec === "(") {
      eqScan = skipBalancedPair(source, eqScan, "(", ")");
      continue;
    }
    if (ec === "[") {
      eqScan = skipBalancedPair(source, eqScan, "[", "]");
      continue;
    }
    if (ec === "<") {
      eqScan = skipBalancedPair(source, eqScan, "<", ">");
      continue;
    }
    if (ec === ";") break;
    if (ec === "=" && source[eqScan + 1] !== ">") {
      return eqScan;
    }
    eqScan++;
  }
  return -1;
}

function parseTopLevelFunctionOrArrowComponents(stripped: string): {
  primaryKey: string | null;
  components: Map<string, ComponentBodySlice>;
} {
  const components = new Map<string, ComponentBodySlice>();
  let explicitDefaultKey: string | null = null;
  let defaultAliasIdent: string | null = null;
  const namedExports: string[] = [];

  let braceDepth = 0;
  let parenDepth = 0;
  let bracketDepth = 0;
  let i = 0;
  while (i < stripped.length) {
    const ch = stripped[i];
    if (ch === "'" || ch === '"' || ch === "`") {
      i = advancePastStringLiteral(stripped, i);
      continue;
    }
    if (ch === "/" && isRegexLiteralStart(stripped, i)) {
      i = advancePastRegexLiteral(stripped, i);
      continue;
    }
    if (braceDepth === 0 && parenDepth === 0 && bracketDepth === 0 && /[A-Za-z_$]/.test(ch)) {
      const prev = i > 0 ? stripped[i - 1] : "";
      if (!/[\w$]/.test(prev) && prev !== ".") {
        const firstTok = readIdentWordAt(stripped, i)!;
        let cursor = firstTok.next;
        let isExported = false;
        let isDefault = false;
        let keyword = firstTok.word;
        if (keyword === "export") {
          isExported = true;
          cursor = skipWsInSource(stripped, cursor);
          if (stripped[cursor] === "{") {
            const clause = extractBalancedBlock(stripped, cursor, "{", "}");
            const afterClause = skipWsInSource(stripped, cursor + clause.length + 2);
            const nextAfter = readIdentWordAt(stripped, afterClause);
            if (nextAfter?.word !== "from") {
              const asDefaultMatch = /\b([A-Za-z_$][\w$]*)\s+as\s+default\b/.exec(clause);
              if (asDefaultMatch) {
                defaultAliasIdent = asDefaultMatch[1];
              }
            }
            i = afterClause;
            continue;
          }
          const secondTok = readIdentWordAt(stripped, cursor);
          if (secondTok?.word === "default") {
            isDefault = true;
            cursor = skipWsInSource(stripped, secondTok.next);
            const thirdTok = readIdentWordAt(stripped, cursor);
            keyword = thirdTok ? thirdTok.word : "";
            if (!thirdTok || (keyword !== "function" && keyword !== "async")) {
              if (
                stripped[cursor] === "(" ||
                stripped.startsWith("React", cursor) ||
                keyword === "memo" ||
                keyword === "forwardRef"
              ) {
                const arrowRes = extractArrowOrFnFromRhsIn(stripped, 0, cursor);
                if (arrowRes) {
                  components.set("__default__", arrowRes.slice);
                  explicitDefaultKey = "__default__";
                  i = arrowRes.endIdx;
                  continue;
                }
              } else if (
                thirdTok &&
                /^[ \t]*(?:;|$|\r?\n\s*(?:$|export\b|import\b|const\b|let\b|var\b|function\b|async\b|class\b|type\b|interface\b|enum\b))/.test(
                  stripped.slice(thirdTok.next)
                )
              ) {
                defaultAliasIdent = thirdTok.word;
                i = thirdTok.next;
                continue;
              }
            } else {
              cursor = thirdTok.next;
            }
          } else if (secondTok) {
            keyword = secondTok.word;
            cursor = secondTok.next;
          }
        }

        if (keyword === "async") {
          const nextTok = readIdentWordAt(stripped, skipWsInSource(stripped, cursor));
          if (nextTok?.word === "function") {
            keyword = "function";
            cursor = nextTok.next;
          }
        }

        if (keyword === "function") {
          const namePos = skipWsInSource(stripped, cursor);
          const fnNameTok = readIdentWordAt(stripped, namePos);
          const fnName = fnNameTok?.word ?? (isDefault ? "__default__" : null);
          const headerPos = fnNameTok ? fnNameTok.next : namePos;
          const braceIdx = findFunctionBlockOpenBraceIn(stripped, headerPos);
          if (fnName && braceIdx !== null) {
            const bodyText = extractBalancedBlock(stripped, braceIdx, "{", "}");
            components.set(fnName, { bodyStart: braceIdx + 1, bodyText, isBlock: true });
            if (isDefault) explicitDefaultKey = fnName;
            else if (isExported) namedExports.push(fnName);
            i = braceIdx + bodyText.length + 2;
            continue;
          }
        } else if (keyword === "const" || keyword === "let" || keyword === "var") {
          const declName = readIdentWordAt(stripped, skipWsInSource(stripped, cursor));
          if (declName) {
            const eqIdx = findDeclAssignmentEqIdx(stripped, declName.next);
            if (eqIdx >= 0) {
              const compRes = extractArrowOrFnFromRhsIn(stripped, 0, eqIdx + 1);
              if (compRes) {
                components.set(declName.word, compRes.slice);
                if (isExported) namedExports.push(declName.word);
                i = compRes.endIdx;
                continue;
              }
            }
          }
        }
        i = firstTok.next;
        continue;
      }
    }

    if (ch === "{") braceDepth++;
    else if (ch === "}" && braceDepth > 0) braceDepth--;
    else if (ch === "(") parenDepth++;
    else if (ch === ")" && parenDepth > 0) parenDepth--;
    else if (ch === "[") bracketDepth++;
    else if (ch === "]" && bracketDepth > 0) bracketDepth--;
    i++;
  }

  let primaryKey = explicitDefaultKey;
  if (!primaryKey && defaultAliasIdent && components.has(defaultAliasIdent)) {
    primaryKey = defaultAliasIdent;
  }
  if (!primaryKey) {
    primaryKey =
      namedExports.find((n) => /Skeleton|Loading/i.test(n) && components.has(n)) ??
      namedExports.find((n) => /^[A-Z]/.test(n) && components.has(n)) ??
      (components.size === 1 ? [...components.keys()][0] : null);
  }
  return { primaryKey, components };
}

function collectComponentReturnedJsx(
  stripped: string,
  primaryKey: string,
  topComponents: Map<string, ComponentBodySlice>
): {
  rootOffset: number | null;
  rootIsFragment: boolean;
  elements: Array<{ offset: number; tagName: string }>;
} {
  const analyzeComponentBody = (
    comp: ComponentBodySlice
  ): {
    localHelpers: Map<string, ComponentBodySlice>;
    localBindings: Map<string, { slice: string; baseOffset: number }>;
    returnSlices: Array<{ slice: string; baseOffset: number }>;
  } => {
    const localHelpers = new Map<string, ComponentBodySlice>();
    const localBindings = new Map<string, { slice: string; baseOffset: number }>();
    if (!comp.isBlock) {
      return {
        localHelpers,
        localBindings,
        returnSlices: [{ slice: comp.bodyText, baseOffset: comp.bodyStart }],
      };
    }

    const text = comp.bodyText;
    const returnSlices: Array<{ slice: string; baseOffset: number }> = [];
    let j = 0;
    while (j < text.length) {
      const ch = text[j];
      if (ch === "'" || ch === '"' || ch === "`") {
        j = advancePastStringLiteral(text, j);
        continue;
      }
      if (ch === "/" && isRegexLiteralStart(text, j)) {
        j = advancePastRegexLiteral(text, j);
        continue;
      }
      if (/[A-Za-z_$]/.test(ch)) {
        const prev = j > 0 ? text[j - 1] : "";
        if (!/[\w$]/.test(prev) && prev !== ".") {
          const tok = readIdentWordAt(text, j)!;
          const word = tok.word;
          let cursor = tok.next;

          if (word === "async") {
            const nextTok = readIdentWordAt(text, skipWsInSource(text, cursor));
            if (nextTok?.word === "function") {
              const fnNameTok = readIdentWordAt(text, skipWsInSource(text, nextTok.next));
              const headerPos = fnNameTok ? fnNameTok.next : skipWsInSource(text, nextTok.next);
              const braceIdx = findFunctionBlockOpenBraceIn(text, headerPos);
              if (braceIdx !== null) {
                const bodyText = extractBalancedBlock(text, braceIdx, "{", "}");
                if (fnNameTok) {
                  localHelpers.set(fnNameTok.word, {
                    bodyStart: comp.bodyStart + braceIdx + 1,
                    bodyText,
                    isBlock: true,
                  });
                }
                j = braceIdx + bodyText.length + 2;
                continue;
              }
            }
          }

          if (word === "function") {
            const fnNameTok = readIdentWordAt(text, skipWsInSource(text, cursor));
            const headerPos = fnNameTok ? fnNameTok.next : skipWsInSource(text, cursor);
            const braceIdx = findFunctionBlockOpenBraceIn(text, headerPos);
            if (braceIdx !== null) {
              const bodyText = extractBalancedBlock(text, braceIdx, "{", "}");
              if (fnNameTok) {
                localHelpers.set(fnNameTok.word, {
                  bodyStart: comp.bodyStart + braceIdx + 1,
                  bodyText,
                  isBlock: true,
                });
              }
              j = braceIdx + bodyText.length + 2;
              continue;
            }
          }

          if (word === "const" || word === "let" || word === "var") {
            const declName = readIdentWordAt(text, skipWsInSource(text, cursor));
            if (declName) {
              const eqIdx = findDeclAssignmentEqIdx(text, declName.next);
              if (eqIdx >= 0) {
                const compRes = extractArrowOrFnFromRhsIn(text, comp.bodyStart, eqIdx + 1);
                if (compRes) {
                  localHelpers.set(declName.word, compRes.slice);
                  j = compRes.endIdx;
                  continue;
                }
                const rhsStart = skipWsInSource(text, eqIdx + 1);
                const rhsEnd = readStatementExpressionEnd(text, rhsStart, { stopAtUnclosedBrace: true });
                const rhsSlice = text.slice(rhsStart, rhsEnd);
                if (rhsSlice.includes("<") || /[A-Za-z_$]/.test(rhsSlice)) {
                  localBindings.set(declName.word, {
                    slice: rhsSlice,
                    baseOffset: comp.bodyStart + rhsStart,
                  });
                }
                j = rhsEnd;
                continue;
              }
            }
          }

          if (word === "return") {
            const exprStart = skipWsInSource(text, cursor);
            if (text[exprStart] === ":") {
              j = cursor;
              continue;
            }
            const exprEnd = readStatementExpressionEnd(text, exprStart, { stopAtUnclosedBrace: true });
            returnSlices.push({
              slice: text.slice(exprStart, exprEnd),
              baseOffset: comp.bodyStart + exprStart,
            });
            j = exprEnd;
            continue;
          }
          j = cursor;
          continue;
        }
      }
      // Skip non-return inline arrow callback bodies cleanly so uncalled arrows don't leak
      if (ch === "=" && text[j + 1] === ">") {
        const afterArrow = skipWsInSource(text, j + 2);
        if (text[afterArrow] === "{") {
          j = skipBalancedPair(text, afterArrow, "{", "}");
          continue;
        }
      }
      j++;
    }
    return { localHelpers, localBindings, returnSlices };
  };

  const topScope: LexicalScope = {
    helpers: topComponents,
    bindings: new Map(),
    parent: null,
  };

  const resolveHelperInScope = (
    name: string,
    scope: LexicalScope | null
  ): { slice: ComponentBodySlice; scope: LexicalScope } | null => {
    let cur = scope;
    while (cur) {
      const found = cur.helpers.get(name);
      if (found) return { slice: found, scope: cur };
      cur = cur.parent;
    }
    return null;
  };

  const resolveBindingInScope = (
    name: string,
    scope: LexicalScope | null
  ): { slice: string; baseOffset: number; scope: LexicalScope } | null => {
    let cur = scope;
    while (cur) {
      const found = cur.bindings.get(name);
      if (found) return { ...found, scope: cur };
      cur = cur.parent;
    }
    return null;
  };

  const primarySlice = topComponents.get(primaryKey);
  if (!primarySlice) return { rootOffset: null, rootIsFragment: false, elements: [] };

  const visitedHelpers = new Set<ComponentBodySlice>([primarySlice]);
  const visitedBindings = new Set<string>();
  const queue: Array<{ key: string; slice: ComponentBodySlice; parentScope: LexicalScope }> = [
    { key: primaryKey, slice: primarySlice, parentScope: topScope },
  ];
  const elements: Array<{ offset: number; tagName: string }> = [];
  let rootOffset: number | null = null;
  let rootIsFragment = false;

  const visitSliceAndRefs = (
    sliceText: string,
    baseOffset: number,
    scope: LexicalScope,
    isPrimaryReturn: boolean
  ) => {
    if (isPrimaryReturn && rootOffset === null) {
      const fragMatch = /^[\s(]*(<>|<(?:React\s*\.\s*)?Fragment(?=\s|>|\/>))/.exec(sliceText);
      if (fragMatch) {
        rootOffset = baseOffset + sliceText.indexOf(fragMatch[1]);
        rootIsFragment = true;
      }
    }

    const { matches: localMatches, jsExprSlices } = collectRealJsxAndExprSlices(sliceText);
    for (const match of localMatches) {
      const absOffset = baseOffset + match.offset;
      if (isPrimaryReturn && rootOffset === null) {
        rootOffset = absOffset;
      }
      elements.push({ offset: absOffset, tagName: match.tagName });
      if (/^[A-Z]/.test(match.tagName)) {
        const helper = resolveHelperInScope(match.tagName, scope);
        if (helper && !visitedHelpers.has(helper.slice)) {
          visitedHelpers.add(helper.slice);
          queue.push({ key: match.tagName, slice: helper.slice, parentScope: helper.scope });
        }
      }
    }

    if (scope.bindings.size > 0 || scope.parent) {
      const identRe = /\b([A-Za-z_$][\w$]*)\b/g;
      for (const exprText of jsExprSlices) {
        let im: RegExpExecArray | null;
        while ((im = identRe.exec(exprText)) !== null) {
          const ident = im[1];
          let p = im.index - 1;
          while (p >= 0 && /\s/.test(exprText[p])) p--;
          // Exclude member property accesses (`data.status`, `data?.status`) while keeping spread (`...status`)
          if (p >= 0 && exprText[p] === "." && exprText[p - 1] !== ".") {
            continue;
          }
          // Exclude object literal property keys (`{ status: value }`) while keeping ternary branches (`c ? status : x`) and shorthand (`{ status }`)
          let q = im.index + ident.length;
          while (q < exprText.length && /\s/.test(exprText[q])) q++;
          if (p >= 0 && (exprText[p] === "{" || exprText[p] === ",") && exprText[q] === ":") {
            continue;
          }
          const binding = resolveBindingInScope(ident, scope);
          if (!binding) continue;
          const bindVisitKey = `${binding.baseOffset}:${ident}`;
          if (visitedBindings.has(bindVisitKey)) continue;
          visitedBindings.add(bindVisitKey);
          visitSliceAndRefs(binding.slice, binding.baseOffset, binding.scope, isPrimaryReturn);
        }
      }
    }
  };

  while (queue.length > 0) {
    const item = queue.shift()!;
    const { localHelpers, localBindings, returnSlices } = analyzeComponentBody(item.slice);
    const compScope: LexicalScope = {
      helpers: localHelpers,
      bindings: localBindings,
      parent: item.parentScope,
    };
    const isPrimary = item.key === primaryKey && item.slice === primarySlice;
    for (const part of returnSlices) {
      visitSliceAndRefs(part.slice, part.baseOffset, compScope, isPrimary);
    }
  }

  return { rootOffset, rootIsFragment, elements };
}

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

    const isLoadingFile = /(?:^|\/)Loading\.tsx$/.test(rel);
    const isSkeletonFile = /Skeleton[^/]*\.tsx$/.test(base);
    if (!isLoadingFile && !isSkeletonFile) continue;

    const raw = readFileSync(file, "utf-8");
    const stripped = stripTsComments(raw);
    const rawLines = raw.split(/\r?\n/);

    const { primaryKey, components } = parseTopLevelFunctionOrArrowComponents(stripped);
    let rootTagOffset: number | null = null;
    let rootIsFragment = false;
    let jsxElements: Array<{ offset: number; tagName: string }> = [];

    if (primaryKey) {
      const scoped = collectComponentReturnedJsx(stripped, primaryKey, components);
      rootTagOffset = scoped.rootOffset;
      rootIsFragment = scoped.rootIsFragment;
      jsxElements = scoped.elements;
    }

    if (rootTagOffset === null) {
      const firstReturnMatch =
        /\breturn\s*(?:\(\s*)?(<(?:[A-Za-z]|>))/.exec(stripped) ??
        /=>\s*(?:\(\s*)?(<(?:[A-Za-z]|>))/.exec(stripped);
      if (!firstReturnMatch) continue;
      rootTagOffset =
        firstReturnMatch.index + firstReturnMatch[0].indexOf(firstReturnMatch[1]);
      rootIsFragment = /^<(?:>|(?:React\.)?Fragment(?=\s|>|\/>))/.test(stripped.slice(rootTagOffset));
      if (!primaryKey) {
        jsxElements = collectRealJsxElementMatches(stripped);
      }
    }

    const rootTag = rootIsFragment ? null : extractJsxOpeningTag(stripped, rootTagOffset);
    const moduleLabel = rel.startsWith("shell/") ? "AppRoutes" : deriveModuleLabel(rel);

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
          expected: "Accessible <LoadingRegion>, <PageSkeleton>, <output>, or role=\"status\" container",
          fix: "Remove aria-hidden from the root wrapper and expose status via <LoadingRegion>, <PageSkeleton>, <output>, or role=\"status\".",
        });
      }
    }

    const hasA11yStatus = jsxElements.some((el) => {
      if (
        el.tagName === "LoadingRegion" ||
        el.tagName === "PageSkeleton" ||
        el.tagName === "ModulesLoadingSkeleton" ||
        el.tagName === "output"
      ) {
        return true;
      }
      const tag = extractJsxOpeningTag(stripped, el.offset);
      if (!tag) return false;
      const roleAttr = extractTopLevelJsxAttributes(tag.tagText).find((a) => a.name === "role");
      return isStaticStatusRoleValue(roleAttr?.value);
    });
    if (!hasA11yStatus) {
      const lineNum = stripped.slice(0, rootTagOffset).split("\n").length;
      if (!hasScopedArchException(raw, "FE-046", lineNum, lineNum)) {
        violations.push({
          id: nextId("FE046"),
          severity: "warning",
          module: moduleLabel,
          rule: "FE-046: Accessible Loading Region & Workspace Boundary Hygiene",
          message: `${rel} lacks an accessible loading status landmark (<LoadingRegion>, <PageSkeleton>, <output>, or role="status").`,
          file,
          line: lineNum,
          actual: (rawLines[lineNum - 1] ?? rel).trim(),
          expected: "<LoadingRegion>, <PageSkeleton>, <output>, or role=\"status\"",
          fix: "Wrap the skeleton view in <LoadingRegion> or <PageSkeleton> (or render <output aria-live=\"polite\"> / role=\"status\" without putting permanent aria-busy=\"true\" on a live-region announcement).",
        });
      }
    }

    if (/^shell\/.*workspace-[^/]+\/Loading\.tsx$/.test(rel) && rootTag) {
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
            expected: "No redundant outer p-6 on workspace-*/Loading.tsx root",
            fix: "Remove outer p-6 from workspace-*/Loading.tsx or delegate directly to <ModulesLoadingSkeleton />.",
          });
        }
      }
    }
  }

  const modulesAppDir = join(srcDir, "shell", "modules");
  if (existsSync(modulesAppDir)) {
    for (const entry of readdirSync(modulesAppDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || !/^workspace-[^/]+$/.test(entry.name)) continue;
      const wsRel = `shell/modules/${entry.name}`;
      if (!shouldIncludeFrontendFile(wsRel, opts)) continue;
      const wsDir = join(modulesAppDir, entry.name);
      const loadingPath = join(wsDir, "Loading.tsx");
      const errorPath = join(wsDir, "Error.tsx");

      if (!existsSync(loadingPath)) {
        violations.push({
          id: nextId("FE046"),
          severity: "warning",
          module: "AppRoutes",
          rule: "FE-046: Accessible Loading Region & Workspace Boundary Hygiene",
          message: `Workspace route group ${entry.name} is missing Loading.tsx boundary.`,
          file: wsDir,
          actual: `${wsRel}/Loading.tsx (missing)`,
          expected: `${wsRel}/Loading.tsx with accessible <ModulesLoadingSkeleton /> or <LoadingRegion>`,
          fix: `Add ${wsRel}/Loading.tsx rendering an accessible workspace skeleton.`,
        });
      }
      if (!existsSync(errorPath) && !existsSync(join(modulesAppDir, "Error.tsx"))) {
        violations.push({
          id: nextId("FE046"),
          severity: "warning",
          module: "AppRoutes",
          rule: "FE-046: Accessible Loading Region & Workspace Boundary Hygiene",
          message: `Workspace route group ${entry.name} is missing Error.tsx boundary.`,
          file: wsDir,
          actual: `${wsRel}/Error.tsx (missing)`,
          expected: `${wsRel}/Error.tsx route error boundary`,
          fix: `Add ${wsRel}/Error.tsx or wire the shared modules/Error.tsx boundary.`,
        });
      }
    }
  }

  return violations;
}

function normalizeContainmentPath(filePath: string): string {
  const forward = process.platform === "win32" ? filePath.replace(/\\/g, "/") : filePath;
  return process.platform === "win32" || process.platform === "darwin"
    ? forward.toLowerCase()
    : forward;
}

function isRealPathWithinRoot(targetPath: string, realRootNorm: string): boolean {
  let cursor = resolve(targetPath);
  while (true) {
    if (existsSync(cursor)) {
      try {
        const realNorm = normalizeContainmentPath(realpathSync(cursor));
        return realNorm === realRootNorm || realNorm.startsWith(`${realRootNorm}/`);
      } catch {
        return false;
      }
    }
    const parent = dirname(cursor);
    if (parent === cursor) return false;
    cursor = parent;
  }
}

function isPathWithinFrontendRoot(candidatePath: string, frontendRoot: string): boolean {
  let realRootNorm: string;
  try {
    realRootNorm = normalizeContainmentPath(realpathSync(frontendRoot));
  } catch {
    return false;
  }
  const normRoot = normalizeContainmentPath(resolve(frontendRoot));
  const normCandidate = normalizeContainmentPath(resolve(candidatePath));
  if (normCandidate !== normRoot && !normCandidate.startsWith(`${normRoot}/`)) {
    return false;
  }
  return isRealPathWithinRoot(candidatePath, realRootNorm);
}

function resolveFrontendSpecifierWithAlias(
  specifier: string,
  fromFile: string,
  frontendRoot: string,
  aliases: Array<{ prefix: string; targetDir: string }>
): { resolved: string; viaAlias: boolean } | null {
  let candidate: string | null = null;
  let viaAlias = false;
  if (specifier.startsWith(".")) {
    candidate = resolve(dirname(fromFile), specifier);
  } else {
    for (const { prefix, targetDir } of aliases) {
      if (specifier.startsWith(prefix)) {
        candidate = resolve(targetDir, specifier.slice(prefix.length));
        viaAlias = true;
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
  return { resolved: candidate.replace(/\\/g, "/"), viaAlias };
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
): { spreads: string[]; entries: Array<{ key: string; valueText: string; compareKey: string }> } {
  const spreads: string[] = [];
  const entries: Array<{ key: string; valueText: string; compareKey: string }> = [];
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
    const rawExpr = objBody.slice(valStart, i).trim();
    const norm = normalizePermissionValue(rawExpr);
    entries.push({ key: keyName, valueText: norm.valueText, compareKey: norm.compareKey });
  }

  return { spreads, entries };
}

function decodeJsStringEscape(source: string, slashIdx: number, quote: string): { char: string; nextIdx: number } {
  const next = source[slashIdx + 1];
  if (next === undefined) return { char: "\\", nextIdx: slashIdx + 1 };
  if (next === "\r" && source[slashIdx + 2] === "\n") return { char: "", nextIdx: slashIdx + 3 };
  if (next === "\n" || next === "\r" || next === "\u2028" || next === "\u2029") {
    return { char: "", nextIdx: slashIdx + 2 };
  }
  switch (next) {
    case "n": return { char: "\n", nextIdx: slashIdx + 2 };
    case "r": return { char: "\r", nextIdx: slashIdx + 2 };
    case "t": return { char: "\t", nextIdx: slashIdx + 2 };
    case "b": return { char: "\b", nextIdx: slashIdx + 2 };
    case "f": return { char: "\f", nextIdx: slashIdx + 2 };
    case "v": return { char: "\v", nextIdx: slashIdx + 2 };
    case "x": {
      const hex = source.slice(slashIdx + 2, slashIdx + 4);
      if (/^[0-9a-fA-F]{2}$/.test(hex)) {
        return { char: String.fromCharCode(parseInt(hex, 16)), nextIdx: slashIdx + 4 };
      }
      return { char: next, nextIdx: slashIdx + 2 };
    }
    case "u": {
      if (source[slashIdx + 2] === "{") {
        const closeBrace = source.indexOf("}", slashIdx + 3);
        if (closeBrace > slashIdx + 3) {
          const hex = source.slice(slashIdx + 3, closeBrace);
          if (/^[0-9a-fA-F]+$/.test(hex)) {
            const cp = parseInt(hex, 16);
            if (cp <= 0x10ffff) {
              return { char: String.fromCodePoint(cp), nextIdx: closeBrace + 1 };
            }
          }
        }
        return { char: next, nextIdx: slashIdx + 2 };
      }
      const hex4 = source.slice(slashIdx + 2, slashIdx + 6);
      if (/^[0-9a-fA-F]{4}$/.test(hex4)) {
        return { char: String.fromCharCode(parseInt(hex4, 16)), nextIdx: slashIdx + 6 };
      }
      return { char: next, nextIdx: slashIdx + 2 };
    }
    case "0":
    case "1":
    case "2":
    case "3":
    case "4":
    case "5":
    case "6":
    case "7": {
      if (next === "0" && !/[0-9]/.test(source[slashIdx + 2] ?? "")) {
        return { char: "\0", nextIdx: slashIdx + 2 };
      }
      if (quote !== "`") {
        const octMatch = /^[0-7]{1,3}/.exec(source.slice(slashIdx + 1, slashIdx + 4));
        if (octMatch) {
          let oct = octMatch[0];
          if (parseInt(oct, 8) > 0xff && oct.length === 3) oct = oct.slice(0, 2);
          return { char: String.fromCharCode(parseInt(oct, 8)), nextIdx: slashIdx + 1 + oct.length };
        }
      }
      return { char: next, nextIdx: slashIdx + 2 };
    }
    default:
      return { char: next, nextIdx: slashIdx + 2 };
  }
}

function normalizePermissionValue(rawExpr: string): { valueText: string; compareKey: string } {
  const trimmedOrig = rawExpr.trim();
  const asConstMatch = /^(['"`][\s\S]*['"`])\s+as\s+const$/.exec(trimmedOrig);
  const candidate = asConstMatch ? asConstMatch[1].trim() : trimmedOrig;
  if (candidate.length >= 2) {
    const q = candidate[0];
    if ((q === '"' || q === "'" || q === "`") && candidate[candidate.length - 1] === q) {
      let idx = 1;
      let out = "";
      let validClosedLiteral = true;
      let hasInterpolation = false;
      while (idx < candidate.length - 1) {
        const ch = candidate[idx];
        if (ch === "\\") {
          if (idx + 1 >= candidate.length - 1) {
            validClosedLiteral = false;
            break;
          }
          const decoded = decodeJsStringEscape(candidate, idx, q);
          out += decoded.char;
          idx = decoded.nextIdx;
          continue;
        }
        if (q === "`" && ch === "$" && candidate[idx + 1] === "{") {
          hasInterpolation = true;
          break;
        }
        if (ch === q) {
          validClosedLiteral = false;
          break;
        }
        out += ch;
        idx++;
      }
      if (validClosedLiteral && !hasInterpolation) {
        return { valueText: out, compareKey: `lit:${out}` };
      }
    }
  }
  const normalizedExpr = trimmedOrig.replace(/\s+/g, " ");
  return { valueText: normalizedExpr, compareKey: `expr:${normalizedExpr}` };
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

interface ParsedTsModuleMeta {
  defs: Map<string, string>;
  exportedDefs: Set<string>;
  imports: Map<string, { spec: string; origName: string }>;
  namedReexports: Map<string, { spec: string; origName: string }>;
  localExports: Map<string, string>;
  starReexports: string[];
}

function parseBracedSpecifierList(
  rawList: string
): Array<{ origName: string; aliasName: string }> {
  const pairs: Array<{ origName: string; aliasName: string }> = [];
  for (const item of rawList.split(",")) {
    const trimmed = item.trim();
    if (!trimmed || /^type\s+/.test(trimmed)) continue;
    const aliasPair = trimmed.split(/\s+as\s+/);
    const origName = aliasPair[0]?.trim();
    const aliasName = (aliasPair[1] ?? aliasPair[0])?.trim();
    if (origName && aliasName) {
      pairs.push({ origName, aliasName });
    }
  }
  return pairs;
}

function parseTsModuleMeta(strippedSource: string): ParsedTsModuleMeta {
  const defs = collectObjectDefsInSource(strippedSource);
  const exportedDefs = new Set<string>();
  const exportConstRe = /\bexport\s+const\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*\{/g;
  let ecMatch: RegExpExecArray | null;
  while ((ecMatch = exportConstRe.exec(strippedSource)) !== null) {
    exportedDefs.add(ecMatch[1]);
  }
  const imports = new Map<string, { spec: string; origName: string }>();
  const namedReexports = new Map<string, { spec: string; origName: string }>();
  const localExports = new Map<string, string>();
  const starReexports: string[] = [];

  const importDeclRe = /\bimport\s+(?!type\b)\{([^}]+)\}\s+from\s+["']([^"']+)["']/g;
  let impMatch: RegExpExecArray | null;
  while ((impMatch = importDeclRe.exec(strippedSource)) !== null) {
    for (const { origName, aliasName } of parseBracedSpecifierList(impMatch[1])) {
      imports.set(aliasName, { spec: impMatch[2], origName });
    }
  }

  const exportBracedRe = /\bexport\s+(?!type\b)\{([^}]+)\}(?:\s+from\s+["']([^"']+)["'])?/g;
  let expMatch: RegExpExecArray | null;
  while ((expMatch = exportBracedRe.exec(strippedSource)) !== null) {
    const fromSpec = expMatch[2];
    for (const { origName, aliasName } of parseBracedSpecifierList(expMatch[1])) {
      if (fromSpec) {
        namedReexports.set(aliasName, { spec: fromSpec, origName });
      } else {
        localExports.set(aliasName, origName);
      }
    }
  }

  const starRe = /\bexport\s+\*\s+from\s+["']([^"']+)["']/g;
  let starMatch: RegExpExecArray | null;
  while ((starMatch = starRe.exec(strippedSource)) !== null) {
    starReexports.push(starMatch[1]);
  }

  return { defs, exportedDefs, imports, namedReexports, localExports, starReexports };
}

function resolveImportToExistingTsFile(
  baseResolved: string,
  frontendRoot: string
): { file: string; fallbackCandidates: string[] } | null {
  const candidates = [
    baseResolved,
    `${baseResolved}.ts`,
    `${baseResolved}.tsx`,
    join(baseResolved, "index.ts").replace(/\\/g, "/"),
    join(baseResolved, "index.tsx").replace(/\\/g, "/"),
  ];
  const fallbackCandidates: string[] = [];
  for (const candidate of candidates) {
    if (!isPathWithinFrontendRoot(candidate, frontendRoot)) continue;
    try {
      if (existsSync(candidate) && statSync(realpathSync(candidate)).isFile()) {
        return { file: candidate, fallbackCandidates };
      }
    } catch {
      // Ignore unreadable or dangling candidate paths
    }
    if (/\.(?:tsx?)$/.test(candidate)) {
      fallbackCandidates.push(candidate);
    }
  }
  return null;
}

function isParentTraversalRelPath(relPath: string): boolean {
  return (
    relPath === ".." ||
    relPath.startsWith("../") ||
    relPath.startsWith("..\\") ||
    isAbsolute(relPath)
  );
}

function expandInRootLinkedTargets(paths: readonly string[], frontendRoot: string): string[] {
  let realRoot: string;
  let realRootNorm: string;
  try {
    realRoot = realpathSync(frontendRoot);
    realRootNorm = normalizeContainmentPath(realRoot);
  } catch {
    return Array.from(new Set(paths));
  }
  const out = new Set<string>();
  const addIfContained = (realTarget: string) => {
    const realTargetNorm = normalizeContainmentPath(realTarget);
    if (realTargetNorm === realRootNorm || realTargetNorm.startsWith(`${realRootNorm}/`)) {
      const relFromRealRoot = relative(realRoot, realTarget);
      if (relFromRealRoot && !isParentTraversalRelPath(relFromRealRoot)) {
        out.add(join(frontendRoot, relFromRealRoot));
      }
    }
  };
  for (const p of paths) {
    out.add(p);
    try {
      if (existsSync(p)) {
        addIfContained(realpathSync(p));
        continue;
      }
      // Reconstruct the target path even when deleted behind an existing in-root symlink directory
      let cursor = resolve(p);
      const tail: string[] = [];
      while (true) {
        const parent = dirname(cursor);
        if (parent === cursor) break;
        tail.unshift(basename(cursor));
        cursor = parent;
        if (existsSync(cursor)) {
          const realAncestor = realpathSync(cursor);
          addIfContained(join(realAncestor, ...tail));
          break;
        }
      }
    } catch {
      // Ignore unreadable link targets
    }
  }
  return Array.from(out);
}

function scanLocaleRegistryAndPermissionCollisions(
  frontendRoot: string,
  srcDir: string,
  opts: { modules?: string[]; exclude?: string[] } | undefined,
  nextId: (prefix: string) => string
): Violation[] {
  const violations: Violation[] = [];
  const aliases = loadFrontendPathAliases(frontendRoot);
  const tsconfigPath = join(frontendRoot, "tsconfig.json");
  const isKnownAliasSpec = (spec: string): boolean =>
    !spec.startsWith(".") &&
    (spec.startsWith("@/") ||
      spec.startsWith("@modules/") ||
      spec.startsWith("@core/") ||
      aliases.some((a) => spec.startsWith(a.prefix)));

  // FE-047(a): Alias-aware eager locale registry completeness
  const registryPath = join(srcDir, "core", "locales", "module-registry.ts");
  const modulesDir = join(srcDir, "modules");
  if (
    existsSync(registryPath) &&
    isPathWithinFrontendRoot(registryPath, frontendRoot) &&
    existsSync(modulesDir) &&
    !opts?.exclude?.some((e) => e.toLowerCase() === "core")
  ) {
    const registryRaw = readFileSync(registryPath, "utf-8");
    const registryStripped = stripTemplateLiteralsPreserveLines(stripTsComments(registryRaw));
    if (!hasScopedArchException(registryRaw, "FE-047")) {
      const registeredLocaleDirs = new Set<string>();
      let registryUsesAlias = false;
      const importSpecRe = /(?:\bfrom\s+|import\s*\(\s*|import\s+)["']([^"']+)["']/g;
      let im: RegExpExecArray | null;
      while ((im = importSpecRe.exec(registryStripped)) !== null) {
        const spec = im[1];
        if (isKnownAliasSpec(spec)) {
          registryUsesAlias = true;
        }
        const res = resolveFrontendSpecifierWithAlias(spec, registryPath, frontendRoot, aliases);
        if (!res) continue;
        if (res.viaAlias) registryUsesAlias = true;
        const cleanResolved = res.resolved.replace(/\.(?:tsx?|js)$/, "");
        const localesMatch = cleanResolved.match(/^(.*\/locales)(?:\/.*)?$/);
        if (localesMatch) {
          registeredLocaleDirs.add(localesMatch[1].toLowerCase());
        } else {
          const localesCandidate = join(cleanResolved, "locales");
          if (existsSync(localesCandidate) && isPathWithinFrontendRoot(localesCandidate, frontendRoot)) {
            registeredLocaleDirs.add(localesCandidate.replace(/\\/g, "/").toLowerCase());
          }
        }
      }

      const skip = new Set(["node_modules", ".next", "dist", "coverage", ".git", "__tests__"]);
      const localeIndexFiles = walkFiles(modulesDir, [".ts"], skip).filter(
        (f) => /(?:^|[\\/])locales[\\/]index\.ts$/.test(f) && isPathWithinFrontendRoot(f, frontendRoot)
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
            contributingFiles: expandInRootLinkedTargets(
              [registryPath, ...(registryUsesAlias ? [tsconfigPath] : [])],
              frontendRoot
            ),
            expected: "Eager or explicitly imported entry in src/core/locales/module-registry.ts",
            fix: `Register ${rel} in src/core/locales/module-registry.ts (resolving via @modules/* tsconfig alias).`,
          });
        }
      }
    }
  }

  // FE-047(b): Static SYSTEM_PERMISSIONS collision guard
  const permPath = join(srcDir, "core", "common", "types", "permissions.ts");
  if (
    existsSync(permPath) &&
    isPathWithinFrontendRoot(permPath, frontendRoot) &&
    !opts?.exclude?.some((e) => e.toLowerCase() === "core")
  ) {
    const permRaw = readFileSync(permPath, "utf-8");
    const permStripped = stripTsComments(permRaw);
    const sysMatch = /\bexport\s+const\s+SYSTEM_PERMISSIONS\b[^=]*=\s*\{/.exec(permStripped);
    if (sysMatch && !hasScopedArchException(permRaw, "FE-047")) {
      const moduleCache = new Map<string, ParsedTsModuleMeta>();
      const getModuleMeta = (filePath: string): ParsedTsModuleMeta | null => {
        if (!isPathWithinFrontendRoot(filePath, frontendRoot)) return null;
        const cacheKey = normalizeComparisonPath(filePath);
        if (moduleCache.has(cacheKey)) return moduleCache.get(cacheKey)!;
        const parsed = parseTsModuleMeta(stripTsComments(readFileSync(filePath, "utf-8")));
        moduleCache.set(cacheKey, parsed);
        return parsed;
      };
      moduleCache.set(normalizeComparisonPath(permPath), parseTsModuleMeta(permStripped));

      const resolveExportedSymbol = (
        filePath: string,
        exportName: string,
        trailFiles: string[],
        viaAlias: boolean,
        visitedPairs: Set<string>
      ): { file: string; exportName: string; body: string; trailFiles: string[]; usedAlias: boolean } | null => {
        const pairKey = `${normalizeComparisonPath(filePath)}::${exportName}`;
        if (visitedPairs.has(pairKey)) return null;
        visitedPairs.add(pairKey);

        const mod = getModuleMeta(filePath);
        if (!mod) return null;
        const nextTrail = [...trailFiles, filePath];

        // Public re-exports / local export clauses take precedence over unexported private locals
        const directReexport = mod.namedReexports.get(exportName);
        if (directReexport) {
          const resolvedSpec = resolveFrontendSpecifierWithAlias(directReexport.spec, filePath, frontendRoot, aliases);
          const nextResolved = resolvedSpec
            ? resolveImportToExistingTsFile(resolvedSpec.resolved, frontendRoot)
            : null;
          if (nextResolved) {
            const target = resolveExportedSymbol(
              nextResolved.file,
              directReexport.origName,
              [...nextTrail, ...nextResolved.fallbackCandidates],
              viaAlias || resolvedSpec!.viaAlias,
              visitedPairs
            );
            if (target) return target;
          }
        }

        if (mod.localExports.has(exportName)) {
          const localIdent = mod.localExports.get(exportName)!;
          if (mod.defs.has(localIdent)) {
            return {
              file: filePath,
              exportName,
              body: mod.defs.get(localIdent)!,
              trailFiles: nextTrail,
              usedAlias: viaAlias,
            };
          }
          const localImp = mod.imports.get(localIdent);
          if (localImp) {
            const resolvedSpec = resolveFrontendSpecifierWithAlias(localImp.spec, filePath, frontendRoot, aliases);
            const nextResolved = resolvedSpec
              ? resolveImportToExistingTsFile(resolvedSpec.resolved, frontendRoot)
              : null;
            if (nextResolved) {
              const target = resolveExportedSymbol(
                nextResolved.file,
                localImp.origName,
                [...nextTrail, ...nextResolved.fallbackCandidates],
                viaAlias || resolvedSpec!.viaAlias,
                visitedPairs
              );
              if (target) return target;
            }
          }
        }

        if (mod.exportedDefs.has(exportName) && mod.defs.has(exportName)) {
          return {
            file: filePath,
            exportName,
            body: mod.defs.get(exportName)!,
            trailFiles: nextTrail,
            usedAlias: viaAlias,
          };
        }

        for (const starSpec of mod.starReexports) {
          const resolvedSpec = resolveFrontendSpecifierWithAlias(starSpec, filePath, frontendRoot, aliases);
          const nextResolved = resolvedSpec
            ? resolveImportToExistingTsFile(resolvedSpec.resolved, frontendRoot)
            : null;
          if (!nextResolved) continue;
          const target = resolveExportedSymbol(
            nextResolved.file,
            exportName,
            [...nextTrail, ...nextResolved.fallbackCandidates],
            viaAlias || resolvedSpec!.viaAlias,
            visitedPairs
          );
          if (target) return target;
        }

        return null;
      };

      const sysBody = extractBalancedBlock(
        permStripped,
        sysMatch.index + sysMatch[0].length - 1,
        "{",
        "}"
      );
      const contributorsByKey = new Map<
        string,
        Array<{ valueText: string; compareKey: string; source: string; sourceFiles: string[]; usesAlias: boolean }>
      >();

      let sawAliasImport = false;
      const inspectObject = (
        body: string,
        sourceName: string,
        currentFile: string,
        viaFiles: string[],
        viaAlias: boolean,
        activeSymbols: Set<string>,
        depth = 0
      ) => {
        if (depth > 8) return;
        const mod = getModuleMeta(currentFile);
        const parsed = parseTopLevelObjectEntries(body);
        for (const spreadIdent of parsed.spreads) {
          if (mod?.defs.has(spreadIdent)) {
            const localKey = `${normalizeComparisonPath(currentFile)}::${spreadIdent}`;
            if (activeSymbols.has(localKey)) continue;
            const nextActive = new Set(activeSymbols);
            nextActive.add(localKey);
            inspectObject(
              mod.defs.get(spreadIdent)!,
              `${sourceName}->${spreadIdent}`,
              currentFile,
              viaFiles,
              viaAlias,
              nextActive,
              depth + 1
            );
          } else if (mod?.imports.has(spreadIdent)) {
            const imp = mod.imports.get(spreadIdent)!;
            if (isKnownAliasSpec(imp.spec)) sawAliasImport = true;
            const resolvedSpec = resolveFrontendSpecifierWithAlias(imp.spec, currentFile, frontendRoot, aliases);
            const resolvedImport = resolvedSpec
              ? resolveImportToExistingTsFile(resolvedSpec.resolved, frontendRoot)
              : null;
            if (!resolvedImport) continue;
            const resolvedSym = resolveExportedSymbol(
              resolvedImport.file,
              imp.origName,
              [...viaFiles, currentFile, ...resolvedImport.fallbackCandidates],
              viaAlias || resolvedSpec!.viaAlias,
              new Set()
            );
            if (!resolvedSym) continue;
            const symKey = `${normalizeComparisonPath(resolvedSym.file)}::${resolvedSym.exportName}`;
            if (activeSymbols.has(symKey)) continue;
            const nextActive = new Set(activeSymbols);
            nextActive.add(symKey);
            inspectObject(
              resolvedSym.body,
              `${basename(resolvedSym.file)}:${resolvedSym.exportName}`,
              resolvedSym.file,
              resolvedSym.trailFiles,
              resolvedSym.usedAlias,
              nextActive,
              depth + 1
            );
          }
        }
        for (const entry of parsed.entries) {
          const list = contributorsByKey.get(entry.key) ?? [];
          list.push({
            valueText: entry.valueText,
            compareKey: entry.compareKey,
            source: sourceName,
            sourceFiles: [...viaFiles, currentFile],
            usesAlias: viaAlias,
          });
          contributorsByKey.set(entry.key, list);
        }
      };

      const initialActive = new Set<string>([`${normalizeComparisonPath(permPath)}::SYSTEM_PERMISSIONS`]);
      inspectObject(sysBody, "SYSTEM_PERMISSIONS", permPath, [], false, initialActive);

      const sysLine = permStripped.slice(0, sysMatch.index).split("\n").length;
      for (const [key, contributors] of contributorsByKey.entries()) {
        const distinctValues = new Set(contributors.map((c) => c.compareKey));
        if (distinctValues.size <= 1) continue;

        const first = contributors[0];
        const firstConflict = contributors.find((c) => c.compareKey !== first.compareKey)!;
        const usesAlias = sawAliasImport || contributors.some((c) => c.usesAlias);
        const contributingFiles = expandInRootLinkedTargets(
          [
            permPath,
            ...contributors.flatMap((c) => c.sourceFiles),
            ...(usesAlias ? [tsconfigPath] : []),
          ],
          frontendRoot
        );
        if (
          opts?.modules?.length &&
          !contributingFiles.some((cf) =>
            shouldIncludeFrontendFile(toNormalizedRelPath(srcDir, cf), opts)
          )
        ) {
          continue;
        }
        violations.push({
          id: nextId("FE047"),
          severity: "critical",
          module: "CorePermissions",
          rule: "FE-047: Eager Locale Registry & Permission Key Integrity",
          message: `SYSTEM_PERMISSIONS key '${key}' collides with conflicting values across ${first.source} ("${first.valueText}") and ${firstConflict.source} ("${firstConflict.valueText}").`,
          file: permPath,
          contributingFiles,
          line: sysLine,
          actual: `${key}: "${firstConflict.valueText}" (overwrites "${first.valueText}" from ${first.source})`,
          expected: "Unique permission keys (or identical aliased values) across spreads merged into SYSTEM_PERMISSIONS",
          fix: "Namespace permission constant keys cleanly by module/resource before spreading into SYSTEM_PERMISSIONS.",
        });
      }
    }
  }

  return violations;
}

const FE050_LABEL_RE =
  /(?:\b(?:open|view|show|switch|launch|edit)\s+(?:in|to|as)\s+(?:a\s+)?(?:side[\s_-]*sheet|split[\s_-]*view|full[\s_-]*page|expanded[\s_-]*row|slide[\s_-]*over|drawer|dialog|modal)\b|(?:فتح|عرض|تحرير|تشغيل)\s+في\s+(?:لوحة\s+جانبية|عرض\s+منقسم|صفحة\s+كاملة|صف\s+موسع)|تبديل\s+إلى\s+(?:لوحة\s+جانبية|عرض\s+منقسم|صفحة\s+كاملة|صف\s+موسع))/gi;

const FE050_ID_RE =
  /(?:\b(?:id|key|actionId|value)\s*:\s*["'`](?:open|switch)[-_]?(?:in[-_]?)?(?:side[-_]?sheet|split[-_]?view|full[-_]?page|expanded[-_]?row|drawer|dialog|modal)["'`]|\bkind\s*:\s*["'`]presentation[-_]?mode["'`]|\bisPresentationMode\s*:\s*true\b)/gi;

function isTailwindSourceEscapingSrc(
  appDir: string,
  srcDir: string,
  declaredSource: string
): boolean {
  const resolvedTarget = resolve(appDir, declaredSource);
  const relToSrc = relative(srcDir, resolvedTarget);
  if (isParentTraversalRelPath(relToSrc)) return true;
  if (existsSync(resolvedTarget) && !isPathWithinFrontendRoot(resolvedTarget, srcDir)) return true;
  return false;
}

function scanTailwindSourceScopeAcrossCss(
  frontendRoot: string,
  srcDir: string,
  skip: Set<string>,
  opts: { modules?: string[]; exclude?: string[] } | undefined,
  nextId: (prefix: string) => string
): Violation[] {
  const violations: Violation[] = [];
  const cssFiles = walkFiles(srcDir, [".css"], skip, [], {
    containmentRoot: frontendRoot,
    visitedRealDirs: new Set<string>(),
  });
  const twImportRe = /@import\s+(?:url\(\s*)?(['"])tailwindcss\1\s*\)?([^;]*);/gi;
  const twSourceDirectiveRe = /@source\s+(?!not\b)(?:url\(\s*)?(['"])([^'"]+)\1\s*\)?[^;]*;/gi;

  for (const cssPath of cssFiles) {
    if (!existsSync(cssPath) || !isPathWithinFrontendRoot(cssPath, frontendRoot)) {
      continue;
    }
    const rel = toNormalizedRelPath(srcDir, cssPath);
    if (!shouldIncludeFrontendFile(rel, opts)) continue;

    const linkedTargets = expandInRootLinkedTargets([cssPath], frontendRoot);
    let raw: string;
    try {
      raw = readFileSync(cssPath, "utf-8");
    } catch (err: unknown) {
      const detail = err instanceof Error ? err.message : String(err);
      violations.push({
        id: nextId("FE048"),
        severity: "critical",
        module: "Styling",
        rule: "FE-048: Tailwind v4 Source Scope Guard",
        message: `Unable to read in-root ${rel} to verify Tailwind v4 source(...) scope (${detail}).`,
        file: cssPath,
        contributingFiles: linkedTargets,
        expected: '@import "tailwindcss" source("../");',
        fix: `Ensure src/${rel} is readable and scopes Tailwind v4 with source(...) restricted inside src/.`,
      });
      continue;
    }

    const rawLines = raw.split(/\r?\n/);
    const stripped = raw.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
    const cssDir = dirname(cssPath);
    twImportRe.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = twImportRe.exec(stripped)) !== null) {
      const lineNum = stripped.slice(0, m.index).split("\n").length;
      if (hasScopedArchException(raw, "FE-048", lineNum, lineNum)) continue;
      const modifiers = m[2] ?? "";
      if (/\bsource\(\s*none\s*\)/.test(modifiers)) continue;
      const srcMatch = /\bsource\(\s*(['"])([^'"]+)\1\s*\)/.exec(modifiers);
      if (!srcMatch) {
        violations.push({
          id: nextId("FE048"),
          severity: "critical",
          module: "Styling",
          rule: "FE-048: Tailwind v4 Source Scope Guard",
          message: `Unscoped @import "tailwindcss"; in ${rel} allows Tailwind v4 to scan repo-root markdown/docs into broken CSS utilities.`,
          file: cssPath,
          line: lineNum,
          contributingFiles: linkedTargets,
          actual: (rawLines[lineNum - 1] ?? m[0]).trim(),
          expected: '@import "tailwindcss" source("../");',
          fix: 'Add source("../") (or source(none) with explicit @source inside src/) to @import "tailwindcss".',
        });
        continue;
      }

      const declaredSource = srcMatch[2].trim();
      if (isTailwindSourceEscapingSrc(cssDir, srcDir, declaredSource)) {
        violations.push({
          id: nextId("FE048"),
          severity: "critical",
          module: "Styling",
          rule: "FE-048: Tailwind v4 Source Scope Guard",
          message: `Tailwind v4 source("${declaredSource}") in ${rel} escapes src/ and can parse markdown/docs into broken CSS.`,
          file: cssPath,
          line: lineNum,
          contributingFiles: linkedTargets,
          actual: (rawLines[lineNum - 1] ?? m[0]).trim(),
          expected: '@import "tailwindcss" source("../"); (or a narrower path inside src/)',
          fix: 'Restrict source("...") to a path strictly inside src/.',
        });
      }
    }

    // Also block standalone @source "..." directives that widen content scanning outside src/
    twSourceDirectiveRe.lastIndex = 0;
    let sm: RegExpExecArray | null;
    while ((sm = twSourceDirectiveRe.exec(stripped)) !== null) {
      const lineNum = stripped.slice(0, sm.index).split("\n").length;
      if (hasScopedArchException(raw, "FE-048", lineNum, lineNum)) continue;
      const declaredSource = sm[2].trim();
      if (isTailwindSourceEscapingSrc(cssDir, srcDir, declaredSource)) {
        violations.push({
          id: nextId("FE048"),
          severity: "critical",
          module: "Styling",
          rule: "FE-048: Tailwind v4 Source Scope Guard",
          message: `Tailwind v4 @source "${declaredSource}" in ${rel} escapes src/ and can parse markdown/docs into broken CSS.`,
          file: cssPath,
          line: lineNum,
          contributingFiles: linkedTargets,
          actual: (rawLines[lineNum - 1] ?? sm[0]).trim(),
          expected: '@source "<subdir>"; staying strictly inside src/',
          fix: 'Restrict @source "..." to paths inside src/ (never escaping outside src/).',
        });
      }
    }
  }

  return violations;
}

function scanZeroFullPageSpinners(
  file: string,
  rel: string,
  moduleLabel: string,
  raw: string,
  stripped: string,
  rawLines: string[],
  nextId: (prefix: string) => string
): Violation[] {
  const violations: Violation[] = [];
  if (!file.endsWith(".tsx") || basename(file) === "loading-spinner.tsx") {
    return violations;
  }

  const isRouteOrGuardTarget =
    /(?:^|\/)(?:layout|loading|page)\.tsx$/i.test(rel) ||
    /(?:^|\/)[^/]*(?:Page|Pending)\.tsx$/.test(rel) ||
    /^routes\/.+\.tsx$/.test(rel) ||
    /(?:^|\/)[^/]*Guard[^/]*\.tsx$/i.test(rel) ||
    /(?:^|\/)guards\/.+\.tsx$/i.test(rel) ||
    /(?:^|\/)presentation\/views\/(?:.+\/)?[^/]*View\.tsx$/.test(rel) ||
    rel === "core/crud/components/generic-crud-view.tsx";

  if (raw.includes("LoadingSpinner")) {
    const spinnerRe = /<LoadingSpinner\b/g;
    let sm: RegExpExecArray | null;
    while ((sm = spinnerRe.exec(stripped)) !== null) {
      const tag = extractJsxOpeningTag(stripped, sm.index);
      if (!tag) continue;
      const isInline =
        /(?:^|\s)inline(?:\s*=\s*\{\s*true\s*\}|(?!\s*=)(?=\s|\/?>))/.test(tag.tagText) ||
        /(?:^|\s)size\s*=\s*(?:["']inline["']|\{\s*["']inline["']\s*\})/.test(tag.tagText);
      const fullPropRe =
        /(?:^|\s)(?:fullHeight|fullScreen|fullPage)\b(?:\s*=\s*(\{[^}]*\}|["'][^"']*["']))?/g;
      let hasBlockingFullProp = false;
      let fm: RegExpExecArray | null;
      while ((fm = fullPropRe.exec(tag.tagText)) !== null) {
        const val = fm[1]?.trim();
        if (!val || !/^(?:\{\s*false\s*\}|["']false["'])$/.test(val)) {
          hasBlockingFullProp = true;
          break;
        }
      }
      const hasLargeSize =
        /(?:^|\s)size\s*=\s*(?:["'](?:lg|xl)["']|\{\s*["'](?:lg|xl)["']\s*\})/.test(tag.tagText);

      if (!hasBlockingFullProp && (!isRouteOrGuardTarget || (isInline && !hasLargeSize))) {
        continue;
      }

      const lineNum = stripped.slice(0, sm.index).split("\n").length;
      if (hasScopedArchException(raw, "FE-049", lineNum, lineNum)) continue;
      violations.push({
        id: nextId("FE049"),
        severity: "critical",
        module: moduleLabel,
        rule: "FE-049: Zero Full-Page Spinner Regression Guard",
        message: `${rel} renders a blocking full-page/non-inline <LoadingSpinner> in a view, layout, page, or guard (UX-DEC-01 violation).`,
        file,
        line: lineNum,
        actual: (rawLines[lineNum - 1] ?? tag.tagText).trim(),
        expected: 'Shape-matched Skeleton wrapped in <LoadingRegion> or inline <LoadingSpinner size="inline" />',
        fix: 'Replace blocking <LoadingSpinner> with a structural skeleton (UX-DEC-01 Candidate A), or use size="inline" strictly for inline control busy states.',
      });
    }
  }

  const legacyLoaderRe = /<(?:FullPageLoader|FullPageSpinner|FullScreenSpinner|PageSpinner)\b/g;
  let lm: RegExpExecArray | null;
  while ((lm = legacyLoaderRe.exec(stripped)) !== null) {
    const lineNum = stripped.slice(0, lm.index).split("\n").length;
    if (hasScopedArchException(raw, "FE-049", lineNum, lineNum)) continue;
    violations.push({
      id: nextId("FE049"),
      severity: "critical",
      module: moduleLabel,
      rule: "FE-049: Zero Full-Page Spinner Regression Guard",
      message: `${rel} renders legacy full-route blocking loader ${lm[0].slice(1)} (UX-DEC-01 violation).`,
      file,
      line: lineNum,
      actual: (rawLines[lineNum - 1] ?? lm[0]).trim(),
      expected: "Shape-matched Skeleton wrapped in <LoadingRegion>",
      fix: "Replace legacy full-route blocking loader components with structural skeletons matching the destination layout.",
    });
  }

  return violations;
}

function scanRecordActionPresentationModes(
  file: string,
  rel: string,
  moduleLabel: string,
  raw: string,
  stripped: string,
  rawLines: string[],
  nextId: (prefix: string) => string
): Violation[] {
  const violations: Violation[] = [];
  if (
    rel === "core/record-experience/record-presentation-preferences.ts" ||
    rel === "core/record-experience/RecordDisplayPreferencesPanel.tsx" ||
    rel === "core/crud/table/dataGridFlsAndExport.ts" ||
    rel.startsWith("core/locales/") ||
    /(?:^|\/)locales\/[^/]+\.(?:en|ar)\.ts$/.test(rel) ||
    /\.stories\.tsx?$/.test(rel)
  ) {
    return violations;
  }
  if (!/(?:side|split|full|expanded|slide|drawer|dialog|modal|presentation|لوحة|منقسم|صفحة|موسع)/i.test(stripped)) {
    return violations;
  }

  const seenLines = new Set<number>();
  for (const pattern of [FE050_LABEL_RE, FE050_ID_RE]) {
    pattern.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = pattern.exec(stripped)) !== null) {
      const lineNum = stripped.slice(0, m.index).split("\n").length;
      if (seenLines.has(lineNum)) continue;
      if (hasScopedArchException(raw, "FE-050", lineNum, lineNum)) continue;
      seenLines.add(lineNum);
      violations.push({
        id: nextId("FE050"),
        severity: "critical",
        module: moduleLabel,
        rule: "FE-050: Record Action Menu Presentation-Mode Prohibition",
        message: `${rel} exposes a presentation-mode switching entry inside record/row action code (V07.1 S05 Amendment A violation).`,
        file,
        line: lineNum,
        actual: (rawLines[lineNum - 1] ?? m[0]).trim(),
        expected: "Semantic View details / Edit / authorized domain actions only; presentation mode lives exclusively in Account Preferences.",
        fix: "Remove presentation-mode switchers (Open in Side Sheet / Split View / Full Page) from record or row action menus and delegate surface selection to RecordExperienceHost preferences.",
      });
    }
  }

  return violations;
}

const FE051_VALID_AVAILABILITIES = new Set([
  "published",
  "preview",
  "dev",
  "deferred",
  "deprecated",
  "retired",
]);
const FE051_RETIRED_CUSTOMIZATION_ROUTES = [
  "/customization/themes",
  "/customization/gallery",
  "/customization/menus",
] as const;
const FE051_PUBLISHED_CUSTOMIZATION_ROUTE = "/customization/branding";

interface RouteManifestObjectEntry {
  pattern: string;
  availability?: string;
  availabilityLine?: number;
  devOnly: boolean;
  startLine: number;
}

function buildCodeOnlyMask(stripped: string): string {
  // Replace contents of quoted string literals with spaces so brace/paren scanners never match inside strings.
  const chars = stripped.split("");
  let i = 0;
  while (i < chars.length) {
    const ch = chars[i];
    if (ch === '"' || ch === "'" || ch === "`") {
      const quote = ch;
      i++;
      while (i < chars.length) {
        if (chars[i] === "\\") {
          chars[i] = " ";
          if (i + 1 < chars.length && chars[i + 1] !== "\n") chars[i + 1] = " ";
          i += 2;
          continue;
        }
        const cur = chars[i];
        if (cur !== "\n") chars[i] = " ";
        if (cur === quote) {
          i++;
          break;
        }
        i++;
      }
      continue;
    }
    i++;
  }
  return chars.join("");
}

function extractRouteManifestEntries(stripped: string): RouteManifestObjectEntry[] {
  const entries: RouteManifestObjectEntry[] = [];
  const mask = buildCodeOnlyMask(stripped);
  const patternRe = /\bpattern\s*:\s*["'`]([^"'`]+)["'`]/g;
  let m: RegExpExecArray | null;
  while ((m = patternRe.exec(stripped)) !== null) {
    let depth = 0;
    let objStart = -1;
    for (let i = m.index - 1; i >= 0; i--) {
      const ch = mask[i];
      if (ch === "}") depth++;
      else if (ch === "{") {
        if (depth === 0) {
          objStart = i;
          break;
        }
        depth--;
      }
    }
    if (objStart === -1) continue;

    let fwdDepth = 0;
    let objEnd = -1;
    for (let i = objStart; i < mask.length; i++) {
      const ch = mask[i];
      if (ch === "{") fwdDepth++;
      else if (ch === "}") {
        fwdDepth--;
        if (fwdDepth === 0) {
          objEnd = i;
          break;
        }
      }
    }
    if (objEnd === -1) continue;

    const body = stripped.slice(objStart, objEnd + 1);
    const startLine = stripped.slice(0, objStart).split("\n").length;
    const availMatch = /\bavailability\s*:\s*["'`]([^"'`]+)["'`]/.exec(body);
    const availabilityLine = availMatch
      ? stripped.slice(0, objStart + availMatch.index).split("\n").length
      : undefined;
    const devOnly = /\bdevOnly\s*:\s*true\b/.test(body);
    entries.push({
      pattern: m[1],
      availability: availMatch ? availMatch[1] : undefined,
      availabilityLine,
      devOnly,
      startLine,
    });
  }
  return entries;
}

function stripOuterWrapper(expr: string, wrapper: string): string {
  let current = expr.trim();
  while (true) {
    if (current.startsWith("(") && current.endsWith(")")) {
      let depth = 0;
      let balanced = true;
      for (let i = 0; i < current.length; i++) {
        if (current[i] === "(") depth++;
        else if (current[i] === ")") depth--;
        if (depth === 0 && i < current.length - 1) {
          balanced = false;
          break;
        }
      }
      if (balanced) {
        current = current.slice(1, -1).trim();
        continue;
      }
    }
    const prefix = `${wrapper}(`;
    if (current.startsWith(prefix) && current.endsWith(")")) {
      let depth = 0;
      let balanced = true;
      for (let i = prefix.length - 1; i < current.length; i++) {
        if (current[i] === "(") depth++;
        else if (current[i] === ")") depth--;
        if (depth === 0 && i < current.length - 1) {
          balanced = false;
          break;
        }
      }
      if (balanced) {
        current = current.slice(prefix.length, -1).trim();
        continue;
      }
    }
    break;
  }
  return current;
}

function splitTopLevelConjuncts(expr: string): string[] {
  const parts: string[] = [];
  let pDepth = 0;
  let start = 0;
  const mask = buildCodeOnlyMask(expr);
  for (let i = 0; i < mask.length; i++) {
    const ch = mask[i];
    if (ch === "(") pDepth++;
    else if (ch === ")") pDepth = Math.max(0, pDepth - 1);
    else if (pDepth === 0 && ch === "&" && mask[i + 1] === "&") {
      parts.push(expr.slice(start, i).trim());
      i++;
      start = i + 1;
    }
  }
  parts.push(expr.slice(start).trim());
  return parts.filter(Boolean);
}

function hasAlwaysFalseConjunct(expr: string): boolean {
  const unwrapped = stripOuterWrapper(expr, "Boolean").replace(/,\s*$/, "").trim();
  if (/^(?:false|0|null|undefined|""|''|``|!\s*true|!\s*1)$/.test(unwrapped)) return true;
  const conjuncts = splitTopLevelConjuncts(unwrapped);
  if (conjuncts.length <= 1) return false;
  return conjuncts.some((part) => hasAlwaysFalseConjunct(part));
}

function hasPositiveTokenRef(expr: string, tokenRe: RegExp): boolean {
  const flags = tokenRe.flags.includes("g") ? tokenRe.flags : `${tokenRe.flags}g`;
  const re = new RegExp(tokenRe.source, flags);
  let m: RegExpExecArray | null;
  while ((m = re.exec(expr)) !== null) {
    let prev = m.index - 1;
    while (prev >= 0 && /\s/.test(expr[prev])) prev--;
    if (prev >= 0 && expr[prev] === "!") continue;
    return true;
  }
  return false;
}

function isUnavailableHelperGoverning404(stripped: string): boolean {
  // Collect variable names positively assigned from isRouteUnavailableInEnv(...)
  const unavailableVars = new Set<string>();
  const assignRe = /\b(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*([^;]+);/g;
  let am: RegExpExecArray | null;
  while ((am = assignRe.exec(stripped)) !== null) {
    const rhs = am[2];
    if (
      hasPositiveTokenRef(rhs, /\bisRouteUnavailableInEnv\s*\(/) &&
      !hasAlwaysFalseConjunct(rhs)
    ) {
      unavailableVars.add(am[1]);
    }
  }
  const refMatches = (cond: string): boolean => {
    if (hasAlwaysFalseConjunct(cond)) return false;
    if (hasPositiveTokenRef(cond, /\bisRouteUnavailableInEnv\s*\(/)) return true;
    for (const name of unavailableVars) {
      if (hasPositiveTokenRef(cond, new RegExp(`\\b${name}\\b`))) return true;
    }
    return false;
  };
  // Check `if (<cond>) return { status: 404 }`
  const ifRe = /\bif\s*\(([^)]*(?:\([^)]*\)[^)]*)*)\)\s*(?:return\s*\{[^}]*\bstatus\s*:\s*404\b[^}]*\}|\{[^}]*\bstatus\s*:\s*404\b[^}]*\})/g;
  let im: RegExpExecArray | null;
  while ((im = ifRe.exec(stripped)) !== null) {
    if (refMatches(im[1])) return true;
  }
  // Check ternary `<cond> ? { status: 404 } : ...`
  const ternRe = /([^?:;\n]+)\?\s*\{[^}]*\bstatus\s*:\s*404\b[^}]*\}/g;
  let tm: RegExpExecArray | null;
  while ((tm = ternRe.exec(stripped)) !== null) {
    if (refMatches(tm[1])) return true;
  }
  return false;
}

function isDevBlockedGoverningDisabled(stripped: string): boolean {
  const disabledMatch = /\bdisabled\s*:\s*([A-Za-z_$][\w$]*)/.exec(stripped);
  if (!disabledMatch) return false;
  const targetVar = disabledMatch[1];
  const initRe = new RegExp(`\\b(?:const|let)\\s+${targetVar}\\s*=\\s*([\\s\\S]*?);`);
  const initMatch = initRe.exec(stripped);
  if (!initMatch) return false;
  const rhs = initMatch[1].trim();
  if (hasAlwaysFalseConjunct(rhs)) return false;
  const unwrapped = stripOuterWrapper(rhs, "Boolean");
  const hasDevPredicate =
    /getRouteAvailability\s*\([^)]*\)\s*===\s*["'`]dev["'`]|\.devOnly\b/.test(unwrapped);
  const hasNotDevGuard = /!\s*\w*[Dd]ev\b/.test(unwrapped);
  return hasDevPredicate && hasNotDevGuard;
}

function scanRouteLifecycleContract(
  frontendRoot: string,
  srcDir: string,
  opts: { modules?: string[]; exclude?: string[] } | undefined,
  nextId: (prefix: string) => string
): Violation[] {
  const violations: Violation[] = [];

  // 1. Authoritative route manifest (`src/core/config/app-route-manifest.ts`)
  const manifestRel = "core/config/app-route-manifest.ts";
  const manifestPath = join(srcDir, "core", "config", "app-route-manifest.ts");
  if (
    existsSync(manifestPath) &&
    isPathWithinFrontendRoot(manifestPath, frontendRoot) &&
    shouldIncludeFrontendFile(manifestRel, opts)
  ) {
    const linkedTargets = expandInRootLinkedTargets([manifestPath], frontendRoot);
    let raw = "";
    let readOk = false;
    try {
      raw = readFileSync(manifestPath, "utf-8");
      readOk = true;
    } catch (err: unknown) {
      const detail = err instanceof Error ? err.message : String(err);
      violations.push({
        id: nextId("FE051"),
        severity: "critical",
        module: "Routing",
        rule: "FE-051: Route Lifecycle Contract Guard",
        message: `Unable to read in-root ${manifestRel} to verify RouteAvailability lifecycle contract (${detail}).`,
        file: manifestPath,
        contributingFiles: linkedTargets,
        expected: "Readable app-route-manifest.ts enforcing SCRIPE-832 RouteAvailability lifecycle values.",
        fix: `Ensure src/${manifestRel} is readable and defines valid RouteAvailability lifecycle metadata.`,
      });
    }

    if (readOk) {
      const sources = routeSources(
        manifestPath, raw, stripTsComments, buildCodeOnlyMask,
        path => isPathWithinFrontendRoot(path, frontendRoot),
        (name, line) => {
          violations.push({
            id: nextId("FE051"),
            severity: "critical",
            module: "Routing",
            rule: "FE-051: Route Lifecycle Contract Guard",
            message: "Cannot resolve registered route list " + name + " in " + manifestRel + ".",
            file: manifestPath,
            line,
            expected: "A readable exported route array in core/config/route-manifest.",
            fix: "Use a direct named import for the registered route list.",
          });
        },
      );
      linkedTargets.push(...expandInRootLinkedTargets(sources.slice(1).map(s => s.file), frontendRoot));
      const byPattern = new Map<string, RouteManifestObjectEntry & { source: RouteSource }>();
      for (const source of sources) {
        const { stripped } = source;
        // 1a. Validate every string literal assigned to `availability`
        const availRe = /\bavailability\s*:\s*["'`]([^"'`]+)["'`]/g;
        let am: RegExpExecArray | null;
        while ((am = availRe.exec(stripped)) !== null) {
          const value = am[1];
          if (FE051_VALID_AVAILABILITIES.has(value)) continue;
          const lineNum = stripped.slice(0, am.index).split("\n").length;
          if (hasScopedArchException(source.raw, "FE-051", lineNum, lineNum)) continue;
          violations.push({
            id: nextId("FE051"),
            severity: "critical",
            module: "Routing",
            rule: "FE-051: Route Lifecycle Contract Guard",
            message: `Invalid RouteAvailability value "${value}" in ${relative(srcDir, source.file)}.`,
            file: source.file,
            line: lineNum,
            contributingFiles: linkedTargets,
            actual: (source.lines[lineNum - 1] ?? am[0]).trim(),
            expected: `One of: ${Array.from(FE051_VALID_AVAILABILITIES).join(", ")}`,
            fix: "Use a valid RouteAvailability lifecycle literal from the canonical union type.",
          });
        }
        for (const entry of extractRouteManifestEntries(stripped)) {
          byPattern.set(entry.pattern, { ...entry, source });
        }
      }

      // 1b. Retired customization routes must remain `retired` (never `published`)
      for (const retiredPattern of FE051_RETIRED_CUSTOMIZATION_ROUTES) {
        const entry = byPattern.get(retiredPattern);
        if (!entry) {
          if (hasScopedArchException(raw, "FE-051", 1, 1)) continue;
          violations.push({
            id: nextId("FE051"),
            severity: "critical",
            module: "Routing",
            rule: "FE-051: Route Lifecycle Contract Guard",
            message: `Retired route "${retiredPattern}" is missing from ${manifestRel} (SCRIPE-832 lifecycle regression).`,
            file: manifestPath,
            line: 1,
            contributingFiles: linkedTargets,
            expected: `{ pattern: "${retiredPattern}", ..., availability: "retired" }`,
            fix: `Keep "${retiredPattern}" registered in app-route-manifest.ts with availability: "retired".`,
          });
          continue;
        }
        const { source } = entry;
        const effective = entry.availability ?? (entry.devOnly ? "dev" : "published");
        const checkLine = entry.availabilityLine ?? entry.startLine;
        if (effective !== "retired" && !hasScopedArchException(source.raw, "FE-051", checkLine, checkLine)) {
          violations.push({
            id: nextId("FE051"),
            severity: "critical",
            module: "Routing",
            rule: "FE-051: Route Lifecycle Contract Guard",
            message: `Retired customization route "${retiredPattern}" has effective availability "${effective}" instead of "retired" in ${relative(srcDir, source.file)}.`,
            file: source.file,
            line: checkLine,
            contributingFiles: linkedTargets,
            actual: (source.lines[checkLine - 1] ?? `pattern: "${retiredPattern}"`).trim(),
            expected: 'availability: "retired"',
            fix: `Set availability: "retired" on "${retiredPattern}" so proxy and navigation block it cleanly.`,
          });
        }
      }

      // 1c. Branding route must stay `published`
      const brandingEntry = byPattern.get(FE051_PUBLISHED_CUSTOMIZATION_ROUTE);
      if (!brandingEntry) {
        if (!hasScopedArchException(raw, "FE-051", 1, 1)) {
          violations.push({
            id: nextId("FE051"),
            severity: "critical",
            module: "Routing",
            rule: "FE-051: Route Lifecycle Contract Guard",
            message: `Published route "${FE051_PUBLISHED_CUSTOMIZATION_ROUTE}" is missing from ${manifestRel}.`,
            file: manifestPath,
            line: 1,
            contributingFiles: linkedTargets,
            expected: `{ pattern: "${FE051_PUBLISHED_CUSTOMIZATION_ROUTE}", binding: "menu_bound", ... } (effective availability: "published")`,
            fix: `Restore "${FE051_PUBLISHED_CUSTOMIZATION_ROUTE}" as a published entry in app-route-manifest.ts.`,
          });
        }
      } else {
        const { source } = brandingEntry;
        const effective = brandingEntry.availability ?? (brandingEntry.devOnly ? "dev" : "published");
        const checkLine = brandingEntry.availabilityLine ?? brandingEntry.startLine;
        if (effective !== "published" && !hasScopedArchException(source.raw, "FE-051", checkLine, checkLine)) {
          violations.push({
            id: nextId("FE051"),
            severity: "critical",
            module: "Routing",
            rule: "FE-051: Route Lifecycle Contract Guard",
            message: `Route "${FE051_PUBLISHED_CUSTOMIZATION_ROUTE}" must stay "published" in ${relative(srcDir, source.file)} (found "${effective}").`,
            file: source.file,
            line: checkLine,
            contributingFiles: linkedTargets,
            actual: (source.lines[checkLine - 1] ?? `pattern: "${FE051_PUBLISHED_CUSTOMIZATION_ROUTE}"`).trim(),
            expected: 'Effective availability: "published" (omit availability or set availability: "published")',
            fix: `Keep "${FE051_PUBLISHED_CUSTOMIZATION_ROUTE}" published without devOnly or retired/deferred overrides.`,
          });
        }
      }
    }
  }

  // 2. Request proxy (`src/proxy.ts`) must enforce `isRouteUnavailableInEnv` and `isDevBlocked`
  const proxyRel = "proxy.ts";
  const proxyPath = join(srcDir, "proxy.ts");
  if (
    existsSync(proxyPath) &&
    isPathWithinFrontendRoot(proxyPath, frontendRoot) &&
    shouldIncludeFrontendFile(proxyRel, opts)
  ) {
    const linkedTargets = expandInRootLinkedTargets([proxyPath], frontendRoot);
    let raw = "";
    let readOk = false;
    try {
      raw = readFileSync(proxyPath, "utf-8");
      readOk = true;
    } catch (err: unknown) {
      const detail = err instanceof Error ? err.message : String(err);
      violations.push({
        id: nextId("FE051"),
        severity: "critical",
        module: "Routing",
        rule: "FE-051: Route Lifecycle Contract Guard",
        message: `Unable to read in-root ${proxyRel} to verify route lifecycle enforcement (${detail}).`,
        file: proxyPath,
        contributingFiles: linkedTargets,
        expected: "Readable src/proxy.ts enforcing isRouteUnavailableInEnv and isDevBlocked.",
        fix: `Ensure src/${proxyRel} is readable and enforces route availability checks.`,
      });
    }

    if (readOk) {
      const stripped = stripTsComments(raw);
      if (!hasScopedArchException(raw, "FE-051", 1, 1)) {
        if (!isUnavailableHelperGoverning404(stripped)) {
          violations.push({
            id: nextId("FE051"),
            severity: "critical",
            module: "Routing",
            rule: "FE-051: Route Lifecycle Contract Guard",
            message: `${proxyRel} must use isRouteUnavailableInEnv(...) directly inside the condition returning HTTP 404 for unavailable/retired routes.`,
            file: proxyPath,
            line: 1,
            contributingFiles: linkedTargets,
            expected: "isRouteUnavailableInEnv(entry, envName) (or boolean variable assigned from it without always-false short-circuit) gating { status: 404 }.",
            fix: "Ensure the 404 response condition in src/proxy.ts is governed by isRouteUnavailableInEnv(...).",
          });
        }

        if (!isDevBlockedGoverningDisabled(stripped)) {
          violations.push({
            id: nextId("FE051"),
            severity: "critical",
            module: "Routing",
            rule: "FE-051: Route Lifecycle Contract Guard",
            message: `${proxyRel} must assign disabled from a non-falsified isDevBlocked expression checking dev availability/devOnly when !isDev.`,
            file: proxyPath,
            line: 1,
            contributingFiles: linkedTargets,
            expected: "disabled: isDevBlocked where isDevBlocked checks getRouteAvailability(entry) === \"dev\" / entry.devOnly && !isDev (no always-false conjunct).",
            fix: "Restore isDevBlocked gating in src/proxy.ts so dev-only routes are hard-blocked (0-byte 404) in production.",
          });
        }
      }
    }
  }

  return violations;
}

/**
 * Scans `SCRIPE-Frontend` for permanent UX, RTL/a11y, query-state, loading-boundary,
 * and governance modernization gates (`FE-042`–`FE-051`).
 */
export function scanFrontendModernizationGates(
  frontendRoot: string,
  opts?: { modules?: string[]; exclude?: string[]; rules?: readonly string[] },
  nextId: (prefix: string) => string = (() => {
    let seq = 0;
    return (prefix: string) => `${prefix}-MOD-${++seq}`;
  })()
): Violation[] {
  const violations: Violation[] = [];
  const srcDir = join(frontendRoot, "src");
  if (!existsSync(srcDir)) return violations;

  const ruleSet = opts?.rules?.length ? new Set(opts.rules) : null;
  const wantFe042 = !ruleSet || ruleSet.has("FE-042");
  const wantFe043 = !ruleSet || ruleSet.has("FE-043");
  const wantFe044 = !ruleSet || ruleSet.has("FE-044");
  const wantFe045 = !ruleSet || ruleSet.has("FE-045");
  const wantFe046 = !ruleSet || ruleSet.has("FE-046");
  const wantFe047 = !ruleSet || ruleSet.has("FE-047");
  const wantFe048 = !ruleSet || ruleSet.has("FE-048");
  const wantFe049 = !ruleSet || ruleSet.has("FE-049");
  const wantFe050 = !ruleSet || ruleSet.has("FE-050");
  const wantFe051 = !ruleSet || ruleSet.has("FE-051");
  if (
    !wantFe042 &&
    !wantFe043 &&
    !wantFe044 &&
    !wantFe045 &&
    !wantFe046 &&
    !wantFe047 &&
    !wantFe048 &&
    !wantFe049 &&
    !wantFe050 &&
    !wantFe051
  ) {
    return violations;
  }

  const skip = new Set(["node_modules", ".next", "dist", "build", "coverage", ".git", "__tests__"]);
  const needSrcFiles =
    wantFe042 || wantFe043 || wantFe044 || wantFe045 || wantFe046 || wantFe049 || wantFe050;
  const srcFiles = needSrcFiles
    ? walkFiles(srcDir, [".ts", ".tsx"], skip).filter(
        (f) => !/\.(?:test|spec)\.tsx?$/.test(f) && !f.endsWith(".d.ts")
      )
    : [];

  if (wantFe042 && shouldIncludeFrontendFile("shell/globals.css", opts)) {
    violations.push(...scanGlobalsCssStagger(frontendRoot, srcDir, nextId));
  }
  if (wantFe048) {
    violations.push(...scanTailwindSourceScopeAcrossCss(frontendRoot, srcDir, skip, opts, nextId));
  }

  if (wantFe042 || wantFe043 || wantFe044 || wantFe045 || wantFe049 || wantFe050) {
    for (const file of srcFiles) {
      const rel = toNormalizedRelPath(srcDir, file);
      if (!shouldIncludeFrontendFile(rel, opts)) continue;

      const raw = readFileSync(file, "utf-8");
      const stripped = stripTsComments(raw);
      const rawLines = raw.split(/\r?\n/);
      const moduleLabel = deriveModuleLabel(rel);

      if (wantFe042) {
        violations.push(...scanUseEffectMountWrites(file, rel, moduleLabel, raw, stripped, rawLines, nextId));
      }
      if (wantFe043) {
        violations.push(...scanRtlAndShortcutHygiene(file, rel, moduleLabel, raw, stripped, rawLines, nextId));
      }
      if (wantFe044 || wantFe045) {
        const qsHits = scanQueryLoadingAndSpinners(file, rel, moduleLabel, raw, stripped, rawLines, nextId);
        for (const hit of qsHits) {
          const code = hit.rule.split(":")[0];
          if ((code === "FE-044" && wantFe044) || (code === "FE-045" && wantFe045)) {
            violations.push(hit);
          }
        }
      }
      if (wantFe049) {
        violations.push(...scanZeroFullPageSpinners(file, rel, moduleLabel, raw, stripped, rawLines, nextId));
      }
      if (wantFe050) {
        violations.push(...scanRecordActionPresentationModes(file, rel, moduleLabel, raw, stripped, rawLines, nextId));
      }
    }
  }

  if (wantFe046) {
    violations.push(...scanLoadingAccessibilityAndBoundaries(srcDir, srcFiles, opts, nextId));
  }
  if (wantFe047) {
    violations.push(...scanLocaleRegistryAndPermissionCollisions(frontendRoot, srcDir, opts, nextId));
  }
  if (wantFe051) {
    violations.push(...scanRouteLifecycleContract(frontendRoot, srcDir, opts, nextId));
  }

  return violations;
}
