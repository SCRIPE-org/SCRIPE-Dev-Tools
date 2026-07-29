// ─── SCRIPE Studio Engine — Types ──────────────────────────────────
// Shared TypeScript types for the engine

export interface CommandExecution {
  id?: number;
  command: string;
  args?: string[];
  status: "running" | "success" | "failed";
  exitCode?: number;
  durationMs?: number;
  output?: string;
  startedAt: string;
  finishedAt?: string;
  module?: string;
}

export interface Activity {
  id?: number;
  type: "build" | "seed" | "migrate" | "docker" | "module" | "feature" | "quality" | "package" | "general";
  title: string;
  detail?: string;
  status: "success" | "failed" | "warning" | "info";
  createdAt?: string;
}

export interface HealthSnapshot {
  id?: number;
  score: number;
  details: Record<string, number>;
  capturedAt?: string;
}

export interface ServiceStatus {
  name: string;
  status: "running" | "stopped" | "error" | "building";
  port?: number;
  pid?: number;
  uptime?: number;
  memory?: number;
}

export interface DockerContainer {
  id: string;
  name: string;
  image: string;
  status: "running" | "stopped" | "restarting" | "exited";
  ports: string[];
  cpuPercent?: number;
  memoryMb?: number;
  uptime?: string;
}

export interface MigrationInfo {
  module: string;
  name: string;
  applied: boolean;
  appliedAt?: string;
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
  frontendDetailsMap?: Record<string, FrontendModuleDetail>;  // Per-module details for UI filtering
}

// WebSocket event types
export interface ServerToClientEvents {
  "logs:backend": (line: string) => void;
  "logs:frontend": (line: string) => void;
  "logs:docker": (data: { container: string; line: string }) => void;
  "build:output": (line: string) => void;
  "command:output": (data: { id: string; line: string; done?: boolean; exitCode?: number }) => void;
  "status:services": (services: ServiceStatus[]) => void;
  "status:docker": (containers: DockerContainer[]) => void;
  "file:changed": (data: { path: string; type: "add" | "change" | "unlink" }) => void;
  "terminal:output": (data: { id: string; data: string }) => void;
  "activity:new": (activity: Activity) => void;
}

export interface ClientToServerEvents {
  "command:execute": (data: { command: string; args?: string[] }, callback: (result: { id?: string; error?: string }) => void) => void;
  "terminal:input": (data: { id: string; data: string }) => void;
  "terminal:create": (callback: (id: string) => void) => void;
  "terminal:destroy": (data: { id: string }) => void;
}
