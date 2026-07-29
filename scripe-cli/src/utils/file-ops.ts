/**
 * File Operations
 *
 * Utilities for creating files, directories, and inserting content
 * into existing files at specific markers.
 */

import { mkdirSync, writeFileSync, readFileSync, existsSync } from "fs";
import { dirname, relative } from "path";

/**
 * Create a file and all parent directories.
 * Returns true if created, false if already existed (and overwrite=false).
 */
export function createFile(
      filePath: string,
      content: string,
      overwrite = false
): boolean {
      if (existsSync(filePath) && !overwrite) {
            return false;
      }
      mkdirSync(dirname(filePath), { recursive: true });
      writeFileSync(filePath, content, "utf-8");
      return true;
}

/**
 * Ensure a directory exists (creates recursively).
 */
export function ensureDir(dirPath: string): void {
      mkdirSync(dirPath, { recursive: true });
}

/**
 * Read a file's content. Throws if not found.
 */
export function readFile(filePath: string): string {
      if (!existsSync(filePath)) {
            throw new Error(`File not found: ${filePath}`);
      }
      return readFileSync(filePath, "utf-8");
}

/**
 * Insert text BEFORE a specific line (matched by content).
 * Useful for adding to Program.cs, DependencyInjection.cs, etc.
 */
export function insertBefore(
      filePath: string,
      marker: string,
      textToInsert: string
): boolean {
      const content = readFile(filePath);
      if (content.includes(textToInsert.trim())) {
            return false; // Already inserted
      }
      const idx = content.indexOf(marker);
      if (idx === -1) {
            throw new Error(`Marker "${marker}" not found in ${filePath}`);
      }
      const newContent = content.slice(0, idx) + textToInsert + content.slice(idx);
      writeFileSync(filePath, newContent, "utf-8");
      return true;
}

/**
 * Insert text AFTER a specific line (matched by content).
 */
export function insertAfter(
      filePath: string,
      marker: string,
      textToInsert: string
): boolean {
      const content = readFile(filePath);
      if (content.includes(textToInsert.trim())) {
            return false; // Already inserted
      }
      const idx = content.indexOf(marker);
      if (idx === -1) {
            throw new Error(`Marker "${marker}" not found in ${filePath}`);
      }
      const insertAt = idx + marker.length;
      const newContent =
            content.slice(0, insertAt) + textToInsert + content.slice(insertAt);
      writeFileSync(filePath, newContent, "utf-8");
      return true;
}

/**
 * Append text to the end of a file (before final newline).
 */
export function appendToFile(filePath: string, textToAppend: string): void {
      const content = readFile(filePath);
      if (content.includes(textToAppend.trim())) {
            return; // Already present
      }
      writeFileSync(filePath, content.trimEnd() + "\n" + textToAppend + "\n", "utf-8");
}

/**
 * Get relative path between two absolute paths (for display).
 */
export function relPath(from: string, to: string): string {
      return relative(from, to).replace(/\\/g, "/");
}

/**
 * Normalize line endings to \r\n (Windows) for C# files or \n for TS files
 */
export function normalizeEndings(content: string, useCRLF: boolean): string {
      // First normalize to \n
      const normalized = content.replace(/\r\n/g, "\n");
      return useCRLF ? normalized.replace(/\n/g, "\r\n") : normalized;
}

/**
 * Strip single-line comments (`// ...`) from JSON content (JSONC support).
 * Handles comments inside strings correctly (doesn't strip those).
 * Used for .NET appsettings.json which supports JSONC.
 */
export function stripJsonComments(jsonc: string): string {
      let result = "";
      let inString = false;
      let escape = false;

      for (let i = 0; i < jsonc.length; i++) {
            const ch = jsonc[i];
            const next = jsonc[i + 1];

            if (escape) {
                  result += ch;
                  escape = false;
                  continue;
            }

            if (ch === "\\" && inString) {
                  result += ch;
                  escape = true;
                  continue;
            }

            if (ch === '"') {
                  inString = !inString;
                  result += ch;
                  continue;
            }

            if (!inString && ch === "/" && next === "/") {
                  // Skip to end of line
                  while (i < jsonc.length && jsonc[i] !== "\n") i++;
                  // Keep the newline
                  if (i < jsonc.length) result += "\n";
                  continue;
            }

            result += ch;
      }

      return result;
}
