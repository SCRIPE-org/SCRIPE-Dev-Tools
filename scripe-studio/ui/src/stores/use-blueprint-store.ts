import { create } from "zustand";
import {
  type BlueprintV1,
  type EntitySpec,
  type PropertySpec,
  type RelationSpec,
  type ModuleSpec,
  type Diagnostic,
  validateBlueprint,
  upgradeBlueprint,
  addEntity as codegenAddEntity,
  updateEntity as codegenUpdateEntity,
  removeEntity as codegenRemoveEntity,
  addOrUpdateRelation as codegenAddOrUpdateRelation,
  removeRelation as codegenRemoveRelation,
  normalizeManyToMany as codegenNormalizeManyToMany,
} from "@scripe/codegen";

export interface NodePosition {
  x: number;
  y: number;
}

export interface BlueprintLayout {
  nodes: Record<string, NodePosition>;
}

export interface BlueprintStoreState {
  blueprint: BlueprintV1;
  workspaceModules: Record<string, BlueprintV1>;
  layout: BlueprintLayout;
  activeEntityName: string | null;
  diagnostics: Diagnostic[];
  past: BlueprintV1[];
  future: BlueprintV1[];

  // Actions
  setBlueprint: (bp: BlueprintV1) => void;
  setWorkspaceModules: (modules: Record<string, BlueprintV1>) => void;
  setActiveEntity: (name: string | null) => void;
  setModuleMeta: (meta: Partial<ModuleSpec>) => void;
  addEntity: (entity: EntitySpec) => void;
  updateEntity: (name: string, updates: Partial<EntitySpec>) => void;
  removeEntity: (name: string) => void;
  addProperty: (entityName: string, prop: PropertySpec) => void;
  updateProperty: (entityName: string, propName: string, updates: Partial<PropertySpec>) => void;
  removeProperty: (entityName: string, propName: string) => void;
  addOrUpdateRelation: (entityName: string, rel: RelationSpec) => void;
  removeRelation: (entityName: string, relName: string) => void;
  normalizeManyToMany: (sourceEntity: string, targetEntity: string, relationName?: string) => void;
  updateNodePosition: (entityName: string, pos: NodePosition) => void;
  updateLayout: (layout: BlueprintLayout) => void;
  undo: () => void;
  redo: () => void;
  loadPreset: (bp: BlueprintV1) => void;
  importJson: (json: string) => void;
  exportJson: () => string;
  loadFromStorage: (moduleName: string) => void;
}

const DEFAULT_BLUEPRINT: BlueprintV1 = {
  version: 1,
  module: {
    name: "Products",
    stack: "full",
  },
  entities: [
    {
      name: "Product",
      paradigm: "ddd",
      properties: [
        { name: "Name", type: "string", required: true, maxLength: 200 },
        { name: "Sku", type: "string", required: true, unique: true },
        { name: "Price", type: "decimal", required: true },
      ],
      relations: [],
    },
  ],
};

const STORAGE_PREFIX = "scripe:blueprint:";

function pushHistory(state: BlueprintStoreState, newBp: BlueprintV1) {
  const past = [...state.past, state.blueprint].slice(-50);
  const diagnostics = validateBlueprint(newBp);
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(`${STORAGE_PREFIX}${newBp.module.name}`, JSON.stringify(newBp));
    }
  } catch {
    // Ignore storage quota
  }
  return {
    blueprint: newBp,
    diagnostics,
    past,
    future: [],
  };
}

