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
  type RelationSpec,
  type DeleteBehavior,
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

function isEntityEqual(a: any, b: any): boolean {
  if (!a || !b) return false;
  if (String(a.name).toLowerCase() !== String(b.name).toLowerCase()) return false;

  const normParadigm = (p?: string) => (p === "standard" || p === "anemic" ? "anemic" : "ddd");
  if (normParadigm(a.paradigm) !== normParadigm(b.paradigm)) return false;

  const getEntityPropMap = (ent: any) => {
    const map = new Map<
      string,
      {
        type: string;
        required?: boolean;
        unique?: boolean;
        maxLength?: number;
        precision?: [number, number];
        defaultValue?: string;
        enumValues?: string[];
      }
    >();
    for (const p of ent.properties || []) {
      map.set(String(p.name).toLowerCase(), {
        type: p.type === "FK" ? "guid" : String(p.type).toLowerCase(),
        required: p.required !== undefined ? Boolean(p.required) : undefined,
        unique: Boolean(p.unique),
        maxLength: p.maxLength,
        precision: Array.isArray(p.precision) ? [p.precision[0], p.precision[1]] : undefined,
        defaultValue: p.defaultValue !== undefined ? String(p.defaultValue) : undefined,
        enumValues: Array.isArray(p.enumValues) ? [...p.enumValues].sort() : undefined,
      });
    }
    for (const r of ent.relations || []) {
      const fkName = (r.name.endsWith("Id") ? r.name : `${r.name}Id`).toLowerCase();
      if (!map.has(fkName)) {
        map.set(fkName, {
          type: "guid",
          required: r.required !== undefined ? Boolean(r.required) : undefined,
          unique: false,
        });
      }
    }
    return map;
  };

  const propMapA = getEntityPropMap(a);
  const propMapB = getEntityPropMap(b);

  if (propMapA.size !== propMapB.size) return false;

  for (const [name, pa] of propMapA) {
    const pb = propMapB.get(name);
    if (!pb) return false;
    if (pa.type !== pb.type) return false;
    if (pa.required !== undefined && pb.required !== undefined && pa.required !== pb.required) {
      return false;
    }
    if (pa.unique !== pb.unique) return false;
    if ((pa.maxLength ?? null) !== (pb.maxLength ?? null)) return false;
    if (JSON.stringify(pa.precision ?? null) !== JSON.stringify(pb.precision ?? null)) return false;
    if ((pa.defaultValue ?? null) !== (pb.defaultValue ?? null)) return false;
    if (JSON.stringify(pa.enumValues ?? null) !== JSON.stringify(pb.enumValues ?? null)) return false;
  }

  // Check relations
  const getRelMap = (ent: any) => {
    const map = new Map<string, { target: string; kind?: string; required?: boolean; onDelete?: string }>();
    for (const r of ent.relations || []) {
      const targetEnt = typeof r.target === "string" ? r.target : r.target?.entity || "";
      map.set(String(r.name).toLowerCase(), {
        target: String(targetEnt).toLowerCase(),
        kind: r.kind,
        required: r.required !== undefined ? Boolean(r.required) : undefined,
        onDelete: r.onDelete,
      });
    }
    return map;
  };

  const relMapA = getRelMap(a);
  const relMapB = getRelMap(b);
  if (relMapA.size !== relMapB.size) return false;
  for (const [rName, ra] of relMapA) {
    const rb = relMapB.get(rName);
    if (!rb) return false;
    if (ra.target !== rb.target) return false;
    if (ra.kind && rb.kind && ra.kind !== rb.kind) return false;
    if (ra.required !== undefined && rb.required !== undefined && ra.required !== rb.required) return false;
    if (ra.onDelete && rb.onDelete && ra.onDelete !== rb.onDelete) return false;
  }

  // Check enterprise: only flag if explicit non-default customizations exist
  const hasEnterpriseCustomization = (ent: any) => {
    const ep = ent?.enterprise;
    if (!ep) return false;
    return (
      ep.webhooks === true ||
      ep.cache === false ||
      ep.customFields === false ||
      ep.auditTrail === false ||
      ep.softDelete === false ||
      ep.multiTenant === false ||
      ep.outbox === false ||
      ep.optimisticConcurrency === true
    );
  };

  if (hasEnterpriseCustomization(a) !== hasEnterpriseCustomization(b)) return false;

  if (a.stateMachine || b.stateMachine) {
    if (JSON.stringify(a.stateMachine || {}) !== JSON.stringify(b.stateMachine || {})) return false;
  }

  if (a.indexes || b.indexes) {
    if (JSON.stringify(a.indexes || []) !== JSON.stringify(b.indexes || [])) return false;
  }

  return true;
}

