// ─── Essential Catalog Sync Client ───────────────────────────────
import { request } from "./http";

export interface CatalogDriftEntry {
  key: string;
  status: string;
  details: string;
  oldKey?: string;
}

export interface CatalogDomainDiff {
  domain: string;
  codeCount: number;
  dbActiveCount: number;
  missingCount: number;
  modifiedCount: number;
  renamedCount: number;
  orphanedCount: number;
  missing: CatalogDriftEntry[];
  modified: CatalogDriftEntry[];
  renamed: CatalogDriftEntry[];
  orphaned: CatalogDriftEntry[];
}

export interface CatalogScripeInternalHealth {
  tenantExists: boolean;
  isInternalKind: boolean;
  hasInternalEditionName: boolean;
  hasUnlimitedSettings: boolean;
  hasSuperAdminRole: boolean;
  internalRolePermissionCount: number;
  internalTenantPermissionCount: number;
  expectedEligiblePermissionCount: number;
  hasActiveLifetimeInternalSubscription: boolean;
  systemSuperAdminPermissionCount: number;
  expectedSystemSuperAdminPermissionCount: number;
  issues: string[];
}

export interface CatalogDiffReport {
  generatedAtUtc: string;
  environment: string;
  hasDrift: boolean;
  totalChanges: number;
  domains: CatalogDomainDiff[];
  scripeInternalHealth: CatalogScripeInternalHealth;
}

export interface CatalogSyncReport {
  executedAtUtc: string;
  environment: string;
  applied: boolean;
  dryRun: boolean;
  pruneOrphans?: boolean;
  before: CatalogDiffReport;
  after: CatalogDiffReport;
}

export const catalogClient = {
  catalogDiscover: () => request<any>("/catalog/discover"),
  catalogDiff: (env?: string) =>
    request<CatalogDiffReport>(`/catalog/diff${env ? `?env=${encodeURIComponent(env)}` : ""}`),
  catalogSync: (opts: { env?: string; dryRun?: boolean; pruneOrphans?: boolean; confirm?: string }) =>
    request<CatalogSyncReport>("/catalog/sync", {
      method: "POST",
      body: JSON.stringify(opts),
    }),
};
