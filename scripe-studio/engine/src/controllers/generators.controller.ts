// ─── Generators Controller ────────────────────────────────────────
// All code generation endpoints.

import type { Request, Response } from "express";
import type { IController, ControllerContext } from "../interfaces/index.js";
import { executeCommand } from "../services/cli-executor.js";
import { sanitizeArg, sanitizeProperties, sanitizeEnumValues, validateIdentifier, validateTarget } from "../utils/sanitize.js";
import { dryRunListing, fetchCatalog, previewFiles } from "../services/gen-preview.js";

interface CatalogField { name: string; kind: string; required?: boolean; options?: string[] }
interface CatalogEntry { id: string; command: string; fields: CatalogField[]; preview: "files" | "dry-run" }

/** Positional CLI arguments, in catalog order; everything else maps to an option. */
const POSITIONAL = new Set(["name", "module", "entity", "command", "component", "route", "values"]);
const OPTION_FLAG: Record<string, string> = {
  properties: "-p", filter: "--filter", type: "--type", schedule: "--schedule", spec: "--spec", permission: "--permission",
};

/** Build `scripe <command> ...` from a catalog entry + user values (all values sanitized). */
export function buildCatalogArgs(entry: CatalogEntry, values: Record<string, unknown>): string[] {
  const args = [entry.command];
  for (const f of entry.fields) {
    const raw = values[f.name];
    const empty = raw === undefined || raw === null || raw === "" || raw === false;
    if (f.required && empty) throw new Error(`Missing required field '${f.name}'`);
    if (empty) continue;
    if (f.kind === "boolean") { args.push(`--${f.name}`); continue; }
    const text = String(raw);
    if (POSITIONAL.has(f.name)) {
      const safe = ["module", "entity", "name", "command", "component"].includes(f.name)
        ? validateIdentifier(text, f.name)
        : f.name === "values" ? `"${sanitizeEnumValues(text)}"` : sanitizeArg(text, f.name);
      args.push(safe);
    } else if (f.name === "properties") {
      args.push("-p", `"${sanitizeProperties(text)}"`);
    } else if (f.options) {
      args.push(OPTION_FLAG[f.name] ?? `--${f.name}`, validateTarget(text, f.options, f.name));
    } else {
      args.push(OPTION_FLAG[f.name] ?? `--${f.name}`, `"${sanitizeArg(text, f.name)}"`);
    }
  }
  return args;
}

export class GeneratorsController implements IController {
  readonly name = "Generators";

