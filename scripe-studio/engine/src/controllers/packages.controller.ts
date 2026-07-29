// ─── Packages Controller ──────────────────────────────────────────
// Package management: add, remove, outdated, deps.

import type { Request, Response } from "express";
import type { IController, ControllerContext } from "../interfaces/index.js";
import { executeCommand } from "../services/cli-executor.js";
import { sanitizeArgs, validateIdentifier, validateTarget } from "../utils/sanitize.js";

export class PackagesController implements IController {
  readonly name = "Packages";

  register({ router, io, scripeRoot }: ControllerContext): void {

    router.post("/packages/add", (req: Request, res: Response) => {
      try {
        const safeTarget = validateTarget(String(req.body.target), ["frontend", "backend"], "package target");
        const pkgs: string[] = sanitizeArgs(Array.isArray(req.body.packages) ? req.body.packages.map(String) : [String(req.body.packages)], "package name");
        const args: string[] = ["add", safeTarget, ...pkgs];
        if (req.body.dev) args.push("-D");
        if (req.body.module) args.push("-m", validateIdentifier(String(req.body.module), "module"));
        if (req.body.layer) args.push("-l", validateTarget(String(req.body.layer), ["Domain", "Application", "Infrastructure"], "layer"));
        const id = executeCommand("scripe", args, io, { cwd: scripeRoot, module: req.body.module });
        res.json({ id });
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });

    router.post("/packages/remove", (req: Request, res: Response) => {
      try {
        const safeTarget = validateTarget(String(req.body.target), ["frontend", "backend"], "package target");
        const pkgs: string[] = sanitizeArgs(Array.isArray(req.body.packages) ? req.body.packages.map(String) : [String(req.body.packages)], "package name");
        const args: string[] = ["remove-pkg", safeTarget, ...pkgs];
        if (req.body.module) args.push("-m", validateIdentifier(String(req.body.module), "module"));
        const id = executeCommand("scripe", args, io, { cwd: scripeRoot, module: req.body.module });
        res.json({ id });
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });

    router.get("/packages/outdated", (req: Request, res: Response) => {
      try {
        const args: string[] = ["outdated"];
        if (req.query.target) args.push(validateTarget(String(req.query.target), ["frontend", "backend"], "target"));
        const id = executeCommand("scripe", args, io, { cwd: scripeRoot });
        res.json({ id });
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });

    router.get("/packages/deps", (req: Request, res: Response) => {
      try {
        const args = ["deps"];
        if (req.query.target) args.push(validateTarget(String(req.query.target), ["frontend", "backend"], "target"));
        if (req.query.module) args.push("-m", validateIdentifier(String(req.query.module), "module"));
        if (req.query.tree) args.push("--tree");
        const id = executeCommand("scripe", args, io, { cwd: scripeRoot });
        res.json({ id });
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });
  }
}
