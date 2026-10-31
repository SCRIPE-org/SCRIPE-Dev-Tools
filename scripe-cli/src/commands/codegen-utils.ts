/**
 * Codegen Shared Utilities
 * Shared helpers used across all codegen commands.
 */

import { existsSync, mkdirSync } from "fs";
import { join } from "path";
import { isCapturing } from "../utils/emit.js";

/** Ensure the parent directory of a file path exists. */
export function ensureDir(filePath: string): void {
  if (isCapturing()) return;
  const dir = join(filePath, "..");
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
}
