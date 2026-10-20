"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import {
  Blocks, Plus, Server, Globe, Layers, ChevronRight, WifiOff, RefreshCcw, X, Webhook, Box,
  Eye, Zap, Trash2, Tag,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { engineApi, getEnginePort, type ModuleInfo } from "@/lib/engine-client";
import { useEngine } from "@/hooks/use-engine";
import { LucideIconPicker } from "@/components/IconPicker/LucideIconPicker";
import { toast } from "sonner";

export default function ModulesPage() {
  const { connected, retry, enginePort } = useEngine({ pollInterval: 10_000 });
  const router = useRouter();
  const [modules, setModules] = useState<ModuleInfo[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [newModuleName, setNewModuleName] = useState("");
  const [createOption, setCreateOption] = useState<"full" | "backend" | "frontend">("full");
  const [withNoEntity, setWithNoEntity] = useState(false);
  const [withWebhooks, setWithWebhooks] = useState(false);
  const [entityName, setEntityName] = useState("");
  const [dryRun, setDryRun] = useState(false);
  const [noCache, setNoCache] = useState(false);
  const [noCleanerBgService, setNoCleanerBgService] = useState(false);
  const [noCustomFields, setNoCustomFields] = useState(false);
  const [creating, setCreating] = useState(false);

  // Workspace & Tenancy parameters
  const [workspaceType, setWorkspaceType] = useState<"Module" | "Admin">("Module");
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
    engineApi.getModules().then(data => { if (mounted) setModules(data); }).catch(() => {});
    return () => { mounted = false; };
  }, [connected]);

  const handleCreate = async () => {
    if (!newModuleName.trim()) { toast.error("Module name is required"); return; }
    if (!/^[A-Za-z][A-Za-z0-9]*$/.test(newModuleName)) {
      toast.error("Module name must be alphanumeric and start with a letter");
      return;
    }
    setCreating(true);
    try {
      await engineApi.createModule(newModuleName.trim(), {
        backendOnly: createOption === "backend",
        frontendOnly: createOption === "frontend",
        withNoEntity: withNoEntity || undefined,
        withWebhooks: withWebhooks || undefined,
        entity: entityName.trim() || undefined,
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
      toast.success(dryRun ? `Dry run for "${newModuleName}" started` : `Module "${newModuleName}" creation started`);
      setShowCreate(false);
      setNewModuleName("");
      setWithNoEntity(false);
      setWithWebhooks(false);
      setEntityName("");
      setDryRun(false);
      setNoCache(false);
      setNoCleanerBgService(false);
      setNoCustomFields(false);
      setWorkspaceType("Module");
      setContextScope("TenantOnly");
      setFeatureFlag("");
      setColorHue("");
      setHomeRoute("");
      setPlatformHomeRoute("");
      setRequiredPermission("");
      if (!dryRun) {
        setTimeout(async () => {
          const mods = await engineApi.getModules();
          setModules(mods);
        }, 3000);
      }
    } catch (err: any) {
      toast.error(`Failed: ${err.message}`);
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="page-container">
      {/* Header */}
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
        <button onClick={() => setShowCreate(true)} disabled={!connected}
          className={cn(
            "flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-all",
            connected
              ? "bg-violet-500 text-white hover:bg-violet-600"
              : "bg-[rgb(var(--surface-elevated))] text-[rgb(var(--text-muted))] cursor-not-allowed"
          )}>
          <Plus className="w-4 h-4" /> Create Module
        </button>
      </motion.div>

      {/* Connection banner */}
      {!connected && (
        <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}
          className="flex items-center gap-3 px-4 py-3 rounded-xl bg-amber-500/10 border border-amber-500/20">
          <WifiOff className="w-4 h-4 text-amber-400" />
          <div className="flex-1">
            <p className="text-sm text-amber-300 font-medium">Engine not connected</p>
            <p className="text-xs text-amber-400/70">Start the engine on port {enginePort} to discover modules.</p>
          </div>
          <button onClick={retry} className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium text-amber-400 border border-amber-500/30 hover:bg-amber-500/10 transition-all">
            <RefreshCcw className="w-3 h-3" /> Retry
          </button>
        </motion.div>
      )}

      {/* Create Module Dialog */}
      {showCreate && (
        <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}
          className="glass-card p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-[rgb(var(--text-primary))]">Create New Module</h3>
            <button onClick={() => {
              setShowCreate(false);
              setNewModuleName("");
              setWithNoEntity(false);
              setWithWebhooks(false);
              setEntityName("");
              setDryRun(false);
              setNoCache(false);
              setNoCleanerBgService(false);
              setNoCustomFields(false);
              setWorkspaceType("Module");
              setContextScope("TenantOnly");
              setFeatureFlag("");
              setColorHue("");
              setHomeRoute("");
              setPlatformHomeRoute("");
              setRequiredPermission("");
            }}
              className="text-[rgb(var(--text-muted))] hover:text-[rgb(var(--text-primary))]">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="space-y-4">
            {/* Module Name */}
            <div>
              <label className="text-xs text-[rgb(var(--text-muted))] mb-1 block">Module Name</label>
              <input
                type="text"
                value={newModuleName}
                onChange={e => setNewModuleName(e.target.value)}
                onKeyDown={e => e.key === "Enter" && handleCreate()}
                placeholder="e.g. Products, Reports, Analytics"
                className="w-full px-3 py-2 rounded-lg bg-[rgb(var(--surface-base))] border border-[rgb(var(--border-subtle))] text-sm text-[rgb(var(--text-primary))] outline-none focus:border-violet-500 transition-colors"
              />
            </div>

            {/* Stack Type */}
            <div>
              <label className="text-xs text-[rgb(var(--text-muted))] mb-1 block">Stack</label>
              <div className="flex gap-2">
                {(["full", "backend", "frontend"] as const).map(opt => (
                  <button key={opt} onClick={() => setCreateOption(opt)}
                    className={cn(
                      "px-3 py-1.5 rounded-lg text-xs font-medium transition-all border",
                      createOption === opt
                        ? "bg-violet-500/20 text-violet-400 border-violet-500/30"
                        : "text-[rgb(var(--text-muted))] border-[rgb(var(--border-subtle))] hover:bg-[rgb(var(--surface-hover))]"
                    )}>
                    {opt === "full" ? "Full Stack" : opt === "backend" ? "Backend Only" : "Frontend Only"}
                  </button>
                ))}
              </div>
            </div>

            {/* Options Row */}
            <div className="flex flex-wrap gap-3">
              {/* Bare skeleton toggle */}
              <label className={cn(
                "flex items-center gap-2 px-3 py-2 rounded-lg cursor-pointer border text-xs font-medium transition-all select-none",
                withNoEntity
                  ? "bg-blue-500/20 text-blue-400 border-blue-500/30"
                  : "text-[rgb(var(--text-muted))] border-[rgb(var(--border-subtle))] hover:bg-[rgb(var(--surface-hover))]"
              )}>
                <input
                  type="checkbox"
                  className="sr-only"
                  checked={withNoEntity}
                  onChange={e => setWithNoEntity(e.target.checked)}
                />
                <Box className="w-3.5 h-3.5" />
                Bare Skeleton (no entity)
              </label>

              {/* Webhook toggle — only relevant for backend/full and when entity is generated */}
              {!withNoEntity && createOption !== "frontend" && (
                <label className={cn(
                  "flex items-center gap-2 px-3 py-2 rounded-lg cursor-pointer border text-xs font-medium transition-all select-none",
                  withWebhooks
                    ? "bg-emerald-500/20 text-emerald-400 border-emerald-500/30"
                    : "text-[rgb(var(--text-muted))] border-[rgb(var(--border-subtle))] hover:bg-[rgb(var(--surface-hover))]"
                )}>
                  <input
                    type="checkbox"
                    className="sr-only"
                    checked={withWebhooks}
                    onChange={e => setWithWebhooks(e.target.checked)}
                  />
                  <Webhook className="w-3.5 h-3.5" />
                  Enable Webhook Events
                </label>
              )}
            </div>

            {/* Entity Name (custom initial entity) */}
            {!withNoEntity && createOption !== "frontend" && (
              <div>
                <label className="text-xs text-[rgb(var(--text-muted))] mb-1 block">Custom Entity Name (optional)</label>
                <input
                  type="text"
                  value={entityName}
                  onChange={e => setEntityName(e.target.value)}
                  placeholder={`Default: ${newModuleName || 'ModuleName'}`}
                  className="w-full px-3 py-2 rounded-lg bg-[rgb(var(--surface-base))] border border-[rgb(var(--border-subtle))] text-sm text-[rgb(var(--text-primary))] outline-none focus:border-violet-500 transition-colors"
                />
              </div>
            )}

            {/* Workspace & Tenancy Config */}
            <div className="border-t border-[rgb(var(--border-subtle))] pt-4 space-y-4">
              <h4 className="text-xs font-semibold text-[rgb(var(--text-primary))]">Workspace &amp; Tenancy Context</h4>
              
              <div>
                <label className="text-[10px] text-[rgb(var(--text-muted))] mb-1.5 block">Workspace Navigation Icon</label>
                <LucideIconPicker
                  selectedIcon={workspaceIcon}
                  onSelectIcon={(icon) => setWorkspaceIcon(icon)}
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Workspace Type */}
                <div>
                  <label className="text-[10px] text-[rgb(var(--text-muted))] mb-1 block">Workspace Type</label>
                  <div className="flex gap-2">
                    {(["Module", "Admin"] as const).map(type => (
                      <button key={type} type="button" onClick={() => setWorkspaceType(type)}
                        className={cn(
                          "flex-1 py-1.5 rounded-lg text-xs font-medium border transition-all",
                          workspaceType === type
                            ? "bg-violet-500/20 text-violet-400 border-violet-500/30"
                            : "text-[rgb(var(--text-muted))] border-[rgb(var(--border-subtle))] hover:bg-[rgb(var(--surface-hover))]"
                        )}>
                        {type}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Context Scope */}
                <div>
                  <label className="text-[10px] text-[rgb(var(--text-muted))] mb-1 block">Context Scope</label>
                  <div className="flex gap-2">
                    {(["TenantOnly", "PlatformOnly", "Both"] as const).map(scope => (
                      <button key={scope} type="button" onClick={() => setContextScope(scope)}
                        className={cn(
                          "flex-1 py-1.5 rounded-lg text-xs font-medium border transition-all",
                          contextScope === scope
                            ? "bg-violet-500/20 text-violet-400 border-violet-500/30"
                            : "text-[rgb(var(--text-muted))] border-[rgb(var(--border-subtle))] hover:bg-[rgb(var(--surface-hover))]"
                        )}>
                        {scope === "TenantOnly" ? "Tenant" : scope === "PlatformOnly" ? "Platform" : "Both"}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {/* Feature Flag */}
                <div>
                  <label className="text-[10px] text-[rgb(var(--text-muted))] mb-1 block">Feature Flag</label>
                  <input
                    type="text"
                    value={featureFlag}
                    onChange={e => setFeatureFlag(e.target.value)}
                    placeholder={`${newModuleName || 'ModuleName'}.Access`}
                    className="w-full px-3 py-1.5 rounded-lg bg-[rgb(var(--surface-base))] border border-[rgb(var(--border-subtle))] text-xs text-[rgb(var(--text-primary))] outline-none focus:border-violet-500 transition-colors"
                  />
                </div>

                {/* Color Hue */}
                <div>
                  <label className="text-[10px] text-[rgb(var(--text-muted))] mb-1 block">Color Hue (0-360)</label>
                  <input
                    type="text"
                    value={colorHue}
                    onChange={e => {
                      const val = e.target.value;
                      if (val === "" || (/^\d+$/.test(val) && parseInt(val) <= 360)) {
                        setColorHue(val);
                      }
                    }}
                    placeholder="Random"
                    className="w-full px-3 py-1.5 rounded-lg bg-[rgb(var(--surface-base))] border border-[rgb(var(--border-subtle))] text-xs text-[rgb(var(--text-primary))] outline-none focus:border-violet-500 transition-colors"
                  />
                </div>

                {/* Home Route */}
                <div>
                  <label className="text-[10px] text-[rgb(var(--text-muted))] mb-1 block">Home Route</label>
                  <input
                    type="text"
                    value={homeRoute}
                    onChange={e => setHomeRoute(e.target.value)}
                    placeholder={`/${(entityName || newModuleName || 'module').toLowerCase()}`}
                    className="w-full px-3 py-1.5 rounded-lg bg-[rgb(var(--surface-base))] border border-[rgb(var(--border-subtle))] text-xs text-[rgb(var(--text-primary))] outline-none focus:border-violet-500 transition-colors"
                  />
                </div>

                {/* Platform Home Route */}
                <div>
                  <label className="text-[10px] text-[rgb(var(--text-muted))] mb-1 block">Platform Home Route</label>
                  <input
                    type="text"
                    value={platformHomeRoute}
                    onChange={e => setPlatformHomeRoute(e.target.value)}
                    placeholder="Optional (Platform scope)"
                    className="w-full px-3 py-1.5 rounded-lg bg-[rgb(var(--surface-base))] border border-[rgb(var(--border-subtle))] text-xs text-[rgb(var(--text-primary))] outline-none focus:border-violet-500 transition-colors"
                  />
                </div>

                {/* Required Permission */}
                <div className="sm:col-span-2">
                  <label className="text-[10px] text-[rgb(var(--text-muted))] mb-1 block">Required Permission</label>
                  <input
                    type="text"
                    value={requiredPermission}
                    onChange={e => setRequiredPermission(e.target.value)}
                    placeholder="Optional (e.g. workspaces.test.access)"
                    className="w-full px-3 py-1.5 rounded-lg bg-[rgb(var(--surface-base))] border border-[rgb(var(--border-subtle))] text-xs text-[rgb(var(--text-primary))] outline-none focus:border-violet-500 transition-colors"
                  />
                </div>
              </div>
            </div>

            {/* Advanced Options */}
            <div className="flex flex-wrap gap-3">
              {/* Dry Run toggle */}
              <label className={cn(
                "flex items-center gap-2 px-3 py-2 rounded-lg cursor-pointer border text-xs font-medium transition-all select-none",
                dryRun
                  ? "bg-amber-500/20 text-amber-400 border-amber-500/30"
                  : "text-[rgb(var(--text-muted))] border-[rgb(var(--border-subtle))] hover:bg-[rgb(var(--surface-hover))]"
              )}>
                <input type="checkbox" className="sr-only" checked={dryRun} onChange={e => setDryRun(e.target.checked)} />
                <Eye className="w-3.5 h-3.5" />
                Dry Run (preview)
              </label>

              {/* No Cache toggle — only for backend */}
              {createOption !== "frontend" && (
                <label className={cn(
                  "flex items-center gap-2 px-3 py-2 rounded-lg cursor-pointer border text-xs font-medium transition-all select-none",
                  noCache
                    ? "bg-cyan-500/20 text-cyan-400 border-cyan-500/30"
                    : "text-[rgb(var(--text-muted))] border-[rgb(var(--border-subtle))] hover:bg-[rgb(var(--surface-hover))]"
                )}>
                  <input type="checkbox" className="sr-only" checked={noCache} onChange={e => setNoCache(e.target.checked)} />
                  <Zap className="w-3.5 h-3.5" />
                  No Cache Boilerplate
                </label>
              )}

              {/* No Cleaner BG Service toggle — only for backend */}
              {createOption !== "frontend" && (
                <label className={cn(
                  "flex items-center gap-2 px-3 py-2 rounded-lg cursor-pointer border text-xs font-medium transition-all select-none",
                  noCleanerBgService
                    ? "bg-rose-500/20 text-rose-400 border-rose-500/30"
                    : "text-[rgb(var(--text-muted))] border-[rgb(var(--border-subtle))] hover:bg-[rgb(var(--surface-hover))]"
                )}>
                  <input type="checkbox" className="sr-only" checked={noCleanerBgService} onChange={e => setNoCleanerBgService(e.target.checked)} />
                  <Trash2 className="w-3.5 h-3.5" />
                  No Cleanup Job
                </label>
              )}

              {/* No Custom Fields toggle — applies to both stacks, unlike the two
                  above: --no-custom-fields suppresses the backend entity-type
                  catalog AND the entityTypeKey on the generated frontend
                  CrudConfig, so a frontend-only module still needs the opt-out. */}
              <label className={cn(
                "flex items-center gap-2 px-3 py-2 rounded-lg cursor-pointer border text-xs font-medium transition-all select-none",
                noCustomFields
                  ? "bg-fuchsia-500/20 text-fuchsia-400 border-fuchsia-500/30"
                  : "text-[rgb(var(--text-muted))] border-[rgb(var(--border-subtle))] hover:bg-[rgb(var(--surface-hover))]"
              )}>
                <input type="checkbox" className="sr-only" checked={noCustomFields} onChange={e => setNoCustomFields(e.target.checked)} />
                <Tag className="w-3.5 h-3.5" />
                No Custom Fields
              </label>
            </div>

            {/* Summary hint */}
            <p className="text-[10px] text-[rgb(var(--text-muted))] leading-relaxed">
              {withNoEntity
                ? "Creates a bare module skeleton with no initial entity. Add entities later with new-feature."
                : `Creates a ${createOption === "full" ? "full-stack" : createOption} module${entityName ? ` with entity "${entityName}"` : " with an auto-named initial entity"}${withWebhooks ? " with IWebhookEmitter on all CRUD commands" : ""}${noCache ? ", no caching" : ""}${noCleanerBgService ? ", no cleanup job" : ""}${noCustomFields ? ", no custom fields" : ""}${dryRun ? " (DRY RUN — preview only)" : ""}.`
              }
            </p>

            <button
              onClick={handleCreate}
              disabled={creating || !newModuleName.trim()}
              className="w-full py-2 rounded-lg bg-violet-500 text-white text-sm font-medium hover:bg-violet-600 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
            >
              {creating ? "Creating..." : `Create ${newModuleName || "Module"}`}
            </button>
          </div>
        </motion.div>
      )}

      {/* Modules Grid */}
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
                    {mod.hasBackend && (
                      <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-400">
                        <Server className="w-3 h-3" /> Backend
                      </span>
                    )}
                    {mod.hasFrontend && (
                      <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-purple-500/10 text-purple-400">
                        <Globe className="w-3 h-3" /> Frontend
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-3 text-xs text-[rgb(var(--text-muted))]">
                    <span className="flex items-center gap-1"><Layers className="w-3 h-3" /> {mod.entityCount} entities</span>
                    <span>{mod.migrationCount} migrations</span>
                    {mod.pendingMigrations > 0 && (
                      <span className="text-amber-400">{mod.pendingMigrations} pending</span>
                    )}
                  </div>
                  {mod.entities.length > 0 && (
                    <p className="text-[10px] text-[rgb(var(--text-muted))] truncate">
                      {mod.entities.join(" · ")}
                    </p>
                  )}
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
