"use client";

import { useEffect, useState, useCallback, useMemo } from "react";
import { createPortal } from "react-dom";
import { useParams, useRouter } from "next/navigation";
import { motion } from "framer-motion";
import {
  ArrowLeft, Blocks, Server, Globe, Layers, Database, Plus, Hammer,
  WifiOff, FileCode, ChevronRight, X, Trash2, Loader2, Component,
  Layout, Eye, Workflow, BookOpen, Link2, ChevronDown, Check, AlertTriangle, Filter,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { engineApi, type ModuleInfo, type FrontendModuleDetail, type FrontendModuleEntry } from "@/lib/engine-client";
import { useEngine } from "@/hooks/use-engine";
import { useRunCommand } from "@/hooks/use-run-command";
import { ConfirmationDialog } from "@/components/confirmation-dialog";
import { PropertyBuilder, type PropertyItem } from "@/components/PropertyBuilder/PropertyBuilder";
import { LucideIconPicker } from "@/components/IconPicker/LucideIconPicker";
import { LiveIdePreview } from "@/components/LiveIdePreview/LiveIdePreview";
import { toast } from "sonner";

type DetailTab = "entities" | "frontend" | "actions";

export default function ModuleDetailPage() {
  const { name } = useParams<{ name: string }>();
  const router = useRouter();
  const { connected, enginePort } = useEngine({ pollInterval: 10_000 });
  const { run } = useRunCommand();
  const [module, setModule] = useState<ModuleInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<DetailTab>("entities");

  // Add Feature form state
  const [showAddFeature, setShowAddFeature] = useState(false);
  const [featureEntity, setFeatureEntity] = useState("");
  const [featureProps, setFeatureProps] = useState("");
  const [featureIcon, setFeatureIcon] = useState("Box");
  const [featureParadigm, setFeatureParadigm] = useState<"ddd" | "standard">("ddd");
  const [featureAstProps, setFeatureAstProps] = useState<PropertyItem[]>([]);
  const [featureWithWebhooks, setFeatureWithWebhooks] = useState(false);
  const [featureNoCustomFields, setFeatureNoCustomFields] = useState(false);
  const [addingFeature, setAddingFeature] = useState(false);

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

  const toggleFilter = (feName: string) => {
    setActiveFilters(prev =>
      prev.includes(feName)
        ? prev.filter(f => f !== feName)
        : [...prev, feName]
    );
  };

  const refreshAll = useCallback(async () => {
    if (!connected || !name) return;
    const [mods, feModules, mapping] = await Promise.all([
      engineApi.getModules(),
      engineApi.getFrontendModules(),
      engineApi.getFrontendMapping(name),
    ]);
    const m = mods.find(mod => mod.name.toLowerCase() === name.toLowerCase());
    setModule(m ?? null);
    setFrontendModules(feModules);
    setMappedFrontends(mapping.frontendModules);
  }, [connected, name]);

  useEffect(() => {
    if (!connected || !name) { setLoading(false); return; }
    let mounted = true;
    refreshAll().then(() => { if (mounted) setLoading(false); })
      .catch(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; };
  }, [connected, name, refreshAll]);

  const handleAddMapping = async (frontendModule: string) => {
    if (!name) return;

    // If this frontend is already linked to another backend, show confirm dialog
    const entry = frontendModules.find(fm => fm.name === frontendModule);
    if (entry?.mappedTo && entry.mappedTo.toLowerCase() !== name.toLowerCase()) {
      setStealConfirm({ frontendModule, owner: entry.mappedTo });
      return;
    }

    // Already linked to this module? skip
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

  const handleAddFeature = async () => {
    if (!featureEntity.trim()) { toast.error("Entity name is required"); return; }
    if (!featureProps.trim()) { toast.error("Properties are required"); return; }
    if (!/^[A-Za-z][A-Za-z0-9]*$/.test(featureEntity)) {
      toast.error("Entity name must be alphanumeric and start with a letter");
      return;
    }
    setAddingFeature(true);
    try {
      await engineApi.addFeature(name!, featureEntity.trim(), featureProps.trim(), {
        withWebhooks: featureWithWebhooks || undefined,
        noCustomFields: featureNoCustomFields || undefined,
      });
      toast.success(`Feature "${featureEntity}" creation started`);
      setShowAddFeature(false);
      setFeatureEntity("");
      setFeatureProps("");
      setFeatureWithWebhooks(false);
      setFeatureNoCustomFields(false);
      // Refresh
      setTimeout(async () => {
        const mods = await engineApi.getModules();
        const m = mods.find(mod => mod.name.toLowerCase() === name!.toLowerCase());
        if (m) setModule(m);
      }, 3000);
    } catch (e: any) { toast.error(e.message); }
    finally { setAddingFeature(false); }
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

  // Compute filtered frontend data based on activeFilters
  const filteredFe = useMemo((): FrontendModuleDetail | undefined => {
    if (!module) return fe;
    const detailsMap = module.frontendDetailsMap;
    // No filters active OR no per-module data → show merged
    if (activeFilters.length === 0 || !detailsMap) return fe;
    // Merge only the selected modules' data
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

  const tabs: { id: DetailTab; label: string; count: number }[] = [
    { id: "entities", label: "Entities", count: module?.entities.length ?? 0 },
    { id: "frontend", label: "Frontend", count: feTotal },
    { id: "actions", label: "Actions", count: 0 },
  ];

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
          <button onClick={() => setShowAddFeature(true)}
            className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium bg-violet-500 text-white hover:bg-violet-600 transition-all">
            <Plus className="w-4 h-4" /> Add Feature
          </button>
        )}
      </motion.div>

      {!connected && (
        <div className="flex items-center gap-3 px-4 py-3 rounded-xl bg-amber-500/10 border border-amber-500/20">
          <WifiOff className="w-4 h-4 text-amber-400" />
          <p className="text-sm text-amber-300">Start the engine on port {enginePort} to view module details.</p>
        </div>
      )}

      {/* Add Feature Form */}
      {showAddFeature && (
        <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}
          className="glass-card p-6 space-y-6">
          <div className="flex items-center justify-between border-b border-[rgb(var(--border-subtle))] pb-4">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-violet-500/10 border border-violet-500/20 flex items-center justify-center text-violet-400">
                <Blocks className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-base font-bold text-[rgb(var(--text-primary))]">Scaffold New Feature to {name}</h3>
                <p className="text-xs text-[rgb(var(--text-muted))]">Full-Stack CQRS, DDD AggregateRoot &amp; Sub-Module MVVM Stack</p>
              </div>
            </div>
            <button onClick={() => setShowAddFeature(false)} className="p-1 rounded-lg hover:bg-[rgb(var(--surface-hover))] text-[rgb(var(--text-muted))] hover:text-[rgb(var(--text-primary))] cursor-pointer">
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left 7 Columns: Entity Definition Form */}
            <div className="lg:col-span-7 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-[rgb(var(--text-secondary))] mb-1 block">Entity Name (Singular)</label>
                  <input type="text" value={featureEntity} onChange={e => setFeatureEntity(e.target.value)}
                    placeholder="e.g. Invoice, Product, Report"
                    className="w-full px-3 py-2 rounded-lg bg-[rgb(var(--surface-base))] border border-[rgb(var(--border-subtle))] text-sm font-medium text-[rgb(var(--text-primary))] outline-none focus:border-violet-500 font-mono" />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[rgb(var(--text-secondary))] mb-1 block">Architecture Model</label>
                  <select
                    value={featureParadigm}
                    onChange={e => setFeatureParadigm(e.target.value as "ddd" | "standard")}
                    className="w-full px-3 py-2 rounded-lg bg-[rgb(var(--surface-base))] border border-[rgb(var(--border-subtle))] text-sm text-[rgb(var(--text-primary))] outline-none focus:border-violet-500 cursor-pointer"
                  >
                    <option value="ddd">DDD AggregateRoot&lt;Guid&gt; (Encapsulated Factory &amp; Events)</option>
                    <option value="standard">Standard AuditableEntity</option>
                  </select>
                </div>
              </div>

              {/* Navigation Menu Lucide Icon Picker */}
              <div>
                <label className="text-xs font-semibold text-[rgb(var(--text-secondary))] mb-1.5 block">
                  Workspace &amp; Menu Icon
                </label>
                <LucideIconPicker
                  selectedIcon={featureIcon}
                  onSelectIcon={(icon) => setFeatureIcon(icon)}
                />
              </div>

              {/* Property Builder Table */}
              <div>
                <label className="text-xs font-semibold text-[rgb(var(--text-secondary))] mb-1.5 block">
                  Entity Attributes &amp; Fields
                </label>
                <PropertyBuilder
                  onChange={(serialized, ast) => {
                    setFeatureProps(serialized);
                    setFeatureAstProps(ast);
                  }}
                />
              </div>

              {/* Advanced Configuration Checkboxes */}
              <div className="p-3 rounded-xl bg-black/15 border border-[rgb(var(--border-subtle))] space-y-2">
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    id="feature-webhooks"
                    checked={featureWithWebhooks}
                    onChange={e => setFeatureWithWebhooks(e.target.checked)}
                    className="w-4 h-4 rounded border-[rgb(var(--border-subtle))] accent-violet-500 cursor-pointer"
                  />
                  <label htmlFor="feature-webhooks" className="text-xs text-[rgb(var(--text-secondary))] cursor-pointer select-none">
                    Enable Webhook Events <span className="text-[rgb(var(--text-muted))]">(IWebhookEmitter on CRUD commands)</span>
                  </label>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    id="feature-no-custom-fields"
                    checked={featureNoCustomFields}
                    onChange={e => setFeatureNoCustomFields(e.target.checked)}
                    className="w-4 h-4 rounded border-[rgb(var(--border-subtle))] accent-violet-500 cursor-pointer"
                  />
                  <label htmlFor="feature-no-custom-fields" className="text-xs text-[rgb(var(--text-secondary))] cursor-pointer select-none">
                    Skip Custom Fields Catalog Registration
                  </label>
                </div>
              </div>

              <button onClick={handleAddFeature} disabled={addingFeature || !featureEntity.trim() || !featureProps.trim()}
                className="w-full py-2.5 rounded-xl bg-violet-500 text-white text-sm font-semibold hover:bg-violet-600 disabled:opacity-50 disabled:cursor-not-allowed transition-all flex items-center justify-center gap-2 shadow-lg shadow-violet-500/20 cursor-pointer">
                {addingFeature ? <><Loader2 className="w-4 h-4 animate-spin" /> Scaffolding 28 Full-Stack Files...</> : `Scaffold ${featureEntity || "Feature"} (18 Backend + 10 Frontend)`}
              </button>
            </div>

            {/* Right 5 Columns: Live IDE Monaco/Virtual Preview */}
            <div className="lg:col-span-5">
              <LiveIdePreview
                moduleName={name || "Inventory"}
                entityName={featureEntity || "Item"}
                properties={featureAstProps}
                paradigm={featureParadigm}
              />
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
                {t.count > 0 && <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-[rgb(var(--surface-base))]">{t.count}</span>}
              </button>
            ))}
          </div>

          {/* Tab Content */}
          <motion.div key={tab} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
            {tab === "entities" ? (
              <div className="glass-card p-5">
                <h3 className="text-sm font-semibold text-[rgb(var(--text-primary))] mb-3">
                  Entities ({module.entities.length})
                </h3>
                {module.entities.length === 0 ? (
                  <p className="text-xs text-[rgb(var(--text-muted))] text-center py-4">No entities found — add a feature to get started</p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {module.entities.map(entity => (
                      <div key={entity}
                        className="flex items-center gap-2 px-3 py-2.5 rounded-lg bg-[rgb(var(--surface-base))] hover:bg-[rgb(var(--surface-hover))] transition-colors text-xs group">
                        <FileCode className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                        <span className="text-[rgb(var(--text-secondary))] font-medium flex-1">{entity}</span>
                        <button onClick={() => handleRemoveFeature(entity)} title={`Remove ${entity}`}
                          className="p-1 rounded hover:bg-red-500/10 text-[rgb(var(--text-muted))] hover:text-red-400 opacity-0 group-hover:opacity-100 transition-all">
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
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

                {/* Sync API Section */}
                <div className="mt-4 pt-4 border-t border-[rgb(var(--border-subtle))]">
                  <h4 className="text-xs font-semibold text-[rgb(var(--text-secondary))] mb-2">Swagger → TypeScript Sync</h4>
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
                      className="px-3 py-1.5 rounded-lg bg-blue-500 text-white text-xs font-medium hover:bg-blue-600 transition-all disabled:opacity-50"
                    >
                      Sync
                    </button>
                  </div>
                </div>
              </div>
            )}
          </motion.div>
        </>
      )}
    </div>

      {/* Steal Confirmation Dialog — rendered via portal at document.body to avoid layout issues */}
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

      {/* Remove Feature Confirmation (Warning tier) */}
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

      {/* Delete Module Confirmation (Critical tier) */}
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
  // Static color map — Tailwind cannot tree-shake dynamic template literals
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
