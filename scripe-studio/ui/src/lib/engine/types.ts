// ─── Engine API Types ─────────────────────────────────────────────
// All shared types used across domain-specific engine clients.

export interface ScripeConfig {
  backendPort: number | null;
  backendFramework: string;
  architectureMode: string | null;
  frontendPort: number | null;
  databaseProvider: string | null;
  databaseMode: string | null;
  databaseModules: Array<{
    name: string;
    provider: string;
    hasConnectionString: boolean;
    schema: string | null;
  }>;
  backgroundJobsProvider: string | null;
  cacheMode: string | null;
  eventBusProvider: string | null;
  blobStorageProvider: string | null;
  distributedLockProvider: string | null;
  configSource: string | null;
  configFound: boolean;
}

export interface FrontendModuleDetail {
  pages: string[];
  components: string[];
  hooks: string[];
  views: string[];
  services: string[];
}

export interface ModuleInfo {
  name: string;
  hasBackend: boolean;
  hasFrontend: boolean;
  entityCount: number;
  entities: string[];
  migrationCount: number;
  pendingMigrations: number;
  frontend?: FrontendModuleDetail;
  frontendModuleNames?: string[];
  frontendDetailsMap?: Record<string, FrontendModuleDetail>;
}

export interface FrontendModuleEntry {
  name: string;
  path: string;
  subModuleCount: number;
  hasIndex: boolean;
  hasDi: boolean;
  mappedTo: string | null;
}

export interface ActivityItem {
  id?: number;
  type: string;
  title: string;
  detail?: string;
  status: "success" | "failed" | "warning" | "info";
  created_at?: string;
  createdAt?: string;
}

export interface CommandRecord {
  id: number;
  command: string;
  args?: string[];
  status: "running" | "success" | "failed";
  exit_code?: number;
  duration_ms?: number;
  output?: string;
  started_at: string;
  finished_at?: string;
  module?: string;
}

export interface RunningCommand {
  id: string;
  command: string;
  startedAt: number;
  outputLength: number;
}

export interface EndpointInfo {
  method: string;
  route: string;
  controller: string;
  permission?: string;
  summary?: string;
  parameters?: Array<{
    name: string;
    in: "query" | "header" | "path" | "body";
    required: boolean;
    type: string;
    description?: string;
  }>;
  requestBodySchema?: any;
  responseSchema?: any;
  responses?: Array<{
    status: string;
    description?: string;
    schema?: any;
  }>;
}

export interface FeatureDef {
  key: string;
  nameEn: string;
  nameAr: string;
  descriptionEn?: string;
  descriptionAr?: string;
  valueType: string;
  defaultValue: string;
  category?: string;
  sortOrder: number;
}

export interface PermissionDef {
  resource: string;
  action: string;
  key: string;
  category?: string;
  nameEn?: string;
}

export interface HealthScore {
  score: number;
  details: Record<string, number>;
  externalServices?: { backend: boolean; frontend: boolean; docker: boolean; };
}

export interface EnvEntry {
  key: string;
  value: string;
  masked: boolean;
}

export interface EnvFileInfo {
  path: string;
  entries: EnvEntry[];
}

export interface EnvConfig {
  frontend_env?: EnvFileInfo;
  frontend_env_local?: EnvFileInfo;
  frontend_env_dev?: EnvFileInfo;
  frontend_env_prod?: EnvFileInfo;
  frontend_env_example?: EnvFileInfo;
  backend_env?: EnvFileInfo;
  backend_env_local?: EnvFileInfo;
  backend_env_dev?: EnvFileInfo;
  backend_env_prod?: EnvFileInfo;
  backend_env_example?: EnvFileInfo;
  backend_appsettings?: EnvFileInfo;
  backend_appsettings_dev?: EnvFileInfo;
  backend_appsettings_prod?: EnvFileInfo;
  backend_appsettings_local?: EnvFileInfo;
  backend_appsettings_example?: EnvFileInfo;
  backend_appsettings_oracle_example?: EnvFileInfo;
  backend_appsettings_postgresql_example?: EnvFileInfo;
}

export interface CommandOutput {
  id: string;
  command: string;
  lines: string[];
}

// ── Architecture Compliance Auditor Types ─────────────────────────
export interface ArchViolation {
  id: string;
  severity: "critical" | "warning" | "info";
  module: string;
  feature?: string;
  rule: string;
  message: string;
  file?: string;
  line?: number;
  expected?: string;
  actual?: string;
  fix?: string;
}

export interface ArchFeatureScore {
  feature: string;
  score: number;
  criticalCount: number;
  warningCount: number;
  infoCount: number;
  violations: ArchViolation[];
}

export interface ArchModuleScore {
  module: string;
  target: "frontend" | "backend";
  score: number;
  criticalCount: number;
  warningCount: number;
  infoCount: number;
  featureScores: ArchFeatureScore[];
}

export interface ArchCheckReport {
  timestamp: string;
  duration_ms: number;
  options: {
    target: string;
    depth: string;
    modules?: string[];
    exclude?: string[];
    features?: string[];
    rules?: string[];
  };
  overallScore: number;
  frontendScore: number | null;
  backendScore: number | null;
  totalViolations: number;
  bySeverity: { critical: number; warning: number; info: number };
  modules: ArchModuleScore[];
  violations: ArchViolation[];
}

export interface ArchHistoryEntry {
  timestamp: string;
  duration_ms: number;
  target: string;
  depth: string;
  overallScore: number;
  frontendScore: number | null;
  backendScore: number | null;
  totalViolations: number;
  bySeverity: { critical: number; warning: number; info: number };
  modules: {
    module: string;
    target: "frontend" | "backend";
    score: number;
    criticalCount: number;
    warningCount: number;
    infoCount: number;
  }[];
}

export interface ArchHistoryResponse {
  entries: ArchHistoryEntry[];
  delta: {
    overall: number;
    modules: { module: string; target: string; delta: number }[];
  } | null;
}
