"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import {
  Blocks, Plus, Server, Globe, Layers, ChevronRight, WifiOff, RefreshCcw, X, Box,
  Eye, Zap, Trash2, Tag, Download, Upload, Sparkles, ChevronDown,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { engineApi, type ModuleInfo } from "@/lib/engine-client";
import { useEngine } from "@/hooks/use-engine";
import { LucideIconPicker } from "@/components/IconPicker/LucideIconPicker";
import { EntityConfigBuilder } from "@/components/EntityBuilder/EntityConfigBuilder";
import { LiveIdePreview } from "@/components/LiveIdePreview/LiveIdePreview";
import {
  BLUEPRINT_PRESETS,
  assertWorkspacePolicies,
  ENTITY_NAME_RE,
  downloadBlueprint,
  fromBlueprintJson,
  makeEntity,
  prop,
  toModuleBlueprint,
  type EntityDraft,
  type ModuleDraft,
} from "@/lib/blueprint";
import { serializeProperties } from "@/components/PropertyBuilder/PropertyBuilder";
import { useBlueprintStore } from "@/stores/use-blueprint-store";
import { toast } from "sonner";

const INPUT = "w-full px-3 py-1.5 rounded-lg bg-[rgb(var(--surface-base))] border border-[rgb(var(--border-subtle))] text-xs text-[rgb(var(--text-primary))] outline-none focus:border-violet-500 transition-colors";
const CHIP_OFF = "text-[rgb(var(--text-muted))] border-[rgb(var(--border-subtle))] hover:bg-[rgb(var(--surface-hover))]";
const ON_CLASS = {
  amber: "bg-amber-500/20 text-amber-400 border-amber-500/30",
  cyan: "bg-cyan-500/20 text-cyan-400 border-cyan-500/30",
  rose: "bg-rose-500/20 text-rose-400 border-rose-500/30",
  fuchsia: "bg-fuchsia-500/20 text-fuchsia-400 border-fuchsia-500/30",
} as const;

const defaultEntities = (): EntityDraft[] => [
  makeEntity("Item", [prop("Title", "string"), prop("Amount", "decimal", { minValue: 0, format: "money", uiWidget: "CurrencyInput" })]),
];

