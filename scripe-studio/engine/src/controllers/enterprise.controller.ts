// ─── Enterprise Controller ────────────────────────────────────────
// Tenants, cache, webhooks, and feature toggles.

import type { Request, Response } from "express";
import type { IController, ControllerContext } from "../interfaces/index.js";
import { executeCommand } from "../services/cli-executor.js";
import { sanitizeArg, validateTarget } from "../utils/sanitize.js";

export class EnterpriseController implements IController {
  readonly name = "Enterprise";

  register({ router, io, scripeRoot }: ControllerContext): void {

    // Tenants
    router.get("/tenants", (_req: Request, res: Response) => {
      const id = executeCommand("scripe", ["tenant", "list", "--json"], io, { cwd: scripeRoot });
      res.json({ id });
    });

    router.post("/tenants/:id/clone", (req: Request, res: Response) => {
      try {
        const args = ["tenant", "clone", sanitizeArg(String(req.params.id), "tenant id")];
        if (req.body.target) args.push("--target", sanitizeArg(req.body.target, "target"));
        const id = executeCommand("scripe", args, io, { cwd: scripeRoot });
        res.json({ id });
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });

    router.post("/tenants/:id/export", (req: Request, res: Response) => {
      try {
        const args = ["tenant", "export", sanitizeArg(String(req.params.id), "tenant id")];
        if (req.body.format) args.push("--format", validateTarget(req.body.format, ["json", "sql"], "format"));
        const id = executeCommand("scripe", args, io, { cwd: scripeRoot });
        res.json({ id });
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });

    // Cache
    router.post("/cache/flush", (req: Request, res: Response) => {
      try {
        const args = ["cache", "flush"];
        if (req.body.tenant) args.push("--tenant", sanitizeArg(req.body.tenant, "tenant"));
        if (req.body.prefix) args.push("--prefix", sanitizeArg(req.body.prefix, "prefix"));
        if (req.body.all) args.push("--all");
        const id = executeCommand("scripe", args, io, { cwd: scripeRoot });
        res.json({ id });
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });

    router.get("/cache/stats", (_req: Request, res: Response) => {
      const id = executeCommand("scripe", ["cache", "stats"], io, { cwd: scripeRoot });
      res.json({ id });
    });

    // Webhooks
    router.post("/webhooks/test", (req: Request, res: Response) => {
      try {
        const args = ["webhook", "test", sanitizeArg(req.body.eventType, "event type")];
        if (req.body.url) args.push("--url", sanitizeArg(req.body.url, "url"));
        const id = executeCommand("scripe", args, io, { cwd: scripeRoot });
        res.json({ id });
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });

    // Feature toggles
    router.post("/features/toggle", (req: Request, res: Response) => {
      try {
        const args = ["feature", "toggle", sanitizeArg(req.body.feature, "feature")];
        if (req.body.tenant) args.push("--tenant", sanitizeArg(req.body.tenant, "tenant"));
        if (req.body.enable) args.push("--enable");
        if (req.body.disable) args.push("--disable");
        const id = executeCommand("scripe", args, io, { cwd: scripeRoot });
        res.json({ id });
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });

    // Cryptography & Key Management Status
    router.get("/crypto/status", async (_req: Request, res: Response) => {
      try {
        const { execFileSync } = await import("child_process");
        const { join } = await import("path");
        const cliPath = join(scripeRoot, "SCRIPE-Dev-Tools", "scripe-cli", "dist", "bin", "scripe.js");
        const raw = execFileSync("node", [cliPath, "crypto", "status", "--json"], {
          cwd: scripeRoot,
          encoding: "utf-8",
          timeout: 10000,
        });
        res.json(JSON.parse(raw));
      } catch (err: any) {
        res.status(500).json({ error: err.message });
      }
    });
  }
}
