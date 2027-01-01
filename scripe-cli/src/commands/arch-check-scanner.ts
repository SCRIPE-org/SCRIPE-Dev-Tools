/**
 * SCRIPE Architecture Compliance -- Scanner Engine
 *
 * Self-contained scanner logic (frontend + backend) so the CLI
 * doesn't depend on the Studio engine project at runtime.
 * Exported and consumed by arch-check.ts.
 */

import { publicRoute } from "../utils/frontend-routes.js";
import { existsSync, readdirSync, statSync, readFileSync, realpathSync } from "fs";
import { join, resolve, basename, dirname, relative, sep } from "path";

/**
 * Checks via `realpathSync` containment that `candidatePath` (or its nearest existing ancestor)
 * resides inside `rootDir` so symlinks escaping the repository root are rejected.
 */
export function isPathWithinRoot(candidatePath: string, rootDir: string): boolean {
  const absRoot = resolve(rootDir);
  const absTarget = resolve(candidatePath);
  let realRoot = absRoot;
  try {
    realRoot = realpathSync(absRoot);
  } catch {
    realRoot = absRoot;
  }
  let resolvedTarget: string | null = null;
  try {
    resolvedTarget = realpathSync(absTarget);
  } catch {
    let cur = dirname(absTarget);
    const tail: string[] = [basename(absTarget)];
    while (cur && cur !== dirname(cur)) {
      try {
        const realParent = realpathSync(cur);
        resolvedTarget = join(realParent, ...tail.reverse());
        break;
      } catch {
        tail.push(basename(cur));
        cur = dirname(cur);
      }
    }
  }
  if (!resolvedTarget) return false;
  const normRoot = process.platform === "win32" || process.platform === "darwin" ? realRoot.toLowerCase() : realRoot;
  const normTarget = process.platform === "win32" || process.platform === "darwin" ? resolvedTarget.toLowerCase() : resolvedTarget;
  return normTarget === normRoot || normTarget.startsWith(normRoot + sep);
}

// ── Types ─────────────────────────────────────────────────────────

export interface Violation {
  id: string;
  severity: "critical" | "warning" | "info";
  module: string;
  feature?: string;
  rule: string;
  message: string;
  file?: string;
  contributingFiles?: string[];
  line?: number;
  expected?: string;
  actual?: string;
  fix?: string;
}

export interface ArchReport {
  timestamp: string;
  duration_ms: number;
  options: { target: string; depth: string; modules?: string[]; exclude?: string[] };
  scope?: {
    changed: boolean;
    baseRef?: string;
    scopedFileCount: number;
    targets?: Partial<Record<"frontend" | "backend" | "mobile", { baseRef: string; changedFiles: number }>>;
  };
  overallScore: number;
  frontendScore: number | null;
  backendScore: number | null;
  mobileScore?: number | null;
  totalViolations: number;
  bySeverity: { critical: number; warning: number; info: number };
  modules: Array<{
    module: string; target: string; score: number;
    criticalCount: number; warningCount: number; infoCount: number;
    featureScores: Array<{ feature: string; score: number; criticalCount: number; warningCount: number; infoCount: number }>;
  }>;
  violations: Violation[];
}

export const MAX_LOGICAL_DIRECTORY_VISITS = 8000;
export const ARCH_INCOMPLETE_RULE = "ARCH-INCOMPLETE: Directory Traversal Limit";

export interface CachedDirEntry {
  name: string;
  isDir: boolean;
  cycleKey?: string;
}

export interface RouteOwnershipDiagnostics {
  truncatedDir?: string;
}

export function createIncompleteAuditViolation(
  moduleName: string,
  truncatedDir: string,
  id: string,
  featureName?: string
): Violation {
  return {
    id,
    severity: "critical",
    module: moduleName,
    ...(featureName ? { feature: featureName } : {}),
    rule: ARCH_INCOMPLETE_RULE,
    message: `Directory traversal reached the logical expansion cap (${MAX_LOGICAL_DIRECTORY_VISITS} visits) at '${truncatedDir}'; audit is incomplete.`,
    file: truncatedDir,
    actual: `Exceeded ${MAX_LOGICAL_DIRECTORY_VISITS} logical directory visits`,
    expected: `Logical directory expansions under ${MAX_LOGICAL_DIRECTORY_VISITS}`,
    fix: "Inspect nested in-root symlink aliases causing exponential expansion; audit cannot certify clean until traversal completes.",
  };
}

export interface RouteOwnershipEntry {
  route: string;
  pagePath: string;
  pagePaths: string[];
  usesAlias?: boolean;
  aliasPagePaths?: string[];
}

export interface FrontendScanContext {
  routeOwnershipMap: Map<string, RouteOwnershipEntry[]>;
  skipRouteOwnership?: boolean;
  skipPageRoutes?: boolean;
  rules?: readonly string[];
  dirCache?: Map<string, CachedDirEntry[]>;
  diagnostics?: RouteOwnershipDiagnostics;
}

// ── Score Calculation ─────────────────────────────────────────────

export function calculateScore(violations: Violation[]): number {
  const archWeight = 0.50;
  const patternWeight = 0.35;
  const orgWeight = 0.15;

  const archRules = [
    "BE-001", "BE-002", "BE-008", "BE-009", "BE-015", "BE-021", "BE-028", "BE-030",
    "FE-001", "FE-002", "FE-003", "FE-004", "FE-006", "FE-007", "FE-008", "FE-009", "FE-011", "FE-012", "FE-016", "FE-017", "FE-018", "FE-019", "FE-022", "FE-023", "FE-024", "FE-027", "FE-031", "FE-032", "FE-034", "FE-035", "FE-036", "FE-037", "FE-038", "FE-039", "FE-040", "FE-042", "FE-043", "FE-046", "FE-047", "FE-048", "FE-049", "FE-050", "FE-051",
    "BE-033", "BE-034", "BE-035", "BE-036", "BE-037", "BE-038", "BE-039", "BE-040", "BE-041", "BE-042", "BE-043", "BE-044", "BE-045", "BE-046", "BE-047", "BE-048", "BE-049", "BE-050", "BE-051",
    "MO-001", "MO-002", "MO-004", "MO-005"
  ];
  const patternRules = [
    "BE-003", "BE-004", "BE-005", "BE-007", "BE-010", "BE-011", "BE-012", "BE-016", "BE-017", "BE-018", "BE-019", "BE-022", "BE-023", "BE-024", "BE-025", "BE-026", "BE-027", "BE-029", "BE-031",
    "FE-010", "FE-013", "FE-021", "FE-025", "FE-026", "FE-030", "FE-033", "FE-041", "FE-044", "FE-045", "MO-003"
  ];

  let archScore = 100, patternScore = 100, orgScore = 100;

  for (const v of violations) {
    const ruleId = v.rule.split(":")[0];
    const penalty = v.severity === "critical" ? 15 : v.severity === "warning" ? 5 : 1;
    if (archRules.includes(ruleId)) archScore = Math.max(0, archScore - penalty);
    else if (patternRules.includes(ruleId)) patternScore = Math.max(0, patternScore - penalty);
    else orgScore = Math.max(0, orgScore - penalty);
  }

  return Math.round((archScore * archWeight) + (patternScore * patternWeight) + (orgScore * orgWeight));
}

// ── TypeScript Scanner Helpers ────────────────────────────────────

const TS_REGEX_PRECEDING_KEYWORDS = new Set([
  "return", "throw", "case", "in", "of", "typeof", "void",
  "delete", "await", "yield", "new", "else", "do",
]);

type TsLexMode = "strip-comments" | "strip-comments-and-strings" | "collect-comment-lines";

function scanTypeScriptCommentsAndLiterals(
  source: string,
  mode: TsLexMode
): { stripped: string; commentLines: string[] } {
  const collectComments = mode === "collect-comment-lines";
  const blankStrings = mode === "strip-comments-and-strings";
  const lineCount = collectComments ? source.split(/\r?\n/).length : 0;
  const commentLines: string[] = collectComments ? Array.from({ length: lineCount }, () => "") : [];
  const outParts: string[] = [];
  let chunkStart = 0;

  let i = 0;
  const len = source.length;
  let lineIdx = 0;
  let canBeRegex = true;
  let prevWasOperand = false;
  let lastSignificantChar = "";
  const templateBraceStack: number[] = [];
  let braceDepth = 0;

  const appendCommentLine = (idx: number, text: string) => {
    if (idx < 0 || idx >= commentLines.length) return;
    commentLines[idx] = commentLines[idx] ? `${commentLines[idx]} ${text}` : text;
  };

  const emitRawSlice = (end: number) => {
    if (!collectComments && end > chunkStart) {
      outParts.push(source.slice(chunkStart, end));
    }
    chunkStart = end;
  };

  const emitBlanked = (start: number, end: number) => {
    if (collectComments) return;
    emitRawSlice(start);
    let masked = "";
    for (let k = start; k < end; k++) {
      masked += source[k] === "\n" ? "\n" : " ";
    }
    outParts.push(masked);
    chunkStart = end;
  };

  const scanTemplateBody = () => {
    while (i < len) {
      if (source[i] === "\\" && i + 1 < len) {
        if (source[i + 1] === "\r" && source[i + 2] === "\n") {
          lineIdx++;
          i += 3;
          continue;
        }
        if (source[i + 1] === "\n") lineIdx++;
        i += 2;
        continue;
      }
      if (source[i] === "$" && i + 1 < len && source[i + 1] === "{") {
        if (blankStrings) {
          emitBlanked(chunkStart, i);
        }
        i += 2;
        braceDepth++;
        templateBraceStack.push(braceDepth);
        canBeRegex = true;
        prevWasOperand = false;
        lastSignificantChar = "{";
        break;
      }
      if (source[i] === "`") {
        if (blankStrings) {
          emitBlanked(chunkStart, i);
        }
        i++;
        canBeRegex = false;
        prevWasOperand = true;
        lastSignificantChar = "`";
        break;
      }
      if (source[i] === "\n") lineIdx++;
      i++;
    }
    if (blankStrings && i > chunkStart) {
      emitBlanked(chunkStart, i);
    }
  };

  while (i < len) {
    const ch = source[i];
    const next = i + 1 < len ? source[i + 1] : "";

    if (
      ch === "}" &&
      templateBraceStack.length > 0 &&
      braceDepth === templateBraceStack[templateBraceStack.length - 1]
    ) {
      templateBraceStack.pop();
      braceDepth--;
      i++;
      if (blankStrings) {
        emitRawSlice(i);
      }
      scanTemplateBody();
      continue;
    }

    if (ch === "/" && next === "/") {
      const start = i;
      while (i < len && source[i] !== "\n") i++;
      if (collectComments) {
        const endNoCr = i > start && source[i - 1] === "\r" ? i - 1 : i;
        appendCommentLine(lineIdx, source.slice(start, endNoCr));
      } else {
        emitBlanked(start, i);
      }
      continue;
    }

    if (ch === "/" && next === "*") {
      const startLine = lineIdx;
      const start = i;
      i += 2;
      while (i < len && !(source[i] === "*" && i + 1 < len && source[i + 1] === "/")) {
        if (source[i] === "\n") lineIdx++;
        i++;
      }
      if (i < len) i += 2;
      if (collectComments) {
        const parts = source.slice(start, i).split(/\r?\n/);
        for (let off = 0; off < parts.length; off++) {
          const normalized = off === 0 ? parts[off] : `/* ${parts[off].replace(/^\s*\*+\s?/, "")}`;
          appendCommentLine(startLine + off, normalized);
        }
      } else {
        emitBlanked(start, i);
      }
      continue;
    }

    if (ch === "'" || ch === '"') {
      const quote = ch;
      i++;
      if (blankStrings) {
        emitRawSlice(i);
      }
      const contentStart = i;
      let closedCleanly = false;
      while (i < len) {
        if (source[i] === "\\" && i + 1 < len) {
          if (source[i + 1] === "\r" && source[i + 2] === "\n") {
            lineIdx++;
            i += 3;
            continue;
          }
          if (source[i + 1] === "\n") lineIdx++;
          i += 2;
          continue;
        }
        if (source[i] === quote) {
          closedCleanly = true;
          if (blankStrings) emitBlanked(contentStart, i);
          i++;
          break;
        }
        if (source[i] === "\n") {
          if (blankStrings) emitBlanked(contentStart, i);
          lineIdx++;
          i++;
          break;
        }
        i++;
      }
      if (!closedCleanly && i === len && blankStrings) {
        emitBlanked(contentStart, i);
      }
      canBeRegex = false;
      prevWasOperand = true;
      lastSignificantChar = quote;
      continue;
    }

    if (ch === "`") {
      i++;
      if (blankStrings) {
        emitRawSlice(i);
      }
      scanTemplateBody();
      continue;
    }

    if (ch === "/" && canBeRegex && !(lastSignificantChar === "}" && next === ">")) {
      let j = i + 1;
      let inClass = false;
      let closed = false;
      while (j < len && source[j] !== "\n" && source[j] !== "\r") {
        if (source[j] === "\\" && j + 1 < len && source[j + 1] !== "\n" && source[j + 1] !== "\r") {
          j += 2;
          continue;
        }
        if (source[j] === "[") inClass = true;
        else if (source[j] === "]" && inClass) inClass = false;
        else if (source[j] === "/" && !inClass) {
          j++;
          while (j < len && /[a-zA-Z]/.test(source[j])) j++;
          closed = true;
          break;
        }
        j++;
      }
      if (closed) {
        if (blankStrings) {
          emitBlanked(i, j);
        }
        i = j;
        canBeRegex = false;
        prevWasOperand = true;
        lastSignificantChar = "/";
        continue;
      }
    }

    if (ch === "\n") {
      lineIdx++;
      i++;
      continue;
    }
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    if (/[a-zA-Z_$]/.test(ch)) {
      let j = i + 1;
      while (j < len && /[a-zA-Z0-9_$]/.test(source[j])) j++;
      const word = source.slice(i, j);
      i = j;
      canBeRegex = TS_REGEX_PRECEDING_KEYWORDS.has(word);
      prevWasOperand = !canBeRegex;
      lastSignificantChar = word[word.length - 1];
      continue;
    }

    if (/[0-9]/.test(ch)) {
      let j = i + 1;
      while (j < len && /[0-9a-fA-FxXbBoO_.]/.test(source[j])) j++;
      lastSignificantChar = source[j - 1];
      i = j;
      canBeRegex = false;
      prevWasOperand = true;
      continue;
    }

    if (ch === "{") braceDepth++;
    else if (ch === "}" && braceDepth > 0) braceDepth--;

    if (ch === ")" || ch === "]") {
      canBeRegex = false;
      prevWasOperand = true;
    } else if (ch === "!" && next !== "=") {
      canBeRegex = !prevWasOperand;
    } else if ((ch === "+" && next === "+") || (ch === "-" && next === "-")) {
      lastSignificantChar = next;
      i += 2;
      canBeRegex = false;
      continue;
    } else {
      canBeRegex = true;
      prevWasOperand = false;
    }

    lastSignificantChar = ch;
    i++;
  }

  if (!collectComments) {
    emitRawSlice(len);
  }
  return {
    stripped: collectComments ? "" : outParts.length === 1 ? outParts[0] : outParts.join(""),
    commentLines,
  };
}

/**
 * Strips TypeScript single-line and multi-line comments while preserving
 * string/template literals (including nested `${...}`) and exact line numbers.
 */
export function stripTsComments(source: string): string {
  if (!source.includes("//") && !source.includes("/*")) {
    return source;
  }
  return scanTypeScriptCommentsAndLiterals(source, "strip-comments").stripped;
}

/**
 * Strips TypeScript comments, string/template literal contents, and regex
 * literals while preserving newlines and outer quotes/backticks.
 */
export function stripTypeScriptCommentsAndStrings(source: string): string {
  return scanTypeScriptCommentsAndLiterals(source, "strip-comments-and-strings").stripped;
}

/**
 * Shared raw-fetch matcher: matches bare `fetch(`, `window.fetch(`, and `globalThis.fetch(`,
 * while ignoring member calls such as `repo.fetch(` or `client.fetch(`.
 */
