// ─── Database Controller ──────────────────────────────────────────
// All database migration, backup, reset, and data operations.

import type { Request, Response } from "express";
import type { IController, ControllerContext } from "../interfaces/index.js";
import { executeCommand } from "../services/cli-executor.js";
import { sanitizeArg, validateIdentifier, validateTarget } from "../utils/sanitize.js";

export class DatabaseController implements IController {
  readonly name = "Database";

  register({ router, io, scripeRoot }: ControllerContext): void {

    router.post("/database/add-migration", (req: Request, res: Response) => {
      try {
        const safeName = sanitizeArg(String(req.body.name), "migration name");
        const safeModule = validateIdentifier(String(req.body.module), "module");
        const args = ["db", "add-migration", safeName, "-m", safeModule];
        if (req.body.provider) args.push("-p", validateTarget(String(req.body.provider), ["SqlServer", "Oracle", "PostgreSql"], "provider"));
        if (req.body.env) args.push("-e", validateTarget(String(req.body.env), ["production", "development", "local"], "env"));
        const id = executeCommand("scripe", args, io, { cwd: scripeRoot, module: safeModule });
        res.json({ id });
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });

    router.post("/database/update", (req: Request, res: Response) => {
      try {
        const args = ["db", "update"];
        if (req.body.module) args.push("-m", validateIdentifier(String(req.body.module), "module"));
        if (req.body.all) args.push("--all");
        if (req.body.provider) args.push("-p", validateTarget(String(req.body.provider), ["SqlServer", "Oracle", "PostgreSql"], "provider"));
        if (req.body.env) args.push("-e", validateTarget(String(req.body.env), ["production", "development", "local"], "env"));
        const id = executeCommand("scripe", args, io, { cwd: scripeRoot, module: req.body.module });
        res.json({ id });
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });

    router.post("/database/remove-migration", (req: Request, res: Response) => {
      try {
        const safeModule = validateIdentifier(String(req.body.module), "module");
        const args = ["db", "remove-migration", "-m", safeModule];
        if (req.body.provider) args.push("-p", validateTarget(String(req.body.provider), ["SqlServer", "Oracle", "PostgreSql"], "provider"));
        if (req.body.env) args.push("-e", validateTarget(String(req.body.env), ["production", "development", "local"], "env"));
        const id = executeCommand("scripe", args, io, { cwd: scripeRoot, module: safeModule });
        res.json({ id });
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });

    router.get("/database/status", (req: Request, res: Response) => {
      try {
        const args = ["db", "status"];
        if (req.query.all) args.push("--all");
        if (req.query.module) args.push("-m", validateIdentifier(String(req.query.module), "module"));
        if (req.query.env) args.push("-e", validateTarget(String(req.query.env), ["production", "development", "local"], "env"));
        const id = executeCommand("scripe", args, io, { cwd: scripeRoot });
        res.json({ id });
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });

    router.post("/database/backup", (req: Request, res: Response) => {
      try {
        const args = ["db", "backup"];
        if (req.body.all) args.push("--all");
        if (req.body.module) args.push("-m", validateIdentifier(String(req.body.module), "module"));
        if (req.body.output) args.push("-o", sanitizeArg(String(req.body.output), "output path"));
        if (req.body.env) args.push("-e", validateTarget(String(req.body.env), ["production", "development", "local"], "env"));
        const id = executeCommand("scripe", args, io, { cwd: scripeRoot, module: req.body.module });
        res.json({ id });
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });

    router.post("/database/reset", (req: Request, res: Response) => {
      try {
        const safeModule = validateIdentifier(String(req.body.module), "module");

        // Server-side confirmation gate: the CLI's own `db reset` requires
        // --confirm precisely because this is a destructive drop+recreate.
        // Silently forwarding --confirm here would delete that safety rail
        // and let ANY caller of this HTTP endpoint trigger a full reset with
        // no confirmation at all (the Studio UI's dialog is client-side only
        // and proves nothing to the server). Require the caller to echo the
        // exact module name back as `confirm`, mirroring the "type to confirm"
        // text the Studio frontend already prompts for.
        const confirmation = typeof req.body.confirm === "string" ? req.body.confirm.trim() : "";
        if (confirmation !== safeModule) {
          throw new Error(`Destructive reset requires "confirm" to exactly match the module name ("${safeModule}").`);
        }

        const args = ["db", "reset", "-m", safeModule, "--confirm"];
        if (req.body.env) args.push("-e", validateTarget(String(req.body.env), ["production", "development", "local"], "env"));
        const id = executeCommand("scripe", args, io, { cwd: scripeRoot, module: safeModule });
        res.json({ id });
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });

    // Extended database commands (v3.5)
    router.post("/database/compare", (req: Request, res: Response) => {
      try {
        const args = ["db", "compare", sanitizeArg(req.body.source, "source"), sanitizeArg(req.body.target, "target")];
        if (req.body.module) args.push("-m", sanitizeArg(req.body.module, "module"));
        const id = executeCommand("scripe", args, io, { cwd: scripeRoot });
        res.json({ id });
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });

    router.post("/database/snapshot", (req: Request, res: Response) => {
      try {
        const args = ["db", "snapshot"];
        if (req.body.module) args.push("-m", sanitizeArg(req.body.module, "module"));
        const id = executeCommand("scripe", args, io, { cwd: scripeRoot });
        res.json({ id });
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });

    router.get("/database/history", (req: Request, res: Response) => {
      try {
        const args = ["db", "history"];
        if (req.query.module) args.push("-m", sanitizeArg(String(req.query.module), "module"));
        const id = executeCommand("scripe", args, io, { cwd: scripeRoot });
        res.json({ id });
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });

    router.post("/database/generate-seed", (req: Request, res: Response) => {
      try {
        const args = ["db", "generate-seed", sanitizeArg(req.body.module, "module"), sanitizeArg(req.body.entity, "entity")];
        if (req.body.dryRun) args.push("--dry-run");
        const id = executeCommand("scripe", args, io, { cwd: scripeRoot });
        res.json({ id });
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });

    router.post("/database/anonymize", (req: Request, res: Response) => {
      try {
        const args = ["db", "anonymize"];
        if (req.body.module) args.push("-m", sanitizeArg(req.body.module, "module"));
        if (req.body.dryRun) args.push("--dry-run");
        const id = executeCommand("scripe", args, io, { cwd: scripeRoot });
        res.json({ id });
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });

    router.post("/database/export", (req: Request, res: Response) => {
      try {
        const args = ["db", "export"];
        if (req.body.module) args.push("-m", sanitizeArg(req.body.module, "module"));
        if (req.body.format) args.push("--format", validateTarget(req.body.format, ["sql", "json"], "format"));
        if (req.body.env) args.push("-e", validateTarget(String(req.body.env), ["production", "development", "local"], "env"));
        const id = executeCommand("scripe", args, io, { cwd: scripeRoot });
        res.json({ id });
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });

    router.post("/database/import", (req: Request, res: Response) => {
      try {
        const args = ["db", "import", sanitizeArg(req.body.file, "file")];
        if (req.body.module) args.push("-m", sanitizeArg(req.body.module, "module"));
        const id = executeCommand("scripe", args, io, { cwd: scripeRoot });
        res.json({ id });
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });
  }
}
