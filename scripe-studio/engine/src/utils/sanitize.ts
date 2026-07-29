// ─── SCRIPE Studio Engine — Input Sanitization ───────────────────
// Centralized validation for all user-supplied input before CLI execution.
// Prevents shell injection, SSRF, path traversal, and invalid identifiers.

/** Shell metacharacters that must never appear in CLI arguments */
const SHELL_METACHAR = /[;&|`$(){}!><\n\r\\]/;

/**
 * Validate a single argument doesn't contain shell metacharacters.
 * @throws Error if dangerous characters are found
 */
export function sanitizeArg(arg: string, label = "argument"): string {
  if (typeof arg !== "string") {
    throw new Error(`${label} must be a string`);
  }
  if (SHELL_METACHAR.test(arg)) {
    throw new Error(`Invalid characters in ${label}: "${arg}"`);
  }
  if (arg.includes("..")) {
    throw new Error(`Path traversal not allowed in ${label}: "${arg}"`);
  }
  return arg.trim();
}

/**
 * Validate all args in an array
 */
export function sanitizeArgs(args: string[], label = "argument"): string[] {
  if (!Array.isArray(args)) return [];
  return args.map((a) => sanitizeArg(String(a), label));
}

/**
 * Validate a module/entity name (PascalCase identifier)
 */
export function validateIdentifier(name: string, label = "name"): string {
  if (typeof name !== "string" || !/^[A-Za-z][A-Za-z0-9]{0,50}$/.test(name)) {
    throw new Error(`${label} must be alphanumeric, start with a letter, max 50 chars. Got: "${name}"`);
  }
  return name;
}

/**
 * Validate an environment variable key
 * Allows: A-Z, a-z, 0-9, underscore, dot (for nested keys like Database.Provider)
 */
export function validateEnvKey(key: string): string {
  if (typeof key !== "string" || !/^[A-Za-z_][A-Za-z0-9_.]{0,200}$/.test(key)) {
    throw new Error(`Invalid env key: "${key}". Must match [A-Za-z_][A-Za-z0-9_.]*`);
  }
  return key;
}

/** Allowed Docker compose actions */
const ALLOWED_DOCKER_ACTIONS = new Set(["up", "down", "build", "logs", "status", "restart", "pull"]);

/**
 * Validate a Docker action against the whitelist
 */
export function validateDockerAction(action: string): string {
  if (!ALLOWED_DOCKER_ACTIONS.has(action)) {
    throw new Error(`Invalid docker action: "${action}". Allowed: ${[...ALLOWED_DOCKER_ACTIONS].join(", ")}`);
  }
  return action;
}

/**
 * Validate a URL is HTTP or HTTPS only (prevents SSRF with file://, ftp://, etc.)
 */
export function validateUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (!["http:", "https:"].includes(parsed.protocol)) {
      throw new Error(`Only HTTP(S) URLs are allowed. Got: ${parsed.protocol}`);
    }
    return url;
  } catch (err: any) {
    if (err.message.includes("Only HTTP")) throw err;
    throw new Error(`Invalid URL: "${url}"`);
  }
}

/**
 * Validate a target value against a whitelist of allowed values
 */
export function validateTarget(value: string, allowed: string[], label = "target"): string {
  if (!allowed.includes(value)) {
    throw new Error(`Invalid ${label}: "${value}". Allowed: ${allowed.join(", ")}`);
  }
  return value;
}

/**
 * Validate an optional string that will be passed as a CLI flag value.
 * Returns undefined if the input is falsy, validated string otherwise.
 */
export function sanitizeOptional(value: unknown, label = "value"): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  return sanitizeArg(String(value), label);
}
