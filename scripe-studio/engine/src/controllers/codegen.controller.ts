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
  type PropertyType,
  type PropertySpec,
} from "@scripe/codegen";
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

function computeUnifiedDiff(relPath: string, beforeText: string, afterText: string): string {
  const beforeLines = beforeText.replace(/\r\n/g, "\n").split("\n");
  const afterLines = afterText.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [`--- a/${relPath}`, `+++ b/${relPath}`];
  const maxLen = Math.max(beforeLines.length, afterLines.length);
  let start = 0;
  while (start < maxLen && beforeLines[start] === afterLines[start]) start++;
  let endBefore = beforeLines.length - 1;
  let endAfter = afterLines.length - 1;
  while (endBefore >= start && endAfter >= start && beforeLines[endBefore] === afterLines[endAfter]) {
    endBefore--;
    endAfter--;
  }
  const ctxStart = Math.max(0, start - 2);
  const ctxEndBefore = Math.min(beforeLines.length - 1, endBefore + 2);
  const ctxEndAfter = Math.min(afterLines.length - 1, endAfter + 2);
  out.push(
    `@@ -${ctxStart + 1},${Math.max(0, ctxEndBefore - ctxStart + 1)} +${ctxStart + 1},${Math.max(0, ctxEndAfter - ctxStart + 1)} @@`,
  );
  for (let i = ctxStart; i < start; i++) {
    out.push(` ${beforeLines[i]}`);
  }
  for (let i = start; i <= endBefore; i++) {
    out.push(`-${beforeLines[i]}`);
  }
  for (let i = start; i <= endAfter; i++) {
    out.push(`+${afterLines[i]}`);
  }
  for (let i = endAfter + 1; i <= ctxEndAfter; i++) {
    out.push(` ${afterLines[i]}`);
  }
  return out.join("\n");
}

export class CodegenController implements IController {
  readonly name = "Codegen";

