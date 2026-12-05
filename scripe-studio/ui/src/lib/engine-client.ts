// ─── Engine API Client ────────────────────────────────────────────
// Composition facade — merges domain-specific clients into a single
// `engineApi` object for backward compatibility with 22 consumers.
//
// Internal architecture:
//   engine/types.ts          → shared types
//   engine/http.ts           → request(), rawFetch(), auth token
//   engine/config-client.ts  → health, config, preferences
//   engine/commands-client.ts → execution, history, activity
//   engine/modules-client.ts → module CRUD, frontend mapping
//   engine/actions-client.ts → build, dev, test, quality, devops
//   engine/database-client.ts → migrations, backup, data ops
//   engine/generators-client.ts → 18 code generators
//   engine/diagnostics-client.ts → arch check, intelligence
//   engine/enterprise-client.ts → tenants, cache, security, locale
//   engine/docs-client.ts    → documentation management

// Re-export all types for backward compatibility
export type {
  ScripeConfig, FrontendModuleDetail, ModuleInfo, FrontendModuleEntry,
  ActivityItem, CommandRecord, RunningCommand, EndpointInfo, PermissionDef, FeatureDef,
  HealthScore, EnvEntry, EnvFileInfo, EnvConfig, CommandOutput,
  ArchViolation, ArchFeatureScore, ArchModuleScore, ArchCheckReport,
  ArchHistoryEntry, ArchHistoryResponse,
} from "./engine/types";

export { getEnginePort } from "./engine/http";
export type {
  AstraFlowStatus, AstraFlowCommandSpec, AstraFlowRunRequest, AstraFlowPreview,
  AstraFlowDoctorCheck, AstraFlowBaseline,
} from "./engine/astraflow-client";

import { configClient } from "./engine/config-client";
import { commandsClient } from "./engine/commands-client";
import { modulesClient } from "./engine/modules-client";
import { actionsClient } from "./engine/actions-client";
import { databaseClient } from "./engine/database-client";
import { generatorsClient } from "./engine/generators-client";
import { diagnosticsClient } from "./engine/diagnostics-client";
import { enterpriseClient } from "./engine/enterprise-client";
import { docsClient } from "./engine/docs-client";
import { astraflowClient } from "./engine/astraflow-client";
import { catalogClient } from "./engine/catalog-client";

/**
 * Unified engine API — composed from 9 domain-specific clients.
 * All 22 consumers import from this facade; the internal structure is modular.
 */
export const engineApi = {
  ...configClient,
  ...commandsClient,
  ...modulesClient,
  ...actionsClient,
  ...databaseClient,
  ...generatorsClient,
  ...diagnosticsClient,
  ...enterpriseClient,
  ...docsClient,
  ...astraflowClient,
  ...catalogClient,
};
