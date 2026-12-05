// ─── Catalog Synchronization Controller ──────────────────────────
// Headless discovery, diffing, and production-safe catalog synchronization.

import type { Request, Response } from "express";
import type { IController, ControllerContext } from "../interfaces/index.js";
import { validateTarget } from "../utils/sanitize.js";
import { execFile } from "child_process";
import { existsSync } from "fs";
import { resolve } from "path";

const ALLOWED_ENVS = ["production", "development", "local"];

function runScripeCatalogJson(scripeRoot: string, args: string[]): Promise<any> {
  const cliDist = resolve(scripeRoot, "SCRIPE-Dev-Tools", "scripe-cli", "dist", "bin", "scripe.js");
  const cmd = existsSync(cliDist) ? process.execPath : "scripe";
  const finalArgs = existsSync(cliDist) ? [cliDist, ...args] : args;

  return new Promise((resolvePromise, rejectPromise) => {
    execFile(
      cmd,
      finalArgs,
      { cwd: scripeRoot, maxBuffer: 25 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (stdout && stdout.trim()) {
          try {
            resolvePromise(JSON.parse(stdout));
            return;
          } catch {
            // fall through to error reporting
          }
        }
        rejectPromise(new Error(stderr?.trim() || err?.message || "Catalog command failed"));
      }
    );
  });
}

export class CatalogController implements IController {
  readonly name = "Catalog";

  register({ router, scripeRoot }: ControllerContext): void {
    router.get("/catalog/discover", async (_req: Request, res: Response) => {
      try {
        const data = await runScripeCatalogJson(scripeRoot, [
          "catalog",
          "discover",
          "--json",
          "--no-build",
        ]);
        res.json(data);
      } catch (err: any) {
        res.status(500).json({ error: err?.message || "Catalog discovery failed" });
      }
    });

    router.get("/catalog/diff", async (req: Request, res: Response) => {
      try {
        const args = ["catalog", "diff", "--json", "--no-build"];
        if (req.query.env) {
          args.push("-e", validateTarget(String(req.query.env), ALLOWED_ENVS, "env"));
        }
        const data = await runScripeCatalogJson(scripeRoot, args);
        res.json(data);
      } catch (err: any) {
        res.status(400).json({ error: err?.message || "Catalog diff failed" });
      }
    });

    router.post("/catalog/sync", async (req: Request, res: Response) => {
      try {
        const env = req.body?.env
          ? validateTarget(String(req.body.env), ALLOWED_ENVS, "env")
          : undefined;
        const dryRun = req.body?.dryRun === true;
        const pruneOrphans = req.body?.pruneOrphans === true;

        if (env === "production" && pruneOrphans && !dryRun) {
          const confirmation = typeof req.body?.confirm === "string" ? req.body.confirm.trim() : "";
          if (confirmation !== "SYNC_PRODUCTION_PRUNE") {
            res.status(400).json({
              error: 'Production orphan pruning requires "confirm" to equal "SYNC_PRODUCTION_PRUNE".',
            });
            return;
          }
        }

        const args = ["catalog", "sync", "--json", "--no-build"];
        if (env) args.push("-e", env);
        if (dryRun) args.push("--dry-run");
        if (pruneOrphans) args.push("--prune-orphans");
        if (env === "production" && pruneOrphans && !dryRun) args.push("--confirm");

        const data = await runScripeCatalogJson(scripeRoot, args);
        res.json(data);
      } catch (err: any) {
        res.status(400).json({ error: err?.message || "Catalog sync failed" });
      }
    });
  }
}
