// ─── SCRIPE Studio Engine — Codegen Controller ────────────────────────
// Endpoints for previewing and applying blueprints via @scripe/codegen and scripe-cli.

import type { Request, Response } from "express";
import type { IController, ControllerContext } from "../interfaces/index.js";
import { executeCommand } from "../services/cli-executor.js";
import {
  upgradeBlueprint,
  validateBlueprint,
  renderModule,
  renderFeature,
  renderErd,
  applyWiringIntentToContent,
  getWiringIntentPath,
  DEFAULT_LAYOUT,
  type BlueprintV1,
  type Diagnostic,
} from "@scripe/codegen";
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

export class CodegenController implements IController {
  readonly name = "Codegen";

  register({ router, io, scripeRoot }: ControllerContext): void {
    const blueprintsDir = join(scripeRoot, ".scripe", "blueprints");

    // POST /api/codegen/preview
    router.post("/codegen/preview", (req: Request, res: Response) => {
      try {
        const { blueprint: rawBp, scope } = req.body;
        if (!rawBp) {
          res.status(400).json({ error: "Missing 'blueprint' in request body." });
          return;
        }

        const bp: BlueprintV1 = upgradeBlueprint(rawBp);
        const diagnostics: Diagnostic[] = validateBlueprint(bp);
        const hasErrors = diagnostics.some((d: Diagnostic) => d.severity === "error");

        let output;
        if (scope?.kind === "feature" && scope?.entity) {
          output = renderFeature(bp, scope.entity);
        } else {
          output = renderModule(bp);
        }

        const files: Array<{
          path: string;
          status: "NEW" | "MODIFIED";
          content: string;
          beforeContent?: string;
          diff?: string;
        }> = output.files.map((f) => ({
          path: f.path,
          status: f.status ?? "NEW",
          content: f.content,
          beforeContent: f.beforeContent,
        }));

        // Process wiring intents
        for (const intent of output.wiring) {
          const relPath = getWiringIntentPath(intent, DEFAULT_LAYOUT);
          const fullPath = resolve(scripeRoot, relPath);
          if (existsSync(fullPath)) {
            try {
              const beforeContent = readFileSync(fullPath, "utf-8");
              const afterContent = applyWiringIntentToContent(intent, beforeContent);
              if (afterContent !== beforeContent) {
                files.push({
                  path: relPath,
                  status: "MODIFIED",
                  content: afterContent,
                  beforeContent,
                });
              }
            } catch {
              // Ignore disk read error for preview
            }
          }
        }

        const erdMermaid = renderErd(bp);

        res.json({
          valid: !hasErrors,
          diagnostics,
          files,
          erdMermaid,
        });
      } catch (err) {
        res.status(500).json({ error: (err as Error).message });
      }
    });

    // POST /api/codegen/apply
    router.post("/codegen/apply", async (req: Request, res: Response) => {
      try {
        const { blueprint: rawBp, layout, scope } = req.body;
        if (!rawBp) {
          res.status(400).json({ error: "Missing 'blueprint' in request body." });
          return;
        }

        const bp: BlueprintV1 = upgradeBlueprint(rawBp);
        const diagnostics: Diagnostic[] = validateBlueprint(bp);
        if (diagnostics.some((d: Diagnostic) => d.severity === "error")) {
          res.status(400).json({ error: "Blueprint validation failed.", diagnostics });
          return;
        }

        mkdirSync(blueprintsDir, { recursive: true });
        const bpFilePath = join(blueprintsDir, `${bp.module.name}.blueprint.json`);
        writeFileSync(bpFilePath, JSON.stringify(bp, null, 2) + "\n", "utf-8");

        if (layout) {
          const layoutFilePath = join(blueprintsDir, `${bp.module.name}.layout.json`);
          writeFileSync(layoutFilePath, JSON.stringify(layout, null, 2) + "\n", "utf-8");
        }

        let cmd: string[];
        if (scope?.kind === "feature" && scope?.entity) {
          cmd = ["new-feature", bp.module.name, scope.entity, "--from-blueprint", bpFilePath];
        } else {
          cmd = ["new-module", bp.module.name, "--from-blueprint", bpFilePath];
        }

        const cmdId = executeCommand("scripe", cmd, io, { cwd: scripeRoot, module: bp.module.name });
        res.json({ success: true, id: cmdId });
      } catch (err) {
        res.status(500).json({ error: (err as Error).message });
      }
    });

    // GET /api/codegen/blueprints
    router.get("/codegen/blueprints", (_req: Request, res: Response) => {
      try {
        if (!existsSync(blueprintsDir)) {
          res.json([]);
          return;
        }
        const entries = readdirSync(blueprintsDir).filter((f) => f.endsWith(".blueprint.json"));
        const blueprints = entries.map((file) => {
          try {
            const raw = JSON.parse(readFileSync(join(blueprintsDir, file), "utf-8").replace(/^\uFEFF/, ""));
            return upgradeBlueprint(raw);
          } catch {
            return null;
          }
        }).filter(Boolean);
        res.json(blueprints);
      } catch (err) {
        res.status(500).json({ error: (err as Error).message });
      }
    });

    // GET /api/codegen/blueprints/:module
    router.get("/codegen/blueprints/:module", (req: Request, res: Response) => {
      try {
        const modName = req.params.module;
        const bpFile = join(blueprintsDir, `${modName}.blueprint.json`);
        const layoutFile = join(blueprintsDir, `${modName}.layout.json`);

        if (!existsSync(bpFile)) {
          res.status(404).json({ error: `Blueprint for module "${modName}" not found.` });
          return;
        }

        const rawBp = JSON.parse(readFileSync(bpFile, "utf-8").replace(/^\uFEFF/, ""));
        const blueprint = upgradeBlueprint(rawBp);

        let layout = null;
        if (existsSync(layoutFile)) {
          try {
            layout = JSON.parse(readFileSync(layoutFile, "utf-8").replace(/^\uFEFF/, ""));
          } catch {
            layout = null;
          }
        }

        res.json({ blueprint, layout });
      } catch (err) {
        res.status(500).json({ error: (err as Error).message });
      }
    });
  }
}