export const useBlueprintStore = create<BlueprintStoreState>((set, get) => ({
  blueprint: DEFAULT_BLUEPRINT,
  workspaceModules: {},
  layout: { nodes: {} },
  activeEntityName: "Product",
  diagnostics: validateBlueprint(DEFAULT_BLUEPRINT),
  past: [],
  future: [],

  setBlueprint: (bp) => {
    const s = get();
    set(pushHistory(s, bp));
  },

  setWorkspaceModules: (modules) => set({ workspaceModules: modules }),

  setActiveEntity: (name) => set({ activeEntityName: name }),

  setModuleMeta: (meta) => {
    const s = get();
    const newBp: BlueprintV1 = {
      ...s.blueprint,
      module: {
        ...s.blueprint.module,
        ...meta,
      },
    };
    set(pushHistory(s, newBp));
  },

  addEntity: (entity) => {
    const s = get();
    const newBp = codegenAddEntity(s.blueprint, entity);
    set({
      ...pushHistory(s, newBp),
      activeEntityName: entity.name,
    });
  },

  updateEntity: (name, updates) => {
    const s = get();
    const newBp = codegenUpdateEntity(s.blueprint, name, updates);
    set(pushHistory(s, newBp));
  },

  removeEntity: (name) => {
    const s = get();
    const newBp = codegenRemoveEntity(s.blueprint, name);
    const activeEntityName = s.activeEntityName === name ? (newBp.entities[0]?.name ?? null) : s.activeEntityName;
    set({
      ...pushHistory(s, newBp),
      activeEntityName,
    });
  },

  addProperty: (entityName, prop) => {
    const s = get();
    const ent = s.blueprint.entities.find((e) => e.name === entityName);
    if (!ent) return;
    const newBp = codegenUpdateEntity(s.blueprint, entityName, {
      properties: [...ent.properties, prop],
    });
    set(pushHistory(s, newBp));
  },

  updateProperty: (entityName, propName, updates) => {
    const s = get();
    const ent = s.blueprint.entities.find((e) => e.name === entityName);
    if (!ent) return;
    const newProps = ent.properties.map((p) => (p.name === propName ? { ...p, ...updates } : p));
    const newBp = codegenUpdateEntity(s.blueprint, entityName, {
      properties: newProps,
    });
    set(pushHistory(s, newBp));
  },

  removeProperty: (entityName, propName) => {
    const s = get();
    const ent = s.blueprint.entities.find((e) => e.name === entityName);
    if (!ent) return;
    const newProps = ent.properties.filter((p) => p.name !== propName);
    const newBp = codegenUpdateEntity(s.blueprint, entityName, {
      properties: newProps,
    });
    set(pushHistory(s, newBp));
  },

  addOrUpdateRelation: (entityName, rel) => {
    const s = get();
    const newBp = codegenAddOrUpdateRelation(s.blueprint, entityName, rel);
    set(pushHistory(s, newBp));
  },

  removeRelation: (entityName, relName) => {
    const s = get();
    const newBp = codegenRemoveRelation(s.blueprint, entityName, relName);
    set(pushHistory(s, newBp));
  },

  normalizeManyToMany: (sourceEntity, targetEntity, relationName) => {
    const s = get();
    const newBp = codegenNormalizeManyToMany(s.blueprint, sourceEntity, targetEntity, {
      joinEntityName: relationName,
    });
    set(pushHistory(s, newBp));
  },

  updateNodePosition: (entityName, pos) => {
    const s = get();
    set({
      layout: {
        nodes: {
          ...s.layout.nodes,
          [entityName]: pos,
        },
      },
    });
  },

  updateLayout: (layout) => set({ layout }),

  undo: () => {
    const s = get();
    if (s.past.length === 0) return;
    const previous = s.past[s.past.length - 1];
    const newPast = s.past.slice(0, -1);
    set({
      blueprint: previous,
      diagnostics: validateBlueprint(previous),
      past: newPast,
      future: [s.blueprint, ...s.future],
    });
  },

  redo: () => {
    const s = get();
    if (s.future.length === 0) return;
    const next = s.future[0];
    const newFuture = s.future.slice(1);
    set({
      blueprint: next,
      diagnostics: validateBlueprint(next),
      past: [...s.past, s.blueprint],
      future: newFuture,
    });
  },

  loadPreset: (bp) => {
    const s = get();
    const upgraded = upgradeBlueprint(bp);
    set({
      ...pushHistory(s, upgraded),
      activeEntityName: upgraded.entities[0]?.name ?? null,
    });
  },

  importJson: (json) => {
    const s = get();
    try {
      const parsed = JSON.parse(json);
      const upgraded = upgradeBlueprint(parsed);
      set({
        ...pushHistory(s, upgraded),
        activeEntityName: upgraded.entities[0]?.name ?? null,
      });
    } catch (e) {
      throw new Error(`Invalid blueprint JSON: ${(e as Error).message}`);
    }
  },

  exportJson: () => {
    const s = get();
    return JSON.stringify(s.blueprint, null, 2);
  },

  loadFromStorage: (moduleName) => {
    try {
      if (typeof window !== "undefined" && window.localStorage) {
        const item = window.localStorage.getItem(`${STORAGE_PREFIX}${moduleName}`);
        if (item) {
          const parsed = JSON.parse(item);
          const bp = upgradeBlueprint(parsed);
          set({
            blueprint: bp,
            diagnostics: validateBlueprint(bp),
            activeEntityName: bp.entities[0]?.name ?? null,
            past: [],
            future: [],
          });
        }
      }
    } catch {
      // Storage unavailable
    }
  },
}));
