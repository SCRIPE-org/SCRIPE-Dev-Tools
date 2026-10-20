// ─── Generators Controller ────────────────────────────────────────
// All code generation endpoints.

import type { Request, Response } from "express";
import type { IController, ControllerContext } from "../interfaces/index.js";
import { executeCommand } from "../services/cli-executor.js";
import { sanitizeArg, sanitizeProperties, sanitizeEnumValues, validateIdentifier, validateTarget } from "../utils/sanitize.js";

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
