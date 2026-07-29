// ─── SCRIPE Studio Engine — Security Policy Service ───────────────
// Extracted from routes/index.ts: isCommandAllowed()
// Enforces a whitelist of CLI commands and blocks shell injection patterns.

import type { ISecurityPolicyService, CommandCheckResult } from "../interfaces/index.js";

// Only these commands can be executed through the engine API.
const ALLOWED_COMMANDS = new Set([
  "scripe",
  "dotnet",
  "pnpm",
  "npm",
  "npx",
  "node",
  "docker",
  "git",
]);

// Patterns that are NEVER allowed in args (shell injection markers)
const BLOCKED_ARG_PATTERNS = [
  /[;&|`$]/,        // Shell operators
  /\.\.\//,         // Directory traversal
  /\bsudo\b/i,      // Privilege escalation
  /\brm\s/i,        // Delete commands embedded in args
  /\bdel\s/i,       // Windows delete
  /\bformat\s/i,    // Disk format
];

export class SecurityPolicyService implements ISecurityPolicyService {
  checkCommand(command: string, args: string[]): CommandCheckResult {
    if (!ALLOWED_COMMANDS.has(command)) {
      return {
        allowed: false,
        reason: `Command '${command}' is not in the whitelist. Allowed: ${[...ALLOWED_COMMANDS].join(", ")}`,
      };
    }

    for (const arg of args) {
      for (const pattern of BLOCKED_ARG_PATTERNS) {
        if (pattern.test(arg)) {
          return { allowed: false, reason: `Argument contains blocked pattern: '${arg}'` };
        }
      }
    }

    return { allowed: true };
  }
}
