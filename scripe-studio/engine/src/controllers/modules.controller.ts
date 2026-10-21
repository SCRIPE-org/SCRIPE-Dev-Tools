// ─── Modules Controller ───────────────────────────────────────────
// CRUD operations for backend/frontend modules, features, and bg-services.

import type { Request, Response } from "express";
import type { IController, ControllerContext } from "../interfaces/index.js";
import { scanModules, scanPermissions, scanEndpoints, scanAllFrontendModules, scanFeatures, scanRichEndpoints } from "../services/solution-scanner.js";
import { executeCommand } from "../services/cli-executor.js";
import { getPreference, setPreference } from "../services/database.js";
import { sanitizeArg, sanitizeArgs, validateIdentifier, sanitizeOptional, sanitizeProperties } from "../utils/sanitize.js";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

export class ModulesController implements IController {
  readonly name = "Modules";

  /** Read frontend-mappings with auto-migration from old string format to string[] format */
  private getMappings(): Record<string, string[]> {
    const raw = getPreference("frontend-mappings");
    if (!raw) return {};
    try {
      const parsed = JSON.parse(raw);
      let needsMigration = false;
      const result: Record<string, string[]> = {};
      for (const [key, value] of Object.entries(parsed)) {
        if (typeof value === "string") {
          result[key] = [value];
          needsMigration = true;
        } else if (Array.isArray(value)) {
          result[key] = value as string[];
        }
      }
      if (needsMigration) {
        setPreference("frontend-mappings", JSON.stringify(result));
      }
      return result;
    } catch { return {}; }
  }

