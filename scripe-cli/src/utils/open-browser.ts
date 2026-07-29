/**
 * Cross-platform browser opener utility.
 * Opens the default browser to the given URL.
 * Validates URL to prevent command injection via shell exec.
 */

import { exec } from "child_process";

/** Shell metacharacters that must never appear in a URL passed to exec */
const UNSAFE_URL_CHARS = /[;&|`$(){}\n\r\\!><]/;

export function openBrowser(url: string): void {
  // Validate: must be HTTP(S) and contain no shell metacharacters
  try {
    const parsed = new URL(url);
    if (!["http:", "https:"].includes(parsed.protocol)) return;
  } catch {
    return; // Invalid URL -- silently ignore
  }
  if (UNSAFE_URL_CHARS.test(url)) return;

  const cmd =
    process.platform === "win32"
      ? `start "" "${url}"`
      : process.platform === "darwin"
        ? `open "${url}"`
        : `xdg-open "${url}"`; // Linux

  exec(cmd, () => {
    // Fire-and-forget -- no error handling needed
  });
}
