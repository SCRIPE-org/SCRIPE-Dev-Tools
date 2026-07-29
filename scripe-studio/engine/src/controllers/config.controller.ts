// ─── Config Controller ────────────────────────────────────────────
// GET /api/config — Platform configuration reader
// GET /api/config/show — Delegated to CLI
// GET /api/health-score/* — Health scoring endpoints
// GET/PUT /api/preferences/* — User preferences

import type { Request, Response } from "express";
import type { IController, ControllerContext } from "../interfaces/index.js";
import { scanConfig } from "../services/config-scanner.js";
import { scanModules } from "../services/solution-scanner.js";
import { executeCommand } from "../services/cli-executor.js";
import {
  getRecentCommands, getHealthHistory, insertHealthSnapshot,
  getPreference, setPreference,
} from "../services/database.js";
import { checkPort } from "../utils/port-checker.js";

export class ConfigController implements IController {
  readonly name = "Config";

  register({ router, io, scripeRoot, backendRoot }: ControllerContext): void {

    // ── Platform config ────────────────────────────────────────────
    router.get("/config", (_req: Request, res: Response) => {
      const config = scanConfig(scripeRoot);
      res.json(config);
    });

    router.get("/config/show", (_req: Request, res: Response) => {
      const id = executeCommand("scripe", ["config", "show", "--json"], io, { cwd: scripeRoot });
      res.json({ id });
    });

    // ── Health Score ───────────────────────────────────────────────
    router.get("/health-score/history", (req: Request, res: Response) => {
      const limit = Math.min(parseInt(String(req.query.limit ?? "50")) || 50, 500);
      res.json(getHealthHistory(limit));
    });

    router.get("/health-score/current", async (_req: Request, res: Response) => {
      const config = scanConfig(scripeRoot);
      const modules = scanModules(backendRoot);
      const recentCommands = getRecentCommands(20);

      let score = 0;
      const details: Record<string, number> = {};

      // Config found? (+20)
      details.configFound = config.configFound ? 20 : 0;
      score += details.configFound;

      // Has modules? (+20)
      details.modulesDiscovered = modules.length > 0 ? 20 : 0;
      score += details.modulesDiscovered;

      // Has database configured? (+15)
      details.databaseConfigured = config.databaseProvider ? 15 : 0;
      score += details.databaseConfigured;

      // Recent commands success rate (+25)
      if (recentCommands.length > 0) {
        const successCount = recentCommands.filter(c => c.status === "success").length;
        details.commandSuccessRate = Math.round((successCount / recentCommands.length) * 25);
      } else {
        details.commandSuccessRate = 15; // Neutral if no history
      }
      score += details.commandSuccessRate;

      // Infrastructure configured? (+10 each, max 20)
      let infraScore = 0;
      if (config.cacheMode) infraScore += 5;
      if (config.backgroundJobsProvider) infraScore += 5;
      if (config.eventBusProvider) infraScore += 5;
      if (config.blobStorageProvider) infraScore += 5;
      details.infrastructure = Math.min(infraScore, 20);
      score += details.infrastructure;

      // Save snapshot
      insertHealthSnapshot(score, details);

      // Dynamic Live Port Checks
      const backendPort = config.backendPort || 5001;
      const frontendPort = config.frontendPort || 3000;
      const isBackendAlive = await checkPort(backendPort);
      const isFrontendAlive = await checkPort(frontendPort);
      const isDockerCacheAlive = await checkPort(6379);

      res.json({
        score, details,
        externalServices: { backend: isBackendAlive, frontend: isFrontendAlive, docker: isDockerCacheAlive },
      });
    });

    // ── Preferences ───────────────────────────────────────────────
    router.get("/preferences/:key", (req: Request, res: Response) => {
      const value = getPreference(String(req.params.key));
      res.json({ key: req.params.key, value });
    });

    router.put("/preferences/:key", (req: Request, res: Response) => {
      const { value } = req.body;
      setPreference(String(req.params.key), typeof value === "string" ? value : JSON.stringify(value));
      res.json({ success: true });
    });
  }
}
