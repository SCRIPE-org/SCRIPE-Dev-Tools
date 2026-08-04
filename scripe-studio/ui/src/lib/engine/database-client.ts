// ─── Database Client ─────────────────────────────────────────────
import { request } from "./http";

export const databaseClient = {
  addMigration: (name: string, module: string, provider?: string, env?: string) =>
    request<{ id: string }>("/database/add-migration", { method: "POST", body: JSON.stringify({ name, module, provider, env }) }),
  updateDatabase: (module?: string, all?: boolean, provider?: string, env?: string) =>
    request<{ id: string }>("/database/update", { method: "POST", body: JSON.stringify({ module, all, provider, env }) }),
  removeMigration: (module: string, provider?: string, env?: string) =>
    request<{ id: string }>("/database/remove-migration", { method: "POST", body: JSON.stringify({ module, provider, env }) }),
  databaseStatus: (module?: string, all?: boolean, env?: string) =>
    request<{ id: string }>(`/database/status?${all ? "all=true" : ""}${module ? `&module=${module}` : ""}${env ? `&env=${env}` : ""}`),
  databaseBackup: (options?: { module?: string; all?: boolean; output?: string; env?: string }) =>
    request<{ id: string }>("/database/backup", { method: "POST", body: JSON.stringify(options ?? {}) }),
  // `confirm` must exactly match `module` -- the engine rejects the reset
  // otherwise. This is what actually proves a user confirmed the action;
  // it must be the value typed into the confirmation dialog, not assumed.
  databaseReset: (module: string, confirm: string, env?: string) =>
    request<{ id: string }>("/database/reset", { method: "POST", body: JSON.stringify({ module, confirm, env }) }),

  // Extended
  dbCompare: (source: string, target: string, module?: string) =>
    request<{ id: string }>("/database/compare", { method: "POST", body: JSON.stringify({ source, target, module }) }),
  dbSnapshot: (module?: string) =>
    request<{ id: string }>("/database/snapshot", { method: "POST", body: JSON.stringify({ module }) }),
  dbHistory: (module?: string) =>
    request<{ id: string }>(`/database/history${module ? `?module=${module}` : ""}`),
  dbGenerateSeed: (module: string, entity: string, dryRun?: boolean) =>
    request<{ id: string }>("/database/generate-seed", { method: "POST", body: JSON.stringify({ module, entity, dryRun }) }),
  dbAnonymize: (opts?: { module?: string; dryRun?: boolean }) =>
    request<{ id: string }>("/database/anonymize", { method: "POST", body: JSON.stringify(opts ?? {}) }),
  dbExport: (opts?: { module?: string; format?: string; env?: string }) =>
    request<{ id: string }>("/database/export", { method: "POST", body: JSON.stringify(opts ?? {}) }),
  dbImport: (file: string, module?: string) =>
    request<{ id: string }>("/database/import", { method: "POST", body: JSON.stringify({ file, module }) }),
};
