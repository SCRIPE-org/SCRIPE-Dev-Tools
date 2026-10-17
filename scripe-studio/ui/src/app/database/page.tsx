"use client";

import { motion } from "framer-motion";
import {
  Database, Plus, RefreshCcw, Sprout, Trash2, ArrowUpCircle, WifiOff, HardDrive, RotateCcw,
  History, Camera, GitCompare, UserX, Download, Upload, Cpu, ShieldCheck, Mail, Sparkles,
} from "lucide-react";
import { engineApi, type ScripeConfig, type ModuleInfo } from "@/lib/engine-client";
import { useEngine } from "@/hooks/use-engine";
import { useRunCommand } from "@/hooks/use-run-command";
import { ConfirmationDialog } from "@/components/confirmation-dialog";
import { toast } from "sonner";
import { useState, useEffect, useCallback, useRef } from "react";

const DB_PROVIDERS = [
  { value: "", label: "All Providers (default)" },
  { value: "SqlServer", label: "SQL Server" },
  { value: "Oracle", label: "Oracle" },
  { value: "PostgreSql", label: "PostgreSQL" },
];

const ENVIRONMENTS = [
  { value: "", label: "Default Environment" },
  { value: "development", label: "Development" },
  { value: "production", label: "Production" },
  { value: "local", label: "Local" },
];