export const RAW_FETCH_CALL_RE = /(?<![.\w$])(?:(?:window|globalThis)\s*\.\s*)?fetch\s*\(/g;

const LOCAL_FETCH_VAR_DECL_RE =
  /\b(?:const|let|var)\s+fetch\b(?:\s*:\s*(?:[^=;]|=>)+)?\s*=(?![=>])(?![\s(]*(?:(?:window|globalThis)\s*\.\s*)?fetch\b)/;
const LOCAL_FETCH_VAR_DECL_GLOBAL_RE =
  /\b(?:const|let|var)\s+fetch\b(?:\s*:\s*(?:[^=;]|=>)+)?\s*=(?![=>])(?![\s(]*(?:(?:window|globalThis)\s*\.\s*)?fetch\b)/g;
const LOCAL_FETCH_GLOBAL_ALIAS_RE =
  /\b(?:const|let|var)\s+fetch\b(?:\s*:\s*(?:[^=;]|=>)+)?\s*=(?![=>])[\s(]*(?:(?:window|globalThis)\s*\.\s*)?fetch\b/;
const LOCAL_FETCH_GLOBAL_REASSIGN_RE =
  /\bfetch\s*=(?![=>])[\s(]*(?:(?:window|globalThis)\s*\.\s*)?fetch\b/;
const LOCAL_FETCH_FN_DECL_RE = /\bfunction\s*\*?\s+fetch\s*\(/;
const LOCAL_FETCH_FN_DECL_GLOBAL_RE = /\bfunction\s*\*?\s+fetch\s*\(/g;
const FETCH_DECL_PREFIX_RE = /\bfunction\s*\*?\s*$/;

interface BraceScopeNode {
  id: number;
  start: number;
  end: number;
  parent: number | null;
}

function buildBraceScopes(codeStripped: string): BraceScopeNode[] {
  const scopes: BraceScopeNode[] = [{ id: 0, start: 0, end: codeStripped.length, parent: null }];
  const stack: number[] = [0];
  for (let i = 0; i < codeStripped.length; i++) {
    const ch = codeStripped[i];
    if (ch === "{") {
      const id = scopes.length;
      scopes.push({ id, start: i, end: codeStripped.length, parent: stack[stack.length - 1] });
      stack.push(id);
    } else if (ch === "}" && stack.length > 1) {
      const id = stack.pop()!;
      scopes[id].end = i;
    }
  }
  return scopes;
}

function findEnclosingScopeId(scopes: BraceScopeNode[], index: number): number {
  let bestId = 0;
  let bestSpan = scopes[0].end - scopes[0].start;
  for (let i = 1; i < scopes.length; i++) {
    const s = scopes[i];
    if (index >= s.start && index <= s.end) {
      const span = s.end - s.start;
      if (span <= bestSpan) {
        bestId = s.id;
        bestSpan = span;
      }
    }
  }
  return bestId;
}

/**
 * Returns true when stripped TypeScript code declares a local `fetch` binding
 * (`const/let/var fetch = ...` not aliasing/reassigning global `fetch`, or `function fetch(...)`).
 */
export function hasLocalFetchBinding(codeStripped: string): boolean {
  if (LOCAL_FETCH_GLOBAL_ALIAS_RE.test(codeStripped)) return false;
  if (LOCAL_FETCH_GLOBAL_REASSIGN_RE.test(codeStripped)) return false;
  return LOCAL_FETCH_VAR_DECL_RE.test(codeStripped) || LOCAL_FETCH_FN_DECL_RE.test(codeStripped);
}

/**
 * Returns true when a valid local `fetch` binding is declared in the enclosing brace scope
 * (or an ancestor scope) of `callIndex`.
 */
export function isLocalFetchInScopeAt(codeStripped: string, callIndex: number): boolean {
  if (LOCAL_FETCH_GLOBAL_ALIAS_RE.test(codeStripped)) return false;
  if (LOCAL_FETCH_GLOBAL_REASSIGN_RE.test(codeStripped)) return false;

  const scopes = buildBraceScopes(codeStripped);
  const declaredScopes = new Set<number>();

  LOCAL_FETCH_VAR_DECL_GLOBAL_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = LOCAL_FETCH_VAR_DECL_GLOBAL_RE.exec(codeStripped)) !== null) {
    declaredScopes.add(findEnclosingScopeId(scopes, m.index));
  }

  LOCAL_FETCH_FN_DECL_GLOBAL_RE.lastIndex = 0;
  while ((m = LOCAL_FETCH_FN_DECL_GLOBAL_RE.exec(codeStripped)) !== null) {
    declaredScopes.add(findEnclosingScopeId(scopes, m.index));
  }

  if (declaredScopes.size === 0) return false;
  let cursor: number | null = findEnclosingScopeId(scopes, callIndex);
  while (cursor !== null) {
    if (declaredScopes.has(cursor)) return true;
    cursor = scopes[cursor].parent;
  }
  return false;
}

/**
 * Returns true when a match from `RAW_FETCH_CALL_RE` is a genuine global `fetch(...)` call
 * (rather than a function declaration or a call to a locally shadowed `fetch` binding in scope).
 */
export function isGlobalFetchCall(
  codeStripped: string,
  match: RegExpExecArray,
  localFetchBound: boolean
): boolean {
  const before = codeStripped.slice(Math.max(0, match.index - 24), match.index);
  if (FETCH_DECL_PREFIX_RE.test(before)) return false;
  const isExplicitGlobal = /^(?:window|globalThis)\s*\./.test(match[0]);
  if (isExplicitGlobal) return true;
  if (!localFetchBound) return true;
  return !isLocalFetchInScopeAt(codeStripped, match.index);
}

/**
 * Skips whitespace and an optional balanced generic parameter list `<...>` starting at `idx`.
 */
export function skipBalancedGenerics(src: string, idx: number): number {
  let i = idx;
  while (i < src.length && /\s/.test(src[i])) i++;
  if (src[i] !== "<") return i;
  let depth = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === "<") {
      depth++;
    } else if (ch === ">" && (i === 0 || src[i - 1] !== "=")) {
      depth--;
      if (depth === 0) {
        i++;
        break;
      }
    }
    i++;
  }
  while (i < src.length && /\s/.test(src[i])) i++;
  return i;
}

interface ArchExceptionLineRecord {
  generic: boolean;
  rules: Set<string> | null;
}

const ARCH_EXCEPTION_MARKER_RE = /(?:\/\/|\/\*)\s*@?arch-exception\b(.*)$/i;
const ARCH_EXCEPTION_RULE_TOKEN_RE = /\b([A-Z]{2}-\d+)\b/g;
const ARCH_EXCEPTION_INDEX_CACHE = new Map<string, ArchExceptionLineRecord[]>();

function getArchExceptionIndex(rawContent: string): ArchExceptionLineRecord[] {
  const cached = ARCH_EXCEPTION_INDEX_CACHE.get(rawContent);
  if (cached) return cached;

  const lines = scanTypeScriptCommentsAndLiterals(rawContent, "collect-comment-lines").commentLines;
  const records: ArchExceptionLineRecord[] = new Array(lines.length);
  for (let i = 0; i < lines.length; i++) {
    const m = ARCH_EXCEPTION_MARKER_RE.exec(lines[i]);
    if (!m) {
      records[i] = { generic: false, rules: null };
      continue;
    }
    const tail = m[1] ?? "";
    const colonIdx = tail.indexOf(":");
    const qualifierPart = colonIdx >= 0 ? tail.slice(0, colonIdx) : tail;
    const ruleIds = new Set<string>();
    let rm: RegExpExecArray | null;
    ARCH_EXCEPTION_RULE_TOKEN_RE.lastIndex = 0;
    while ((rm = ARCH_EXCEPTION_RULE_TOKEN_RE.exec(qualifierPart.toUpperCase())) !== null) {
      ruleIds.add(rm[1]);
    }
    if (ruleIds.size > 0) {
      // Explicit rule ID(s) before ':' never grant generic suppression to unrelated rules.
      records[i] = { generic: false, rules: ruleIds };
    } else {
      // Unqualified `// ARCH-EXCEPTION` (or bare `@arch-exception`) grants generic exemption.
      records[i] = { generic: true, rules: null };
    }
  }

  if (ARCH_EXCEPTION_INDEX_CACHE.size >= 32) {
    const oldest = ARCH_EXCEPTION_INDEX_CACHE.keys().next().value;
    if (oldest !== undefined) ARCH_EXCEPTION_INDEX_CACHE.delete(oldest);
  }
  ARCH_EXCEPTION_INDEX_CACHE.set(rawContent, records);
  return records;
}

function matchExceptionIndex(
  records: ArchExceptionLineRecord[],
  ruleUpper: string | null,
  startLine?: number,
  endLine?: number
): boolean {
  const matchesRecord = (rec: ArchExceptionLineRecord): boolean =>
    rec.generic || (ruleUpper !== null && rec.rules !== null && rec.rules.has(ruleUpper));

  if (startLine === undefined || endLine === undefined) {
    return records.some(matchesRecord);
  }
  const headEnd = Math.min(5, records.length);
  for (let i = 0; i < headEnd; i++) {
    if (matchesRecord(records[i])) return true;
  }
  const from = Math.max(0, startLine - 2);
  const to = Math.min(records.length, endLine + 1);
  for (let i = from; i < to; i++) {
    if (matchesRecord(records[i])) return true;
  }
  return false;
}

export function hasArchException(rawContent: string, startLine?: number, endLine?: number): boolean {
  if (!/arch-exception/i.test(rawContent)) return false;
  return matchExceptionIndex(getArchExceptionIndex(rawContent), null, startLine, endLine);
}

/**
 * Checks either unqualified `ARCH-EXCEPTION` or rule-scoped `@arch-exception <RULE-ID>`
 * annotations (cached per file for O(1) lookups) so a scoped exemption on one rule
 * never suppresses unrelated rules in the same file.
 */
export function hasScopedArchException(
  rawContent: string,
  ruleId: string,
  startLine?: number,
  endLine?: number
): boolean {
  if (!/arch-exception/i.test(rawContent)) return false;
  return matchExceptionIndex(getArchExceptionIndex(rawContent), ruleId.toUpperCase(), startLine, endLine);
}

function resolveFrontendRootFromSrcPath(srcPath: string, moduleRootDir: string): string {
  let cur = resolve(srcPath);
  while (true) {
    if (basename(cur) === "modules" && basename(dirname(cur)) === "src") {
      return dirname(dirname(cur));
    }
    const parent = dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  const candidate = resolve(moduleRootDir, "..", "..", "..");
  if (existsSync(join(candidate, "src", "routes"))) return candidate;
  const fallback = resolve(srcPath, "..", "..");
  return existsSync(join(fallback, "src", "routes")) ? fallback : resolve(srcPath, "..");
}

type RouteSplitPolicy = "disabled" | "component" | "other";
function routeSplitPolicy(frontendRoot: string): RouteSplitPolicy {
  const vite = join(frontendRoot, "vite.config.ts");
  const config = join(frontendRoot, "tsr.config.json");
  if (!isPathWithinRoot(vite, frontendRoot) || !existsSync(vite)) return "disabled";
  try {
    const source = stripTsComments(readFileSync(vite, "utf8"));
    if (!source.includes("@tanstack/router-plugin/vite") || !/\btanstackRouter\s*\(/.test(source)) return "disabled";
    // An explicit split plan replaces the router defaults. Splitting only the
    // loader or error boundary still leaves the page view in the eager bundle.
    const splitPlan = source.match(/\bcodeSplittingOptions\s*:\s*\{[^{}]*?\bdefaultBehavior\s*:\s*(\[(?:[^\[\]]|\[[^\[\]]*\])*\])/);
    const explicit = source.match(/autoCodeSplitting\s*:\s*(true|false)\b/);
    const enabled = explicit ? explicit[1] === "true" :
      existsSync(config) && isPathWithinRoot(config, frontendRoot) &&
      JSON.parse(readFileSync(config, "utf8")).autoCodeSplitting === true;
    if (!enabled) return "disabled";
    return splitPlan && !/["']component["']/.test(splitPlan[1]) ? "other" : "component";
  } catch {
    return "disabled";
  }
}

function splitsRouteComponent(policy: RouteSplitPolicy, content: string): boolean {
  if (policy === "disabled" || !/\bcreateFileRoute\s*\(/.test(content)) return false;
  // TanStack gives literal route groupings precedence over the global split plan.
  const override = content.match(/\bcodeSplitGroupings\s*:\s*(\[(?:[^\[\]]|\[[^\[\]]*\])*\])/);
  return override ? /["']component["']/.test(override[1]) : policy === "component";
}

function normalizeRouteBase(relPagePath: string): string {
  const segments = relPagePath
    .split("/")
    .filter(s => s.length > 0 && !/^\(.*\)$/.test(s));
  while (segments.length > 0) {
    const tail = segments[segments.length - 1].toLowerCase();
    if (tail.startsWith("$") || /^\[.*\]$/.test(tail) || tail === "create" || tail === "edit" || tail === "new") {
      segments.pop();
      continue;
    }
    if (tail === "overview" && segments.length > 1) {
      segments.pop();
      continue;
    }
    break;
  }
  return "/" + segments.join("/");
}

export function loadFrontendPathAliases(
  frontendRoot: string
): Array<{ prefix: string; targetDir: string; fromTsconfig?: boolean }> {
  const aliases: Array<{ prefix: string; targetDir: string; fromTsconfig?: boolean }> = [];
  const tsconfigPath = join(frontendRoot, "tsconfig.json");
  if (existsSync(tsconfigPath) && isPathWithinRoot(tsconfigPath, frontendRoot)) {
    try {
      const raw = stripTsComments(readFileSync(tsconfigPath, "utf-8"));
      const parsed = JSON.parse(raw) as { compilerOptions?: { paths?: Record<string, string[]> } };
      const paths = parsed?.compilerOptions?.paths ?? {};
      for (const [key, targets] of Object.entries(paths)) {
        if (!key.endsWith("/*") || (!key.startsWith("@modules/") && !key.startsWith("@/"))) continue;
        const target = targets?.[0];
        if (!target) continue;
        const prefix = key.slice(0, -1); // keep trailing '/'
        const targetRel = target.endsWith("/*") ? target.slice(0, -1) : target;
        aliases.push({
          prefix,
          targetDir: resolve(frontendRoot, targetRel).replace(/\\/g, "/").replace(/\/$/, ""),
          fromTsconfig: true,
        });
      }
    } catch {
      // Fall back to default @modules/* and @/* aliases below
    }
  }
  aliases.sort((a, b) => b.prefix.length - a.prefix.length);
  aliases.push({ prefix: "@modules/", targetDir: join(frontendRoot, "src", "modules").replace(/\\/g, "/"), fromTsconfig: false });
  aliases.push({ prefix: "@/", targetDir: join(frontendRoot, "src").replace(/\\/g, "/"), fromTsconfig: false });
  return aliases;
}

/**
 * Walks native routes and retained page views once per frontend root and maps each discovered
 * feature (`module::feature`) to the distinct normalized base routes importing it.
 */
function resolveDirectoryCycleKey(dir: string): string | null {
  try {
    const real = realpathSync(dir);
    return process.platform === "win32" || process.platform === "darwin" ? real.toLowerCase() : real;
  } catch {
    return null;
  }
}

function normalizePathForMatch(p: string): string {
  const norm = resolve(p).replace(/\\/g, "/");
  return process.platform === "win32" || process.platform === "darwin" ? norm.toLowerCase() : norm;
}

function walkBoundedDirectories(opts: {
  rootDir: string;
  containmentRoot: string;
  skipDirs?: Set<string>;
  shouldSkipDir?: (fullDirPath: string, entryName: string) => boolean;
  dirCache?: Map<string, CachedDirEntry[]>;
  maxLogicalVisits?: number;
  onFile: (fullPath: string, parentDir: string, entryName: string) => void;
}): { truncatedDir?: string } {
  if (!existsSync(opts.rootDir) || !isPathWithinRoot(opts.rootDir, opts.containmentRoot)) {
    return {};
  }
  const rootCycleKey = resolveDirectoryCycleKey(opts.rootDir);
  if (!rootCycleKey) return {};
  const containmentKey = normalizePathForMatch(opts.containmentRoot);

  const dirCache = opts.dirCache ?? new Map<string, CachedDirEntry[]>();
  const maxVisits = opts.maxLogicalVisits ?? MAX_LOGICAL_DIRECTORY_VISITS;
  const activeAncestors = new Set<string>();
  let logicalVisits = 0;
  let truncatedDir: string | undefined;

  const visitDir = (dir: string, cycleKey: string) => {
    if (truncatedDir || activeAncestors.has(cycleKey)) return;
    if (logicalVisits >= maxVisits) {
      truncatedDir = dir;
      return;
    }
    logicalVisits++;
    activeAncestors.add(cycleKey);
    try {
      const cacheKey = `${containmentKey}::${cycleKey}`;
      let cached = dirCache.get(cacheKey);
      if (!cached) {
        cached = [];
        try {
          const rawEntries = readdirSync(dir, { withFileTypes: true });
          for (const entry of rawEntries) {
            const full = join(dir, entry.name);
            let isDir = entry.isDirectory();
            const isSymlink = entry.isSymbolicLink();
            if (!isDir && isSymlink) {
              try {
                isDir = statSync(full).isDirectory();
              } catch {
                continue;
              }
            }
            if (isDir) {
              if (!isPathWithinRoot(full, opts.containmentRoot)) continue;
              const childCycleKey = resolveDirectoryCycleKey(full);
              if (!childCycleKey) continue;
              cached.push({ name: entry.name, isDir: true, cycleKey: childCycleKey });
            } else {
              if (isSymlink && !isPathWithinRoot(full, opts.containmentRoot)) continue;
              cached.push({ name: entry.name, isDir: false });
            }
          }
        } catch {
          cached = [];
        }
        dirCache.set(cacheKey, cached);
      }

      for (const entry of cached) {
        if (truncatedDir) break;
        const full = join(dir, entry.name);
        if (entry.isDir) {
          if (opts.skipDirs?.has(entry.name) || !entry.cycleKey) continue;
          if (opts.shouldSkipDir?.(full, entry.name)) continue;
          visitDir(full, entry.cycleKey);
        } else {
          opts.onFile(full, dir, entry.name);
        }
      }
    } finally {
      activeAncestors.delete(cycleKey);
    }
  };

  visitDir(opts.rootDir, rootCycleKey);
  return { truncatedDir };
}

function extractModuleImportSpecifiers(rawPage: string): string[] {
  const masked = stripTypeScriptCommentsAndStrings(rawPage);
  const specs: string[] = [];

  const readMaskedQuotedSpec = (quoteStart: number): { value: string; nextIdx: number } | null => {
    const quote = masked[quoteStart];
    if (quote !== '"' && quote !== "'") return null;
    const closeIdx = masked.indexOf(quote, quoteStart + 1);
    if (closeIdx < 0) return null;
    return {
      value: rawPage.slice(quoteStart + 1, closeIdx),
      nextIdx: closeIdx + 1,
    };
  };

  const skipWs = (idx: number): number => {
    while (idx < masked.length && /\s/.test(masked[idx])) idx++;
    return idx;
  };
  const isWordStart = (ch: string) => /[A-Za-z_$]/.test(ch);
  const isWordPart = (ch: string) => /[\w$]/.test(ch);

  let i = 0;
  let braceDepth = 0;
  let parenDepth = 0;
  while (i < masked.length) {
    const ch = masked[i];
    if (ch === '"' || ch === "'") {
      const qEnd = masked.indexOf(ch, i + 1);
      i = qEnd >= 0 ? qEnd + 1 : masked.length;
      continue;
    }
    if (ch === "{") {
      braceDepth++;
      i++;
      continue;
    }
    if (ch === "}") {
      if (braceDepth > 0) braceDepth--;
      i++;
      continue;
    }
    if (ch === "(") {
      parenDepth++;
      i++;
      continue;
    }
    if (ch === ")") {
      if (parenDepth > 0) parenDepth--;
      i++;
      continue;
    }

    if (isWordStart(ch)) {
      const prev = i > 0 ? masked[i - 1] : "";
      let end = i + 1;
      while (end < masked.length && isWordPart(masked[end])) end++;
      const word = masked.slice(i, end);

      if (!isWordPart(prev) && prev !== ".") {
        if (word === "import") {
          const afterImport = skipWs(end);
          if (masked[afterImport] === "(") {
            const qPos = skipWs(afterImport + 1);
            const lit = readMaskedQuotedSpec(qPos);
            const afterArg = lit ? skipWs(lit.nextIdx) : -1;
            if (lit && (masked[afterArg] === ")" || masked[afterArg] === ",")) {
              specs.push(lit.value);
              i = afterArg + 1;
              continue;
            }
          } else if (braceDepth === 0 && parenDepth === 0) {
            let c = afterImport;
            if (masked[c] === '"' || masked[c] === "'") {
              const lit = readMaskedQuotedSpec(c);
              if (lit) {
                specs.push(lit.value);
                i = lit.nextIdx;
                continue;
              }
            } else {
              let localBraces = 0;
              while (c < masked.length) {
                const mc = masked[c];
                if (mc === '"' || mc === "'") {
                  const lit = readMaskedQuotedSpec(c);
                  if (!lit) break;
                  c = lit.nextIdx;
                  continue;
                }
                if (mc === "{") {
                  localBraces++;
                  c++;
                  continue;
                }
                if (mc === "}") {
                  if (localBraces > 0) {
                    localBraces--;
                    c++;
                    continue;
                  }
                  break;
                }
                if (localBraces === 0 && (mc === ";" || mc === "=" || mc === "(")) break;
                if (localBraces === 0 && isWordStart(mc)) {
                  const wPrev = c > 0 ? masked[c - 1] : "";
                  let wEnd = c + 1;
                  while (wEnd < masked.length && isWordPart(masked[wEnd])) wEnd++;
                  if (!isWordPart(wPrev) && wPrev !== "." && masked.slice(c, wEnd) === "from") {
                    const qStart = skipWs(wEnd);
                    const lit = readMaskedQuotedSpec(qStart);
                    if (lit) {
                      specs.push(lit.value);
                      c = lit.nextIdx;
                      break;
                    }
                  }
                  c = wEnd;
                  continue;
                }
                c++;
              }
              i = c;
              continue;
            }
          }
        } else if (word === "export" && braceDepth === 0 && parenDepth === 0) {
          let c = skipWs(end);
          let localBraces = 0;
          while (c < masked.length) {
            const mc = masked[c];
            if (mc === '"' || mc === "'") {
              const lit = readMaskedQuotedSpec(c);
              if (!lit) break;
              c = lit.nextIdx;
              continue;
            }
            if (mc === "{") {
              localBraces++;
              c++;
              continue;
            }
            if (mc === "}") {
              if (localBraces > 0) {
                localBraces--;
                c++;
                continue;
              }
              break;
            }
            if (localBraces === 0 && (mc === ";" || mc === "=" || mc === "(")) break;
            if (localBraces === 0 && isWordStart(mc)) {
              const wPrev = c > 0 ? masked[c - 1] : "";
              let wEnd = c + 1;
              while (wEnd < masked.length && isWordPart(masked[wEnd])) wEnd++;
              const kw = masked.slice(c, wEnd);
              if (!isWordPart(wPrev) && wPrev !== ".") {
                if (
                  localBraces === 0 &&
                  (kw === "default" ||
                    kw === "function" ||
                    kw === "const" ||
                    kw === "let" ||
                    kw === "var" ||
                    kw === "class" ||
                    kw === "interface" ||
                    kw === "enum")
                ) {
                  break;
                }
                if (kw === "from") {
                  const qStart = skipWs(wEnd);
                  const lit = readMaskedQuotedSpec(qStart);
                  if (lit) {
                    specs.push(lit.value);
                    c = lit.nextIdx;
                    break;
                  }
                }
              }
              c = wEnd;
              continue;
            }
            c++;
          }
          i = c;
          continue;
        }
      }
      i = end;
      continue;
    }
    i++;
  }

  return specs;
}

export function buildFrontendRouteOwnershipMap(
  frontendRoot: string,
  discoveredModules?: ReturnType<typeof discoverFrontendModules>,
  diagnostics?: RouteOwnershipDiagnostics,
  dirCache?: Map<string, CachedDirEntry[]>
): Map<string, RouteOwnershipEntry[]> {
  const ownershipMap = new Map<string, RouteOwnershipEntry[]>();
  const routesDir = join(frontendRoot, "src", "routes");

  const modules = discoveredModules ?? discoverFrontendModules(frontendRoot);
  const featureRoots: Array<{ key: string; module: string; feature: string; root: string }> = [];
  for (const mod of modules) {
    for (const feat of mod.features) {
      featureRoots.push({
        key: `${mod.module}::${feat.name}`,
        module: mod.module,
        feature: feat.name,
        root: normalizePathForMatch(resolve(feat.srcPath, "..")),
      });
    }
  }
  featureRoots.sort((a, b) => b.root.length - a.root.length);

  const aliases = loadFrontendPathAliases(frontendRoot);
  const modulesContainmentDir = join(frontendRoot, "src", "modules");
  const pageFiles = new Map<string, string>();
  if (existsSync(routesDir) && isPathWithinRoot(routesDir, frontendRoot)) {
    const rootDir = routesDir;
    const walkResult = walkBoundedDirectories({
      rootDir,
      containmentRoot: frontendRoot,
      dirCache,
      onFile: (full, _parentDir, entryName) => {
        const rel = relative(rootDir, full).replaceAll("\\", "/");
        if (/\.tsx?$/.test(entryName)) {
          const url = publicRoute(rel);
          if (url) pageFiles.set(full, url);
        }
      },
    });
    if (walkResult.truncatedDir && diagnostics && !diagnostics.truncatedDir) {
      diagnostics.truncatedDir = walkResult.truncatedDir;
    }
  }

  const seenPerFeature = new Map<string, Map<string, RouteOwnershipEntry>>();

  for (const [pagePath, rel] of pageFiles) {
    if (!isPathWithinRoot(pagePath, frontendRoot)) continue;
    const route = normalizeRouteBase(rel);
    let rawPage: string;
    try {
      rawPage = readFileSync(pagePath, "utf-8");
    } catch {
      continue;
    }
    for (const spec of extractModuleImportSpecifiers(rawPage)) {
      if (
        !spec.startsWith("@modules/") &&
        !spec.startsWith("@/modules/") &&
        !spec.startsWith("./") &&
        !spec.startsWith("../")
      ) {
        continue;
      }
      // Ignore 1-segment root barrels such as "@modules/crm" or "@/modules/marketplace"
      if (spec.startsWith("@modules/") && !spec.slice("@modules/".length).includes("/")) continue;
      if (spec.startsWith("@/modules/") && !spec.slice("@/modules/".length).includes("/")) continue;

      let matchedKey: string | undefined;
      let usedAlias = false;

      if (spec.startsWith("./") || spec.startsWith("../")) {
        const resolvedRel = resolve(dirname(pagePath), spec);
        if (isPathWithinRoot(resolvedRel, modulesContainmentDir)) {
          const normRel = normalizePathForMatch(resolvedRel);
          const hit = featureRoots.find(
            fr => normRel === fr.root || normRel.startsWith(`${fr.root}/`)
          );
          if (hit) {
            matchedKey = hit.key;
            usedAlias = false;
          }
        }
      } else {
        for (const alias of aliases) {
          if (!spec.startsWith(alias.prefix)) continue;
          const resolvedImp = normalizePathForMatch(
            `${alias.targetDir}/${spec.slice(alias.prefix.length)}`
          );
          const hit = featureRoots.find(
            fr => resolvedImp === fr.root || resolvedImp.startsWith(`${fr.root}/`)
          );
          if (hit) {
            matchedKey = hit.key;
            usedAlias = true;
            break;
          }
        }

        if (!matchedKey && (spec.startsWith("@modules/") || spec.startsWith("@/modules/"))) {
          const prefix = spec.startsWith("@modules/") ? "@modules/" : "@/modules/";
          const tail = spec.slice(prefix.length);
          const fallbackResolvedAbs = resolve(modulesContainmentDir, tail);
          const fallbackResolved = normalizePathForMatch(fallbackResolvedAbs);
          const directHit = isPathWithinRoot(fallbackResolvedAbs, modulesContainmentDir)
            ? featureRoots.find(
                fr => fallbackResolved === fr.root || fallbackResolved.startsWith(`${fr.root}/`)
              )
            : undefined;
          if (directHit) {
            matchedKey = directHit.key;
            usedAlias = true;
          } else if (spec.startsWith("@modules/")) {
            const segs = tail.split("/");
            if (segs.length >= 2) {
              const fallbackHit = featureRoots.find(
                fr => fr.module.split("/").pop() === segs[0] && fr.feature === segs[1]
              );
              matchedKey = fallbackHit?.key;
              if (matchedKey) usedAlias = true;
            }
          }
        }
      }

      if (!matchedKey) continue;
      let routeMap = seenPerFeature.get(matchedKey);
      if (!routeMap) {
        routeMap = new Map();
        seenPerFeature.set(matchedKey, routeMap);
      }
      const existing = routeMap.get(route);
      if (!existing) {
        const entry: RouteOwnershipEntry = {
          route,
          pagePath,
          pagePaths: [pagePath],
          usesAlias: usedAlias,
          aliasPagePaths: usedAlias ? [pagePath] : [],
        };
        routeMap.set(route, entry);
        const list = ownershipMap.get(matchedKey) ?? [];
        list.push(entry);
        ownershipMap.set(matchedKey, list);
      } else {
        if (!existing.pagePaths.includes(pagePath)) {
          existing.pagePaths.push(pagePath);
        }
        if (usedAlias) {
          existing.usesAlias = true;
          if (!existing.aliasPagePaths) existing.aliasPagePaths = [];
          if (!existing.aliasPagePaths.includes(pagePath)) {
            existing.aliasPagePaths.push(pagePath);
          }
        }
      }
    }
  }

  return ownershipMap;
}

function extractPersistOptionsSlice(stripped: string, persistCallIdx: number): string | null {
  const afterName = skipBalancedGenerics(stripped, persistCallIdx + "persist".length);
  if (stripped[afterName] !== "(") return null;
  let i = afterName + 1;
  let parenDepth = 1;
  let braceDepth = 0;
  let bracketDepth = 0;
  let secondArgStart = -1;
  while (i < stripped.length && parenDepth > 0) {
    const ch = stripped[i];
    if (ch === "(") parenDepth++;
    else if (ch === ")") {
      parenDepth--;
      if (parenDepth === 0) {
        if (secondArgStart !== -1) {
          return stripped.slice(secondArgStart, i).trim();
        }
        return null;
      }
    } else if (ch === "{") braceDepth++;
    else if (ch === "}" && braceDepth > 0) braceDepth--;
    else if (ch === "[") bracketDepth++;
    else if (ch === "]" && bracketDepth > 0) bracketDepth--;
    else if (ch === "," && parenDepth === 1 && braceDepth === 0 && bracketDepth === 0 && secondArgStart === -1) {
      secondArgStart = i + 1;
    }
    i++;
  }
  return null;
}

// ── Frontend Scanner ──────────────────────────────────────────────

export function discoverFrontendModules(frontendRoot: string): Array<{ module: string; features: Array<{ name: string; srcPath: string; moduleRoot: string }> }> {
  const results: Array<{ module: string; features: Array<{ name: string; srcPath: string; moduleRoot: string }> }> = [];
  const modulesDir = join(frontendRoot, "src", "modules");
  if (!existsSync(modulesDir) || !isPathWithinRoot(modulesDir, frontendRoot)) return results;

  const isContainedDir = (p: string): boolean => {
    try {
      return existsSync(p) && statSync(p).isDirectory() && isPathWithinRoot(p, frontendRoot);
    } catch {
      return false;
    }
  };
  const safeListDir = (p: string): string[] => {
    try {
      return readdirSync(p);
    } catch {
      return [];
    }
  };

  for (const category of safeListDir(modulesDir).filter(d => isContainedDir(join(modulesDir, d)))) {
    // "_template" can appear either as a top-level category (modules/_template)
    // or nested one level in (modules/shared/_template) - skip both. Checking
    // only the outer loop variable here missed the nested case entirely, which
    // let the scaffold module fall through to full scanning and produce false
    // FE-002/FE-003/FE-006/FE-016 criticals against placeholder .gitkeep dirs.
    if (category === "_template") continue;
    const catDir = join(modulesDir, category);
    const directSrcDir = join(catDir, "src");

    if (isContainedDir(directSrcDir)) {
      // Standalone module (e.g. profile, docs)
      results.push({ module: category, features: [{ name: category, srcPath: directSrcDir, moduleRoot: catDir }] });
    } else if (existsSync(join(catDir, "di.ts")) && isPathWithinRoot(join(catDir, "di.ts"), frontendRoot)) {
      // Direct category module with root di.ts (e.g. venue)
      const subFeatures = safeListDir(catDir)
        .filter(d => d !== "_template" && isContainedDir(join(catDir, d)))
        .map(name => ({ name, srcPath: join(catDir, name, "src") }))
        .filter(f => isContainedDir(f.srcPath));

      if (subFeatures.length > 0) {
        results.push({
          module: category,
          features: subFeatures.map(f => ({ name: f.name, srcPath: f.srcPath, moduleRoot: catDir })),
        });
      }
    } else {
      // Category folder or modular setup (e.g. identity, monitoring, catalog)
      for (const mod of safeListDir(catDir).filter(d => isContainedDir(join(catDir, d)))) {
        if (mod === "_template") continue;
        const modDir = join(catDir, mod);
        const directModSrc = join(modDir, "src");

        if (isContainedDir(directModSrc)) {
          // Flat module (e.g. venue/facility -> venue/facility/src)
          results.push({ module: `${category}/${mod}`, features: [{ name: mod, srcPath: directModSrc, moduleRoot: modDir }] });
          continue;
        }

        // Multi-feature module: mod/ holds only shared files (di.ts, index.ts,
        // permission-constants.ts) and every real feature lives one level
        // deeper, e.g. hrms/hrms/staff-member/src, shared/auth/signin/src.
        // Each immediate subdirectory of mod/ that owns its own src/ is a
        // distinct feature; di.ts/index.ts at mod/ (moduleRoot) are shared
        // across all of them. This also subsumes the older single "core/src"
        // convention - "core" is just one subdirectory name among many here,
        // not a special case, so a mod with both a core/ and real sibling
        // features (e.g. shared/auth) no longer hides the siblings.
        const subFeatures = safeListDir(modDir)
          .filter(d => d !== "_template" && isContainedDir(join(modDir, d)))
          .map(name => ({ name, srcPath: join(modDir, name, "src") }))
          .filter(f => isContainedDir(f.srcPath));

        if (subFeatures.length > 0) {
          results.push({
            module: `${category}/${mod}`,
            features: subFeatures.map(f => ({ name: f.name, srcPath: f.srcPath, moduleRoot: modDir })),
          });
        }
      }
    }
  }
  return results;
}

export function scanFrontendFeature(
  srcPath: string,
  featureName: string,
  moduleName: string,
  depth: string,
  moduleRootDir: string = resolve(srcPath, ".."),
  context?: FrontendScanContext
): Violation[] {
  const violations: Violation[] = [];
  let idCounter = 0;
  const vid = () => `FE-V${String(++idCounter).padStart(3, "0")}`;

  const resolvedFeatureRoot = resolveFrontendRootFromSrcPath(srcPath, moduleRootDir);
  const containmentRoot = existsSync(resolvedFeatureRoot) ? resolvedFeatureRoot : moduleRootDir;
  if (!isPathWithinRoot(srcPath, containmentRoot)) {
    return violations;
  }

  const checkDir = (sub: string) => {
    const dir = join(srcPath, sub);
    if (!existsSync(dir) || !isPathWithinRoot(dir, containmentRoot)) return false;
    try {
      return readdirSync(dir).length > 0;
    } catch {
      return false;
    }
  };
  const checkFile = (sub: string, pattern: RegExp) => {
    const dir = join(srcPath, sub);
    if (!existsSync(dir) || !isPathWithinRoot(dir, containmentRoot)) return false;
    try {
      return readdirSync(dir).some(f => pattern.test(f));
    } catch {
      return false;
    }
  };

  const hasDomain = existsSync(join(srcPath, "domain"));
  const hasData = existsSync(join(srcPath, "data"));
  const UTILITY_CATEGORIES = ["docs"];
  const modPartsList = moduleName.split("/");
  const isUtilityCategory = modPartsList.some(p => UTILITY_CATEGORIES.includes(p));
  const isUtility = (!hasDomain && !hasData) ||
    (isUtilityCategory && !existsSync(join(srcPath, "domain", "entities")));

  const wantsRule = (ruleId: string): boolean =>
    !context?.rules?.length || context.rules.includes(ruleId);

  // ── FE-034: Domain-First Naming Governance ──
  if (wantsRule("FE-034")) {
    const featureBaseDir = resolve(srcPath, "..");
    const namingDirCache = context?.dirCache ?? new Map<string, CachedDirEntry[]>();
    const srcNamingWalk = findFilesFilteredDetailed(srcPath, FRONTEND_CODE_EXTS, FRONTEND_SKIP_DIRS, containmentRoot, namingDirCache);
    const localesNamingWalk = findFilesFilteredDetailed(join(featureBaseDir, "locales"), FRONTEND_CODE_EXTS, FRONTEND_SKIP_DIRS, containmentRoot, namingDirCache);
    if (srcNamingWalk.truncatedDir) {
      violations.push(createIncompleteAuditViolation(moduleName, srcNamingWalk.truncatedDir, vid(), featureName));
    } else if (localesNamingWalk.truncatedDir) {
      violations.push(createIncompleteAuditViolation(moduleName, localesNamingWalk.truncatedDir, vid(), featureName));
    }
    const namingCandidateFiles = [
      ...srcNamingWalk.files,
      ...localesNamingWalk.files,
    ];
    for (const file of namingCandidateFiles) {
      violations.push(...scanFrontendNamingFile(file, featureBaseDir, moduleName, vid, featureName));
    }
  }

  // ── Quick checks (structure) ──
  if (!isUtility) {
    if (!checkDir("domain/entities"))               violations.push({ id: vid(), severity: "critical", module: moduleName, feature: featureName, rule: "FE-001: Entity", file: join(srcPath, "domain", "entities"), message: "No entity class in domain/entities/", fix: "Create a domain entity class in src/domain/entities/" });
    if (!checkFile("domain/interfaces", /^I.*Service/)) violations.push({ id: vid(), severity: "critical", module: moduleName, feature: featureName, rule: "FE-002: IService", file: join(srcPath, "domain", "interfaces"), message: "No IService interface in domain/interfaces/", fix: "Create IService interface in src/domain/interfaces/" });
    if (!checkFile("domain/interfaces", /^I.*Repository/)) violations.push({ id: vid(), severity: "critical", module: moduleName, feature: featureName, rule: "FE-003: IRepository", file: join(srcPath, "domain", "interfaces"), message: "No IRepository interface in domain/interfaces/", fix: "Create IRepository interface in src/domain/interfaces/" });
    if (!checkDir("data/models"))                   violations.push({ id: vid(), severity: "critical", module: moduleName, feature: featureName, rule: "FE-004: Models", file: join(srcPath, "data", "models"), message: "No data models in data/models/", fix: "Create DTO models in src/data/models/" });
    if (!checkDir("data/mappers"))                  violations.push({ id: vid(), severity: "warning", module: moduleName, feature: featureName, rule: "FE-005: Mapper", file: join(srcPath, "data", "mappers"), message: "No mapper in data/mappers/", fix: "Create mapper with static toEntity() in src/data/mappers/" });
    if (!checkDir("data/services"))                 violations.push({ id: vid(), severity: "critical", module: moduleName, feature: featureName, rule: "FE-006: Service", file: join(srcPath, "data", "services"), message: "No service implementation in data/services/", fix: "Create service class in src/data/services/" });
    if (!checkDir("data/repositories"))             violations.push({ id: vid(), severity: "critical", module: moduleName, feature: featureName, rule: "FE-007: Repository", file: join(srcPath, "data", "repositories"), message: "No repository implementation in data/repositories/", fix: "Create repository class in src/data/repositories/" });

    const hasModuleLevelViews = existsSync(join(moduleRootDir, "presentation", "views")) || existsSync(join(moduleRootDir, "presentation", "components"));
    const hasModuleLevelViewModels = existsSync(join(moduleRootDir, "presentation", "viewmodels")) || existsSync(join(moduleRootDir, "presentation", "hooks"));
    const hasHooksOnly = checkDir("presentation/hooks") && !checkDir("presentation/views") && !checkDir("presentation/components");

    if (!checkDir("presentation/viewmodels") && !checkDir("presentation/hooks") && !hasModuleLevelViewModels) {
      violations.push({
        id: vid(), severity: "critical", module: moduleName, feature: featureName, rule: "FE-008: ViewModel",
        file: join(srcPath, "presentation", "viewmodels"),
        contributingFiles: [
          join(srcPath, "presentation", "hooks"),
          join(moduleRootDir, "presentation", "viewmodels"),
          join(moduleRootDir, "presentation", "hooks"),
        ],
        message: "No viewmodel hook in presentation/viewmodels/ or presentation/hooks/",
        fix: "Create useXxxViewModel hook in src/presentation/viewmodels/",
      });
    }
    if (!checkDir("presentation/views") && !checkDir("presentation/components") && !hasModuleLevelViews && !hasHooksOnly) {
      violations.push({
        id: vid(), severity: "critical", module: moduleName, feature: featureName, rule: "FE-009: View",
        file: join(srcPath, "presentation", "views"),
        contributingFiles: [
          join(srcPath, "presentation", "components"),
          join(srcPath, "presentation", "hooks"),
          join(moduleRootDir, "presentation", "views"),
          join(moduleRootDir, "presentation", "components"),
        ],
        message: "No view component in presentation/views/ or presentation/components/",
        fix: "Create view component in src/presentation/views/",
      });
    }
  }

  if (depth === "quick") return violations;


  // ── Standard checks (import violations) ──
  const scanFilesForImport = (dir: string, pattern: RegExp): Array<{ file: string; line: number; text: string }> => {
    const hits: Array<{ file: string; line: number; text: string }> = [];
    const fullDir = join(srcPath, dir);
    if (!existsSync(fullDir)) return hits;
    const importWalk = findFilesFilteredDetailed(fullDir, [".ts", ".tsx"], FRONTEND_SKIP_DIRS, containmentRoot, context?.dirCache);
    if (importWalk.truncatedDir) {
      violations.push(createIncompleteAuditViolation(moduleName, importWalk.truncatedDir, vid(), featureName));
    }
    const files = importWalk.files.filter(
      (f) => !f.includes("__tests__") && !f.includes(".test.") && !f.includes(".spec.")
    );
    const importStmtRe = /(?:^|\n)\s*import\s+(?:type\s+)?[\s\S]*?(?:\bfrom\s+["'][^"']+["']|["'][^"']+["'])\s*;?/g;
    for (const filePath of files) {
      if (!isPathWithinRoot(filePath, containmentRoot)) continue;
      let raw: string;
      try {
        raw = readFileSync(filePath, "utf-8");
      } catch {
        continue;
      }
      const stripped = stripTsComments(raw);
      const rawLines = raw.split(/\r?\n/);
      const matchedLines = new Set<number>();

      importStmtRe.lastIndex = 0;
      let stmtMatch: RegExpExecArray | null;
      while ((stmtMatch = importStmtRe.exec(stripped)) !== null) {
        const collapsed = stmtMatch[0].replace(/\s+/g, " ").trim();
        if (pattern.test(collapsed)) {
          const offset = stmtMatch.index + (stmtMatch[0].startsWith("\n") ? 1 : 0);
          const lineNum = getLineNumberAtOffset(stripped, offset);
          matchedLines.add(lineNum);
          hits.push({ file: filePath, line: lineNum, text: collapsed });
        }
      }

      stripped.split(/\r?\n/).forEach((line, idx) => {
        const lineNum = idx + 1;
        if (!matchedLines.has(lineNum) && pattern.test(line)) {
          hits.push({ file: filePath, line: lineNum, text: (rawLines[idx] ?? line).trim() });
        }
      });
    }
    return hits;
  };

  if (!isUtility && wantsRule("FE-011")) {
    // VM->ApiService
    for (const hit of scanFilesForImport("presentation/viewmodels", /import.*(?:IApiService|getModuleApiService|api-factory)/)) {
      violations.push({ id: vid(), severity: "critical", module: moduleName, feature: featureName, rule: "FE-011: VM→ApiService", message: "ViewModel directly imports IApiService or api-factory", file: hit.file, line: hit.line, actual: hit.text, fix: "Use repository from DI container instead of direct API calls" });
    }
    // VM->ConcreteData (Dependency Inversion check)
    for (const hit of scanFilesForImport("presentation/viewmodels", /import.*(?:\/data\/services\/|\/data\/repositories\/|\/data\/mappers\/|\/data\/models\/)/)) {
      violations.push({ id: vid(), severity: "critical", module: moduleName, feature: featureName, rule: "FE-011: VM→ConcreteData", message: "ViewModel directly imports concrete service, repository, model or mapper from data layer (violates DIP)", file: hit.file, line: hit.line, actual: hit.text, fix: "Depend only on domain interfaces (IRepository/IService) and retrieve them from the DI container" });
    }
  }

  const featureDataDirNorm = resolve(join(srcPath, "data")).replace(/\\/g, "/");
  const isDirectDataLayerHit = (hit: { file: string; text: string }): boolean => {
    if (/import.*(?:\/src\/data\/|\/data\/(?:services|repositories|models|mappers)\/|\/services\/|\/repositories\/)/.test(hit.text)) {
      return true;
    }
    const relSpec = /\bfrom\s+["'](\.[^"']+)["']/.exec(hit.text)?.[1];
    if (!relSpec) return false;
    const resolvedTarget = resolve(dirname(hit.file), relSpec).replace(/\\/g, "/");
    return resolvedTarget === featureDataDirNorm || resolvedTarget.startsWith(`${featureDataDirNorm}/`);
  };

  if (wantsRule("FE-012")) {
    // View->Data (also catches relative ../../data/<file> imports resolving into the feature's data/ directory while excluding presentation static data & domain/models)
    for (const hit of scanFilesForImport("presentation/views", /import.*(?:\/src\/data\/|\/data\/|\/services\/|\/repositories\/)/)) {
      if (!isDirectDataLayerHit(hit)) continue;
      violations.push({ id: vid(), severity: "critical", module: moduleName, feature: featureName, rule: "FE-012: View→Data", message: "View directly imports from data layer", file: hit.file, line: hit.line, actual: hit.text, fix: "Views should only use viewmodel hooks, not data layer directly" });
    }

    // Component->Data (Dialogs and custom components checks!)
    for (const hit of scanFilesForImport("presentation/components", /import.*(?:\/src\/data\/|\/data\/|\/services\/|\/repositories\/)/)) {
      if (!isDirectDataLayerHit(hit)) continue;
      violations.push({ id: vid(), severity: "critical", module: moduleName, feature: featureName, rule: "FE-012: Component→Data", message: "Component directly imports from data layer", file: hit.file, line: hit.line, actual: hit.text, fix: "Components should receive data through props or ViewModels, and never perform direct data fetching" });
    }
  }

  // Component/View -> ApiService
  if (wantsRule("FE-011")) {
    for (const hit of scanFilesForImport("presentation/components", /import.*(?:IApiService|getModuleApiService|api-factory)/)) {
      violations.push({ id: vid(), severity: "critical", module: moduleName, feature: featureName, rule: "FE-011: Component→ApiService", message: "Component directly imports IApiService or api-factory", file: hit.file, line: hit.line, actual: hit.text, fix: "Components should delegate data operations to ViewModels or props" });
    }
    for (const hit of scanFilesForImport("presentation/views", /import.*(?:IApiService|getModuleApiService|api-factory)/)) {
      violations.push({ id: vid(), severity: "critical", module: moduleName, feature: featureName, rule: "FE-011: View→ApiService", message: "View directly imports IApiService or api-factory", file: hit.file, line: hit.line, actual: hit.text, fix: "Views should only interact with ViewModels, never with API service directly" });
    }
  }

  // View->DI (Dumb Views accessing container/DI layer directly)
  if (wantsRule("FE-018")) {
    for (const hit of scanFilesForImport("presentation/views", /import.*(?:\/di\b|\bdi\b|systemContainer|identityContainer|\b(?!ResponsiveContainer\b|ChartContainer\b|TableContainer\b|PageContainer\b|\w*DialogsContainer\b)\w+Container\b)/)) {
      violations.push({
        id: vid(),
        severity: "critical",
        module: moduleName,
        feature: featureName,
        rule: "FE-018: View→DI",
        message: "View directly imports or accesses Dependency Injection (DI) container (violates MVVM)",
        file: hit.file,
        line: hit.line,
        actual: hit.text,
        fix: "Views must retrieve data/operations from ViewModel hooks or props, and never access DI directly"
      });
    }

    // Component->DI (Dumb Components accessing container/DI layer directly)
    for (const hit of scanFilesForImport("presentation/components", /import.*(?:\/di\b|\bdi\b|systemContainer|identityContainer|\b(?!ResponsiveContainer\b|ChartContainer\b|TableContainer\b|PageContainer\b|\w*DialogsContainer\b)\w+Container\b)/)) {
      violations.push({
        id: vid(),
        severity: "critical",
        module: moduleName,
        feature: featureName,
        rule: "FE-018: Component→DI",
        message: "Custom component directly imports or accesses Dependency Injection (DI) container (violates MVVM)",
        file: hit.file,
        line: hit.line,
        actual: hit.text,
        fix: "Components must retrieve data/operations from ViewModel hooks or props, and never access DI directly"
      });
    }
  }

  // ── FE-018: Frontend Cross-Module Reference check (leakage audit) ──
  const modParts = moduleName.split("/");
  const modCategory = modParts[0];
  const modSubModule = modParts[1];
  const modAlias = modSubModule || modCategory;
  const ALLOWED_SHARED_SEGMENTS = new Set(["di", "core", "index", "locales", "permissions", "permission-constants", "shared", "types"]);

  let inferredFrontendRoot = srcPath;
  while (inferredFrontendRoot && basename(inferredFrontendRoot) !== "modules" && inferredFrontendRoot !== resolve(inferredFrontendRoot, "..")) {
    inferredFrontendRoot = resolve(inferredFrontendRoot, "..");
  }
  if (basename(inferredFrontendRoot) === "modules") {
    inferredFrontendRoot = resolve(inferredFrontendRoot, "..", "..");
  }

  const needsFrontendFilesWalk =
    wantsRule("FE-018") ||
    wantsRule("FE-031") ||
    wantsRule("FE-037") ||
    (depth === "deep" &&
      ["FE-020", "FE-023", "FE-025", "FE-026", "FE-027", "FE-030", "FE-033"].some(wantsRule));
  let frontendFiles: string[] = [];
  if (needsFrontendFilesWalk) {
    const feImportWalk = findFilesFilteredDetailed(srcPath, [".ts", ".tsx"], FRONTEND_SKIP_DIRS, containmentRoot, context?.dirCache);
    if (feImportWalk.truncatedDir) {
      violations.push(createIncompleteAuditViolation(moduleName, feImportWalk.truncatedDir, vid(), featureName));
    }
    frontendFiles = feImportWalk.files
      .filter((f) => !f.includes("__tests__") && !f.includes(".test.") && !f.includes(".spec."));
  }
  if (wantsRule("FE-018")) {
  const multiLineFromRe = /\bimport\s+(?:type\s+)?[\s\S]*?\bfrom\s+["']([^"']+)["']/g;
  for (const filePath of frontendFiles) {
    if (!isPathWithinRoot(filePath, containmentRoot)) continue;
    let content: string;
    try {
      content = readFileSync(filePath, "utf-8");
    } catch {
      continue;
    }
    const stripped = stripTsComments(content);
    const rawLines = content.split(/\r?\n/);

    multiLineFromRe.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = multiLineFromRe.exec(stripped)) !== null) {
      const importPath = m[1];
      const lineNum = getLineNumberAtOffset(stripped, m.index);
      const rawLine = m[0].replace(/\s+/g, " ").trim();

      if (importPath.startsWith("@modules/")) {
        const importParts = importPath.substring("@modules/".length).split("/");
        const importModule = importParts[0];
        const importSubModule = importParts[1];

        if (importModule !== modAlias && importModule !== modCategory) {
          violations.push({
            id: vid(),
            severity: "critical",
            module: moduleName,
            feature: featureName,
            rule: "FE-018: Cross-Module Reference",
            message: `File ${basename(filePath)} imports from another module category: '${importModule}' (expected '${modAlias}')`,
            file: filePath,
            line: lineNum,
            actual: rawLine,
            fix: "Move shared components/logic to @core/ or communicate via public hooks in @core"
          });
        } else if (
          featureName &&
          importSubModule &&
          importSubModule !== featureName &&
          !ALLOWED_SHARED_SEGMENTS.has(importSubModule) &&
          !importSubModule.endsWith(".endpoints") &&
          !importSubModule.includes("endpoints")
        ) {
          violations.push({
            id: vid(),
            severity: "critical",
            module: moduleName,
            feature: featureName,
            rule: "FE-018: Cross-Module Reference",
            message: `File ${basename(filePath)} directly imports from another sub-module: '${importSubModule}' (should use shared/types barrel or DI container)`,
            file: filePath,
            line: lineNum,
            actual: rawLine,
            fix: `Share contracts through @modules/${importModule}/shared or @modules/${importModule}/types instead of importing concrete sibling sub-modules directly.`
          });
        }
      } else if (importPath.startsWith("@/modules/")) {
        const targetAbs = resolve(join(inferredFrontendRoot, "src", importPath.slice(2)));
        const relToModRoot = relative(moduleRootDir, targetAbs).replace(/\\/g, "/");
        if (relToModRoot === ".." || relToModRoot.startsWith("../")) {
          violations.push({
            id: vid(),
            severity: "critical",
            module: moduleName,
            feature: featureName,
            rule: "FE-018: Cross-Module Reference",
            message: `File ${basename(filePath)} imports across module boundaries via alias '${importPath}'`,
            file: filePath,
            line: lineNum,
            actual: rawLine,
            fix: "Move shared components/logic to @core/ or use lazy module bridges in @core/services/module-bridges"
          });
        } else {
          const relToSrcPath = relative(srcPath, targetAbs).replace(/\\/g, "/");
          const isInsideOwnFeature = relToSrcPath !== ".." && !relToSrcPath.startsWith("../");
          if (!isInsideOwnFeature) {
            const seg = relToModRoot.split("/")[0]?.replace(/\.tsx?$/, "") || "";
            if (
              featureName &&
              seg &&
              seg !== featureName &&
              !ALLOWED_SHARED_SEGMENTS.has(seg) &&
              !seg.endsWith(".endpoints") &&
              !seg.includes("endpoints")
            ) {
              violations.push({
                id: vid(),
                severity: "critical",
                module: moduleName,
                feature: featureName,
                rule: "FE-018: Cross-Module Reference",
                message: `File ${basename(filePath)} directly imports from another sub-module via '@/modules/': '${seg}'`,
                file: filePath,
                line: lineNum,
                actual: rawLine,
                fix: "Share contracts through shared/ or types.ts barrel instead of importing concrete sibling sub-modules directly."
              });
            }
          }
        }
      } else if (importPath.startsWith(".")) {
        const absoluteImportPath = resolve(join(filePath, ".."), importPath);
        const relToModRoot = relative(moduleRootDir, absoluteImportPath).replace(/\\/g, "/");
        if ((relToModRoot === ".." || relToModRoot.startsWith("../")) && absoluteImportPath.replace(/\\/g, "/").includes("/src/modules/")) {
          violations.push({
            id: vid(),
            severity: "critical",
            module: moduleName,
            feature: featureName,
            rule: "FE-018: Cross-Module Reference",
            message: `File ${basename(filePath)} relatively imports from another module area: '${importPath}'`,
            file: filePath,
            line: lineNum,
            actual: rawLine,
            fix: "Move shared components/logic to @core/ or communicate via public hooks in @core"
          });
        }
      }
    }
  }
  }

  if (!existsSync(join(moduleRootDir, "index.ts"))) {
    violations.push({ id: vid(), severity: "info", module: moduleName, feature: featureName, rule: "FE-015: Barrel Export", message: "No index.ts barrel export at module root", file: join(moduleRootDir, "index.ts"), fix: "Create index.ts re-exporting public API" });
  }

  // moduleRootDir is resolved explicitly by discoverFrontendModules, which
  // knows the real category/mod boundary at discovery time - not re-derived
  // here by counting ".." hops off srcPath. That guesswork broke as soon as a
  // module had more than one possible nesting shape (flat mod/src vs
  // mod/core/src vs the multi-feature mod/<feature>/src layout), since those
  // can't be told apart from srcPath alone.
  if (!existsSync(join(moduleRootDir, "di.ts")) && !isUtility) {
    violations.push({ id: vid(), severity: "critical", module: moduleName, feature: featureName, rule: "FE-016: DI Container", message: "No di.ts dependency injection container at module root", file: join(moduleRootDir, "di.ts"), fix: "Create di.ts to register module services and repositories" });
  }

  // ── TanStack Router Page Route Audit (Page -> View split) ──
  const frontendRoot = resolvedFeatureRoot;

  if (existsSync(frontendRoot) && !context?.skipPageRoutes) {
    const pageCandidateSet = new Set<string>();
    const folderMatchedPages = new Set<string>();
    const aliasOwnedPages = new Set<string>();
    const rootDir = join(frontendRoot, "src", "routes");
    const nameLower = featureName.toLowerCase();
    const pluralLower = `${nameLower}s`;
    const tsconfigPath = join(frontendRoot, "tsconfig.json");
    const hasTsconfigContainment = existsSync(tsconfigPath) && isPathWithinRoot(tsconfigPath, containmentRoot);

    if (existsSync(rootDir)) {
      const pagesWalk = walkBoundedDirectories({
        rootDir,
        containmentRoot,
        dirCache: context?.dirCache,
        onFile: (fullPath, _parentDir, entryName) => {
          const folderName = /\.tsx?$/.test(entryName) ? publicRoute(relative(rootDir, fullPath))?.split("/").at(-1) : undefined;
          if (folderName?.toLowerCase() === nameLower || folderName?.toLowerCase() === pluralLower) {
            pageCandidateSet.add(fullPath);
            folderMatchedPages.add(fullPath);
          }
        },
      });
      if (pagesWalk.truncatedDir) {
        violations.push(createIncompleteAuditViolation(moduleName, pagesWalk.truncatedDir, vid(), featureName));
      }
    }

    for (const entry of context?.routeOwnershipMap?.get(`${moduleName}::${featureName}`) ?? []) {
      const aliasSet = entry.aliasPagePaths ? new Set(entry.aliasPagePaths) : null;
      for (const ownedPagePath of entry.pagePaths) {
        if (isPathWithinRoot(ownedPagePath, containmentRoot)) {
          pageCandidateSet.add(ownedPagePath);
          const pageUsesAlias = aliasSet ? aliasSet.has(ownedPagePath) : Boolean(entry.usesAlias);
          if (pageUsesAlias) {
            aliasOwnedPages.add(ownedPagePath);
          }
        }
      }
    }

    const splitPolicy = pageCandidateSet.size > 0 ? routeSplitPolicy(frontendRoot) : "disabled";
    for (const pagePath of pageCandidateSet) {
      if (existsSync(pagePath) && isPathWithinRoot(pagePath, containmentRoot)) {
        const aliasContributing =
          !folderMatchedPages.has(pagePath) &&
          aliasOwnedPages.has(pagePath) &&
          hasTsconfigContainment
            ? [tsconfigPath]
            : undefined;
        const content = stripTsComments(readFileSync(pagePath, "utf-8"));
        if (content.includes("import ") && /import.*(?:\/data\/|\/services\/|\/repositories\/|\/models\/|\/viewmodels\/)/.test(content)) {
          violations.push({
            id: vid(),
            severity: "critical",
            module: moduleName,
            feature: featureName,
            rule: "FE-017: Page→Data",
            message: "TanStack Router page route directly imports from data, repository, or viewmodel layers (violates Page->View split)",
            file: pagePath,
            ...(aliasContributing ? { contributingFiles: aliasContributing } : {}),
            fix: "Move data/logic imports to the View or ViewModel; route entries should only import the View component"
          });
        }
        if (/import.*(?:IApiService|getModuleApiService|api-factory)/.test(content)) {
          violations.push({
            id: vid(),
            severity: "critical",
            module: moduleName,
            feature: featureName,
            rule: "FE-017: Page→ApiService",
            message: "TanStack Router page route directly imports API service or factory (violates Page->View split)",
            file: pagePath,
            ...(aliasContributing ? { contributingFiles: aliasContributing } : {}),
            fix: "TanStack Router route pages should be clean entry points that dynamic load the View layer"
          });
        }
        // FE-022: TanStack Router Page Route Code Splitting (lazy loading)
        const viewImports = content.matchAll(/\bimport\s+(?!type\b)([\w\s{},*]+?)\s+from\s+["'][^"']*?(?:\/views\/|\bView\b)[^"']*["']/g);
        const loadsView = [...viewImports].some(([, names]) => {
          const clause = names.trim();
          if (!clause.startsWith("{")) return true;
          return clause.slice(1, -1).split(",").some(part => part.trim() && !/^\s*type\s+/.test(part));
        });
        if (loadsView && !splitsRouteComponent(splitPolicy, content)) {
          violations.push({
            id: vid(),
            severity: "warning",
            module: moduleName,
            feature: featureName,
            rule: "FE-022: Page Code Splitting",
            message: `TanStack Router route page ${basename(pagePath)} statically imports the View component (violates performance splitting boundaries)`,
            file: pagePath,
            ...(aliasContributing ? { contributingFiles: aliasContributing } : {}),
            fix: "Enable TanStack Router autoCodeSplitting and include component in route codeSplitGroupings or the default split plan, or isolate the view with React.lazy"
          });
        }
      }
    }
  }

  // ── FE-019: Shared UI Component Mandate (verify views/components do not use raw form HTML elements) ──
  const viewsPath = join(srcPath, "presentation", "views");
  const componentsPath = join(srcPath, "presentation", "components");
  const allViews = [...findFiles(viewsPath, ".tsx"), ...findFiles(componentsPath, ".tsx")].filter(f => !f.includes(".test.") && !f.includes(".spec."));
  for (const file of allViews) {
    const content = readFileSync(file, "utf-8");
    if (content.includes("// UI-EXCEPTION: compact studio layout")) continue;
    const lines = content.split(/\r?\n/);
    lines.forEach((line, idx) => {
      const trimmed = line.trim();
      if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) return;
      const match = line.match(/<(input|button|select|textarea|dialog)\b/);
      if (match) {
        violations.push({
          id: vid(),
          severity: "warning",
          module: moduleName,
          feature: featureName,
          rule: "FE-019: Shared UI Component",
          message: `File ${basename(file)} uses raw HTML element <${match[1]}> (violates Shared UI Component Mandate)`,
          file,
          line: idx + 1,
          actual: line.trim(),
          fix: `Use design system component from '@core/ui/*' (e.g. <Input>, <Button>, <Select>, <Textarea>, <Dialog>)`
        });
      }
    });
  }

  // ── FE-021: Zustand API Cache Violation (Zustand stores should only hold client UI/Auth state, not server data) ──
  if (existsSync(frontendRoot)) {
    const coreStore = join(frontendRoot, "src", "core", "store");
    if (existsSync(coreStore)) {
      for (const file of readdirSync(coreStore).filter(f => /\.ts$/.test(f))) {
        const filePath = join(coreStore, file);
        const content = readFileSync(filePath, "utf-8");
        if (content.includes("create<") && (content.includes("[]") || content.includes("Array<")) && !content.includes("Permissions") && !content.includes("roles")) {
          violations.push({
            id: vid(),
            severity: "warning",
            module: moduleName,
            feature: featureName,
            rule: "FE-021: Zustand API Cache",
            message: `Zustand store in ${file} appears to store raw server list data (violates server state encapsulation)`,
            file: filePath,
            fix: "Store server-side state in TanStack Query caching layer, not Zustand client stores"
          });
        }
      }
    }
  }

  // ── FE-031: Zustand Persist Server State / Un-Scoped Storage ──
  for (const filePath of frontendFiles) {
    if (filePath.includes("node_modules") || filePath.includes("build") || filePath.includes(".next") || filePath.includes(".test.") || filePath.includes(".spec.") || filePath.endsWith(".d.ts")) continue;
    const raw = readFileSync(filePath, "utf-8");
    if (hasArchException(raw)) continue;
    const strippedComments = stripTsComments(raw);
    if (!/import\s+(?!type\b)\{[^}]*\bpersist\b[^}]*\}\s*from\s*["']zustand(?:\/middleware)?["']/.test(strippedComments)) continue;

    let persistCallIndex = -1;
    for (const pm of strippedComments.matchAll(/\bpersist\b/g)) {
      const idx = pm.index ?? -1;
      if (idx < 0) continue;
      const after = skipBalancedGenerics(strippedComments, idx + "persist".length);
      if (strippedComments[after] === "(") {
        persistCallIndex = idx;
        break;
      }
    }
    if (persistCallIndex < 0) continue;

    const optionsSlice = extractPersistOptionsSlice(strippedComments, persistCallIndex) ?? "";
    const persistLine = strippedComments.slice(0, persistCallIndex).split("\n").length;

    const hasServerCoupling =
      /(?:from\s+["'][^"']*\/data\/(?:repositories|services)\/|from\s+["'][^"']*\.\.\/(?:repositories|services)\/|from\s+["'][^"']*\/di["']|\bget[A-Z]\w*Container\b|\bfetch\s*\(|\baxios(?:\.\w+|\s*\()|from\s+["']axios["']|\bsync\w*To(?:Server|Backend)\b|\bhydrateFrom(?:Server|Backend)\w*\b|\bserverHydrationInFlight\b|\bisServerHydrated\b)/.test(strippedComments) ||
      /\b\w+(?:Repository|Service)\b/.test(strippedComments);

    const hasDomainCollection = /\b\w+\s*:\s*(?:[A-Z]\w*\[\]|Array\s*<[^>]+>|Record\s*<\s*string\s*,\s*[A-Z]\w*[^>]*>)/.test(strippedComments);
    const hasTenantScopedStorage = /storage\s*:\s*[^,}]*(?:tenant|scope)/i.test(optionsSlice) ||
      (/createJSONStorage\s*\([^)]*(?:tenant|scope)/i.test(optionsSlice));
    const hasDynamicTenantName = /name\s*:\s*(?:`[^`]*\$\{[^}]*(?:tenant|scope)[^}]*\}[^`]*`|[^,}]*(?:tenant|scope)\w*\s*\()/i.test(optionsSlice);
    const hasStaticName = /name\s*:\s*(?:"[^"]+"|'[^']+'|`[^`$]+`)/.test(optionsSlice) && !hasDynamicTenantName;

    if (hasServerCoupling || (hasDomainCollection && hasStaticName && !hasTenantScopedStorage)) {
      violations.push({
        id: vid(),
        severity: "critical",
        module: moduleName,
        feature: featureName,
        rule: "FE-031: Zustand Persist Server State",
        message: `Zustand persist() store in ${basename(filePath)} persists server state or un-scoped domain collections without tenantId isolation`,
        file: filePath,
        line: persistLine,
        expected: "TanStack Query v5 for server state; tenant-scoped storage keys for client-only preferences",
        actual: hasServerCoupling ? "Server/repository/container coupling inside persist() store" : "Domain collection with static non-tenant storage key",
        fix: "Move server state to TanStack Query v5 (useQuery/useMutation) and scope any client-only persisted preferences by tenantId/userId."
      });
    }
  }

  // ── FE-032: Route-to-Submodule 1:1 Ownership ──
  if (!context?.skipRouteOwnership) {
    const ownershipMap = context?.routeOwnershipMap ?? (existsSync(resolvedFeatureRoot) ? buildFrontendRouteOwnershipMap(resolvedFeatureRoot) : undefined);
    const routeEntries = ownershipMap?.get(`${moduleName}::${featureName}`);
    if (routeEntries && routeEntries.length >= 2) {
      const usesTsconfigAlias = routeEntries.some(e => e.usesAlias);
      const tsconfigPath = join(resolvedFeatureRoot, "tsconfig.json");
      violations.push({
        id: vid(),
        severity: "warning",
        module: moduleName,
        feature: featureName,
        rule: "FE-032: Route-to-Submodule 1:1 Ownership",
        message: `Sub-module '${moduleName}/${featureName}' is directly imported by ${routeEntries.length} distinct base routes (${routeEntries.map(e => e.route).sort().join(", ")})`,
        file: routeEntries[1]?.pagePath ?? routeEntries[0]?.pagePath,
        contributingFiles: Array.from(
          new Set([
            ...routeEntries.flatMap(e => e.pagePaths),
            ...(usesTsconfigAlias ? [tsconfigPath] : []),
          ])
        ),
        expected: "1 normalized base route per sub-module",
        actual: routeEntries.map(e => e.route).sort().join(", "),
        fix: "Extract each secondary route's domain/data/presentation into its own dedicated sub-module."
      });
    }
  }

  // ── FE-037: Tailwind v4 Compatibility & Light-Mode Contrast Guard ────────
  for (const filePath of frontendFiles) {
    if (filePath.includes("node_modules") || filePath.includes("build") || filePath.includes(".next") || filePath.includes(".test.") || filePath.includes(".spec.") || filePath.endsWith(".d.ts")) continue;
    violations.push(...scanFrontendTailwindContrastFile(filePath, moduleName, vid, featureName));
  }

  if (depth === "standard") return violations;

  // ── Deep checks ──
  if (!isUtility) {
    const entitiesDir = join(srcPath, "domain", "entities");
    if (existsSync(entitiesDir)) {
      for (const file of readdirSync(entitiesDir).filter(f => /\.ts$/.test(f) && f !== "index.ts" && !/Requests?\.ts$/i.test(f) && !/Error\.ts$/i.test(f))) {
        const content = readFileSync(join(entitiesDir, file), "utf-8");
        if (!content.includes("class ") || content.includes("extends Error")) continue;
        if (!content.includes("constructor(") || !content.includes("copyWith(")) {
          violations.push({ id: vid(), severity: "warning", module: moduleName, feature: featureName, rule: "FE-010: Entity Pattern", message: `Entity ${file} missing constructor() or copyWith()`, file: join(entitiesDir, file), fix: "Add constructor(private readonly data: XData) and copyWith(updates)" });
        }
      }
    }
  }

  const servicesDir = join(srcPath, "data", "services");
  if (existsSync(servicesDir)) {
    for (const file of readdirSync(servicesDir).filter(f => /\.ts$/.test(f))) {
      const content = readFileSync(join(servicesDir, file), "utf-8");
      if (content.includes("class ") && !content.includes("IApiService")) {
        violations.push({ id: vid(), severity: "warning", module: moduleName, feature: featureName, rule: "FE-013: Service DI", message: `Service ${file} doesn't inject IApiService`, file: join(servicesDir, file), fix: "Constructor should accept IApiService parameter" });
      }
    }
  }

  if (wantsRule("FE-020")) {
    for (const file of frontendFiles) {
      const issue = frontendLengthFinding(file, relative(srcPath, file), moduleName, vid, featureName);
      if (issue) violations.push(issue);
    }
  }

  // ── FE-023: Raw Axios/Fetch Usage ──
  for (const filePath of frontendFiles) {
    if (filePath.includes("node_modules") || filePath.includes("build") || filePath.includes(".next") || filePath.includes(".test.") || filePath.includes(".spec.")) continue;
    const normPath = filePath.replace(/\\/g, "/");
    if (normPath.includes("core/network") || normPath.includes("api-endpoints")) continue;
    const content = readFileSync(filePath, "utf-8");
    const lines = content.split(/\r?\n/);
    const reportedLines = new Set<number>();
    lines.forEach((line, idx) => {
      const trimmed = line.trim();
      if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) return;
      if (trimmed.includes("axios.") || /\baxios\(/.test(trimmed) || trimmed.startsWith("import axios")) {
        reportedLines.add(idx + 1);
        violations.push({
          id: vid(),
          severity: "critical",
          module: moduleName,
          feature: featureName,
          rule: "FE-023: Raw Network Call",
          message: `File ${basename(filePath)} directly uses raw fetch or axios (violates IApiService abstraction)`,
          file: filePath,
          line: idx + 1,
          actual: trimmed,
          fix: "Use the injected IApiService or core API client instead of raw HTTP calls to guarantee interceptor compliance"
        });
      }
    });
    if (/\bfetch\s*\(/.test(content)) {
      const codeStripped = stripTypeScriptCommentsAndStrings(content);
      const localFetchBound = hasLocalFetchBinding(codeStripped);
      RAW_FETCH_CALL_RE.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = RAW_FETCH_CALL_RE.exec(codeStripped)) !== null) {
        if (!isGlobalFetchCall(codeStripped, m, localFetchBound)) continue;
        const lineNum = codeStripped.slice(0, m.index).split("\n").length;
        if (reportedLines.has(lineNum)) continue;
        reportedLines.add(lineNum);
        violations.push({
          id: vid(),
          severity: "critical",
          module: moduleName,
          feature: featureName,
          rule: "FE-023: Raw Network Call",
          message: `File ${basename(filePath)} directly uses raw fetch or axios (violates IApiService abstraction)`,
          file: filePath,
          line: lineNum,
          actual: (lines[lineNum - 1] ?? m[0]).trim(),
          fix: "Use the injected IApiService or core API client instead of raw HTTP calls to guarantee interceptor compliance"
        });
      }
    }
  }

  // ── FE-024: Component Hook Call ──
  const viewsPathLoc = join(srcPath, "presentation", "views");
  const componentsPathLoc = join(srcPath, "presentation", "components");
  const viewAndComponentFiles = [...findFiles(viewsPathLoc, ".tsx"), ...findFiles(componentsPathLoc, ".tsx")].filter(f => !f.includes(".test.") && !f.includes(".spec."));
  for (const file of viewAndComponentFiles) {
    const content = readFileSync(file, "utf-8");
    const lines = content.split(/\r?\n/);
    lines.forEach((line, idx) => {
      const trimmed = line.trim();
      if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) return;
      if (trimmed.includes("useQuery(") || trimmed.includes("useMutation(")) {
        violations.push({
          id: vid(),
          severity: "critical",
          module: moduleName,
          feature: featureName,
          rule: "FE-024: Component Hook Call",
          message: `File ${basename(file)} directly calls useQuery or useMutation (violates MVVM separation)`,
          file,
          line: idx + 1,
          actual: trimmed,
          fix: "Retrieve all query and mutation logic inside a presentation ViewModel hook and consume it in the View"
        });
      }
    });
  }

  // ── FE-025: Hook File Naming & Authenticity ──
  const viewModelsPathLoc = join(srcPath, "presentation", "viewmodels");
  if (existsSync(viewModelsPathLoc)) {
    const vmFiles = [...findFiles(viewModelsPathLoc, ".ts"), ...findFiles(viewModelsPathLoc, ".tsx")]
      .filter(f => basename(f) !== "index.ts" && !f.includes(".test.") && !f.includes(".spec."));
    for (const vmFile of vmFiles) {
      const fileBase = basename(vmFile);
      const relVm = vmFile.slice(viewModelsPathLoc.length + 1).replace(/\\/g, "/");
      const isTopLevel = !relVm.includes("/");
      const raw = readFileSync(vmFile, "utf-8");
      if (hasArchException(raw)) continue;

      if (!fileBase.startsWith("use")) {
        if (isTopLevel) {
          violations.push({
            id: vid(),
            severity: "warning",
            module: moduleName,
            feature: featureName,
            rule: "FE-025: Hook File Naming",
            message: `ViewModel file '${fileBase}' in presentation/viewmodels does not start with the 'use' prefix`,
            file: vmFile,
            fix: "Rename the viewmodel file and function to use the standard 'use' hook prefix (e.g. useXxxViewModel.ts)"
          });
        }
        continue;
      }

      const stripped = stripTypeScriptCommentsAndStrings(raw);
      const barrelCheck = stripped
        .replace(/import\s+[\s\S]*?from\s+["'][^"']*["']\s*;?/g, "")
        .replace(/export\s+type\s+[\s\S]*?(?:from\s+["'][^"']*["'])?\s*;?/g, "")
        .replace(/export\s+(?:\*|\{[^}]*\})\s+from\s+["'][^"']*["']\s*;?/g, "");
      if (!/\b(?:function|const|let|var|class)\b/.test(barrelCheck)) continue;

      if (/\bfrom\s+["']zustand(?:\/[^"']*)?["']/.test(raw) && /\bcreate(?:WithEqualityFn)?\s*(?:<|\()/.test(stripped)) {
        continue;
      }

      const localUseFns = new Set<string>();
      for (const m of stripped.matchAll(/\bfunction\s+(use[A-Za-z0-9_]*)\b/g)) {
        localUseFns.add(m[1]);
      }
      for (const m of stripped.matchAll(/\bconst\s+(use[A-Za-z0-9_]*)\s*(?::[^=]+)?=/g)) {
        localUseFns.add(m[1]);
      }

      const withoutDecls = stripped
        .replace(/\b(?:export\s+(?:default\s+)?)?(?:async\s+)?function\s+use[A-Za-z0-9_]*/g, "")
        .replace(/\b(?:export\s+)?const\s+use[A-Za-z0-9_]*(?:\s*:\s*[^=]+)?\s*=/g, "");

      let invokesHook = false;
      for (const m of withoutDecls.matchAll(/\b(use[A-Z][A-Za-z0-9_]*)\b/g)) {
        const hookId = m[1];
        if (localUseFns.has(hookId)) continue;
        const after = skipBalancedGenerics(withoutDecls, (m.index ?? 0) + hookId.length);
        if (withoutDecls[after] === "(") {
          invokesHook = true;
          break;
        }
      }

      if (!invokesHook) {
        violations.push({
          id: vid(),
          severity: "warning",
          module: moduleName,
          feature: featureName,
          rule: "FE-025: Hook Authenticity",
          message: `ViewModel hook file '${fileBase}' does not invoke any React hook`,
          file: vmFile,
          fix: "Call a React hook (e.g. useState, useQuery, useCrudViewModel) or move non-hook helpers to presentation/utils/"
        });
      }
    }
  }

  // ── FE-030: No Hollow Mappers / Dead Entities ──
  if (!isUtility) {
    const repoFiles = findFiles(join(srcPath, "data", "repositories"), ".ts")
      .concat(findFiles(join(srcPath, "data", "repositories"), ".tsx"))
      .concat(findFiles(join(srcPath, "data", "services"), ".ts"))
      .concat(findFiles(join(srcPath, "data", "services"), ".tsx"))
      .filter(f => !f.includes(".test.") && !f.includes(".spec."));

    const cleanRepoAndSvcContent = repoFiles
      .map(f => stripTypeScriptCommentsAndStrings(readFileSync(f, "utf-8")).replace(/\bimport\s+[\s\S]*?from\s+["'][^"']*["']\s*;?/g, ""))
      .join("\n");

    const mappersDir = join(srcPath, "data", "mappers");
    const nonHollowMapperContents: string[] = [];
    if (existsSync(mappersDir)) {
      const mapperFiles = findFiles(mappersDir, ".ts")
        .filter(f => basename(f) !== "index.ts" && !f.includes(".test.") && !f.includes(".spec."));
      for (const mapperFile of mapperFiles) {
        const raw = readFileSync(mapperFile, "utf-8");
        if (hasArchException(raw)) {
          nonHollowMapperContents.push(raw);
          continue;
        }
        const stripped = stripTypeScriptCommentsAndStrings(raw);
        const exports: string[] = [];
        for (const m of stripped.matchAll(/\bexport\s+(?:default\s+)?(?:class|const|function)\s+(\w+)/g)) {
          exports.push(m[1]);
        }
        const isReferenced = exports.some(sym => new RegExp(`\\b${sym}\\b`).test(cleanRepoAndSvcContent));
        const isPassthroughStub = /\bstatic\s+toEntity\s*\(\s*(\w+)[^)]*\)[^{]*\{\s*return\s+\1(?:\s+as\s+[^;{}]+)?\s*;?\s*\}/m.test(stripped);
        if (!isReferenced || isPassthroughStub) {
          violations.push({
            id: vid(),
            severity: "warning",
            module: moduleName,
            feature: featureName,
            rule: "FE-030: Hollow Mapper",
            message: `Mapper '${basename(mapperFile)}' is ${isPassthroughStub ? "a pass-through stub" : "never invoked by data/repositories/ or data/services/"}`,
            file: mapperFile,
            fix: "Invoke Mapper.toEntity(dto) inside Repository methods and map DTOs to Domain Entities."
          });
        } else {
          nonHollowMapperContents.push(raw);
        }
      }
    }

    const instantiationPool = cleanRepoAndSvcContent + "\n" +
      nonHollowMapperContents.map(c => stripTypeScriptCommentsAndStrings(c)).join("\n");
    const entitiesDir = join(srcPath, "domain", "entities");
    if (existsSync(entitiesDir)) {
      const entityFiles = findFiles(entitiesDir, ".ts")
        .filter(f => basename(f) !== "index.ts" && !/Requests?\.ts$/i.test(basename(f)) && !/Error\.ts$/i.test(basename(f)) && !f.includes(".test.") && !f.includes(".spec."));
      for (const entityFile of entityFiles) {
        const raw = readFileSync(entityFile, "utf-8");
        if (hasArchException(raw)) continue;
        const stripped = stripTypeScriptCommentsAndStrings(raw);
        for (const m of stripped.matchAll(/\bexport\s+class\s+(\w+)/g)) {
          const cls = m[1];
          if (new RegExp(`\\bexport\\s+class\\s+${cls}\\b[^\\{]*\\bextends\\s+Error\\b`).test(stripped)) continue;
          if (!new RegExp(`\\bnew\\s+${cls}\\b`).test(instantiationPool)) {
            violations.push({
              id: vid(),
              severity: "warning",
              module: moduleName,
              feature: featureName,
              rule: "FE-030: Dead Entity",
              message: `Domain entity '${cls}' in ${basename(entityFile)} is never instantiated by repositories, services, or active mappers`,
              file: entityFile,
              fix: `Instantiate new ${cls}(...) inside a repository-wired Mapper.toEntity().`
            });
          }
        }
      }
    }
  }

  // ── FE-033: React 19 Compiler Member Dependency Check ──
  const presFiles = [
    ...findFiles(join(srcPath, "presentation"), ".ts"),
    ...findFiles(join(srcPath, "presentation"), ".tsx"),
  ].filter(f => !f.includes(".test.") && !f.includes(".spec."));
  for (const filePath of presFiles) {
    const raw = readFileSync(filePath, "utf-8");
    const stripped = stripTypeScriptCommentsAndStrings(raw);
    const rawLines = raw.split(/\r?\n/);
    const hookRegex = /\b(?:React\s*\.\s*)?(useEffect|useMemo|useCallback)\b/g;
    let m: RegExpExecArray | null;
    while ((m = hookRegex.exec(stripped)) !== null) {
      const afterName = skipBalancedGenerics(stripped, m.index + m[0].length);
      if (stripped[afterName] !== "(") continue;
      let i = afterName + 1;
      let parenDepth = 1;
      let braceDepth = 0;
      let bracketDepth = 0;
      let argStart = i;
      const args: Array<{ start: number; end: number }> = [];
      while (i < stripped.length && parenDepth > 0) {
        const ch = stripped[i];
        if (ch === "(") parenDepth++;
        else if (ch === ")") {
          parenDepth--;
          if (parenDepth === 0) {
            args.push({ start: argStart, end: i });
            break;
          }
        } else if (ch === "{") braceDepth++;
        else if (ch === "}" && braceDepth > 0) braceDepth--;
        else if (ch === "[") bracketDepth++;
        else if (ch === "]" && bracketDepth > 0) bracketDepth--;
        else if (ch === "," && parenDepth === 1 && braceDepth === 0 && bracketDepth === 0) {
          args.push({ start: argStart, end: i });
          argStart = i + 1;
        }
        i++;
      }
      const nonEmptyArgs = args.filter(a => stripped.slice(a.start, a.end).trim().length > 0);
      if (nonEmptyArgs.length < 2) continue;
      const depArg = nonEmptyArgs[nonEmptyArgs.length - 1];
      const rawSlice = stripped.slice(depArg.start, depArg.end);
      const rawDep = rawSlice.trim();
      if (!rawDep.startsWith("[") || !rawDep.endsWith("]")) continue;
      const leadingWs = rawSlice.indexOf("[");
      const hookStartLine = stripped.slice(0, m.index).split("\n").length;
      const depLine = stripped.slice(0, depArg.start + Math.max(0, leadingWs)).split("\n").length;
      if (hasArchException(raw, hookStartLine, depLine)) continue;
      const inner = rawDep.slice(1, -1);
      if (/([a-zA-Z_$][\w$]*|\]|\))\s*(?:\?\.|(?<!\.)\.(?!\.))\s*[a-zA-Z_$][\w$]*/.test(inner)) {
        violations.push({
          id: vid(),
          severity: "warning",
          module: moduleName,
          feature: featureName,
          rule: "FE-033: React 19 Member Dependency",
          message: `Hook '${m[1]}' in ${basename(filePath)} passes a member expression in its dependency array (breaks React 19 compiler memoization)`,
          file: filePath,
          line: depLine,
          actual: rawLines[depLine - 1]?.trim(),
          fix: "Destructure primitive properties before the hook and pass primitives in the dependency array"
        });
      }
    }
  }

  // ── FE-026: Exported Member JSDoc Documentation ──
  for (const filePath of frontendFiles) {
    if (filePath.includes("node_modules") || filePath.includes("build") || filePath.includes(".next") || filePath.includes(".test.") || filePath.includes(".spec.")) continue;
    const content = readFileSync(filePath, "utf-8");
    const lines = content.split(/\r?\n/);
    lines.forEach((line, idx) => {
      const trimmed = line.trim();
      if (trimmed.startsWith("export ") && (trimmed.includes("function ") || trimmed.includes("const ") || trimmed.includes("class ") || trimmed.includes("interface ") || trimmed.includes("type "))) {
        let hasDoc = false;
        for (let i = 1; i <= 3; i++) {
          const prevIdx = idx - i;
          if (prevIdx >= 0) {
            const prevLine = lines[prevIdx].trim();
            if (prevLine.includes("*/") || prevLine.includes("*") || prevLine.includes("/**")) {
              hasDoc = true;
              break;
            }
          }
        }
        if (!hasDoc) {
          violations.push({
            id: vid(),
            severity: "info",
            module: moduleName,
            feature: featureName,
            rule: "FE-026: Exported Member JSDoc",
            message: `Exported member in ${basename(filePath)} lacks JSDoc documentation comments`,
            file: filePath,
            line: idx + 1,
            actual: trimmed,
            fix: "Add a JSDoc block comment (/** ... */) explaining the purpose and parameters of this exported member"
          });
        }
      }
    });
  }

  // FE-027: Raw Form Element Prohibited
  const viewsDir = join(srcPath, "presentation", "views");
  if (existsSync(viewsDir)) {
    for (const file of findFiles(viewsDir, ".tsx")) {
      const content = readFileSync(file, "utf-8");
      // Match raw HTML elements not inside comments or strings
      const rawTagMatches = content.match(/<(button|input|select|textarea)(\s|>)/g);
      if (rawTagMatches && !file.includes(".test.") && !file.includes(".spec.")) {
        violations.push({
          id: vid(),
          severity: "warning",
          module: moduleName,
          feature: featureName,
          rule: "FE-027: Raw Form Element Prohibited",
          message: `File ${basename(file)} contains raw HTML form element '${rawTagMatches[0].trim()}'`,
          file,
          actual: rawTagMatches[0].trim(),
          expected: "Use standardized UI primitives from @core/ui/* (Button, Input, Select, etc.)",
          fix: "Replace native HTML element with corresponding @core/ui/* primitive"
        });
      }
    }
  }

  return violations;
}

// ── Backend Scanner ───────────────────────────────────────────────

export function discoverBackendModules(backendRoot: string): string[] {
  const modulesDir = join(backendRoot, "src", "Modules");
  if (!existsSync(modulesDir)) return [];
  return readdirSync(modulesDir).filter(d => {
    const p = join(modulesDir, d);
    return statSync(p).isDirectory() && !d.startsWith("_") && !d.startsWith(".");
  });
}

/**
 * Strips C# single-line and multi-line block comments while preserving
 * all newline characters so 1-indexed line numbers remain exact.
 * String literals are preserved for attribute inspection (e.g. [ForeignKey("Athlete")])
 * while non-attribute string contents do not match declaration anchors.
 */
export function stripCSharpComments(source: string): string {
  let out = "";
  let i = 0;
  const len = source.length;
  while (i < len) {
    const ch = source[i];
    const next = i + 1 < len ? source[i + 1] : "";
    if (ch === '"' || (ch === "@" && next === '"')) {
      const isVerbatim = ch === "@";
      if (isVerbatim) {
        out += source[i++];
      }
      out += source[i++];
      while (i < len) {
        if (isVerbatim) {
          if (source[i] === '"' && i + 1 < len && source[i + 1] === '"') {
            out += '""';
            i += 2;
            continue;
          }
          if (source[i] === '"') {
            out += source[i++];
            break;
          }
          out += source[i++];
        } else {
          if (source[i] === "\\" && i + 1 < len) {
            out += source[i] + source[i + 1];
            i += 2;
            continue;
          }
          if (source[i] === '"' || source[i] === "\n") {
            out += source[i++];
            break;
          }
          out += source[i++];
        }
      }
      continue;
    }
    if (ch === "/" && next === "/") {
      while (i < len && source[i] !== "\n") {
        out += " ";
        i++;
      }
      continue;
    }
    if (ch === "/" && next === "*") {
      out += "  ";
      i += 2;
      while (i < len && !(source[i] === "*" && i + 1 < len && source[i + 1] === "/")) {
        out += source[i] === "\n" ? "\n" : " ";
        i++;
      }
      if (i < len) {
        out += "  ";
        i += 2;
      }
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

function resolveSimpleEntityType(qualifiedOrSimple: string, typeAliases?: Map<string, string>): string {
  const cleaned = qualifiedOrSimple.replace(/^global::/, "").replace(/\?$/, "").trim();
  const aliased = typeAliases?.get(cleaned) || cleaned;
  const parts = aliased.split(".");
  return parts[parts.length - 1] || aliased;
}

function parseCSharpTypeAliases(strippedSource: string, baseAliases?: Map<string, string>): Map<string, string> {
  const aliases = new Map<string, string>(baseAliases);
  const aliasRegex = /\b(?:global\s+)?using\s+(?!static\b)(\w+)\s*=\s*(?:global::)?([\w.<>?[\]]+)\s*;/g;
  let match: RegExpExecArray | null;
  while ((match = aliasRegex.exec(strippedSource)) !== null) {
    aliases.set(match[1].trim(), match[2].trim());
  }
  return aliases;
}

function collectModuleGlobalTypeAliases(modDir: string): Map<string, string> {
  const globalAliases = new Map<string, string>();
  const globalAliasRegex = /\bglobal\s+using\s+(?!static\b)(\w+)\s*=\s*(?:global::)?([\w.<>?[\]]+)\s*;/g;
  for (const file of findFiles(modDir, ".cs")) {
    if (file.includes("Migrations") || file.includes("obj") || file.includes("bin") || file.endsWith(".g.cs")) continue;
    const raw = readFileSync(file, "utf-8");
    if (!raw.includes("global using")) continue;
    const stripped = stripCSharpComments(raw);
    let m: RegExpExecArray | null;
    while ((m = globalAliasRegex.exec(stripped)) !== null) {
      globalAliases.set(m[1].trim(), m[2].trim());
    }
  }
  return globalAliases;
}

function extractCandidateTypeTokens(rawType: string, typeAliases?: Map<string, string>): string[] {
  const cleaned = rawType.replace(/^global::/, "").replace(/\?$/, "").trim();
  const expanded = typeAliases?.get(cleaned) || cleaned;
  const tokens: string[] = [];
  const innerMatch = expanded.match(/<([\s\S]+)>/);
  if (innerMatch) {
    const innerParts = innerMatch[1].split(",").map(p => p.trim()).filter(Boolean);
    for (const part of innerParts) {
      tokens.push(...extractCandidateTypeTokens(part, typeAliases));
    }
  } else {
    tokens.push(resolveSimpleEntityType(expanded, typeAliases));
  }
  return tokens;
}

function resolvePluralEntityCandidate(name: string, ownership: Map<string, string>): string | undefined {
  if (ownership.has(name)) return name;
  if (name.endsWith("ies") && ownership.has(name.slice(0, -3) + "y")) {
    return name.slice(0, -3) + "y";
  }
  if (name.endsWith("es") && ownership.has(name.slice(0, -2))) {
    return name.slice(0, -2);
  }
  if (name.endsWith("s") && ownership.has(name.slice(0, -1))) {
    return name.slice(0, -1);
  }
  return undefined;
}

function getLineNumberAtOffset(source: string, offset: number): number {
  let line = 1;
  for (let i = 0; i < offset && i < source.length; i++) {
    if (source[i] === "\n") line++;
  }
  return line;
}

function extractConcreteEntityNamesFromFile(filePath: string): string[] {
  const raw = readFileSync(filePath, "utf-8");
  const stripped = stripCSharpComments(raw);
  if (!stripped.includes("class ") || stripped.includes("enum ") || stripped.includes("abstract class") || stripped.includes("static class")) {
    return [];
  }
  const names = new Set<string>();
  const classRegex = /\bpublic\s+(?:sealed\s+|partial\s+)*class\s+(\w+)\b/g;
  let m: RegExpExecArray | null;
  while ((m = classRegex.exec(stripped)) !== null) {
    names.add(m[1]);
  }
  if (names.size === 0) {
    names.add(basename(filePath, ".cs"));
  }
  return [...names];
}

export function discoverAllEntityOwnership(backendRoot: string): Map<string, string> {
  const map = new Map<string, string>();
  const modulesDir = join(backendRoot, "src", "Modules");
  if (existsSync(modulesDir)) {
    const mods = readdirSync(modulesDir).filter(d => statSync(join(modulesDir, d)).isDirectory());
    for (const m of mods) {
      const entitiesDir = join(modulesDir, m, `${m}.Domain`, "Entities");
      if (existsSync(entitiesDir)) {
        for (const file of findFiles(entitiesDir, ".cs")) {
          for (const entityName of extractConcreteEntityNamesFromFile(file)) {
            map.set(entityName, m);
          }
        }
      }
    }
  }

  const coreEntitiesDir = join(backendRoot, "src", "Core", "Core.Domain", "Entities");
  if (existsSync(coreEntitiesDir)) {
    for (const file of findFiles(coreEntitiesDir, ".cs")) {
      for (const entityName of extractConcreteEntityNamesFromFile(file)) {
        map.set(entityName, "Core");
      }
    }
  }

  return map;
}

export function discoverAllEntityNames(backendRoot: string): string[] {
  return [...discoverAllEntityOwnership(backendRoot).keys()];
}

/** Resolves Host API controller directories associated with a backend module (including Identity's Auth & Tenancy folders). */
export function resolveBackendModuleControllerDirs(backendRoot: string, moduleName: string): string[] {
  const controllerFolderNames = moduleName === "Identity"
    ? [moduleName, "Auth", "Tenancy"]
    : [moduleName];
  const controllerDirs: string[] = [];
  for (const folderName of controllerFolderNames) {
    for (const hostCandidate of ["Host", "SCRIPE-API", "API"]) {
      const p1 = join(backendRoot, "src", hostCandidate, "API", "Controllers", folderName);
      if (existsSync(p1)) { controllerDirs.push(p1); break; }
      const p2 = join(backendRoot, "src", hostCandidate, "Controllers", folderName);
      if (existsSync(p2)) { controllerDirs.push(p2); break; }
    }
  }
  return controllerDirs;
}

export function scanBackendModule(modulesDir: string, moduleName: string, depth: string, scripeRoot: string): Violation[] {
  const violations: Violation[] = [];
  let idCounter = 0;
  const vid = () => `BE-V${String(++idCounter).padStart(3, "0")}`;
  const modDir = join(modulesDir, moduleName);

  const domain = join(modDir, `${moduleName}.Domain`);
  const application = join(modDir, `${moduleName}.Application`);
  const infrastructure = join(modDir, `${moduleName}.Infrastructure`);

  const backendRoot = resolve(modulesDir, "..", "..");
  const entityNames = discoverAllEntityNames(backendRoot);
  const entityOwnership = discoverAllEntityOwnership(backendRoot);
  const controllerDirs = resolveBackendModuleControllerDirs(backendRoot, moduleName);
  const controllersDir = controllerDirs[0] || "";

  if (!existsSync(domain))         violations.push({ id: vid(), severity: "critical", module: moduleName, rule: "BE-001: Domain Project", file: domain, message: `Missing ${moduleName}.Domain project`, fix: "Create Domain project with Entities/, Enums/, Events/, Interfaces/" });
  if (!existsSync(application))    violations.push({ id: vid(), severity: "critical", module: moduleName, rule: "BE-001: Application Project", file: application, message: `Missing ${moduleName}.Application project`, fix: "Create Application project with Commands/, Queries/, DTOs/" });
  if (!existsSync(infrastructure)) violations.push({ id: vid(), severity: "critical", module: moduleName, rule: "BE-001: Infrastructure Project", file: infrastructure, message: `Missing ${moduleName}.Infrastructure project`, fix: "Create Infrastructure project with Persistence/, Migrations/" });

  const modWalk = findFilesFilteredDetailed(modDir, [".cs", ".csproj"], BACKEND_SKIP_DIRS, backendRoot);
  if (modWalk.truncatedDir) {
    violations.push(createIncompleteAuditViolation(moduleName, modWalk.truncatedDir, vid()));
  }
  const expectedCsprojs = new Set([
    `${moduleName}.Domain.csproj`,
    `${moduleName}.Application.csproj`,
    `${moduleName}.Infrastructure.csproj`,
  ]);
  for (const csprojFile of modWalk.files) {
    if (!csprojFile.endsWith(".csproj")) continue;
    const norm = csprojFile.replace(/\\/g, "/");
    if (norm.includes("/bin/") || norm.includes("/obj/")) continue;
    if (!expectedCsprojs.has(basename(csprojFile))) {
      violations.push({
        id: vid(),
        severity: "critical",
        module: moduleName,
        rule: "BE-001: Module Project Boundary",
        message: `Unexpected extra project '${basename(csprojFile)}' inside module '${moduleName}' (3-project invariant: Domain/Application/Infrastructure only)`,
        file: csprojFile,
        fix: `Consolidate types into ${moduleName}.Domain, ${moduleName}.Application, or ${moduleName}.Infrastructure.`
      });
    }
  }

  // BE-000: AstraFlow-owned mediator and mapper only (MediatR/AutoMapper are retired)
  const backendFiles = modWalk.files;
  let moduleUsesLazyLoadingProxies = false;
  for (const file of backendFiles) {
    if (file.endsWith(".cs") && !shouldSkipCSharpScanFile(file)) {
      violations.push(...scanCSharpNamingFile(file, modDir, moduleName, vid));
    }
    const content = readFileSync(file, "utf-8");
    if (content.includes("UseLazyLoadingProxies") || content.includes("Microsoft.EntityFrameworkCore.Proxies")) {
      moduleUsesLazyLoadingProxies = true;
    }
    if (/\busing\s+(MediatR|AutoMapper)\s*;/.test(content) || /PackageReference\s+Include="(?:MediatR|MediatR\.Contracts|AutoMapper|AutoMapper\.Extensions[^"]*)"/.test(content)) {
      violations.push({
        id: vid(),
        severity: "critical",
        module: moduleName,
        rule: "BE-000: Owned CQRS/Mapping",
        message: `${basename(file)} references retired mediator/mapper packages`,
        file,
        fix: "Use AstraFlow.Mediator and AstraFlow.Mapper instead of standard MediatR or AutoMapper.",
      });
    }
  }

  if (depth === "quick") return violations;

  // BE-002: Entity inheritance
  const entitiesDir = join(domain, "Entities");
  if (existsSync(entitiesDir)) {
    const validBases = [": AuditableEntity", ": AggregateRoot", ": BaseEntity", ": Entity<Guid>"];
    const entityFiles = readdirSync(entitiesDir).filter(f => f.endsWith(".cs"));
    const primaryDeclaredEntities = new Set<string>();
    for (const file of entityFiles) {
      const content = readFileSync(join(entitiesDir, file), "utf-8");
      const m = content.match(/\bclass\s+(\w+)[^{]*:\s*(?:[\w.<>,\s]+)?(?:AuditableEntity|AggregateRoot|BaseEntity|Entity<Guid>)/);
      if (m) primaryDeclaredEntities.add(m[1]);
    }
    for (const file of entityFiles) {
      const content = readFileSync(join(entitiesDir, file), "utf-8");
      if (content.includes("abstract class") || content.includes("enum ") || content.includes("static class") || !content.includes("class ")) continue;
      const partialMatch = content.match(/\bpartial\s+class\s+(\w+)\b/);
      if (partialMatch && primaryDeclaredEntities.has(partialMatch[1])) continue;
      const fkCount = (content.match(/public\s+Guid\s+\w+Id\s*\{/g) || []).length;
      const allProps = (content.match(/public\s+(?!virtual\s)(?:(?:string|int|long|bool|DateTime|decimal|double|float|Guid)\??\s+\w+\s*\{)/g) || []).length;
      if (fkCount >= 2 && (allProps - fkCount) <= 2) continue; // skip join entities
      if (content.includes("NOT AuditableEntity") || content.includes("ARCH-EXEMPT")) continue;
      if (!validBases.some(base => content.includes(base))) {
        violations.push({ id: vid(), severity: "warning", module: moduleName, rule: "BE-002: Entity Inheritance", message: `Entity ${file} doesn't inherit AuditableEntity or AggregateRoot`, file: join(entitiesDir, file), fix: "Entity should inherit from AuditableEntity or AggregateRoot<Guid> (to guarantee soft delete and auditing)" });
      }
    }
  }

  // BE-003: Guid Id
  if (existsSync(entitiesDir)) {
    for (const file of readdirSync(entitiesDir).filter(f => f.endsWith(".cs"))) {
      const content = readFileSync(join(entitiesDir, file), "utf-8");
      if (content.includes("abstract class") || content.includes("enum ") || content.includes("record ") || !content.includes("class ")) continue;
      const idMatch = content.match(/public\s+(\w+)\s+Id\s*\{/);
      if (idMatch && idMatch[1] !== "Guid" && !content.includes(": AuditableEntity") && !content.includes(": BaseEntity") && !content.includes(": AggregateRoot")) {
        violations.push({ id: vid(), severity: "warning", module: moduleName, rule: "BE-003: Entity Id Type", message: `Entity ${file} uses ${idMatch[1]} for Id instead of Guid`, file: join(entitiesDir, file), fix: "Use Guid for entity Id (inherited from BaseEntity)" });
      }
    }
  }

  // BE-015 & BE-034: Multi-line C# Declaration & Navigation Syntax Analysis in Entities
  const moduleGlobalAliases = collectModuleGlobalTypeAliases(modDir);
  const moduleEntityNavProps = new Map<string, Map<string, string>>();
  if (existsSync(entitiesDir)) {
    for (const fullPath of findFiles(entitiesDir, ".cs")) {
      const file = basename(fullPath);
      const content = readFileSync(fullPath, "utf-8");
      const stripped = stripCSharpComments(content);
      if (stripped.includes("abstract class") || stripped.includes("enum ") || stripped.includes("static class") || !stripped.includes("class ")) continue;

      const fileAliases = parseCSharpTypeAliases(stripped, moduleGlobalAliases);
      const entityClassName = basename(fullPath, ".cs");
      const navMap = new Map<string, string>();
      moduleEntityNavProps.set(entityClassName, navMap);
      const rawLines = content.split(/\r?\n/);

      // 1. Multi-line & single-line [ForeignKey("...")] / [ForeignKey(nameof(...))] attributes
      const fkAttrRegex = /\[\s*ForeignKey\s*\(\s*(?:"([\w.]+)"|nameof\s*\(\s*(?:[\w]+\.)?(\w+)\s*\))\s*\)\s*\]/g;
      let fkMatch: RegExpExecArray | null;
      while ((fkMatch = fkAttrRegex.exec(stripped)) !== null) {
        const rawRef = fkMatch[1] || fkMatch[2] || "";
        const simpleRef = resolveSimpleEntityType(rawRef, fileAliases);
        const candidateEntity = entityOwnership.has(simpleRef)
          ? simpleRef
          : (simpleRef.endsWith("Id") && entityOwnership.has(simpleRef.slice(0, -2)) ? simpleRef.slice(0, -2) : simpleRef);
        const targetModule = entityOwnership.get(candidateEntity);
        if (targetModule && targetModule !== "Core" && targetModule !== moduleName) {
          const lineNum = getLineNumberAtOffset(stripped, fkMatch.index);
          violations.push({
            id: vid(),
            severity: "critical",
            module: moduleName,
            rule: "BE-034: Cross-Module Persistence Navigation",
            message: `[ForeignKey] attribute references entity '${candidateEntity}' from module '${targetModule}' in ${file} (violates Modular Monolith physical decoupling)`,
            file: fullPath,
            line: lineNum,
            actual: (rawLines[lineNum - 1] || fkMatch[0]).trim(),
            expected: `Logical foreign key 'public Guid ${candidateEntity}Id { get; set; }' without [ForeignKey] attribute`,
            fix: `Remove physical [ForeignKey] attribute. Cross-module data must be accessed logically via contracts or domain events.`
          });
        }
      }

      // 1b. Class base type / generic inheritance or primary constructor referencing another module's entity
      const classHeaderRegex = /\bclass\s+\w+(?:\s*\(([^)]*)\))?\s*(?::\s*([^{]+))?/g;
      let clsMatch: RegExpExecArray | null;
      while ((clsMatch = classHeaderRegex.exec(stripped)) !== null) {
        const primaryCtorParams = clsMatch[1] || "";
        const baseClause = clsMatch[2] || "";
        if (primaryCtorParams) {
          for (const paramPart of primaryCtorParams.split(",").map(s => s.trim()).filter(Boolean)) {
            const paramTokens = paramPart.split(/\s+/);
            const paramTypeExpr = paramTokens.slice(0, -1).join(" ");
            for (const candidate of extractCandidateTypeTokens(paramTypeExpr, fileAliases)) {
              const targetModule = entityOwnership.get(candidate);
              if (targetModule && targetModule !== "Core" && targetModule !== moduleName) {
                const lineNum = getLineNumberAtOffset(stripped, clsMatch.index);
                violations.push({
                  id: vid(),
                  severity: "critical",
                  module: moduleName,
                  rule: "BE-034: Cross-Module Persistence Navigation",
                  message: `Entity primary constructor in ${file} references cross-module entity '${candidate}' from module '${targetModule}' (violates Modular Monolith physical decoupling)`,
                  file: fullPath,
                  line: lineNum,
                  actual: (rawLines[lineNum - 1] || clsMatch[0]).trim(),
                  expected: `Accept 'Guid ${candidate.charAt(0).toLowerCase() + candidate.slice(1)}Id' instead of cross-module entity '${candidate}'`,
                  fix: `Replace cross-module entity parameter '${candidate}' with logical foreign key 'Guid'.`
                });
              }
            }
          }
        }
        for (const basePart of baseClause.split(",").map(s => s.trim()).filter(Boolean)) {
          for (const candidate of extractCandidateTypeTokens(basePart, fileAliases)) {
            const targetModule = entityOwnership.get(candidate);
            if (targetModule && targetModule !== "Core" && targetModule !== moduleName) {
              const lineNum = getLineNumberAtOffset(stripped, clsMatch.index);
              violations.push({
                id: vid(),
                severity: "critical",
                module: moduleName,
                rule: "BE-034: Cross-Module Persistence Navigation",
                message: `Entity class in ${file} inherits or wraps cross-module entity '${candidate}' from module '${targetModule}' (violates Modular Monolith physical decoupling)`,
                file: fullPath,
                line: lineNum,
                actual: (rawLines[lineNum - 1] || clsMatch[0]).trim(),
                expected: `Inherit from Core AuditableEntity or AggregateRoot without cross-module entity type arguments`,
                fix: `Remove cross-module entity reference '${candidate}' from base class declaration.`
              });
            }
          }
        }
      }

      // 1c. Backing field declarations (private/protected/internal fields referencing cross-module entities)
      const backingFieldRegex = /\b(?:private|protected|internal)\s+(?:readonly\s+)?([\w.<>?[\],\s]+?)\s+(_?\w+)\s*(?:=\s*[^;]+)?;/g;
      let bfMatch: RegExpExecArray | null;
      while ((bfMatch = backingFieldRegex.exec(stripped)) !== null) {
        const fieldTypeExpr = bfMatch[1].trim();
        const fieldName = bfMatch[2].trim();
        if (fieldTypeExpr === "Guid" || fieldTypeExpr === "System.Guid") continue;
        for (const candidate of extractCandidateTypeTokens(fieldTypeExpr, fileAliases)) {
          const targetModule = entityOwnership.get(candidate);
          if (targetModule && targetModule !== "Core" && targetModule !== moduleName) {
            const lineNum = getLineNumberAtOffset(stripped, bfMatch.index);
            violations.push({
              id: vid(),
              severity: "critical",
              module: moduleName,
              rule: "BE-034: Cross-Module Persistence Navigation",
              message: `Backing field '${fieldName}' of type '${fieldTypeExpr}' in ${file} references entity '${candidate}' from module '${targetModule}' (violates Modular Monolith physical decoupling)`,
              file: fullPath,
              line: lineNum,
              actual: (rawLines[lineNum - 1] || bfMatch[0]).trim(),
              expected: `private Guid _${candidate.charAt(0).toLowerCase() + candidate.slice(1)}Id;`,
              fix: `Remove cross-module entity backing field '${fieldName}'. Store only logical Guid IDs.`
            });
          }
        }
      }

      // 2. Multi-line & single-line property declarations ({ get; ... } and expression-bodied =>)
      const propDeclRegex = /\bpublic\s+((?:(?:virtual|required|new|override)\s+)*[\w.<>?[\],\s]+?)\s+(\w+)\s*(?:\{\s*get\s*;[\s\S]*?\}|=>\s*[^;]+;)/g;
      let propMatch: RegExpExecArray | null;
      while ((propMatch = propDeclRegex.exec(stripped)) !== null) {
        const typeAndModifiers = propMatch[1].replace(/\s+/g, " ").trim();
        const propName = propMatch[2].trim();
        const isVirtual = /\bvirtual\b/.test(typeAndModifiers);
        const cleanType = typeAndModifiers.replace(/\b(?:virtual|required|new|override)\s+/g, "").trim();
        const rawType = cleanType.replace(/\?$/, "").trim();

        // Preserve logical IDs (Guid / Guid?)
        if (rawType === "Guid" || rawType === "System.Guid") continue;

        const collMatch = rawType.match(/^(?:ICollection|IReadOnlyCollection|IReadOnlyList|IList|List|ISet|HashSet|IEnumerable|Set)<\s*([\w.]+)\??\s*>$/);
        let isNav = false;
        let targetEntity = "";

        if (collMatch) {
          const simpleElem = resolveSimpleEntityType(collMatch[1], fileAliases);
          if (entityNames.includes(simpleElem)) {
            isNav = true;
            targetEntity = simpleElem;
          }
        } else {
          const simpleType = resolveSimpleEntityType(rawType, fileAliases);
          if (entityNames.includes(simpleType)) {
            isNav = true;
            targetEntity = simpleType;
          } else if (rawType.includes("<")) {
            // Check generic wrappers such as Lazy<Athlete>, Task<Athlete>, EntityRef<ExternalAthlete>
            for (const candidate of extractCandidateTypeTokens(rawType, fileAliases)) {
              if (entityNames.includes(candidate)) {
                isNav = true;
                targetEntity = candidate;
                break;
              }
            }
          }
        }

        if (isNav && targetEntity) {
          navMap.set(propName, targetEntity);
          const lineNum = getLineNumberAtOffset(stripped, propMatch.index);
          const actualSnippet = (rawLines[lineNum - 1] || propMatch[0]).trim();
          const targetModule = entityOwnership.get(targetEntity);

          if (targetModule && targetModule !== "Core" && targetModule !== moduleName) {
            violations.push({
              id: vid(),
              severity: "critical",
              module: moduleName,
              rule: "BE-034: Cross-Module Persistence Navigation",
              message: `Navigation property '${propName}' of type '${cleanType}' in ${file} references entity '${targetEntity}' from module '${targetModule}' (violates Modular Monolith physical decoupling)`,
              file: fullPath,
              line: lineNum,
              actual: actualSnippet,
              expected: `public Guid ${targetEntity}Id { get; set; }`,
              fix: `Remove physical navigation property. Use logical foreign key 'public Guid ${targetEntity}Id { get; set; }' and query cross-module data synchronously via I${targetEntity}Contract or asynchronously via Outbox events.`
            });
          } else {
            if (!isVirtual && (moduleUsesLazyLoadingProxies || depth === "deep")) {
              violations.push({
                id: vid(),
                severity: moduleUsesLazyLoadingProxies ? "critical" : "info",
                module: moduleName,
                rule: "BE-015: Virtual Navigation",
                message: moduleUsesLazyLoadingProxies
                  ? `Navigation property '${propName}' of type '${cleanType}' in ${file} must be marked as virtual because UseLazyLoadingProxies is enabled`
                  : `Navigation property '${propName}' of type '${cleanType}' in ${file} omits 'virtual' (optional since SCRIPE uses AsNoTracking() + explicit Select projections without lazy-loading proxies)`,
                file: fullPath,
                line: lineNum,
                actual: actualSnippet,
                expected: `public virtual ${cleanType} ${propName} { get; set; }`,
                fix: `Optional unless EF Core lazy-loading proxies (UseLazyLoadingProxies) are enabled.`
              });
            }

            const badCollMatch = rawType.match(/\b(List|HashSet|Set)<\s*([\w.]+)\??\s*>/);
            if (badCollMatch) {
              const simpleElem = resolveSimpleEntityType(badCollMatch[2], fileAliases);
              if (entityNames.includes(simpleElem)) {
                violations.push({
                  id: vid(),
                  severity: "warning",
                  module: moduleName,
                  rule: "BE-017: Entity Collection Type",
                  message: `Collection property '${propName}' of type '${cleanType}' in ${file} exposes concrete collection type (violates DDD encapsulation)`,
                  file: fullPath,
                  line: lineNum,
                  actual: actualSnippet,
                  expected: `public virtual ICollection<${simpleElem}> ${propName} { get; set; }`,
                  fix: `Change collection type to 'ICollection<${simpleElem}>' or 'IReadOnlyCollection<${simpleElem}>'`
                });
              }
            }
          }
        }
      }
    }
  }

  // BE-016: Entity Constructor (DDD parameterless constructor rule)
  if (existsSync(entitiesDir)) {
    for (const file of readdirSync(entitiesDir).filter(f => f.endsWith(".cs"))) {
      const content = readFileSync(join(entitiesDir, file), "utf-8");
      if (content.includes("abstract class") || content.includes("enum ") || content.includes("static class") || !content.includes("class ")) continue;
      const className = file.replace(".cs", "");
      const pubConstructorRegex = new RegExp("public\\s+" + className + "\\s*\\(\\s*\\)");
      if (pubConstructorRegex.test(content)) {
        violations.push({
          id: vid(),
          severity: "warning",
          module: moduleName,
          rule: "BE-016: Entity Constructor",
          message: `Entity ${file} has a public parameterless constructor (violates DDD encapsulation)`,
          file: join(entitiesDir, file),
          fix: "Change the parameterless constructor accessibility to 'protected' or 'private' (required by EF Core, but restricts public instantiation)"
        });
      }
    }
  }

  // ── BE-018: Async Method Naming (Task returning methods must end with Async in interfaces) ──
  const interfacesDir = join(domain, "Interfaces");
  if (existsSync(interfacesDir)) {
    for (const file of findFiles(interfacesDir, ".cs")) {
      const content = readFileSync(file, "utf-8");
      const lines = content.split(/\r?\n/);
      lines.forEach((line, idx) => {
        const taskMatch = line.match(/\bTask(<[^>]+>)?\s+(\w+)\s*\(/);
        if (taskMatch) {
          const methodName = taskMatch[2];
          if (!methodName.endsWith("Async")) {
            violations.push({
              id: vid(),
              severity: "warning",
              module: moduleName,
              rule: "BE-018: Async Method Naming",
              message: `Method '${methodName}' in interface ${basename(file)} returns Task but is not suffixed with 'Async'`,
              file,
              line: idx + 1,
              actual: line.trim(),
              expected: `${methodName}Async`,
              fix: `Rename method to '${methodName}Async' to conform to standard C# async conventions`
            });
          }
        }
      });
    }
  }

  // ── BE-019: Entity String Property Initialization (string properties must be initialized with string.Empty) ──
  if (existsSync(entitiesDir)) {
    for (const file of readdirSync(entitiesDir).filter(f => f.endsWith(".cs"))) {
      const content = readFileSync(join(entitiesDir, file), "utf-8");
      if (content.includes("abstract class") || content.includes("enum ") || content.includes("static class") || !content.includes("class ")) continue;
      const lines = content.split(/\r?\n/);
      lines.forEach((line, idx) => {
        const strPropMatch = line.match(/public\s+string\s+(\w+)\s*\{\s*get;\s*set;\s*\}(?!\s*=\s*)/);
        if (strPropMatch) {
          const propName = strPropMatch[1];
          violations.push({
            id: vid(),
            severity: "warning",
            module: moduleName,
            rule: "BE-019: String Property Initialization",
            message: `String property '${propName}' in entity ${basename(file)} is not initialized with string.Empty`,
            file: join(entitiesDir, file),
            line: idx + 1,
            actual: line.trim(),
            expected: `public string ${propName} { get; set; } = string.Empty;`,
            fix: `Initialize with 'string.Empty' to avoid potential null reference issues`
          });
        }
      });
    }
  }

  // ── BE-021: Backend Cross-Module Reference check (boundary audit) ──
  const otherModules = discoverBackendModules(backendRoot).filter(m => m !== moduleName);
  const csFiles = findFiles(modDir, ".cs");
  for (const file of csFiles) {
    if (file.includes("Migrations") || file.includes("obj") || file.includes("bin") || file.endsWith(".g.cs")) continue;
    const rawContent = readFileSync(file, "utf-8");
    const strippedContent = stripCSharpComments(rawContent);
    const lines = strippedContent.split(/\r?\n/);
    const rawLines = rawContent.split(/\r?\n/);
    lines.forEach((line, idx) => {
      const trimmed = line.trim();
      const usingMatch = trimmed.match(/^(?:global\s+)?using\s+(?:static\s+)?(?:\w+\s*=\s*)?(?:global::)?([\w.]+)\s*;/);
      if (usingMatch) {
        const importedNamespace = usingMatch[1];
        for (const otherMod of otherModules) {
          if (importedNamespace === otherMod || importedNamespace.startsWith(otherMod + ".")) {
            violations.push({
              id: vid(),
              severity: "critical",
              module: moduleName,
              rule: "BE-021: Cross-Module Reference",
              message: `File ${basename(file)} directly references namespace '${importedNamespace}' from another module (violates DDD boundaries)`,
              file,
              line: idx + 1,
              actual: (rawLines[idx] || trimmed).trim(),
              fix: "Remove direct using reference; communicate through Core abstractions or raise domain events"
            });
          }
        }
      }
    });
  }

  const checkCsprojCrossReferences = (csprojPath: string, projectName: string) => {
    if (!existsSync(csprojPath)) return;
    const content = stripXmlCommentsPreserveLines(readFileSync(csprojPath, "utf-8"));
    const refs = [...content.matchAll(/<ProjectReference\b[^>]*\bInclude\s*=\s*["']([^"']+)["'][^>]*\/?>/gi)];
    for (const ref of refs) {
      const refPath = ref[1].replace(/\\/g, "/");
      const targetAbs = resolve(dirname(csprojPath), refPath);
      const relToModules = relative(modulesDir, targetAbs).replace(/\\/g, "/");
      const targetModule =
        relToModules !== ".." && !relToModules.startsWith("../")
          ? relToModules.split("/")[0]
          : null;
      if (targetModule && targetModule !== moduleName) {
        violations.push({
          id: vid(),
          severity: "critical",
          module: moduleName,
          rule: "BE-021: Cross-Module Reference",
          message: `Project ${projectName} references project of another module: '${basename(refPath)}'`,
          file: csprojPath,
          actual: ref[0],
          fix: "Remove direct project reference; reference common contracts in Core instead"
        });
      }
    }
  };
  checkCsprojCrossReferences(join(domain, `${moduleName}.Domain.csproj`), `${moduleName}.Domain`);
  checkCsprojCrossReferences(join(application, `${moduleName}.Application.csproj`), `${moduleName}.Application`);
  checkCsprojCrossReferences(join(infrastructure, `${moduleName}.Infrastructure.csproj`), `${moduleName}.Infrastructure`);

  // ── BE-022: Background Job DI Registration Audit ──
  const bgJobsDir = join(infrastructure, "BackgroundJobs");
  if (existsSync(bgJobsDir)) {
    const jobClasses: string[] = [];
    for (const file of readdirSync(bgJobsDir).filter(f => f.endsWith(".cs"))) {
      const content = readFileSync(join(bgJobsDir, file), "utf-8");
      const classMatch = content.match(/public\s+class\s+(\w+)\s*:\s*(?:RecurringJobBase,?\s*)?IAutoRegisteredJob/);
      if (classMatch) {
        jobClasses.push(classMatch[1]);
      }
    }

    if (jobClasses.length > 0) {
      const infraDiPath = join(infrastructure, "DependencyInjection.cs");
      if (existsSync(infraDiPath)) {
        const diContent = stripTsComments(readFileSync(infraDiPath, "utf-8"));
        for (const job of jobClasses) {
          const hasAutoJob = new RegExp(`\\.AddAutoJob<${job}>\\s*\\(\\s*\\)`).test(diContent);
          const hasConcrete = new RegExp(`\\.Add\\w+<${job}>\\s*\\(\\s*\\)`).test(diContent);
          const hasInterface = new RegExp(`\\.Add\\w+<IAutoRegisteredJob>\\(\\s*sp\\s*=>\\s*sp\\.GetRequiredService<${job}>\\(\\)\\)`).test(diContent);
          if (!hasAutoJob && (!hasConcrete || !hasInterface)) {
            violations.push({
              id: vid(),
              severity: "critical",
              module: moduleName,
              rule: "BE-022: Background Job DI Registration",
              message: `Job class '${job}' is defined in BackgroundJobs/ but lacks required concrete or factory delegate registrations in DependencyInjection.cs`,
              file: infraDiPath,
              fix: `Add registrations:\nservices.AddScoped<${job}>();\nservices.AddScoped<IAutoRegisteredJob>(sp => sp.GetRequiredService<${job}>());`
            });
          }
        }
      }
    }
  }

  // ── BE-023: EF Configuration Audit ──
  const entityProperties: Record<string, Array<{ name: string; type: string }>> = {};
  if (existsSync(entitiesDir)) {
    for (const file of readdirSync(entitiesDir).filter(f => f.endsWith(".cs"))) {
      const content = readFileSync(join(entitiesDir, file), "utf-8");
      const className = file.replace(".cs", "");
      const props: Array<{ name: string; type: string }> = [];
      const propLines = content.split(/\r?\n/);
      propLines.forEach(line => {
        const match = line.match(/public\s+(string|decimal)\s+(\w+)\s*\{\s*get;\s*set;\s*\}/);
        if (match) {
          props.push({ type: match[1], name: match[2] });
        }
      });
      entityProperties[className] = props;
    }
  }

  const efConfigDir1 = join(infrastructure, "Persistence", "EntityConfigurations");
  const efConfigDir2 = join(infrastructure, "Persistence", "Configurations");
  const configurationsDirs = [efConfigDir1, efConfigDir2];
  for (const confDir of configurationsDirs) {
    if (!existsSync(confDir)) continue;
    for (const file of readdirSync(confDir).filter(f => f.endsWith(".cs"))) {
      const content = readFileSync(join(confDir, file), "utf-8");
      const lines = content.split(/\r?\n/);

      // BE-034: Cross-Module Persistence Relationships in EF Fluent API (Generic & Lambda, Multi-line, Comment-safe)
      const strippedConfig = stripCSharpComments(content);
      const configAliases = parseCSharpTypeAliases(strippedConfig, moduleGlobalAliases);
      const configuredEntityMatch = strippedConfig.match(/IEntityTypeConfiguration<\s*([\w.]+)\s*>/);
      const configuredEntityName = configuredEntityMatch ? resolveSimpleEntityType(configuredEntityMatch[1], configAliases) : "";
      const configuredEntityNavs = moduleEntityNavProps.get(configuredEntityName);
      const reportedConfigLines = new Set<number>();

      // 3a. Generic Fluent API calls: .HasOne<T>(), .HasMany<T>(), .WithOne<T>(), .WithMany<T>(), .HasForeignKey<T>(), .UsingEntity<T>(), .Entity<T>()
      const genericFluentRegex = /\.(?:HasOne|HasMany|WithOne|WithMany|HasForeignKey|UsingEntity|Entity)\s*<\s*([\w.]+)\s*>\s*\(/g;
      let genMatch: RegExpExecArray | null;
      while ((genMatch = genericFluentRegex.exec(strippedConfig)) !== null) {
        const targetEntity = resolveSimpleEntityType(genMatch[1], configAliases);
        const targetModule = entityOwnership.get(targetEntity);
        const lineNum = getLineNumberAtOffset(strippedConfig, genMatch.index);
        if (targetModule && targetModule !== "Core" && targetModule !== moduleName && !reportedConfigLines.has(lineNum)) {
          reportedConfigLines.add(lineNum);
          violations.push({
            id: vid(),
            severity: "critical",
            module: moduleName,
            rule: "BE-034: Cross-Module Persistence Navigation",
            message: `EF Configuration in ${basename(file)} configures physical relationship with entity '${targetEntity}' from module '${targetModule}' via Fluent API (violates Modular Monolith physical decoupling)`,
            file: join(confDir, file),
            line: lineNum,
            actual: (lines[lineNum - 1] || genMatch[0]).trim(),
            expected: `Logical foreign key 'public Guid ${targetEntity}Id { get; set; }' with independent index`,
            fix: `Remove physical EF relationship builder.HasOne<${targetEntity}>/HasMany<${targetEntity}>. Cross-module data must be accessed logically via contracts or domain events.`
          });
        }
      }

      // 3b. Lambda Fluent API calls: .HasOne(b => b.Athlete), .HasMany(b => b.Athletes), .WithOne(x => x.Athlete), .WithMany(x => x.Athletes)
      const lambdaFluentRegex = /\.(?:HasOne|HasMany|WithOne|WithMany)\s*\(\s*\w+\s*=>\s*\w+\.(\w+)\s*\)/g;
      let lamMatch: RegExpExecArray | null;
      while ((lamMatch = lambdaFluentRegex.exec(strippedConfig)) !== null) {
        const navPropName = lamMatch[1];
        const resolvedFromEntity = configuredEntityNavs?.get(navPropName);
        const resolvedCandidate = resolvedFromEntity || resolvePluralEntityCandidate(navPropName, entityOwnership);
        if (!resolvedCandidate) continue;
        const targetModule = entityOwnership.get(resolvedCandidate);
        const lineNum = getLineNumberAtOffset(strippedConfig, lamMatch.index);
        if (targetModule && targetModule !== "Core" && targetModule !== moduleName && !reportedConfigLines.has(lineNum)) {
          reportedConfigLines.add(lineNum);
          violations.push({
            id: vid(),
            severity: "critical",
            module: moduleName,
            rule: "BE-034: Cross-Module Persistence Navigation",
            message: `EF Configuration in ${basename(file)} configures physical relationship with entity '${resolvedCandidate}' from module '${targetModule}' via Fluent API lambda '${navPropName}' (violates Modular Monolith physical decoupling)`,
            file: join(confDir, file),
            line: lineNum,
            actual: (lines[lineNum - 1] || lamMatch[0]).trim(),
            expected: `Logical foreign key 'public Guid ${resolvedCandidate}Id { get; set; }' with independent index`,
            fix: `Remove physical EF relationship on '${navPropName}'. Cross-module data must be accessed logically via contracts or domain events.`
          });
        }
      }

      const configEntityMatch = content.match(/IEntityTypeConfiguration<(\w+)>/);
      if (configEntityMatch) {
        const entityName = configEntityMatch[1];
        const props = entityProperties[entityName];
        if (props && props.length > 0) {
          lines.forEach((line, idx) => {
            for (const prop of props) {
              const propRegex = new RegExp(`\\.\\s*Property\\s*\\(\\s*\\w+\\s*=>\\s*\\w+\\.${prop.name}\\s*\\)`);
              if (propRegex.test(line)) {
                let stmt = line;
                for (let j = idx + 1; j < lines.length && !stmt.includes(";"); j++) {
                  stmt += " " + lines[j];
                }
                const contextSurround = lines.slice(Math.max(0, idx - 3), Math.min(lines.length, idx + 4)).join("\n");
                const isExplicitlyUnbounded = contextSurround.includes("unbounded") || contextSurround.includes("No HasMaxLength") || contextSurround.includes("no HasMaxLength");
                if (prop.type === "string" && !stmt.includes(".HasMaxLength(") && !stmt.includes(".HasColumnType(") && !isExplicitlyUnbounded) {
                  violations.push({
                    id: vid(),
                    severity: "warning",
                    module: moduleName,
                    rule: "BE-023: EF Configuration Audit",
                    message: `String property '${prop.name}' in entity '${entityName}' is mapped without HasMaxLength in configuration ${basename(file)}`,
                    file: join(confDir, file),
                    line: idx + 1,
                    actual: line.trim(),
                    fix: "Configure .HasMaxLength(...) to avoid default database length mapping (nvarchar(max))"
                  });
                } else if (prop.type === "decimal" && !stmt.includes(".HasPrecision(")) {
                  violations.push({
                    id: vid(),
                    severity: "warning",
                    module: moduleName,
                    rule: "BE-023: EF Configuration Audit",
                    message: `Decimal property '${prop.name}' in entity '${entityName}' is mapped without HasPrecision in configuration ${basename(file)}`,
                    file: join(confDir, file),
                    line: idx + 1,
                    actual: line.trim(),
                    fix: "Configure .HasPrecision(18, 2) to prevent DB float precision truncation"
                  });
                }
              }
            }
          });
        }
      }
    }
  }

  // ── BE-034: Cross-Module DbSet<T>, Set<T>(), and DbContext Persistence Coupling ──
  for (const file of csFiles) {
    if (file.includes("Migrations") || file.includes("obj") || file.includes("bin") || file.endsWith(".g.cs")) continue;
    const rawContent = readFileSync(file, "utf-8");
    const strippedFile = stripCSharpComments(rawContent);
    const fileAliases = parseCSharpTypeAliases(strippedFile, moduleGlobalAliases);
    const rawLines = rawContent.split(/\r?\n/);

    // Check DbSet<CrossModuleEntity>, .Set<CrossModuleEntity>(), or modelBuilder.Entity<CrossModuleEntity>()
    const dbSetRegex = /(?:\bDbSet<\s*([\w.]+)\s*>|\.Set<\s*([\w.]+)\s*>\s*\(|\bmodelBuilder\s*\.\s*Entity<\s*([\w.]+)\s*>\s*\()/g;
    let dsMatch: RegExpExecArray | null;
    while ((dsMatch = dbSetRegex.exec(strippedFile)) !== null) {
      const targetEntity = resolveSimpleEntityType(dsMatch[1] || dsMatch[2] || dsMatch[3] || "", fileAliases);
      const targetModule = entityOwnership.get(targetEntity);
      if (targetModule && targetModule !== "Core" && targetModule !== moduleName) {
        const lineNum = getLineNumberAtOffset(strippedFile, dsMatch.index);
        violations.push({
          id: vid(),
          severity: "critical",
          module: moduleName,
          rule: "BE-034: Cross-Module Persistence Navigation",
          message: `File ${basename(file)} directly accesses DbSet/Set for entity '${targetEntity}' owned by module '${targetModule}' (violates Modular Monolith persistence isolation)`,
          file,
          line: lineNum,
          actual: (rawLines[lineNum - 1] || dsMatch[0]).trim(),
          expected: `Access '${targetModule}' data through a Core contract interface or domain event`,
          fix: `Remove DbSet<${targetEntity}> / .Set<${targetEntity}>(). Never map or query another module's tables directly.`
        });
      }
    }

    // Check direct injection/usage of another module's DbContext (e.g. AcademyDbContext inside Venue, including via type aliases)
    for (const otherMod of otherModules) {
      const aliasedCtxTokens = [`${otherMod}DbContext`];
      for (const [aliasName, aliasTarget] of fileAliases.entries()) {
        if (aliasTarget === `${otherMod}DbContext` || aliasTarget.endsWith(`.${otherMod}DbContext`)) {
          aliasedCtxTokens.push(aliasName);
        }
      }
      for (const token of aliasedCtxTokens) {
        const otherDbCtxRegex = new RegExp(`\\b${token}\\b`, "g");
        let ctxMatch: RegExpExecArray | null;
        while ((ctxMatch = otherDbCtxRegex.exec(strippedFile)) !== null) {
          const lineNum = getLineNumberAtOffset(strippedFile, ctxMatch.index);
          const lineText = (rawLines[lineNum - 1] || ctxMatch[0]).trim();
          // Avoid double-reporting the `using Alias = ...DbContext;` line itself if usage lines are also reported, unless it's a direct `otherModDbContext` reference
          if (token !== `${otherMod}DbContext` && /^(?:global\s+)?using\b/.test(lineText)) continue;
          violations.push({
            id: vid(),
            severity: "critical",
            module: moduleName,
            rule: "BE-034: Cross-Module Persistence Navigation",
            message: `File ${basename(file)} directly references '${otherMod}DbContext' from module '${otherMod}' (violates Modular Monolith persistence isolation)`,
            file,
            line: lineNum,
            actual: lineText,
            expected: `Use ${moduleName}DbContext for local persistence and Core contracts for cross-module reads`,
            fix: `Remove ${otherMod}DbContext dependency and communicate via synchronous Contracts or Outbox events.`
          });
        }
      }
    }
  }

  // ── BE-024: DateTime UtcNow Discipline ──
  for (const file of csFiles) {
    if (file.includes("Migrations") || file.includes("obj") || file.includes("bin") || file.endsWith(".g.cs")) continue;
    const content = readFileSync(file, "utf-8");
    const lines = content.split(/\r?\n/);
    lines.forEach((line, idx) => {
      if (line.trim().startsWith("//") || line.trim().startsWith("/*")) return;
      if (/\bDateTime\.(Now|Today)\b/.test(line)) {
        violations.push({
          id: vid(),
          severity: "warning",
          module: moduleName,
          rule: "BE-024: DateTime UtcNow Discipline",
          message: `File ${basename(file)} references DateTime.Now or DateTime.Today (violates UTC discipline)`,
          file,
          line: idx + 1,
          actual: line.trim(),
          fix: "Use DateTime.UtcNow instead to guarantee database timezone independence"
        });
      }
    });
  }

  // ── BE-025: Optimistic Concurrency RowVersion ──
  const applicationFiles = findFiles(application, ".cs");
  for (const file of applicationFiles) {
    if (file.includes("obj") || file.includes("bin")) continue;
    const content = readFileSync(file, "utf-8");
    const lines = content.split(/\r?\n/);
    lines.forEach((line, idx) => {
      const match = line.match(/\b(record|class)\s+(Update\w+(?:Request|Command))\b/);
      if (match) {
        if (!content.includes("RowVersion")) {
          violations.push({
            id: vid(),
            severity: "warning",
            module: moduleName,
            rule: "BE-025: Optimistic Concurrency RowVersion",
            message: `Update request or command '${match[2]}' in ${basename(file)} lacks RowVersion property (breaks optimistic concurrency validation)`,
            file,
            line: idx + 1,
            actual: line.trim(),
            fix: "Add a concurrency token property: public byte[] RowVersion { get; set; } = default!;"
          });
        }
      }
    });
  }

  // ── BE-026: Explicit Enum Values ──
  const enumsDir = join(domain, "Enums");
  if (existsSync(enumsDir)) {
    for (const file of readdirSync(enumsDir).filter(f => f.endsWith(".cs"))) {
      const content = readFileSync(join(enumsDir, file), "utf-8");
      const lines = content.split(/\r?\n/);
      let insideEnum = false;
      lines.forEach((line, idx) => {
        const trimmed = line.trim();
        if (trimmed.startsWith("public enum") || trimmed.startsWith("enum ")) {
          insideEnum = true;
          return;
        }
        if (insideEnum) {
          if (trimmed.includes("}")) {
            insideEnum = false;
            return;
          }
          if (trimmed && !trimmed.startsWith("//") && !trimmed.startsWith("[") && !trimmed.startsWith("{") && !trimmed.startsWith("}")) {
            const cleaned = trimmed.split("//")[0].trim();
            if (cleaned && !cleaned.includes("=") && cleaned.match(/^[A-Za-z0-9_]+/)) {
              violations.push({
                id: vid(),
                severity: "warning",
                module: moduleName,
                rule: "BE-026: Explicit Enum Values",
                message: `Enum member in ${basename(file)} is missing an explicit integer value assignment`,
                file: join(enumsDir, file),
                line: idx + 1,
                actual: trimmed,
                fix: "Assign explicit integer values to all enum members to prevent database mapping breaks during member reordering (e.g. Value = 0)"
              });
            }
          }
        }
      });
    }
  }

  // ── BE-027: Controller Pagination Guard & BE-035: Unified Idempotency / Thin Controller ──
  const allControllerFiles = controllerDirs.flatMap(dir => existsSync(dir) ? findFiles(dir, ".cs") : []);
  for (const file of allControllerFiles) {
    const content = readFileSync(file, "utf-8");
    const lines = content.split(/\r?\n/);

    lines.forEach((line, idx) => {
      if (/\bint\s+pageSize\b/.test(line)) {
        // Scan forward until the next [Http...] attribute or end of file to verify this specific action guards pageSize
        let actionSlice = "";
        for (let j = idx; j < lines.length; j++) {
          if (j > idx && /^\s*\[\s*Http(?:Get|Post|Put|Delete|Patch)\b/.test(lines[j])) {
            break;
          }
          actionSlice += lines[j] + "\n";
        }
        const strippedActionSlice = stripCSharpComments(actionSlice);
        const hasGuard =
          /Math\.(?:Min|Clamp)\(\s*pageSize\b/.test(strippedActionSlice) ||
          /\bpageSize\s*>\s*\d+/.test(strippedActionSlice) ||
          /\bPaginationBounds\.Normalize\(\s*(?:(?:page\s*:\s*)?ref\s+[A-Za-z_]\w*\s*,\s*(?:pageSize\s*:\s*)?ref\s+pageSize\b|pageSize\s*:\s*ref\s+pageSize\b)/.test(strippedActionSlice) ||
          /\bPaginationBounds\.NormalizePageSize\(\s*(?:pageSize\s*:\s*)?pageSize\b/.test(strippedActionSlice);
        if (!hasGuard) {
          violations.push({
            id: vid(),
            severity: "warning",
            module: moduleName,
            rule: "BE-027: Controller Pagination Guard",
            message: `Controller ${basename(file)} (line ${idx + 1}) accepts pageSize but lacks a maximum bounding guard in that action`,
            file,
            line: idx + 1,
            fix: "Add page size protection guard in controller action: PaginationBounds.Normalize(ref page, ref pageSize); (or pageSize = PaginationBounds.NormalizePageSize(pageSize); / Math.Min(pageSize, 100);)"
          });
        }
      }
    });

    // ── BE-035: Unified Idempotency Transport & Thin Controller Boundary (ADR-039) ──
    lines.forEach((line, idx) => {
      const trimmed = line.trim();
      if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) return;
      if (/Request\.Headers\[\s*["'](?:X-)?Idempotency-Key["']\s*\]/.test(trimmed)) {
        violations.push({
          id: vid(),
          severity: "critical",
          module: moduleName,
          rule: "BE-035: Unified Idempotency Transport",
          message: `Controller ${basename(file)} manually extracts Idempotency-Key from Request.Headers instead of using this.GetIdempotencyKey(...)`,
          file,
          line: idx + 1,
          actual: trimmed,
          expected: "this.GetIdempotencyKey(out var idempotencyKey) or ErrorResultExtensions.GetIdempotencyKey(this)",
          fix: "Use ErrorResultExtensions.GetIdempotencyKey / GetIdempotencyKeyOrEmpty to support both Idempotency-Key and X-Idempotency-Key with format validation"
        });
      }
      if (/\brequest\.IdempotencyKey\b/.test(trimmed)) {
        violations.push({
          id: vid(),
          severity: "critical",
          module: moduleName,
          rule: "BE-035: Request DTO IdempotencyKey Prohibited",
          message: `Controller ${basename(file)} (line ${idx + 1}) accesses request.IdempotencyKey. Idempotency keys must be transported solely via HTTP header, never in the request body.`,
          file,
          line: idx + 1,
          actual: trimmed,
          expected: "Header-only transport via this.GetIdempotencyKey() or ambient IdempotencyContext",
          fix: "Remove IdempotencyKey from request body DTO and read from HTTP header"
        });
      }
      if (/\[\s*IdempotentEndpoint\b/.test(trimmed)) {
        violations.push({
          id: vid(),
          severity: "critical",
          module: moduleName,
          rule: "BE-035: Unified Idempotency Transport",
          message: `Controller ${basename(file)} uses retired [IdempotentEndpoint] attribute`,
          file,
          line: idx + 1,
          actual: trimmed,
          expected: "Handler-level transactional idempotency with this.GetIdempotencyKey(...)",
          fix: "Remove [IdempotentEndpoint] and enforce idempotency through the command handler and module idempotency store"
        });
      }
      if (/\[\s*FromServices\s*\]\s*(?:global::)?(?:[\w.]+\.)?I\w*(?:Repository|UnitOfWork)\b/.test(trimmed)) {
        violations.push({
          id: vid(),
          severity: "critical",
          module: moduleName,
          rule: "BE-007: Controller Injection",
          message: `Controller ${basename(file)} directly injects a Repository or UnitOfWork via [FromServices] (violates ADR-039 Thin Controller Standard)`,
          file,
          line: idx + 1,
          actual: trimmed,
          fix: "Move persistence logic into an Application Command/Query handler and dispatch via ISender"
        });
      }
    });
  }

  // ── BE-028: Exception Throwing in Handlers ──
  const handlersDir1 = join(application, "Commands");
  const handlersDir2 = join(application, "Queries");
  const handlers = [...findFiles(handlersDir1, ".cs"), ...findFiles(handlersDir2, ".cs")].filter(f => f.includes("Handler"));
  for (const file of handlers) {
    const content = readFileSync(file, "utf-8");
    const lines = content.split(/\r?\n/);
    lines.forEach((line, idx) => {
      const trimmed = line.trim();
      if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) return;
      if (/\bthrow\s+new\s+\w*Exception\b/.test(trimmed) || /\bthrow\s+new\s+(Argument|InvalidOperation|NotFound|Validation)Exception\b/.test(trimmed)) {
        violations.push({
          id: vid(),
          severity: "critical",
          module: moduleName,
          rule: "BE-028: Exception Throwing in Handlers",
          message: `Handler class in ${basename(file)} throws exceptions for flow control`,
          file,
          line: idx + 1,
          actual: trimmed,
          fix: "Return Result.Fail or Result<T>.Fail instead of throwing exceptions for business logic validation"
        });
      }
    });
  }

  // ── BE-029: Sealed CQRS Handlers ──
  for (const file of handlers) {
    const content = readFileSync(file, "utf-8");
    const lines = content.split(/\r?\n/);
    lines.forEach((line, idx) => {
      const trimmed = line.trim();
      if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) return;
      const classMatch = trimmed.match(/public\s+class\s+(\w+Handler)\b/);
      if (classMatch) {
        violations.push({
          id: vid(),
          severity: "warning",
          module: moduleName,
          rule: "BE-029: Sealed Handlers",
          message: `Handler class '${classMatch[1]}' in ${basename(file)} is not marked as sealed`,
          file,
          line: idx + 1,
          actual: trimmed,
          fix: "Add the 'sealed' keyword to the handler class definition to allow compiler optimizations"
        });
      }
    });
  }

  // ── BE-030: Managed Code Guarantee ──
  for (const file of csFiles) {
    if (file.includes("Migrations") || file.includes("obj") || file.includes("bin") || file.endsWith(".g.cs")) continue;
    const content = readFileSync(file, "utf-8");
    const lines = content.split(/\r?\n/);
    lines.forEach((line, idx) => {
      const trimmed = line.trim();
      if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) return;
      const isUnsafeCode = (/\bunsafe\s*(\{|class|struct|interface|delegate|void|[a-zA-Z0-9_]+\s*\()/.test(trimmed) && !/["'].*unsafe.*["']/.test(trimmed)) || /\[\s*(DllImport|LibraryImport)\b/.test(trimmed) || (trimmed.includes("Marshal.") && !/["'].*Marshal\..*["']/.test(trimmed));
      if (isUnsafeCode) {
        violations.push({
          id: vid(),
          severity: "critical",
          module: moduleName,
          rule: "BE-030: Managed Code Guarantee",
          message: `File ${basename(file)} uses unsafe block, unmanaged p/invoke, or Marshal commands`,
          file,
          line: idx + 1,
          actual: trimmed,
          fix: "Remove unmanaged/unsafe code to preserve memory safety within the managed CLR runtime"
        });
      }
    });
  }

  // ── BE-031: Write Command Cache Invalidation ──
  const cacheInvalidationCommandsDir = join(application, "Commands");
  if (cacheInvalidationCommandsDir && existsSync(cacheInvalidationCommandsDir)) {
    for (const file of findFiles(cacheInvalidationCommandsDir, ".cs")) {
      if (file.includes("Handler") || file.includes("Validator")) continue;
      const content = readFileSync(file, "utf-8");
      const lines = content.split(/\r?\n/);
      lines.forEach((line, idx) => {
        const trimmed = line.trim();
        if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) return;
        const match = trimmed.match(/\b(record|class)\s+(Update\w+|Delete\w+)(Command|Request)\b/);
        if (match && !content.includes("IInvalidatesCache")) {
          violations.push({
            id: vid(),
            severity: "warning",
            module: moduleName,
            rule: "BE-031: Command Cache Invalidation",
            message: `Command '${match[2]}${match[3]}' in ${basename(file)} does not implement IInvalidatesCache`,
            file,
            line: idx + 1,
            actual: trimmed,
            fix: "Implement IInvalidatesCache to specify cache prefixes to invalidate when data is mutated"
          });
        }
      });
    }
  }

  // ── BE-035: In-Module Command Idempotency Policy ──
  const idempotencyCommandsDir = join(application, "Commands");
  if (idempotencyCommandsDir && existsSync(idempotencyCommandsDir)) {
    for (const file of findFiles(idempotencyCommandsDir, ".cs")) {
      if (file.includes("Handler") || file.includes("Validator") || file.includes("Dto") || file.endsWith(".g.cs")) continue;
      const content = readFileSync(file, "utf-8");
      const commandMatch = content.match(/\bpublic\s+(?:sealed\s+)?(?:record|class)\s+(\w+)[^:]*:\s*[^{;]*\bICommand\b/);
      if (commandMatch) {
        const commandName = commandMatch[1];

        const implementsIdempotent = /\bIIdempotentCommand\b/.test(content);
        const naturalMatch = content.match(/\[\s*NaturallyIdempotent\s*\(\s*(".*?")\s*\)\s*\]/s);
        const exemptMatch = content.match(/\[\s*IdempotencyExempt\s*\(\s*(".*?")\s*\)\s*\]/s);

        if (!implementsIdempotent && !naturalMatch && !exemptMatch) {
          violations.push({
            id: vid(),
            severity: "critical",
            module: moduleName,
            rule: "BE-035: Command Idempotency Policy",
            message: `Mutating command '${commandName}' in ${basename(file)} lacks an explicit idempotency policy (must implement IIdempotentCommand, [NaturallyIdempotent], or [IdempotencyExempt])`,
            file,
            fix: "Implement IIdempotentCommand, or annotate with [NaturallyIdempotent(\"...\")] or [IdempotencyExempt(\"...\")] with non-empty justification"
          });
        } else if (naturalMatch || exemptMatch) {
          const rawReason = (naturalMatch ? naturalMatch[1] : exemptMatch![1]).slice(1, -1).trim();
          const boilerplate = /^(TODO|TBD|boilerplate|reason|none|n\/a|fixme)$/i;
          if (!rawReason || rawReason.length < 10 || boilerplate.test(rawReason) || rawReason.toLowerCase().includes("todo") || rawReason.toLowerCase().includes("boilerplate")) {
            violations.push({
              id: vid(),
              severity: "critical",
              module: moduleName,
              rule: "BE-035: Command Idempotency Policy",
              message: `Command '${commandName}' in ${basename(file)} has boilerplate or insufficient idempotency justification: "${rawReason}"`,
              file,
              fix: "Provide a concrete architectural justification (at least 10 characters) explaining why this command is naturally idempotent or exempt"
            });
          }
        }
      }
    }
  }

  // ── BE-035: Request DTO IdempotencyKey Prohibited ──
  if (application && existsSync(application)) {
    for (const file of findFiles(application, ".cs")) {
      if (file.includes("Migrations") || file.includes("obj") || file.includes("bin") || file.endsWith(".g.cs")) continue;
      if (file.includes("Response") && !file.includes("Request")) continue;
      const isDtoOrRequest = file.includes("DTO") || file.includes("Dto") || file.includes("Request") ||
        /[\\/](?:DTOs|Dtos|Requests)[\\/]/.test(file);
      if (!isDtoOrRequest) continue;

      const content = readFileSync(file, "utf-8");
      if (/\bICommand\b/.test(content)) continue;

      let inResponse = false;
      const lines = content.split(/\r?\n/);
      lines.forEach((line, idx) => {
        const trimmed = line.trim();
        if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) return;
        if (/\b(?:record|class)\s+\w*Response\b/.test(trimmed)) {
          inResponse = true;
        } else if (/\b(?:record|class)\s+\w*(?:Request|Dto|Command)\b/.test(trimmed)) {
          inResponse = false;
        }
        if (inResponse) {
          if (trimmed.includes(");") || trimmed.endsWith("}")) inResponse = false;
          return;
        }
        if (/\bIdempotencyKey\b/.test(trimmed)) {
          violations.push({
            id: vid(),
            severity: "critical",
            module: moduleName,
            rule: "BE-035: Request DTO IdempotencyKey Prohibited",
            message: `Request DTO '${basename(file)}' (line ${idx + 1}) declares IdempotencyKey. Idempotency keys must be transported solely via HTTP header, never in the request body.`,
            file,
            line: idx + 1,
            actual: trimmed,
            expected: "Header-only transport via Idempotency-Key / X-Idempotency-Key",
            fix: "Remove IdempotencyKey from request DTO and retrieve it via ambient IdempotencyContext in command pipeline"
          });
        }
      });
    }
  }

  // ── BE-037 / BE-038 / BE-039: Identity & Auth Security Invariants ──
  if (moduleName === "Identity") {
    violations.push(
      ...scanIdentityAuthSecurityInvariants({
        backendRoot,
        modDir,
        entitiesDir,
        application,
        infrastructure,
        controllerFiles: allControllerFiles,
        moduleName,
        vid,
      })
    );
  }

  // ── BE-032: Public Member XML Documentation ──
  for (const file of csFiles) {
    if (file.includes("Migrations") || file.includes("obj") || file.includes("bin") || file.endsWith(".g.cs")) continue;
    const content = readFileSync(file, "utf-8");
    const lines = content.split(/\r?\n/);
    lines.forEach((line, idx) => {
      const trimmed = line.trim();
      if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) return;
      if (trimmed.startsWith("public ") && (trimmed.includes("class ") || trimmed.includes("interface ") || trimmed.includes("record ") || trimmed.includes("enum ") || trimmed.includes("struct "))) {
        let hasDoc = false;
        for (let i = 1; i <= 3; i++) {
          const prevIdx = idx - i;
          if (prevIdx >= 0) {
            const prevLine = lines[prevIdx].trim();
            if (prevLine.startsWith("///") || prevLine.includes("</summary>")) {
              hasDoc = true;
              break;
            }
          }
        }
        if (!hasDoc) {
          violations.push({
            id: vid(),
            severity: "info",
            module: moduleName,
            rule: "BE-032: Public Member XML Docs",
            message: `Public type definition in ${basename(file)} lacks XML documentation comments`,
            file,
            line: idx + 1,
            actual: trimmed,
            fix: "Add XML documentation comments (/// <summary>) to define the purpose of this public type"
          });
        }
      }
    });
  }

  // BE-004: Commands implement ICommand
  const commandsDir = join(application, "Commands");
  if (existsSync(commandsDir)) {
    for (const file of findFiles(commandsDir, ".cs")) {
      if (file.includes("Handler") || file.includes("Validator")) continue;
      const content = readFileSync(file, "utf-8");
      if (content.includes("record ") && content.includes("Command") && !content.includes("ICommand")) {
        violations.push({ id: vid(), severity: "critical", module: moduleName, rule: "BE-004: ICommand", message: `Command in ${file} doesn't implement ICommand<T>`, file, fix: "Command record should implement ICommand<T> or ICommand" });
      }
    }
  }

  // BE-005: Queries implement IQuery
  const queriesDir = join(application, "Queries");
  if (existsSync(queriesDir)) {
    for (const file of findFiles(queriesDir, ".cs")) {
      if (file.includes("Handler")) continue;
      const content = readFileSync(file, "utf-8");
      if (content.includes("record ") && content.includes("Query") && !content.includes("IQuery")) {
        violations.push({ id: vid(), severity: "critical", module: moduleName, rule: "BE-005: IQuery", message: `Query in ${file} doesn't implement IQuery<T>`, file, fix: "Query record should implement IQuery<T>" });
      }
    }
  }

  // BE-006: DTOs exist
  const dtosDir = join(application, "DTOs");
  if (!existsSync(dtosDir) || readdirSync(dtosDir).length === 0) {
    violations.push({ id: vid(), severity: "warning", module: moduleName, rule: "BE-006: DTOs", message: "No DTOs folder or empty DTOs", file: dtosDir, fix: "Create DTOs for each entity (Response, ListResponse, CreateRequest, UpdateRequest)" });
  }

  // BE-008: Application must not reference Infrastructure or other modules
  const appCsproj = join(application, `${moduleName}.Application.csproj`);
  if (existsSync(appCsproj)) {
    const content = stripXmlCommentsPreserveLines(readFileSync(appCsproj, "utf-8"));
    const refs = [...content.matchAll(/<ProjectReference\b[^>]*\bInclude\s*=\s*["']([^"']+)["'][^>]*\/?>/gi)].map(r => r[1].replace(/\\/g, "/"));
    const infraRef = refs.find(r => r.includes(`${moduleName}.Infrastructure`) || r.includes("Infrastructure.csproj"));
    if (infraRef) {
      violations.push({ id: vid(), severity: "critical", module: moduleName, rule: "BE-008: Dependency Direction", message: "Application references Infrastructure (violates Clean Architecture)", file: appCsproj, actual: infraRef, fix: "Remove Infrastructure project reference from Application.csproj" });
    }
    for (const refPath of refs) {
      const targetAbs = resolve(dirname(appCsproj), refPath);
      const relToModules = relative(modulesDir, targetAbs).replace(/\\/g, "/");
      const targetModule =
        relToModules !== ".." && !relToModules.startsWith("../")
          ? relToModules.split("/")[0]
          : null;
      if (targetModule && targetModule !== moduleName) {
        violations.push({ id: vid(), severity: "critical", module: moduleName, rule: "BE-008: Cross-Module Reference", message: `Application project references another module project '${basename(refPath)}'`, file: appCsproj, actual: refPath, fix: "Communicate via Core contracts or Outbox events instead of cross-module ProjectReference." });
      }
    }
  }

  // BE-009: Domain isolation
  const domainCsproj = join(domain, `${moduleName}.Domain.csproj`);
  if (existsSync(domainCsproj)) {
    const content = stripXmlCommentsPreserveLines(readFileSync(domainCsproj, "utf-8"));
    const refs = [...content.matchAll(/<ProjectReference\b[^>]*\bInclude\s*=\s*["']([^"']+)["'][^>]*\/?>/gi)].map(r => r[1].replace(/\\/g, "/"));
    const violatesDomainIsolation = refs.some((refPath) => {
      const targetAbs = resolve(dirname(domainCsproj), refPath);
      const relToModules = relative(modulesDir, targetAbs).replace(/\\/g, "/");
      const targetModule =
        relToModules !== ".." && !relToModules.startsWith("../")
          ? relToModules.split("/")[0]
          : null;
      if (targetModule && targetModule !== moduleName) return true;
      return refPath.includes("Core.") && !refPath.includes("Core.Domain");
    });
    if (violatesDomainIsolation) {
      violations.push({ id: vid(), severity: "critical", module: moduleName, rule: "BE-009: Domain Isolation", message: "Domain has project references to other modules or non-Core.Domain infrastructure layers", file: domainCsproj, fix: "Domain layer should reference at most Core.Domain and never other modules" });
    }
  }

  // BE-043: EF Core Migration Attribute, BuildTargetModel, Multi-DB Parity & Shared Config Guard
  violations.push(...scanBackendMigrationAndConfigParity(infrastructure, moduleName, vid));

  // BE-046, BE-047, BE-049: DataExchange, Reporting & Document Rendering Boundaries
  violations.push(...scanBackendDataExchangeModuleRules(modDir, moduleName, vid));

  if (depth === "standard") return violations;

  // ── Deep checks ──

  // BE-007: Controller dispatches only via ISender

  if (allControllerFiles.length > 0) {
    const businessLogicPatterns = [
      /(?:_context|_dbContext|_repository|\.Set<\w+>\(\))\s*\.\s*(?:Where|Select|Any|First|Single)\s*\(/,
      /\.SaveChangesAsync/,
      /\.AddAsync\s*\(/,
      /\.UpdateAsync\s*\(/,
      /\.DeleteAsync\s*\(/,
      /\.RemoveRange\s*\(/
    ];
    for (const file of allControllerFiles) {
      const content = readFileSync(file, "utf-8");
      if (content.includes("CQRS-EXCEPTION") || content.includes("ARCH-EXCEPTION")) continue;

      // Check for raw repository, DbContext, or direct Application/Domain Service injection (fields + C# 12 primary constructors)
      const primaryCtorParamsMatch = stripCSharpComments(content).match(/\bclass\s+\w+Controller\s*\(([\s\S]*?)\)/);
      const primaryCtorParams = primaryCtorParamsMatch ? primaryCtorParamsMatch[1] : "";
      const unauthorizedInjections = [
        { pattern: /\breadonly\s+\w*DbContext\b/, ctorPattern: /(?:^|[,\s])(?:\w+\.)*\w*DbContext\s+\w+/, name: "DbContext" },
        { pattern: /\breadonly\s+I\w*Repository\b/, ctorPattern: /(?:^|[,\s])(?:\w+\.)*I\w*Repository\s+\w+/, name: "Repository" },
        { pattern: /\breadonly\s+I(?!IdEncryptionService\b|CurrentUser\b|Logger\b|Configuration\b|UploadService\b|DownloadService\b|FileService\b|SamlClientService\b|SamlServerService\b|CacheService\b|JwtService\b)\w*Service\b/, ctorPattern: /(?:^|[,\s])(?:\w+\.)*I(?!IdEncryptionService\b|CurrentUser\b|Logger\b|Configuration\b|UploadService\b|DownloadService\b|FileService\b|SamlClientService\b|SamlServerService\b|CacheService\b|JwtService\b)\w*Service\s+\w+/, name: "Service" }
      ];
      for (const injection of unauthorizedInjections) {
        if (injection.pattern.test(content) || (primaryCtorParams && injection.ctorPattern.test(primaryCtorParams))) {
          violations.push({
            id: vid(),
            severity: "critical",
            module: moduleName,
            rule: "BE-007: Controller Injection",
            message: `Controller ${basename(file)} directly injects a ${injection.name} (violates Clean Architecture dependency flow)`,
            file,
            fix: `Remove ${injection.name} injection; dispatch commands/queries via ISender`
          });
        }
      }

      // Check for inline business logic or database/query execution in controllers (CQRS audit)
      for (const pattern of businessLogicPatterns) {
        if (pattern.test(content)) {
          violations.push({
            id: vid(),
            severity: "critical",
            module: moduleName,
            rule: "BE-007: Controller Logic",
            message: `Controller ${basename(file)} contains inline business/persistence logic (${pattern.source})`,
            file,
            fix: "Move queries/persistence calls out of the controller and into a Command/Query handler"
          });
          break;
        }
      }
    }
  }

  // BE-012: Command handlers use IUnitOfWork
  if (existsSync(commandsDir)) {
    for (const file of findFiles(commandsDir, ".cs").filter(f => f.includes("Handler"))) {
      const content = readFileSync(file, "utf-8");
      if (!content.includes("ICommandHandler")) continue;
      const hasUoW = /I\w*UnitOfWork/i.test(content);
      const hasSave = content.includes("SaveChangesAsync") || content.includes("CommitTransactionAsync") || content.includes("BeginTransactionAsync");
      const hasBulk = /\.Bulk\w+Async/.test(content);
      if (!hasUoW && !hasSave && !hasBulk) {
        const doesWrites = /\.(Add|Update|Delete|Remove|Insert|Create)(?:Async)?\s*\(/.test(content) || /\.\w+Repository\.\w*(Add|Update|Delete|Remove|Insert|Create)/.test(content);
        if (doesWrites) {
          violations.push({ id: vid(), severity: "warning", module: moduleName, rule: "BE-012: UnitOfWork", message: `Handler ${basename(file)} performs writes without IUnitOfWork`, file, fix: `Inject I${moduleName}UnitOfWork or IUnitOfWork and call SaveChangesAsync` });
        }
      }
    }
  }

  // BE-013: EF entity configurations
  const configDir1 = join(infrastructure, "Persistence", "EntityConfigurations");
  const configDir2 = join(infrastructure, "Persistence", "Configurations");
  const hasConfigs = (existsSync(configDir1) && readdirSync(configDir1).filter(f => f.endsWith(".cs")).length > 0) ||
                     (existsSync(configDir2) && readdirSync(configDir2).filter(f => f.endsWith(".cs")).length > 0);
  if (!hasConfigs) {
    violations.push({ id: vid(), severity: "info", module: moduleName, rule: "BE-013: EF Configs", message: "No entity configurations in Persistence/EntityConfigurations/ or Configurations/", file: configDir1, contributingFiles: [configDir2], fix: "Add IEntityTypeConfiguration<T> for each entity" });
  }

  // BE-014: FluentValidation validators
  const hasValidators = existsSync(commandsDir) && findFiles(commandsDir, ".cs").some(f => readFileSync(f, "utf-8").includes("AbstractValidator"));
  if (!hasValidators) {
    violations.push({ id: vid(), severity: "info", module: moduleName, rule: "BE-014: Validators", message: "No FluentValidation validators found for commands", file: commandsDir, fix: "Add AbstractValidator<T> for each command with input validation" });
  }

  // BE-020: File length audit
  for (const file of findFiles(modDir, ".cs")) {
    if (file.includes("Migrations") || file.includes("obj") || file.includes("bin") || file.endsWith(".g.cs")) continue;
    const content = readFileSync(file, "utf-8");
    if (content.includes("FILE-EXCEPTION")) continue;
    const lines = content.split("\n");
    if (lines.length > 300) {
      violations.push({
        id: vid(),
        severity: "warning",
        module: moduleName,
        rule: "BE-020: File Length",
        message: `File ${basename(file)} is ${lines.length} lines long, exceeding the 300-line warning threshold`,
        file,
        actual: `${lines.length} lines`,
        expected: "<= 300 lines",
        fix: "Refactor file by splitting into smaller classes, partial classes, or utilizing helper methods/services"
      });
    }

  }

  // BE-033: Cross-Module EF Navigation Prohibited
  const infraPersistenceDir = join(infrastructure, "Persistence", "Configurations");
  if (existsSync(infraPersistenceDir)) {
    for (const file of findFiles(infraPersistenceDir, ".cs")) {
      const content = readFileSync(file, "utf-8");
      const crossUsingMatch = content.match(/using\s+Scripe\.Module\.([a-zA-Z0-9]+)\.(Domain|Infrastructure)/g);
      if (crossUsingMatch) {
        for (const m of crossUsingMatch) {
          const parts = m.split(".");
          if (parts.length >= 3) {
            const referencedModule = parts[2];
            if (referencedModule.toLowerCase() !== moduleName.toLowerCase()) {
              violations.push({
                id: vid(),
                severity: "critical",
                module: moduleName,
                rule: "BE-033: Cross-Module EF Navigation Prohibited",
                message: `EF Configuration in ${basename(file)} directly references external module '${referencedModule}'`,
                file,
                actual: m,
                expected: "Zero cross-module physical EF navigation or foreign keys; use logical Guid ID",
                fix: "Replace physical navigation property with logical Guid property"
              });
            }
          }
        }
      }
    }
  }

  // Suppress scripeRoot unused warning
  void scripeRoot;

  return violations;
}

// ── Identity Auth Security Invariants (BE-037, BE-038, BE-039) ──────

const TRUSTED_CLAIM_OR_INTERNAL_SOURCE_RE =
  /\b(?:FindFirst|GetClaim|ClaimTypes|GetUserId|AuthenticateAsync|HttpContext\.User|OpenIddictConstants|sourcePrincipal|sessionPrincipal|principal\.|_currentUser|HierarchyPath|aaguid|GetValue)\b|\.Split\s*\(/;

const EXTERNAL_ENCRYPTED_ID_VAR_RE =
  /^(?:id|(?:raw|encrypted)?(?:tenant|provider|customerAccount|user|role|permission|session|externalLogin|passkey|delegation|group|workspace|account|target|item)Id|encryptedId|rawId)$/i;

const IGNORED_GUID_PROPERTY_NAMES = new Set([
  "CorrelationId",
  "TraceId",
  "RequestId",
  "ClientId",
  "SpanId",
  "EventId",
  "Aaguid",
]);

const PRE_AUTH_REPO_METHOD_NAME_RE =
  /(?:ForLogin|ForPasswordReset|ForAccountSetup|SetupToken|MagicLink|ResetToken|AcrossTenants|LoginDiscovery|ByUsernameOrEmail|ByEmail(?!s)|ByPhone|BySessionToken|ByClientId|BySamlSpEntityId|ByRef|ByCheckoutSessionId|ForAuthorization|PasswordReset|VerifySetup)/;

const BE037_CRITICAL_AUTH_PATH_RE =
  /(?:^|\/)(?:Controllers\/Auth|Commands\/Auth|Queries\/Auth|Commands\/Account|Queries\/Account|Commands\/Passkey|Queries\/Passkey|Commands\/Signup|Queries\/Signup|Commands\/QrLogin|Commands\/IdentityProvider|Queries\/IdentityProvider|Commands\/OAuthApplication|Queries\/OAuthApplication|Queries\/GetOidc\w+|Queries\/ValidateOidc\w+|Commands\/Workspace|Queries\/Workspace)(?:\/|$)/i;

const BE037_CRITICAL_AUTH_FILE_RE =
  /(?:Auth|Login|Logout|Reset|Recovery|Password|TwoFactor|2FA|Mfa|Passkey|Sudo|Signup|Setup|Oidc|Saml|QrLogin|QrSignIn|Session|Impersonat|ExternalLogin|MagicLink|Verification|Verify|AccountController)/i;

const BE037_LEGACY_RBAC_PATH_RE =
  /(?:^|\/)(?:Commands|Queries)\/(?:Role|UserGroup|Permission)s?(?:\/|$)|\/Controllers\/Identity\/(?:Roles|UserGroups|Permissions)Controller/i;

const BE037_LEGACY_RBAC_FILE_RE =
  /(?:Role|UserGroup|Permission).*(?:Handler|Validator|Controller)(?:\.[A-Za-z]+)?\.cs$/i;

/**
 * Classifies BE-037 severity so auth, setup, recovery, and session boundaries fail closed
 * as `critical`, while legacy authorized RBAC Role/UserGroup/Permission management handlers
 * emit `warning` without breaking existing raw-GUID callers.
 */
function resolveBe037Severity(filePath: string): "critical" | "warning" {
  const normalized = filePath.replace(/\\/g, "/");
  const fileName = basename(normalized);

  if (
    BE037_CRITICAL_AUTH_PATH_RE.test(normalized) ||
    BE037_CRITICAL_AUTH_FILE_RE.test(fileName)
  ) {
    return "critical";
  }

  if (
    BE037_LEGACY_RBAC_PATH_RE.test(normalized) ||
    BE037_LEGACY_RBAC_FILE_RE.test(fileName)
  ) {
    return "warning";
  }

  return "critical";
}

function extractCSharpCallArgs(source: string, openParenIdx: number): string {
  if (source[openParenIdx] !== "(") return "";
  let depth = 0;
  for (let i = openParenIdx; i < source.length; i++) {
    const ch = source[i];
    if (ch === "(") depth++;
    else if (ch === ")") {
      depth--;
      if (depth === 0) return source.slice(openParenIdx + 1, i);
    }
  }
  return "";
}

function splitFirstCSharpArg(argsText: string): string {
  let paren = 0;
  let angle = 0;
  let bracket = 0;
  for (let i = 0; i < argsText.length; i++) {
    const ch = argsText[i];
    if (ch === "(") paren++;
    else if (ch === ")" && paren > 0) paren--;
    else if (ch === "<") angle++;
    else if (ch === ">" && angle > 0 && argsText[i - 1] !== "=") angle--;
    else if (ch === "[") bracket++;
    else if (ch === "]" && bracket > 0) bracket--;
    else if (ch === "," && paren === 0 && angle === 0 && bracket === 0) {
      return argsText.slice(0, i).trim();
    }
  }
  return argsText.trim();
}

function resolveRepositoryEntityFromDbSetProp(
  propName: string,
  tenantFilteredEntities: Set<string>
): string | null {
  if (tenantFilteredEntities.has(propName)) return propName;
  if (propName.endsWith("ies")) {
    const singular = propName.slice(0, -3) + "y";
    if (tenantFilteredEntities.has(singular)) return singular;
  }
  if (propName.endsWith("es")) {
    const singular = propName.slice(0, -2);
    if (tenantFilteredEntities.has(singular)) return singular;
  }
  if (propName.endsWith("s")) {
    const singular = propName.slice(0, -1);
    if (tenantFilteredEntities.has(singular)) return singular;
  }
  return null;
}

function extractCSharpMethodBody(
  stripped: string,
  headerEndIdx: number
): string {
  let i = headerEndIdx;
  while (i < stripped.length && /\s/.test(stripped[i])) i++;
  if (stripped[i] === "=" && stripped[i + 1] === ">") {
    const semi = stripped.indexOf(";", i + 2);
    return semi === -1 ? stripped.slice(i) : stripped.slice(i, semi + 1);
  }
  if (stripped[i] !== "{") return "";
  let depth = 0;
  for (let j = i; j < stripped.length; j++) {
    if (stripped[j] === "{") depth++;
    else if (stripped[j] === "}") {
      depth--;
      if (depth === 0) return stripped.slice(i, j + 1);
    }
  }
  return stripped.slice(i);
}

function collectTenantFilteredIdentityEntities(entitiesDir: string): Set<string> {
  const result = new Set<string>();
  if (!existsSync(entitiesDir)) return result;
  for (const file of findFiles(entitiesDir, ".cs")) {
    const stripped = stripCSharpCommentsAndStrings(readFileSync(file, "utf-8"));
    if (/\bpublic\s+(?:virtual\s+|required\s+)?Guid\??\s+TenantId\b/.test(stripped)) {
      const classMatch = stripped.match(/\bclass\s+(\w+)\b/);
      result.add(classMatch ? classMatch[1] : basename(file, ".cs").split(".")[0]);
    }
  }
  return result;
}

function discoverHostApiSecurityFiles(backendRoot: string): string[] {
  const results: string[] = [];
  for (const hostCandidate of ["Host", "SCRIPE-API", "API"]) {
    const apiDir = join(backendRoot, "src", hostCandidate, "API");
    const rootDir = existsSync(apiDir) ? apiDir : join(backendRoot, "src", hostCandidate);
    if (!existsSync(rootDir)) continue;
    for (const sub of ["Middleware", "Services", "Extensions"]) {
      const subDir = join(rootDir, sub);
      if (existsSync(subDir)) {
        results.push(...findFiles(subDir, ".cs"));
      }
    }
    break;
  }
  return results;
}

function scanIdentityAuthSecurityInvariants(params: {
  backendRoot: string;
  modDir: string;
  entitiesDir: string;
  application: string;
  infrastructure: string;
  controllerFiles: string[];
  moduleName: string;
  vid: () => string;
}): Violation[] {
  const {
    backendRoot,
    modDir,
    entitiesDir,
    application,
    infrastructure,
    controllerFiles,
    moduleName,
    vid,
  } = params;
  const violations: Violation[] = [];

  // ── BE-037: Encrypted ID Parsing Invariant (prohibit Guid.TryParse on external encrypted IDs) ──
  const be037Files = Array.from(
    new Set([
      ...controllerFiles,
      ...(existsSync(application) ? findFiles(application, ".cs") : []),
    ])
  ).filter((f) => !shouldSkipCSharpScanFile(f) && !f.includes("Tests"));

  for (const file of be037Files) {
    const raw = readFileSync(file, "utf-8");
    if (hasArchException(raw)) continue;
    const stripped = stripCSharpCommentsAndStrings(raw);
    const rawLines = raw.split(/\r?\n/);
    const strippedLines = stripped.split(/\r?\n/);

    const tryParseRe = /\bGuid\s*\.\s*TryParse\s*\(/g;
    let match: RegExpExecArray | null;
    while ((match = tryParseRe.exec(stripped)) !== null) {
      const lineNum = getLineNumberAtOffset(stripped, match.index);
      if (hasArchException(raw, lineNum, lineNum)) continue;

      const openParenIdx = stripped.indexOf("(", match.index);
      const firstArg = splitFirstCSharpArg(extractCSharpCallArgs(stripped, openParenIdx));
      if (!firstArg || TRUSTED_CLAIM_OR_INTERNAL_SOURCE_RE.test(firstArg)) continue;

      const memberMatch = firstArg.match(
        /^(?:request|command|cmd|query|dto|input|model|payload|filter|assignment|item|p)(?:\.[A-Za-z_]\w*)*\.([A-Za-z_]\w*)$/
      );
      let isExternalIdViolation = false;
      if (memberMatch) {
        const propName = memberMatch[1];
        if (/^(?:Id|[A-Za-z_]\w*Id)$/.test(propName) && !IGNORED_GUID_PROPERTY_NAMES.has(propName)) {
          isExternalIdViolation = true;
        }
      } else if (EXTERNAL_ENCRYPTED_ID_VAR_RE.test(firstArg) ||
          (/^[a-zA-Z_]\w*Id$/.test(firstArg) &&
            !IGNORED_GUID_PROPERTY_NAMES.has(firstArg[0].toUpperCase() + firstArg.slice(1)))) {
        const lookbackStart = Math.max(0, lineNum - 41);
        const precedingSlice = strippedLines.slice(lookbackStart, lineNum).join("\n");
        if (!TRUSTED_CLAIM_OR_INTERNAL_SOURCE_RE.test(precedingSlice)) {
          isExternalIdViolation = true;
        }
      }

      if (isExternalIdViolation) {
        const be037Severity = resolveBe037Severity(file);
        violations.push({
          id: vid(),
          severity: be037Severity,
          module: moduleName,
          rule: "BE-037: Encrypted ID Parsing Invariant",
          message: `${basename(file)} (line ${lineNum}) calls Guid.TryParse('${firstArg}') on an external identifier instead of _idEncryption.TryDecrypt or EncryptedGuidModelBinder`,
          file,
          line: lineNum,
          actual: (rawLines[lineNum - 1] || match[0]).trim(),
          expected: "EncryptedGuidModelBinder or _idEncryption.TryDecrypt(...) failing closed with 422/404",
          fix: "Remove Guid.TryParse fallback on external encrypted IDs and resolve exclusively via EncryptedGuidModelBinder or _idEncryption.TryDecrypt",
        });
      }
    }
  }

  // ── BE-038: Hardcoded Session Lifetime Prohibited ──
  const be038Files = Array.from(
    new Set([
      ...findFiles(modDir, ".cs"),
      ...controllerFiles,
      ...discoverHostApiSecurityFiles(backendRoot),
    ])
  ).filter(
    (f) =>
      !shouldSkipCSharpScanFile(f) &&
      !f.replace(/\\/g, "/").includes("/Seeding/") &&
      !f.includes("Tests")
  );

  for (const file of be038Files) {
    const raw = readFileSync(file, "utf-8");
    if (hasArchException(raw)) continue;
    const stripped = stripCSharpCommentsAndStrings(raw);
    const rawLines = raw.split(/\r?\n/);
    const strippedLines = stripped.split(/\r?\n/);

    const addHoursRe =
      /\b(?:DateTime|DateTimeOffset)\s*\.\s*UtcNow\s*\.\s*AddHours\s*\(\s*1\s*\)|\b(?:now|utcNow)\s*\.\s*AddHours\s*\(\s*1\s*\)/g;
    let match: RegExpExecArray | null;
    while ((match = addHoursRe.exec(stripped)) !== null) {
      const lineNum = getLineNumberAtOffset(stripped, match.index);
      if (hasArchException(raw, lineNum, lineNum)) continue;

      let stmtStart = lineNum - 1;
      for (let i = lineNum - 2; i >= Math.max(0, lineNum - 8); i--) {
        const prev = strippedLines[i]?.trim() ?? "";
        if (prev.includes(";") || prev === "}" || prev.startsWith("public ") || prev.startsWith("private ") || prev.startsWith("internal ") || prev.startsWith("protected ")) {
          break;
        }
        stmtStart = i;
      }
      let stmtEnd = lineNum;
      for (let i = lineNum; i < Math.min(strippedLines.length, lineNum + 5); i++) {
        const next = strippedLines[i]?.trim() ?? "";
        stmtEnd = i + 1;
        if (next.includes(";") || next === "}") {
          break;
        }
      }
      const contextSlice = strippedLines.slice(stmtStart, stmtEnd).join("\n");
      const isSessionLifetimeContext =
        /\b(?:ExpiresAt|ExpiresAtUtc|TokenResponse|[A-Z]\w*TokenData|RefreshToken|JwtSecurityToken|SecurityTokenDescriptor)\b/.test(
          contextSlice
        ) || /\bexpires\s*:/.test(contextSlice);

      if (isSessionLifetimeContext) {
        violations.push({
          id: vid(),
          severity: "critical",
          module: moduleName,
          rule: "BE-038: Hardcoded Session Lifetime Prohibited",
          message: `${basename(file)} (line ${lineNum}) hardcodes a 1-hour JWT/session lifetime via AddHours(1) instead of resolving IJwtService/ISessionIssuerService policy expiration`,
          file,
          line: lineNum,
          actual: (rawLines[lineNum - 1] || match[0]).trim(),
          expected: "IJwtService.GetAccessTokenExpiresAtUtc(...) or ISessionIssuerService policy-derived ExpiresAt",
          fix: "Route token/session expiration through ISessionIssuerService / IJwtService using JwtOptions and ISecurityPolicyService",
        });
      }
    }
  }

  // ── BE-039: Pre-Auth Query Filter Bypass ──
  const reposDir = join(infrastructure, "Persistence", "Repositories");
  const tenantFilteredEntities = collectTenantFilteredIdentityEntities(entitiesDir);
  if (existsSync(reposDir) && tenantFilteredEntities.size > 0) {
    const repoFiles = findFiles(reposDir, ".cs").filter((f) => !shouldSkipCSharpScanFile(f));
    for (const file of repoFiles) {
      const raw = readFileSync(file, "utf-8");
      if (hasArchException(raw)) continue;
      const stripped = stripCSharpCommentsAndStrings(raw);
      const rawLines = raw.split(/\r?\n/);

      const baseEntityMatch = stripped.match(/\bRepository\s*<\s*(\w+)\s*,/);
      const defaultRepoEntity = baseEntityMatch ? baseEntityMatch[1] : null;

      const methodRe =
        /\bpublic\s+(?:(?:override|virtual|new|sealed|static|async)\s+)*Task(?:<[^>]+>)?\s+(\w+)\s*\([^)]*\)/g;
      let m: RegExpExecArray | null;
      while ((m = methodRe.exec(stripped)) !== null) {
        const methodName = m[1];
        if (!PRE_AUTH_REPO_METHOD_NAME_RE.test(methodName)) continue;

        const body = extractCSharpMethodBody(stripped, m.index + m[0].length);
        if (!body) continue;

        const executesEfQuery =
          /\b(?:AsQueryable|AsNoTracking|DbSet|FirstOrDefaultAsync|SingleOrDefaultAsync|ToListAsync|AnyAsync|CountAsync|ExecuteUpdateAsync)\b/.test(
            body
          ) || /_(?:context|db)\.\w+/.test(body);
        if (!executesEfQuery) continue;

        let targetsTenantFilteredEntity = false;
        for (const setMatch of body.matchAll(/\.Set<\s*(\w+)\s*>\s*\(/g)) {
          if (tenantFilteredEntities.has(setMatch[1])) {
            targetsTenantFilteredEntity = true;
            break;
          }
        }
        if (!targetsTenantFilteredEntity) {
          for (const propMatch of body.matchAll(/(?:_(?:context|db)|Context)\.(\w+)/g)) {
            if (resolveRepositoryEntityFromDbSetProp(propMatch[1], tenantFilteredEntities)) {
              targetsTenantFilteredEntity = true;
              break;
            }
          }
        }
        if (
          !targetsTenantFilteredEntity &&
          defaultRepoEntity &&
          tenantFilteredEntities.has(defaultRepoEntity) &&
          /\b(?:AsQueryable|AsNoTracking|DbSet)\b/.test(body)
        ) {
          targetsTenantFilteredEntity = true;
        }
        if (!targetsTenantFilteredEntity) continue;

        const bypassesFilter =
          /\.(?:IgnoreQueryFilters|AsQueryableIgnoreFilters|AsNoTrackingIgnoreFilters|Unfiltered)\s*\(/.test(
            body
          ) ||
          /\b(?:AsQueryableIgnoreFilters|AsNoTrackingIgnoreFilters|Unfiltered)\s*\(/.test(body);
        if (bypassesFilter) continue;

        const lineNum = getLineNumberAtOffset(stripped, m.index);
        const rawBlock = rawLines
          .slice(Math.max(0, lineNum - 6), Math.min(rawLines.length, lineNum + body.split("\n").length))
          .join("\n");
        const hasDocumentedPreAuthScope =
          /\/\/\s*(?:ARCH-EXCEPTION|Pre-auth\s+(?:tenant-scoped|lookup))/i.test(rawBlock);
        if (hasDocumentedPreAuthScope) continue;

        violations.push({
          id: vid(),
          severity: "critical",
          module: moduleName,
          rule: "BE-039: Pre-Auth Query Filter Bypass",
          message: `Pre-auth repository query '${methodName}' in ${basename(file)} queries a tenant-filtered entity without IgnoreQueryFilters()`,
          file,
          line: lineNum,
          actual: (rawLines[lineNum - 1] || m[0]).trim(),
          expected: ".IgnoreQueryFilters() / AsQueryableIgnoreFilters() / AsNoTrackingIgnoreFilters() with explicit !IsDeleted and tenant/status predicates",
          fix: "Add .IgnoreQueryFilters() (or AsNoTrackingIgnoreFilters()/AsQueryableIgnoreFilters()) and enforce explicit !IsDeleted and tenant/active predicates",
        });
      }
    }
  }

  return violations;
}


// ── Mobile Scanner (SCRIPE-Coach-App) ─────────────────────────────

export function scanMobileApp(mobileRoot: string): Violation[] {
  const violations: Violation[] = [];
  let idCounter = 0;
  const vid = () => `MO-V${String(++idCounter).padStart(3, "0")}`;

  const featuresDir = join(mobileRoot, "lib", "features");
  if (!existsSync(featuresDir)) return violations;

  const features = readdirSync(featuresDir, { withFileTypes: true })
    .filter(d => d.isDirectory())
    .map(d => d.name);

  for (const feat of features) {
    const featDir = join(featuresDir, feat);
    const presDir = join(featDir, "presentation");

    // MO-005: Feature Structure
    if (!existsSync(presDir)) {
      violations.push({
        id: vid(),
        severity: "info",
        module: `mobile/${feat}`,
        feature: feat,
        rule: "MO-005: Mobile Feature Structure",
        file: presDir,
        message: `Mobile feature "${feat}" does not have a presentation/ directory`,
        fix: `Create lib/features/${feat}/presentation/ with views/ and blocs/`
      });
    }

    if (existsSync(presDir)) {
      const presFiles = findFiles(presDir, ".dart");
      for (const file of presFiles) {
        const content = readFileSync(file, "utf-8");

        // MO-001: Direct Dio calls prohibited in presentation
        if (content.includes("package:dio/dio.dart") || /\bDio\b/.test(content)) {
          violations.push({
            id: vid(),
            severity: "critical",
            module: `mobile/${feat}`,
            feature: feat,
            rule: "MO-001: Direct Dio Calls Prohibited",
            message: `Presentation file ${basename(file)} imports or accesses Dio directly`,
            file,
            actual: "Dio accessed in presentation layer",
            expected: "Access data through an injected repository",
            fix: "Move network calls to a repository in data/ and inject into the BLoC"
          });
        }

        // MO-002: Direct Drift calls prohibited in presentation
        if (content.includes("package:drift/drift.dart")) {
          violations.push({
            id: vid(),
            severity: "critical",
            module: `mobile/${feat}`,
            feature: feat,
            rule: "MO-002: Direct Drift Calls Prohibited",
            message: `Presentation file ${basename(file)} imports Drift directly`,
            file,
            actual: "package:drift/drift.dart imported in presentation",
            expected: "Access local persistence via repository abstraction",
            fix: "Wrap database queries in a repository and access via BLoC"
          });
        }

        // MO-003: SafeBloc Inheritance Mandate
        if (file.endsWith("_bloc.dart")) {
          if (content.includes("extends Bloc<") && !content.includes("extends SafeBloc<")) {
            violations.push({
              id: vid(),
              severity: "warning",
              module: `mobile/${feat}`,
              feature: feat,
              rule: "MO-003: SafeBloc Inheritance Mandate",
              message: `BLoC in ${basename(file)} extends raw Bloc instead of SafeBloc`,
              file,
              actual: "extends Bloc<",
              expected: "extends SafeBloc<",
              fix: "Inherit from SafeBloc to ensure proper tenant boundary cleanup and cancellation"
            });
          }
        }

        // MO-004: Direct data/model/datasource imports prohibited in presentation
        const strippedDart = stripTsComments(content);
        const dartImportRe = /(?:^|\n)\s*import\s+['"]([^'"]*(?:\/data\/|\/models\/|\/datasources\/)[^'"]*)['"]/g;
        let dartMatch: RegExpExecArray | null;
        while ((dartMatch = dartImportRe.exec(strippedDart)) !== null) {
          const importIdx = dartMatch[0].indexOf("import");
          const offset = dartMatch.index + (importIdx >= 0 ? importIdx : 0);
          const lineNum = strippedDart.slice(0, offset).split("\n").length;
          violations.push({
            id: vid(),
            severity: "critical",
            module: `mobile/${feat}`,
            feature: feat,
            rule: "MO-004: Direct Data Import Prohibited",
            message: `Presentation file ${basename(file)} directly imports from data/models/datasources layer`,
            file,
            line: lineNum,
            actual: dartMatch[0].replace(/\s+/g, " ").trim(),
            expected: "Import domain entities, repositories, or presentation state only",
            fix: "Depend on domain interfaces and inject data implementations via core/di."
          });
        }
      }
    }
  }

  return violations;
}

// ── Domain-First Naming Governance (BE-036 / FE-034) ─────────────

const EPHEMERAL_PASCAL_TOKEN_RE =
  /(?:Wave\d+|Phase[A-D](?=\b|[A-Z0-9._-])|Phase\d+|Task\d+|Sprint\d+|Ticket\d+|Milestone\d+)/;
const EPHEMERAL_DELIMITED_TOKEN_RE =
  /(?:^|[-_.])(?:wave[-_]?\d+|phase[-_]?\d+|phase[-_][a-d]|phase[a-c]|task[-_]?\d+|sprint[-_]?\d+|ticket[-_]?\d+|milestone[-_]?\d+)(?=$|[-_.])/;

const FRONTEND_CODE_EXTS = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs"];
/** FE-020 reviews source ownership. File size alone is not a runtime performance metric. */
function frontendLengthFinding(
  file: string, relativeFile: string, moduleName: string, vid: () => string, feature?: string
): Violation | undefined {
  const path = relativeFile.replace(/\\/g, "/");
  if (/(^|\/)(__tests__|__mocks__|fixtures|tests|generated|locales)\//i.test(path) ||
      /\.(test|spec|stories|gen|generated|d|en|ar)\.tsx?$/i.test(path)) return;
  const content = readFileSync(file, "utf8");
  if (content.includes("FILE-EXCEPTION")) return;
  const count = content.split(/\r\n?|\n/).length - Number(/[\r\n]$/.test(content));
  if (count <= 300) return;
  const fix = file.endsWith(".tsx")
    ? "Review component responsibilities. Extract pure logic and independent UI sections, preserving permissions, EN/AR behavior and public props."
    : "Review responsibilities. Separate unrelated contracts or pure operations and test the public API.";
  return {
    id: vid(), severity: "warning", module: moduleName, feature,
    rule: "FE-020: File Length",
    message: path + " has " + count + " lines, exceeding the 300-line review threshold.",
    file, actual: count + " lines", expected: "<= 300 lines", fix,
  };
}

/** Feature scans own only discovered src directories. Include sibling code such as shared/auth/core. */
export function scanSharedFrontendLengths(
  frontendRoot: string, opts: { modules?: string[]; exclude?: string[] } = {},
  modules = discoverFrontendModules(frontendRoot)
): Violation[] {
  const src = resolve(frontendRoot, "src");
  if (!existsSync(src)) return [];
  const matches = (name: string, filters?: string[]) =>
    filters?.some(filter => name.toLowerCase().includes(filter.toLowerCase()));
  const featureRoots = new Set(modules.flatMap(m => m.features.map(f => resolve(f.srcPath))));
  const moduleOwners = new Set(modules.map(m => m.module));
  const walk = findFilesFilteredDetailed(
    src, [".ts", ".tsx"], FRONTEND_SKIP_DIRS, frontendRoot, undefined,
    (dir, name) => name === "_template" || featureRoots.has(dir)
  );
  const issues: Violation[] = [];
  const vid = () => "FE-LEN-" + String(issues.length + 1).padStart(3, "0");
  if (walk.truncatedDir) issues.push(createIncompleteAuditViolation("Frontend", walk.truncatedDir, vid()));
  for (const file of walk.files) {
    const rel = relative(src, file).replace(/\\/g, "/");
    const parts = rel.split("/");
    let owner = parts.length > 1 ? parts[0] : "frontend";
    if (owner === "modules" && parts.length > 2) {
      const category = parts[1];
      owner = moduleOwners.has(category) || parts.length === 3 ? category : category + "/" + parts[2];
    }
    if (opts.modules?.length && !matches(owner, opts.modules)) continue;
    if (matches(owner, opts.exclude)) continue;
    const issue = frontendLengthFinding(file, rel, owner, vid);
    if (issue) issues.push(issue);
  }
  return issues;
}

const FRONTEND_SKIP_DIRS = new Set(["node_modules", ".next", "dist", "build", "coverage", ".git"]);
const BACKEND_SKIP_DIRS = new Set(["bin", "obj", "Migrations", ".git", "node_modules"]);

/**
 * Returns the matched ephemeral delivery-artifact token if `identifierOrFilename`
 * violates Domain-First Naming Governance (BE-036 / FE-034), or null when compliant.
 *
 * Preserves safe domain vocabulary: `GradientWaveLayout`, `*Ticket` auth tokens without
 * trailing delivery indices, WorkManagement `Task` domain nouns, and UI wizard `Step\d+`.
 */
export function findEphemeralNamingToken(identifierOrFilename: string): string | null {
  const stem = identifierOrFilename
    .replace(/(?:\.(?:test|spec))?\.(?:cs|tsx?|jsx?|mjs|cjs)$/i, "");
  const pascalMatch = stem.match(EPHEMERAL_PASCAL_TOKEN_RE);
  if (pascalMatch) return pascalMatch[0];
  const lowerStem = stem.toLowerCase();
  const delimMatch = lowerStem.match(EPHEMERAL_DELIMITED_TOKEN_RE);
  if (delimMatch) {
    return delimMatch[0].replace(/^[-_.]+/, "");
  }
  return null;
}

function shouldSkipCSharpScanFile(filePath: string): boolean {
  const normalized = filePath.replace(/\\/g, "/");
  return (
    normalized.includes("/Migrations/") ||
    normalized.includes("/obj/") ||
    normalized.includes("/bin/") ||
    normalized.endsWith(".g.cs")
  );
}

/**
 * Strips C# comments and string/char literal contents while preserving line breaks
 * so 1-indexed declaration line numbers stay exact.
 */
function stripCSharpCommentsAndStrings(source: string): string {
  let out = "";
  let i = 0;
  const len = source.length;
  while (i < len) {
    const ch = source[i];
    const next = i + 1 < len ? source[i + 1] : "";
    if (ch === "/" && next === "/") {
      while (i < len && source[i] !== "\n") {
        out += " ";
        i++;
      }
      continue;
    }
    if (ch === "/" && next === "*") {
      out += "  ";
      i += 2;
      while (i < len && !(source[i] === "*" && i + 1 < len && source[i + 1] === "/")) {
        out += source[i] === "\n" ? "\n" : " ";
        i++;
      }
      if (i < len) {
        out += "  ";
        i += 2;
      }
      continue;
    }
    if ((ch === "@" && next === '"') || (ch === "$" && next === "@") || ch === '"') {
      const isVerbatim = (ch === "@" && next === '"') || (ch === "$" && next === "@");
      if (ch === "$" && next === "@" && i + 2 < len && source[i + 2] === '"') {
        out += '  "';
        i += 3;
      } else if (ch === "@" && next === '"') {
        out += ' "';
        i += 2;
      } else {
        out += '"';
        i++;
      }
      while (i < len) {
        if (isVerbatim) {
          if (source[i] === '"' && i + 1 < len && source[i + 1] === '"') {
            out += "  ";
            i += 2;
            continue;
          }
          if (source[i] === '"') {
            out += '"';
            i++;
            break;
          }
          out += source[i] === "\n" ? "\n" : " ";
          i++;
        } else {
          if (source[i] === "\\" && i + 1 < len) {
            out += source[i + 1] === "\n" ? " \n" : "  ";
            i += 2;
            continue;
          }
          if (source[i] === '"' || source[i] === "\n") {
            out += source[i];
            i++;
            break;
          }
          out += " ";
          i++;
        }
      }
      continue;
    }
    if (ch === "'") {
      out += "'";
      i++;
      while (i < len) {
        if (source[i] === "\\" && i + 1 < len) {
          out += "  ";
          i += 2;
          continue;
        }
        if (source[i] === "'" || source[i] === "\n") {
          out += source[i];
          i++;
          break;
        }
        out += " ";
        i++;
      }
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

function findFilesFilteredDetailed(
  dir: string,
  exts: string[],
  skipDirs: Set<string>,
  rootGuard?: string,
  dirCache?: Map<string, CachedDirEntry[]>,
  shouldSkipDir?: (fullDirPath: string, entryName: string) => boolean
): { files: string[]; truncatedDir?: string } {
  const results: string[] = [];
  const walkResult = walkBoundedDirectories({
    rootDir: dir,
    containmentRoot: rootGuard ?? dir,
    skipDirs,
    shouldSkipDir,
    dirCache,
    onFile: (full, _parentDir, entryName) => {
      if (exts.some(ext => entryName.endsWith(ext))) {
        results.push(full);
      }
    },
  });
  return { files: results, truncatedDir: walkResult.truncatedDir };
}

function findPathEphemeralHit(filePath: string, rootDir: string): { segment: string; token: string } | null {
  const normFile = resolve(filePath).replace(/\\/g, "/");
  const normRoot = resolve(rootDir).replace(/\\/g, "/").replace(/\/$/, "");
  const rel = normFile.startsWith(`${normRoot}/`) ? normFile.slice(normRoot.length + 1) : basename(filePath);
  for (const seg of rel.split("/").filter(Boolean)) {
    const token = findEphemeralNamingToken(seg);
    if (token) return { segment: seg, token };
  }
  return null;
}

function scanCSharpNamingFile(
  filePath: string,
  rootDir: string,
  moduleName: string,
  vid: () => string
): Violation[] {
  const violations: Violation[] = [];
  const pathHit = findPathEphemeralHit(filePath, rootDir);
  if (pathHit) {
    violations.push({
      id: vid(),
      severity: "critical",
      module: moduleName,
      rule: "BE-036: Domain-First Naming",
      message: `Backend path segment '${pathHit.segment}' contains ephemeral delivery token '${pathHit.token}'`,
      file: filePath,
      actual: pathHit.segment,
      expected: "Domain-first capability name ({Subject}{Capability}Tests.cs or domain noun)",
      fix: "Rename file/directory after its bounded domain, capability, and invariant (never Wave/Phase/Task/Sprint/Ticket/Milestone)",
    });
  }

  const raw = readFileSync(filePath, "utf-8");
  const stripped = stripCSharpCommentsAndStrings(raw);
  const rawLines = raw.split(/\r?\n/);
  const declRegex =
    /^\s*(?:\[[^\]]*\]\s*)*(?:(?:public|internal|private|protected|file|sealed|abstract|static|partial|readonly|new|unsafe)\s+)*(?:class|interface|record(?:\s+(?:class|struct))?|enum|struct)\s+([A-Za-z_][A-Za-z0-9_]*)\b/gm;
  let m: RegExpExecArray | null;
  while ((m = declRegex.exec(stripped)) !== null) {
    const typeName = m[1];
    const token = findEphemeralNamingToken(typeName);
    if (token) {
      const lineNum = getLineNumberAtOffset(stripped, m.index);
      violations.push({
        id: vid(),
        severity: "critical",
        module: moduleName,
        rule: "BE-036: Domain-First Naming",
        message: `C# type declaration '${typeName}' in ${basename(filePath)} contains ephemeral delivery token '${token}'`,
        file: filePath,
        line: lineNum,
        actual: (rawLines[lineNum - 1] || typeName).trim(),
        expected: "Domain-first type identifier describing subject and capability",
        fix: `Rename '${typeName}' to describe its domain responsibility without '${token}'`,
      });
    }
  }
  return violations;
}

function scanFrontendNamingFile(
  filePath: string,
  rootDir: string,
  moduleName: string,
  vid: () => string,
  featureName?: string
): Violation[] {
  const pathHit = findPathEphemeralHit(filePath, rootDir);
  if (!pathHit) return [];
  return [{
    id: vid(),
    severity: "critical",
    module: moduleName,
    ...(featureName ? { feature: featureName } : {}),
    rule: "FE-034: Domain-First Naming",
    message: `Frontend path segment '${pathHit.segment}' contains ephemeral delivery token '${pathHit.token}'`,
    file: filePath,
    actual: pathHit.segment,
    expected: "Domain-first filename ({subject}.{behavior}.test.ts(x) or {domain-feature}.spec.ts)",
    fix: "Rename file/directory after its domain capability and behavior (never Wave/Phase/Task/Sprint/Ticket/Milestone)",
  }];
}

/**
 * Scans Backend `src/` and `tests/` for BE-036 Domain-First Naming violations
 * across file/directory names and C# type declarations.
 */
export function scanBackendNamingGovernance(
  backendRoot: string,
  opts?: { includeModules?: boolean; modules?: string[]; exclude?: string[] }
): Violation[] {
  const violations: Violation[] = [];
  let idCounter = 0;
  const vid = () => `BE-N${String(++idCounter).padStart(3, "0")}`;
  const includeModules = opts?.includeModules ?? true;

  const dirCache = new Map<string, CachedDirEntry[]>();
  const srcDir = join(backendRoot, "src");
  if (existsSync(srcDir)) {
    const modulesRoot = resolve(srcDir, "Modules").replace(/\\/g, "/");
    const modulesRootMatch = normalizePathForMatch(modulesRoot);
    const shouldSkipBackendSrcDir = (fullDirPath: string): boolean => {
      if (!opts?.exclude?.length) return false;
      const rel = relative(srcDir, fullDirPath).replace(/\\/g, "/");
      if (!rel || rel.startsWith("..")) return false;
      const relLower = rel.toLowerCase();
      const segs = relLower.split("/").filter(Boolean);
      const topArea = segs[0] || "";
      const ownerModule = topArea === "modules" ? (segs[1] ?? null) : null;
      return opts.exclude.some((e) => {
        const needle = e.trim().toLowerCase().replace(/^\/+|\/+$/g, "");
        if (!needle) return false;
        if (topArea === "modules") {
          return (
            ownerModule !== null &&
            ((!needle.includes("/") && ownerModule.includes(needle)) ||
              `modules/${ownerModule}` === needle ||
              relLower === needle ||
              (needle.startsWith("modules/") && relLower.startsWith(`${needle}/`)))
          );
        }
        return (
          topArea === needle ||
          relLower === needle ||
          (needle.includes("/") && relLower.startsWith(`${needle}/`))
        );
      });
    };
    const shouldSkipNonModuleWalkDir = (fullDirPath: string): boolean => {
      const normDir = normalizePathForMatch(fullDirPath);
      if (normDir === modulesRootMatch || normDir.startsWith(`${modulesRootMatch}/`)) {
        return true;
      }
      return shouldSkipBackendSrcDir(fullDirPath);
    };
    const srcWalk = findFilesFilteredDetailed(
      srcDir,
      [".cs"],
      BACKEND_SKIP_DIRS,
      backendRoot,
      dirCache,
      shouldSkipNonModuleWalkDir
    );
    if (srcWalk.truncatedDir) {
      violations.push(createIncompleteAuditViolation("Backend", srcWalk.truncatedDir, vid()));
    }
    for (const file of srcWalk.files) {
      if (shouldSkipCSharpScanFile(file)) continue;
      const norm = resolve(file).replace(/\\/g, "/");
      const rel = norm.slice(resolve(srcDir).replace(/\\/g, "/").length + 1);
      const area = rel.split("/")[0] || "Backend";
      violations.push(...scanCSharpNamingFile(file, srcDir, area, vid));
    }

    if (includeModules && existsSync(modulesRoot) && isPathWithinRoot(modulesRoot, backendRoot)) {
      const modEntries = readdirSync(modulesRoot, { withFileTypes: true }).sort((a, b) =>
        a.name.localeCompare(b.name)
      );
      for (const modEntry of modEntries) {
        const modPath = join(modulesRoot, modEntry.name);
        if (modEntry.isDirectory()) {
          if (BACKEND_SKIP_DIRS.has(modEntry.name) || modEntry.name === "_template") continue;
          if (!isPathWithinRoot(modPath, backendRoot)) continue;
          if (
            opts?.modules?.length &&
            !opts.modules.some((m) => modEntry.name.toLowerCase().includes(m.toLowerCase()))
          ) {
            continue;
          }
          if (shouldSkipBackendSrcDir(modPath)) continue;
          const modWalk = findFilesFilteredDetailed(
            modPath,
            [".cs"],
            BACKEND_SKIP_DIRS,
            backendRoot,
            dirCache,
            shouldSkipBackendSrcDir
          );
          if (modWalk.truncatedDir) {
            violations.push(createIncompleteAuditViolation(modEntry.name, modWalk.truncatedDir, vid()));
          }
          for (const file of modWalk.files) {
            if (shouldSkipCSharpScanFile(file)) continue;
            violations.push(...scanCSharpNamingFile(file, srcDir, modEntry.name, vid));
          }
        } else if (
          modEntry.name.endsWith(".cs") &&
          !shouldSkipCSharpScanFile(modPath) &&
          !opts?.modules?.length &&
          !shouldSkipBackendSrcDir(modulesRoot)
        ) {
          violations.push(...scanCSharpNamingFile(modPath, srcDir, "Modules", vid));
        }
      }
    }
  }

  const testsDir = join(backendRoot, "tests");
  if (existsSync(testsDir)) {
    for (const entry of readdirSync(testsDir, { withFileTypes: true })) {
      const entryPath = join(testsDir, entry.name);
      if (entry.isDirectory()) {
        if (BACKEND_SKIP_DIRS.has(entry.name)) continue;
        if (opts?.modules?.length && !opts.modules.some(m => entry.name.toLowerCase().includes(m.toLowerCase()))) continue;
        if (opts?.exclude?.some(e => entry.name.toLowerCase().includes(e.toLowerCase()))) continue;
        const testWalk = findFilesFilteredDetailed(entryPath, [".cs"], BACKEND_SKIP_DIRS, backendRoot, dirCache);
        if (testWalk.truncatedDir) {
          violations.push(createIncompleteAuditViolation(entry.name, testWalk.truncatedDir, vid()));
        }
        for (const file of testWalk.files) {
          if (shouldSkipCSharpScanFile(file)) continue;
          violations.push(...scanCSharpNamingFile(file, testsDir, entry.name, vid));
        }
      } else if (entry.name.endsWith(".cs") && !opts?.modules?.length) {
        violations.push(...scanCSharpNamingFile(entryPath, testsDir, "Backend.Tests", vid));
      }
    }
  }

  return violations;
}

/**
 * Scans Frontend `src/` and `e2e/` for FE-034 Domain-First Naming violations
 * across file and directory names.
 */
export function scanFrontendNamingGovernance(
  frontendRoot: string,
  opts?: { includeModuleSrc?: boolean; modules?: string[]; exclude?: string[] }
): Violation[] {
  const violations: Violation[] = [];
  let idCounter = 0;
  const vid = () => `FE-N${String(++idCounter).padStart(3, "0")}`;
  const includeModuleSrc = opts?.includeModuleSrc ?? true;

  const dirCache = new Map<string, CachedDirEntry[]>();
  const srcDir = join(frontendRoot, "src");
  if (existsSync(srcDir)) {
    const modulesDirNorm = resolve(srcDir, "modules").replace(/\\/g, "/");
    const excludedModuleRoots: string[] = [];
    if (opts?.exclude?.length) {
      for (const mod of discoverFrontendModules(frontendRoot)) {
        const modLower = mod.module.toLowerCase();
        if (
          opts.exclude.some((e) => {
            const needle = e.trim().toLowerCase();
            return needle.length > 0 && modLower.includes(needle);
          })
        ) {
          for (const feat of mod.features) {
            excludedModuleRoots.push(normalizePathForMatch(feat.moduleRoot));
            excludedModuleRoots.push(normalizePathForMatch(feat.srcPath));
          }
        }
      }
    }
    const isExcludedFrontendDirPath = (dirPath: string): boolean => {
      if (!opts?.exclude?.length) return false;
      const normMatch = normalizePathForMatch(dirPath);
      if (excludedModuleRoots.some((excl) => normMatch === excl || normMatch.startsWith(`${excl}/`))) {
        return true;
      }
      const relDir = relative(srcDir, dirPath).replace(/\\/g, "/");
      if (!relDir || relDir.startsWith("..")) return false;
      const dirSegments = relDir.split("/").filter(Boolean);
      const topSegment = dirSegments[0] || "";
      const ownerScope =
        topSegment === "modules" && dirSegments.length >= 2
          ? dirSegments.slice(1).join("/")
          : dirSegments.join("/") || topSegment;
      return opts.exclude.some((e) => {
        const needle = e.trim().toLowerCase().replace(/^\/+|\/+$/g, "");
        if (!needle) return false;
        if (topSegment.toLowerCase() === needle) return true;
        const dirLower = dirSegments.map((s) => s.toLowerCase());
        const ownerLower = ownerScope.toLowerCase();
        const fullDirLower = dirLower.join("/");
        if (dirLower[0] === "modules") {
          return (
            (!needle.includes("/") && (dirLower[1]?.includes(needle) ?? false)) ||
            ownerLower === needle ||
            ownerLower.startsWith(`${needle}/`) ||
            dirLower.slice(1).some((seg) => seg === needle) ||
            fullDirLower === needle ||
            fullDirLower.startsWith(`${needle}/`)
          );
        }
        return (
          dirLower.some((seg) => seg === needle) ||
          ownerLower === needle ||
          ownerLower.startsWith(`${needle}/`)
        );
      });
    };
    const isExcludedFrontendDir = (dirPath: string, entryName: string): boolean => {
      const normDir = resolve(dirPath).replace(/\\/g, "/");
      if (!includeModuleSrc && entryName === "src" && normDir.startsWith(`${modulesDirNorm}/`)) {
        return true;
      }
      return isExcludedFrontendDirPath(dirPath);
    };
    const srcWalk = findFilesFilteredDetailed(
      srcDir,
      FRONTEND_CODE_EXTS,
      FRONTEND_SKIP_DIRS,
      frontendRoot,
      dirCache,
      isExcludedFrontendDir
    );
    if (srcWalk.truncatedDir) {
      violations.push(createIncompleteAuditViolation("Frontend", srcWalk.truncatedDir, vid()));
    }
    for (const file of srcWalk.files) {
      const norm = resolve(file).replace(/\\/g, "/");
      if (!includeModuleSrc && norm.startsWith(`${modulesDirNorm}/`) && /\/src\//.test(norm.slice(modulesDirNorm.length))) {
        continue;
      }
      const rel = norm.slice(resolve(srcDir).replace(/\\/g, "/").length + 1);
      const segments = rel.split("/");
      const topSegment = segments[0] || "frontend";
      if (opts?.modules?.length && !opts.modules.some(m => rel.toLowerCase().includes(m.toLowerCase()))) continue;
      if (isExcludedFrontendDirPath(dirname(file))) {
        continue;
      }
      const area = topSegment;
      violations.push(...scanFrontendNamingFile(file, srcDir, area, vid));
    }
  }

  const e2eDir = join(frontendRoot, "e2e");
  if (existsSync(e2eDir) && !opts?.modules?.length && !opts?.exclude?.some(e => e.toLowerCase() === "e2e")) {
    const e2eWalk = findFilesFilteredDetailed(e2eDir, FRONTEND_CODE_EXTS, FRONTEND_SKIP_DIRS, frontendRoot, dirCache);
    if (e2eWalk.truncatedDir) {
      violations.push(createIncompleteAuditViolation("e2e", e2eWalk.truncatedDir, vid()));
    }
    for (const file of e2eWalk.files) {
      violations.push(...scanFrontendNamingFile(file, e2eDir, "e2e", vid));
    }
  }

  return violations;
}

// ── FE-037: Tailwind CSS 4.3.5 Compatibility & Light-Mode Contrast Guard ──

const FE037_V3_OPACITY_RE =
  /\b(?:bg|text|border|ring|divide|placeholder)-opacity-(?:\d+|\[[^\]]+\])\b/;
const FE037_INVALID_FRAC_SPACING_RE =
  /\b(?:p|px|py|pt|pb|pl|pr|ps|pe|m|mx|my|mt|mb|ml|mr|ms|me|gap|gap-x|gap-y|space-x|space-y|w|h|min-w|min-h|max-w|max-h|size|inset|inset-x|inset-y|top|right|bottom|left|start|end|translate-x|translate-y|indent|basis|scroll-[mp][xytrblse]?)-(?:\d+\.(?!25\b|5\b|75\b)\d+)\b/;
const FE037_TEXT_WHITE_RE = /(?<![:\w-])text-white(?:\/(?:\d+|\[[^\]]+\]))?\b/;
const FE037_LIGHT_OR_ADAPTIVE_SURFACE_RE =
  /\b(?:bg-nx-(?:surface|surface-subtle|ground|raised|raised-2|accent|accent-fill|accent-wash)|bg-white|bg-card|bg-background|bg-muted)\b/;
const FE037_DARK_SURFACE_RE =
  /\b(?:bg-nx-obsidian|bg-nx-scrim|bg-scrim|bg-black(?![/\w-])|bg-black\/(?:[6-9]\d|100)|bg-(?:slate|zinc|neutral|stone|gray)-(?:800|900|950)|bg-(?:emerald|green|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|red|orange|amber)-(?:600|700|800|900|950)|bg-destructive(?![/\w-])|bg-\[#(?:0|1|2)[0-9a-fA-F]{5}\])(?=\b|["'`\s])|data-theme=["']dark["']|dark-surface/;

/**
 * Scans a single frontend `.ts`/`.tsx` file for removed Tailwind v3 opacity utilities
 * (`bg-opacity-*`, `text-opacity-*`, etc.), invalid non-quarter-step fractional spacing utilities
 * dropped in Tailwind CSS 4.3.5 (values not ending in `.25`, `.5`, or `.75`), and unbacked
 * `text-white` light-mode contrast violations (with explicit dark-surface exclusions).
 * Valid Tailwind v4 utilities (`nx-<token>/<alpha>`, `backdrop-blur-xs`, and quarter-step spacing
 * like `h-8.5`, `p-1.25`, `gap-2.75`) are allowed under `@theme inline` in `globals.css`.
 */
export function scanFrontendTailwindContrastFile(
  filePath: string,
  moduleName: string,
  vid: () => string,
  featureName?: string
): Violation[] {
  const violations: Violation[] = [];
  if (
    filePath.includes("node_modules") ||
    filePath.includes(".next") ||
    filePath.includes("dist") ||
    filePath.includes("coverage") ||
    filePath.includes("__tests__") ||
    /\.(?:test|spec)\.[jt]sx?$/.test(filePath) ||
    filePath.endsWith(".d.ts")
  ) {
    return violations;
  }

  const raw = readFileSync(filePath, "utf-8");
  if (hasArchException(raw)) return violations;
  if (raw.includes("// UI-EXCEPTION: compact studio layout")) return violations;

  const stripped = stripTsComments(raw);
  const strippedLines = stripped.split(/\r?\n/);
  const rawLines = raw.split(/\r?\n/);

  for (let i = 0; i < strippedLines.length; i++) {
    const line = strippedLines[i];
    const lineNum = i + 1;
    if (hasArchException(raw, lineNum, lineNum)) continue;

    const v3OpacityMatch = line.match(FE037_V3_OPACITY_RE);
    if (v3OpacityMatch) {
      violations.push({
        id: vid(),
        severity: "critical",
        module: moduleName,
        ...(featureName ? { feature: featureName } : {}),
        rule: "FE-037: Tailwind v4 & Light-Mode Contrast",
        message: `Removed Tailwind v3 opacity utility '${v3OpacityMatch[0]}' is ignored in Tailwind CSS 4.3.5`,
        file: filePath,
        line: lineNum,
        actual: rawLines[i]?.trim() || v3OpacityMatch[0],
        expected: "Tailwind CSS 4.3.5 slash-opacity modifier (e.g. bg-nx-surface/80, border-nx-line/60, bg-black/50)",
        fix: "Replace deprecated <utility>-opacity-* with Tailwind v4 slash-opacity syntax (e.g. bg-black/50 or bg-nx-surface/80).",
      });
    }

    const invalidFracSpacingMatch = line.match(FE037_INVALID_FRAC_SPACING_RE);
    if (invalidFracSpacingMatch) {
      violations.push({
        id: vid(),
        severity: "critical",
        module: moduleName,
        ...(featureName ? { feature: featureName } : {}),
        rule: "FE-037: Tailwind v4 & Light-Mode Contrast",
        message: `Unsupported fractional spacing utility '${invalidFracSpacingMatch[0]}' is dropped in Tailwind CSS 4.3.5 (spacing multipliers must be integers or .25/.5/.75 steps)`,
        file: filePath,
        line: lineNum,
        actual: rawLines[i]?.trim() || invalidFracSpacingMatch[0],
        expected: "Integer or quarter-step spacing utility (e.g. py-0.5, p-1.25, h-8.5) or arbitrary value (e.g. py-[0.2rem])",
        fix: "Replace unsupported decimal spacing with a .25/.5/.75 step or explicit arbitrary bracket value.",
      });
    }

    if (FE037_TEXT_WHITE_RE.test(line)) {
      const sameLineHasLightOrAdaptive = FE037_LIGHT_OR_ADAPTIVE_SURFACE_RE.test(line);
      const localWindow = strippedLines
        .slice(Math.max(0, i - 2), Math.min(strippedLines.length, i + 2))
        .join(" ");
      const hasExplicitDarkSurface = FE037_DARK_SURFACE_RE.test(localWindow);
      if (sameLineHasLightOrAdaptive || !hasExplicitDarkSurface) {
        violations.push({
          id: vid(),
          severity: "critical",
          module: moduleName,
          ...(featureName ? { feature: featureName } : {}),
          rule: "FE-037: Tailwind v4 & Light-Mode Contrast",
          message: `Hardcoded 'text-white' in ${basename(filePath)} breaks Light-mode readability without an explicit dark-surface background`,
          file: filePath,
          line: lineNum,
          actual: rawLines[i]?.trim() || "text-white",
          expected: "Semantic Nexus ink token (text-nx-ink, text-nx-ink-2, text-nx-on-fill) or explicit dark-surface class (e.g. bg-nx-obsidian)",
          fix: "Replace text-white with text-nx-ink / text-nx-on-fill, or use dark:text-white / an explicit dark surface.",
        });
      }
    }
  }

  return violations;
}

/**
 * Scans `SCRIPE-Frontend/src` for FE-037 Tailwind CSS 4.3.5 compatibility & light-mode contrast violations.
 */
export function scanFrontendTailwindContrast(
  frontendRoot: string,
  opts?: { includeModuleSrc?: boolean; modules?: string[]; exclude?: string[] }
): Violation[] {
  const violations: Violation[] = [];
  let idCounter = 0;
  const vid = () => `FE-TW${String(++idCounter).padStart(3, "0")}`;
  const includeModuleSrc = opts?.includeModuleSrc ?? true;

  const srcDir = join(frontendRoot, "src");
  if (!existsSync(srcDir)) return violations;

  const modulesDirNorm = resolve(srcDir, "modules").replace(/\\/g, "/");
  const skipDirs = new Set([...FRONTEND_SKIP_DIRS, "__tests__"]);
  const isExcludedTailwindDir = (dirPath: string, entryName: string): boolean => {
    const normDir = resolve(dirPath).replace(/\\/g, "/");
    if (!includeModuleSrc && entryName === "src" && normDir.startsWith(`${modulesDirNorm}/`)) {
      return true;
    }
    if (!opts?.exclude?.length) return false;
    const relDir = relative(srcDir, dirPath).replace(/\\/g, "/");
    if (!relDir || relDir.startsWith("..")) return false;
    const topSegment = relDir.split("/").filter(Boolean)[0] || "";
    return opts.exclude.some((e) => topSegment.toLowerCase().includes(e.toLowerCase()));
  };
  const twWalk = findFilesFilteredDetailed(
    srcDir,
    [".ts", ".tsx"],
    skipDirs,
    frontendRoot,
    undefined,
    isExcludedTailwindDir
  );
  if (twWalk.truncatedDir) {
    violations.push(createIncompleteAuditViolation("Frontend", twWalk.truncatedDir, vid()));
  }
  for (const file of twWalk.files) {
    const norm = resolve(file).replace(/\\/g, "/");
    if (!includeModuleSrc && norm.startsWith(`${modulesDirNorm}/`) && /\/src\//.test(norm.slice(modulesDirNorm.length))) {
      continue;
    }
    const rel = norm.slice(resolve(srcDir).replace(/\\/g, "/").length + 1);
    const topSegment = rel.split("/")[0] || "frontend";
    if (opts?.modules?.length && !opts.modules.some(m => rel.toLowerCase().includes(m.toLowerCase()))) continue;
    if (opts?.exclude?.some(e => topSegment.toLowerCase().includes(e.toLowerCase()))) continue;
    violations.push(...scanFrontendTailwindContrastFile(file, topSegment, vid));
  }

  return violations;
}

// ── BE-043: Multi-DB EF Core Migration & Shared Config Parity ────────────

const BE043_PROVIDERS = ["SqlServer", "PostgreSql", "Oracle"] as const;

// SCRIPE-860 (backend 3dfb33726) starts Contacts from aligned provider-specific
// migrations. Earlier upgrade trees still use the ADR-P03-02 offsets below.
const CONTACTS_CLEAN_INIT = {
  SqlServer: "20261227142517_Init",
  PostgreSql: "20261227135828_Init",
  Oracle: "20261227143018_Init",
} as const;

export interface Be043LineageBaseline {
  SqlServer: number;
  PostgreSql: number;
  Oracle: number;
  adr: string;
}

/**
 * ADR-pinned pre-cutover migration lineage offsets for BE-043 delta-parity checks.
 * Preserves strict 1:1:1 3-DB parity for every subsequent migration (never blanket-exempts a module).
 *
 * - `Contacts` (`ADR-P03-02` / `D-ORA-COUNT` / `OR-A2`, `SCRIPE-848`):
 *   SqlServer & PostgreSql retain 5 pre-cutover migrations plus the Contacts cutover (= 6),
 *   while Oracle uses clean-install `InitialContacts` (= 1) plus the DBA `expdp/impdp REMAP_SCHEMA` upgrade runbook.
 */
export const BE043_LINEAGE_BASELINES: Readonly<Record<string, Be043LineageBaseline>> = {
  Contacts: {
    SqlServer: 5,
    PostgreSql: 5,
    Oracle: 0,
    adr: "ADR-P03-02",
  },
};
const BE043_PROVIDER_COLUMN_TYPE_RE =
  /\.HasColumnType\s*\(\s*"(?:jsonb|citext|uuid|uniqueidentifier|nvarchar\s*\(\s*max\s*\)|raw\s*\(\s*16\s*\)|number\s*\(\s*1\s*\)|timestamptz|timestamp\s+with\s+time\s+zone|datetime2(?:\s*\(\s*\d+\s*\))?|datetimeoffset(?:\s*\(\s*\d+\s*\))?|nclob|clob|blob|nvarchar2(?:\s*\([^)]*\))?|varchar2(?:\s*\([^)]*\))?|bytea|varbinary\s*\(\s*max\s*\)|ntext)"\s*\)/gi;
const BE043_PROVIDER_GUARD_RE =
  /\b(?:_?is(?:Npgsql|PostgreSql|SqlServer|Oracle)|Database\.Is(?:Npgsql|SqlServer|Oracle)|DatabaseProvider|_?provider(?:Name|Kind)?)\b/i;
const BE043_HARDCODED_TOTABLE_SCHEMA_RE =
  /\.ToTable\s*\(\s*"[^"]+"\s*,\s*(?:schema\s*:\s*)?"([^"]+)"/g;
const BE043_METHOD_PROVIDER_RE = /(?:Oracle|SqlServer|PostgreSql|Npgsql)/i;

function findBalancedBraceEnd(source: string, openBraceIdx: number): number {
  let depth = 0;
  for (let i = openBraceIdx; i < source.length; i++) {
    const ch = source[i];
    if (ch === '"' || ch === "'") {
      const isVerbatim = ch === '"' && i > 0 && source[i - 1] === "@";
      i++;
      while (i < source.length) {
        if (source[i] === "\\" && !isVerbatim) {
          i += 2;
          continue;
        }
        if (source[i] === ch) {
          if (isVerbatim && source[i + 1] === ch) {
            i += 2;
            continue;
          }
          break;
        }
        i++;
      }
      continue;
    }
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return source.length;
}

function skipCSharpLiteral(source: string, i: number): number {
  const ch = source[i];
  if (ch === "@" && source[i + 1] === '"') {
    i += 2;
    while (i < source.length) {
      if (source[i] === '"') {
        if (source[i + 1] === '"') {
          i += 2;
          continue;
        }
        return i;
      }
      i++;
    }
    return source.length;
  }
  if (ch === '"' || ch === "'") {
    const quote = ch;
    i++;
    while (i < source.length) {
      if (source[i] === "\\") {
        i += 2;
        continue;
      }
      if (source[i] === quote) return i;
      i++;
    }
    return source.length;
  }
  return i;
}

function findBalancedParenEnd(source: string, openParen: number): number {
  let depth = 0;
  for (let i = openParen; i < source.length; i++) {
    const skipped = skipCSharpLiteral(source, i);
    if (skipped !== i) {
      i = skipped;
      continue;
    }
    if (source[i] === "(") depth++;
    else if (source[i] === ")") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function findEnclosingBraceEnd(source: string, offset: number): number {
  let depth = 0;
  for (let i = offset; i < source.length; i++) {
    const skipped = skipCSharpLiteral(source, i);
    if (skipped !== i) {
      i = skipped;
      continue;
    }
    if (source[i] === "{") depth++;
    else if (source[i] === "}") {
      if (depth === 0) return i;
      depth--;
    }
  }
  return source.length;
}

function isEarlyExitStatementBlock(bodyText: string): boolean {
  const trimmed = bodyText.trim();
  const withoutBraces =
    trimmed.startsWith("{") && trimmed.endsWith("}")
      ? trimmed.slice(1, -1).trim()
      : trimmed;
  if (!withoutBraces) return false;
  // Treat simple early-return/throw guard bodies as exiting the enclosing scope.
  return /^(?:return(?:\s+[^;]+)?|throw\s+[^;]+)\s*;\s*$/.test(withoutBraces);
}

function hasEntityMappingInMethod(
  stripped: string,
  methodName: string,
  visited: Set<string> = new Set()
): boolean {
  if (visited.has(methodName)) return false;
  visited.add(methodName);
  const declRe = new RegExp(`\\b${methodName}\\s*\\([^)]*\\)\\s*\\{`);
  const match = declRe.exec(stripped);
  if (!match) return false;
  const openBrace = stripped.indexOf("{", match.index);
  if (openBrace < 0) return false;
  const closeBrace = findBalancedBraceEnd(stripped, openBrace);
  const body = stripped.slice(openBrace + 1, closeBrace);
  if (/\bmodelBuilder\s*\.\s*Entity\b/.test(body)) return true;

  // Follow helper calls actually invoked inside this method body.
  const callRe = /\b([A-Za-z_]\w*)\s*\(/g;
  let cm: RegExpExecArray | null;
  while ((cm = callRe.exec(body)) !== null) {
    const callee = cm[1];
    if (callee === methodName || visited.has(callee)) continue;
    if (hasEntityMappingInMethod(stripped, callee, visited)) return true;
  }
  return false;
}

function buildProviderGuardRanges(stripped: string): Array<{ start: number; end: number }> {
  const ranges: Array<{ start: number; end: number }> = [];
  const blockCondRe = /\b(?:if|else\s+if|switch)\s*\(/g;
  let cm: RegExpExecArray | null;
  while ((cm = blockCondRe.exec(stripped)) !== null) {
    const openParen = stripped.indexOf("(", cm.index);
    if (openParen < 0) continue;
    const closeParen = findBalancedParenEnd(stripped, openParen);
    if (closeParen < 0) continue;
    const cond = stripped.slice(openParen + 1, closeParen);
    if (!BE043_PROVIDER_GUARD_RE.test(cond)) continue;
    let cursor = closeParen + 1;
    while (cursor < stripped.length && /\s/.test(stripped[cursor])) cursor++;
    let stmtEnd: number;
    let bodyText: string;
    if (stripped[cursor] === "{") {
      const closeBrace = findBalancedBraceEnd(stripped, cursor);
      stmtEnd = closeBrace;
      bodyText = stripped.slice(cursor, Math.min(closeBrace + 1, stripped.length));
      ranges.push({ start: cursor, end: closeBrace });
    } else {
      const semi = stripped.indexOf(";", cursor);
      stmtEnd = semi >= 0 ? semi : stripped.length;
      bodyText = stripped.slice(cursor, semi >= 0 ? semi + 1 : stripped.length);
      ranges.push({ start: cursor, end: stmtEnd });
    }

    // Early-return/throw guard (e.g. `if (!_isNpgsql) return;`) protects the remainder of the enclosing block
    // unless followed directly by an `else` clause.
    if (isEarlyExitStatementBlock(bodyText)) {
      let after = stmtEnd + 1;
      while (after < stripped.length && /\s/.test(stripped[after])) after++;
      if (!/^else\b/.test(stripped.slice(after, after + 8))) {
        ranges.push({ start: after, end: findEnclosingBraceEnd(stripped, after) });
      }
    }
  }

  // Only exempt a provider-named helper body when it has >=1 call site in the file
  // AND every call site sits inside a verified provider guard range (fixed-point loop).
  const helperMethods: Array<{ name: string; start: number; end: number; headerStart: number; headerEnd: number }> = [];
  const methodRe = /\b(?:void|static|private|internal|protected|public)\s+[^{;]*?\b(\w+)\s*\([^)]*\)\s*\{/g;
  let mm: RegExpExecArray | null;
  while ((mm = methodRe.exec(stripped)) !== null) {
    if (!BE043_METHOD_PROVIDER_RE.test(mm[1])) continue;
    const openBrace = stripped.indexOf("{", mm.index);
    if (openBrace >= 0) {
      helperMethods.push({
        name: mm[1],
        start: openBrace,
        end: findBalancedBraceEnd(stripped, openBrace),
        headerStart: mm.index,
        headerEnd: openBrace,
      });
    }
  }

  const exempted = new Set<string>();
  let changed = true;
  while (changed) {
    changed = false;
    for (const helper of helperMethods) {
      if (exempted.has(helper.name)) continue;
      const callRe = new RegExp(`\\b${helper.name}\\s*\\(`, "g");
      const callSites: number[] = [];
      let callMatch: RegExpExecArray | null;
      while ((callMatch = callRe.exec(stripped)) !== null) {
        const pos = callMatch.index;
        // Skip the method declaration header itself
        if (pos >= helper.headerStart && pos <= helper.headerEnd) continue;
        callSites.push(pos);
      }
      if (
        callSites.length > 0 &&
        callSites.every((pos) => ranges.some((r) => pos >= r.start && pos <= r.end))
      ) {
        ranges.push({ start: helper.start, end: helper.end });
        exempted.add(helper.name);
        changed = true;
      }
    }
  }

  return ranges;
}

/**
 * Static BE-043 guard for a backend module's `{Module}.Infrastructure` directory:
 * verifies `.Designer.cs` `[DbContext(typeof(<Provider><Module>DbContext))]`,
 * non-empty `BuildTargetModel`, cross-provider migration parity across
 * SqlServer/PostgreSql/Oracle, and prohibits raw provider-specific column types
 * (`HasColumnType("jsonb")`) or hardcoded schema strings in shared entity configs.
 */
export function scanBackendMigrationAndConfigParity(
  infrastructureDir: string,
  moduleName: string,
  vid: () => string = (() => {
    let n = 0;
    return () => `BE-MIG${String(++n).padStart(3, "0")}`;
  })()
): Violation[] {
  const violations: Violation[] = [];
  const migrationsDir = join(infrastructureDir, "Migrations");

  if (existsSync(migrationsDir)) {
    const providerCounts: Record<string, number> = {};
    const missingProviders: string[] = [];
    let verifiedContactsRoots = 0;

    for (const provider of BE043_PROVIDERS) {
      const providerDir = join(migrationsDir, provider);
      if (!existsSync(providerDir)) {
        missingProviders.push(provider);
        continue;
      }

      const files = readdirSync(providerDir);
      const designerFiles = files.filter(f => f.endsWith(".Designer.cs")).sort();
      const migrationFiles = files.filter(
        f => f.endsWith(".cs") && !f.endsWith(".Designer.cs") && !f.endsWith("ModelSnapshot.cs")
      ).sort();
      providerCounts[provider] = Math.max(designerFiles.length, migrationFiles.length);

      const expectedDbContext = `${provider}${moduleName}DbContext`;
      const expectedDbContextRe = new RegExp(
        `\\[\\s*DbContext\\s*\\(\\s*typeof\\s*\\(\\s*(?:[\\w.]+\\.)?${expectedDbContext}\\s*\\)\\s*\\)\\s*\\]`
      );
      const migrationAttrRe = /\[\s*Migration\s*\(\s*"([^"]+)"\s*\)\s*\]/;

      for (const designerFile of designerFiles) {
        const fullPath = join(providerDir, designerFile);
        const raw = readFileSync(fullPath, "utf-8");
        const stripped = stripCSharpComments(raw);

        if (!expectedDbContextRe.test(stripped)) {
          const actualMatch = raw.match(/\[DbContext\([^\]]+\)\]/);
          violations.push({
            id: vid(),
            severity: "critical",
            module: moduleName,
            rule: "BE-043: Multi-DB Migration & Config Parity",
            message: `Migration designer ${provider}/${designerFile} does not target [DbContext(typeof(${expectedDbContext}))]`,
            file: fullPath,
            actual: actualMatch?.[0] ?? "Missing [DbContext(typeof(...))] attribute",
            expected: `[DbContext(typeof(${expectedDbContext}))]`,
            fix: `Fix the [DbContext] attribute to typeof(${expectedDbContext}) or regenerate the migration with 'scripe db add-migration'.`,
          });
        }

        const migrationId = migrationAttrRe.exec(stripped)?.[1];
        if (!migrationId) {
          violations.push({
            id: vid(),
            severity: "critical",
            module: moduleName,
            rule: "BE-043: Multi-DB Migration & Config Parity",
            message: `Migration designer ${provider}/${designerFile} is missing [Migration("<id>")] attribute`,
            file: fullPath,
            actual: "Missing [Migration(\"...\")] attribute",
            expected: `[Migration("${designerFile.replace(/\.Designer\.cs$/, "")}")]`,
            fix: `Add [Migration("...")] attribute or regenerate the migration with 'scripe db add-migration'.`,
          });
        }

        const hasBuildTargetModel = /\bBuildTargetModel\s*\([^)]*\)\s*\{/.test(stripped);
        const hasEntityMapping = hasBuildTargetModel && hasEntityMappingInMethod(stripped, "BuildTargetModel");
        if (
          moduleName === "Contacts" &&
          migrationId === CONTACTS_CLEAN_INIT[provider] &&
          designerFile === migrationId + ".Designer.cs" &&
          designerFiles[0] === designerFile &&
          migrationFiles[0] === migrationId + ".cs" &&
          expectedDbContextRe.test(stripped) &&
          hasEntityMapping
        ) {
          verifiedContactsRoots++;
        }
        if (!hasBuildTargetModel || !hasEntityMapping) {
          violations.push({
            id: vid(),
            severity: "critical",
            module: moduleName,
            rule: "BE-043: Multi-DB Migration & Config Parity",
            message: `Migration designer ${provider}/${designerFile} has an empty or stubbed BuildTargetModel body`,
            file: fullPath,
            actual: hasBuildTargetModel ? "BuildTargetModel contains zero modelBuilder.Entity(...) calls" : "Missing BuildTargetModel",
            expected: "Complete BuildTargetModel snapshot matching the provider model",
            fix: `Regenerate ${provider} migration/designer via 'dotnet ef migrations add' / 'scripe db add-migration' so BuildTargetModel is populated.`,
          });
        }
      }

      for (const snapshotFile of files.filter(f => f.endsWith("ModelSnapshot.cs")).sort()) {
        const fullPath = join(providerDir, snapshotFile);
        const raw = readFileSync(fullPath, "utf-8");
        const stripped = stripCSharpComments(raw);
        if (!expectedDbContextRe.test(stripped)) {
          const actualMatch = raw.match(/\[DbContext\([^\]]+\)\]/);
          violations.push({
            id: vid(),
            severity: "critical",
            module: moduleName,
            rule: "BE-043: Multi-DB Migration & Config Parity",
            message: `Model snapshot ${provider}/${snapshotFile} does not target [DbContext(typeof(${expectedDbContext}))]`,
            file: fullPath,
            actual: actualMatch?.[0] ?? "Missing [DbContext(typeof(...))] attribute",
            expected: `[DbContext(typeof(${expectedDbContext}))]`,
            fix: `Fix the [DbContext] attribute on ${snapshotFile} to typeof(${expectedDbContext}) or regenerate the migration.`,
          });
        }
        const hasBuildModel = /\bBuildModel\s*\([^)]*\)\s*\{/.test(stripped);
        const hasEntityMapping = hasBuildModel && hasEntityMappingInMethod(stripped, "BuildModel");
        if (!hasBuildModel || !hasEntityMapping) {
          violations.push({
            id: vid(),
            severity: "critical",
            module: moduleName,
            rule: "BE-043: Multi-DB Migration & Config Parity",
            message: `Model snapshot ${provider}/${snapshotFile} has an empty or stubbed BuildModel body`,
            file: fullPath,
            actual: hasBuildModel ? "BuildModel contains zero modelBuilder.Entity(...) calls" : "Missing BuildModel",
            expected: "Complete BuildModel snapshot matching the provider model",
            fix: `Regenerate ${provider} snapshot via 'dotnet ef migrations add' / 'scripe db add-migration'.`,
          });
        }
      }
    }

    if (missingProviders.length > 0 && Object.keys(providerCounts).length > 0) {
      violations.push({
        id: vid(),
        severity: "critical",
        module: moduleName,
        rule: "BE-043: Multi-DB Migration & Config Parity",
        message: `Module ${moduleName} is missing provider migration folder(s): ${missingProviders.join(", ")}`,
        file: migrationsDir,
        actual: `Present: ${Object.keys(providerCounts).join(", ") || "none"}`,
        expected: `All 3 providers present: ${BE043_PROVIDERS.join(", ")}`,
        fix: `Generate matching migrations for ${missingProviders.join(", ")} using 'scripe db add-migration -m ${moduleName} -p <Provider>'.`,
      });
    } else if (Object.keys(providerCounts).length === BE043_PROVIDERS.length) {
      const hasCleanContactsLineage = verifiedContactsRoots === BE043_PROVIDERS.length;
      const baseline = !hasCleanContactsLineage && Object.prototype.hasOwnProperty.call(BE043_LINEAGE_BASELINES, moduleName)
        ? BE043_LINEAGE_BASELINES[moduleName]
        : undefined;
      const hasBaselineRegression = baseline
        ? BE043_PROVIDERS.some(p => providerCounts[p] <= baseline[p])
        : false;
      const effectiveCounts = baseline
        ? BE043_PROVIDERS.map(p => providerCounts[p] - baseline[p])
        : BE043_PROVIDERS.map(p => providerCounts[p]);

      if (hasBaselineRegression) {
        const summary = BE043_PROVIDERS.map(p => `${p}:${providerCounts[p]}`).join(", ");
        const expectedMin = BE043_PROVIDERS.map(p => `${p}:>${baseline![p]}`).join(", ");
        violations.push({
          id: vid(),
          severity: "critical",
          module: moduleName,
          rule: "BE-043: Multi-DB Migration & Config Parity",
          message: `Migration count for ${moduleName} regressed at or below ${baseline!.adr} lineage baseline (${summary})`,
          file: migrationsDir,
          actual: summary,
          expected: `All providers strictly above ${baseline!.adr} baseline (${expectedMin}) with matching post-baseline deltas`,
          fix: `Restore missing provider migrations so counts exceed the ${baseline!.adr} baseline and match across SqlServer, PostgreSql, and Oracle.`,
        });
      } else if (new Set(effectiveCounts).size > 1) {
        const summary = BE043_PROVIDERS.map(p => `${p}:${providerCounts[p]}`).join(", ");
        const deltaDetail = baseline
          ? ` (effective post-${baseline.adr} delta: ${BE043_PROVIDERS.map((p, i) => `${p}:${effectiveCounts[i]}`).join(", ")})`
          : "";
        violations.push({
          id: vid(),
          severity: "critical",
          module: moduleName,
          rule: "BE-043: Multi-DB Migration & Config Parity",
          message: `Cross-provider migration count mismatch in ${moduleName} (${summary})${deltaDetail}`,
          file: migrationsDir,
          actual: `${summary}${deltaDetail}`,
          expected: baseline
            ? `Matching post-${baseline.adr} migration deltas across SqlServer, PostgreSql, and Oracle (baseline offsets: SqlServer:${baseline.SqlServer}, PostgreSql:${baseline.PostgreSql}, Oracle:${baseline.Oracle})`
            : "Identical migration count across SqlServer, PostgreSql, and Oracle",
          fix: `Add missing provider migrations via 'scripe db add-migration <Name> -m ${moduleName} -p <Provider>' to restore 3-DB parity.`,
        });
      }
    }
  }

  const configDirs = [
    join(infrastructureDir, "Persistence", "EntityConfigurations"),
    join(infrastructureDir, "Persistence", "Configurations"),
  ];
  for (const confDir of configDirs) {
    if (!existsSync(confDir)) continue;
    for (const filePath of findFiles(confDir, ".cs")) {
      const raw = readFileSync(filePath, "utf-8");
      if (hasArchException(raw)) continue;
      const stripped = stripCSharpComments(raw);
      const rawLines = raw.split(/\r?\n/);
      const guardRanges = buildProviderGuardRanges(stripped);
      const isOffsetGuarded = (offset: number): boolean =>
        guardRanges.some((r) => offset >= r.start && offset <= r.end);

      BE043_PROVIDER_COLUMN_TYPE_RE.lastIndex = 0;
      for (const colTypeMatch of stripped.matchAll(BE043_PROVIDER_COLUMN_TYPE_RE)) {
        const idx = colTypeMatch.index ?? 0;
        const lineNum = stripped.slice(0, idx).split("\n").length;
        if (hasArchException(raw, lineNum, lineNum)) continue;
        if (isOffsetGuarded(idx)) continue;
        violations.push({
          id: vid(),
          severity: "critical",
          module: moduleName,
          rule: "BE-043: Multi-DB Migration & Config Parity",
          message: `Shared EF configuration ${basename(filePath)} uses provider-specific '${colTypeMatch[0]}' without a provider guard`,
          file: filePath,
          line: lineNum,
          actual: rawLines[lineNum - 1]?.trim() || colTypeMatch[0],
          expected: "Provider-neutral EF mapping (or explicit provider-gated override)",
          fix: "Remove provider-specific HasColumnType(...) from shared IEntityTypeConfiguration<T> or gate it per provider.",
        });
      }

      BE043_HARDCODED_TOTABLE_SCHEMA_RE.lastIndex = 0;
      for (const toTableMatch of stripped.matchAll(BE043_HARDCODED_TOTABLE_SCHEMA_RE)) {
        const idx = toTableMatch.index ?? 0;
        const lineNum = stripped.slice(0, idx).split("\n").length;
        if (hasArchException(raw, lineNum, lineNum)) continue;
        if (isOffsetGuarded(idx)) continue;
        violations.push({
          id: vid(),
          severity: "critical",
          module: moduleName,
          rule: "BE-043: Multi-DB Migration & Config Parity",
          message: `Shared EF configuration ${basename(filePath)} hardcodes table schema '${toTableMatch[1]}' in ToTable(...)`,
          file: filePath,
          line: lineNum,
          actual: rawLines[lineNum - 1]?.trim() || toTableMatch[0].replace(/\s+/g, " "),
          expected: 'builder.ToTable("TableName") without hardcoded schema string',
          fix: "Remove the hardcoded schema argument from ToTable(...) so each provider DbContext applies its canonical schema casing.",
        });
      }
    }
  }

  return violations;
}

// ── BE-046, BE-047, BE-049: DataExchange, Reporting & Document Rendering Boundaries ──

const BE046_FORBIDDEN_RENDER_LIBS_RE =
  /(?:QuestPDF|ClosedXML|CsvHelper|DocumentFormat\.OpenXml|SkiaSharp)/;
const BE046_CSPROJ_REF_RE =
  /<PackageReference\b[^>]*\bInclude\s*=\s*"((?:QuestPDF|ClosedXML|CsvHelper|DocumentFormat\.OpenXml|SkiaSharp)(?:\.[^"]*)?)"/gi;
const BE046_CS_USING_RE =
  /^\s*(?:global\s+)?using\s+(?:static\s+)?(?:[A-Za-z_]\w*\s*=\s*)?(QuestPDF|ClosedXML|CsvHelper|DocumentFormat\.OpenXml|SkiaSharp)\b/;
const BE047_BINARY_RETURN_RE =
  /\bICommand\s*<\s*(?:(?:[\w.]+\.)?Result\s*<\s*)?(?:[\w.]+\.)?(DataExchangeBinaryFile|GeneratedDocumentFile|FileDownloadDto|GenerateReportResultDto)\b/;
const BE047_IS_RESPONSE_CACHEABLE_FALSE_RE =
  /\b(?:IIdempotentCommand\s*\.\s*)?IsResponseCacheable\s*(?:=>\s*false\b|\{\s*get\s*(?:=>\s*false\b|;\s*\}\s*=\s*false\b|\{\s*return\s+false\s*;))/s;
const BE049_PROVIDER_INTERFACE_RE =
  /\b(IEntityDataExchangeProvider|IReportDatasetProvider)\b/;

interface CSharpTypeDecl {
  name: string;
  baseClause: string;
  body: string;
  line: number;
  headerLine: string;
}

function skipBalancedDelimiters(src: string, start: number, openCh: string, closeCh: string): number {
  if (src[start] !== openCh) return start;
  let depth = 0;
  let i = start;
  while (i < src.length) {
    if (src[i] === openCh) depth++;
    else if (src[i] === closeCh) {
      depth--;
      if (depth === 0) return i + 1;
    }
    i++;
  }
  return src.length;
}

export function stripXmlCommentsPreserveLines(xml: string): string {
  return xml.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, " "));
}

/**
 * Extracts C# class/record declarations along with their base/interface clause and brace body
 * from comment-and-string-stripped C# source, immune to multi-line primary constructors.
 */
function extractCSharpTypeDeclarations(stripped: string, rawLines: string[]): CSharpTypeDecl[] {
  const decls: CSharpTypeDecl[] = [];
  const typeRe = /\b(?:class|record(?:\s+class|\s+struct)?)\s+(\w+)/g;
  const modifiers = new Set([
    "public", "internal", "private", "protected",
    "sealed", "abstract", "partial", "static", "readonly", "new", "unsafe",
  ]);
  let match: RegExpExecArray | null;

  while ((match = typeRe.exec(stripped)) !== null) {
    // Reject `where T : class` generic constraints by walking backward over modifiers
    let back = match.index - 1;
    while (back >= 0) {
      while (back >= 0 && /\s/.test(stripped[back])) back--;
      if (back < 0) break;
      if (/[A-Za-z_]/.test(stripped[back])) {
        const endTok = back + 1;
        while (back >= 0 && /[A-Za-z0-9_]/.test(stripped[back])) back--;
        const tok = stripped.slice(back + 1, endTok);
        if (modifiers.has(tok)) continue;
      }
      break;
    }
    if (back >= 0 && (stripped[back] === ":" || stripped[back] === ",")) {
      continue;
    }

    const name = match[1];
    let cursor = match.index + match[0].length;
    while (cursor < stripped.length && /\s/.test(stripped[cursor])) cursor++;
    if (stripped[cursor] === "<") {
      cursor = skipBalancedDelimiters(stripped, cursor, "<", ">");
      while (cursor < stripped.length && /\s/.test(stripped[cursor])) cursor++;
    }
    if (stripped[cursor] === "(") {
      cursor = skipBalancedDelimiters(stripped, cursor, "(", ")");
      while (cursor < stripped.length && /\s/.test(stripped[cursor])) cursor++;
    }

    let baseClause = "";
    if (stripped[cursor] === ":") {
      cursor++;
      const baseStart = cursor;
      let angleDepth = 0;
      let parenDepth = 0;
      while (cursor < stripped.length) {
        const ch = stripped[cursor];
        if (ch === "<") angleDepth++;
        else if (ch === ">" && angleDepth > 0 && stripped[cursor - 1] !== "=") angleDepth--;
        else if (ch === "(") parenDepth++;
        else if (ch === ")" && parenDepth > 0) parenDepth--;
        else if (angleDepth === 0 && parenDepth === 0) {
          if (ch === "{" || ch === ";") break;
          if (ch === "w" && /^where\b/.test(stripped.slice(cursor)) && (cursor === baseStart || /\s/.test(stripped[cursor - 1]))) {
            break;
          }
        }
        cursor++;
      }
      baseClause = stripped.slice(baseStart, cursor).trim();
    }

    while (cursor < stripped.length && stripped[cursor] !== "{" && stripped[cursor] !== ";") {
      cursor++;
    }

    let body = "";
    if (stripped[cursor] === "{") {
      const bodyEnd = skipBalancedDelimiters(stripped, cursor, "{", "}");
      body = stripped.slice(cursor, bodyEnd);
    }

    const line = getLineNumberAtOffset(stripped, match.index);
    decls.push({
      name,
      baseClause,
      body,
      line,
      headerLine: (rawLines[line - 1] ?? match[0]).trim(),
    });
  }

  return decls;
}

/**
 * Scans a backend module directory (`SCRIPE-Backend/src/Modules/<Module>`) for:
 * - BE-046: Forbidden rendering libraries (`QuestPDF`, `ClosedXML`, `CsvHelper`, `DocumentFormat.OpenXml`, `SkiaSharp`)
 * - BE-047: Missing `IsResponseCacheable => false` on binary file/report `IIdempotentCommand` records
 * - BE-049: `IEntityDataExchangeProvider` / `IReportDatasetProvider` implementations placed outside `*.Infrastructure`
 */
export function scanBackendDataExchangeModuleRules(
  modDir: string,
  moduleName: string,
  vid: () => string = (() => {
    let n = 0;
    return () => `BE-DX${String(++n).padStart(3, "0")}`;
  })()
): Violation[] {
  const violations: Violation[] = [];
  if (!existsSync(modDir)) return violations;

  // 1. BE-046 (.csproj PackageReference check)
  for (const csproj of findFiles(modDir, ".csproj")) {
    const normProj = csproj.replace(/\\/g, "/");
    if (normProj.includes("/bin/") || normProj.includes("/obj/")) continue;
    const raw = readFileSync(csproj, "utf-8");
    if (hasArchException(raw)) continue;
    const strippedXml = stripXmlCommentsPreserveLines(raw);
    const rawLines = raw.split(/\r?\n/);

    BE046_CSPROJ_REF_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = BE046_CSPROJ_REF_RE.exec(strippedXml)) !== null) {
      const lineNum = getLineNumberAtOffset(strippedXml, m.index);
      if (hasArchException(raw, lineNum, lineNum)) continue;
      violations.push({
        id: vid(),
        severity: "critical",
        module: moduleName,
        rule: "BE-046: Rendering Library Boundary",
        message: `Module project ${basename(csproj)} references '${m[1]}'. Technical rendering libraries belong strictly in Core.Infrastructure/Documents.`,
        file: csproj,
        line: lineNum,
        actual: (rawLines[lineNum - 1] ?? m[0]).trim(),
        expected: "Zero QuestPDF/ClosedXML/CsvHelper/DocumentFormat.OpenXml/SkiaSharp PackageReferences in src/Modules/*",
        fix: "Remove the rendering PackageReference and delegate document generation to Core.Application.Documents.IDocumentGenerationService or DataTransfer.",
      });
    }
  }

  // 2. BE-046 (.cs using directives), BE-047, BE-049
  const infraSegment = `/${moduleName}.Infrastructure/`.toLowerCase();
  const csFiles = findFiles(modDir, ".cs").filter((f) => !shouldSkipCSharpScanFile(f));

  for (const file of csFiles) {
    const raw = readFileSync(file, "utf-8");
    const hasRenderMention = BE046_FORBIDDEN_RENDER_LIBS_RE.test(raw);
    const hasBinaryCommandCandidate =
      raw.includes("IIdempotentCommand") &&
      /(?:DataExchangeBinaryFile|GeneratedDocumentFile|FileDownloadDto|GenerateReportResultDto)/.test(raw);
    const hasProviderCandidate =
      raw.includes("IEntityDataExchangeProvider") || raw.includes("IReportDatasetProvider");

    if (!hasRenderMention && !hasBinaryCommandCandidate && !hasProviderCandidate) {
      continue;
    }
    if (hasArchException(raw)) continue;

    const rawLines = raw.split(/\r?\n/);

    if (hasRenderMention) {
      const commentStripped = stripCSharpComments(raw);
      const lines = commentStripped.split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        const lineNum = i + 1;
        if (hasArchException(raw, lineNum, lineNum)) continue;
        const usingMatch = lines[i].match(BE046_CS_USING_RE);
        if (usingMatch) {
          violations.push({
            id: vid(),
            severity: "critical",
            module: moduleName,
            rule: "BE-046: Rendering Library Boundary",
            message: `Module file ${basename(file)} imports '${usingMatch[1]}'. Technical rendering libraries belong strictly in Core.Infrastructure/Documents.`,
            file,
            line: lineNum,
            actual: (rawLines[i] ?? lines[i]).trim(),
            expected: "Orchestrate exports/reports via IDocumentGenerationService or DataTransfer abstractions",
            fix: `Remove 'using ${usingMatch[1]}' from ${moduleName} and route document rendering through Core.Infrastructure/Documents.`,
          });
        }
      }
    }

    if (hasBinaryCommandCandidate || hasProviderCandidate) {
      const stripped = stripCSharpCommentsAndStrings(raw);
      const decls = extractCSharpTypeDeclarations(stripped, rawLines);
      const normFile = file.replace(/\\/g, "/").toLowerCase();
      const isInInfrastructure = normFile.includes(infraSegment);

      for (const decl of decls) {
        if (hasArchException(raw, decl.line, decl.line)) continue;

        if (hasBinaryCommandCandidate) {
          const isIdempotent = /\bIIdempotentCommand\b/.test(decl.baseClause);
          const binaryRetMatch = decl.baseClause.match(BE047_BINARY_RETURN_RE);
          if (isIdempotent && binaryRetMatch) {
            if (!BE047_IS_RESPONSE_CACHEABLE_FALSE_RE.test(decl.body)) {
              violations.push({
                id: vid(),
                severity: "critical",
                module: moduleName,
                rule: "BE-047: Binary Command Cache Exclusion",
                message: `Binary/report IIdempotentCommand '${decl.name}' returning '${binaryRetMatch[1]}' must declare 'IsResponseCacheable => false' so binary payloads are never cached in the idempotency receipt store.`,
                file,
                line: decl.line,
                actual: decl.headerLine,
                expected: "bool IIdempotentCommand.IsResponseCacheable => false;",
                fix: `Add 'bool IIdempotentCommand.IsResponseCacheable => false;' (or 'public bool IsResponseCacheable => false;') to ${decl.name}.`,
              });
            }
          }
        }

        if (hasProviderCandidate && !isInInfrastructure) {
          const providerMatch = decl.baseClause.match(BE049_PROVIDER_INTERFACE_RE);
          if (providerMatch) {
            violations.push({
              id: vid(),
              severity: "critical",
              module: moduleName,
              rule: "BE-049: DataExchange & Reporting Provider Layering",
              message: `Provider implementation '${decl.name}' (${providerMatch[1]}) inside src/Modules/${moduleName} must live in ${moduleName}.Infrastructure, not outside Infrastructure.`,
              file,
              line: decl.line,
              actual: decl.headerLine,
              expected: `Place '${decl.name}' inside ${moduleName}.Infrastructure`,
              fix: `Move '${decl.name}' from ${moduleName}.Application/Domain into ${moduleName}.Infrastructure and register it in ${moduleName}.Infrastructure/DependencyInjection.cs.`,
            });
          }
        }
      }
    }
  }

  return violations;
}

// ── Utility ───────────────────────────────────────────────────────

export function findFiles(dir: string, ext: string): string[] {
  const results: string[] = [];
  if (!existsSync(dir)) return results;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) results.push(...findFiles(fullPath, ext));
    else if (entry.name.endsWith(ext)) results.push(fullPath);
  }
  return results;
}
