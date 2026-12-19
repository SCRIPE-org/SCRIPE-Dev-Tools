/**
 * locale-validator-helpers.ts
 *
 * Private implementation helpers extracted from locale-deep-validator.ts.
 * Covers: object traversal, file-level usage scanning, shared-key heuristics.
 */

import { readFileSync, readdirSync, type Dirent } from "fs";
import { join, relative } from "path";

// ─── Object Traversal ─────────────────────────────────────────────────────────

/**
 * Recursively traverse a TS object literal string, building dot-path keys.
 * Returns the number of characters consumed.
 */
export function traverseObject(text: string, prefix: string, out: Set<string>): number {
  let i = 0;
  if (text[i] === "{") i++;

  while (i < text.length) {
    while (i < text.length && /[\s,]/.test(text[i])) i++;
    if (i >= text.length) break;
    if (text[i] === "}") { i++; break; }

    // Skip single-line comments
    if (text[i] === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      continue;
    }
    // Skip multi-line comments
    if (text[i] === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      i = end === -1 ? text.length : end + 2;
      continue;
    }

    let key = "";
    if (text[i] === '"' || text[i] === "'") {
      const quote = text[i]; i++;
      const keyStart = i;
      while (i < text.length && text[i] !== quote) { if (text[i] === "\\") i++; i++; }
      key = text.slice(keyStart, i); i++;
    } else if (/[a-zA-Z_$]/.test(text[i])) {
      const keyStart = i;
      while (i < text.length && /[a-zA-Z0-9_$]/.test(text[i])) i++;
      key = text.slice(keyStart, i);
    } else { i++; continue; }

    if (!key) continue;
    while (i < text.length && /\s/.test(text[i])) i++;
    if (text[i] !== ":") continue;
    i++;
    while (i < text.length && /\s/.test(text[i])) i++;

    const fullPath = prefix ? `${prefix}.${key}` : key;

    if (text[i] === "{") {
      const consumed = traverseObject(text.slice(i), fullPath, out);
      i += consumed;
    } else {
      out.add(fullPath);
      if (text[i] === '"' || text[i] === "'") {
        const quote = text[i]; i++;
        while (i < text.length && text[i] !== quote) { if (text[i] === "\\") i++; i++; }
        if (i < text.length) i++;
      } else if (text[i] === "`") {
        i++;
        while (i < text.length && text[i] !== "`") { if (text[i] === "\\") i++; i++; }
        if (i < text.length) i++;
      } else if (text[i] === "[") {
        let depth = 1; i++;
        while (i < text.length && depth > 0) { if (text[i] === "[") depth++; else if (text[i] === "]") depth--; i++; }
      } else {
        while (i < text.length && ![",", "\n", "}"].includes(text[i])) i++;
      }
    }
  }

  return i;
}

// ─── Usage Walking ────────────────────────────────────────────────────────────

export function walkForUsage(
  dir: string,
  out: Map<string, { file: string; line: number }[]>,
  rootDir: string
): void {
  let entries: Dirent<string>[];
  try {
    entries = readdirSync(dir, { withFileTypes: true, encoding: "utf-8" });
  } catch { return; }

  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (["node_modules", ".next", "dist", "dist-integration", "build-server", ".tanstack", ".git", "locales"].includes(entry.name)) continue;
      walkForUsage(fullPath, out, rootDir);
    } else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) {
      extractUsageFromFile(fullPath, relative(rootDir, fullPath), out);
    }
  }
}

export function extractUsageFromFile(
  filePath: string,
  relativePath: string,
  out: Map<string, { file: string; line: number }[]>
): void {
  let content: string;
  try { content = readFileSync(filePath, "utf-8"); } catch { return; }

  const tCallPattern = /\bt\(\s*(?:"([^"\\]+)"|'([^'\\]+)'|`([^`$\\]+)`)/g;
  let match: RegExpExecArray | null;
  while ((match = tCallPattern.exec(content)) !== null) {
    const key = match[1] ?? match[2] ?? match[3];
    if (!key) continue;
    let lineNum = 1;
    for (let i = 0; i < match.index && i < content.length; i++) {
      if (content[i] === "\n") lineNum++;
    }
    if (!out.has(key)) out.set(key, []);
    out.get(key)!.push({ file: relativePath, line: lineNum });
  }
}

// ─── Shared-Key Heuristic ─────────────────────────────────────────────────────

const SHARED_ROOTS = new Set([
  "common", "errors", "table", "toast", "nav", "auth",
  "charts", "components", "layout", "months", "daysShort",
  "notifications", "pagination", "export", "imageUpload",
  "videoUpload", "role", "app", "color", "theme", "language",
  "cardStyle", "logoType", "fontSize", "radius", "currency",
  "sso", "notAuthorized", "imageUploader",
]);

/**
 * Heuristic: keys whose top-level namespace is a shared/core concern
 * should not be flagged as "dead" since they may be consumed indirectly.
 */
export function isLikelySharedKey(dotPath: string): boolean {
  return SHARED_ROOTS.has(dotPath.split(".")[0]);
}