function isModuleLevelFile(filePath: string): boolean {
  const norm = filePath.replace(/\\/g, "/");
  const fileName = norm.split("/").pop() || "";
  return (
    norm.includes("Persistence/Migrations/") ||
    fileName.endsWith("DbContext.cs") ||
    fileName.endsWith("ModuleSeeder.cs") ||
    fileName.endsWith("MenuProvider.cs") ||
    fileName.endsWith("ModuleRegistration.cs") ||
    fileName.endsWith(".csproj") ||
    fileName.endsWith(".sln") ||
    norm.includes("/core/locales/") ||
    fileName === "di.ts" ||
    fileName === "index.ts"
  );
}

function detectFileEntity(filePath: string, entities: Array<{ name: string }>): string | null {
  if (isModuleLevelFile(filePath)) return null;
  const norm = filePath.replace(/\\/g, "/");
  const fileName = norm.split("/").pop() || "";

  // Sort entities longest-name-first to avoid prefix collisions (e.g. Venue vs VenueProfile)
  const sortedEntities = [...entities].sort((a, b) => b.name.length - a.name.length);

  for (const ent of sortedEntities) {
    const kebab = ent.name
      .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
      .replace(/([A-Z])([A-Z][a-z])/g, "$1-$2")
      .toLowerCase();
    if (
      fileName.includes(ent.name) ||
      norm.includes(`/${kebab}/`) ||
      fileName.startsWith(`${kebab}.`) ||
      fileName.startsWith(`${kebab}-`)
    ) {
      return ent.name;
    }
  }
  return null;
}

