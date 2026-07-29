/**
 * Architecture Scanner Helpers
 * Private scanning utilities extracted from architecture.ts.
 * Handles file counting, complexity analysis, and directory traversal.
 */

import { existsSync, readdirSync, readFileSync } from "fs";
import { join, extname } from "path";

// ── File Counter ──────────────────────────────────────────────────

export function countFiles(
  dir: string,
  exts: string[],
  stats: { backendFiles: number; frontendFiles: number; backendLoc: number; frontendLoc: number },
  target: "backend" | "frontend"
): void {
  if (!existsSync(dir)) return;
  try {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory() && !entry.name.startsWith(".") && entry.name !== "node_modules" && entry.name !== "bin" && entry.name !== "obj") {
        countFiles(full, exts, stats, target);
      } else if (entry.isFile() && exts.includes(extname(entry.name))) {
        if (target === "backend") stats.backendFiles++;
        else stats.frontendFiles++;
        try {
          const loc = readFileSync(full, "utf-8").split("\n").filter(l => l.trim().length > 0).length;
          if (target === "backend") stats.backendLoc += loc;
          else stats.frontendLoc += loc;
        } catch {}
      }
    }
  } catch {}
}

// ── Dir File Counter (for layer sizes) ──

export function countDirFiles(
  dir: string,
  filter: (f: string) => boolean,
  cb: () => void
): void {
  try {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory() && !e.name.startsWith(".") && e.name !== "bin" && e.name !== "obj") {
        countDirFiles(join(dir, e.name), filter, cb);
      } else if (e.isFile() && filter(e.name)) cb();
    }
  } catch {}
}

// ── Complexity Scanner ────────────────────────────────────────────

export interface ComplexityResult {
  file: string;
  methods: number;
  maxDepth: number;
}

export function scanComplexity(dir: string, results: ComplexityResult[]): void {
  try {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, e.name);
      if (e.isDirectory() && !["bin", "obj", ".git", "node_modules", "Migrations"].includes(e.name)) {
        scanComplexity(full, results);
      } else if (e.isFile() && e.name.endsWith(".cs")) {
        try {
          const content = readFileSync(full, "utf-8");
          const methods = (content.match(/\b(public|private|protected|internal)\s+(async\s+)?(Task|void|IActionResult|Result)/g) || []).length;
          let maxDepth = 0, depth = 0;
          for (const char of content) {
            if (char === "{") { depth++; maxDepth = Math.max(maxDepth, depth); }
            else if (char === "}") depth--;
          }
          if (methods > 0) results.push({ file: full, methods, maxDepth });
        } catch {}
      }
    }
  } catch {}
}
