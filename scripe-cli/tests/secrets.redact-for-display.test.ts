/**
 * Coverage for the shared secret-redaction helper (src/utils/secrets.ts).
 * Consolidates 3 previously-inconsistent code paths that each printed
 * connection strings/API keys/tokens differently: `env.ts`'s frontend
 * validation (a length-based truncator that let short secrets through in
 * full), `env.ts`'s backend validation and `security.ts`'s secrets audit
 * (already-safe "[SET]"/"[MISSING]" masking), and `info.ts` (which printed
 * the raw Redis connection string with no redaction at all).
 */
import { describe, it, expect } from "vitest";
import { looksSecret, redactForDisplay } from "../src/utils/secrets.js";

describe("looksSecret", () => {
  it("flags dot-path keys that hold sensitive material", () => {
    for (const key of [
      "Jwt.Secret",
      "Jwt.RefreshSecret",
      "Database.ConnectionString",
      "IdEncryption.Key",
      "DataProtection.EncryptionKey",
      "Security.SigningCertificatePfxBase64",
      "Security.SigningCertificatePassword",
      "Security.EncryptionCertificatePfxBase64",
      "Stripe.WebhookSecret",
      "PayPal.ClientSecret",
      "SmsProvider.Twilio.AuthToken",
      "Security.SigningCertificatePfxBase64",
      "Security.EncryptionCertificatePfxBase64",
    ]) {
      expect(looksSecret(key), key).toBe(true);
    }
  });

  it("flags SCREAMING_SNAKE_CASE env-style keys that hold sensitive material", () => {
    for (const key of ["DATABASE_PASSWORD", "STRIPE_API_KEY", "REDIS_CONNECTION_STRING", "AUTH_TOKEN", "DB_PWD"]) {
      expect(looksSecret(key), key).toBe(true);
    }
  });

  it("does not flag ordinary, non-sensitive configuration keys", () => {
    for (const key of ["Database.Provider", "Database.Mode", "NEXT_PUBLIC_API_URL", "FrontendBaseUrl", "Origin", "EnableSsl", "FromNumber"]) {
      expect(looksSecret(key), key).toBe(false);
    }
  });
});

describe("redactForDisplay", () => {
  it("never reveals any part of the value for secret-shaped keys", () => {
    expect(redactForDisplay("Jwt.Secret", "abcSuperSecretValue123")).toBe("[SET]");
    expect(redactForDisplay("Database.ConnectionString", "Server=x;Password=hunter2;")).toBe("[SET]");
    expect(redactForDisplay("REDIS_CONNECTION_STRING", "redis://user:pass@host:6379")).toBe("[SET]");
  });

  it("renders [MISSING] for empty/undefined/null values regardless of key", () => {
    expect(redactForDisplay("Jwt.Secret", undefined)).toBe("[MISSING]");
    expect(redactForDisplay("Jwt.Secret", null)).toBe("[MISSING]");
    expect(redactForDisplay("Jwt.Secret", "")).toBe("[MISSING]");
    expect(redactForDisplay("Database.Provider", "")).toBe("[MISSING]");
  });

  it("shows non-secret values as-is when short enough", () => {
    expect(redactForDisplay("Database.Provider", "SqlServer")).toBe("SqlServer");
    expect(redactForDisplay("NEXT_PUBLIC_API_URL", "http://localhost:5035")).toBe("http://localhost:5035");
  });

  it("truncates long non-secret values for terminal width, not for safety", () => {
    const longUrl = "http://localhost:5035/" + "a".repeat(40);
    const result = redactForDisplay("NEXT_PUBLIC_API_URL", longUrl);
    expect(result.length).toBe(40);
    expect(result.endsWith("...")).toBe(true);
    expect(result.startsWith("http://localhost:5035")).toBe(true);
  });

  it("never truncates into a partial secret reveal -- masks instead", () => {
    const longSecret = "a".repeat(100);
    expect(redactForDisplay("Jwt.Secret", longSecret)).toBe("[SET]");
  });
});
