/**
 * .scripe-blueprint.json — portable description of a module and its 1..N entities.
 * Shared format between `scripe new-module --from-blueprint` and SCRIPE Studio.
 *
 * Per-entity optional extras (all ignored by older readers):
 *   paradigm      "ddd" | "standard"
 *   icon          lucide icon name (Studio navigation)
 *   options       enterprise toggles { webhooks, cache, customFields, multiTenant, ... }
 *   stateMachine  { field, transitions: [{ action, from[], to }] }
 */

import { readFileSync, writeFileSync } from "node:fs";
import { toPascalCase } from "./naming.js";
import { formatStateMachine, type StateMachine } from "./state-machine.js";

export interface EntityOptions {
      webhooks?: boolean;
      cache?: boolean;
      customFields?: boolean;
      multiTenant?: boolean;
      auditTrail?: boolean;
      softDelete?: boolean;
      outbox?: boolean;
      dataExchange?: boolean;
}

export interface EntityBlueprint {
      name: string;
      /** CLI property DSL, e.g. "Title:string:required:max(200),Amount:decimal" */
      properties: string;
      paradigm?: "ddd" | "standard";
      icon?: string;
      options?: EntityOptions;
      stateMachine?: StateMachine;
      /** Studio-only lossless property AST (passed through untouched) */
      propertiesAst?: unknown[];
}

export interface ModuleBlueprint {
      version: 1;
      module: string;
      workspaceType?: "Module" | "User";
      contextScope?: "TenantOnly" | "PlatformOnly" | "Both";
      featureFlag?: string;
      colorHue?: number;
      icon?: string;
      entities: EntityBlueprint[];
}

const PASCAL = /^[A-Z][A-Za-z0-9]*$/;
const IDENT = /^[A-Za-z][A-Za-z0-9]*$/;
const OPTION_KEYS = ["webhooks", "cache", "customFields", "multiTenant", "auditTrail", "softDelete", "outbox", "dataExchange"] as const;

function validateStateMachineShape(name: string, raw: unknown): StateMachine {
      const sm = raw as Record<string, unknown>;
      if (!sm || typeof sm.field !== "string" || !IDENT.test(sm.field) || !Array.isArray(sm.transitions) || sm.transitions.length === 0) {
            throw new Error(`Entity '${name}': 'stateMachine' needs a field and at least one transition`);
      }
      const transitions = sm.transitions.map((t, i) => {
            const tr = t as Record<string, unknown>;
            if (!tr || typeof tr.action !== "string" || !IDENT.test(tr.action)) throw new Error(`Entity '${name}': transition #${i + 1} has an invalid 'action'`);
            if (!Array.isArray(tr.from) || tr.from.length === 0 || tr.from.some((f) => typeof f !== "string" || !IDENT.test(f))) {
                  throw new Error(`Entity '${name}': transition '${tr.action}' has invalid 'from' states`);
            }
            if (typeof tr.to !== "string" || !IDENT.test(tr.to)) throw new Error(`Entity '${name}': transition '${tr.action}' has an invalid 'to' state`);
            return { action: tr.action, from: tr.from as string[], to: tr.to };
      });
      return { field: sm.field, transitions };
}

