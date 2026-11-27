/**
 * Shared secret-redaction helper for console/log output.
 *
 * Connection strings, API keys, tokens, etc. must never be printed in full --
 * a connection string's embedded password can't be safely "half shown" by
 * truncating, and a short API key can be fully exposed by a length-based
 * truncator that only kicks in past N characters. This is the single place
 * that decides whether a config/env key looks sensitive and renders its
 * value accordingly, so every command prints secrets the same (safe) way.
 */

/**
 * Substrings that mark a key name as holding sensitive material, checked
 * against the key with all non-alphanumeric characters stripped out --
 * so "Api_Key", "ApiKey" and "API-KEY" are all treated the same regardless
 * of dot-path, SCREAMING_SNAKE, or camelCase convention. Deliberately
 * broad (e.g. bare "key" matches "IdEncryption.Key" but also over-matches
 * things like a hypothetical "PublishableKey"): a false positive just
 * hides a harmless value behind "[SET]", while a false negative would leak
 * a real secret to a terminal or log file.
 */
const SECRET_MARKERS = [
      "secret", "password", "passwd", "pwd", "token", "apikey", "connectionstring",
      "privatekey", "clientsecret", "webhooksecret", "credential", "authtoken", "hmac", "pfx", "key",
];

function normalizeKey(key: string): string {
      return key.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** True if a config/env key name looks like it holds sensitive material. */
export function looksSecret(key: string): boolean {
      const normalized = normalizeKey(key);
      return SECRET_MARKERS.some((marker) => normalized.includes(marker));
}

/** Terminal-friendly length cap for non-secret values (display only, not a security control). */
const DISPLAY_MAX_LENGTH = 40;

/**
 * Render a config/env value for console/log output.
 *
 * - Missing/empty values render as "[MISSING]".
 * - Secret-shaped keys (per {@link looksSecret}) render as "[SET]" --
 *   never any part of the actual value, since a partial reveal of a
 *   connection string or token can still leak the sensitive part.
 * - Everything else renders as-is, truncated only for terminal width.
 */
export function redactForDisplay(key: string, value: string | undefined | null): string {
      if (value === undefined || value === null || value === "") return "[MISSING]";
      if (looksSecret(key)) return "[SET]";
      return value.length > DISPLAY_MAX_LENGTH ? value.slice(0, DISPLAY_MAX_LENGTH - 3) + "..." : value;
}