export default function ModulesPage() {
  const { connected, retry, enginePort } = useEngine({ pollInterval: 10_000 });
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const [modules, setModules] = useState<ModuleInfo[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [newModuleName, setNewModuleName] = useState("");
  const [createOption, setCreateOption] = useState<"full" | "backend" | "frontend">("full");
  const [bareSkeleton, setBareSkeleton] = useState(false);
  const [entities, setEntities] = useState<EntityDraft[]>(defaultEntities);
  const [dryRun, setDryRun] = useState(false);
  const [noCache, setNoCache] = useState(false);
  const [noCleanerBgService, setNoCleanerBgService] = useState(false);
  const [noCustomFields, setNoCustomFields] = useState(false);
  const [creating, setCreating] = useState(false);
  const [showWorkspaceSettings, setShowWorkspaceSettings] = useState(false);

  const [workspaceType, setWorkspaceType] = useState<"Module" | "User">("Module");
  const [contextScope, setContextScope] = useState<"TenantOnly" | "PlatformOnly" | "Both">("TenantOnly");
  const [workspaceIcon, setWorkspaceIcon] = useState("Layers");
  const [featureFlag, setFeatureFlag] = useState("");
  const [colorHue, setColorHue] = useState("");
  const [homeRoute, setHomeRoute] = useState("");
  const [platformHomeRoute, setPlatformHomeRoute] = useState("");
  const [requiredPermission, setRequiredPermission] = useState("");

  useEffect(() => {
    if (!connected) return;
    let mounted = true;
    engineApi.getModules().then((data) => { if (mounted) setModules(data); }).catch(() => {});
    return () => { mounted = false; };
  }, [connected]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const presetId = params.get("preset");
    if (presetId) {
      const preset = BLUEPRINT_PRESETS.find((p) => p.id === presetId);
      if (preset) {
        setBareSkeleton(false);
        setEntities(preset.build());
        setNewModuleName((n) => n || preset.module);
        setShowCreate(true);
      }
    }
  }, []);

  const validationErrors = useMemo(() => {
    const errs: string[] = [];
    if (!bareSkeleton) {
      const seen = new Set<string>();
      for (const e of entities) {
        if (!ENTITY_NAME_RE.test(e.name)) errs.push(`Entity "${e.name || "(unnamed)"}" must be PascalCase`);
        if (seen.has(e.name)) errs.push(`Duplicate entity "${e.name}"`);
        seen.add(e.name);
        if (!e.properties.some((p) => p.name.trim())) errs.push(`Entity "${e.name}" needs at least one property`);
      }
    }
    return errs;
  }, [bareSkeleton, entities]);

  const draft = (): ModuleDraft => ({
    module: newModuleName.trim(),
    workspaceType,
    contextScope,
    featureFlag: featureFlag.trim() || undefined,
    colorHue: colorHue.trim() ? Number(colorHue) : undefined,
    icon: workspaceIcon,
    entities: bareSkeleton ? [] : entities,
  });

  const setStoreBlueprint = useBlueprintStore((s) => s.setBlueprint);
  useEffect(() => {
    setStoreBlueprint(
      toModuleBlueprint({
        module: newModuleName.trim() || "ActiveModule",
        workspaceType,
        contextScope,
        featureFlag: featureFlag.trim() || undefined,
        colorHue: colorHue.trim() ? Number(colorHue) : undefined,
        icon: workspaceIcon,
        entities: bareSkeleton ? [] : entities,
      })
    );
  }, [newModuleName, workspaceType, contextScope, featureFlag, colorHue, workspaceIcon, bareSkeleton, entities, setStoreBlueprint]);

  const applyDraft = (d: ModuleDraft) => {
    setNewModuleName(d.module);
    setWorkspaceType(d.workspaceType);
    setContextScope(d.contextScope);
    setFeatureFlag(d.featureFlag ?? "");
    setColorHue(d.colorHue !== undefined ? String(d.colorHue) : "");
    if (d.icon) setWorkspaceIcon(d.icon);
    setBareSkeleton(d.entities.length === 0);
    setEntities(d.entities.length ? d.entities : defaultEntities());
  };

  const handleImport = async (file: File | undefined) => {
    if (!file) return;
    try {
      applyDraft(fromBlueprintJson(JSON.parse(await file.text())));
      setShowCreate(true);
      toast.success(`Imported ${file.name}`);
    } catch (err) {
      toast.error(`Invalid blueprint: ${(err as Error).message}`);
    }
  };

  const resetForm = () => {
    setNewModuleName(""); setBareSkeleton(false); setEntities(defaultEntities());
    setDryRun(false); setNoCache(false); setNoCleanerBgService(false); setNoCustomFields(false);
    setWorkspaceType("Module"); setContextScope("TenantOnly"); setFeatureFlag(""); setColorHue("");
    setHomeRoute(""); setPlatformHomeRoute(""); setRequiredPermission("");
  };

  const handleCreate = async () => {
    const name = newModuleName.trim();
    if (!name) { toast.error("Module name is required"); return; }
    if (!/^[A-Za-z][A-Za-z0-9]*$/.test(name)) { toast.error("Module name must be alphanumeric and start with a letter"); return; }
    if (validationErrors.length) { toast.error(validationErrors[0]); return; }
    setCreating(true);
    try {
      const anyWebhooks = entities.some((e) => e.enterprise.webhooks);
      const bp = bareSkeleton ? undefined : toModuleBlueprint(draft());
      await engineApi.createModule(name, {
        backendOnly: createOption === "backend",
        frontendOnly: createOption === "frontend",
        withNoEntity: bareSkeleton || undefined,
        withWebhooks: (!bareSkeleton && anyWebhooks) || undefined,
        blueprint: bp,
        entities: bareSkeleton ? undefined : entities.map((e) => ({
          name: e.name, properties: serializeProperties(e.properties), paradigm: e.paradigm,
          options: { ...e.enterprise }, stateMachine: e.stateMachine && e.stateMachine.transitions.length ? e.stateMachine : undefined,
        })),
        dryRun: dryRun || undefined,
        noCache: noCache || undefined,
        noCleanerBgService: noCleanerBgService || undefined,
        noCustomFields: noCustomFields || undefined,
        workspaceType,
        contextScope,
        featureFlag: featureFlag.trim() || undefined,
        colorHue: colorHue.trim() || undefined,
        homeRoute: homeRoute.trim() || undefined,
        platformHomeRoute: platformHomeRoute.trim() || undefined,
        requiredPermission: requiredPermission.trim() || undefined,
      });
      toast.success(dryRun ? `Dry run for "${name}" started` : `Module "${name}" creation started`);
      setShowCreate(false);
      resetForm();
      if (!dryRun) setTimeout(() => { engineApi.getModules().then(setModules).catch(() => {}); }, 3000);
    } catch (err) {
      toast.error(`Failed: ${(err as Error).message}`);
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="page-container">
      <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-violet-500 to-violet-600 flex items-center justify-center">
            <Blocks className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-[rgb(var(--text-primary))]">Modules</h1>
            <p className="text-sm text-[rgb(var(--text-secondary))]">Backend &amp; frontend platform modules</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <input ref={fileInput} type="file" accept=".json,application/json" className="sr-only"
            onChange={(e) => { void handleImport(e.target.files?.[0]); e.target.value = ""; }} />
          <button onClick={() => fileInput.current?.click()} disabled={!connected}
            className="flex items-center gap-2 px-3 py-2 rounded-xl text-sm border border-[rgb(var(--border-subtle))] text-[rgb(var(--text-secondary))] hover:bg-[rgb(var(--surface-hover))] disabled:opacity-50 cursor-pointer">
            <Upload className="w-4 h-4" /> Import Blueprint
          </button>
          <button onClick={() => setShowCreate(true)} disabled={!connected}
            className={cn("flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-all",
              connected ? "bg-violet-500 text-white hover:bg-violet-600 cursor-pointer" : "bg-[rgb(var(--surface-elevated))] text-[rgb(var(--text-muted))] cursor-not-allowed")}>
            <Plus className="w-4 h-4" /> Create Module
          </button>
        </div>
      </motion.div>

      {!connected && (
        <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}
          className="flex items-center gap-3 px-4 py-3 rounded-xl bg-amber-500/10 border border-amber-500/20">
          <WifiOff className="w-4 h-4 text-amber-400" />
          <div className="flex-1">
            <p className="text-sm text-amber-300 font-medium">Engine not connected</p>
            <p className="text-xs text-amber-400/70">Start the engine on port {enginePort} to discover modules.</p>
          </div>
          <button onClick={retry} className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium text-amber-400 border border-amber-500/30 hover:bg-amber-500/10">
            <RefreshCcw className="w-3 h-3" /> Retry
          </button>
        </motion.div>
      )}

      {showCreate && (
        <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} className="glass-card p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 mb-4 border-b border-[rgb(var(--border-subtle))]">
            <div>
              <h3 className="text-sm font-bold text-[rgb(var(--text-primary))]">Create New Module — Studio 3.0 Visual Architect</h3>
              <p className="text-[11px] text-[rgb(var(--text-muted))]">Full multi-entity blueprint, searchable FK relationships, RBAC matrix, custom endpoints &amp; live IDE preview</p>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="flex items-center gap-1 text-[11px] font-medium text-[rgb(var(--text-secondary))] mr-1">
                <Sparkles className="w-3 h-3 text-amber-400" /> Presets:
              </span>
              {BLUEPRINT_PRESETS.map((p) => (
                <button key={p.id} type="button" title={p.description}
                  onClick={() => { setBareSkeleton(false); setEntities(p.build()); setNewModuleName((n) => n || p.module); }}
                  className="px-2 py-1 rounded-md bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/25 text-[10px] text-amber-300 cursor-pointer">
                  {p.label}
                </button>
              ))}
              <button type="button" disabled={!newModuleName.trim()} onClick={() => downloadBlueprint(draft())}
                className="px-2.5 py-1 rounded-md border border-[rgb(var(--border-subtle))] text-[10px] text-[rgb(var(--text-secondary))] flex items-center gap-1 disabled:opacity-40 cursor-pointer">
                <Download className="w-3 h-3" /> Export .scripe-blueprint.json
              </button>
              <button onClick={() => { setShowCreate(false); resetForm(); }} aria-label="Close"
                className="p-1 text-[rgb(var(--text-muted))] hover:text-[rgb(var(--text-primary))] cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            {/* Left 7 Columns: Module Metadata + 5-Step Tabbed EntityConfigBuilder */}
            <div className="xl:col-span-7 space-y-4 min-w-0">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 p-3.5 rounded-xl bg-black/15 border border-[rgb(var(--border-subtle))]">
                <div className="sm:col-span-5">
                  <label className="text-[10px] uppercase tracking-wider font-semibold text-[rgb(var(--text-muted))] mb-1 block">Module Name</label>
                  <div className="flex items-center gap-2">
                    <LucideIconPicker mode="popover" selectedIcon={workspaceIcon} onSelectIcon={setWorkspaceIcon} />
                    <input type="text" value={newModuleName} onChange={(e) => setNewModuleName(e.target.value)}
                      placeholder="e.g. Billing, Analytics" className={INPUT} />
                  </div>
                </div>
                <div className="sm:col-span-4">
                  <label className="text-[10px] uppercase tracking-wider font-semibold text-[rgb(var(--text-muted))] mb-1 block">Target Stack</label>
                  <div className="flex gap-1">
                    {(["full", "backend", "frontend"] as const).map((opt) => (
                      <button key={opt} type="button" onClick={() => setCreateOption(opt)}
                        className={cn("flex-1 py-1.5 rounded-lg text-[11px] font-medium border cursor-pointer",
                          createOption === opt ? "bg-violet-500/20 text-violet-400 border-violet-500/30" : CHIP_OFF)}>
                        {opt === "full" ? "Full" : opt === "backend" ? "Backend" : "Frontend"}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="sm:col-span-3 flex items-end">
                  <label className={cn("w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg cursor-pointer border text-[11px] font-medium select-none",
                    bareSkeleton ? "bg-blue-500/20 text-blue-400 border-blue-500/30" : CHIP_OFF)}>
                    <input
                      type="checkbox"
                      className="sr-only"
                      checked={bareSkeleton}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setBareSkeleton(checked);
                        if (checked) {
                          setEntities([]);
                        } else {
                          setEntities(defaultEntities());
                        }
                      }}
                    />
                    <Box className="w-3.5 h-3.5" /> Bare Skeleton
                  </label>
                </div>
              </div>

              {!bareSkeleton && (
                <div className="p-4 rounded-xl bg-black/10 border border-[rgb(var(--border-subtle))]">
                  <EntityConfigBuilder
                    moduleName={newModuleName || "ActiveModule"}
                    entities={entities}
                    onChange={setEntities}
                    availableModules={modules.map((m) => m.name)}
                    workspaceModules={modules.map((m) => ({ module: m.name, entities: m.entities }))}
                  />
                </div>
              )}

              {/* Collapsible Workspace & Tenancy Context */}
              <div className="rounded-xl border border-[rgb(var(--border-subtle))] bg-black/10 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowWorkspaceSettings((v) => !v)}
                  className="w-full px-4 py-2.5 flex items-center justify-between text-xs font-semibold text-[rgb(var(--text-primary))] hover:bg-[rgb(var(--surface-hover))] cursor-pointer"
                >
                  <span>Workspace, Tenancy &amp; Module Flags ({workspaceType} · {contextScope})</span>
                  <ChevronDown className={cn("w-4 h-4 transition-transform", showWorkspaceSettings && "rotate-180")} />
                </button>
                {showWorkspaceSettings && (
                  <div className="p-4 border-t border-[rgb(var(--border-subtle))] space-y-3">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div>
                        <label className="text-[10px] text-[rgb(var(--text-muted))] mb-1 block">Workspace Type</label>
                        <div className="flex gap-2">
                          {(["Module", "User"] as const).map((t) => (
                            <button key={t} type="button" onClick={() => {
                              try {
                                assertWorkspacePolicies(entities, t);
                                setWorkspaceType(t);
                              } catch (error) {
                                toast.error((error as Error).message);
                              }
                            }}
                              className={cn("flex-1 py-1.5 rounded-lg text-xs font-medium border cursor-pointer",
                                workspaceType === t ? "bg-violet-500/20 text-violet-400 border-violet-500/30" : CHIP_OFF)}>{t}</button>
                          ))}
                        </div>
                      </div>
                      <div>
                        <label className="text-[10px] text-[rgb(var(--text-muted))] mb-1 block">Context Scope</label>
                        <div className="flex gap-2">
                          {(["TenantOnly", "PlatformOnly", "Both"] as const).map((s) => (
                            <button key={s} type="button" onClick={() => setContextScope(s)}
                              className={cn("flex-1 py-1.5 rounded-lg text-xs font-medium border cursor-pointer",
                                contextScope === s ? "bg-violet-500/20 text-violet-400 border-violet-500/30" : CHIP_OFF)}>
                              {s === "TenantOnly" ? "Tenant" : s === "PlatformOnly" ? "Platform" : "Both"}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="text-[10px] text-[rgb(var(--text-muted))] mb-1 block">Feature Flag</label>
                        <input value={featureFlag} onChange={(e) => setFeatureFlag(e.target.value)} placeholder={`${newModuleName || "ModuleName"}.Access`} className={INPUT} />
                      </div>
                      <div>
                        <label className="text-[10px] text-[rgb(var(--text-muted))] mb-1 block">Color Hue (0-360)</label>
                        <input value={colorHue} placeholder="Random" className={INPUT}
                          onChange={(e) => { const v = e.target.value; if (v === "" || (/^\d+$/.test(v) && parseInt(v) <= 360)) setColorHue(v); }} />
                      </div>
                      <div>
                        <label className="text-[10px] text-[rgb(var(--text-muted))] mb-1 block">Home Route</label>
                        <input value={homeRoute} onChange={(e) => setHomeRoute(e.target.value)} placeholder={`/${(newModuleName || "module").toLowerCase()}`} className={INPUT} />
                      </div>
                      <div>
                        <label className="text-[10px] text-[rgb(var(--text-muted))] mb-1 block">Platform Home Route</label>
                        <input value={platformHomeRoute} onChange={(e) => setPlatformHomeRoute(e.target.value)} placeholder="Optional (Platform scope)" className={INPUT} />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="text-[10px] text-[rgb(var(--text-muted))] mb-1 block">Required Permission</label>
                        <input value={requiredPermission} onChange={(e) => setRequiredPermission(e.target.value)} placeholder="Optional (e.g. workspaces.billing.access)" className={INPUT} />
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2 pt-2">
                      {([
                        ["dryRun", dryRun, setDryRun, Eye, "Dry Run (preview)", "amber"],
                        ["noCache", noCache, setNoCache, Zap, "No Cache Boilerplate", "cyan"],
                        ["noCleanerBgService", noCleanerBgService, setNoCleanerBgService, Trash2, "No Cleanup Job", "rose"],
                        ["noCustomFields", noCustomFields, setNoCustomFields, Tag, "No Custom Fields", "fuchsia"],
                      ] as const).filter(([k]) => !(createOption === "frontend" && (k === "noCache" || k === "noCleanerBgService"))).map(([k, val, set, Icon, label, color]) => (
                        <label key={k} className={cn("flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg cursor-pointer border text-[11px] font-medium select-none",
                          val ? ON_CLASS[color] : CHIP_OFF)}>
                          <input type="checkbox" className="sr-only" checked={val} onChange={(e) => set(e.target.checked)} />
                          <Icon className="w-3 h-3" /> {label}
                        </label>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {validationErrors.length > 0 && (
                <ul className="text-[11px] text-red-400 list-disc pl-4">{validationErrors.map((e) => <li key={e}>{e}</li>)}</ul>
              )}

              <button onClick={handleCreate} disabled={creating || !newModuleName.trim() || validationErrors.length > 0}
                className="w-full py-2.5 rounded-xl bg-violet-500 text-white text-sm font-semibold hover:bg-violet-600 disabled:opacity-50 disabled:cursor-not-allowed shadow-lg shadow-violet-500/20 cursor-pointer">
                {creating ? "Scaffolding Module..." : bareSkeleton
                  ? `Create ${newModuleName || "Module"} (bare skeleton)`
                  : `Create ${newModuleName || "Module"} with ${entities.length} entit${entities.length === 1 ? "y" : "ies"}`}
              </button>
            </div>

            {/* Right 5 Columns: Sticky Locked Live IDE Preview */}
            <div className="xl:col-span-5 xl:sticky xl:top-20 self-start min-w-0">
              <LiveIdePreview
                moduleName={newModuleName}
                entities={bareSkeleton ? [] : entities}
                entityName={entities[0]?.name}
                properties={entities[0]?.properties}
                onChange={setEntities}
                workspaceModules={modules.map((m) => ({ module: m.name, entities: m.entities }))}
                targetStack={createOption}
              />
            </div>
          </div>
        </motion.div>
      )}

      {connected ? (
        modules.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {modules.map((mod, i) => (
              <motion.div key={mod.name} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.05, duration: 0.4 }}
                onClick={() => router.push(`/modules/${mod.name}`)}
                className="glass-card p-5 hover:border-violet-500/30 transition-all group cursor-pointer">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-base font-semibold text-[rgb(var(--text-primary))]">{mod.name}</h3>
                  <ChevronRight className="w-4 h-4 text-[rgb(var(--text-muted))] group-hover:text-violet-400 transition-colors" />
                </div>
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-xs text-[rgb(var(--text-muted))]">
                    {mod.hasBackend && <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-400"><Server className="w-3 h-3" /> Backend</span>}
                    {mod.hasFrontend && <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-purple-500/10 text-purple-400"><Globe className="w-3 h-3" /> Frontend</span>}
                  </div>
                  <div className="flex items-center gap-3 text-xs text-[rgb(var(--text-muted))]">
                    <span className="flex items-center gap-1"><Layers className="w-3 h-3" /> {mod.entityCount} entities</span>
                    <span>{mod.migrationCount} migrations</span>
                    {mod.pendingMigrations > 0 && <span className="text-amber-400">{mod.pendingMigrations} pending</span>}
                  </div>
                  {mod.entities.length > 0 && <p className="text-[10px] text-[rgb(var(--text-muted))] truncate">{mod.entities.join(" · ")}</p>}
                </div>
              </motion.div>
            ))}
          </div>
        ) : (
          <div className="glass-card p-12 flex flex-col items-center justify-center text-center">
            <Blocks className="w-12 h-12 text-[rgb(var(--text-muted))] opacity-20 mb-3" />
            <p className="text-sm text-[rgb(var(--text-muted))]">No modules found</p>
            <p className="text-xs text-[rgb(var(--text-muted))] mt-1">Create your first module to get started</p>
          </div>
        )
      ) : (
        <div className="glass-card p-12 flex flex-col items-center justify-center text-center">
          <WifiOff className="w-12 h-12 text-[rgb(var(--text-muted))] opacity-20 mb-3" />
          <p className="text-sm text-[rgb(var(--text-muted))]">Engine not connected</p>
          <p className="text-xs text-[rgb(var(--text-muted))] mt-1">Start the engine to discover platform modules</p>
        </div>
      )}
    </div>
  );
}
