/**
 * Cryptographic & Key Management CLI Helpers
 *
 * Provides environment configuration resolution, platform keyring inspection,
 * and binary magic frame validation.
 */

import { existsSync, readFileSync, writeFileSync } from "fs";
import { join } from "path";
import { loadConfig } from "../config/scripe-config.js";

export interface KeyringItem {
  id: number;
  status: "Active" | "Retained" | "Revoked";
  createdUtc: string;
  materialMasked: string;
  rawMaterial?: string;
}

export interface PlatformCryptoConfig {
  activeKeyId: number;
  algorithm: string;
  wireFormat: string;
  keyring: KeyringItem[];
  filePath: string;
  envLabel: string;
}

export interface MagicFrameValidation {
  isValid: boolean;
  version?: number;
  keyId?: number;
  tenantKeyVersion?: number;
  nonceLength?: number;
  tagLength?: number;
  ciphertextLength?: number;
  error?: string;
}

/**
 * Resolves the appsettings file path for a given environment name.
 */
export function resolveCryptoEnv(envName?: string): { appsettingsPath: string; envLabel: string } {
  const config = loadConfig();
  const env = (envName || process.env.ASPNETCORE_ENVIRONMENT || "Development").trim();
  const normalizedEnv = env.charAt(0).toUpperCase() + env.slice(1).toLowerCase();

  const specificFile = join(config.paths.backend.hostDir, `appsettings.${normalizedEnv}.json`);
  if (existsSync(specificFile)) {
    return { appsettingsPath: specificFile, envLabel: normalizedEnv };
  }

  const defaultFile = join(config.paths.backend.hostDir, "appsettings.json");
  return { appsettingsPath: defaultFile, envLabel: "Default" };
}

/**
 * Reads platform keyring configuration from the resolved appsettings file.
 */
export function readPlatformCryptoConfig(envName?: string): PlatformCryptoConfig {
  const { appsettingsPath, envLabel } = resolveCryptoEnv(envName);
  let parsed: Record<string, any> = {};

  if (existsSync(appsettingsPath)) {
    try {
      parsed = JSON.parse(readFileSync(appsettingsPath, "utf-8"));
    } catch {
      parsed = {};
    }
  }

  const cf = parsed.CustomFields || {};
  const activeKeyId = Number(cf.ActiveKeyId || 1);
  const rawKeyring = Array.isArray(cf.Keyring) ? cf.Keyring : [];

  const keyring: KeyringItem[] = rawKeyring.map((k: any) => {
    const rawMat = k.Material || k.material || "";
    return {
      id: Number(k.Id || k.id || 1),
      status: (k.Status || k.status || "Active") as "Active" | "Retained" | "Revoked",
      createdUtc: k.CreatedUtc || k.createdUtc || new Date().toISOString(),
      materialMasked: rawMat ? `${rawMat.substring(0, 4)}...[PROTECTED]` : "[MANAGED]",
      rawMaterial: rawMat || undefined,
    };
  });

  if (keyring.length === 0) {
    keyring.push({
      id: activeKeyId,
      status: "Active",
      createdUtc: new Date().toISOString(),
      materialMasked: "[DEFAULT_KEYRING]",
      rawMaterial: cf.EncryptionKey,
    });
  }

  return {
    activeKeyId,
    algorithm: cf.Algorithm || "AES-256-GCM + HKDF-SHA256",
    wireFormat: "Binary Magic Frame v2",
    keyring,
    filePath: appsettingsPath,
    envLabel,
  };
}

/**
 * Writes updated platform keyring configuration to appsettings.
 */
export function writePlatformCryptoConfig(config: PlatformCryptoConfig): void {
  let parsed: Record<string, any> = {};
  if (existsSync(config.filePath)) {
    try {
      parsed = JSON.parse(readFileSync(config.filePath, "utf-8"));
    } catch {
      parsed = {};
    }
  }

  const existingMap = new Map<number, string>();
  if (Array.isArray(parsed.CustomFields?.Keyring)) {
    for (const item of parsed.CustomFields.Keyring) {
      if (item.Id && item.Material) existingMap.set(Number(item.Id), item.Material);
    }
  }

  parsed.CustomFields = parsed.CustomFields || {};
  parsed.CustomFields.ActiveKeyId = config.activeKeyId;
  parsed.CustomFields.Keyring = config.keyring.map((k) => ({
    Id: k.id,
    Status: k.status,
    CreatedUtc: k.createdUtc,
    Material: k.rawMaterial || existingMap.get(k.id) || (k.materialMasked.includes("[PROTECTED]") ? undefined : k.materialMasked),
  }));

  writeFileSync(config.filePath, JSON.stringify(parsed, null, 2), "utf-8");
}

/**
 * Validates a base64 encoded payload against the Binary Magic Frame v2 specification:
 * [0x02][KeyId (4B)][TenantVer (2B)][Nonce (12B)][Tag (16B)][Ciphertext]
 */
export function validateMagicFramePayload(base64Payload: string): MagicFrameValidation {
  if (!base64Payload || typeof base64Payload !== "string") {
    return { isValid: false, error: "Empty or invalid payload string" };
  }

  try {
    const buffer = Buffer.from(base64Payload, "base64");
    // Minimum length: 1 (version) + 4 (keyId) + 2 (tenantVer) + 12 (nonce) + 16 (tag) = 35 bytes
    if (buffer.length < 35) {
      return { isValid: false, error: `Payload too short (${buffer.length} bytes; expected >= 35 bytes)` };
    }

    const version = buffer.readUInt8(0);
    if (version !== 2) {
      return { isValid: false, error: `Unsupported frame version: ${version} (expected 0x02)` };
    }

    const keyId = buffer.readUInt32BE(1);
    const tenantKeyVersion = buffer.readUInt16BE(5);
    const nonceLength = 12;
    const tagLength = 16;
    const ciphertextLength = buffer.length - 35;

    return {
      isValid: true,
      version,
      keyId,
      tenantKeyVersion,
      nonceLength,
      tagLength,
      ciphertextLength,
    };
  } catch (err: any) {
    return { isValid: false, error: `Base64 decoding failed: ${err.message}` };
  }
}