  register({ router, io, scripeRoot }: ControllerContext): void {
    const gen = (route: string, buildArgs: (body: any) => string[]) => {
      router.post(`/generators/${route}`, (req: Request, res: Response) => {
        try {
          const args = buildArgs(req.body);
          const id = executeCommand("scripe", args, io, { cwd: scripeRoot, module: req.body.module });
          res.json({ id });
        } catch (err: any) { res.status(400).json({ error: err.message }); }
      });
    };

    // ── Catalog-driven endpoints (26 generators, live preview) ──
    let catalogCache: CatalogEntry[] | null = null;
    const catalog = (): CatalogEntry[] => (catalogCache ??= fetchCatalog(scripeRoot) as CatalogEntry[]);

    router.get("/generators/catalog", (_req: Request, res: Response) => {
      try { res.json(catalog()); } catch (err: any) { res.status(500).json({ error: err.message }); }
    });

    router.post("/generators/preview", (req: Request, res: Response) => {
      try {
        const { id, args = {} } = req.body ?? {};
        const entry = catalog().find((g) => g.id === id);
        if (!entry) { res.status(404).json({ error: `Unknown generator '${String(id)}'` }); return; }
        const cliArgs = buildCatalogArgs(entry, args); // validates + sanitizes
        if (entry.preview === "files") {
          const clean: Record<string, unknown> = {};
          for (const f of entry.fields) if (args[f.name] !== undefined) clean[f.name] = args[f.name];
          res.json({ mode: "files", ...previewFiles(entry.id, clean, scripeRoot) });
        } else {
          res.json({ mode: "dry-run", ...dryRunListing(cliArgs, scripeRoot) });
        }
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });

    router.post("/generators/run", (req: Request, res: Response) => {
      try {
        const { id, args = {}, dryRun } = req.body ?? {};
        const entry = catalog().find((g) => g.id === id);
        if (!entry) { res.status(404).json({ error: `Unknown generator '${String(id)}'` }); return; }
        const cliArgs = buildCatalogArgs(entry, args);
        if (dryRun) cliArgs.push("--dry-run");
        const cmdId = executeCommand("scripe", cliArgs, io, { cwd: scripeRoot, module: typeof args.module === "string" ? args.module : undefined });
        res.json({ id: cmdId });
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });

    gen("event", (b) => {
      const a = ["new-event", validateIdentifier(b.module, "module"), sanitizeArg(b.name, "event name")];
      if (b.properties) a.push("-p", `"${sanitizeProperties(b.properties)}"`);
      return a;
    });
    gen("spec", (b) => {
      const a = ["new-spec", validateIdentifier(b.module, "module"), sanitizeArg(b.entity, "entity")];
      if (b.filter) a.push("--filter", `"${sanitizeArg(b.filter, "filter")}"`);
      return a;
    });
    gen("validator", (b) => {
      const a = ["new-validator", validateIdentifier(b.module, "module"), sanitizeArg(b.command, "command")];
      if (b.properties) a.push("-p", `"${sanitizeProperties(b.properties)}"`);
      return a;
    });
    gen("enum", (b) => ["new-enum", validateIdentifier(b.module, "module"), sanitizeArg(b.name, "enum name"), `"${sanitizeEnumValues(b.values)}"`]);
    gen("middleware", (b) => {
      const a = ["new-middleware", sanitizeArg(b.name, "middleware name")];
      if (b.wire) a.push("--wire");
      return a;
    });
    gen("hook", (b) => ["new-hook", validateIdentifier(b.module, "module"), sanitizeArg(b.name, "hook name")]);
    gen("component", (b) => {
      const a = ["new-component", validateIdentifier(b.module, "module"), sanitizeArg(b.name, "component name")];
      if (b.type) a.push("--type", validateTarget(b.type, ["ui", "view", "form", "card", "list", "dialog"], "component type"));
      return a;
    });
    gen("page", (b) => {
      const a = ["new-page", sanitizeArg(b.route, "route")];
      if (b.permission) a.push("--permission", `"${sanitizeArg(b.permission, "permission")}"`);
      return a;
    });
    gen("integration-test", (b) => {
      const a = ["new-integration-test", sanitizeArg(b.module, "module")];
      if (b.dryRun) a.push("--dry-run");
      return a;
    });
    gen("full-scaffold", (b) => {
      const a = ["scaffold", "full", sanitizeArg(b.module, "module"), sanitizeArg(b.entity, "entity")];
      if (b.properties) a.push("-p", `"${sanitizeProperties(b.properties)}"`);
      if (b.dryRun) a.push("--dry-run");
      return a;
    });
    gen("dto", (b) => {
      const a = ["new-dto", sanitizeArg(b.module, "module"), sanitizeArg(b.entity, "entity")];
      if (b.properties) a.push("-p", `"${sanitizeProperties(b.properties)}"`);
      if (b.dryRun) a.push("--dry-run");
      return a;
    });
    gen("mapper", (b) => {
      const a = ["new-mapper", sanitizeArg(b.module, "module"), sanitizeArg(b.entity, "entity")];
      if (b.dryRun) a.push("--dry-run");
      return a;
    });
    gen("repository", (b) => {
      const a = ["new-repository", sanitizeArg(b.module, "module"), sanitizeArg(b.entity, "entity")];
      if (b.dryRun) a.push("--dry-run");
      return a;
    });
    gen("service", (b) => {
      const a = ["new-service", sanitizeArg(b.module, "module"), sanitizeArg(b.name, "name")];
      if (b.dryRun) a.push("--dry-run");
      return a;
    });
    gen("seeder", (b) => {
      const a = ["new-seeder", sanitizeArg(b.module, "module"), sanitizeArg(b.name, "name")];
      if (b.dryRun) a.push("--dry-run");
      return a;
    });
    gen("test", (b) => {
      const a = ["new-test", sanitizeArg(b.module, "module"), sanitizeArg(b.name || b.entity, "name")];
      if (b.type) a.push("--type", validateTarget(b.type, ["unit", "integration", "e2e"], "test type"));
      if (b.dryRun) a.push("--dry-run");
      return a;
    });
    gen("controller", (b) => {
      const a = ["new-controller", sanitizeArg(b.module, "module"), sanitizeArg(b.name || b.entity, "name")];
      if (b.dryRun) a.push("--dry-run");
      return a;
    });
    gen("job", (b) => {
      const a = ["new-job", sanitizeArg(b.module, "module"), sanitizeArg(b.name, "name")];
      if (b.schedule) a.push("--schedule", sanitizeArg(b.schedule, "schedule"));
      if (b.dryRun) a.push("--dry-run");
      return a;
    });
  }
}
