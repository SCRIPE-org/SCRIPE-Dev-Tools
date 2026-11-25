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

  it("generates a 64-character hex Verification.VerifierKey and applies it to appsettings.json and .env", async () => {
    const { root, hostDir, frontendDir } = createTempConfigProject();
    const appSettingsPath = join(hostDir, "appsettings.json");
    const envPath = join(frontendDir, ".env");

    writeFileSync(
      appSettingsPath,
      JSON.stringify(
        {
          Jwt: { Secret: "change-this", RefreshSecret: "change-this" },
          IdEncryption: { Key: "change-this" },
          Csrf: { Secret: "change-this" },
          SignupSecurity: { HmacKey: "change-this" },
          Verification: {
            VerifierKey: "change-this-to-a-local-otp-verifier-key-min-32-chars",
            CodeLength: 6,
          },
          Authentication: {
            CentralFederation: {
              SessionRelayHmacSecret: "change-this-to-relay-hmac-secret",
            },
          },
        },
        null,
        2
      ),
      "utf-8"
    );
    writeFileSync(envPath, "# ── Verification\nVerification__VerifierKey=change-this\n", "utf-8");

    vi.spyOn(console, "log").mockImplementation(() => {});
    process.chdir(root);

    await secretsGenerateCommand({ all: true, apply: true, env: true, force: true });

    const updatedAppSettings = JSON.parse(readFileSync(appSettingsPath, "utf-8"));
    const verifierKey = updatedAppSettings.Verification.VerifierKey;
    expect(verifierKey).toMatch(/^[0-9a-f]{64}$/);

    const updatedEnv = readFileSync(envPath, "utf-8");
    const envMatch = updatedEnv.match(/^Verification__VerifierKey=([0-9a-f]{64})$/m);
    expect(envMatch).not.toBeNull();
    expect(envMatch![1]).toBe(verifierKey);

    const relaySecret = updatedAppSettings.Authentication?.CentralFederation?.SessionRelayHmacSecret;
    expect(relaySecret).toMatch(/^[0-9a-f]{64}$/);
    const relayFeEnvMatch = updatedEnv.match(/^SCRIPE_SESSION_RELAY_HMAC_SECRET=([0-9a-f]{64})$/m);
    expect(relayFeEnvMatch).not.toBeNull();
    const relayBeEnvMatch = updatedEnv.match(/^Authentication__CentralFederation__SessionRelayHmacSecret=([0-9a-f]{64})$/m);
    expect(relayBeEnvMatch).not.toBeNull();
    expect(relayFeEnvMatch![1]).toBe(relayBeEnvMatch![1]);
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