export function validateBlueprint(raw: unknown): ModuleBlueprint {
      if (!raw || typeof raw !== "object") throw new Error("Blueprint must be a JSON object");
      const b = raw as Record<string, unknown>;
      if (b.version !== 1) throw new Error("Unsupported blueprint version (expected 1)");
      if (typeof b.module !== "string" || !b.module.trim()) throw new Error("Blueprint 'module' is required");
      if (!Array.isArray(b.entities)) throw new Error("Blueprint 'entities' must be an array");
      if (b.workspaceType !== undefined && b.workspaceType !== "Module" && b.workspaceType !== "User") {
            throw new Error("Blueprint workspaceType must be Module or User");
      }
      if (b.colorHue !== undefined && (typeof b.colorHue !== "number" || b.colorHue < 0 || b.colorHue > 360)) {
            throw new Error("Blueprint 'colorHue' must be 0-360");
      }
      const seen = new Set<string>();
      const entities: EntityBlueprint[] = b.entities.map((e, i) => {
            const ent = e as Record<string, unknown>;
            if (!ent || typeof ent.name !== "string") throw new Error(`Entity #${i + 1}: 'name' is required`);
            const name = toPascalCase(ent.name);
            if (!PASCAL.test(name)) throw new Error(`Entity #${i + 1}: invalid name '${ent.name}'`);
            if (seen.has(name)) throw new Error(`Duplicate entity '${name}'`);
            seen.add(name);
            if (typeof ent.properties !== "string" || !ent.properties.trim()) {
                  throw new Error(`Entity '${name}': 'properties' string is required`);
            }
            const out: EntityBlueprint = { name, properties: ent.properties };
            if (ent.paradigm !== undefined) {
                  if (ent.paradigm !== "ddd" && ent.paradigm !== "standard") throw new Error(`Entity '${name}': 'paradigm' must be ddd or standard`);
                  out.paradigm = ent.paradigm;
            }
            if (typeof ent.icon === "string") out.icon = ent.icon;
            if (ent.options !== undefined) {
                  if (!ent.options || typeof ent.options !== "object") throw new Error(`Entity '${name}': 'options' must be an object`);
                  const o = ent.options as Record<string, unknown>;
                  const options: EntityOptions = {};
                  for (const k of OPTION_KEYS) {
                        if (o[k] !== undefined) {
                              if (typeof o[k] !== "boolean") throw new Error(`Entity '${name}': option '${k}' must be boolean`);
                              options[k] = o[k] as boolean;
                        }
                  }
                  out.options = options;
            }
            if (ent.stateMachine !== undefined) out.stateMachine = validateStateMachineShape(name, ent.stateMachine);
            if (Array.isArray(ent.propertiesAst)) out.propertiesAst = ent.propertiesAst;
            return out;
      });
      return {
            version: 1,
            module: toPascalCase(b.module),
            workspaceType: b.workspaceType as ModuleBlueprint["workspaceType"],
            contextScope: b.contextScope as ModuleBlueprint["contextScope"],
            featureFlag: b.featureFlag as string | undefined,
            colorHue: b.colorHue as number | undefined,
            icon: typeof b.icon === "string" ? b.icon : undefined,
            entities,
      };
}

/** Map a blueprint entity to `new-feature` options. */
export function entityToFeatureOptions(entity: EntityBlueprint): {
      withWebhooks?: boolean;
      noCache?: boolean;
      noCustomFields?: boolean;
      requiresTenantContext?: boolean;
      importExport?: boolean;
      paradigm?: string;
      stateMachine?: string;
} {
      const o = entity.options ?? {};
      return {
            withWebhooks: o.webhooks === true ? true : undefined,
            noCache: o.cache === false ? true : undefined,
            noCustomFields: o.customFields === false ? true : undefined,
            requiresTenantContext: o.multiTenant === true ? true : undefined,
            importExport: o.dataExchange === true ? true : undefined,
            paradigm: entity.paradigm,
            stateMachine: entity.stateMachine ? formatStateMachine(entity.stateMachine) : undefined,
      };
}

export function loadBlueprint(file: string): ModuleBlueprint {
      let text: string;
      try {
            text = readFileSync(file, "utf8").replace(/^\uFEFF/, "");
      } catch (e) {
            throw new Error(`Cannot read blueprint '${file}': ${(e as Error).message}`);
      }
      let parsed: unknown;
      try {
            parsed = JSON.parse(text);
      } catch (e) {
            throw new Error(`Blueprint '${file}' is not valid JSON: ${(e as Error).message}`);
      }
      return validateBlueprint(parsed);
}

export function saveBlueprint(file: string, blueprint: ModuleBlueprint): void {
      writeFileSync(file, JSON.stringify(validateBlueprint(blueprint), null, 2) + "\n", "utf8");
}
