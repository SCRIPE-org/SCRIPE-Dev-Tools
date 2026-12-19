// ─── Actions Controller ───────────────────────────────────────────
// All "fire and forget" CLI action endpoints (build, dev, start, seed, etc.)

import type { Request, Response } from "express";
import type { IController, ControllerContext } from "../interfaces/index.js";
import { scanConfig } from "../services/config-scanner.js";
import { executeCommand } from "../services/cli-executor.js";
import { sanitizeArg, sanitizeArgs, validateTarget, validateUrl } from "../utils/sanitize.js";

export class ActionsController implements IController {
  readonly name = "Actions";

  register({ router, io, scripeRoot }: ControllerContext): void {
    // Helper for simple action→command mapping
    const action = (route: string, buildArgs: (body: any) => string[]) => {
      router.post(`/actions/${route}`, (req: Request, res: Response) => {
        try {
          const args = buildArgs(req.body);
          const id = executeCommand("scripe", args, io, { cwd: scripeRoot, module: req.body.module });
          res.json({ id });
        } catch (err: any) { res.status(400).json({ error: err.message }); }
      });
    };

    // Build
    action("build-backend", () => ["build", "backend"]);
    action("build-frontend", () => ["build", "frontend"]);
    action("build-all", () => ["build", "all"]);
    action("build-cli", () => ["build", "cli"]);

    // Dev servers
    // Use the same port as the health probe and Studio's Open URL button.
    const frontendPort = () => String(scanConfig(scripeRoot).frontendPort ?? 3000);
    action("dev-frontend", () => ["dev", "frontend", "--port", frontendPort()]);
    action("dev-backend", (b) => {
      const a = ["dev", "backend"];
      if (b.env) a.push("-e", validateTarget(String(b.env), ["production", "development", "local"], "env"));
      return a;
    });
    action("dev-all", (b) => {
      const a = ["dev", "all", "--port", frontendPort()];
      if (b.env) a.push("-e", validateTarget(String(b.env), ["production", "development", "local"], "env"));
      return a;
    });

    // Production servers
    action("start-frontend", (b) => {
      const a = ["start", "frontend", "--no-browser"];
      if (b.port) a.push("-p", String(Math.max(1000, Math.min(65535, parseInt(b.port) || 3000))));
      return a;
    });
    action("start-backend", (b) => {
      const a = ["start", "backend"];
      if (b.published) a.push("--published");
      if (b.env) a.push("-e", validateTarget(String(b.env), ["production", "development", "local"], "env"));
      return a;
    });
    action("start-all", (b) => {
      const a = ["start", "all", "--no-browser"];
      if (b.published) a.push("--published");
      if (b.port) a.push("-p", String(Math.max(1000, Math.min(65535, parseInt(b.port) || 3000))));
      if (b.env) a.push("-e", validateTarget(String(b.env), ["production", "development", "local"], "env"));
      return a;
    });

    // Database seed
    action("seed", (b) => {
      if (b.reset) {
        const a = ["db", "reseed"];
        if (b.module) a.push("-m", sanitizeArg(String(b.module), "module"));
        else a.push("--all");
        if (b.dev) a.push("--dev");
        if (b.confirm) a.push("--confirm");
        if (b.env) a.push("-e", validateTarget(String(b.env), ["production", "development", "local", "uat"], "env"));
        return a;
      }
      const a = ["db", "seed"];
      if (b.dev) a.push("--dev");
      if (b.module) a.push("-m", sanitizeArg(String(b.module), "module"));
      if (b.env) a.push("-e", validateTarget(String(b.env), ["production", "development", "local", "uat"], "env"));
      return a;
    });

    // Quality
    action("check", (b) => {
      const a = ["check"];
      if (b.quick) a.push("--quick");
      if (b.fix) a.push("--fix");
      if (b.json) a.push("--json");
      return a;
    });
    action("doctor", (b) => {
      const a = ["doctor"];
      if (b.full) a.push("--full");
      if (b.json) a.push("--json");
      return a;
    });
    action("lint", (b) => {
      const a = ["lint"];
      if (b.fix) a.push("--fix");
      if (b.target) { validateTarget(b.target, ["frontend", "backend"], "lint target"); a.push(b.target); }
      return a;
    });
    action("format", () => ["format"]);
    action("format-check", () => ["format", "--check"]);
    action("clean", (b) => {
      const a = ["clean"];
      if (b.deep) a.push("--deep");
      if (b.dryRun) a.push("--dry-run");
      return a;
    });

    // Docker
    router.post("/actions/docker/:action", (req: Request, res: Response) => {
      try {
        const act = String(req.params.action);
        const validActions = ["up", "down", "build", "logs", "status", "restart", "pull"];
        if (!validActions.includes(act)) throw new Error(`Invalid docker action: ${act}`);
        const args: string[] = ["docker", act];
        if (req.body.services) args.push(...sanitizeArgs(req.body.services as string[], "docker service"));
        if (req.body.flags) args.push(...sanitizeArgs(req.body.flags as string[], "docker flag"));
        const id = executeCommand("scripe", args, io, { cwd: scripeRoot });
        res.json({ id });
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });

    // Testing
    action("test", (b) => {
      const a = ["test"];
      if (b.target) { validateTarget(b.target, ["backend", "frontend", "e2e", "all"], "test target"); a.push(b.target); }
      if (b.coverage) a.push("--coverage");
      if (b.watch) a.push("--watch");
      return a;
    });
    action("e2e", (b) => {
      const a = ["e2e"];
      if (b.headed) a.push("--headed");
      if (b.ui) a.push("--ui");
      if (b.debug) a.push("--debug");
      if (b.updateSnapshots) a.push("--update-snapshots");
      if (b.file) a.push(sanitizeArg(String(b.file), "test file"));
      return a;
    });

    // Release / Install / Restore / Audit
    action("release", (b) => {
      const a = ["release", validateTarget(String(b.level ?? "patch"), ["patch", "minor", "major"], "release level")];
      if (b.tag) a.push("--tag");
      if (b.dryRun) a.push("--dry-run");
      if (b.changelogOnly) a.push("--changelog-only");
      return a;
    });
    action("install", () => ["install"]);
    action("restore", (b) => { const a = ["restore"]; if (b.frozen) a.push("--frozen"); return a; });
    action("audit", (b) => {
      const a = ["audit"];
      if (b.target) a.push(validateTarget(String(b.target), ["frontend", "backend"], "audit target"));
      if (b.fix) a.push("--fix");
      return a;
    });
    action("health-check", (b) => {
      const a = ["health"];
      if (b.ready) a.push("--ready");
      if (b.watch) a.push("--watch");
      if (b.url) a.push(validateUrl(String(b.url)));
      return a;
    });
    action("analyze", (b) => {
      const a = ["analyze"];
      if (b.target) a.push(validateTarget(String(b.target), ["frontend", "backend"], "analyze target"));
      return a;
    });
    action("rebrand", (b) => {
      const a = ["rebrand", "--name", sanitizeArg(String(b.name), "brand name")];
      if (b.prefix) a.push("--prefix", sanitizeArg(String(b.prefix), "prefix"));
      if (b.domain) a.push("--domain", sanitizeArg(String(b.domain), "domain"));
      if (b.skipRename) a.push("--skip-rename");
      if (b.confirm) a.push("--confirm");
      if (b.dryRun) a.push("--dry-run");
      return a;
    });
    action("sync-api", (b) => ["sync-api", validateUrl(String(b.swaggerUrl)), "-m", sanitizeArg(String(b.module), "module")]);
    action("storybook", (b) => {
      const a = ["storybook"];
      if (b.build) a.push("--build");
      if (b.port) a.push("--port", String(Math.max(1000, Math.min(65535, parseInt(b.port) || 6006))));
      return a;
    });
    action("logs", (b) => {
      const a = ["logs"];
      if (b.target) a.push(validateTarget(b.target, ["backend", "docker"], "log source"));
      if (b.level) a.push("--level", sanitizeArg(String(b.level), "log level"));
      if (b.service) a.push(sanitizeArg(String(b.service), "service name"));
      if (b.since) a.push("--since", sanitizeArg(String(b.since), "since duration"));
      return a;
    });

    // DevOps extras
    action("benchmark", (b) => {
      const a = ["benchmark", sanitizeArg(b.url, "url")];
      if (b.rps) a.push("--rps", sanitizeArg(String(b.rps), "rps"));
      if (b.duration) a.push("--duration", sanitizeArg(String(b.duration), "duration"));
      return a;
    });
    action("changelog", (b) => { const a = ["changelog"]; if (b.since) a.push("--since", sanitizeArg(b.since, "since")); return a; });
    action("publish", (b) => { const a = ["publish"]; if (b.target) a.push("-t", validateTarget(b.target, ["docker", "zip", "azure"], "target")); return a; });
    action("init-contributor", () => ["init-contributor"]);
    action("report", (b) => { const a = ["report"]; if (b.format) a.push("--format", validateTarget(b.format, ["text", "json", "html"], "format")); return a; });
    action("ci-pipeline", (b) => { const a = ["ci-pipeline"]; if (b.provider) a.push("-p", validateTarget(b.provider, ["github", "gitlab", "azure"], "provider")); return a; });
    action("upgrade", () => ["upgrade"]);
    action("search", (b) => {
      const a = ["search", sanitizeArg(b.query, "query")];
      if (b.scope) a.push("--scope", validateTarget(b.scope, ["backend", "frontend", "all"], "scope"));
      return a;
    });
    action("trace", (b) => { const a = ["trace"]; if (b.port) a.push("--port", sanitizeArg(String(b.port), "port")); return a; });
  }
}
