// ─── Health Controller ────────────────────────────────────────────
// GET /api/health — Public health check endpoint

import type { Request, Response } from "express";
import type { IController, ControllerContext } from "../interfaces/index.js";

export class HealthController implements IController {
  readonly name = "Health";

  register({ router }: ControllerContext): void {
    router.get("/health", (_req: Request, res: Response) => {
      res.json({
        status: "ok",
        engine: "scripe-studio-engine",
        version: "4.0.0",
        uptime: process.uptime(),
      });
    });
  }
}
