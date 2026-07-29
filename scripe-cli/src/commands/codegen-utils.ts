/**
 * Codegen Shared Utilities
 * Shared helpers used across all codegen commands.
 */

import { existsSync, mkdirSync } from "fs";
import { join } from "path";

/** Ensure the parent directory of a file path exists. */
export function ensureDir(filePath: string): void {
  const dir = join(filePath, "..");
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
}
