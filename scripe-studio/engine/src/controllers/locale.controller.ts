// ─── Locale Controller ────────────────────────────────────────────
// Localization: validate, add, sync, stats, fix-undefined, export.

import type { Request, Response } from "express";
import type { IController, ControllerContext } from "../interfaces/index.js";
import { executeCommand } from "../services/cli-executor.js";
import { sanitizeArg, validateIdentifier } from "../utils/sanitize.js";

export class LocaleController implements IController {
  readonly name = "Locale";

  register({ router, io, scripeRoot }: ControllerContext): void {

    router.post("/actions/validate-locales", (req: Request, res: Response) => {
      try {
        const args = ["validate-locales"];
        if (req.body.fix) args.push("--fix");
        if (req.body.docs) args.push("--docs");
        if (req.body.module) args.push("-m", validateIdentifier(String(req.body.module), "module"));
        if (req.body.deep) args.push("--deep");
        if (req.body.unused) args.push("--unused");
        if (req.body.missing) args.push("--missing");
        if (req.body.report) args.push("--report");
        if (req.body.dryRun) args.push("--dry-run");
        const id = executeCommand("scripe", args, io, { cwd: scripeRoot });
        res.json({ id });
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });

    router.post("/locale/add", (req: Request, res: Response) => {
      try {
        const safeLang = sanitizeArg(String(req.body.lang), "language code");
        const args = ["locale", "add", safeLang];
        if (req.body.docs) args.push("--docs");
        if (req.body.dryRun) args.push("--dry-run");
        const id = executeCommand("scripe", args, io, { cwd: scripeRoot });
        res.json({ id });
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });

    router.post("/locale/sync", (req: Request, res: Response) => {
      try {
        const args = ["locale", "sync"];
        if (req.body.module) args.push("-m", validateIdentifier(String(req.body.module), "module"));
        if (req.body.docs) args.push("--docs");
        if (req.body.dryRun) args.push("--dry-run");
        const id = executeCommand("scripe", args, io, { cwd: scripeRoot });
        res.json({ id });
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });

    router.get("/locale/stats", (req: Request, res: Response) => {
      try {
        const args = ["locale", "stats", "--json"];
        if (req.query.module) args.push("-m", validateIdentifier(String(req.query.module), "module"));
        const id = executeCommand("scripe", args, io, { cwd: scripeRoot });
        res.json({ id });
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });

    router.post("/locale/fix-undefined", (req: Request, res: Response) => {
      try {
        const args = ["locale", "fix-undefined"];
        if (req.body.module) args.push("-m", validateIdentifier(String(req.body.module), "module"));
        if (req.body.dryRun) args.push("--dry-run");
        const id = executeCommand("scripe", args, io, { cwd: scripeRoot });
        res.json({ id });
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });

    router.post("/locale/export", (req: Request, res: Response) => {
      try {
        const args = ["locale", "export"];
        if (req.body.module) args.push("-m", validateIdentifier(String(req.body.module), "module"));
        if (req.body.output) args.push("-o", sanitizeArg(String(req.body.output), "output path"));
        const id = executeCommand("scripe", args, io, { cwd: scripeRoot });
        res.json({ id });
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });
  }
}
