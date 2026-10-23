"use client";

import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import { useParams, useRouter } from "next/navigation";
import { motion } from "framer-motion";
import {
  ArrowLeft, Blocks, Server, Globe, Layers, Database, Plus, Hammer,
  WifiOff, FileCode, ChevronRight, X, Trash2, Loader2, Component,
  Layout, Eye, Workflow, BookOpen, Link2, Check, AlertTriangle, Filter,
  Download, Upload, FlaskConical, Zap, Search, Copy,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { engineApi, type ModuleInfo, type FrontendModuleDetail, type FrontendModuleEntry } from "@/lib/engine-client";
import { useEngine } from "@/hooks/use-engine";
import { useRunCommand } from "@/hooks/use-run-command";
import { ConfirmationDialog } from "@/components/confirmation-dialog";
import { serializeProperties } from "@/components/PropertyBuilder/PropertyBuilder";
import { EntityConfigBuilder } from "@/components/EntityBuilder/EntityConfigBuilder";
import { LiveIdePreview, generateCqrsDiagram, generateSqlDdl } from "@/components/LiveIdePreview/LiveIdePreview";
import {
  ENTITY_NAME_RE,
  downloadBlueprint,
  fromBlueprintJson,
  makeEntity,
  prop,
  toModuleBlueprint,
  entitiesFromBlueprint,
  type EntityDraft,
} from "@/lib/blueprint";
import { RelationsCanvas } from "@/components/RelationsCanvas";
import { renderErdMermaid, renderFeature, type ModuleBlueprint, type EntitySpec } from "@scripe/codegen";
import { useBlueprintStore } from "@/stores/use-blueprint-store";
import { toast } from "sonner";

function MermaidView({ source }: { source: string }) {
  const [svg, setSvg] = useState("");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const mermaid = (await import("mermaid")).default;
        mermaid.initialize({ startOnLoad: false, theme: "dark", securityLevel: "strict" });
        const id = `mmd-${Math.random().toString(36).slice(2)}`;
        const out = await mermaid.render(id, source);
        if (!cancelled) { setSvg(out.svg); setError(null); }
      } catch (e) {
        if (!cancelled) setError((e as Error).message);
      }
    })();
    return () => { cancelled = true; };
  }, [source]);
  if (error) {
    return <pre className="text-[11px] text-red-300 whitespace-pre-wrap p-3">Diagram render failed: {error}{"\n\n"}{source}</pre>;
  }
  // eslint-disable-next-line react/no-danger -- SVG produced by mermaid with securityLevel "strict"
  return <div className="p-3 overflow-auto [&_svg]:max-w-none w-full flex justify-center" dangerouslySetInnerHTML={{ __html: svg }} />;
}

type DetailTab = "entities" | "relations" | "frontend" | "actions";

const defaultEntities = (): EntityDraft[] => [
  makeEntity("Item", [
    prop("Title", "string"),
    prop("Amount", "decimal", { minValue: 0, format: "money", uiWidget: "CurrencyInput" }),
    prop("Status", "enum", { enumValues: ["Draft", "Active", "Archived"], defaultValue: "Draft", isIndexed: true, uiWidget: "Badge" }),
  ]),
];