function findConfigurationPath(modDir: string, modName: string, entityName: string): string {
  const c1 = join(modDir, `${modName}.Infrastructure`, "Persistence", "EntityConfigurations", `${entityName}Configuration.cs`);
  if (existsSync(c1)) return c1;
  const c2 = join(modDir, `${modName}.Infrastructure`, "Persistence", "Configurations", `${entityName}Configuration.cs`);
  return c2;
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

    const resolveModuleLayout = (modName: string) => {
      const kebab = modName
        .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
        .replace(/([A-Z])([A-Z][a-z])/g, "$1-$2")
        .toLowerCase();
      const directPath = join(scripeRoot, "SCRIPE-Frontend", "src", "modules", kebab);
      const sharedPath = join(scripeRoot, "SCRIPE-Frontend", "src", "modules", "shared", kebab);
      let feModPath = `SCRIPE-Frontend/src/modules/${kebab}`;
      if (existsSync(directPath)) {
        feModPath = `SCRIPE-Frontend/src/modules/${kebab}`;
      } else if (existsSync(sharedPath)) {
        feModPath = `SCRIPE-Frontend/src/modules/shared/${kebab}`;
      }
      return {
        ...DEFAULT_LAYOUT,
        frontendModulePath: () => feModPath,
      };
    };

    // POST /api/codegen/preview
    router.post("/codegen/preview", (req: Request, res: Response) => {
      try {
        const { blueprint: rawBp, scope, targetEntity } = req.body;
        const rawBaseline = req.body.baselineBlueprint ?? req.body.baseline;
        if (!rawBp) {
          res.status(400).json({ error: "Missing 'blueprint' in request body." });
          return;
        }

        const bp: BlueprintV1 = upgradeBlueprint(rawBp);
        const knownModules = getKnownModules();
        const diagnostics: Diagnostic[] = validateBlueprint(bp, knownModules ? { knownModules } : undefined);
        const hasErrors = diagnostics.some((d: Diagnostic) => d.severity === "error");

        const layout = resolveModuleLayout(bp.module.name);
        const featureEntity = (scope?.kind === "feature" && scope?.entity) ? scope.entity : targetEntity;
        const output = featureEntity ? renderFeature(bp, featureEntity, layout) : renderModule(bp, layout);

        const baselineBp: BlueprintV1 | null = rawBaseline
          ? upgradeBlueprint(rawBaseline)
          : loadOrSynthesizeBlueprint(bp.module.name);

        const baselineEntityMap = new Map<string, any>();
        if (baselineBp && Array.isArray(baselineBp.entities)) {
          for (const be of baselineBp.entities) {
            baselineEntityMap.set(be.name.toLowerCase(), be);
          }
        }

        const draftEntityMap = new Map<string, any>();
        for (const de of bp.entities) {
          draftEntityMap.set(de.name.toLowerCase(), de);
        }

        const hasAnyEntityChanges =
          bp.entities.some((de) => {
            const be = baselineEntityMap.get(de.name.toLowerCase());
            return !be || !isEntityEqual(de, be);
          }) ||
          (baselineBp?.entities || []).some((be) => !draftEntityMap.has(be.name.toLowerCase()));

        const files: Array<{
          path: string;
          status: "NEW" | "MODIFIED" | "UNCHANGED" | "DELETED";
          content: string;
          beforeContent?: string;
          diff?: string;
        }> = [];

        for (const f of output.files) {
          const fullPath = resolve(scripeRoot, f.path);
          const fileExistsOnDisk = existsSync(fullPath);
          const matchedEntityName = (f as any).entity || detectFileEntity(f.path, bp.entities);
          const draftEnt = matchedEntityName ? draftEntityMap.get(matchedEntityName.toLowerCase()) : null;
          const baselineEnt = matchedEntityName ? baselineEntityMap.get(matchedEntityName.toLowerCase()) : null;

          const isNewEntity = matchedEntityName ? !baselineEnt : false;
          const isEntityUnchanged = matchedEntityName
            ? (baselineEnt ? isEntityEqual(draftEnt, baselineEnt) : false)
            : !hasAnyEntityChanges;

          if (isEntityUnchanged) {
            if (fileExistsOnDisk) {
              try {
                const diskContent = readFileSync(fullPath, "utf-8");
                files.push({
                  path: f.path,
                  status: "UNCHANGED",
                  content: diskContent,
                  beforeContent: diskContent,
                });
              } catch {
                files.push({
                  path: f.path,
                  status: "UNCHANGED",
                  content: f.content,
                  beforeContent: f.content,
                });
              }
            } else {
              // Existing entity / file, but specific generated file is not on disk (architecture gap)
              if (matchedEntityName && baselineEnt) {
                diagnostics.push({
                  code: "ARCH_FILE_MISSING",
                  severity: "warning",
                  message: `File "${f.path}" does not exist on disk for existing entity "${matchedEntityName}".`,
                  path: f.path,
                  entity: matchedEntityName,
                });
              }
              files.push({
                path: f.path,
                status: "UNCHANGED",
                content: f.content,
                beforeContent: f.content,
              });
            }
          } else if (isNewEntity) {
            files.push({
              path: f.path,
              status: "NEW",
              content: f.content,
              diff: computeUnifiedDiff(f.path, "", f.content),
            });
          } else if (matchedEntityName) {
            // Modified entity
            if (fileExistsOnDisk) {
              try {
                const diskContent = readFileSync(fullPath, "utf-8");
                const normDisk = diskContent.replace(/\r\n/g, "\n");
                const normRender = f.content.replace(/\r\n/g, "\n");
                if (normDisk.trim() === normRender.trim()) {
                  files.push({
                    path: f.path,
                    status: "UNCHANGED",
                    content: diskContent,
                    beforeContent: diskContent,
                  });
                } else {
                  files.push({
                    path: f.path,
                    status: "MODIFIED",
                    content: f.content,
                    beforeContent: diskContent,
                    diff: computeUnifiedDiff(f.path, diskContent, f.content),
                  });
                }
              } catch {
                files.push({
                  path: f.path,
                  status: "MODIFIED",
                  content: f.content,
                  diff: computeUnifiedDiff(f.path, "", f.content),
                });
              }
            } else {
              files.push({
                path: f.path,
                status: "NEW",
                content: f.content,
                diff: computeUnifiedDiff(f.path, "", f.content),
              });
            }
          } else {
            // Module-level file in an existing module: keep unchanged (wiring intents will update if needed)
            if (fileExistsOnDisk) {
              try {
                const diskContent = readFileSync(fullPath, "utf-8");
                files.push({
                  path: f.path,
                  status: "UNCHANGED",
                  content: diskContent,
                  beforeContent: diskContent,
                });
              } catch {
                files.push({
                  path: f.path,
                  status: "UNCHANGED",
                  content: f.content,
                  beforeContent: f.content,
                });
              }
            } else {
              files.push({
                path: f.path,
                status: "UNCHANGED",
                content: f.content,
                beforeContent: f.content,
              });
            }
          }
        }

        // Check for deleted entities (in baselineBp but missing in draft bp)
        if (baselineBp && Array.isArray(baselineBp.entities)) {
          for (const be of baselineBp.entities) {
            if (!draftEntityMap.has(be.name.toLowerCase())) {
              try {
                const delOutput = renderFeature(baselineBp, be.name, layout);
                for (const df of delOutput.files) {
                  const dfFullPath = resolve(scripeRoot, df.path);
                  if (existsSync(dfFullPath)) {
                    const diskContent = readFileSync(dfFullPath, "utf-8");
                    files.push({
                      path: df.path,
                      status: "DELETED",
                      content: "",
                      beforeContent: diskContent,
                      diff: computeUnifiedDiff(df.path, diskContent, ""),
                    });
                  }
                }
              } catch {
                // Ignore render error for deleted entity
              }
            }
          }
        }

        const wiringIntents: Array<{ targetFile: string; action: string; preview: string }> = [];

        // Process wiring intents only when there are actual entity changes in the module
        if (hasAnyEntityChanges) {
          for (const intent of output.wiring) {
            const relPath = getWiringIntentPath(intent, layout);
            const fullPath = resolve(scripeRoot, relPath);
            let diffPreview = "";
            if (existsSync(fullPath)) {
              try {
                const beforeContent = readFileSync(fullPath, "utf-8");
                const afterContent = applyWiringIntentToContent(intent, beforeContent);
                const normBefore = beforeContent.replace(/\r\n/g, "\n");
                const normAfter = afterContent.replace(/\r\n/g, "\n");
                if (normBefore.trim() !== normAfter.trim()) {
                  diffPreview = computeUnifiedDiff(relPath, beforeContent, afterContent);
                  const existingIdx = files.findIndex((f) => f.path === relPath);
                  if (existingIdx >= 0) {
                    files[existingIdx] = {
                      path: relPath,
                      status: "MODIFIED",
                      content: afterContent,
                      beforeContent,
                      diff: diffPreview,
                    };
                  } else {
                    files.push({
                      path: relPath,
                      status: "MODIFIED",
                      content: afterContent,
                      beforeContent,
                      diff: diffPreview,
                    });
                  }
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
        }

        const summary = {
          new: files.filter((f) => f.status === "NEW").length,
          modified: files.filter((f) => f.status === "MODIFIED").length,
          deleted: files.filter((f) => f.status === "DELETED").length,
          unchanged: files.filter((f) => f.status === "UNCHANGED").length,
          totalChanges: files.filter((f) => f.status !== "UNCHANGED").length,
        };

        const erdMermaid = renderErd(bp);

        res.json({
          valid: !hasErrors,
          diagnostics,
          files,
          summary,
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

        const effectiveLayout = layout || resolveModuleLayout(bp.module.name);
        const featureEntity = (scope?.kind === "feature" && scope?.entity) ? scope.entity : targetEntity;
        const output = featureEntity ? renderFeature(bp, featureEntity, effectiveLayout) : renderModule(bp, effectiveLayout);
        const filesWritten = output.files.map((f) => f.path);
        const filesModified = output.wiring.map((w) => getWiringIntentPath(w, effectiveLayout));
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

    const scanEntityRelations = (
      entityName: string,
      src: string,
      configSrc: string | undefined,
      knownEntityMap: Map<string, string>,
      baseFields: Set<string>
    ): RelationSpec[] => {
      const relations: RelationSpec[] = [];
      const seenRelNames = new Set<string>();

      // 1. Scan Configurations/{entityName}Configuration.cs for EF Core relationships
      if (configSrc) {
        const relMatches = configSrc.matchAll(
          /builder\s*\.\s*HasOne(?:\s*<\s*(\w+)\s*>\s*\([^)]*\)|\s*\(\s*(?:\w+\s*=>\s*\w+\.)?(\w+)\s*\))\s*\.\s*(WithMany|WithOne)\s*\([^)]*\)\s*\.\s*HasForeignKey(?:<[^>]+>)?\s*\(\s*(?:\w+\s*=>\s*\w+\.)?(\w+)\s*\)(?:[^;]*?\.OnDelete\s*\(\s*DeleteBehavior\.(\w+)\s*\))?/gs
        );
        for (const rm of relMatches) {
          const genericTarget = rm[1];
          const navTarget = rm[2];
          const cardinalityMethod = rm[3];
          const fkProp = rm[4];
          const onDeleteStr = rm[5] as DeleteBehavior | undefined;

          let targetCandidate = genericTarget || "";
          if (!targetCandidate && navTarget) {
            targetCandidate = navTarget.replace(/Navigation$/, "");
          }
          if (!targetCandidate && fkProp?.endsWith("Id")) {
            targetCandidate = fkProp.slice(0, -2);
          }

          const canonicalTarget = knownEntityMap.get(targetCandidate.toLowerCase());
          if (canonicalTarget) {
            const relName = navTarget || (fkProp?.endsWith("Id") ? fkProp.slice(0, -2) : canonicalTarget);
            if (!seenRelNames.has(relName.toLowerCase())) {
              seenRelNames.add(relName.toLowerCase());
              relations.push({
                id: `rel-${entityName}-${relName}`,
                name: relName,
                sourceEntity: entityName,
                target: { entity: canonicalTarget },
                kind: cardinalityMethod === "WithOne" ? "OneToOne" : "ManyToOne",
                required: true,
                onDelete: onDeleteStr || "Restrict",
                navigationProperty: navTarget || relName,
              });
            }
          }
        }
      }

      // 2. Scan entity C# source for Guid foreign key properties e.g. PriceBookVersionId
      if (src) {
        const fkPropertyRegex = /public\s+Guid(\?)?\s+(\w+Id)\s*\{\s*get;/g;
        for (const fkm of src.matchAll(fkPropertyRegex)) {
          const isNullableFk = Boolean(fkm[1]);
          const fkPropName = fkm[2];
          if (baseFields.has(fkPropName)) continue;
          if (fkPropName.endsWith("Id")) {
            const candidate = fkPropName.slice(0, -2);
            const canonicalTarget = knownEntityMap.get(candidate.toLowerCase());
            if (canonicalTarget) {
              if (!seenRelNames.has(candidate.toLowerCase())) {
                seenRelNames.add(candidate.toLowerCase());
                relations.push({
                  id: `rel-${entityName}-${candidate}`,
                  name: candidate,
                  sourceEntity: entityName,
                  target: { entity: canonicalTarget },
                  kind: "ManyToOne",
                  required: !isNullableFk,
                  onDelete: "Restrict",
                  navigationProperty: `${candidate}Navigation`,
                });
              }
            }
          }
        }

        // 3. Scan entity C# source for navigation properties
        const navPropRegex = /public\s+virtual\s+(\w+)(\?)?\s+(\w+)\s*\{\s*get;/g;
        for (const nm of src.matchAll(navPropRegex)) {
          const targetType = nm[1];
          const isNullableNav = Boolean(nm[2]);
          const navName = nm[3];
          const canonicalTarget = knownEntityMap.get(targetType.toLowerCase());
          if (canonicalTarget) {
            const relName = navName.replace(/Navigation$/, "") || canonicalTarget;
            if (!seenRelNames.has(relName.toLowerCase())) {
              seenRelNames.add(relName.toLowerCase());
              relations.push({
                id: `rel-${entityName}-${relName}`,
                name: relName,
                sourceEntity: entityName,
                target: { entity: canonicalTarget },
                kind: "ManyToOne",
                required: !isNullableNav,
                onDelete: "Restrict",
                navigationProperty: navName,
              });
            }
          }
        }
      }

      return relations;
    };

    const enrichBlueprintRelationsFromDisk = (modName: string, bp: BlueprintV1): BlueprintV1 => {
      const modDir = join(scripeRoot, "SCRIPE-Backend", "src", "Modules", modName);
      if (!existsSync(modDir)) return bp;

      const entitiesDir = join(modDir, `${modName}.Domain`, "Entities");
      if (!existsSync(entitiesDir)) return bp;

      const knownEntityMap = new Map<string, string>();
      for (const ent of bp.entities) {
        knownEntityMap.set(ent.name.toLowerCase(), ent.name);
      }
      const baseFields = new Set(["Id", "TenantId", "DepartmentId", "CreatedBy", "CreatedAt", "UpdatedBy", "UpdatedAt", "DeletedBy", "DeletedAt"]);

      let modified = false;
      for (const entity of bp.entities) {
        if (!entity.relations || entity.relations.length === 0) {
          const entityFile = join(entitiesDir, `${entity.name}.cs`);
          const configFile = findConfigurationPath(modDir, modName, entity.name);
          const src = existsSync(entityFile) ? readFileSync(entityFile, "utf-8") : "";
          const configSrc = existsSync(configFile) ? readFileSync(configFile, "utf-8") : "";

          const scanned = scanEntityRelations(entity.name, src, configSrc, knownEntityMap, baseFields);
          if (scanned.length > 0) {
            entity.relations = scanned;
            modified = true;
          }
        }

        // Prune any property that collides with relation name (rel.name + "Id")
        if (entity.relations && entity.relations.length > 0 && entity.properties) {
          const relFkNames = new Set(entity.relations.map((r) => `${r.name}Id`.toLowerCase()));
          const origLen = entity.properties.length;
          const filtered = entity.properties.filter((p) => !relFkNames.has(p.name.toLowerCase()));
          if (filtered.length > 0) {
            entity.properties = filtered;
            if (entity.properties.length !== origLen) {
              modified = true;
            }
          } else {
            // Keep at least 1 property
            entity.properties = [{ name: "Name", type: "string", required: true }];
            modified = true;
          }
        }
      }

      if (modified) {
        const bpFile = join(blueprintsDir, `${modName}.blueprint.json`);
        try {
          writeFileSync(bpFile, JSON.stringify(bp, null, 2) + "\n", "utf-8");
        } catch {
          // Ignore write error
        }
      }

      return bp;
    };

    const loadOrSynthesizeBlueprint = (modName: string): BlueprintV1 | null => {
      const bpFile = join(blueprintsDir, `${modName}.blueprint.json`);
      if (existsSync(bpFile)) {
        try {
          const rawBp = JSON.parse(readFileSync(bpFile, "utf-8").replace(/^\uFEFF/, ""));
          const upgraded = upgradeBlueprint(rawBp);
          return enrichBlueprintRelationsFromDisk(modName, upgraded);
        } catch {
          // Fall through to module directory inspection
        }
      }

      const modDir = join(scripeRoot, "SCRIPE-Backend", "src", "Modules", modName);
      const legacyBpFile = join(modDir, ".scripe-blueprint.json");
      if (existsSync(legacyBpFile)) {
        try {
          const rawBp = JSON.parse(readFileSync(legacyBpFile, "utf-8").replace(/^\uFEFF/, ""));
          const upgraded = upgradeBlueprint(rawBp);
          return enrichBlueprintRelationsFromDisk(modName, upgraded);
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
        const knownEntityMap = new Map<string, string>();
        for (const csFile of csFiles) {
          const name = csFile.replace(/\.cs$/, "");
          knownEntityMap.set(name.toLowerCase(), name);
        }

        for (const csFile of csFiles) {
          const entityName = csFile.replace(/\.cs$/, "");
          const src = readFileSync(join(entitiesDir, csFile), "utf-8");
          const isDdd = /:\s*AggregateRoot\b/.test(src);
          const properties: PropertySpec[] = [];

          const configPath = findConfigurationPath(modDir, modName, entityName);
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

          const relations = scanEntityRelations(entityName, src, configSrc, knownEntityMap, baseFields);

          // Prune properties colliding with relations while ensuring properties.length >= 1
          if (relations.length > 0 && properties.length > 0) {
            const relFkNames = new Set(relations.map((r) => `${r.name}Id`.toLowerCase()));
            const filtered = properties.filter((p) => !relFkNames.has(p.name.toLowerCase()));
            if (filtered.length > 0) {
              properties.length = 0;
              properties.push(...filtered);
            }
          }

          entities.push({
            name: entityName,
            paradigm: isDdd ? "ddd" : "anemic",
            properties,
            relations: relations.length > 0 ? relations : undefined,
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
              const enriched = enrichBlueprintRelationsFromDisk(bp.module.name, bp);
              modules[enriched.module.name] = enriched;
              blueprints.push(enriched);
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
        const configFilePath = findConfigurationPath(modDir, modName, entitySpec.name);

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