  register({ router, io, scripeRoot, backendRoot }: ControllerContext): void {

    // List all modules
    router.get("/modules", (_req: Request, res: Response) => {
      const mappings = this.getMappings();
      const modules = scanModules(backendRoot, Object.keys(mappings).length > 0 ? mappings : undefined);
      res.json(modules);
    });

    // List all available frontend modules
    router.get("/frontend-modules", (_req: Request, res: Response) => {
      const modules = scanAllFrontendModules(scripeRoot);
      const mappings = this.getMappings();
      const reverseMap: Record<string, string> = {};
      for (const [backend, frontends] of Object.entries(mappings)) {
        for (const fe of frontends) {
          reverseMap[fe] = backend;
        }
      }
      const enriched = modules.map(m => ({ ...m, mappedTo: reverseMap[m.name] ?? null }));
      res.json(enriched);
    });

    // Get frontend mapping for a specific backend module
    router.get("/modules/:name/frontend-mapping", (req: Request, res: Response) => {
      try {
        const moduleName = String(req.params.name);
        const mappings = this.getMappings();
        res.json({ backendModule: moduleName, frontendModules: mappings[moduleName] ?? [] });
      } catch (err: any) { res.status(500).json({ error: err.message }); }
    });

    // Update frontend mapping for a backend module
    router.put("/modules/:name/frontend-mapping", (req: Request, res: Response) => {
      try {
        const moduleName = String(req.params.name);
        const { frontendModule, action } = req.body;
        const mappings = this.getMappings();

        let previousOwner: string | null = null;

        if (action === "clear") {
          delete mappings[moduleName];
        } else if (action === "remove" && frontendModule) {
          if (mappings[moduleName]) {
            mappings[moduleName] = mappings[moduleName].filter(f => f !== frontendModule);
            if (mappings[moduleName].length === 0) delete mappings[moduleName];
          }
        } else if (frontendModule && typeof frontendModule === "string") {
          // Steal from previous owner if already mapped
          for (const [backend, frontends] of Object.entries(mappings)) {
            if (backend !== moduleName && frontends.includes(frontendModule)) {
              previousOwner = backend;
              mappings[backend] = frontends.filter(f => f !== frontendModule);
              if (mappings[backend].length === 0) delete mappings[backend];
              break;
            }
          }
          if (!mappings[moduleName]) mappings[moduleName] = [];
          if (!mappings[moduleName].includes(frontendModule)) {
            mappings[moduleName].push(frontendModule);
          }
        }

        setPreference("frontend-mappings", JSON.stringify(mappings));
        res.json({ success: true, backendModule: moduleName, frontendModules: mappings[moduleName] ?? [], previousOwner });
      } catch (err: any) { res.status(500).json({ error: err.message }); }
    });

    // List all permissions
    router.get("/permissions", (_req: Request, res: Response) => {
      const permissions = scanPermissions(backendRoot);
      res.json(permissions);
    });

    // List all features
    router.get("/features", (_req: Request, res: Response) => {
      const features = scanFeatures(backendRoot);
      res.json(features);
    });

    // List all API endpoints (supports ?force=true query parameter to force live resync)
    router.get("/endpoints", async (req: Request, res: Response) => {
      try {
        const force = req.query.force === "true";
        const endpoints = await scanRichEndpoints(scripeRoot, backendRoot, force);
        res.json(endpoints);
      } catch (err: any) {
        res.status(500).json({ error: err.message });
      }
    });

    // Create module
    router.post("/modules/create", (req: Request, res: Response) => {
      const {
        name, backendOnly, frontendOnly, withNoEntity, withWebhooks, entity, dryRun, noCache, noCleanerBgService, noCustomFields,
        workspaceType, contextScope, featureFlag, colorHue, homeRoute, platformHomeRoute, requiredPermission, entities, blueprint
      } = req.body;
      if (!name || typeof name !== "string" || !/^[A-Za-z][A-Za-z0-9]*$/.test(name)) {
        res.status(400).json({ error: "Module name must be alphanumeric and start with a letter" });
        return;
      }
      // Multi-entity blueprint: accept full BlueprintV1 or entities[] array → temp blueprint + --from-blueprint
      let blueprintFile: string | undefined;
      const blueprintsDir = join(scripeRoot, ".scripe", "blueprints");
      if (blueprint && typeof blueprint === "object" && Array.isArray(blueprint.entities) && blueprint.entities.length > 0) {
        try {
          if (!dryRun) {
            mkdirSync(blueprintsDir, { recursive: true });
            const persistedBpPath = join(blueprintsDir, `${name}.blueprint.json`);
            writeFileSync(persistedBpPath, JSON.stringify(blueprint, null, 2) + "\n", "utf8");
            blueprintFile = persistedBpPath;
          } else {
            const dir = mkdtempSync(join(tmpdir(), "scripe-bp-"));
            blueprintFile = join(dir, ".scripe-blueprint.json");
            writeFileSync(blueprintFile, JSON.stringify(blueprint, null, 2), "utf8");
          }
        } catch (err: any) {
          res.status(400).json({ error: err.message });
          return;
        }
      } else if (Array.isArray(entities) && entities.length > 0) {
        try {
          const bpEntities = entities.map((e: any, i: number) => ({
            name: validateIdentifier(String(e?.name ?? ""), `entity #${i + 1} name`),
            properties: Array.isArray(e?.properties) ? e.properties : sanitizeProperties(e?.properties),
            paradigm: e?.paradigm === "standard" || e?.paradigm === "anemic" ? e.paradigm : e?.paradigm === "ddd" ? "ddd" : undefined,
            options: e?.options && typeof e.options === "object" ? e.options : undefined,
            stateMachine: e?.stateMachine && typeof e.stateMachine === "object" ? e.stateMachine : undefined,
            relations: Array.isArray(e?.relations) ? e.relations : undefined,
            indexes: Array.isArray(e?.indexes) ? e.indexes : undefined,
            endpoints: Array.isArray(e?.endpoints) ? e.endpoints : undefined,
            security: e?.security && typeof e.security === "object" ? e.security : undefined,
            enterprise: e?.enterprise && typeof e.enterprise === "object" ? e.enterprise : undefined,
            ui: e?.ui && typeof e.ui === "object" ? e.ui : undefined,
            locales: e?.locales && typeof e.locales === "object" ? e.locales : undefined,
          }));
          const bp = {
            version: 1,
            module: name,
            workspaceType: workspaceType || undefined,
            contextScope: contextScope || undefined,
            featureFlag: featureFlag || undefined,
            colorHue: colorHue !== undefined && colorHue !== "" ? Number(colorHue) : undefined,
            entities: bpEntities,
          };
          if (!dryRun) {
            mkdirSync(blueprintsDir, { recursive: true });
            const persistedBpPath = join(blueprintsDir, `${name}.blueprint.json`);
            writeFileSync(persistedBpPath, JSON.stringify(bp, null, 2) + "\n", "utf8");
            blueprintFile = persistedBpPath;
          } else {
            const dir = mkdtempSync(join(tmpdir(), "scripe-bp-"));
            blueprintFile = join(dir, ".scripe-blueprint.json");
            writeFileSync(blueprintFile, JSON.stringify(bp, null, 2), "utf8");
          }
        } catch (err: any) {
          res.status(400).json({ error: err.message });
          return;
        }
      }
      const args = ["new-module", name];
      if (blueprintFile) args.push("--from-blueprint", `"${blueprintFile}"`);
      if (backendOnly) args.push("--backend-only");
      if (frontendOnly) args.push("--frontend-only");
      if (withNoEntity) args.push("--with-no-entity");
      if (withWebhooks) args.push("--with-webhooks");
      if (entity && typeof entity === "string" && /^[A-Za-z][A-Za-z0-9]*$/.test(entity)) args.push("--entity", entity);
      if (dryRun) args.push("--dry-run");
      if (noCache) args.push("--no-cache");
      if (noCleanerBgService) args.push("--no-cleaner-bg-service");
      if (noCustomFields) args.push("--no-custom-fields");

      const wt = sanitizeOptional(workspaceType, "workspace type");
      if (wt) args.push("--workspace-type", wt);

      const cs = sanitizeOptional(contextScope, "context scope");
      if (cs) args.push("--context-scope", cs);

      const ff = sanitizeOptional(featureFlag, "feature flag");
      if (ff) args.push("--feature-flag", ff);

      const ch = sanitizeOptional(colorHue, "color hue");
      if (ch) args.push("--color-hue", ch);

      const hr = sanitizeOptional(homeRoute, "home route");
      if (hr) args.push("--home-route", hr);

      const phr = sanitizeOptional(platformHomeRoute, "platform home route");
      if (phr) args.push("--platform-home-route", phr);

      const rp = sanitizeOptional(requiredPermission, "required permission");
      if (rp) args.push("--required-permission", rp);

      const id = executeCommand("scripe", args, io, { cwd: scripeRoot, module: name as string });
      res.json({ id });
    });

    // Add feature to module
    router.post("/modules/:name/add-feature", (req: Request, res: Response) => {
      try {
        const {
          entity, properties, withWebhooks, backendOnly, frontendOnly, noController, noCache, noCleanerBgService, noCustomFields, dryRun,
          requiresTenantContext, requiresPlatformContext, featureFlag, paradigm, stateMachine, blueprint
        } = req.body;
        const moduleName = validateIdentifier(String(req.params.name), "module name");
        const safeEntity = sanitizeArg(String(entity), "entity name");
        const safeProps = sanitizeProperties(properties);

        let blueprintFile: string | undefined;
        if (blueprint && typeof blueprint === "object" && Array.isArray(blueprint.entities)) {
          try {
            if (!dryRun) {
              const targetBpPath = join(backendRoot, "src", "Modules", moduleName, ".scripe-blueprint.json");
              const centralBpDir = join(scripeRoot, ".scripe", "blueprints");
              const centralBpPath = join(centralBpDir, `${moduleName}.blueprint.json`);
              let finalBp = blueprint;
              const existingSource = existsSync(centralBpPath) ? centralBpPath : existsSync(targetBpPath) ? targetBpPath : undefined;
              if (existingSource) {
                try {
                  const existing = JSON.parse(readFileSync(existingSource, "utf8"));
                  if (Array.isArray(existing.entities)) {
                    const byName = new Map<string, any>();
                    for (const ex of existing.entities) {
                      if (ex?.name) byName.set(ex.name, ex);
                    }
                    for (const inc of blueprint.entities) {
                      if (inc?.name) byName.set(inc.name, inc);
                    }
                    finalBp = { ...existing, ...blueprint, entities: Array.from(byName.values()) };
                  }
                } catch {
                  // Overwrite if existing blueprint is unreadable
                }
              }
              mkdirSync(dirname(targetBpPath), { recursive: true });
              writeFileSync(targetBpPath, JSON.stringify(finalBp, null, 2), "utf8");
              mkdirSync(centralBpDir, { recursive: true });
              writeFileSync(centralBpPath, JSON.stringify(finalBp, null, 2) + "\n", "utf8");
              blueprintFile = centralBpPath;
            } else {
              const dir = mkdtempSync(join(tmpdir(), "scripe-bp-"));
              blueprintFile = join(dir, ".scripe-blueprint.json");
              writeFileSync(blueprintFile, JSON.stringify(blueprint, null, 2), "utf8");
            }
          } catch {
            // Non-fatal if directory doesn't exist yet
          }
        }

        const args = ["new-feature", moduleName, safeEntity, "-p", `"${safeProps}"`];
        if (blueprintFile) args.push("--from-blueprint", `"${blueprintFile}"`);
        if (backendOnly) args.push("--backend-only");
        if (frontendOnly) args.push("--frontend-only");
        if (noController) args.push("--no-controller");
        if (noCache) args.push("--no-cache");
        if (noCleanerBgService) args.push("--no-cleaner-bg-service");
        if (noCustomFields) args.push("--no-custom-fields");
        if (withWebhooks) args.push("--with-webhooks");
        if (dryRun) args.push("--dry-run");
        if (requiresTenantContext) args.push("--requires-tenant-context");
        if (requiresPlatformContext) args.push("--requires-platform-context");
        const ff = sanitizeOptional(featureFlag, "feature flag");
        if (ff) args.push("--feature-flag", ff);
        if (paradigm === "ddd" || paradigm === "standard") args.push("--paradigm", paradigm);
        if (stateMachine && typeof stateMachine === "object" && stateMachine.field && Array.isArray(stateMachine.transitions) && stateMachine.transitions.length > 0) {
          const smSpec = `${validateIdentifier(String(stateMachine.field), "state machine field")}:${stateMachine.transitions
            .filter((t: any) => t?.action && Array.isArray(t?.from) && t.from.length > 0 && t?.to)
            .map((t: any) => `${validateIdentifier(String(t.action), "action")}=${t.from.map((f: string) => validateIdentifier(String(f), "state")).join("|")}~${validateIdentifier(String(t.to), "target state")}`)
            .join("/")}`;
          if (smSpec.includes("=")) args.push("--state-machine", `"${smSpec}"`);
        } else if (typeof stateMachine === "string" && stateMachine.trim()) {
          args.push("--state-machine", `"${stateMachine.replace(/["`$;&<>]/g, "")}"`);
        }

        const id = executeCommand("scripe", args, io, { cwd: scripeRoot, module: moduleName });
        res.json({ id });
      } catch (err: any) {
        res.status(400).json({ error: err.message });
      }
    });

    // Delete module
    router.delete("/modules/:name", (req: Request, res: Response) => {
      try {
        const moduleName = validateIdentifier(String(req.params.name), "module name");
        const args = ["remove-module", moduleName, "--confirm"];
        const id = executeCommand("scripe", args, io, { cwd: scripeRoot, module: moduleName });
        res.json({ id });
      } catch (err: any) {
        res.status(400).json({ error: err.message });
      }
    });

    // Delete feature from module
    router.delete("/modules/:name/features/:entity", (req: Request, res: Response) => {
      try {
        const moduleName = validateIdentifier(String(req.params.name), "module name");
        const entity = sanitizeArg(String(req.params.entity), "entity name");
        const args = ["remove-feature", moduleName, entity, "--confirm"];
        const id = executeCommand("scripe", args, io, { cwd: scripeRoot, module: moduleName });
        res.json({ id });
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });

    // Add background service to module
    router.post("/modules/:name/add-bg-service", (req: Request, res: Response) => {
      try {
        const moduleName = validateIdentifier(String(req.params.name), "module name");
        const args = ["add-bg-service", moduleName];
        const id = executeCommand("scripe", args, io, { cwd: scripeRoot, module: moduleName });
        res.json({ id });
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });

    // Remove background service from module
    router.delete("/modules/:name/bg-service", (req: Request, res: Response) => {
      try {
        const moduleName = validateIdentifier(String(req.params.name), "module name");
        const args = ["remove-bg-service", moduleName, "--confirm"];
        const id = executeCommand("scripe", args, io, { cwd: scripeRoot, module: moduleName });
        res.json({ id });
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });
  }
}