export default function ModuleDetailPage() {
  const { name } = useParams<{ name: string }>();
  const router = useRouter();
  const { connected, enginePort } = useEngine({ pollInterval: 10_000 });
  const { run } = useRunCommand();
  const setStoreBlueprint = useBlueprintStore((s) => s.setBlueprint);
  const setStoreWorkspaceModules = useBlueprintStore((s) => s.setWorkspaceModules);
  const [module, setModule] = useState<ModuleInfo | null>(null);
  const [moduleBlueprint, setModuleBlueprint] = useState<ModuleBlueprint | null>(null);
  const [allModules, setAllModules] = useState<ModuleInfo[]>([]);
  const [allModuleNames, setAllModuleNames] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<DetailTab>("entities");
  const [entitySearch, setEntitySearch] = useState("");

  // Add Feature Studio 3.0 state
  const [showAddFeature, setShowAddFeature] = useState(false);
  const [featureEntities, setFeatureEntities] = useState<EntityDraft[]>(defaultEntities);
  const [featureScope, setFeatureScope] = useState<"full" | "backend" | "frontend">("full");
  const [featureNoController, setFeatureNoController] = useState(false);
  const [featureNoCleaner, setFeatureNoCleaner] = useState(false);
  const [featureDryRun, setFeatureDryRun] = useState(false);
  const [featureFlag, setFeatureFlag] = useState("");
  const [addingFeature, setAddingFeature] = useState(false);
  const [studioMode, setStudioMode] = useState<"add_feature" | "edit_entity" | "edit_schema">("add_feature");
  const [editingEntityName, setEditingEntityName] = useState<string | null>(null);
  const [baselineDrafts, setBaselineDrafts] = useState<EntityDraft[] | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Frontend mapping state (one backend → many frontends)
  const [frontendModules, setFrontendModules] = useState<FrontendModuleEntry[]>([]);
  const [mappedFrontends, setMappedFrontends] = useState<string[]>([]);
  const [mappingLoading, setMappingLoading] = useState(false);
  const [showPicker, setShowPicker] = useState(false);

  // Confirmation dialog for stolen modules
  const [stealConfirm, setStealConfirm] = useState<{ frontendModule: string; owner: string } | null>(null);

  // Interactive filter: which linked modules to show files for
  const [activeFilters, setActiveFilters] = useState<string[]>([]);

  // Confirmation dialogs
  const [removeFeatureTarget, setRemoveFeatureTarget] = useState<string | null>(null);
  const [showDeleteModule, setShowDeleteModule] = useState(false);

  // Full-screen Canvas modal state
  const [isFullCanvasOpen, setIsFullCanvasOpen] = useState(false);
  const [fullCanvasDiagram, setFullCanvasDiagram] = useState<"canvas" | "erd" | "cqrs">("canvas");
  const [copiedCanvasMermaid, setCopiedCanvasMermaid] = useState(false);

  // Inspect Entity modal state
  const [inspectingEntity, setInspectingEntity] = useState<string | null>(null);
  const [inspectTab, setInspectTab] = useState<"properties" | "entityCode" | "efConfig" | "sqlDdl">("properties");
  const [copiedInspectCode, setCopiedInspectCode] = useState(false);

  const toggleFilter = (feName: string) => {
    setActiveFilters(prev =>
      prev.includes(feName)
        ? prev.filter(f => f !== feName)
        : [...prev, feName]
    );
  };

  const createDefaultFeatureDraft = useCallback((existingNames: Set<string>): EntityDraft[] => {
    let baseName = "Order";
    if (existingNames.has(baseName.toLowerCase())) baseName = "Item";
    let count = 1;
    let candidate = baseName;
    while (existingNames.has(candidate.toLowerCase())) {
      candidate = `${baseName}${count++}`;
    }
    return [
      makeEntity(candidate, [
        prop("Title", "string"),
        prop("Amount", "decimal", { minValue: 0, format: "money", uiWidget: "CurrencyInput" }),
        prop("Status", "enum", { enumValues: ["Draft", "Active", "Archived"], defaultValue: "Draft", isIndexed: true, uiWidget: "Badge" }),
      ]),
    ];
  }, []);

  useEffect(() => {
    if (!name) return;
    if (showAddFeature) {
      setStoreBlueprint(
        toModuleBlueprint({
          module: name,
          workspaceType: "Module",
          contextScope: "TenantOnly",
          featureFlag: featureFlag.trim() || undefined,
          entities: featureEntities,
        })
      );
    } else if (moduleBlueprint) {
      setStoreBlueprint(moduleBlueprint);
    }
  }, [name, featureFlag, featureEntities, showAddFeature, moduleBlueprint, setStoreBlueprint]);

  const refreshAll = useCallback(async () => {
    if (!connected || !name) return;
    const [mods, feModules, mapping] = await Promise.all([
      engineApi.getModules(),
      engineApi.getFrontendModules(),
      engineApi.getFrontendMapping(name),
    ]);
    setAllModules(mods);
    setAllModuleNames(mods.map(mod => mod.name));
    const m = mods.find(mod => mod.name.toLowerCase() === name.toLowerCase());
    setModule(m ?? null);
    setFrontendModules(feModules);
    setMappedFrontends(mapping.frontendModules);
    engineApi.getBlueprints().then((res) => {
      if (res?.modules) setStoreWorkspaceModules(res.modules);
    }).catch(() => {});
    engineApi.getBlueprint(name).then((res) => {
      if (res?.blueprint) {
        if (res.blueprint.module.featureFlag) {
          setFeatureFlag(res.blueprint.module.featureFlag);
        }
        setModuleBlueprint(res.blueprint);
        setStoreBlueprint(res.blueprint);
      }
    }).catch(() => {});
  }, [connected, name, setStoreWorkspaceModules, setStoreBlueprint]);

  useEffect(() => {
    if (!connected || !name) { setLoading(false); return; }
    let mounted = true;
    refreshAll().then(() => { if (mounted) setLoading(false); })
      .catch(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; };
  }, [connected, name, refreshAll]);

  const handleAddMapping = async (frontendModule: string) => {
    if (!name) return;

    const entry = frontendModules.find(fm => fm.name === frontendModule);
    if (entry?.mappedTo && entry.mappedTo.toLowerCase() !== name.toLowerCase()) {
      setStealConfirm({ frontendModule, owner: entry.mappedTo });
      return;
    }

    if (mappedFrontends.includes(frontendModule)) return;

    setMappingLoading(true);
    try {
      await engineApi.addFrontendMapping(name, frontendModule);
      toast.success(`Linked "${frontendModule}"`);
      await refreshAll();
    } catch (e: any) { toast.error(e.message); }
    finally { setMappingLoading(false); }
  };

  const confirmSteal = async () => {
    if (!stealConfirm || !name) return;
    setMappingLoading(true);
    setStealConfirm(null);
    try {
      await engineApi.addFrontendMapping(name, stealConfirm.frontendModule);
      toast.success(`Unlinked "${stealConfirm.frontendModule}" from "${stealConfirm.owner}" and linked here`);
      await refreshAll();
    } catch (e: any) { toast.error(e.message); }
    finally { setMappingLoading(false); }
  };

  const handleRemoveMapping = async (frontendModule: string) => {
    if (!name) return;
    setMappingLoading(true);
    try {
      await engineApi.removeFrontendMapping(name, frontendModule);
      toast.success(`Unlinked "${frontendModule}"`);
      await refreshAll();
    } catch (e: any) { toast.error(e.message); }
    finally { setMappingLoading(false); }
  };

  const handleClearMappings = async () => {
    if (!name) return;
    setMappingLoading(true);
    try {
      await engineApi.clearFrontendMappings(name);
      toast.success(`Cleared all mappings for "${name}"`);
      await refreshAll();
    } catch (e: any) { toast.error(e.message); }
    finally { setMappingLoading(false); }
  };

  const act = (fn: () => Promise<unknown>, label: string) => {
    if (!connected) { toast.error("Engine not connected"); return; }
    run(() => fn() as Promise<{ id: string }>, label);
  };

  const entitiesValid = useMemo(() => {
    if (featureEntities.length === 0) return false;
    const names = new Set<string>();
    for (const e of featureEntities) {
      if (!ENTITY_NAME_RE.test(e.name) || names.has(e.name)) return false;
      if (!serializeProperties(e.properties).trim()) return false;
      names.add(e.name);
    }
    return true;
  }, [featureEntities]);

  const existingEntityNames = useMemo(
    () => new Set((module?.entities ?? []).map((e) => e.toLowerCase())),
    [module?.entities]
  );

  const newEntities = useMemo(
    () => featureEntities.filter((e) => !existingEntityNames.has(e.name.trim().toLowerCase())),
    [featureEntities, existingEntityNames]
  );

  const handleImportBlueprint = async (file: File) => {
    try {
      const json = JSON.parse(await file.text());
      const draft = fromBlueprintJson(json);
      if (draft.entities.length > 0) setFeatureEntities(draft.entities);
      if (draft.featureFlag) setFeatureFlag(draft.featureFlag);
      toast.success(`Imported ${draft.entities.length} entity definition(s) from blueprint`);
    } catch (err: any) {
      toast.error(`Invalid blueprint: ${err.message}`);
    }
  };



  const handleAddFeature = async () => {
    if (!entitiesValid || !name) {
      toast.error("Check entity names and make sure each entity has at least one valid property");
      return;
    }
    const entitiesToScaffold =
      studioMode === "edit_entity"
        ? (editingEntityName ? featureEntities.filter((e) => e.name.toLowerCase() === editingEntityName.toLowerCase()) : [featureEntities[0]])
        : studioMode === "edit_schema"
        ? featureEntities
        : newEntities;

    if (entitiesToScaffold.length === 0) {
      if (studioMode === "add_feature") {
        toast.info("All entities in this module are already scaffolded. Click '+ Add Entity' to add a new feature.");
      } else {
        toast.error("No valid entities found to update.");
      }
      return;
    }
    setAddingFeature(true);
    try {
      const bp = toModuleBlueprint({
        module: name,
        workspaceType: "Module",
        contextScope: "TenantOnly",
        featureFlag: featureFlag.trim() || undefined,
        entities: featureEntities,
      });
      for (const e of entitiesToScaffold) {
        const propsDsl = serializeProperties(e.properties);
        await engineApi.addFeature(name, e.name.trim(), propsDsl, {
          paradigm: e.paradigm,
          stateMachine: e.stateMachine,
          withWebhooks: e.enterprise.webhooks || undefined,
          noCache: !e.enterprise.cache || undefined,
          noCustomFields: !e.enterprise.customFields || undefined,
          requiresTenantContext: e.enterprise.multiTenant || undefined,
          backendOnly: featureScope === "backend" || undefined,
          frontendOnly: featureScope === "frontend" || undefined,
          noController: featureNoController || undefined,
          noCleanerBgService: featureNoCleaner || undefined,
          dryRun: featureDryRun || undefined,
          featureFlag: featureFlag.trim() || undefined,
          blueprint: bp,
        });
      }
      toast.success(
        `${featureDryRun ? "Dry-run preview" : studioMode === "edit_entity" ? "Update" : "Scaffolding"} started for ${entitiesToScaffold.map(e => e.name).join(", ")}`
      );
      setShowAddFeature(false);
      setStudioMode("add_feature");
      setEditingEntityName(null);
      setTimeout(async () => {
        const mods = await engineApi.getModules();
        const m = mods.find(mod => mod.name.toLowerCase() === name.toLowerCase());
        if (m) setModule(m);
      }, 3000);
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setAddingFeature(false);
    }
  };

  const handleRemoveFeature = async (entity: string) => {
    setRemoveFeatureTarget(entity);
  };

  const executeRemoveFeature = async () => {
    if (!removeFeatureTarget) return;
    try {
      await engineApi.removeFeature(name!, removeFeatureTarget);
      toast.success(`Remove feature "${removeFeatureTarget}" started`);
    } catch (e: any) { toast.error(e.message); }
    finally { setRemoveFeatureTarget(null); }
  };

  const fe = module?.frontend;
  const feTotal = fe ? fe.pages.length + fe.components.length + fe.hooks.length + fe.views.length + fe.services.length : 0;

  const filteredFe = useMemo((): FrontendModuleDetail | undefined => {
    if (!module) return fe;
    const detailsMap = module.frontendDetailsMap;
    if (activeFilters.length === 0 || !detailsMap) return fe;
    const merged: FrontendModuleDetail = { pages: [], components: [], hooks: [], views: [], services: [] };
    for (const filterName of activeFilters) {
      const detail = detailsMap[filterName];
      if (detail) {
        merged.pages.push(...detail.pages);
        merged.components.push(...detail.components);
        merged.hooks.push(...detail.hooks);
        merged.views.push(...detail.views);
        merged.services.push(...detail.services);
      }
    }
    return merged;
  }, [fe, module, activeFilters]);
  const filteredFeTotal = filteredFe ? filteredFe.pages.length + filteredFe.components.length + filteredFe.hooks.length + filteredFe.views.length + filteredFe.services.length : 0;

  const filteredEntities = useMemo(() => {
    if (!module?.entities) return [];
    if (!entitySearch.trim()) return module.entities;
    return module.entities.filter((e) => e.toLowerCase().includes(entitySearch.toLowerCase()));
  }, [module?.entities, entitySearch]);

  const effectiveBlueprint = useMemo(() => {
    if (moduleBlueprint && moduleBlueprint.entities && moduleBlueprint.entities.length > 0) {
      return moduleBlueprint;
    }
    if (module && module.entities && module.entities.length > 0) {
      return {
        module: {
          name: module.name,
          namespace: `SCRIPE.Modules.${module.name}`,
          backendPath: `SCRIPE-Backend/src/Modules/${module.name}`,
          frontendPath: `src/modules/${module.name.toLowerCase()}`,
        },
        entities: module.entities.map((entName) => ({
          name: entName,
          tableName: entName,
          schema: module.name.toLowerCase(),
          properties: [
            { name: "Id", type: "guid", isRequired: true, isKey: true },
            { name: "Title", type: "string", isRequired: true },
          ],
          relations: [],
        })),
      } as unknown as ModuleBlueprint;
    }
    return undefined;
  }, [moduleBlueprint, module]);

  const isSchemaDirty = useMemo(() => {
    if (studioMode !== "edit_schema" && studioMode !== "edit_entity") return true;
    if (!baselineDrafts || baselineDrafts.length === 0) return true;
    if (featureEntities.length !== baselineDrafts.length) return true;
    const baseMap = new Map(baselineDrafts.map((b) => [b.name.toLowerCase(), b]));
    for (const fe of featureEntities) {
      const match = baseMap.get(fe.name.toLowerCase());
      if (!match) return true;
      if (fe.properties.length !== match.properties.length) return true;
      const bPropMap = new Map(match.properties.map((p) => [p.name.toLowerCase(), p]));
      for (const p of fe.properties) {
        const bp = bPropMap.get(p.name.toLowerCase());
        if (!bp) return true;
        const normFeType = (p.type === "FK" ? "guid" : p.type).toLowerCase();
        const normBpType = (bp.type === "FK" ? "guid" : bp.type).toLowerCase();
        if (normBpType !== normFeType) return true;
        if (Boolean(bp.isRequired) !== Boolean(p.isRequired)) return true;
        if (Boolean(bp.isUnique) !== Boolean(p.isUnique)) return true;
        if (bp.maxLength !== p.maxLength) return true;
      }
    }
    return false;
  }, [studioMode, baselineDrafts, featureEntities]);

  const canSubmitFeature = useMemo(() => {
    if (addingFeature || !entitiesValid) return false;
    if (studioMode === "edit_schema" || studioMode === "edit_entity") {
      return isSchemaDirty && featureEntities.length > 0;
    }
    return newEntities.length > 0;
  }, [addingFeature, entitiesValid, studioMode, isSchemaDirty, featureEntities.length, newEntities.length]);

  const handleEditEntityInStudio = useCallback(
    (entityName: string) => {
      if (effectiveBlueprint) {
        const drafts = entitiesFromBlueprint(effectiveBlueprint);
        const targetDraft = drafts.find((d) => d.name.toLowerCase() === entityName.toLowerCase());
        if (targetDraft) {
          setBaselineDrafts([targetDraft]);
          setFeatureEntities([targetDraft]);
        } else {
          setBaselineDrafts(null);
          setFeatureEntities([makeEntity(entityName, [prop("Title", "string")])]);
        }
      } else {
        setBaselineDrafts(null);
        setFeatureEntities([makeEntity(entityName, [prop("Title", "string")])]);
      }
      setStudioMode("edit_entity");
      setEditingEntityName(entityName);
      setInspectingEntity(null);
      setShowAddFeature(true);
    },
    [effectiveBlueprint]
  );

  const fullCanvasErd = useMemo(() => {
    if (!effectiveBlueprint || !effectiveBlueprint.entities || effectiveBlueprint.entities.length === 0) {
      return "erDiagram\n    EMPTY_MODULE {\n        string Status \"No Entities\"\n    }";
    }
    return renderErdMermaid(effectiveBlueprint);
  }, [effectiveBlueprint]);

  const fullCanvasCqrs = useMemo(() => {
    if (!effectiveBlueprint) return "flowchart LR\n  empty[\"No Blueprint\"]";
    return generateCqrsDiagram(entitiesFromBlueprint(effectiveBlueprint));
  }, [effectiveBlueprint]);

  const inspectedEntityData = useMemo(() => {
    if (!inspectingEntity) return null;
    const bp = effectiveBlueprint ?? ({
      module: {
        name: name || "Module",
        namespace: `SCRIPE.Modules.${name || "Module"}`,
        backendPath: `SCRIPE-Backend/src/Modules/${name || "Module"}`,
        frontendPath: `src/modules/${(name || "Module").toLowerCase()}`,
      },
      entities: [],
    } as unknown as ModuleBlueprint);

    const found = bp.entities.find((e) => e.name.toLowerCase() === inspectingEntity.toLowerCase());
    const targetEnt: any = found ?? {
      name: inspectingEntity,
      tableName: inspectingEntity,
      schema: (name || "app").toLowerCase(),
      properties: [
        { name: "Id", type: "guid", required: true, isRequired: true, isKey: true },
        { name: "Title", type: "string", required: true, isRequired: true },
      ],
      relations: [],
    };

    const inspectionBp: ModuleBlueprint = {
      ...bp,
      entities: [targetEnt as EntitySpec],
    };

    let entityCode = "";
    let efConfigCode = "";
    let sqlCode = "";

    try {
      const rendered = renderFeature(inspectionBp, targetEnt.name);
      const entityFile = rendered.files.find((f) => f.path.endsWith(`${targetEnt.name}.cs`));
      const efConfigFile = rendered.files.find((f) => f.path.endsWith(`${targetEnt.name}Configuration.cs`));
      entityCode = entityFile?.content || "// Entity source not available";
      efConfigCode = efConfigFile?.content || "// EF Core configuration not available";
      sqlCode = generateSqlDdl(inspectionBp);
    } catch (err: any) {
      entityCode = `// Render failed: ${err.message}`;
      efConfigCode = `// Render failed: ${err.message}`;
      sqlCode = generateSqlDdl(inspectionBp);
    }

    return {
      spec: targetEnt,
      entityCode,
      efConfigCode,
      sqlCode,
    };
  }, [inspectingEntity, effectiveBlueprint, name]);

  const tabs: { id: DetailTab; label: string; count?: number }[] = [
    { id: "entities", label: "Entities", count: module?.entities.length ?? 0 },
    { id: "relations", label: "Relations & ERD", count: effectiveBlueprint?.entities?.reduce((acc, e) => acc + (e.relations?.length ?? 0), 0) ?? 0 },
    { id: "frontend", label: "Frontend", count: feTotal },
    { id: "actions", label: "Actions" },
  ];

  const primaryEntity = featureEntities[0];

  return (
    <>
    <div className="p-6 space-y-4 animate-fade-in">
      {/* Back + Header */}
      <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button onClick={() => router.push("/modules")} className="p-2 rounded-lg hover:bg-[rgb(var(--surface-hover))] cursor-pointer transition-colors">
            <ArrowLeft className="w-5 h-5 text-[rgb(var(--text-muted))]" />
          </button>
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-violet-500 to-violet-600 flex items-center justify-center">
            <Blocks className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-[rgb(var(--text-primary))]">{name}</h1>
            <p className="text-sm text-[rgb(var(--text-secondary))]">Module details &amp; operations</p>
          </div>
        </div>
        {connected && module && (
          <div className="flex items-center gap-2">
            {effectiveBlueprint && effectiveBlueprint.entities && effectiveBlueprint.entities.length > 0 && (
              <button
                onClick={() => {
                  setStudioMode("edit_schema");
                  setEditingEntityName(null);
                  const drafts = entitiesFromBlueprint(effectiveBlueprint);
                  setBaselineDrafts(drafts);
                  setFeatureEntities(drafts);
                  setShowAddFeature(true);
                }}
                className="flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium border border-[rgb(var(--border-subtle))] hover:bg-white/5 text-[rgb(var(--text-secondary))] transition-all cursor-pointer"
                title="Load all existing entities from this module into the Studio schema designer"
              >
                <Database className="w-4 h-4 text-cyan-400" /> Edit Module Schema
              </button>
            )}
            <button
              onClick={() => {
                setStudioMode("add_feature");
                setEditingEntityName(null);
                const hasNew = featureEntities.some((e) => !existingEntityNames.has(e.name.trim().toLowerCase()));
                if (!hasNew || featureEntities.length === 0) {
                  setFeatureEntities(createDefaultFeatureDraft(existingEntityNames));
                }
                setShowAddFeature(true);
              }}
              className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium bg-violet-600 text-white hover:bg-violet-500 shadow-md shadow-violet-600/30 transition-all cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Add Feature
            </button>
          </div>
        )}
      </motion.div>

      {!connected && (
        <div className="flex items-center gap-3 px-4 py-3 rounded-xl bg-amber-500/10 border border-amber-500/20">
          <WifiOff className="w-4 h-4 text-amber-400" />
          <p className="text-sm text-amber-300">Start the engine on port {enginePort} to view module details.</p>
        </div>
      )}

      {/* Add Feature Studio 3.0 */}
      {showAddFeature && (
        <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}
          className="glass-card p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[rgb(var(--border-subtle))] pb-4">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-violet-500/15 border border-violet-500/30 flex items-center justify-center text-violet-400">
                {studioMode === "edit_entity" || studioMode === "edit_schema" ? <Database className="w-4 h-4 text-cyan-400" /> : <Plus className="w-4 h-4" />}
              </div>
              <div>
                <h3 className="text-base font-bold text-[rgb(var(--text-primary))]">
                  {studioMode === "edit_entity"
                    ? `Edit Feature: ${editingEntityName || primaryEntity?.name}`
                    : studioMode === "edit_schema"
                    ? `Edit Module Schema: ${name}`
                    : `Add Feature to ${name}`}
                </h3>
                <p className="text-xs text-[rgb(var(--text-muted))]">
                  {studioMode === "edit_entity"
                    ? `Update properties, composite indexes, and CQRS configuration for ${editingEntityName || primaryEntity?.name}`
                    : studioMode === "edit_schema"
                    ? `Modify schemas and relations across all module entities`
                    : `Define new entity schema, relations, and preview full CQRS code stack`}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              <input
                ref={fileRef}
                type="file"
                accept=".json"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleImportBlueprint(f);
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-medium border border-[rgb(var(--border-subtle))] text-[rgb(var(--text-secondary))] hover:bg-[rgb(var(--surface-hover))] cursor-pointer"
              >
                <Upload className="w-3 h-3" /> Import Draft
              </button>
              <button
                type="button"
                onClick={() => downloadBlueprint({ module: name || "Module", workspaceType: "Module", contextScope: "TenantOnly", featureFlag, entities: featureEntities })}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-medium border border-[rgb(var(--border-subtle))] text-[rgb(var(--text-secondary))] hover:bg-[rgb(var(--surface-hover))] cursor-pointer"
              >
                <Download className="w-3 h-3" /> Export Draft
              </button>
              <button
                onClick={() => {
                  setShowAddFeature(false);
                  setStudioMode("add_feature");
                  setEditingEntityName(null);
                }}
                className="p-1 rounded-lg hover:bg-[rgb(var(--surface-hover))] text-[rgb(var(--text-muted))] hover:text-[rgb(var(--text-primary))] cursor-pointer"
                title="Close Studio"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left 7 Columns: Full EntityConfigBuilder */}
            <div className="lg:col-span-7 space-y-4 min-w-0">
              <div className="p-4 rounded-xl bg-black/10 border border-[rgb(var(--border-subtle))]">
                <EntityConfigBuilder
                  moduleName={name || "ActiveModule"}
                  entities={featureEntities}
                  onChange={setFeatureEntities}
                  availableModules={allModuleNames}
                  workspaceModules={allModules.map((m) => ({ module: m.name, entities: m.entities }))}
                  existingModuleEntities={module?.entities ?? []}
                />
              </div>
            </div>

            {/* Right 5 Columns: Sticky Locked Live IDE 3.0 Preview */}
            <div className="lg:col-span-5 lg:sticky lg:top-20 self-start min-w-0">
              <LiveIdePreview
                moduleName={name || "Inventory"}
                entityName={primaryEntity?.name || "Item"}
                properties={primaryEntity?.properties ?? []}
                paradigm={primaryEntity?.paradigm ?? "ddd"}
                entities={featureEntities}
                onChange={setFeatureEntities}
                workspaceModules={allModules.map((m) => ({ module: m.name, entities: m.entities }))}
                targetStack={featureScope}
                existingEntityNames={existingEntityNames}
                baselineBlueprint={moduleBlueprint ?? effectiveBlueprint}
                isExistingModule={Boolean(module)}
              />
            </div>
          </div>

          {/* Sleek Compact Bottom Action Bar */}
          <div className="p-3 bg-black/40 border border-[rgb(var(--border-subtle))] rounded-xl flex items-center justify-between gap-4 flex-wrap">
            <div className="flex items-center gap-3 flex-wrap">
              {/* Target Stack Switch */}
              <div className="flex items-center gap-1 bg-black/40 p-1 rounded-lg border border-[rgb(var(--border-subtle))] text-[11px]">
                <span className="text-[10px] text-[rgb(var(--text-muted))] uppercase font-mono px-1.5">Stack:</span>
                {(["full", "backend", "frontend"] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setFeatureScope(s)}
                    className={cn(
                      "px-2.5 py-1 rounded-md text-[11px] font-medium transition cursor-pointer capitalize",
                      featureScope === s
                        ? "bg-violet-600 text-white shadow-sm"
                        : "text-[rgb(var(--text-muted))] hover:text-white hover:bg-white/5"
                    )}
                  >
                    {s}
                  </button>
                ))}
              </div>

              {/* Execution Chips */}
              <div className="flex items-center gap-1.5">
                <label className={cn(
                  "flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-medium cursor-pointer transition select-none",
                  featureDryRun
                    ? "bg-cyan-500/20 text-cyan-300 border-cyan-500/40"
                    : "text-[rgb(var(--text-muted))] border-[rgb(var(--border-subtle))] hover:bg-white/5"
                )}>
                  <input
                    type="checkbox"
                    className="sr-only"
                    checked={featureDryRun}
                    onChange={(e) => setFeatureDryRun(e.target.checked)}
                  />
                  <Eye className="w-3 h-3" /> Dry Run
                </label>

                <label className={cn(
                  "flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-medium cursor-pointer transition select-none",
                  featureNoController
                    ? "bg-amber-500/20 text-amber-300 border-amber-500/40"
                    : "text-[rgb(var(--text-muted))] border-[rgb(var(--border-subtle))] hover:bg-white/5"
                )}>
                  <input
                    type="checkbox"
                    className="sr-only"
                    checked={featureNoController}
                    onChange={(e) => setFeatureNoController(e.target.checked)}
                  />
                  No Controller
                </label>

                <label className={cn(
                  "flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-medium cursor-pointer transition select-none",
                  featureNoCleaner
                    ? "bg-amber-500/20 text-amber-300 border-amber-500/40"
                    : "text-[rgb(var(--text-muted))] border-[rgb(var(--border-subtle))] hover:bg-white/5"
                )}>
                  <input
                    type="checkbox"
                    className="sr-only"
                    checked={featureNoCleaner}
                    onChange={(e) => setFeatureNoCleaner(e.target.checked)}
                  />
                  No Cleaner Job
                </label>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowAddFeature(false);
                  setStudioMode("add_feature");
                  setEditingEntityName(null);
                }}
                className="px-3 py-1.5 rounded-lg text-xs font-medium border border-[rgb(var(--border-subtle))] text-[rgb(var(--text-secondary))] hover:bg-white/5 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleAddFeature}
                disabled={!canSubmitFeature}
                className={cn(
                  "px-5 py-2 rounded-xl text-xs font-semibold shadow-md disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2 cursor-pointer transition-all",
                  studioMode === "edit_schema" && !isSchemaDirty
                    ? "bg-emerald-600/20 text-emerald-300 border border-emerald-500/30"
                    : "bg-violet-600 hover:bg-violet-500 text-white shadow-violet-600/30"
                )}
              >
                {addingFeature ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    {studioMode === "edit_entity"
                      ? `Updating ${editingEntityName || primaryEntity?.name}...`
                      : `Scaffolding ${(studioMode === "edit_schema" ? featureEntities[0] : newEntities[0])?.name}...`}
                  </>
                ) : studioMode === "edit_schema" && !isSchemaDirty ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    Schema Up to Date
                  </>
                ) : (
                  <>
                    <Hammer className="w-3.5 h-3.5" />
                    {featureDryRun
                      ? "Preview Dry Run"
                      : studioMode === "edit_entity"
                      ? `Update Feature (${editingEntityName || primaryEntity?.name})`
                      : studioMode === "edit_schema"
                      ? `Sync Module Schema`
                      : `Scaffold Feature (${newEntities[0]?.name || "Entity"})`}
                  </>
                )}
              </button>
            </div>
          </div>
        </motion.div>
      )}

      {loading ? (
        <div className="glass-card p-12 text-center text-sm text-[rgb(var(--text-muted))]">Loading...</div>
      ) : !module ? (
        <div className="glass-card p-12 text-center">
          <Blocks className="w-12 h-12 text-[rgb(var(--text-muted))] opacity-20 mx-auto mb-3" />
          <p className="text-sm text-[rgb(var(--text-muted))]">Module &quot;{name}&quot; not found</p>
        </div>
      ) : (
        <>
          {/* Stats Row */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 }}
              className="glass-card p-4 text-center">
              <Layers className="w-5 h-5 text-blue-400 mx-auto mb-1" />
              <p className="text-2xl font-bold text-[rgb(var(--text-primary))]">{module.entityCount}</p>
              <p className="text-[10px] text-[rgb(var(--text-muted))]">Entities</p>
            </motion.div>
            <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}
              className="glass-card p-4 text-center">
              <Database className="w-5 h-5 text-cyan-400 mx-auto mb-1" />
              <p className="text-2xl font-bold text-[rgb(var(--text-primary))]">{module.migrationCount}</p>
              <p className="text-[10px] text-[rgb(var(--text-muted))]">Migrations</p>
            </motion.div>
            <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 }}
              className="glass-card p-4 text-center">
              <Server className="w-5 h-5 text-green-400 mx-auto mb-1" />
              <p className="text-sm font-bold text-[rgb(var(--text-primary))]">{module.hasBackend ? "Yes" : "No"}</p>
              <p className="text-[10px] text-[rgb(var(--text-muted))]">Backend</p>
            </motion.div>
            <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }}
              className="glass-card p-4 text-center">
              <Globe className="w-5 h-5 text-purple-400 mx-auto mb-1" />
              <p className="text-sm font-bold text-[rgb(var(--text-primary))]">{module.hasFrontend ? "Yes" : "No"}</p>
              <p className="text-[10px] text-[rgb(var(--text-muted))]">Frontend</p>
            </motion.div>
          </div>

          {/* Tab Bar */}
          <div className="flex gap-1">
            {tabs.map(t => (
              <button key={t.id} onClick={() => setTab(t.id)}
                className={cn(
                  "flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium transition-all cursor-pointer",
                  tab === t.id
                    ? "bg-[rgb(var(--surface-elevated))] text-[rgb(var(--text-primary))] border border-[rgb(var(--border-subtle))]"
                    : "text-[rgb(var(--text-muted))] hover:text-[rgb(var(--text-secondary))]"
                )}>
                {t.label}
                {(t.count ?? 0) > 0 && <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-[rgb(var(--surface-base))]">{t.count}</span>}
              </button>
            ))}
          </div>

          {/* Tab Content */}
          <motion.div key={tab} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
            {tab === "entities" ? (
              <div className="glass-card p-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
                  <div>
                    <h3 className="text-sm font-semibold text-[rgb(var(--text-primary))]">
                      Entities ({module.entities.length})
                    </h3>
                    <p className="text-xs text-[rgb(var(--text-muted))]">
                      Inspecting existing entities in {name}. Click Evolve to add properties or Test to generate test suites.
                    </p>
                  </div>
                  {module.entities.length > 0 && (
                    <div className="relative w-full sm:w-64">
                      <Search className="w-3.5 h-3.5 text-[rgb(var(--text-muted))] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={entitySearch}
                        onChange={(e) => setEntitySearch(e.target.value)}
                        placeholder="Filter entities..."
                        className="w-full pl-8 pr-7 py-1.5 rounded-lg bg-[rgb(var(--surface-base))] border border-[rgb(var(--border-subtle))] text-xs text-[rgb(var(--text-primary))] placeholder:text-[rgb(var(--text-muted))] focus:outline-none focus:ring-1 focus:ring-violet-500/50"
                      />
                      {entitySearch && (
                        <button
                          type="button"
                          onClick={() => setEntitySearch("")}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-[rgb(var(--text-muted))] hover:text-[rgb(var(--text-primary))] text-xs p-1"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {module.entities.length === 0 ? (
                  <p className="text-xs text-[rgb(var(--text-muted))] text-center py-4">No entities found — add a feature to get started</p>
                ) : filteredEntities.length === 0 ? (
                  <p className="text-xs text-[rgb(var(--text-muted))] text-center py-4">No entities match &quot;{entitySearch}&quot;</p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {filteredEntities.map(entity => (
                      <div key={entity}
                        className="flex items-center gap-2 px-3 py-2.5 rounded-lg bg-[rgb(var(--surface-base))] hover:bg-[rgb(var(--surface-hover))] transition-colors text-xs group">
                        <FileCode className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                        <span className="text-[rgb(var(--text-secondary))] font-medium flex-1 truncate">{entity}</span>
                        <button
                          onClick={() => setInspectingEntity(entity)}
                          title={`Inspect ${entity} schema, properties, C# domain code, and EF configuration`}
                          className="px-2 py-0.5 rounded bg-blue-500/15 hover:bg-blue-500/25 text-blue-300 border border-blue-500/25 text-[10px] font-medium flex items-center gap-1 transition-all cursor-pointer"
                        >
                          <Eye className="w-2.5 h-2.5" /> Inspect
                        </button>
                        <button
                          onClick={() => handleEditEntityInStudio(entity)}
                          title={`Edit ${entity} schema, properties, and composite indexes in Studio Visual Builder`}
                          className="px-2 py-0.5 rounded bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/25 text-[10px] font-medium flex items-center gap-1 transition-all cursor-pointer"
                        >
                          <Database className="w-2.5 h-2.5" /> Edit
                        </button>
                        <button
                          onClick={() => router.push(`/generators?id=evolve-entity&module=${encodeURIComponent(name!)}&entity=${encodeURIComponent(entity)}`)}
                          title={`Evolve ${entity} (Add properties across Domain, DTOs, EF Config, Zod & Form)`}
                          className="px-2 py-0.5 rounded bg-violet-500/15 hover:bg-violet-500/25 text-violet-300 border border-violet-500/25 text-[10px] font-medium flex items-center gap-1 transition-all cursor-pointer"
                        >
                          <Zap className="w-2.5 h-2.5" /> Evolve
                        </button>
                        <button
                          onClick={() => router.push(`/generators?id=test&module=${encodeURIComponent(name!)}&entity=${encodeURIComponent(entity)}`)}
                          title={`Generate xUnit / Vitest tests for ${entity}`}
                          className="px-2 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/25 text-[10px] font-medium flex items-center gap-1 transition-all cursor-pointer"
                        >
                          <FlaskConical className="w-2.5 h-2.5" /> Test
                        </button>
                        <button onClick={() => handleRemoveFeature(entity)} title={`Remove ${entity}`}
                          className="p-1 rounded hover:bg-red-500/10 text-[rgb(var(--text-muted))] hover:text-red-400 opacity-0 group-hover:opacity-100 transition-all cursor-pointer">
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : tab === "relations" ? (
              <div className="glass-card p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-[rgb(var(--text-primary))]">
                      Relations &amp; Entity Relationship Diagram (ERD)
                    </h3>
                    <p className="text-xs text-[rgb(var(--text-muted))]">
                      Visual schema for {name} ({effectiveBlueprint?.entities?.length ?? module.entities.length} entities). Double-click or drag nodes to inspect relations.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setIsFullCanvasOpen(true)}
                      className="px-3 py-1.5 rounded-lg border border-[rgb(var(--border-subtle))] hover:bg-white/5 text-xs text-[rgb(var(--text-secondary))] flex items-center gap-1.5 transition-all cursor-pointer"
                    >
                      <Workflow className="w-3.5 h-3.5 text-violet-400" /> Open Full Canvas
                    </button>
                  </div>
                </div>

                <div className="h-[640px] rounded-xl border border-[rgb(var(--border-subtle))] bg-slate-950/60 overflow-hidden relative">
                  <RelationsCanvas
                    blueprint={effectiveBlueprint}
                    workspaceModules={allModules.map((m) => ({ module: m.name, entities: m.entities }))}
                    readOnly={true}
                  />
                </div>
              </div>
            ) : tab === "frontend" ? (
              <div className="glass-card p-5 space-y-4">
                {/* Linked Frontend Modules + Add Button */}
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-[rgb(var(--text-primary))]">
                    Linked Frontend Modules
                  </h3>
                  <button onClick={() => setShowPicker(!showPicker)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-500/10 border border-violet-500/20 text-xs font-medium text-violet-400 hover:bg-violet-500/20 cursor-pointer transition-all">
                    <Plus className="w-3 h-3" /> Add Module
                  </button>
                </div>

                {/* Currently Linked Badges — interactive filter toggles */}
                {mappedFrontends.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    {mappedFrontends.length > 1 && (
                      <span className="text-[10px] text-[rgb(var(--text-muted))] flex items-center gap-1 mr-1">
                        <Filter className="w-3 h-3" /> Filter:
                      </span>
                    )}
                    {mappedFrontends.map(feName => {
                      const isActive = activeFilters.includes(feName);
                      return (
                        <button key={feName}
                          onClick={() => mappedFrontends.length > 1 ? toggleFilter(feName) : undefined}
                          className={cn(
                            "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium transition-all group",
                            mappedFrontends.length > 1 ? "cursor-pointer" : "cursor-default",
                            isActive
                              ? "bg-violet-500/20 border border-violet-500/30 text-violet-300 ring-1 ring-violet-500/30"
                              : activeFilters.length > 0
                                ? "bg-[rgb(var(--surface-base))] border border-[rgb(var(--border-subtle))] text-[rgb(var(--text-muted))] opacity-60"
                                : "bg-emerald-500/10 border border-emerald-500/20 text-emerald-400"
                          )}>
                          <Link2 className="w-3 h-3" />
                          {feName}
                          {isActive && <Check className="w-2.5 h-2.5 text-violet-400" />}
                          <span onClick={(e) => { e.stopPropagation(); handleRemoveMapping(feName); }}
                            className="p-0.5 rounded hover:bg-red-500/20 text-current/60 hover:text-red-400 cursor-pointer transition-all opacity-0 group-hover:opacity-100"
                            title={`Unlink ${feName}`}>
                            <X className="w-2.5 h-2.5" />
                          </span>
                        </button>
                      );
                    })}
                    {activeFilters.length > 0 && (
                      <button onClick={() => setActiveFilters([])}
                        className="text-[10px] text-[rgb(var(--text-muted))] hover:text-[rgb(var(--text-primary))] underline underline-offset-2 cursor-pointer transition-colors">
                        Show all
                      </button>
                    )}
                  </div>
                )}

                {/* Module Picker */}
                {showPicker && (
                  <motion.div initial={{ opacity: 0, y: -5 }} animate={{ opacity: 1, y: 0 }}
                    className="rounded-xl border border-[rgb(var(--border-subtle))] bg-[rgb(var(--surface-base))] max-h-52 overflow-y-auto">
                    {frontendModules.length === 0 ? (
                      <p className="text-xs text-[rgb(var(--text-muted))] text-center py-4">No frontend modules found</p>
                    ) : (
                      frontendModules.map((fm) => {
                        const isLinkedHere = mappedFrontends.includes(fm.name);
                        const isReservedByOther = fm.mappedTo && fm.mappedTo.toLowerCase() !== name!.toLowerCase();

                        return (
                          <button key={fm.name} onClick={() => handleAddMapping(fm.name)}
                            disabled={mappingLoading || isLinkedHere}
                            className={cn(
                              "w-full flex items-center gap-3 px-4 py-2.5 text-left hover:bg-[rgb(var(--surface-hover))] transition-colors text-xs cursor-pointer",
                              isLinkedHere && "bg-emerald-500/5 opacity-60 cursor-not-allowed",
                              isReservedByOther && !isLinkedHere && "bg-amber-500/5"
                            )}>
                            <div className={cn(
                              "w-7 h-7 rounded-lg flex items-center justify-center shrink-0",
                              isLinkedHere
                                ? "bg-gradient-to-br from-emerald-500/20 to-green-500/20"
                                : isReservedByOther
                                  ? "bg-gradient-to-br from-amber-500/20 to-orange-500/20"
                                  : "bg-[rgb(var(--surface-hover))]"
                            )}>
                              {isLinkedHere
                                ? <Check className="w-3.5 h-3.5 text-emerald-400" />
                                : isReservedByOther
                                  ? <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                                  : <Globe className="w-3.5 h-3.5 text-[rgb(var(--text-muted))]" />}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="font-medium text-[rgb(var(--text-primary))]">{fm.name}</span>
                                {isLinkedHere && (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/20 text-[9px] font-medium text-emerald-400">
                                    linked here
                                  </span>
                                )}
                                {isReservedByOther && (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/10 border border-amber-500/20 text-[9px] font-medium text-amber-400">
                                    linked to {fm.mappedTo}
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] text-[rgb(var(--text-muted))]">
                                {fm.subModuleCount} submodule{fm.subModuleCount !== 1 ? "s" : ""}
                                {fm.hasDi && " · DI"}
                                {fm.hasIndex && " · barrel"}
                              </div>
                            </div>
                          </button>
                        );
                      })
                    )}
                  </motion.div>
                )}

                {/* Frontend File Tree — uses filtered data */}
                {!module.hasFrontend || !filteredFe || filteredFeTotal === 0 ? (
                  <p className="text-xs text-[rgb(var(--text-muted))] text-center py-4">
                    {mappedFrontends.length === 0
                      ? "Link a frontend module above to view its files"
                      : activeFilters.length > 0
                        ? "No files found for the selected filter"
                        : "Frontend module exists but no files discovered yet"}
                  </p>
                ) : (
                  <>
                    {filteredFe.pages.length > 0 && (
                      <FrontendSection icon={Layout} label="Pages" items={filteredFe.pages} color="text-blue-400" />
                    )}
                    {filteredFe.views.length > 0 && (
                      <FrontendSection icon={Eye} label="Views" items={filteredFe.views} color="text-purple-400" />
                    )}
                    {filteredFe.components.length > 0 && (
                      <FrontendSection icon={Component} label="Components" items={filteredFe.components} color="text-cyan-400" />
                    )}
                    {filteredFe.hooks.length > 0 && (
                      <FrontendSection icon={Workflow} label="ViewModels / Hooks" items={filteredFe.hooks} color="text-amber-400" />
                    )}
                    {filteredFe.services.length > 0 && (
                      <FrontendSection icon={BookOpen} label="Services" items={filteredFe.services} color="text-green-400" />
                    )}
                  </>
                )}
              </div>
            ) : (
              /* Actions tab */
              <div className="glass-card p-5">
                <h3 className="text-sm font-semibold text-[rgb(var(--text-primary))] mb-3">Quick Actions</h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <ActionButton label="Build Module" icon={Hammer} color="blue" disabled={!connected}
                    onClick={() => act(() => engineApi.executeCommand("scripe", ["build", "backend"]), "Build Backend")} />
                  <ActionButton label="Add Migration" icon={Database} color="cyan" disabled={!connected}
                    onClick={() => act(() => engineApi.addMigration("Auto", name!), "Add Migration")} />
                  <ActionButton label="Update DB" icon={Database} color="green" disabled={!connected}
                    onClick={() => act(() => engineApi.updateDatabase(name!), "Update DB")} />
                  <ActionButton label="DB Status" icon={Database} color="amber" disabled={!connected}
                    onClick={() => act(() => engineApi.databaseStatus(name!), "DB Status")} />
                  <ActionButton label="Add BG Service" icon={Workflow} color="violet" disabled={!connected}
                    onClick={() => act(() => engineApi.addBgService(name!), "Add BG Service")} />
                  <ActionButton label="Remove BG Service" icon={Trash2} color="orange" disabled={!connected}
                    onClick={() => act(() => engineApi.removeBgService(name!), "Remove BG Service")} />
                  <ActionButton label="Seed Module" icon={Database} color="emerald" disabled={!connected}
                    onClick={() => act(() => engineApi.seed({ module: name!, dev: true }), "Seed Module")} />
                  <ActionButton label="Sync Locales" icon={Globe} color="teal" disabled={!connected}
                    onClick={() => act(() => engineApi.syncLocales({ module: name! }), "Sync Locales")} />
                  <ActionButton label="List Features" icon={Layers} color="sky" disabled={!connected}
                    onClick={() => act(() => engineApi.listDiagnostics("features", name!), "List Features")} />
                  <ActionButton label="DB Backup" icon={Database} color="slate" disabled={!connected}
                    onClick={() => act(() => engineApi.databaseBackup({ module: name! }), "DB Backup")} />
                  <ActionButton label="Remove Module" icon={Blocks} color="red" disabled={!connected}
                    onClick={() => setShowDeleteModule(true)} />
                  <ActionButton label="Inspect Module" icon={Layers} color="indigo" disabled={!connected}
                    onClick={() => act(() => engineApi.inspectModule(name!), "Inspect Module")} />
                  <ActionButton label="Clear Mappings" icon={Trash2} color="rose" disabled={!connected}
                    onClick={handleClearMappings} />
                </div>

                {/* Swagger 2.0 Sync API Section */}
                <div className="mt-4 pt-4 border-t border-[rgb(var(--border-subtle))]">
                  <h4 className="text-xs font-semibold text-[rgb(var(--text-secondary))] mb-1">Swagger → TypeScript + Zod + Zustand + TanStack Query Sync</h4>
                  <p className="text-[10px] text-[rgb(var(--text-muted))] mb-2">Generates DTOs, Zod schemas, Service, Mapper, Repository, Zustand UI Store &amp; TanStack Query hooks</p>
                  <div className="flex gap-2">
                    <input
                      id={`sync-api-url-${name}`}
                      type="text"
                      placeholder="https://localhost:5035/swagger/v1/swagger.json"
                      className="flex-1 px-3 py-1.5 rounded-lg bg-[rgb(var(--surface-base))] border border-[rgb(var(--border-subtle))] text-xs text-[rgb(var(--text-primary))] placeholder:text-[rgb(var(--text-muted))] focus:outline-none focus:ring-1 focus:ring-blue-500/50"
                    />
                    <button
                      disabled={!connected}
                      onClick={() => {
                        const url = (document.getElementById(`sync-api-url-${name}`) as HTMLInputElement)?.value;
                        if (url) act(() => engineApi.syncApi(url, name!), `Sync API → ${name}`);
                        else toast.error("Enter a Swagger JSON URL");
                      }}
                      className="px-3 py-1.5 rounded-lg bg-blue-500 text-white text-xs font-medium hover:bg-blue-600 transition-all disabled:opacity-50 cursor-pointer"
                    >
                      Sync Full Stack
                    </button>
                  </div>
                </div>
              </div>
            )}
          </motion.div>
        </>
      )}
    </div>

      {/* Steal Confirmation Dialog */}
      {stealConfirm && typeof document !== "undefined" && createPortal(
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}
          className="fixed inset-0 z-[999] flex items-center justify-center bg-black/60 backdrop-blur-sm"
          onClick={() => setStealConfirm(null)}>
          <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
            onClick={(e) => e.stopPropagation()}
            className="bg-[rgb(var(--surface-raised))] border border-[rgb(var(--border-subtle))] rounded-2xl p-6 max-w-md w-full mx-4 shadow-2xl">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-xl bg-amber-500/10 flex items-center justify-center">
                <AlertTriangle className="w-5 h-5 text-amber-400" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-[rgb(var(--text-primary))]">Module Already Linked</h3>
                <p className="text-xs text-[rgb(var(--text-muted))]">This will reassign the module</p>
              </div>
            </div>
            <p className="text-xs text-[rgb(var(--text-secondary))] leading-relaxed mb-5">
              <span className="font-medium text-amber-400">&quot;{stealConfirm.frontendModule}&quot;</span> is currently linked to{' '}
              <span className="font-medium text-[rgb(var(--text-primary))]">&quot;{stealConfirm.owner}&quot;</span>.
              <br /><br />
              Continuing will <span className="text-red-400 font-medium">unlink</span> it from &quot;{stealConfirm.owner}&quot; and{' '}
              <span className="text-emerald-400 font-medium">link</span> it to &quot;{name}&quot; instead.
            </p>
            <div className="flex gap-2 justify-end">
              <button onClick={() => setStealConfirm(null)}
                className="px-4 py-2 rounded-lg text-xs font-medium text-[rgb(var(--text-secondary))] hover:bg-[rgb(var(--surface-hover))] transition-colors cursor-pointer">
                Cancel
              </button>
              <button onClick={confirmSteal} disabled={mappingLoading}
                className="px-4 py-2 rounded-lg text-xs font-medium bg-amber-500/20 border border-amber-500/30 text-amber-300 hover:bg-amber-500/30 transition-colors cursor-pointer disabled:opacity-50">
                {mappingLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : "Unlink & Reassign"}
              </button>
            </div>
          </motion.div>
        </motion.div>,
        document.body
      )}

      {/* Remove Feature Confirmation */}
      <ConfirmationDialog
        open={!!removeFeatureTarget}
        onClose={() => setRemoveFeatureTarget(null)}
        onConfirm={executeRemoveFeature}
        severity="warning"
        title={`Remove Feature "${removeFeatureTarget}"`}
        description={<>This will remove the entity <strong className="text-[rgb(var(--text-primary))]">&quot;{removeFeatureTarget}&quot;</strong> from module <strong className="text-[rgb(var(--text-primary))]">&quot;{name}&quot;</strong>.</>}
        consequences={[
          "Delete the domain entity and all related files",
          "Remove commands, queries, DTOs, and handlers",
          "Remove controller endpoints for this entity",
          "This cannot be undone",
        ]}
        confirmLabel="Remove Feature"
      />

      {/* Delete Module Confirmation */}
      <ConfirmationDialog
        open={showDeleteModule}
        onClose={() => setShowDeleteModule(false)}
        onConfirm={() => {
          act(() => engineApi.deleteModule(name!), "Delete Module");
          setShowDeleteModule(false);
        }}
        severity="critical"
        title={`Delete Module "${name}"`}
        description={<>You are about to <strong className="text-red-400">permanently delete</strong> the entire <strong className="text-[rgb(var(--text-primary))]">&quot;{name}&quot;</strong> module from your platform.</>}
        consequences={[
          "Remove all backend projects (Domain, Application, Infrastructure)",
          "Remove all frontend module files",
          "Unregister from solution, Program.cs, and appsettings.json",
          "Delete all database migrations for this module",
          "This action is permanent and cannot be undone",
        ]}
        confirmText={name ?? ""}
        confirmLabel="Delete Module"
      />

      {/* Full-Screen Canvas Overlay Modal */}
      {isFullCanvasOpen && typeof document !== "undefined" && createPortal(
        <div className="fixed inset-0 z-50 bg-slate-950/95 backdrop-blur-md flex flex-col p-4 md:p-6 text-foreground animate-in fade-in duration-200">
          {/* Header */}
          <div className="flex items-center justify-between pb-4 border-b border-[rgb(var(--border-subtle))] mb-4 flex-wrap gap-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-violet-500/20 border border-violet-500/40 flex items-center justify-center text-violet-400">
                <Workflow className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-white flex items-center gap-2">
                  <span>{name} Canvas &amp; ERD Studio</span>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-violet-500/20 text-violet-300 font-mono border border-violet-500/30">
                    {effectiveBlueprint?.entities?.length ?? 0} Entities
                  </span>
                </h2>
                <p className="text-xs text-[rgb(var(--text-muted))]">
                  Full-screen multi-point relations, Mermaid ERD schema, and CQRS flow diagram
                </p>
              </div>
            </div>

            {/* Switcher & Actions */}
            <div className="flex items-center gap-2 flex-wrap">
              {/* Diagram Switcher */}
              <div className="flex items-center bg-black/40 p-1 rounded-xl border border-[rgb(var(--border-subtle))] text-xs">
                <button
                  type="button"
                  onClick={() => setFullCanvasDiagram("canvas")}
                  className={cn(
                    "px-3 py-1.5 rounded-lg font-medium transition cursor-pointer flex items-center gap-1.5",
                    fullCanvasDiagram === "canvas"
                      ? "bg-violet-600 text-white shadow-sm"
                      : "text-[rgb(var(--text-muted))] hover:text-white"
                  )}
                >
                  <Workflow className="w-3.5 h-3.5" /> Canvas
                </button>
                <button
                  type="button"
                  onClick={() => setFullCanvasDiagram("erd")}
                  className={cn(
                    "px-3 py-1.5 rounded-lg font-medium transition cursor-pointer flex items-center gap-1.5",
                    fullCanvasDiagram === "erd"
                      ? "bg-violet-600 text-white shadow-sm"
                      : "text-[rgb(var(--text-muted))] hover:text-white"
                  )}
                >
                  <FileCode className="w-3.5 h-3.5" /> Mermaid ERD
                </button>
                <button
                  type="button"
                  onClick={() => setFullCanvasDiagram("cqrs")}
                  className={cn(
                    "px-3 py-1.5 rounded-lg font-medium transition cursor-pointer flex items-center gap-1.5",
                    fullCanvasDiagram === "cqrs"
                      ? "bg-violet-600 text-white shadow-sm"
                      : "text-[rgb(var(--text-muted))] hover:text-white"
                  )}
                >
                  <Layers className="w-3.5 h-3.5" /> CQRS Flow
                </button>
              </div>

              {/* Copy diagram code button */}
              {(fullCanvasDiagram === "erd" || fullCanvasDiagram === "cqrs") && (
                <button
                  type="button"
                  onClick={() => {
                    const text = fullCanvasDiagram === "erd" ? fullCanvasErd : fullCanvasCqrs;
                    navigator.clipboard.writeText(text);
                    setCopiedCanvasMermaid(true);
                    setTimeout(() => setCopiedCanvasMermaid(false), 2000);
                  }}
                  className="px-3 py-1.5 rounded-xl border border-[rgb(var(--border-subtle))] bg-white/5 hover:bg-white/10 text-xs text-white flex items-center gap-1.5 transition cursor-pointer"
                >
                  {copiedCanvasMermaid ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-violet-400" />}
                  <span>{copiedCanvasMermaid ? "Copied!" : "Copy Code"}</span>
                </button>
              )}

              {/* Close Button */}
              <button
                type="button"
                onClick={() => setIsFullCanvasOpen(false)}
                className="p-2 rounded-xl border border-[rgb(var(--border-subtle))] bg-white/5 hover:bg-white/10 text-[rgb(var(--text-muted))] hover:text-white transition cursor-pointer"
                title="Close Full Canvas"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Main Visual Workspace */}
          <div className="flex-1 w-full rounded-2xl border border-[rgb(var(--border-subtle))] bg-slate-950/80 overflow-hidden relative flex flex-col">
            {fullCanvasDiagram === "canvas" ? (
              <RelationsCanvas
                blueprint={effectiveBlueprint}
                workspaceModules={allModules.map((m) => ({ module: m.name, entities: m.entities }))}
                readOnly={true}
              />
            ) : fullCanvasDiagram === "erd" ? (
              <div className="flex-1 overflow-auto p-6 flex flex-col items-center">
                <MermaidView source={fullCanvasErd} />
              </div>
            ) : (
              <div className="flex-1 overflow-auto p-6 flex flex-col items-center">
                <MermaidView source={fullCanvasCqrs} />
              </div>
            )}
          </div>
        </div>,
        document.body
      )}

      {/* Inspect Entity Modal */}
      {inspectingEntity && inspectedEntityData && typeof document !== "undefined" && createPortal(
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 md:p-6 animate-in fade-in duration-150">
          <div className="w-full max-w-4xl max-h-[90vh] bg-slate-950 border border-[rgb(var(--border-subtle))] rounded-2xl flex flex-col shadow-2xl overflow-hidden">
            {/* Header */}
            <div className="p-4 border-b border-[rgb(var(--border-subtle))] flex items-center justify-between gap-3 bg-[rgb(var(--surface-base))]">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-blue-500/15 border border-blue-500/30 flex items-center justify-center text-blue-400">
                  <Eye className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white flex items-center gap-2">
                    <span>{inspectingEntity}</span>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-muted text-muted-foreground border border-border">
                      [{inspectedEntityData.spec.schema || (name || "app").toLowerCase()}].[{inspectedEntityData.spec.tableName || inspectingEntity}]
                    </span>
                  </h3>
                  <p className="text-xs text-[rgb(var(--text-muted))]">
                    Inspecting existing entity schema, domain definition, and EF Core mapping
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleEditEntityInStudio(inspectingEntity)}
                  className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-medium flex items-center gap-1.5 transition cursor-pointer shadow-sm"
                  title={`Open ${inspectingEntity} in Studio Visual Schema Builder to edit properties and composite indexes`}
                >
                  <Database className="w-3.5 h-3.5" /> Edit in Studio
                </button>
                <button
                  type="button"
                  onClick={() => router.push(`/generators?id=evolve-entity&module=${encodeURIComponent(name!)}&entity=${encodeURIComponent(inspectingEntity)}`)}
                  className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium flex items-center gap-1.5 transition cursor-pointer"
                >
                  <Zap className="w-3.5 h-3.5" /> Evolve Entity
                </button>
                <button
                  type="button"
                  onClick={() => setInspectingEntity(null)}
                  className="p-1.5 rounded-lg hover:bg-white/10 text-[rgb(var(--text-muted))] hover:text-white transition cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Sub-Tabs: Properties, C# Domain Entity, EF Core Config, SQL DDL */}
            <div className="flex items-center gap-1 px-4 py-2 border-b border-[rgb(var(--border-subtle))] bg-black/20 text-xs">
              {[
                { id: "properties", label: "Properties & Schema" },
                { id: "entityCode", label: "C# Domain Entity" },
                { id: "efConfig", label: "EF Core Configuration" },
                { id: "sqlDdl", label: "SQL DDL" },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setInspectTab(t.id as any)}
                  className={cn(
                    "px-3 py-1.5 rounded-lg font-medium transition cursor-pointer",
                    inspectTab === t.id
                      ? "bg-violet-600/20 text-violet-300 border border-violet-500/40"
                      : "text-[rgb(var(--text-muted))] hover:text-white"
                  )}
                >
                  {t.label}
                </button>
              ))}

              {inspectTab !== "properties" && (
                <button
                  type="button"
                  onClick={() => {
                    const code =
                      inspectTab === "entityCode"
                        ? inspectedEntityData.entityCode
                        : inspectTab === "efConfig"
                        ? inspectedEntityData.efConfigCode
                        : inspectedEntityData.sqlCode;
                    navigator.clipboard.writeText(code);
                    setCopiedInspectCode(true);
                    setTimeout(() => setCopiedInspectCode(false), 2000);
                  }}
                  className="ml-auto px-2.5 py-1 rounded-lg border border-[rgb(var(--border-subtle))] bg-white/5 hover:bg-white/10 text-xs text-white flex items-center gap-1 transition cursor-pointer"
                >
                  {copiedInspectCode ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-blue-400" />}
                  <span>{copiedInspectCode ? "Copied!" : "Copy Code"}</span>
                </button>
              )}
            </div>

            {/* Content Body */}
            <div className="flex-1 overflow-auto p-4">
              {inspectTab === "properties" ? (
                <div className="space-y-4">
                  <div className="rounded-xl border border-[rgb(var(--border-subtle))] bg-black/20 overflow-hidden">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-[rgb(var(--border-subtle))] bg-[rgb(var(--surface-base))] text-[10px] uppercase text-[rgb(var(--text-muted))] text-left">
                          <th className="py-2 px-3">Property</th>
                          <th className="py-2 px-3">Type</th>
                          <th className="py-2 px-3">Modifiers</th>
                          <th className="py-2 px-3">Details</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[rgb(var(--border-subtle))]/40 font-mono text-[11px]">
                        {/* PK row */}
                        <tr className="text-amber-400/90">
                          <td className="py-2 px-3 font-semibold flex items-center gap-1.5">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-400" /> Id
                          </td>
                          <td className="py-2 px-3">Guid</td>
                          <td className="py-2 px-3">
                            <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px]">PRIMARY KEY</span>
                          </td>
                          <td className="py-2 px-3 text-[rgb(var(--text-muted))]">Auto-generated Guid</td>
                        </tr>
                        {/* Properties */}
                        {inspectedEntityData.spec.properties?.map((p: any) => (
                          <tr key={p.name} className="hover:bg-white/[0.02]">
                            <td className="py-2 px-3 text-slate-200 font-medium">{p.name}</td>
                            <td className="py-2 px-3 text-cyan-300">{p.type}</td>
                            <td className="py-2 px-3 flex items-center gap-1 flex-wrap">
                              {p.isRequired && <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[10px]">REQUIRED</span>}
                              {p.isUnique && <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px]">UNIQUE</span>}
                              {p.isIndexed && <span className="px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-300 text-[10px]">INDEXED</span>}
                              {p.maxLength && <span className="px-1.5 py-0.5 rounded bg-muted text-muted-foreground text-[10px]">max({p.maxLength})</span>}
                            </td>
                            <td className="py-2 px-3 text-[rgb(var(--text-muted))]">
                              {p.enumValues?.length ? `Enum: ${p.enumValues.join(", ")}` : (p.description || "—")}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Relations if any */}
                  {inspectedEntityData.spec.relations && inspectedEntityData.spec.relations.length > 0 && (
                    <div className="space-y-2">
                      <h4 className="text-xs uppercase font-semibold text-[rgb(var(--text-muted))]">Entity Relations</h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {inspectedEntityData.spec.relations.map((rel: any) => (
                          <div key={rel.name} className="p-2.5 rounded-lg bg-black/20 border border-[rgb(var(--border-subtle))] text-xs font-mono flex items-center justify-between">
                            <span className="text-blue-300">{rel.name}Id</span>
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-300">
                              {rel.kind} → {rel.target.module ? `${rel.target.module}.${rel.target.entity}` : rel.target.entity}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : inspectTab === "entityCode" ? (
                <pre className="p-4 rounded-xl bg-black/40 border border-[rgb(var(--border-subtle))] font-mono text-xs text-slate-200 overflow-x-auto whitespace-pre leading-relaxed">
                  {inspectedEntityData.entityCode}
                </pre>
              ) : inspectTab === "efConfig" ? (
                <pre className="p-4 rounded-xl bg-black/40 border border-[rgb(var(--border-subtle))] font-mono text-xs text-slate-200 overflow-x-auto whitespace-pre leading-relaxed">
                  {inspectedEntityData.efConfigCode}
                </pre>
              ) : (
                <pre className="p-4 rounded-xl bg-black/40 border border-[rgb(var(--border-subtle))] font-mono text-xs text-slate-200 overflow-x-auto whitespace-pre leading-relaxed">
                  {inspectedEntityData.sqlCode}
                </pre>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}

// ─── Reusable Sub-Components ──────────────────────────────────────

function FrontendSection({ icon: Icon, label, items, color }: {
  icon: React.ElementType; label: string; items: string[]; color: string;
}) {
  return (
    <div>
      <div className="flex items-center gap-2 mb-2">
        <Icon className={cn("w-4 h-4", color)} />
        <h4 className="text-xs font-semibold text-[rgb(var(--text-secondary))]">{label}</h4>
        <span className="text-[10px] text-[rgb(var(--text-muted))] ml-auto">{items.length}</span>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
        {items.map((item, idx) => (
          <div key={`${idx}-${item}`} className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[rgb(var(--surface-base))] text-xs">
            <ChevronRight className="w-3 h-3 text-[rgb(var(--text-muted))]" />
            <span className="text-[rgb(var(--text-secondary))] font-medium truncate">{item}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function ActionButton({ label, icon: Icon, color, disabled, onClick }: {
  label: string; icon: React.ElementType; color: string; disabled: boolean;
  onClick: () => void;
}) {
  const colorClasses: Record<string, string> = {
    blue: "hover:bg-blue-500/10 hover:text-blue-400 hover:border-blue-500/30",
    cyan: "hover:bg-cyan-500/10 hover:text-cyan-400 hover:border-cyan-500/30",
    green: "hover:bg-green-500/10 hover:text-green-400 hover:border-green-500/30",
    amber: "hover:bg-amber-500/10 hover:text-amber-400 hover:border-amber-500/30",
    violet: "hover:bg-violet-500/10 hover:text-violet-400 hover:border-violet-500/30",
    orange: "hover:bg-orange-500/10 hover:text-orange-400 hover:border-orange-500/30",
    emerald: "hover:bg-emerald-500/10 hover:text-emerald-400 hover:border-emerald-500/30",
    red: "hover:bg-red-500/10 hover:text-red-400 hover:border-red-500/30",
  };
  return (
    <button onClick={onClick} disabled={disabled}
      className={cn(
        "flex items-center gap-2 px-3 py-2.5 rounded-xl text-xs font-medium border border-[rgb(var(--border-subtle))] text-[rgb(var(--text-secondary))]",
        colorClasses[color] ?? colorClasses.blue,
        "disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer transition-all"
      )}>
      <Icon className="w-3.5 h-3.5" /> {label}
    </button>
  );
}
