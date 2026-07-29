/**
 * Locale Commands Helpers
 * Shared utilities for locale stats, fix-undefined, and export commands.
 */

import chalk from "chalk";

// ── Progress Bar ──────────────────────────────────────────────────

export function buildBar(percent: number, width = 30): string {
  const filled = Math.round((percent / 100) * width);
  const empty  = width - filled;
  const color  = percent >= 95 ? chalk.green : percent >= 80 ? chalk.yellow : chalk.red;
 return color("".repeat(filled)) + chalk.dim("".repeat(empty));
}

// ── Key Injection Helpers ──

export function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function findMatchingClose(text: string, openIdx: number): number {
  let depth = 0; let inString: string | null = null;
  for (let i = openIdx; i < text.length; i++) {
    const ch = text[i];
    if (inString) { if (ch === "\\") { i++; continue; } if (ch === inString) inString = null; continue; }
    if (ch === '"' || ch === "'" || ch === "`") { inString = ch; continue; }
    if (ch === "{") depth++;
    else if (ch === "}") { depth--; if (depth === 0) return i; }
  }
  return -1;
}

/**
 * Attempt to inject a key with its value into the correct nested location.
 * Returns null if it can't find the location.
 */
export function injectKeyAtNamespace(content: string, dotPath: string, value: string): string | null {
  const parts = dotPath.split(".");
  const leafKey = parts[parts.length - 1];
  if (parts.length === 1 && new RegExp(`["']?${escapeRegex(leafKey)}["']?\\s*:`).test(content)) return null;
  if (parts.length === 1) {
    const lastClose = content.lastIndexOf("};");
    if (lastClose === -1) return null;
    return content.slice(0, lastClose) + `  ${leafKey}: ${value},\n` + content.slice(lastClose);
  }
  const parentParts = parts.slice(0, -1);
  const lastParent  = parentParts[parentParts.length - 1];
  const blockPattern = new RegExp(`(["']?${escapeRegex(lastParent)}["']?\\s*:\\s*\\{)`, "g");
  const match = blockPattern.exec(content);
  if (!match) return null;
  const blockStart = match.index + match[0].length;
  const blockEnd   = findMatchingClose(content, blockStart - 1);
  if (blockEnd === -1) return null;
  return content.slice(0, blockEnd) + `\n    ${leafKey}: ${value},` + content.slice(blockEnd);
}

/**
 * Build a new top-level namespace block for keys that have no existing parent.
 */
export function buildNewNamespaceBlock(ns: string, keys: string[]): string {
  const lines: string[] = ["", `  // [TODO] Scaffolded by scripe locale fix-undefined`, `  ${ns}: {`];
  for (const key of keys) {
    const leaf = key.split(".").pop()!;
    lines.push(`    ${leaf}: "[TODO] ${key}",`);
  }
  lines.push("  },");
  return lines.join("\n") + "\n";
}