  register({ router, io, scripeRoot, backendRoot }: ControllerContext): void {
    const blueprintsDir = join(scripeRoot, ".scripe", "blueprints");

    const getKnownModules = (): string[] | undefined => {
      try {
        const modulesDir = join(backendRoot, "src", "Modules");
        if (!existsSync(modulesDir)) return undefined;
        return readdirSync(modulesDir, { withFileTypes: true })
          .filter((d) => d.isDirectory())
          .map((d) => d.name);
      } catch {
        return undefined;
      }
    };

    // POST /api/codegen/preview
    router.post("/codegen/preview", (req: Request, res: Response) => {
      try {
        const { blueprint: rawBp, scope, targetEntity } = req.body;
        if (!rawBp) {
          res.status(400).json({ error: "Missing 'blueprint' in request body." });
          return;
        }

        const bp: BlueprintV1 = upgradeBlueprint(rawBp);
        const knownModules = getKnownModules();
        const diagnostics: Diagnostic[] = validateBlueprint(bp, knownModules ? { knownModules } : undefined);
        const hasErrors = diagnostics.some((d: Diagnostic) => d.severity === "error");

        const featureEntity = (scope?.kind === "feature" && scope?.entity) ? scope.entity : targetEntity;
        const output = featureEntity ? renderFeature(bp, featureEntity) : renderModule(bp);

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
          diff:
            f.status === "MODIFIED" && f.beforeContent !== undefined
              ? computeUnifiedDiff(f.path, f.beforeContent, f.content)
              : undefined,
        }));

        const wiringIntents: Array<{ targetFile: string; action: string; preview: string }> = [];

        // Process wiring intents
        for (const intent of output.wiring) {
          const relPath = getWiringIntentPath(intent, DEFAULT_LAYOUT);
          const fullPath = resolve(scripeRoot, relPath);
          let diffPreview = "";
          if (existsSync(fullPath)) {
            try {
              const beforeContent = readFileSync(fullPath, "utf-8");
              const afterContent = applyWiringIntentToContent(intent, beforeContent);
              if (afterContent !== beforeContent) {
                diffPreview = computeUnifiedDiff(relPath, beforeContent, afterContent);
                files.push({
                  path: relPath,
                  status: "MODIFIED",
                  content: afterContent,
                  beforeContent,
                  diff: diffPreview,
                });
              }
            } catch {
              // Ignore disk read error for preview
            }
          }
          wiringIntents.push({
            targetFile: relPath,
            action: intent.kind,
            preview: diffPreview,
          });
        }

        const erdMermaid = renderErd(bp);

        res.json({
          valid: !hasErrors,
          diagnostics,
          files,
          erdMermaid,
          wiringIntents,
        });
      } catch (err) {
        res.status(500).json({ error: (err as Error).message });
      }
    });

    // POST /api/codegen/apply
    router.post("/codegen/apply", async (req: Request, res: Response) => {
      try {
        const { blueprint: rawBp, layout, scope, targetEntity, dryRun } = req.body;
        if (!rawBp) {
          res.status(400).json({ error: "Missing 'blueprint' in request body." });
          return;
        }

        const bp: BlueprintV1 = upgradeBlueprint(rawBp);
        const knownModules = getKnownModules();
        const diagnostics: Diagnostic[] = validateBlueprint(bp, knownModules ? { knownModules } : undefined);
        if (diagnostics.some((d: Diagnostic) => d.severity === "error")) {
          res.status(400).json({ error: "Blueprint validation failed.", diagnostics });
          return;
        }

        const featureEntity = (scope?.kind === "feature" && scope?.entity) ? scope.entity : targetEntity;
        const output = featureEntity ? renderFeature(bp, featureEntity) : renderModule(bp);
        const filesWritten = output.files.map((f) => f.path);
        const filesModified = output.wiring.map((w) => getWiringIntentPath(w, DEFAULT_LAYOUT));
        const appliedFiles = [...filesWritten, ...filesModified];

        mkdirSync(blueprintsDir, { recursive: true });
        const bpFilePath = join(blueprintsDir, `${bp.module.name}.blueprint.json`);
        if (!dryRun) {
          writeFileSync(bpFilePath, JSON.stringify(bp, null, 2) + "\n", "utf-8");

          if (layout) {
            const layoutFilePath = join(blueprintsDir, `${bp.module.name}.layout.json`);
            writeFileSync(layoutFilePath, JSON.stringify(layout, null, 2) + "\n", "utf-8");
          }
        } else if (!existsSync(bpFilePath)) {
          writeFileSync(bpFilePath, JSON.stringify(bp, null, 2) + "\n", "utf-8");
        }

        const cmd: string[] = featureEntity
          ? ["new-feature", bp.module.name, featureEntity, "--from-blueprint", bpFilePath]
          : ["new-module", bp.module.name, "--from-blueprint", bpFilePath];
        if (dryRun) {
          cmd.push("--dry-run");
        }

        const cmdId = executeCommand("scripe", cmd, io, { cwd: scripeRoot, module: bp.module.name });
        res.json({
          success: true,
          id: cmdId,
          blueprintPath: bpFilePath,
          filesWritten,
          filesModified,
          appliedFiles,
          diagnostics,
          message: dryRun
            ? `Dry-run started for ${bp.module.name}`
            : `Applying blueprint for ${bp.module.name}`,
        });
      } catch (err) {
        res.status(500).json({ error: (err as Error).message });
      }
    });

    const loadOrSynthesizeBlueprint = (modName: string): BlueprintV1 | null => {
      const bpFile = join(blueprintsDir, `${modName}.blueprint.json`);
      if (existsSync(bpFile)) {
        try {
          const rawBp = JSON.parse(readFileSync(bpFile, "utf-8").replace(/^\uFEFF/, ""));
          return upgradeBlueprint(rawBp);
        } catch {
          // Fall through to module directory inspection
        }
      }

      const modDir = join(scripeRoot, "SCRIPE-Backend", "src", "Modules", modName);
      const legacyBpFile = join(modDir, ".scripe-blueprint.json");
      if (existsSync(legacyBpFile)) {
        try {
          const rawBp = JSON.parse(readFileSync(legacyBpFile, "utf-8").replace(/^\uFEFF/, ""));
          return upgradeBlueprint(rawBp);
        } catch {
          // Fall through to C# entity synthesis
        }
      }

      if (!existsSync(modDir)) {
        return null;
      }

      // Inspect Enums in module
      const enumsMap: Map<string, { isFlags: boolean; values: string[] }> = new Map();
      const enumSearchDirs = [
        join(modDir, `${modName}.Domain`, "Enums"),
        join(modDir, `${modName}.Domain`, "Entities"),
      ];
      for (const dir of enumSearchDirs) {
        if (!existsSync(dir)) continue;
        const csFiles = readdirSync(dir).filter((f) => f.endsWith(".cs"));
        for (const file of csFiles) {
          try {
            const content = readFileSync(join(dir, file), "utf-8");
            const enumMatches = content.matchAll(/(?:\[Flags\]\s*)?public\s+enum\s+(\w+)\s*\{([^}]+)\}/gs);
            for (const em of enumMatches) {
              const fullDecl = em[0];
              const enumName = em[1];
              const enumBody = em[2];
              const isFlags = fullDecl.includes("[Flags]");
              const values: string[] = [];
              for (const line of enumBody.split("\n")) {
                const cleaned = line.replace(/\/\/.*$/, "").replace(/\/\*.*?\*\//g, "").trim();
                const m = cleaned.match(/^([A-Za-z_]\w*)\s*(?:=\s*[^,]+)?(?:,|$)/);
                if (m) {
                  if (isFlags && m[1] === "None") continue;
                  values.push(m[1]);
                }
              }
              if (values.length > 0) {
                enumsMap.set(enumName, { isFlags, values });
              }
            }
          } catch {
            // Ignore parse errors
          }
        }
      }

      const entitiesDir = join(modDir, `${modName}.Domain`, "Entities");
      const baseFields = new Set([
        "Id",
        "TenantId",
        "CreatedAt",
        "CreatedBy",
        "UpdatedAt",
        "UpdatedBy",
        "DeletedAt",
        "DeletedBy",
        "IsDeleted",
        "RowVersion",
        "DomainEvents",
      ]);

      const entities: BlueprintV1["entities"] = [];
      if (existsSync(entitiesDir)) {
        const csFiles = readdirSync(entitiesDir).filter(
          (f) => f.endsWith(".cs") && !f.endsWith(".StateMachine.cs")
        );
        for (const csFile of csFiles) {
          const entityName = csFile.replace(/\.cs$/, "");
          const src = readFileSync(join(entitiesDir, csFile), "utf-8");
          const isDdd = /:\s*AggregateRoot\b/.test(src);
          const properties: PropertySpec[] = [];

          const configPath = join(
            modDir,
            `${modName}.Infrastructure`,
            "Persistence",
            "Configurations",
            `${entityName}Configuration.cs`
          );
          let configSrc = "";
          if (existsSync(configPath)) {
            try {
              configSrc = readFileSync(configPath, "utf-8");
            } catch {
              configSrc = "";
            }
          }

          const propRegex = /public\s+(?!virtual\b|static\b|const\b|override\b)([\w<>?]+)\s+(\w+)\s*\{\s*get;/g;
          for (const match of src.matchAll(propRegex)) {
            const rawType = match[1].replace(/\?$/, "");
            const isNullable = match[1].endsWith("?");
            const propName = match[2];
            if (baseFields.has(propName)) continue;
            if (
              rawType.startsWith("ICollection<") ||
              rawType.startsWith("IReadOnlyCollection<") ||
              rawType.startsWith("IReadOnlyList<") ||
              rawType.startsWith("List<")
            ) {
              continue;
            }

            const knownEnum = enumsMap.get(rawType);
            const mappedType: PropertyType =
              knownEnum
                ? "enum"
                : rawType === "string"
                ? "string"
                : rawType === "int" || rawType === "long" || rawType === "short"
                ? "int"
                : rawType === "decimal" || rawType === "double" || rawType === "float"
                ? "decimal"
                : rawType === "bool"
                ? "bool"
                : rawType === "DateTime" || rawType === "DateTimeOffset"
                ? "datetime"
                : rawType === "Guid"
                ? "guid"
                : "string";

            let maxLength: number | undefined;
            let precision: [number, number] | undefined;
            let unique: boolean | undefined;
            let requiredFromConfig: boolean | undefined;

            if (configSrc) {
              const propPattern = new RegExp(`builder\\.Property\\(\\s*\\w+\\s*=>\\s*\\w+\\.${propName}\\s*\\)([^;]+);`, "s");
              const propMatch = configSrc.match(propPattern);
              if (propMatch) {
                const chain = propMatch[1];
                const maxMatch = chain.match(/\\.HasMaxLength\\((\\d+)\\)/);
                if (maxMatch) maxLength = parseInt(maxMatch[1], 10);

                const precMatch = chain.match(/\\.HasPrecision\\((\\d+)(?:,\\s*(\\d+))?\\)/);
                if (precMatch) {
                  precision = [parseInt(precMatch[1], 10), precMatch[2] ? parseInt(precMatch[2], 10) : 2];
                }

                if (chain.includes(".IsRequired(")) {
                  const reqArg = chain.match(/\\.IsRequired\\((\\w+)?\\)/);
                  if (!reqArg || reqArg[1] === undefined || reqArg[1] === "true") {
                    requiredFromConfig = true;
                  } else if (reqArg[1] === "false") {
                    requiredFromConfig = false;
                  }
                } else if (chain.includes(".IsRequired()")) {
                  requiredFromConfig = true;
                }
              }

              const uniqueIndexRegex = new RegExp(`builder\\.HasIndex\\([^)]*\\b${propName}\\b[^)]*\\)[^;]*\\.IsUnique\\(\\)`, "s");
              if (uniqueIndexRegex.test(configSrc)) {
                unique = true;
              }
            }

            const isReq = requiredFromConfig !== undefined ? requiredFromConfig : !isNullable;

            properties.push({
              name: propName,
              type: mappedType,
              required: isReq,
              isNullable: !isReq,
              ...(maxLength !== undefined ? { maxLength } : {}),
              ...(precision ? { precision } : {}),
              ...(unique ? { unique: true, indexed: true } : {}),
              ...(knownEnum ? { enumValues: knownEnum.values, isFlags: knownEnum.isFlags } : {}),
            });
          }

          if (properties.length === 0) {
            properties.push({ name: "Name", type: "string", required: true });
          }

          entities.push({
            name: entityName,
            paradigm: isDdd ? "ddd" : "anemic",
            properties,
          });
        }
      }

      if (entities.length === 0) {
        entities.push({
          name: `${modName}Item`,
          paradigm: "ddd",
          properties: [{ name: "Name", type: "string", required: true }],
        });
      }

      return {
        version: 1,
        source: "imported",
        module: {
          name: modName,
          stack: "full",
        },
        entities,
      };
    };

    // GET /api/codegen/blueprints
    router.get("/codegen/blueprints", (_req: Request, res: Response) => {
      try {
        const modules: Record<string, BlueprintV1> = {};
        const blueprints: BlueprintV1[] = [];

        if (existsSync(blueprintsDir)) {
          const entries = readdirSync(blueprintsDir).filter((f) => f.endsWith(".blueprint.json"));
          for (const file of entries) {
            try {
              const raw = JSON.parse(readFileSync(join(blueprintsDir, file), "utf-8").replace(/^\uFEFF/, ""));
              const bp = upgradeBlueprint(raw);
              modules[bp.module.name] = bp;
              blueprints.push(bp);
            } catch {
              // Skip invalid blueprint file
            }
          }
        }

        const backendModsDir = join(scripeRoot, "SCRIPE-Backend", "src", "Modules");
        if (existsSync(backendModsDir)) {
          const modDirs = readdirSync(backendModsDir, { withFileTypes: true })
            .filter((d) => d.isDirectory())
            .map((d) => d.name);
          for (const modName of modDirs) {
            if (!modules[modName]) {
              const synth = loadOrSynthesizeBlueprint(modName);
              if (synth) {
                modules[modName] = synth;
                blueprints.push(synth);
              }
            }
          }
        }

        res.json({ modules, blueprints });
      } catch (err) {
        res.status(500).json({ error: (err as Error).message });
      }
    });

    // GET /api/codegen/blueprints/:module
    router.get("/codegen/blueprints/:module", (req: Request, res: Response) => {
      try {
        const modName = String(req.params.module ?? "");
        const layoutFile = join(blueprintsDir, `${modName}.layout.json`);

        const blueprint = loadOrSynthesizeBlueprint(modName);
        if (!blueprint) {
          res.status(404).json({ error: `Blueprint for module "${modName}" not found.` });
          return;
        }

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

    // GET /api/codegen/entities/:module/:entity
    router.get("/codegen/entities/:module/:entity", (req: Request, res: Response) => {
      try {
        const modName = String(req.params.module ?? "");
        const entityName = String(req.params.entity ?? "");

        const blueprint = loadOrSynthesizeBlueprint(modName);
        if (!blueprint) {
          res.status(404).json({ error: `Module "${modName}" not found.` });
          return;
        }

        const entitySpec = blueprint.entities.find(
          (e) => e.name.toLowerCase() === entityName.toLowerCase()
        );
        if (!entitySpec) {
          res.status(404).json({ error: `Entity "${entityName}" not found in module "${modName}".` });
          return;
        }

        const modDir = join(scripeRoot, "SCRIPE-Backend", "src", "Modules", modName);
        const entityFilePath = join(modDir, `${modName}.Domain`, "Entities", `${entitySpec.name}.cs`);
        const configFilePath = join(
          modDir,
          `${modName}.Infrastructure`,
          "Persistence",
          "Configurations",
          `${entitySpec.name}Configuration.cs`
        );

        let entitySource = "";
        if (existsSync(entityFilePath)) {
          try {
            entitySource = readFileSync(entityFilePath, "utf-8");
          } catch {
            entitySource = "";
          }
        }

        let configurationSource = "";
        if (existsSync(configFilePath)) {
          try {
            configurationSource = readFileSync(configFilePath, "utf-8");
          } catch {
            configurationSource = "";
          }
        }

        res.json({
          module: modName,
          entity: entitySpec,
          properties: entitySpec.properties,
          sourceCode: entitySource,
          configurationCode: configurationSource,
        });
      } catch (err) {
        res.status(500).json({ error: (err as Error).message });
      }
    });
  }
}
