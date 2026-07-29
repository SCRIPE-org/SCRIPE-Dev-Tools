// ─── Engine Client Barrel ────────────────────────────────────────
// Re-exports all types and domain client modules.

// Types
export type {
  ScripeConfig, FrontendModuleDetail, ModuleInfo, FrontendModuleEntry,
  ActivityItem, CommandRecord, RunningCommand, EndpointInfo, PermissionDef,
  HealthScore, EnvEntry, EnvFileInfo, EnvConfig, CommandOutput,
  ArchViolation, ArchFeatureScore, ArchModuleScore, ArchCheckReport,
  ArchHistoryEntry, ArchHistoryResponse,
} from "./types";

// HTTP core
export { getEnginePort, request, rawFetch } from "./http";

// Domain clients
export { configClient } from "./config-client";
export { commandsClient } from "./commands-client";
export { modulesClient } from "./modules-client";
export { actionsClient } from "./actions-client";
export { databaseClient } from "./database-client";
export { generatorsClient } from "./generators-client";
export { diagnosticsClient } from "./diagnostics-client";
export { enterpriseClient } from "./enterprise-client";
export { docsClient } from "./docs-client";