export default function DatabasePage() {
  const { connected } = useEngine({ pollInterval: 10_000 });
  const { run } = useRunCommand();
  const [config, setConfig] = useState<ScripeConfig | null>(null);
  const [modules, setModules] = useState<ModuleInfo[]>([]);

  // Migration form
  const [migrationName, setMigrationName] = useState("");
  const [selectedModule, setSelectedModule] = useState("");
  const [selectedProvider, setSelectedProvider] = useState("");
  const [selectedEnv, setSelectedEnv] = useState("");
  const initializedRef = useRef(false);
  const [resetConfirmModule, setResetConfirmModule] = useState<string | null>(null);

  // Import form
  const [importFile, setImportFile] = useState("");

  // Seed generation form
  const [seedEntity, setSeedEntity] = useState("");

  const fetchData = useCallback(async () => {
    try {
      const [cfg, mods] = await Promise.all([
        engineApi.getConfig(),
        engineApi.getModules(),
      ]);
      setConfig(cfg);
      setModules(mods);
      if (mods.length > 0 && !initializedRef.current) {
        setSelectedModule(mods[0].name);
        initializedRef.current = true;
      }
    } catch {}
  }, []);

  useEffect(() => {
    if (!connected) return;
    let ignore = false;
    Promise.all([engineApi.getConfig(), engineApi.getModules()])
      .then(([cfg, mods]) => {
        if (ignore) return;
        setConfig(cfg);
        setModules(mods);
        if (mods.length > 0 && !initializedRef.current) {
          setSelectedModule(mods[0].name);
          initializedRef.current = true;
        }
      })
      .catch(() => {});

    return () => {
      ignore = true;
    };
  }, [connected]);

  const exec = async (fn: () => Promise<unknown>, name: string) => {
    if (!connected) { toast.error("Engine not connected"); return; }
    run(() => fn() as Promise<{ id: string }>, name);
  };

  const addMigration = () => {
    if (!migrationName.trim()) { toast.error("Enter migration name"); return; }
    if (!selectedModule) { toast.error("Select a module"); return; }
    exec(
      () => engineApi.addMigration(migrationName.trim(), selectedModule, selectedProvider || undefined, selectedEnv || undefined),
      `Migration "${migrationName}" for ${selectedModule}${selectedProvider ? ` (${selectedProvider})` : ""}${selectedEnv ? ` [${selectedEnv}]` : ""}`
    );
    setMigrationName("");
  };

  const dbInfo = config
    ? `${config.databaseProvider ?? "Unknown"} · ${config.databaseMode ?? "?"} mode`
    : "Connect engine to see";

  const currentModule = modules.find(m => m.name === selectedModule);

  return (
    <div className="page-container">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[rgb(var(--text-primary))]">Database</h1>
          <p className="text-sm text-[rgb(var(--text-secondary))] mt-0.5">
            {connected ? dbInfo : "Migrations, seeding, backup & status"}
          </p>
        </div>
        {connected && config?.databaseMode === "Multi" && config.databaseModules.length > 0 && (
          <div className="flex items-center gap-2 text-xs text-[rgb(var(--text-muted))]">
            <Database className="w-3.5 h-3.5 text-cyan-400" />
            {config.databaseModules.map(m => (
              <span key={m.name} className="px-2 py-1 rounded-lg bg-cyan-500/10 text-cyan-400 font-mono text-[10px]">
                {m.name}: {m.provider}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Connection Banner */}
      {!connected && (
        <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}
          className="flex items-center gap-3 px-4 py-3 rounded-xl bg-amber-500/10 border border-amber-500/20">
          <WifiOff className="w-4 h-4 text-amber-400 shrink-0" />
          <div className="flex-1">
            <p className="text-sm text-amber-300 font-medium">Engine not connected</p>
            <p className="text-xs text-amber-400/70">Start the engine to manage migrations and seeding.</p>
          </div>
          <button onClick={fetchData} className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium text-amber-400 border border-amber-500/30 hover:bg-amber-500/10 transition-all">
            <RefreshCcw className="w-3 h-3" /> Retry
          </button>
        </motion.div>
      )}

      {/* Module & Provider Selection Bar */}
      {connected && (
        <div className="flex flex-wrap items-center gap-3 p-4 rounded-xl bg-[rgb(var(--bg-surface))] border border-[rgb(var(--border-subtle))]">
          <div className="flex items-center gap-2">
            <label className="text-xs text-[rgb(var(--text-muted))] font-medium">Module:</label>
            <select value={selectedModule} onChange={e => setSelectedModule(e.target.value)}
              className="px-3 py-1.5 rounded-lg bg-[rgb(var(--bg-inset))] border border-[rgb(var(--border-subtle))] text-sm text-[rgb(var(--text-primary))] focus:outline-none focus:border-cyan-500/50">
              {modules.length === 0 && <option value="">No modules found</option>}
              {modules.map(m => <option key={m.name} value={m.name}>{m.name}</option>)}
            </select>
          </div>
          <div className="flex items-center gap-2">
            <label className="text-xs text-[rgb(var(--text-muted))] font-medium">Provider:</label>
            <select value={selectedProvider} onChange={e => setSelectedProvider(e.target.value)}
              className="px-3 py-1.5 rounded-lg bg-[rgb(var(--bg-inset))] border border-[rgb(var(--border-subtle))] text-sm text-[rgb(var(--text-primary))] focus:outline-none focus:border-cyan-500/50">
              {DB_PROVIDERS.map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
            </select>
          </div>
          <div className="flex items-center gap-2">
            <label className="text-xs text-[rgb(var(--text-muted))] font-medium">Environment:</label>
            <select value={selectedEnv} onChange={e => setSelectedEnv(e.target.value)}
              className="px-3 py-1.5 rounded-lg bg-[rgb(var(--bg-inset))] border border-[rgb(var(--border-subtle))] text-sm text-[rgb(var(--text-primary))] focus:outline-none focus:border-cyan-500/50">
              {ENVIRONMENTS.map(env => <option key={env.value} value={env.value}>{env.label}</option>)}
            </select>
          </div>
          {selectedModule && currentModule && (
            <div className="flex items-center gap-2 ml-auto text-xs text-[rgb(var(--text-muted))]">
              <span className="px-2 py-1 rounded bg-cyan-500/10 text-cyan-400">{currentModule.migrationCount} migrations</span>
              {currentModule.pendingMigrations > 0 && (
                <span className="px-2 py-1 rounded bg-amber-500/10 text-amber-400">{currentModule.pendingMigrations} pending</span>
              )}
              <span className="px-2 py-1 rounded bg-violet-500/10 text-violet-400">{currentModule.entityCount} entities</span>
            </div>
          )}
        </div>
      )}

      {/* ── Migrations ── */}
      <section>
        <h2 className="text-xs font-semibold text-[rgb(var(--text-muted))] uppercase tracking-wider mb-3 flex items-center gap-2">
          <Database className="w-3.5 h-3.5" /> Migrations
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* Add Migration */}
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 }} className="glass-card p-5">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-cyan-500 to-cyan-600 flex items-center justify-center">
                <Plus className="w-5 h-5 text-white" />
              </div>
              <h3 className="font-semibold text-[rgb(var(--text-primary))]">Add Migration</h3>
            </div>
            <div className="space-y-3">
              <div>
                <label className="text-xs text-[rgb(var(--text-muted))] mb-1 block">Migration Name</label>
                <input value={migrationName} onChange={e => setMigrationName(e.target.value)}
                  onKeyDown={e => e.key === "Enter" && addMigration()}
                  placeholder="e.g. AddInvoiceTable"
                  className="w-full px-3 py-2 rounded-lg bg-[rgb(var(--bg-inset))] border border-[rgb(var(--border-subtle))] text-sm text-[rgb(var(--text-primary))] placeholder:text-[rgb(var(--text-muted))]/50 focus:outline-none focus:border-cyan-500/50"
                />
              </div>
              <button onClick={addMigration} className="w-full py-2.5 rounded-xl text-sm font-medium bg-gradient-to-r from-cyan-500 to-blue-500 text-white hover:from-cyan-600 hover:to-blue-600 transition-all">
                Add Migration {selectedProvider && ` (${selectedProvider})`}{selectedEnv && ` [${selectedEnv}]`}
              </button>
            </div>
          </motion.div>

          {/* Apply Migrations */}
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }} className="glass-card p-5">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-green-500 to-emerald-600 flex items-center justify-center">
                <RefreshCcw className="w-5 h-5 text-white" />
              </div>
              <h3 className="font-semibold text-[rgb(var(--text-primary))]">Apply Migrations</h3>
            </div>
            <p className="text-xs text-[rgb(var(--text-muted))] mb-3">Apply pending migrations.</p>
            <div className="space-y-2">
              <button onClick={() => exec(() => engineApi.updateDatabase(undefined, true, selectedProvider || undefined, selectedEnv || undefined), `Migrations (all) ${selectedEnv ? `[${selectedEnv}]` : ""}`)}
                className="w-full py-2.5 rounded-xl text-sm font-medium bg-gradient-to-r from-green-500 to-emerald-500 text-white hover:from-green-600 hover:to-emerald-600 transition-all">
                Apply All
              </button>
              {selectedModule && (
                <button onClick={() => exec(() => engineApi.updateDatabase(selectedModule, false, selectedProvider || undefined, selectedEnv || undefined), `Migrations (${selectedModule}) ${selectedEnv ? `[${selectedEnv}]` : ""}`)}
                  className="w-full py-2 rounded-xl text-xs font-medium bg-green-500/10 text-green-400 border border-green-500/20 hover:bg-green-500/20 transition-all">
                  Apply {selectedModule} Only
                </button>
              )}
            </div>
          </motion.div>

          {/* Seed Database */}
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 }} className="glass-card p-5">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-amber-500 to-orange-600 flex items-center justify-center">
                <Sprout className="w-5 h-5 text-white" />
              </div>
              <h3 className="font-semibold text-[rgb(var(--text-primary))]">Seed Database</h3>
            </div>
            <p className="text-xs text-[rgb(var(--text-muted))] mb-3">Run production or dev seeders.</p>
            <div className="space-y-2">
              <button onClick={() => exec(() => engineApi.seed({ env: selectedEnv || undefined }), "Production seed")}
                className="w-full py-2.5 rounded-xl text-sm font-medium bg-gradient-to-r from-amber-500 to-orange-500 text-white hover:from-amber-600 hover:to-orange-600 transition-all">
                Seed Production
              </button>
              <button onClick={() => exec(() => engineApi.seed({ dev: true, env: selectedEnv || undefined }), "Dev seed")}
                className="w-full py-2 rounded-xl text-xs font-medium bg-amber-500/10 text-amber-400 border border-amber-500/20 hover:bg-amber-500/20 transition-all">
                Seed Dev Data
              </button>
              {selectedModule && (
                <button onClick={() => exec(() => engineApi.seed({ dev: true, module: selectedModule, env: selectedEnv || undefined }), `Dev seed (${selectedModule})`)}
                  className="w-full py-2 rounded-xl text-xs font-medium bg-amber-500/10 text-amber-400/70 border border-amber-500/10 hover:bg-amber-500/15 transition-all">
                  Seed {selectedModule} (Dev)
                </button>
              )}
            </div>
          </motion.div>
        </div>
      </section>

      {/* ── Quick Operations ── */}
      <section>
        <h2 className="text-xs font-semibold text-[rgb(var(--text-muted))] uppercase tracking-wider mb-3 flex items-center gap-2">
          <ArrowUpCircle className="w-3.5 h-3.5" /> Operations
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }}
            className="glass-card p-5 cursor-pointer hover:border-blue-500/20 transition-all"
            onClick={() => exec(() => engineApi.databaseStatus(selectedModule || undefined, !selectedModule, selectedEnv || undefined), `DB status ${selectedEnv ? `[${selectedEnv}]` : ""}`)}>
            <div className="flex items-center gap-3 mb-2">
              <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center">
                <ArrowUpCircle className="w-4 h-4 text-white" />
              </div>
              <h3 className="text-sm font-semibold text-[rgb(var(--text-primary))]">Status</h3>
            </div>
            <p className="text-xs text-[rgb(var(--text-muted))]">Applied vs pending migrations</p>
          </motion.div>

          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.22 }}
            className="glass-card p-5 cursor-pointer hover:border-violet-500/20 transition-all"
            onClick={() => exec(() => engineApi.dbHistory(selectedModule || undefined), `Migration History${selectedModule ? ` (${selectedModule})` : ""}`)}>
            <div className="flex items-center gap-3 mb-2">
              <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-violet-500 to-violet-600 flex items-center justify-center">
                <History className="w-4 h-4 text-white" />
              </div>
              <h3 className="text-sm font-semibold text-[rgb(var(--text-primary))]">History</h3>
            </div>
            <p className="text-xs text-[rgb(var(--text-muted))]">Past migration operations</p>
          </motion.div>

          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.24 }}
            className="glass-card p-5 cursor-pointer hover:border-purple-500/20 transition-all"
            onClick={() => exec(() => engineApi.databaseBackup(selectedModule ? { module: selectedModule, env: selectedEnv || undefined } : { all: true, env: selectedEnv || undefined }), `DB backup ${selectedEnv ? `[${selectedEnv}]` : ""}`)}>
            <div className="flex items-center gap-3 mb-2">
              <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-purple-500 to-violet-600 flex items-center justify-center">
                <HardDrive className="w-4 h-4 text-white" />
              </div>
              <h3 className="text-sm font-semibold text-[rgb(var(--text-primary))]">Backup</h3>
            </div>
            <p className="text-xs text-[rgb(var(--text-muted))]">Backup databases</p>
          </motion.div>

          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.26 }}
            className="glass-card p-5 cursor-pointer hover:border-red-500/20 transition-all"
            onClick={() => {
              if (!selectedModule) { toast.error("Select module first"); return; }
              exec(() => engineApi.removeMigration(selectedModule, selectedProvider || undefined, selectedEnv || undefined), `Remove migration (${selectedModule}) ${selectedEnv ? `[${selectedEnv}]` : ""}`);
            }}>
            <div className="flex items-center gap-3 mb-2">
              <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-red-500 to-rose-600 flex items-center justify-center">
                <Trash2 className="w-4 h-4 text-white" />
              </div>
              <h3 className="text-sm font-semibold text-[rgb(var(--text-primary))]">Remove Last</h3>
            </div>
            <p className="text-xs text-[rgb(var(--text-muted))]">Undo last migration</p>
          </motion.div>
        </div>
      </section>

      {/* ── Schema Intelligence ── */}
      <section>
        <h2 className="text-xs font-semibold text-[rgb(var(--text-muted))] uppercase tracking-wider mb-3 flex items-center gap-2">
          <Camera className="w-3.5 h-3.5" /> Schema Intelligence
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.28 }}
            className="glass-card p-5 cursor-pointer hover:border-sky-500/20 transition-all"
            onClick={() => exec(() => engineApi.dbSnapshot(selectedModule || undefined), `Snapshot${selectedModule ? ` (${selectedModule})` : ""}`)}>
            <div className="flex items-center gap-3 mb-2">
              <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-sky-500 to-cyan-600 flex items-center justify-center">
                <Camera className="w-4 h-4 text-white" />
              </div>
              <h3 className="text-sm font-semibold text-[rgb(var(--text-primary))]">Snapshot</h3>
            </div>
            <p className="text-xs text-[rgb(var(--text-muted))]">Save current schema state for later comparison</p>
          </motion.div>

          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }}
            className="glass-card p-5 cursor-pointer hover:border-teal-500/20 transition-all"
            onClick={() => exec(() => engineApi.dbCompare("snapshot", "current", selectedModule || undefined), `Compare${selectedModule ? ` (${selectedModule})` : ""}`)}>
            <div className="flex items-center gap-3 mb-2">
              <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-teal-500 to-emerald-600 flex items-center justify-center">
                <GitCompare className="w-4 h-4 text-white" />
              </div>
              <h3 className="text-sm font-semibold text-[rgb(var(--text-primary))]">Compare</h3>
            </div>
            <p className="text-xs text-[rgb(var(--text-muted))]">Compare current schema vs saved snapshot</p>
          </motion.div>

          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.32 }}
            className="glass-card p-5">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-lime-500 to-green-600 flex items-center justify-center">
                <Cpu className="w-4 h-4 text-white" />
              </div>
              <h3 className="text-sm font-semibold text-[rgb(var(--text-primary))]">Generate Seed</h3>
            </div>
            <div className="space-y-2">
              <input value={seedEntity} onChange={e => setSeedEntity(e.target.value)}
                placeholder="Entity name (e.g. Invoice)"
                className="w-full px-3 py-1.5 rounded-lg bg-[rgb(var(--bg-inset))] border border-[rgb(var(--border-subtle))] text-xs text-[rgb(var(--text-primary))] placeholder:text-[rgb(var(--text-muted))]/50 focus:outline-none focus:border-lime-500/50"
              />
              <button onClick={() => {
                if (!selectedModule) { toast.error("Select module first"); return; }
                if (!seedEntity.trim()) { toast.error("Enter entity name"); return; }
                exec(() => engineApi.dbGenerateSeed(selectedModule, seedEntity.trim()), `Generate Seed (${selectedModule}.${seedEntity})`);
              }} className="w-full py-2 rounded-xl text-xs font-medium bg-lime-500/10 text-lime-400 border border-lime-500/20 hover:bg-lime-500/20 transition-all">
                Auto-generate from current data
              </button>
            </div>
          </motion.div>
        </div>
      </section>

      {/* ── Data Management ── */}
      <section>
        <h2 className="text-xs font-semibold text-[rgb(var(--text-muted))] uppercase tracking-wider mb-3 flex items-center gap-2">
          <Download className="w-3.5 h-3.5" /> Data Management
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.34 }}
            className="glass-card p-5 cursor-pointer hover:border-blue-500/20 transition-all"
            onClick={() => exec(() => engineApi.dbExport({ module: selectedModule || undefined, env: selectedEnv || undefined }), `Export${selectedModule ? ` (${selectedModule})` : ""}${selectedEnv ? ` [${selectedEnv}]` : ""}`)}>
            <div className="flex items-center gap-3 mb-2">
              <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-blue-500 to-blue-600 flex items-center justify-center">
                <Download className="w-4 h-4 text-white" />
              </div>
              <h3 className="text-sm font-semibold text-[rgb(var(--text-primary))]">Export</h3>
            </div>
            <p className="text-xs text-[rgb(var(--text-muted))]">Export database to SQL dump</p>
          </motion.div>

          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.36 }}
            className="glass-card p-5">
            <div className="flex items-center gap-3 mb-2">
              <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-indigo-500 to-indigo-600 flex items-center justify-center">
                <Upload className="w-4 h-4 text-white" />
              </div>
              <h3 className="text-sm font-semibold text-[rgb(var(--text-primary))]">Import</h3>
            </div>
            <div className="space-y-2 mt-2">
              <input value={importFile} onChange={e => setImportFile(e.target.value)}
                placeholder="Path to SQL file"
                className="w-full px-2 py-1.5 rounded-lg bg-[rgb(var(--bg-inset))] border border-[rgb(var(--border-subtle))] text-xs text-[rgb(var(--text-primary))] placeholder:text-[rgb(var(--text-muted))]/50 focus:outline-none focus:border-indigo-500/50"
              />
              <button onClick={() => {
                if (!importFile.trim()) { toast.error("Enter file path"); return; }
                exec(() => engineApi.dbImport(importFile.trim(), selectedModule || undefined), "Import SQL");
              }} className="w-full py-1.5 rounded-lg text-xs font-medium bg-indigo-500/10 text-indigo-400 border border-indigo-500/20 hover:bg-indigo-500/20 transition-all">
                Import
              </button>
            </div>
          </motion.div>

          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.38 }}
            className="glass-card p-5 cursor-pointer hover:border-orange-500/20 transition-all"
            onClick={() => exec(() => engineApi.dbAnonymize({ module: selectedModule || undefined }), `Anonymize${selectedModule ? ` (${selectedModule})` : ""}`)}>
            <div className="flex items-center gap-3 mb-2">
              <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-orange-500 to-amber-600 flex items-center justify-center">
                <UserX className="w-4 h-4 text-white" />
              </div>
              <h3 className="text-sm font-semibold text-[rgb(var(--text-primary))]">Anonymize</h3>
            </div>
            <p className="text-xs text-[rgb(var(--text-muted))]">Anonymize PII for staging/dev</p>
          </motion.div>

          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.4 }}
            className="glass-card p-5 cursor-pointer hover:border-rose-500/20 transition-all"
            onClick={() => {
              if (!selectedModule) { toast.error("Select module first"); return; }
              setResetConfirmModule(selectedModule);
            }}>
            <div className="flex items-center gap-3 mb-2">
              <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-rose-600 to-red-700 flex items-center justify-center">
                <RotateCcw className="w-4 h-4 text-white" />
              </div>
              <h3 className="text-sm font-semibold text-[rgb(var(--text-primary))]">Reset DB</h3>
            </div>
            <p className="text-xs text-[rgb(var(--text-muted))]">Drop + recreate</p>
          </motion.div>
        </div>
      </section>

      {/* ── Enterprise Invariants & Outbox Event Bus ── */}
      <section>
        <h2 className="text-xs font-semibold text-[rgb(var(--text-muted))] uppercase tracking-wider mb-3 flex items-center gap-2">
          <ShieldCheck className="w-3.5 h-3.5 text-lime-400" /> Enterprise Invariants & Outbox Supervisor
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.42 }}
            className="glass-card p-5 cursor-pointer hover:border-lime-500/30 transition-all group"
            onClick={() => exec(() => engineApi.executeCommand("outbox", ["status"]), "Outbox Queue Audit")}>
            <div className="flex items-center gap-3 mb-2">
              <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-lime-500 to-emerald-600 flex items-center justify-center group-hover:scale-105 transition-transform">
                <Mail className="w-4 h-4 text-black font-bold" />
              </div>
              <h3 className="text-sm font-semibold text-[rgb(var(--text-primary))]">Outbox Status</h3>
            </div>
            <p className="text-xs text-[rgb(var(--text-muted))]">Audit 17 module outbox queues & schema topology</p>
          </motion.div>

          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.44 }}
            className="glass-card p-5 cursor-pointer hover:border-amber-500/30 transition-all group"
            onClick={() => exec(() => engineApi.executeCommand("outbox", ["replay", "--all"]), "Outbox Replay")}>
            <div className="flex items-center gap-3 mb-2">
              <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-amber-500 to-orange-600 flex items-center justify-center group-hover:scale-105 transition-transform">
                <RotateCcw className="w-4 h-4 text-white" />
              </div>
              <h3 className="text-sm font-semibold text-[rgb(var(--text-primary))]">Replay Dead-Letters</h3>
            </div>
            <p className="text-xs text-[rgb(var(--text-muted))]">Reset failed integration events for immediate dispatch</p>
          </motion.div>

          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.46 }}
            className="glass-card p-5 cursor-pointer hover:border-cyan-500/30 transition-all group"
            onClick={() => exec(() => engineApi.executeCommand("db", ["diff"]), "Schema Drift Audit")}>
            <div className="flex items-center gap-3 mb-2">
              <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-cyan-500 to-blue-600 flex items-center justify-center group-hover:scale-105 transition-transform">
                <GitCompare className="w-4 h-4 text-white" />
              </div>
              <h3 className="text-sm font-semibold text-[rgb(var(--text-primary))]">Schema Drift</h3>
            </div>
            <p className="text-xs text-[rgb(var(--text-muted))]">Inspect EF Core model vs migration snapshot drift</p>
          </motion.div>

          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.48 }}
            className="glass-card p-5 cursor-pointer hover:border-purple-500/30 transition-all group"
            onClick={() => exec(() => engineApi.executeCommand("tenant", ["verify"]), "Tenant Boundary Audit")}>
            <div className="flex items-center gap-3 mb-2">
              <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-purple-500 to-violet-600 flex items-center justify-center group-hover:scale-105 transition-transform">
                <ShieldCheck className="w-4 h-4 text-white" />
              </div>
              <h3 className="text-sm font-semibold text-[rgb(var(--text-primary))]">Tenant PBAC Audit</h3>
            </div>
            <p className="text-xs text-[rgb(var(--text-muted))]">Verify Layer 4 multi-tenant entity query filters</p>
          </motion.div>
        </div>
      </section>

      {/* Reset Database Confirmation Dialog */}
      <ConfirmationDialog
        open={!!resetConfirmModule}
        onClose={() => setResetConfirmModule(null)}
        onConfirm={() => {
          if (resetConfirmModule) {
            // The dialog only calls onConfirm once the user has typed the
            // module name exactly (its own "type to confirm" gate). Forward
            // that same text as `confirm` so the engine can verify it too.
            exec(() => engineApi.databaseReset(resetConfirmModule, resetConfirmModule, selectedEnv || undefined), `Reset (${resetConfirmModule}) ${selectedEnv ? `[${selectedEnv}]` : ""}`);
            setResetConfirmModule(null);
          }
        }}
        severity="critical"
        title={`Reset ${resetConfirmModule} Database`}
        description={<>You are about to <strong className="text-red-400">reset the database</strong> for module <strong className="text-[rgb(var(--text-primary))]">&quot;{resetConfirmModule}&quot;</strong>. This is a destructive and irreversible operation.</>}
        consequences={[
          "Drop all tables for this module",
          "Permanently delete all data",
          "Re-run all migrations from scratch",
          "Re-seed default data only",
        ]}
        confirmText={resetConfirmModule ?? ""}
        confirmLabel="Reset Database"
      />
    </div>
  );
}
