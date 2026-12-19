/**
 * Rebrand File Collection Helpers
 * Extracted from rebrand.ts to keep the command lean.
 */

import { readdirSync, statSync } from "fs";
import { join, extname } from "path";

/** File extensions to process for find-and-replace */
export const REPLACEABLE_EXTENSIONS = new Set([
  ".cs", ".ts", ".tsx", ".js", ".jsx", ".json", ".csproj", ".sln",
  ".md", ".html", ".css", ".scss", ".xml", ".yaml", ".yml", ".toml",
  ".env", ".config", ".props", ".targets", ".txt", ".gitignore",
  ".gitmodules", ".editorconfig", ".hbs", ".sh", ".ps1", ".bat",
  ".cmd", ".sql", ".example", ".conf", ".ini", ".prettierrc", ".eslintrc"
]);

/** Directories to skip */
export const SKIP_DIRS = new Set([
  "node_modules", ".git", ".next", "dist", "dist-integration", "build-server", ".tanstack", "bin", "obj",
  ".vs", ".idea", "coverage", ".nuget", "packages", ".cache", ".turbo"
]);

/** Files to skip explicitly (like lockfiles) */
export const SKIP_FILES = new Set([
  "package-lock.json", "pnpm-lock.yaml", "yarn.lock", ".DS_Store"
]);

/** Max file size to process (5MB) */
export const MAX_FILE_SIZE = 5 * 1024 * 1024;

/** Helper to determine if a file has a replaceable extension or is an extensionless configuration file */
function isReplaceableFile(entry: string, ext: string): boolean {
  if (REPLACEABLE_EXTENSIONS.has(ext)) return true;
  // Handle extensionless files like .env or .prettierrc, or files with empty extension
  if (entry.startsWith(".") || ext === "") return true;
  return false;
}

/** Recursively collect all files with replaceable extensions */
export function collectFiles(dir: string, result: string[]): void {
  let entries: string[];
  try { entries = readdirSync(dir); } catch { return; }
  for (const entry of entries) {
    if (SKIP_DIRS.has(entry)) continue;
    if (SKIP_FILES.has(entry)) continue;
    
    const fullPath = join(dir, entry);
    let stat;
    try { stat = statSync(fullPath); } catch { continue; }
    
    if (stat.isDirectory()) {
      collectFiles(fullPath, result);
    } else if (stat.isFile()) {
      const ext = extname(entry).toLowerCase();
      if (isReplaceableFile(entry, ext) && stat.size < MAX_FILE_SIZE) {
        result.push(fullPath);
      }
    }
  }
}

/** Collect files whose names contain "scripe" (case-insensitive) for renaming */
export function collectFilesForRename(dir: string): string[] {
  const result: string[] = [];
  function walk(d: string) {
    let entries: string[];
    try { entries = readdirSync(d); } catch { return; }
    for (const entry of entries) {
      if (SKIP_DIRS.has(entry)) continue;
      const fullPath = join(d, entry);
      let stat;
      try { stat = statSync(fullPath); } catch { continue; }
      if (stat.isDirectory()) {
        walk(fullPath);
      } else if (stat.isFile() && entry.toLowerCase().includes("scripe")) {
        result.push(fullPath);
      }
    }
  }
  walk(dir);
  return result;
}

/** Collect directories whose names contain "scripe" (case-insensitive) for renaming */
export function collectDirsForRename(dir: string): string[] {
  const result: string[] = [];
  function walk(d: string) {
    let entries: string[];
    try { entries = readdirSync(d); } catch { return; }
    for (const entry of entries) {
      if (SKIP_DIRS.has(entry)) continue;
      const fullPath = join(d, entry);
      let stat;
      try { stat = statSync(fullPath); } catch { continue; }
      if (stat.isDirectory()) {
        walk(fullPath);
        if (entry.toLowerCase().includes("scripe")) {
          result.push(fullPath);
        }
      }
    }
  }
  walk(dir);
  return result;
}
