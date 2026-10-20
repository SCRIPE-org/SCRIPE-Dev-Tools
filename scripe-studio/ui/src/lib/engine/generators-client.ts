// ─── Generators Client ───────────────────────────────────────────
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

export const generatorsClient = {
  getCatalog: () => request<CatalogEntry[]>("/generators/catalog"),
  previewGenerator: (id: string, args: Record<string, unknown>) =>
    request<GeneratorPreview>("/generators/preview", { method: "POST", body: JSON.stringify({ id, args }) }),
  runGenerator: (id: string, args: Record<string, unknown>, dryRun = false) =>
    request<{ id: string }>("/generators/run", { method: "POST", body: JSON.stringify({ id, args, dryRun }) }),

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
