// ─── Commands Controller ──────────────────────────────────────────
// POST /api/commands/execute — Execute CLI command
// POST /api/commands/:id/kill — Kill running command
// GET  /api/commands/running — List running commands
// GET  /api/commands/history — Command history
// GET  /api/commands/:id/output — Get buffered output
// GET  /api/activity — Recent activity feed

import type { Request, Response } from "express";
import type { IController, ControllerContext } from "../interfaces/index.js";
import { executeCommand, killCommand, getRunningCommands } from "../services/cli-executor.js";
import { getRecentCommands, getRecentActivity } from "../services/database.js";
import { SecurityPolicyService } from "../services/security-policy.service.js";
import { sanitizeArgs } from "../utils/sanitize.js";

export class CommandsController implements IController {
  readonly name = "Commands";
  private readonly securityPolicy = new SecurityPolicyService();

  register({ router, io, scripeRoot }: ControllerContext): void {

    // Execute a CLI command (whitelist + shell-metacharacter validation)
    router.post("/commands/execute", (req: Request, res: Response) => {
      const { command, args = [], module } = req.body;
      if (!command || typeof command !== "string") {
        res.status(400).json({ error: "command is required and must be a string" });
        return;
      }

      // This is a generic passthrough endpoint (any whitelisted command + any
      // args), and cli-executor.ts spawns with shell:true on Windows, so it
      // needs the same metacharacter/traversal validation every other
      // controller applies via sanitize.ts -- SecurityPolicyService's own
      // BLOCKED_ARG_PATTERNS is narrower (e.g. it doesn't block "<", ">", "(",
      // ")", backslash, or newlines) and isn't a substitute for it.
      let sanitizedArgs: string[];
      try {
        sanitizedArgs = sanitizeArgs((Array.isArray(args) ? args : []).map(String), "argument");
      } catch (err: any) {
        res.status(400).json({ error: err.message });
        return;
      }

      const check = this.securityPolicy.checkCommand(command, sanitizedArgs);
      if (!check.allowed) {
        res.status(403).json({ error: check.reason });
        return;
      }

      const id = executeCommand(command, sanitizedArgs, io, { cwd: scripeRoot, module: module as string });
      res.json({ id, command, args: sanitizedArgs });
    });

    // Kill a running command
    router.post("/commands/:id/kill", async (req: Request, res: Response) => {
      const success = await killCommand(String(req.params.id));
      res.json({ success });
    });

    // Get running commands
    router.get("/commands/running", (_req: Request, res: Response) => {
      const running = Array.from(getRunningCommands().values()).map((c) => ({
        id: c.id,
        command: c.command,
        startedAt: c.startedAt,
        outputLength: c.output.length,
      }));
      res.json(running);
    });

    // Get command history
    router.get("/commands/history", (req: Request, res: Response) => {
      const limit = Math.min(parseInt(String(req.query.limit ?? "20")) || 20, 200);
      res.json(getRecentCommands(limit));
    });

    // Get buffered output of a running command
    router.get("/commands/:id/output", (req: Request, res: Response) => {
      const cmd = getRunningCommands().get(String(req.params.id));
      if (!cmd) {
        res.status(404).json({ error: "Command not found or already completed" });
        return;
      }
      res.json({ id: cmd.id, command: cmd.command, lines: cmd.output.slice(-500) });
    });

    // Activity feed
    router.get("/activity", (req: Request, res: Response) => {
      const limit = Math.min(parseInt(String(req.query.limit ?? "30")) || 30, 200);
      res.json(getRecentActivity(limit));
    });
  }
}
