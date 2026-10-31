// ─── Modules Client ──────────────────────────────────────────────
import type { BlueprintV1 } from "@scripe/codegen";
import { request } from "./http";
import type { ModuleInfo, FrontendModuleEntry, PermissionDef, EndpointInfo, FeatureDef } from "./types";

export const modulesClient = {
  getModules: () => request<ModuleInfo[]>("/modules"),
  createModule: (name: string, options?: {
    backendOnly?: boolean; frontendOnly?: boolean; withNoEntity?: boolean; withWebhooks?: boolean;
    entity?: string; dryRun?: boolean; noCache?: boolean; noCleanerBgService?: boolean; noCustomFields?: boolean;
    workspaceType?: string; contextScope?: string; featureFlag?: string; colorHue?: number | string;
    homeRoute?: string; platformHomeRoute?: string; requiredPermission?: string;
    blueprint?: BlueprintV1;
    entities?: {
      name: string; properties: string; paradigm?: "ddd" | "standard";
      options?: Record<string, boolean>;
      stateMachine?: { field: string; transitions: { action: string; from: string[]; to: string }[] };
    }[];
  }) =>
    request<{ id: string }>("/modules/create", {
      method: "POST",
      body: JSON.stringify({ name, ...options }),
    }),
  deleteModule: (name: string) =>
    request<{ id: string }>(`/modules/${name}`, { method: "DELETE" }),
  addFeature: (moduleName: string, entity: string, properties: string, options?: {
    backendOnly?: boolean; frontendOnly?: boolean; noController?: boolean;
    noCache?: boolean; noCleanerBgService?: boolean; noCustomFields?: boolean; withWebhooks?: boolean; dryRun?: boolean;
    requiresTenantContext?: boolean; requiresPlatformContext?: boolean; featureFlag?: string;
    paradigm?: "ddd" | "standard";
    stateMachine?: string | { field: string; transitions: { action: string; from: string[]; to: string }[] };
    blueprint?: BlueprintV1;
  }) =>
    request<{ id: string }>(`/modules/${moduleName}/add-feature`, {
      method: "POST",
      body: JSON.stringify({ entity, properties, ...options }),
    }),
  removeFeature: (moduleName: string, entity: string) =>
    request<{ id: string }>(`/modules/${moduleName}/features/${entity}`, { method: "DELETE" }),
  addBgService: (moduleName: string) =>
    request<{ id: string }>(`/modules/${moduleName}/add-bg-service`, { method: "POST" }),
  removeBgService: (moduleName: string) =>
    request<{ id: string }>(`/modules/${moduleName}/bg-service`, { method: "DELETE" }),

  // Frontend module mapping
  getFrontendModules: () => request<FrontendModuleEntry[]>("/frontend-modules"),
  getFrontendMapping: (backendModule: string) =>
    request<{ backendModule: string; frontendModules: string[] }>(`/modules/${backendModule}/frontend-mapping`),
  addFrontendMapping: (backendModule: string, frontendModule: string) =>
    request<{ success: boolean; frontendModules: string[]; previousOwner: string | null }>(`/modules/${backendModule}/frontend-mapping`, {
      method: "PUT",
      body: JSON.stringify({ frontendModule, action: "add" }),
    }),
  removeFrontendMapping: (backendModule: string, frontendModule: string) =>
    request<{ success: boolean; frontendModules: string[] }>(`/modules/${backendModule}/frontend-mapping`, {
      method: "PUT",
      body: JSON.stringify({ frontendModule, action: "remove" }),
    }),
  clearFrontendMappings: (backendModule: string) =>
    request<{ success: boolean }>(`/modules/${backendModule}/frontend-mapping`, {
      method: "PUT",
      body: JSON.stringify({ action: "clear" }),
    }),

  // Solution-level
  getPermissions: () => request<PermissionDef[]>("/permissions"),
  getFeatures: () => request<FeatureDef[]>("/features"),
  getEndpoints: (force?: boolean) => request<EndpointInfo[]>(`/endpoints${force ? "?force=true" : ""}`),
};
