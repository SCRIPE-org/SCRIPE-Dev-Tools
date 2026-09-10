// ─── Diagnostics Controller ───────────────────────────────────────
// Architecture audit, graph, stats, complexity, unused, coverage, etc.

import type { Request, Response } from "express";
import type { IController, ControllerContext } from "../interfaces/index.js";
import { executeCommand } from "../services/cli-executor.js";
import { runArchCheck, getRecentHistory as getRecentArchHistory, getScoreDelta as getArchScoreDelta } from "../services/arch-auditor.js";
import { exportDocx, exportHtml } from "../services/arch-rules/export-report.js";
import { sanitizeArg, validateTarget } from "../utils/sanitize.js";
import { join } from "path";
import { getCoverageStats } from "../utils/coverage-parser.js";

export class DiagnosticsController implements IController {
  readonly name = "Diagnostics";

  register({ router, io, scripeRoot }: ControllerContext): void {

    router.get("/diagnostics/info", (_req: Request, res: Response) => {
      const id = executeCommand("scripe", ["info", "--json"], io, { cwd: scripeRoot });
      res.json({ id });
    });

    router.get("/diagnostics/list/:type", (req: Request, res: Response) => {
      try {
        const safeType = validateTarget(
          String(req.params.type),
          ["modules", "features", "routes", "permissions", "endpoints", "events", "middleware", "seeders", "bg-jobs"],
          "list type"
        );
        const args = ["list", safeType];
        if (req.query.module) args.push(sanitizeArg(String(req.query.module), "module"));
        const id = executeCommand("scripe", args, io, { cwd: scripeRoot });
        res.json({ id });
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });

    router.get("/diagnostics/graph", (_req: Request, res: Response) => {
      const id = executeCommand("scripe", ["graph", "--json"], io, { cwd: scripeRoot });
      res.json({ id });
    });

    router.get("/diagnostics/stats", (_req: Request, res: Response) => {
      const id = executeCommand("scripe", ["stats", "--json"], io, { cwd: scripeRoot });
      res.json({ id });
    });

    router.post("/diagnostics/diff", (req: Request, res: Response) => {
      try {
        const args = ["diff", sanitizeArg(req.body.module, "module")];
        if (req.body.since) args.push("--since", sanitizeArg(req.body.since, "since"));
        const id = executeCommand("scripe", args, io, { cwd: scripeRoot });
        res.json({ id });
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });

    router.get("/diagnostics/inspect/:module", (req: Request, res: Response) => {
      try {
        const id = executeCommand("scripe", ["inspect", sanitizeArg(String(req.params.module), "module")], io, { cwd: scripeRoot });
        res.json({ id });
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });

    router.post("/diagnostics/unused", (req: Request, res: Response) => {
      try {
        const args = ["unused"];
        if (req.body.type) args.push("-t", sanitizeArg(req.body.type, "type"));
        if (req.body.module) args.push("-m", sanitizeArg(req.body.module, "module"));
        const id = executeCommand("scripe", args, io, { cwd: scripeRoot });
        res.json({ id });
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });

    router.post("/diagnostics/complexity", (req: Request, res: Response) => {
      try {
        const args = ["complexity"];
        if (req.body.module) args.push("-m", sanitizeArg(req.body.module, "module"));
        const id = executeCommand("scripe", args, io, { cwd: scripeRoot });
        res.json({ id });
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });

    router.post("/diagnostics/coverage-merge", (_req: Request, res: Response) => {
      const id = executeCommand("scripe", ["coverage", "merge"], io, { cwd: scripeRoot });
      res.json({ id });
    });

    // Architecture compliance auditor (delegates to CLI arch-check for 100% parity)
    router.post("/diagnostics/arch-check", async (req: Request, res: Response) => {
      try {
        const options = {
          target: req.body.target || "all",
          depth: req.body.depth || "deep",
          modules: req.body.modules,
          exclude: req.body.exclude,
          features: req.body.features,
          rules: req.body.rules,
        };
        const report = await runArchCheck(scripeRoot, options);
        res.json(report);
      } catch (err: any) { res.status(500).json({ error: err.message }); }
    });

    router.post("/diagnostics/arch-check/export", async (req: Request, res: Response) => {
      try {
        const options = req.body.options || {};
        const format = req.body.format || "docx";
        const report = await runArchCheck(scripeRoot, options);
        if (format === "docx") {
          const buffer = await exportDocx(report);
          res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
          res.setHeader("Content-Disposition", 'attachment; filename="scripe-arch-report.docx"');
          res.send(buffer);
        } else {
          const html = exportHtml(report);
          res.setHeader("Content-Type", "text/html");
          res.setHeader("Content-Disposition", 'attachment; filename="scripe-arch-report.html"');
          res.send(html);
        }
      } catch (err: any) { res.status(500).json({ error: err.message }); }
    });

    router.get("/diagnostics/arch-check/history", (_req: Request, res: Response) => {
      try {
        const history = getRecentArchHistory(scripeRoot, 50);
        const delta = getArchScoreDelta(scripeRoot);
        res.json({ entries: history, delta });
      } catch (err: any) { res.status(500).json({ error: err.message }); }
    });

    router.get("/diagnostics/coverage-report", (_req: Request, res: Response) => {
      try {
        const testResultsDir = join(scripeRoot, "SCRIPE-Backend", "TestResults");
        const stats = getCoverageStats(testResultsDir, 80.0);
        res.json(stats);
      } catch (err: any) {
        res.status(500).json({ error: err.message });
      }
    });
  }
}
