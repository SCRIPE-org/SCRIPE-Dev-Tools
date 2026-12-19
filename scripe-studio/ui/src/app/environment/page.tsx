"use client";

import { useEffect, useState, useCallback } from "react";
import { motion } from "framer-motion";
import { ConfirmationDialog } from "@/components/confirmation-dialog";
import {
  KeyRound, Shield, Settings, WifiOff, Eye, EyeOff, FileJson, FileCode,
  Server, Globe, ChevronDown, ChevronRight, Plus, Pencil, Trash2,
  Download, RefreshCw, Check, X, Loader2, Sparkles,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  engineApi,
  type ScripeConfig, type EnvConfig, type EnvEntry,
} from "@/lib/engine-client";
import { useEngine } from "@/hooks/use-engine";
import { useRunCommand } from "@/hooks/use-run-command";
import { toast } from "sonner";

type EnvTab = "backend" | "frontend" | "env";

export default function EnvironmentPage() {
  const { connected, enginePort } = useEngine({ pollInterval: 10_000 });
  const { run } = useRunCommand();
  const [tab, setTab] = useState<EnvTab>("backend");
  const [config, setConfig] = useState<ScripeConfig | null>(null);
  const [envConfig, setEnvConfig] = useState<EnvConfig | null>(null);
  const [showSecrets, setShowSecrets] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set(["database", "jwt", "redis"]));
  const [targetStack, setTargetStack] = useState<"backend" | "frontend" | "fullstack">("fullstack");
  const [essentialOnly, setEssentialOnly] = useState(false);

  const loadData = useCallback(async () => {
    if (!connected) return;
    try {
      const [cfg, env] = await Promise.all([
        engineApi.getConfig(),
        engineApi.getEnvConfig(),
      ]);
      setConfig(cfg);
      setEnvConfig(env);
    } catch {}
  }, [connected]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadData();
  }, [loadData]);

  const generateSecrets = () => {
    if (!connected) return;
    run(() => engineApi.generateSecrets({ apply: true }), "Generate Secrets");
  };

  const validateEnv = () => {
    if (!connected) return;
    run(() => engineApi.validateEnv(), "Validate Environment");
  };

  const initEnv = () => {
    if (!connected) return;
    run(() => engineApi.initEnv(), "Init .env");
  };

  const generateEnv = async (environment?: string) => {
    if (!connected) return;
    try {
      const result = await engineApi.generateEnvFromAppsettings({
        environment,
        essential: essentialOnly,
        stack: targetStack
      });
      if (result.generated && result.generated.length > 1) {
        toast.success(`Generated ${result.generated.length} .env files (${result.keyCount} total keys)`);
      } else {
        toast.success(`Generated .env with ${result.keyCount} keys`);
      }
      loadData();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const toggle = (section: string) => setExpanded(prev => {
    const next = new Set(prev);
    if (next.has(section)) {
      next.delete(section);
    } else {
      next.add(section);
    }
    return next;
  });

  const tabs: { id: EnvTab; label: string; icon: React.ElementType }[] = [
    { id: "backend", label: "Backend Config", icon: Server },
    { id: "frontend", label: "Frontend .env", icon: Globe },
    { id: "env", label: "All Files", icon: FileCode },
  ];

  const backendSections = config ? [
    {
      id: "database", label: "Database", items: [
        { key: "Provider", value: config.databaseProvider ?? "Not set" },
        { key: "Mode", value: config.databaseMode ?? "Not set" },
        ...(config.databaseModules?.map(m => ({
          key: `Module: ${m.name}`,
          value: `${m.provider} | ${m.hasConnectionString ? "✓ Connected" : "⚠ No connection string"}`,
        })) ?? []),
      ]
    },
    {
      id: "infrastructure", label: "Infrastructure", items: [
        { key: "Background Jobs", value: config.backgroundJobsProvider ?? "Not configured" },
        { key: "Cache", value: config.cacheMode ?? "Not configured" },
        { key: "Event Bus", value: config.eventBusProvider ?? "Not configured" },
        { key: "Blob Storage", value: config.blobStorageProvider ?? "Not configured" },
        { key: "Distributed Lock", value: config.distributedLockProvider ?? "Not configured" },
      ]
    },
    {
      id: "ports", label: "Ports & Architecture", items: [
        { key: "Backend Port", value: config.backendPort?.toString() ?? "Not set" },
        { key: "Frontend Port", value: config.frontendPort?.toString() ?? "Not set" },
        { key: "Architecture", value: config.architectureMode ?? "Monolith" },
        { key: "Framework", value: config.backendFramework ?? "ASP.NET Core" },
      ]
    },
  ] : [];

  return (
    <div className="page-container">
      <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-amber-500 to-orange-600 flex items-center justify-center">
          <KeyRound className="w-5 h-5 text-white" />
        </div>
        <div className="flex-1">
          <h1 className="text-2xl font-bold text-[rgb(var(--text-primary))]">Environment</h1>
          <p className="text-sm text-[rgb(var(--text-secondary))]">Backend & frontend configuration management</p>
        </div>
        <div className="flex items-center gap-4 flex-wrap">
          {/* UI Toggle */}
          <button onClick={() => setShowSecrets(!showSecrets)}
            className="flex items-center gap-1.5 px-3 py-2 text-xs rounded-lg border border-[rgb(var(--border-subtle))] text-[rgb(var(--text-secondary))] hover:bg-[rgb(var(--surface-hover))] cursor-pointer transition-all">
            {showSecrets ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            {showSecrets ? "Hide" : "Show"} Secrets
          </button>

          {/* Divider */}
          <div className="h-6 w-px bg-[rgb(var(--border-subtle))]" />

          {/* Target Stack & Essential Toggle */}
          <div className="flex items-center gap-3 flex-wrap">
            <select
              value={targetStack}
              onChange={(e) => setTargetStack(e.target.value as "backend" | "frontend" | "fullstack")}
              className="px-2.5 py-1.5 text-xs rounded-lg bg-[rgb(var(--surface-elevated))] border border-[rgb(var(--border-subtle))] text-[rgb(var(--text-primary))] outline-none focus:border-blue-500/50 transition-all cursor-pointer font-medium"
            >
              <option value="fullstack">Full Stack (BE & FE)</option>
              <option value="backend">Backend Only</option>
              <option value="frontend">Frontend Only</option>
            </select>

            <label className="flex items-center gap-2 text-xs text-[rgb(var(--text-secondary))] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={essentialOnly}
                onChange={(e) => setEssentialOnly(e.target.checked)}
                className="rounded border-[rgb(var(--border-subtle))] bg-[rgb(var(--surface-elevated))] text-blue-500 focus:ring-0 w-3.5 h-3.5"
              />
              <span>Essential Only</span>
            </label>
          </div>

          {/* Divider */}
          <div className="h-6 w-px bg-[rgb(var(--border-subtle))]" />

          {/* Generate Actions */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[9px] font-semibold uppercase tracking-wider text-blue-400/70 mr-1">Generate</span>
            <button onClick={() => generateEnv()} disabled={!connected}
              className="flex items-center gap-1.5 px-3 py-2 text-xs rounded-lg border border-blue-500/20 text-[rgb(var(--text-secondary))] hover:bg-blue-500/10 hover:text-blue-400 disabled:opacity-50 cursor-pointer transition-all">
              <Sparkles className="w-3.5 h-3.5" /> .env
            </button>
            <button onClick={() => generateEnv("production")} disabled={!connected}
              className="flex items-center gap-1.5 px-3 py-2 text-xs rounded-lg border border-amber-500/20 text-[rgb(var(--text-secondary))] hover:bg-amber-500/10 hover:text-amber-400 disabled:opacity-50 cursor-pointer transition-all">
              <Sparkles className="w-3.5 h-3.5" /> .env.prod
            </button>
            <button onClick={() => generateEnv("development")} disabled={!connected}
              className="flex items-center gap-1.5 px-3 py-2 text-xs rounded-lg border border-cyan-500/20 text-[rgb(var(--text-secondary))] hover:bg-cyan-500/10 hover:text-cyan-400 disabled:opacity-50 cursor-pointer transition-all">
              <Sparkles className="w-3.5 h-3.5" /> .env.dev
            </button>
            <button onClick={() => generateEnv("local")} disabled={!connected}
              className="flex items-center gap-1.5 px-3 py-2 text-xs rounded-lg border border-emerald-500/20 text-[rgb(var(--text-secondary))] hover:bg-emerald-500/10 hover:text-emerald-400 disabled:opacity-50 cursor-pointer transition-all">
              <Sparkles className="w-3.5 h-3.5" /> .env.local
            </button>
            <button onClick={() => generateEnv("example")} disabled={!connected}
              className="flex items-center gap-1.5 px-3 py-2 text-xs rounded-lg border border-violet-500/20 text-[rgb(var(--text-secondary))] hover:bg-violet-500/10 hover:text-violet-400 disabled:opacity-50 cursor-pointer transition-all">
              <Sparkles className="w-3.5 h-3.5" /> .env.example
            </button>
            <button onClick={() => generateEnv("all")} disabled={!connected}
              className="flex items-center gap-1.5 px-3 py-2 text-xs rounded-lg border border-green-500/20 text-[rgb(var(--text-secondary))] hover:bg-green-500/10 hover:text-green-400 disabled:opacity-50 cursor-pointer transition-all">
              <RefreshCw className="w-3.5 h-3.5" /> All .env
            </button>
          </div>

          {/* Divider */}
          <div className="h-6 w-px bg-[rgb(var(--border-subtle))]" />

          {/* Tools & Utilities */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[9px] font-semibold uppercase tracking-wider text-emerald-400/70 mr-1">Tools</span>
            <button onClick={generateSecrets} disabled={!connected}
              className="flex items-center gap-1.5 px-3 py-2 text-xs rounded-lg border border-emerald-500/20 text-[rgb(var(--text-secondary))] hover:bg-emerald-500/10 hover:text-emerald-400 disabled:opacity-50 cursor-pointer transition-all">
              <KeyRound className="w-3.5 h-3.5" /> Secrets
            </button>
            <button onClick={validateEnv} disabled={!connected}
              className="flex items-center gap-1.5 px-3 py-2 text-xs rounded-lg border border-emerald-500/20 text-[rgb(var(--text-secondary))] hover:bg-emerald-500/10 hover:text-emerald-400 disabled:opacity-50 cursor-pointer transition-all">
              <Shield className="w-3.5 h-3.5" /> Validate
            </button>
            <button onClick={initEnv} disabled={!connected}
              className="flex items-center gap-1.5 px-3 py-2 text-xs rounded-lg border border-emerald-500/20 text-[rgb(var(--text-secondary))] hover:bg-emerald-500/10 hover:text-emerald-400 disabled:opacity-50 cursor-pointer transition-all">
              <Download className="w-3.5 h-3.5" /> Init .env
            </button>
            <button onClick={() => { if (connected) run(() => engineApi.showConfig(), "Show Config"); }} disabled={!connected}
              className="flex items-center gap-1.5 px-3 py-2 text-xs rounded-lg border border-violet-500/20 text-[rgb(var(--text-secondary))] hover:bg-violet-500/10 hover:text-violet-400 disabled:opacity-50 cursor-pointer transition-all">
              <Settings className="w-3.5 h-3.5" /> Show Config
            </button>
          </div>
        </div>
      </motion.div>

      {!connected && (
        <div className="flex items-center gap-3 px-4 py-3 rounded-xl bg-amber-500/10 border border-amber-500/20">
          <WifiOff className="w-4 h-4 text-amber-400" />
          <p className="text-sm text-amber-300">Start the engine on port {enginePort} to view environment config.</p>
        </div>
      )}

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
            <t.icon className="w-3.5 h-3.5" />
            {t.label}
          </button>
        ))}
      </div>

      {/* Content */}
      <motion.div key={tab} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
        {!connected ? (
          <div className="glass-card flex flex-col items-center justify-center py-12 text-[rgb(var(--text-muted))]">
            <Settings className="w-10 h-10 opacity-20 mb-3" />
            <p className="text-sm">Connect engine to view config</p>
          </div>
        ) : tab === "backend" ? (
          <div className="space-y-3">
            {/* Tab explanation */}
            <div className="flex items-start gap-3 px-4 py-3 rounded-xl bg-blue-500/5 border border-blue-500/10">
              <Server className="w-4 h-4 text-blue-400 mt-0.5 shrink-0" />
              <div>
                <p className="text-xs text-blue-300 font-medium">ASP.NET Backend Configuration</p>
                <p className="text-[11px] text-[rgb(var(--text-muted))] mt-0.5">
                  Read from <span className="font-mono text-blue-400/70">appsettings.json</span> — Controls database providers, connection strings,
                  cache, event bus, background jobs, and service ports. Changes here require a backend restart.
                </p>
              </div>
            </div>
            {backendSections.map(section => (
              <div key={section.id} className="glass-card overflow-hidden">
                <button onClick={() => toggle(section.id)}
                  className="w-full flex items-center gap-3 px-5 py-3.5 hover:bg-[rgb(var(--surface-hover))] transition-colors text-left cursor-pointer">
                  {expanded.has(section.id) ? <ChevronDown className="w-4 h-4 text-[rgb(var(--text-muted))]" /> : <ChevronRight className="w-4 h-4 text-[rgb(var(--text-muted))]" />}
                  <FileJson className="w-4 h-4 text-amber-400" />
                  <span className="text-sm font-semibold text-[rgb(var(--text-primary))]">{section.label}</span>
                  <span className="text-[10px] text-[rgb(var(--text-muted))] ml-auto">{section.items.length} entries</span>
                </button>
                {expanded.has(section.id) && (
                  <div className="divide-y divide-[rgb(var(--border-subtle))]">
                    {section.items.map(item => (
                      <div key={item.key} className="flex items-center gap-3 px-5 pl-12 py-2.5">
                        <span className="text-xs text-[rgb(var(--text-muted))] w-40 shrink-0 font-medium">{item.key}</span>
                        <span className="text-xs text-[rgb(var(--text-secondary))] font-mono">{item.value}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        ) : tab === "frontend" ? (
          <div className="space-y-3">
            {/* Tab explanation */}
            <div className="flex items-start gap-3 px-4 py-3 rounded-xl bg-emerald-500/5 border border-emerald-500/10">
              <Globe className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" />
              <div>
                <p className="text-xs text-emerald-300 font-medium">Vite Frontend Environment</p>
                <p className="text-[11px] text-[rgb(var(--text-muted))] mt-0.5">
                  Read from <span className="font-mono text-emerald-400/70">.env</span> files — Variables prefixed with <span className="font-mono text-emerald-400/70">VITE_ or NEXT_PUBLIC_</span> are
                  exposed to the browser. Controls API URLs, module endpoints, and feature flags. Changes require a frontend dev server restart.
                </p>
              </div>
            </div>
            {envConfig?.frontend_env ? (
              <EnvFileCard label="Frontend .env" fileKey="frontend_env" info={envConfig.frontend_env} showSecrets={showSecrets} onRefresh={loadData} editable />
            ) : null}
            {envConfig?.frontend_env_local ? (
              <EnvFileCard label="Frontend .env.local (overrides)" fileKey="frontend_env_local" info={envConfig.frontend_env_local} showSecrets={showSecrets} onRefresh={loadData} editable />
            ) : null}
            {envConfig?.frontend_env_dev ? (
              <EnvFileCard label="Frontend .env.development" fileKey="frontend_env_dev" info={envConfig.frontend_env_dev} showSecrets={showSecrets} onRefresh={loadData} editable />
            ) : null}
            {envConfig?.frontend_env_prod ? (
              <EnvFileCard label="Frontend .env.production" fileKey="frontend_env_prod" info={envConfig.frontend_env_prod} showSecrets={showSecrets} onRefresh={loadData} editable />
            ) : null}
            {envConfig?.frontend_env_example ? (
              <EnvFileCard label="Frontend .env.example (template)" fileKey="frontend_env_example" info={envConfig.frontend_env_example} showSecrets={showSecrets} onRefresh={loadData} editable />
            ) : null}
            {!envConfig?.frontend_env && !envConfig?.frontend_env_local && !envConfig?.frontend_env_dev && !envConfig?.frontend_env_prod && !envConfig?.frontend_env_example && (
              <div className="glass-card p-8 text-center text-sm text-[rgb(var(--text-muted))]">
                No frontend .env files found. Use <button onClick={initEnv} className="underline text-blue-400">Init .env</button> to create one.
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {/* Tab explanation */}
            <div className="flex items-start gap-3 px-4 py-3 rounded-xl bg-violet-500/5 border border-violet-500/10">
              <FileCode className="w-4 h-4 text-violet-400 mt-0.5 shrink-0" />
              <div>
                <p className="text-xs text-violet-300 font-medium">All Configuration Files</p>
                <p className="text-[11px] text-[rgb(var(--text-muted))] mt-0.5">
                  Combined view of all backend and frontend configuration files. Backend JSON files are read-only; frontend & backend <span className="font-mono text-violet-400/70">.env</span> files are editable.
                </p>
              </div>
            </div>
            {/* Backend appsettings files */}
            {envConfig?.backend_appsettings ? (
              <EnvFileCard label="🔧 Backend — appsettings.json" fileKey="" info={envConfig.backend_appsettings} showSecrets={showSecrets} onRefresh={loadData} />
            ) : null}
            {envConfig?.backend_appsettings_dev ? (
              <EnvFileCard label="🔧 Backend — appsettings.Development.json" fileKey="" info={envConfig.backend_appsettings_dev} showSecrets={showSecrets} onRefresh={loadData} />
            ) : null}
            {envConfig?.backend_appsettings_prod ? (
              <EnvFileCard label="🔧 Backend — appsettings.Production.json" fileKey="" info={envConfig.backend_appsettings_prod} showSecrets={showSecrets} onRefresh={loadData} />
            ) : null}
            {envConfig?.backend_appsettings_local ? (
              <EnvFileCard label="🔧 Backend — appsettings.local.json" fileKey="" info={envConfig.backend_appsettings_local} showSecrets={showSecrets} onRefresh={loadData} />
            ) : null}
            {envConfig?.backend_appsettings_example ? (
              <EnvFileCard label="🔧 Backend — appsettings.example.json" fileKey="" info={envConfig.backend_appsettings_example} showSecrets={showSecrets} onRefresh={loadData} />
            ) : null}
            {envConfig?.backend_appsettings_oracle_example ? (
              <EnvFileCard label="🔧 Backend — appsettings.Oracle.example.json" fileKey="" info={envConfig.backend_appsettings_oracle_example} showSecrets={showSecrets} onRefresh={loadData} />
            ) : null}
            {envConfig?.backend_appsettings_postgresql_example ? (
              <EnvFileCard label="🔧 Backend — appsettings.PostgreSQL.example.json" fileKey="" info={envConfig.backend_appsettings_postgresql_example} showSecrets={showSecrets} onRefresh={loadData} />
            ) : null}
            
            {/* Backend .env files */}
            {envConfig?.backend_env ? (
              <EnvFileCard label="🔧 Backend — .env" fileKey="backend_env" info={envConfig.backend_env} showSecrets={showSecrets} onRefresh={loadData} editable />
            ) : null}
            {envConfig?.backend_env_local ? (
              <EnvFileCard label="🔧 Backend — .env.local" fileKey="backend_env_local" info={envConfig.backend_env_local} showSecrets={showSecrets} onRefresh={loadData} editable />
            ) : null}
            {envConfig?.backend_env_dev ? (
              <EnvFileCard label="🔧 Backend — .env.development" fileKey="backend_env_dev" info={envConfig.backend_env_dev} showSecrets={showSecrets} onRefresh={loadData} editable />
            ) : null}
            {envConfig?.backend_env_prod ? (
              <EnvFileCard label="🔧 Backend — .env.production" fileKey="backend_env_prod" info={envConfig.backend_env_prod} showSecrets={showSecrets} onRefresh={loadData} editable />
            ) : null}
            {envConfig?.backend_env_example ? (
              <EnvFileCard label="🔧 Backend — .env.example" fileKey="backend_env_example" info={envConfig.backend_env_example} showSecrets={showSecrets} onRefresh={loadData} editable />
            ) : null}

            {/* Frontend .env files */}
            {envConfig?.frontend_env ? (
              <EnvFileCard label="🌐 Frontend — .env" fileKey="frontend_env" info={envConfig.frontend_env} showSecrets={showSecrets} onRefresh={loadData} editable />
            ) : null}
            {envConfig?.frontend_env_local ? (
              <EnvFileCard label="🌐 Frontend — .env.local" fileKey="frontend_env_local" info={envConfig.frontend_env_local} showSecrets={showSecrets} onRefresh={loadData} editable />
            ) : null}
            {envConfig?.frontend_env_dev ? (
              <EnvFileCard label="🌐 Frontend — .env.development" fileKey="frontend_env_dev" info={envConfig.frontend_env_dev} showSecrets={showSecrets} onRefresh={loadData} editable />
            ) : null}
            {envConfig?.frontend_env_prod ? (
              <EnvFileCard label="🌐 Frontend — .env.production" fileKey="frontend_env_prod" info={envConfig.frontend_env_prod} showSecrets={showSecrets} onRefresh={loadData} editable />
            ) : null}
            {envConfig?.frontend_env_example ? (
              <EnvFileCard label="🌐 Frontend — .env.example" fileKey="frontend_env_example" info={envConfig.frontend_env_example} showSecrets={showSecrets} onRefresh={loadData} editable />
            ) : null}
          </div>
        )}
      </motion.div>
    </div>
  );
}

function EnvFileCard({
  label, fileKey, info, showSecrets, onRefresh, editable = false,
}: {
  label: string;
  fileKey: string;
  info: { path: string; entries: EnvEntry[] };
  showSecrets: boolean;
  onRefresh: () => void;
  editable?: boolean;
}) {
  const [addingKey, setAddingKey] = useState(false);
  const [newKey, setNewKey] = useState("");
  const [newValue, setNewValue] = useState("");
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);

  const handleAdd = async () => {
    if (!newKey.trim()) return;
    setSaving(true);
    try {
      await engineApi.writeEnvKey(fileKey, newKey.trim(), newValue);
      toast.success(`Added ${newKey}`);
      setNewKey("");
      setNewValue("");
      setAddingKey(false);
      onRefresh();
    } catch (e) {
      toast.error((e as Error).message);
    } finally { setSaving(false); }
  };

  const handleEdit = async (key: string) => {
    setSaving(true);
    try {
      await engineApi.writeEnvKey(fileKey, key, editValue);
      toast.success(`Updated ${key}`);
      setEditingKey(null);
      onRefresh();
    } catch (e) {
      toast.error((e as Error).message);
    } finally { setSaving(false); }
  };

  const handleDelete = async (key: string) => {
    setDeleteTarget(key);
  };

  const executeDelete = async () => {
    if (!deleteTarget) return;
    try {
      await engineApi.deleteEnvKey(fileKey, deleteTarget);
      toast.success(`Deleted ${deleteTarget}`);
      onRefresh();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setDeleteTarget(null);
    }
  };

  return (
    <>
    <div className="glass-card overflow-hidden">
      <div className="flex items-center gap-3 px-5 py-3.5 border-b border-[rgb(var(--border-subtle))]">
        <FileCode className="w-4 h-4 text-green-400" />
        <span className="text-sm font-semibold text-[rgb(var(--text-primary))]">{label}</span>
        <span className="text-[10px] text-[rgb(var(--text-muted))] ml-auto font-mono">{info.path}</span>
        {editable && (
          <button onClick={() => { setAddingKey(!addingKey); setNewKey(""); setNewValue(""); }}
            className="flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-medium bg-blue-500/10 text-blue-400 hover:bg-blue-500/20 transition-colors">
            <Plus className="w-3 h-3" /> Add Key
          </button>
        )}
      </div>

      {/* Add Key Inline Form */}
      {addingKey && (
        <div className="flex items-center gap-2 px-5 py-3 border-b border-blue-500/20 bg-blue-500/5">
          <input
            type="text"
            value={newKey}
            onChange={(e) => setNewKey(e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, ""))}
            placeholder="KEY_NAME"
            className="px-2 py-1.5 text-xs font-mono rounded bg-[rgb(var(--bg-base))] border border-[rgb(var(--border-subtle))] text-[rgb(var(--text-primary))] w-48"
          />
          <span className="text-xs text-[rgb(var(--text-muted))]">=</span>
          <input
            type="text"
            value={newValue}
            onChange={(e) => setNewValue(e.target.value)}
            placeholder="value"
            className="flex-1 px-2 py-1.5 text-xs font-mono rounded bg-[rgb(var(--bg-base))] border border-[rgb(var(--border-subtle))] text-[rgb(var(--text-primary))]"
          />
          <button onClick={handleAdd} disabled={saving || !newKey.trim()}
            className="p-1.5 rounded bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30 disabled:opacity-50">
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
          </button>
          <button onClick={() => setAddingKey(false)} className="p-1.5 rounded bg-red-500/10 text-red-400 hover:bg-red-500/20">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-left">
          <thead>
            <tr className="border-b border-[rgb(var(--border-subtle))]">
              <th className="px-5 py-2 text-[10px] font-semibold uppercase tracking-wider text-[rgb(var(--text-muted))] w-[40%]">Key</th>
              <th className="px-3 py-2 text-[10px] font-semibold uppercase tracking-wider text-[rgb(var(--text-muted))]">Value</th>
              {editable && <th className="px-3 py-2 text-[10px] font-semibold uppercase tracking-wider text-[rgb(var(--text-muted))] w-24 text-right">Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-[rgb(var(--border-subtle))]">
            {info.entries.map((entry: EnvEntry) => (
              <tr key={entry.key} className="group hover:bg-[rgb(var(--surface-hover))]/40 transition-colors">
                <td className="px-5 py-2.5">
                  <span className="text-xs font-mono font-medium text-[rgb(var(--text-muted))] break-all leading-relaxed" title={entry.key}>
                    {entry.key}
                  </span>
                </td>
                <td className="px-3 py-2.5">
                  {editingKey === entry.key ? (
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={editValue}
                        onChange={(e) => setEditValue(e.target.value)}
                        className="flex-1 px-2 py-1 text-xs font-mono rounded bg-[rgb(var(--bg-base))] border border-blue-500/40 text-[rgb(var(--text-primary))]"
                        autoFocus
                      />
                      <button onClick={() => handleEdit(entry.key)} disabled={saving}
                        className="p-1 rounded bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30">
                        {saving ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
                      </button>
                      <button onClick={() => setEditingKey(null)} className="p-1 rounded bg-red-500/10 text-red-400 hover:bg-red-500/20">
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <span className={cn("text-xs font-mono break-all leading-relaxed", entry.masked ? "text-amber-400" : "text-[rgb(var(--text-secondary))]")} title={showSecrets || !entry.masked ? entry.value : "••••••••"}>
                        {entry.masked && !showSecrets ? "••••••••" : entry.value}
                      </span>
                      {entry.masked && (
                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-400 shrink-0">SECRET</span>
                      )}
                    </div>
                  )}
                </td>
                {editable && (
                  <td className="px-3 py-2.5 text-right">
                    {editingKey !== entry.key && (
                      <div className="flex gap-1 justify-end opacity-0 group-hover:opacity-100 transition-opacity">
                        <button onClick={() => { setEditingKey(entry.key); setEditValue(entry.value); }}
                          className="p-1 rounded hover:bg-[rgb(var(--surface-hover))] text-[rgb(var(--text-muted))]">
                          <Pencil className="w-3 h-3" />
                        </button>
                        <button onClick={() => handleDelete(entry.key)}
                          className="p-1 rounded hover:bg-red-500/10 text-[rgb(var(--text-muted))] hover:text-red-400">
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        {info.entries.length === 0 && (
          <div className="p-4 text-center text-xs text-[rgb(var(--text-muted))]">Empty file</div>
        )}
      </div>
    </div>

    {/* Delete Env Key Confirmation (Warning tier) */}
    <ConfirmationDialog
      open={!!deleteTarget}
      onClose={() => setDeleteTarget(null)}
      onConfirm={executeDelete}
      severity="warning"
      title={`Delete "${deleteTarget}"`}
      description={<>Remove the environment variable <strong className="font-mono text-[rgb(var(--text-primary))]">{deleteTarget}</strong> from <strong className="text-[rgb(var(--text-primary))]">{label}</strong>?</>}
      consequences={[
        "Remove this key from the configuration file",
        "May cause runtime errors if the application depends on this key",
      ]}
      confirmLabel="Delete Key"
    />
    </>
  );
}
