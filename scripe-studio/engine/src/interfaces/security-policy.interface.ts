// ─── SCRIPE Studio Engine — Security Policy Service Interface ─────
// Defines the contract for command execution authorization.

export interface CommandCheckResult {
  allowed: boolean;
  reason?: string;
}

/**
 * Determines whether a given CLI command + args combination is safe to execute.
 * Implementations enforce a whitelist of allowed commands and validate arguments.
 */
export interface ISecurityPolicyService {
  /** Check if a command is allowed to execute */
  checkCommand(command: string, args: string[]): CommandCheckResult;
}
