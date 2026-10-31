// ─── Enterprise Client ───────────────────────────────────────────
// Tenants, cache, webhooks, features, security, localization, packages, environment, docs.
import { request } from "./http";

export const enterpriseClient = {
  // Tenants
  getTenants: () => request<{ id: string }>("/tenants"),
  cloneTenant: (id: string, target?: string) =>
    request<{ id: string }>(`/tenants/${id}/clone`, { method: "POST", body: JSON.stringify({ target }) }),
  exportTenant: (id: string, format?: string) =>
    request<{ id: string }>(`/tenants/${id}/export`, { method: "POST", body: JSON.stringify({ format }) }),

  // Cache
  flushCache: (opts?: { tenant?: string; prefix?: string; all?: boolean }) =>
    request<{ id: string }>("/cache/flush", { method: "POST", body: JSON.stringify(opts ?? {}) }),
  getCacheStats: () => request<{ id: string }>("/cache/stats"),

  // Webhooks & Features
  testWebhook: (eventType: string, url?: string) =>
    request<{ id: string }>("/webhooks/test", { method: "POST", body: JSON.stringify({ eventType, url }) }),
  toggleFeature: (feature: string, opts?: { tenant?: string; enable?: boolean; disable?: boolean }) =>
    request<{ id: string }>("/features/toggle", { method: "POST", body: JSON.stringify({ feature, ...opts }) }),

  // Security
  licenseCheck: () => request<{ id: string }>("/security/license-check", { method: "POST" }),
  secretScan: () => request<{ id: string }>("/security/secret-scan", { method: "POST" }),
  corsCheck: (url?: string) =>
    request<{ id: string }>("/security/cors-check", { method: "POST", body: JSON.stringify({ url }) }),
  permissionsAudit: (module?: string) =>
    request<{ id: string }>("/security/permissions-audit", { method: "POST", body: JSON.stringify({ module }) }),

  // Packages
  addPackage: (target: string, packages: string[], options?: { dev?: boolean; module?: string; layer?: string }) =>
    request<{ id: string }>("/packages/add", { method: "POST", body: JSON.stringify({ target, packages, ...options }) }),
  removePackage: (target: string, packages: string[], module?: string) =>
    request<{ id: string }>("/packages/remove", { method: "POST", body: JSON.stringify({ target, packages, module }) }),
  outdatedPackages: (target?: string) =>
    request<{ id: string }>(`/packages/outdated${target ? `?target=${target}` : ""}`),
  packageDeps: (target?: string, module?: string, tree?: boolean) =>
    request<{ id: string }>(`/packages/deps?${target ? `target=${target}` : ""}${module ? `&module=${module}` : ""}${tree ? "&tree=true" : ""}`),

  // Environment
  writeEnvKey: (file: string, key: string, value: string) =>
    request<{ success: boolean }>("/config/env/write", { method: "POST", body: JSON.stringify({ file, key, value }) }),
  deleteEnvKey: (file: string, key: string) =>
    request<{ success: boolean }>("/config/env/delete", { method: "POST", body: JSON.stringify({ file, key }) }),
  generateEnvFromAppsettings: (options?: { environment?: string; essential?: boolean; stack?: string }) =>
    request<{ success: boolean; path: string; keyCount: number; generated?: Array<{ env: string; output: string; keyCount: number }> }>("/config/env/generate", { method: "POST", body: JSON.stringify(options ?? {}) }),
  validateEnv: () => request<{ id: string }>("/config/env/validate", { method: "POST" }),
  initEnv: (force?: boolean) =>
    request<{ id: string }>("/config/env/init", { method: "POST", body: JSON.stringify({ force }) }),
  generateSecrets: (options?: { apply?: boolean; env?: boolean }) =>
    request<{ id: string }>("/config/secrets/generate", { method: "POST", body: JSON.stringify(options ?? {}) }),

  // Localization
  validateLocales: (options?: {
    fix?: boolean; docs?: boolean; module?: string;
    deep?: boolean; unused?: boolean; missing?: boolean; report?: boolean; dryRun?: boolean;
  }) =>
    request<{ id: string }>("/actions/validate-locales", { method: "POST", body: JSON.stringify(options ?? {}) }),
  addLocale: (lang: string, options?: { docs?: boolean; dryRun?: boolean }) =>
    request<{ id: string }>("/locale/add", { method: "POST", body: JSON.stringify({ lang, ...options }) }),
  syncLocales: (options?: { module?: string; docs?: boolean; dryRun?: boolean }) =>
    request<{ id: string }>("/locale/sync", { method: "POST", body: JSON.stringify(options ?? {}) }),
  localeStats: (module?: string) =>
    request<{ id: string }>(`/locale/stats${module ? `?module=${module}` : ""}`),
  localeFixUndefined: (options?: { module?: string; dryRun?: boolean }) =>
    request<{ id: string }>("/locale/fix-undefined", { method: "POST", body: JSON.stringify(options ?? {}) }),
  localeExport: (options?: { module?: string; output?: string }) =>
    request<{ id: string }>("/locale/export", { method: "POST", body: JSON.stringify(options ?? {}) }),

  // Cryptography & Key Management
  getCryptoStatus: () =>
    request<{
      platform: {
        activeKeyId: number;
        algorithm: string;
        wireFormat: string;
        keyring: Array<{ id: number; status: "Active" | "Retained" | "Revoked"; createdUtc: string; materialMasked: string }>;
        filePath: string;
        envLabel: string;
      };
      tenant: string | null;
      dbStats: {
        connected: boolean;
        provider: string;
        recordCount: number;
        error: string | null;
      };
    }>("/crypto/status"),
};
