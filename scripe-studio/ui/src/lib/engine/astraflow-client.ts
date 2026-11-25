// ─── AstraFlow Client ─────────────────────────────────────────────
import { request } from "./http";

export interface AstraFlowStatus {
  installed: boolean;
  installedVersion: string | null;
  pinnedCliVersion: string | null;
  inSync: boolean | null;
  packages: Record<string, string>;
}

export interface AstraFlowCommandSpec {
  name: "inspect" | "validate" | "report" | "diff" | "graph" | "scan";
  summary: string;
  usage: string;
  kinds: string[];
  outputs: string[];
  flags: string[];
  formats?: string[];
  directions?: string[];
}

export interface AstraFlowRunRequest {
  command: AstraFlowCommandSpec["name"];
  kind?: string;
  path?: string;
  before?: string;
  after?: string;
  output?: string;
  detail?: boolean;
  format?: string;
  direction?: string;
  cluster?: boolean;
}

export interface AstraFlowPreview {
  ok: boolean;
  command: string;
  stdout: string;
  stderr?: string;
  exitCode?: number;
  durationMs: number;
}

export const astraflowClient = {
  astraflowStatus: () => request<AstraFlowStatus>("/astraflow/status"),
  astraflowCommands: () => request<{ commands: AstraFlowCommandSpec[] }>("/astraflow/commands"),
  astraflowInstall: (toolVersion?: string) =>
    request<{ id: string }>("/astraflow/install", { method: "POST", body: JSON.stringify({ toolVersion }) }),
  astraflowUpdate: (toolVersion?: string) =>
    request<{ id: string }>("/astraflow/update", { method: "POST", body: JSON.stringify({ toolVersion }) }),
  astraflowUninstall: () =>
    request<{ id: string }>("/astraflow/uninstall", { method: "POST", body: JSON.stringify({}) }),
  astraflowRun: (req: AstraFlowRunRequest) =>
    request<{ id: string }>("/astraflow/run", { method: "POST", body: JSON.stringify(req) }),
  astraflowPreview: (req: AstraFlowRunRequest) =>
    request<AstraFlowPreview>("/astraflow/preview", { method: "POST", body: JSON.stringify(req) }),
  astraflowDoctor: () => request<{ checks: AstraFlowDoctorCheck[] }>("/astraflow/doctor"),
  astraflowBaselines: () => request<{ baselines: AstraFlowBaseline[] }>("/astraflow/baselines"),
  astraflowBaseline: (name: string, path?: string) =>
    request<{ name: string; file: string; total: number; sections: Record<string, number> }>("/astraflow/baseline", { method: "POST", body: JSON.stringify({ name, path }) }),
  astraflowBaselineContent: (name: string) => request<unknown>(`/astraflow/baselines/${encodeURIComponent(name)}`),
  astraflowCompare: (name: string, path?: string) =>
    request<{ status: string; added: string[]; removed: string[]; baseline: string }>("/astraflow/compare", { method: "POST", body: JSON.stringify({ name, path }) }),
  astraflowExport: (path?: string, out?: string) =>
    request<{ id: string }>("/astraflow/export", { method: "POST", body: JSON.stringify({ path, out }) }),
};

export interface AstraFlowDoctorCheck {
  id: string;
  title: string;
  status: "ok" | "warn" | "fail";
  message: string;
  fix?: string;
}

export interface AstraFlowBaseline {
  name: string;
  file: string;
  createdAt: string;
  items: number;
  sections: Record<string, number>;
}
