// ─── SCRIPE Studio Engine — Input Sanitization ───────────────────
// Centralized validation for all user-supplied input before CLI execution.
// Prevents shell injection, SSRF, path traversal, and invalid identifiers.

/** Shell metacharacters that must never appear in general CLI arguments */
const SHELL_METACHAR = /[;&|`$(){}!><\n\r\\]/;

/** Characters strictly forbidden in properties/enums definitions (allows (), |, ,, :) */
const PROPERTIES_FORBIDDEN = /[;&`$!><\\]/;

/**
 * Validate a single argument doesn't contain shell metacharacters.
 * @throws Error if dangerous characters are found
 */
export function sanitizeArg(arg: string, label = "argument"): string {
  if (typeof arg !== "string") {
    throw new Error(`${label} must be a string`);
  }
  const check = (label === "properties" || label === "values" || label === "enum values")
    ? PROPERTIES_FORBIDDEN
    : SHELL_METACHAR;

  if (check.test(arg)) {
    throw new Error(`Invalid characters in ${label}: "${arg}"`);
  }
  if (arg.includes("..")) {
    throw new Error(`Path traversal not allowed in ${label}: "${arg}"`);
  }
  return arg.trim();
}

/**
 * Sanitize property string or serialize property AST array into a valid CLI -p string.
 * Allows parentheses: max(200), min(0), enum(Draft|Sent|Paid)
 * Allows pipes: Draft|Sent|Paid
 * Allows commas, colons, brackets: string[]
 */
export function sanitizeProperties(props: unknown): string {
  if (Array.isArray(props)) {
    return props.map((p: any) => {
      const name = sanitizeArg(p.name, "property name");
      let typeStr = p.type || "string";
      if (typeStr === "enum" && Array.isArray(p.enumValues) && p.enumValues.length > 0) {
        const cleanValues = p.enumValues.map((v: string) => sanitizeArg(String(v), "enum value")).join("|");
        typeStr = `enum(${cleanValues})`;
      } else if (typeStr === "FK" && p.fkEntity) {
        const fk = sanitizeArg(String(p.fkEntity), "FK target entity");
        typeStr = `FK:${fk}`;
      } else {
        typeStr = sanitizeArg(String(typeStr), "property type");
      }
      if (p.array) typeStr += "[]";
      if (p.nullable) typeStr += "?";

      const modifiers: string[] = [];
      if (p.required) modifiers.push("required");
      if (p.max !== undefined && p.max !== null && p.max !== "") modifiers.push(`max(${p.max})`);
      if (p.min !== undefined && p.min !== null && p.min !== "") modifiers.push(`min(${p.min})`);
      if (p.maxLength !== undefined && p.maxLength !== null && p.maxLength !== "") modifiers.push(`maxLength(${p.maxLength})`);
      if (p.minLength !== undefined && p.minLength !== null && p.minLength !== "") modifiers.push(`minLength(${p.minLength})`);
      if (p.defaultValue) modifiers.push(`default(${p.defaultValue})`);

      return [name, typeStr, ...modifiers].join(":");
    }).join(",");
  }

  if (typeof props !== "string") {
    throw new Error("properties must be a string or property definition array");
  }

  const cleaned = props.replace(/[\r\n]+/g, ",").trim();
  if (PROPERTIES_FORBIDDEN.test(cleaned)) {
    throw new Error(`Invalid characters in properties: "${cleaned}"`);
  }
  return cleaned;
}

/**
 * Sanitize comma or pipe-separated enum values
 */
export function sanitizeEnumValues(val: unknown): string {
  if (Array.isArray(val)) {
    return val.map(v => sanitizeArg(String(v), "enum value")).join(",");
  }
  if (typeof val !== "string") throw new Error("enum values must be a string or array");
  const cleaned = val.replace(/[\r\n]+/g, ",").trim();
  if (PROPERTIES_FORBIDDEN.test(cleaned)) {
    throw new Error(`Invalid characters in enum values: "${cleaned}"`);
  }
  return cleaned;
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
