"use client";

import { motion } from "framer-motion";
import { Package, ArrowUpCircle, Plus, RefreshCcw, WifiOff, Loader2, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { engineApi, getEnginePort } from "@/lib/engine-client";
import { useEngine } from "@/hooks/use-engine";
import { useRunCommand } from "@/hooks/use-run-command";
import { toast } from "sonner";
import { useState } from "react";

interface PackageInfo {
  name: string;
  version: string;
}

export default function PackagesPage() {
  const [tab, setTab] = useState<"frontend" | "backend">("frontend");
  const { connected, retry, enginePort } = useEngine({ pollInterval: 10_000 });
  const { run } = useRunCommand();
  const [addInput, setAddInput] = useState("");
  const [isDev, setIsDev] = useState(false);

  const [removeInput, setRemoveInput] = useState("");

  const handleAdd = () => {
    if (!addInput.trim()) { toast.error("Enter a package name"); return; }
    if (!connected) { toast.error("Engine not connected"); return; }
    run(() => engineApi.addPackage(tab, [addInput.trim()], { dev: isDev }), `Install ${addInput.trim()}`);
    setAddInput("");
  };

  const handleRemove = () => {
    if (!removeInput.trim()) { toast.error("Enter a package name"); return; }
    if (!connected) { toast.error("Engine not connected"); return; }
    run(() => engineApi.removePackage(tab, [removeInput.trim()]), `Remove ${removeInput.trim()}`);
    setRemoveInput("");
  };

  const runOutdated = () => {
    if (!connected) { toast.error("Engine not connected"); return; }
    run(() => engineApi.outdatedPackages(tab), `Check Outdated (${tab})`);
  };

  const runUpgrade = () => {
    if (!connected) { toast.error("Engine not connected"); return; }
    if (tab === "frontend") {
      run(() => engineApi.executeCommand("pnpm", ["update", "--interactive"]), "Upgrade Frontend");
    } else {
      run(() => engineApi.executeCommand("scripe", ["outdated", "backend"]), "Outdated Backend");
    }
  };

  const runDeps = () => {
    if (!connected) { toast.error("Engine not connected"); return; }
    run(() => engineApi.packageDeps(tab), `Dependency Tree (${tab})`);
  };

  return (
    <div className="page-container">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[rgb(var(--text-primary))]">Packages</h1>
          <p className="text-sm text-[rgb(var(--text-secondary))] mt-0.5">Dependency management</p>
        </div>
        <div className="flex gap-2">
          <button onClick={runOutdated} className={cn("flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium bg-amber-500/10 text-amber-400 border border-amber-500/20 hover:bg-amber-500/20 transition-all")}>
            <ArrowUpCircle className="w-4 h-4" /> Check Outdated
          </button>
          <button onClick={runDeps} className={cn("flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium bg-blue-500/10 text-blue-400 border border-blue-500/20 hover:bg-blue-500/20 transition-all")}>
            <Package className="w-4 h-4" /> Show Deps
          </button>
        </div>
      </div>

      {/* Connection Banner */}
      {!connected && (
        <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}
          className="flex items-center gap-3 px-4 py-3 rounded-xl bg-amber-500/10 border border-amber-500/20">
          <WifiOff className="w-4 h-4 text-amber-400 shrink-0" />
          <div className="flex-1">
            <p className="text-sm text-amber-300 font-medium">Engine not connected</p>
            <p className="text-xs text-amber-400/70">Start the engine to manage real packages. All commands run via <code className="font-mono">scripe add/remove/outdated</code>.</p>
          </div>
          <button onClick={retry} className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium text-amber-400 border border-amber-500/30 hover:bg-amber-500/10 transition-all">
            <RefreshCcw className="w-3 h-3" /> Retry
          </button>
        </motion.div>
      )}

      {/* Tabs */}
      <div className="flex gap-2">
        <button onClick={() => setTab("frontend")} className={cn("px-4 py-2 rounded-xl text-sm font-medium transition-all", tab === "frontend" ? "bg-blue-500/10 text-blue-400 border border-blue-500/20" : "text-[rgb(var(--text-muted))] border border-[rgb(var(--border-subtle))] hover:text-[rgb(var(--text-secondary))]")}>
          Frontend (pnpm)
        </button>
        <button onClick={() => setTab("backend")} className={cn("px-4 py-2 rounded-xl text-sm font-medium transition-all", tab === "backend" ? "bg-blue-500/10 text-blue-400 border border-blue-500/20" : "text-[rgb(var(--text-muted))] border border-[rgb(var(--border-subtle))] hover:text-[rgb(var(--text-secondary))]")}>
          Backend (NuGet)
        </button>
      </div>

      {/* Add Package */}
      <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="glass-card p-4">
        <div className="flex items-end gap-3">
          <div className="flex-1">
            <label className="text-xs text-[rgb(var(--text-muted))] mb-1.5 block">
              {tab === "frontend" ? "npm package name" : "NuGet package name"}
            </label>
            <input
              value={addInput}
              onChange={(e) => setAddInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleAdd()}
              placeholder={tab === "frontend" ? "e.g. zustand, @tanstack/react-query" : "e.g. AstraFlow, AstraFlow Mapper"}
              className="w-full px-4 py-2.5 rounded-xl bg-[rgb(var(--bg-inset))] border border-[rgb(var(--border-subtle))] text-sm text-[rgb(var(--text-primary))] placeholder:text-[rgb(var(--text-muted))]/50 focus:outline-none focus:border-blue-500/50 transition-all"
            />
          </div>
          {tab === "frontend" && (
            <label className="flex items-center gap-2 px-3 py-2.5 rounded-xl border border-[rgb(var(--border-subtle))] text-xs text-[rgb(var(--text-muted))] cursor-pointer">
              <input type="checkbox" checked={isDev} onChange={(e) => setIsDev(e.target.checked)} className="rounded" />
              <span>Dev</span>
            </label>
          )}
          <button onClick={handleAdd} className="flex items-center gap-2 px-6 py-2.5 rounded-xl text-sm font-semibold bg-gradient-to-r from-blue-500 to-cyan-500 text-white hover:from-blue-600 hover:to-cyan-600 transition-all shadow-lg shadow-blue-500/25">
            <Plus className="w-4 h-4" /> Install
          </button>
        </div>
      </motion.div>

      {/* Package Actions */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 }} className="glass-card p-5 cursor-pointer group" onClick={runOutdated}>
          <div className="flex items-center gap-3 mb-2">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-amber-500 to-orange-600 flex items-center justify-center">
              <ArrowUpCircle className="w-4 h-4 text-white" />
            </div>
            <h3 className="text-sm font-semibold text-[rgb(var(--text-primary))]">Check Outdated</h3>
          </div>
          <p className="text-xs text-[rgb(var(--text-muted))]">Run <code className="font-mono text-amber-400">scripe outdated {tab}</code></p>
        </motion.div>

        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }} className="glass-card p-5 cursor-pointer group" onClick={runUpgrade}>
          <div className="flex items-center gap-3 mb-2">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-green-500 to-emerald-600 flex items-center justify-center">
              <RefreshCcw className="w-4 h-4 text-white" />
            </div>
            <h3 className="text-sm font-semibold text-[rgb(var(--text-primary))]">Upgrade</h3>
          </div>
          <p className="text-xs text-[rgb(var(--text-muted))]">Interactive package upgrade</p>
        </motion.div>

        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 }} className="glass-card p-5 cursor-pointer group" onClick={() => {
          if (!connected) { toast.error("Engine not connected"); return; }
          run(() => engineApi.audit({ target: tab }), `Security Audit (${tab})`);
        }}>
          <div className="flex items-center gap-3 mb-2">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-red-500 to-rose-600 flex items-center justify-center">
              <Trash2 className="w-4 h-4 text-white" />
            </div>
            <h3 className="text-sm font-semibold text-[rgb(var(--text-primary))]">Security Audit</h3>
          </div>
          <p className="text-xs text-[rgb(var(--text-muted))]">Run <code className="font-mono text-red-400">scripe audit {tab}</code></p>
        </motion.div>

        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }} className="glass-card p-5 cursor-pointer group" onClick={() => {
          if (!connected) { toast.error("Engine not connected"); return; }
          run(() => engineApi.analyze(tab), `Bundle Analysis (${tab})`);
        }}>
          <div className="flex items-center gap-3 mb-2">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-violet-500 to-purple-600 flex items-center justify-center">
              <Package className="w-4 h-4 text-white" />
            </div>
            <h3 className="text-sm font-semibold text-[rgb(var(--text-primary))]">Analyze Bundle</h3>
          </div>
          <p className="text-xs text-[rgb(var(--text-muted))]">Run <code className="font-mono text-violet-400">scripe analyze {tab}</code></p>
        </motion.div>
      </div>

      {/* Remove Package */}
      <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.25 }} className="glass-card p-4">
        <div className="flex items-end gap-3">
          <div className="flex-1">
            <label className="text-xs text-[rgb(var(--text-muted))] mb-1.5 block">
              Remove {tab === "frontend" ? "npm" : "NuGet"} package
            </label>
            <input
              value={removeInput}
              onChange={(e) => setRemoveInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleRemove()}
              placeholder={tab === "frontend" ? "e.g. lodash" : "e.g. Newtonsoft.Json"}
              className="w-full px-4 py-2.5 rounded-xl bg-[rgb(var(--bg-inset))] border border-[rgb(var(--border-subtle))] text-sm text-[rgb(var(--text-primary))] placeholder:text-[rgb(var(--text-muted))]/50 focus:outline-none focus:border-red-500/50 transition-all"
            />
          </div>
          <button onClick={handleRemove} className="flex items-center gap-2 px-6 py-2.5 rounded-xl text-sm font-semibold bg-gradient-to-r from-red-500 to-rose-500 text-white hover:from-red-600 hover:to-rose-600 transition-all shadow-lg shadow-red-500/25">
            <Trash2 className="w-4 h-4" /> Remove
          </button>
        </div>
      </motion.div>
    </div>
  );
}
