// ─── Generators Client ───────────────────────────────────────────
import type { BlueprintV1, Diagnostic, RenderedFile } from "@scripe/codegen";
import { request } from "./http";

export interface CatalogField { name: string; label: string; kind: "identifier" | "text" | "textarea" | "select" | "boolean"; required?: boolean; placeholder?: string; options?: string[] }
export interface CatalogEntry {
  id: string; command: string; title: string; description: string;
  group: "Backend" | "Frontend" | "Quality" | "Scaffold";
  fields: CatalogField[];
  preview: "files" | "dry-run";
}
export type GeneratorPreview =
  | { mode: "files"; files: { path: string; content: string }[]; error?: string }
  | { mode: "dry-run"; output: string; ok: boolean };

export interface CodegenPreviewResponse {
  valid?: boolean;
  files: (RenderedFile & {
    diff?: string;
    beforeContent?: string;
    status: "NEW" | "MODIFIED" | "UNCHANGED" | "DELETED";
  })[];
  diagnostics: Diagnostic[];
  erdMermaid: string;
  summary?: {
    new: number;
    modified: number;
    deleted: number;
    unchanged: number;
    totalChanges: number;
  };
  wiringIntents?: Array<{ targetFile: string; action: string; preview: string }>;
}

export interface CodegenApplyResponse {
  success?: boolean;
  id: string;
  blueprintPath: string;
  filesWritten?: string[];
  filesModified?: string[];
  appliedFiles: string[];
  diagnostics: Diagnostic[];
  message: string;
}

export const generatorsClient = {
  getCatalog: () => request<CatalogEntry[]>("/generators/catalog"),
  previewGenerator: (id: string, args: Record<string, unknown>) =>
    request<GeneratorPreview>("/generators/preview", { method: "POST", body: JSON.stringify({ id, args }) }),
  runGenerator: (id: string, args: Record<string, unknown>, dryRun = false) =>
    request<{ id: string }>("/generators/run", { method: "POST", body: JSON.stringify({ id, args, dryRun }) }),

  // Codegen Blueprint API (/api/codegen/*)
  previewBlueprint: (blueprint: BlueprintV1, targetEntity?: string, baseline?: BlueprintV1 | null) =>
    request<CodegenPreviewResponse>("/codegen/preview", {
      method: "POST",
      body: JSON.stringify({
        blueprint,
        targetEntity,
        baseline: baseline ?? undefined,
        baselineBlueprint: baseline ?? undefined,
        scope: targetEntity ? { kind: "feature", entity: targetEntity } : { kind: "module" },
      }),
    }),
  applyBlueprint: (blueprint: BlueprintV1, dryRun = false, targetEntity?: string) =>
    request<CodegenApplyResponse>("/codegen/apply", {
      method: "POST",
      body: JSON.stringify({
        blueprint,
        dryRun,
        targetEntity,
        scope: targetEntity ? { kind: "feature", entity: targetEntity } : { kind: "module" },
      }),
    }),
  getBlueprints: () =>
    request<{ modules: Record<string, BlueprintV1>; blueprints?: BlueprintV1[] }>("/codegen/blueprints"),
  getBlueprint: (module: string) =>
    request<{ blueprint: BlueprintV1; layout?: unknown }>(`/codegen/blueprints/${encodeURIComponent(module)}`),
  getEntity: (module: string, entity: string) =>
    request<{
      module: string;
      entity: { name: string; paradigm?: string; properties: any[] };
      properties: any[];
      sourceCode: string;
      configurationCode: string;
    }>(`/codegen/entities/${encodeURIComponent(module)}/${encodeURIComponent(entity)}`),

  generateEvent: (module: string, name: string, properties?: string) =>
    request<{ id: string }>("/generators/event", { method: "POST", body: JSON.stringify({ module, name, properties }) }),
  generateSpec: (module: string, entity: string, filter?: string) =>
    request<{ id: string }>("/generators/spec", { method: "POST", body: JSON.stringify({ module, entity, filter }) }),
  generateValidator: (module: string, command: string, properties?: string) =>
    request<{ id: string }>("/generators/validator", { method: "POST", body: JSON.stringify({ module, command, properties }) }),
  generateEnum: (module: string, name: string, values: string) =>
    request<{ id: string }>("/generators/enum", { method: "POST", body: JSON.stringify({ module, name, values }) }),
  generateMiddleware: (name: string, wire?: boolean) =>
    request<{ id: string }>("/generators/middleware", { method: "POST", body: JSON.stringify({ name, wire }) }),
  generateHook: (module: string, name: string) =>
    request<{ id: string }>("/generators/hook", { method: "POST", body: JSON.stringify({ module, name }) }),
  generateComponent: (module: string, name: string, type?: string) =>
    request<{ id: string }>("/generators/component", { method: "POST", body: JSON.stringify({ module, name, type }) }),
  generatePage: (route: string, permission?: string) =>
    request<{ id: string }>("/generators/page", { method: "POST", body: JSON.stringify({ route, permission }) }),

  // Extended generators
  generateDto: (module: string, entity: string, opts?: { properties?: string; dryRun?: boolean }) =>
    request<{ id: string }>("/generators/dto", { method: "POST", body: JSON.stringify({ module, entity, ...opts }) }),
  generateMapper: (module: string, entity: string, opts?: { dryRun?: boolean }) =>
    request<{ id: string }>("/generators/mapper", { method: "POST", body: JSON.stringify({ module, entity, ...opts }) }),
  generateRepository: (module: string, entity: string, opts?: { dryRun?: boolean }) =>
    request<{ id: string }>("/generators/repository", { method: "POST", body: JSON.stringify({ module, entity, ...opts }) }),
  generateService: (module: string, name: string, opts?: { dryRun?: boolean }) =>
    request<{ id: string }>("/generators/service", { method: "POST", body: JSON.stringify({ module, name, ...opts }) }),
  generateSeeder: (module: string, name: string, opts?: { dryRun?: boolean }) =>
    request<{ id: string }>("/generators/seeder", { method: "POST", body: JSON.stringify({ module, name, ...opts }) }),
  generateTest: (module: string, entity: string, opts?: { type?: string; dryRun?: boolean }) =>
    request<{ id: string }>("/generators/test", { method: "POST", body: JSON.stringify({ module, entity, name: entity, ...opts }) }),
  generateController: (module: string, entity: string, opts?: { dryRun?: boolean }) =>
    request<{ id: string }>("/generators/controller", { method: "POST", body: JSON.stringify({ module, entity, name: entity, ...opts }) }),
  generateJob: (module: string, name: string, opts?: { schedule?: string; dryRun?: boolean }) =>
    request<{ id: string }>("/generators/job", { method: "POST", body: JSON.stringify({ module, name, ...opts }) }),
  generateIntegrationTest: (module: string, opts?: { dryRun?: boolean }) =>
    request<{ id: string }>("/generators/integration-test", { method: "POST", body: JSON.stringify({ module, ...opts }) }),
  fullScaffold: (module: string, entity: string, opts?: { properties?: string; dryRun?: boolean }) =>
    request<{ id: string }>("/generators/full-scaffold", { method: "POST", body: JSON.stringify({ module, entity, ...opts }) }),
};

