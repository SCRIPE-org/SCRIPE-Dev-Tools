// ─── Security Controller ──────────────────────────────────────────
// License check, secret scan, CORS check, permissions audit.

import type { Request, Response } from "express";
import type { IController, ControllerContext } from "../interfaces/index.js";
import { executeCommand } from "../services/cli-executor.js";
import { sanitizeArg } from "../utils/sanitize.js";

export class SecurityController implements IController {
  readonly name = "Security";

  register({ router, io, scripeRoot }: ControllerContext): void {

    router.post("/security/license-check", (_req: Request, res: Response) => {
      const id = executeCommand("scripe", ["license", "check"], io, { cwd: scripeRoot });
      res.json({ id });
    });

    router.post("/security/secret-scan", (_req: Request, res: Response) => {
      const id = executeCommand("scripe", ["secret-scan"], io, { cwd: scripeRoot });
      res.json({ id });
    });

    router.post("/security/cors-check", (req: Request, res: Response) => {
      try {
        const args = ["cors", "check"];
        if (req.body.url) args.push("--url", sanitizeArg(req.body.url, "url"));
        const id = executeCommand("scripe", args, io, { cwd: scripeRoot });
        res.json({ id });
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });

    router.post("/security/permissions-audit", (req: Request, res: Response) => {
      try {
        const args = ["permissions", "audit"];
        if (req.body.module) args.push("-m", sanitizeArg(req.body.module, "module"));
        const id = executeCommand("scripe", args, io, { cwd: scripeRoot });
        res.json({ id });
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });
  }
}
