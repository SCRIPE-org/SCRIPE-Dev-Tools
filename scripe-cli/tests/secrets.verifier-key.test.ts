import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SECRET_REGISTRY, secretsGenerateCommand } from "../src/commands/security.js";
import { looksSecret, redactForDisplay } from "../src/utils/secrets.js";

describe("Security Secrets Registry & Verification.VerifierKey", () => {
  const originalCwd = process.cwd();
  const tempDirs: string[] = [];

  afterEach(() => {
    process.chdir(originalCwd);
    vi.restoreAllMocks();
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  function createTempConfigProject(): {
    root: string;
    hostDir: string;
    frontendDir: string;
  } {
    const root = mkdtempSync(join(tmpdir(), "scripe-secrets-verifier-"));
    tempDirs.push(root);

    const hostDir = join(root, "SCRIPE-Backend", "src", "Host", "API");
    const frontendDir = join(root, "SCRIPE-Frontend");
    mkdirSync(hostDir, { recursive: true });
    mkdirSync(frontendDir, { recursive: true });

    writeFileSync(
      join(root, "scripe.config.json"),
      JSON.stringify(
        {
          backend: {
            root: "./SCRIPE-Backend",
            solutionFile: "SCRIPE.slnx",
            modulesDir: "src/Modules",
            hostDir: "src/Host/API",
            coreDir: "src/Core",
          },
          frontend: {
            root: "./SCRIPE-Frontend",
            modulesDir: "src/modules",
            appDir: "src/app",
            coreDir: "src/core",
            localesDir: "src/locales",
          },
          defaults: {
            targetFramework: "net10.0",
            languages: ["en", "ar"],
          },
        },
        null,
        2
      ),
      "utf-8"
    );

    return { root, hostDir, frontendDir };
  }

  it("registers Verification.VerifierKey as a generatable 32-byte (64-hex) HMAC-SHA256 secret", () => {
    const entry = SECRET_REGISTRY.find((s) => s.key === "Verification.VerifierKey");
    expect(entry).toBeDefined();
    expect(entry).toMatchObject({
      key: "Verification.VerifierKey",
      label: "OTP Verification HMAC Key",
      category: "Authentication",
      bytes: 32,
      format: "hex",
      generatable: true,
    });
    expect(looksSecret("Verification.VerifierKey")).toBe(true);
    expect(redactForDisplay("Verification.VerifierKey", "0123456789abcdef")).toBe("[SET]");
  });

  it("generates all platform secrets + PFX certs and applies them across appsettings.json, backend .env, and frontend .env", async () => {
    const { root, hostDir, frontendDir } = createTempConfigProject();
    const appSettingsPath = join(hostDir, "appsettings.json");
    const backendEnvPath = join(hostDir, ".env");
    const frontendEnvPath = join(frontendDir, ".env");

    // Deliberately include a sibling nested object before CentralFederation and omit DataProtection/Security certs
    // to prove JSONC upsert inserts missing paths cleanly and never hits cross-section collisions.
    writeFileSync(
      appSettingsPath,
      `{\n  // Security secrets\n  "Jwt": {\n    "Secret": "change-this"\n  },\n  "IdEncryption": {\n    "Key": "change-this"\n  },\n  "Csrf": {\n    "Secret": "change-this"\n  },\n  "SignupSecurity": {\n    "HmacKey": "change-this"\n  },\n  "Verification": {\n    "VerifierKey": "change-this-to-a-local-otp-verifier-key-min-32-chars",\n    "CodeLength": 6\n  },\n  "Authentication": {\n    "Google": {\n      "ClientId": "google-client"\n    },\n    "CentralFederation": {\n      "Enabled": true\n    }\n  }\n}\n`,
      "utf-8"
    );
    writeFileSync(frontendEnvPath, "NEXT_PUBLIC_API_URL=http://localhost:5035/api\n", "utf-8");

    vi.spyOn(console, "log").mockImplementation(() => {});
    process.chdir(root);

    await secretsGenerateCommand({ all: true, apply: true, env: true, force: true });

    const cleanJson = readFileSync(appSettingsPath, "utf-8").replace(/^\s*\/\/.*$/gm, "");
    const updatedAppSettings = JSON.parse(cleanJson);
    const verifierKey = updatedAppSettings.Verification.VerifierKey;
    expect(verifierKey).toMatch(/^[0-9a-f]{64}$/);
    expect(updatedAppSettings.Authentication.Google.ClientId).toBe("google-client");
    expect(updatedAppSettings.Authentication.CentralFederation.Enabled).toBe(true);
    expect(updatedAppSettings.Authentication.CentralFederation.SessionRelayHmacSecret).toMatch(/^[0-9a-f]{64}$/);
    expect(updatedAppSettings.DataProtection.EncryptionKey.length).toBeGreaterThanOrEqual(32);
    expect(updatedAppSettings.Security.InternalApiKey).toMatch(/^[0-9a-f]{64}$/);
    expect(updatedAppSettings.Security.SigningCertificatePassword).toMatch(/^[0-9a-f]{48}$/);
    expect(updatedAppSettings.Security.EncryptionCertificatePassword).toMatch(/^[0-9a-f]{48}$/);
    expect(Buffer.from(updatedAppSettings.Security.SigningCertificatePfxBase64, "base64").length).toBeGreaterThan(200);
    expect(Buffer.from(updatedAppSettings.Security.EncryptionCertificatePfxBase64, "base64").length).toBeGreaterThan(200);

    const updatedBackendEnv = readFileSync(backendEnvPath, "utf-8");
    expect(updatedBackendEnv.match(/^Verification__VerifierKey=([0-9a-f]{64})$/m)?.[1]).toBe(verifierKey);
    const relayBe = updatedBackendEnv.match(/^Authentication__CentralFederation__SessionRelayHmacSecret=([0-9a-f]{64})$/m);
    expect(relayBe).not.toBeNull();
    expect(updatedBackendEnv).toMatch(/^Security__SigningCertificatePfxBase64=/m);
    expect(updatedBackendEnv).toMatch(/^Security__EncryptionCertificatePfxBase64=/m);

    const updatedFrontendEnv = readFileSync(frontendEnvPath, "utf-8");
    const relayFe = updatedFrontendEnv.match(/^SCRIPE_SESSION_RELAY_HMAC_SECRET=([0-9a-f]{64})$/m);
    expect(relayFe).not.toBeNull();
    expect(relayFe![1]).toBe(relayBe![1]);
    expect(updatedFrontendEnv).not.toContain("Jwt__Secret=");
  });

  it("supports targeted --relay --dotenv output with paired backend & Vercel env keys", async () => {
    const { root } = createTempConfigProject();
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    process.chdir(root);

    await secretsGenerateCommand({ relay: true, dotenv: true });

    const out = logSpy.mock.calls.flat().join("\n");
    const be = out.match(/^Authentication__CentralFederation__SessionRelayHmacSecret=([0-9a-f]{64})$/m);
    const fe = out.match(/^SCRIPE_SESSION_RELAY_HMAC_SECRET=([0-9a-f]{64})$/m);
    expect(be).not.toBeNull();
    expect(fe).not.toBeNull();
    expect(be![1]).toBe(fe![1]);
    expect(out).not.toContain("Jwt__Secret=");
  });

  it("registers DataProtection.EncryptionKey and OpenIddict/SAML PFX certificate pairs in SECRET_REGISTRY", () => {
    for (const key of [
      "DataProtection.EncryptionKey",
      "Security.SigningCertificatePassword",
      "Security.SigningCertificatePfxBase64",
      "Security.EncryptionCertificatePassword",
      "Security.EncryptionCertificatePfxBase64",
    ]) {
      const entry = SECRET_REGISTRY.find((s) => s.key === key);
      expect(entry, key).toBeDefined();
      expect(entry?.generatable, key).toBe(true);
      expect(looksSecret(key), key).toBe(true);
    }
  });

  it("registers Authentication.CentralFederation.SessionRelayHmacSecret as a generatable 32-byte (64-hex) S2S HMAC secret", () => {
    const entry = SECRET_REGISTRY.find(
      (s) => s.key === "Authentication.CentralFederation.SessionRelayHmacSecret"
    );
    expect(entry).toMatchObject({
      key: "Authentication.CentralFederation.SessionRelayHmacSecret",
      label: "Central Federation Session Relay HMAC Secret",
      category: "Authentication",
      bytes: 32,
      format: "hex",
      generatable: true,
      frontendEnvKey: "SCRIPE_SESSION_RELAY_HMAC_SECRET",
    });
    expect(looksSecret("Authentication.CentralFederation.SessionRelayHmacSecret")).toBe(true);
    expect(looksSecret("SCRIPE_SESSION_RELAY_HMAC_SECRET")).toBe(true);
  });

  it("audits Verification.VerifierKey placeholder vs configured state cleanly", async () => {
    const { root, hostDir } = createTempConfigProject();
    const appSettingsPath = join(hostDir, "appsettings.json");
    writeFileSync(
      appSettingsPath,
      JSON.stringify(
        {
          Jwt: { Secret: "valid-32-char-jwt-secret-key-0001", RefreshSecret: "valid-32-char-refresh-secret-001" },
          IdEncryption: { Key: "valid-32-char-aes-key-value-0001" },
          Csrf: { Secret: "valid-32-char-csrf-secret-value-1" },
          SignupSecurity: { HmacKey: "valid-32-char-signup-hmac-key-01" },
          Verification: { VerifierKey: "change-this-placeholder" },
        },
        null,
        2
      ),
      "utf-8"
    );

    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    process.chdir(root);

    await secretsGenerateCommand({ audit: true });

    const rendered = logSpy.mock.calls.flat().join("\n");
    expect(rendered).toContain("OTP Verification HMAC Key");
    expect(rendered).toContain("[PLACEHOLDER]");
  });
});
