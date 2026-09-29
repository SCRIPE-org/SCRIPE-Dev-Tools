"use client";

import { useCallback, useEffect, useState } from "react";
import { motion } from "framer-motion";
import {
  Server, Globe, PlayCircle, StopCircle, RotateCcw, Hammer, Terminal,
  WifiOff, RefreshCcw, Activity, ExternalLink,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { engineApi, getEnginePort, type ScripeConfig, type RunningCommand } from "@/lib/engine-client";
import { useEngine } from "@/hooks/use-engine";
import { toast } from "sonner";

// ─── Service Control Card (H2 — real tracking) ───────────────────
function ServiceCard({ icon: Icon, title, subtitle, running, commandId, accent, delay = 0, openUrl, onStart, onStop, onRestart, onBuild }: {
  icon: any; title: string; subtitle: string; running: boolean; commandId?: string;
  accent: string; delay?: number; openUrl?: string;
  onStart: () => void; onStop: () => void; onRestart: () => void; onBuild: () => void;
}) {
  return (
    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
      transition={{ delay, duration: 0.4 }} className="glass-card p-6">
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <div className={cn("w-12 h-12 rounded-xl flex items-center justify-center", accent)}>
            <Icon className="w-6 h-6 text-white" />
          </div>
          <div>
            <h3 className="text-lg font-bold text-[rgb(var(--text-primary))]">{title}</h3>
            <p className="text-xs text-[rgb(var(--text-muted))]">{subtitle}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className={cn("status-dot", running ? "status-dot-running" : "status-dot-stopped")} />
          <span className={cn("text-xs font-medium", running ? "text-green-400" : "text-[rgb(var(--text-muted))]")}>
            {running ? "Running" : "Stopped"}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-5 gap-2">
        <button onClick={onStart} disabled={running}
          className={cn("flex flex-col items-center gap-1.5 p-3 rounded-xl transition-all text-xs font-medium",
            running ? "opacity-40 cursor-not-allowed bg-[rgb(var(--surface-base))]"
            : "bg-green-500/10 text-green-400 hover:bg-green-500/20 border border-green-500/20")}>
          <PlayCircle className="w-4 h-4" /> Start
        </button>
        <button onClick={onStop} disabled={!running}
          className={cn("flex flex-col items-center gap-1.5 p-3 rounded-xl transition-all text-xs font-medium",
            !running ? "opacity-40 cursor-not-allowed bg-[rgb(var(--surface-base))]"
            : "bg-red-500/10 text-red-400 hover:bg-red-500/20 border border-red-500/20")}>
          <StopCircle className="w-4 h-4" /> Stop
        </button>
        <button onClick={onRestart}
          className="flex flex-col items-center gap-1.5 p-3 rounded-xl bg-amber-500/10 text-amber-400 hover:bg-amber-500/20 border border-amber-500/20 transition-all text-xs font-medium">
          <RotateCcw className="w-4 h-4" /> Restart
        </button>
        <button onClick={onBuild}
          className="flex flex-col items-center gap-1.5 p-3 rounded-xl bg-blue-500/10 text-blue-400 hover:bg-blue-500/20 border border-blue-500/20 transition-all text-xs font-medium">
          <Hammer className="w-4 h-4" /> Build
        </button>
        <button onClick={() => openUrl && window.open(openUrl, "_blank")} disabled={!running || !openUrl}
          className={cn("flex flex-col items-center gap-1.5 p-3 rounded-xl transition-all text-xs font-medium",
            !running ? "opacity-40 cursor-not-allowed bg-[rgb(var(--surface-base))]"
            : "bg-cyan-500/10 text-cyan-400 hover:bg-cyan-500/20 border border-cyan-500/20")}>
          <ExternalLink className="w-4 h-4" /> Open
        </button>
      </div>
    </motion.div>
  );
}

// ─── DevServer Page ───────────────────────────────────────────────
const ENVIRONMENTS = [
  { value: "", label: "Default Environment" },
  { value: "development", label: "Development" },
  { value: "production", label: "Production" },
  { value: "local", label: "Local" },
];

export default function DevServerPage() {
  const { connected, enginePort } = useEngine({ pollInterval: 5_000 });
  const [config, setConfig] = useState<ScripeConfig | null>(null);
  const [runningCmds, setRunningCmds] = useState<RunningCommand[]>([]);
  const [backendCmdId, setBackendCmdId] = useState<string | null>(null);
  const [frontendCmdId, setFrontendCmdId] = useState<string | null>(null);
  const [usePublished, setUsePublished] = useState(false);
  const [selectedEnv, setSelectedEnv] = useState("");

  const fetchStatus = useCallback(async () => {
    if (!connected) return;
    try {
      const [cfg, cmds] = await Promise.all([
        engineApi.getConfig(),
        engineApi.getRunningCommands(),
      ]);
      setConfig(cfg);
      setRunningCmds(cmds);
    } catch {}
  }, [connected]);

  useEffect(() => {
    let ignore = false;
    if (connected) {
      Promise.all([
        engineApi.getConfig(),
        engineApi.getRunningCommands(),
      ])
        .then(([cfg, cmds]) => {
          if (!ignore) {
            setConfig(cfg);
            setRunningCmds(cmds);
          }
        })
        .catch(() => {});
    }

    const id = setInterval(() => {
      void fetchStatus();
    }, 5_000);

    return () => {
      ignore = true;
      clearInterval(id);
    };
  }, [connected, fetchStatus]);

  // Derive real running state from running commands
  const backendRunning = runningCmds.some(c => c.command.includes("dev backend") || c.command.includes("dev all"));
  const frontendRunning = runningCmds.some(c => c.command.includes("dev frontend") || c.command.includes("dev all"));
  const prodBackendRunning = runningCmds.some(c => c.command.includes("start backend") || c.command.includes("start all"));
  const prodFrontendRunning = runningCmds.some(c => c.command.includes("start frontend") || c.command.includes("start all"));

  const act = async (fn: () => Promise<{ id: string }>, name: string, setCmdId?: (id: string) => void) => {
    if (!connected) { toast.error("Engine not connected"); return; }
    try {
      const result = await fn();
      setCmdId?.(result.id);
      toast.success(`${name} started`);
      setTimeout(fetchStatus, 1000);
    } catch (err: any) {
      toast.error(`Failed: ${err.message}`);
    }
  };

  // H2 — Real stop: kill the backend/frontend command process
  const stopService = async (keyword: string) => {
    const cmd = runningCmds.find(c => c.command.includes(keyword));
    if (!cmd) { toast.info("Service not running"); return; }
    try {
      await engineApi.killCommand(cmd.id);
      toast.success("Stop signal sent");
      setTimeout(fetchStatus, 1000);
    } catch {
      toast.error("Failed to stop service");
    }
  };

  return (
    <div className="page-container">
      {/* Header */}
      <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-500 to-indigo-600 flex items-center justify-center">
          <Terminal className="w-5 h-5 text-white" />
        </div>
        <div>
          <h1 className="text-2xl font-bold text-[rgb(var(--text-primary))]">Servers</h1>
          <p className="text-sm text-[rgb(var(--text-secondary))]">Manage development and production servers</p>
        </div>
      </motion.div>

      {!connected && (
        <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}
          className="flex items-center gap-3 px-4 py-3 rounded-xl bg-amber-500/10 border border-amber-500/20">
          <WifiOff className="w-4 h-4 text-amber-400" />
          <p className="text-sm text-amber-300">Start the engine on port {enginePort} to control servers.</p>
        </motion.div>
      )}

      {/* Environment Selection Bar */}
      {connected && (
        <div className="flex flex-wrap items-center gap-3 p-4 rounded-xl bg-[rgb(var(--bg-surface))] border border-[rgb(var(--border-subtle))]">
          <div className="flex items-center gap-2">
            <label className="text-xs text-[rgb(var(--text-muted))] font-medium">Environment Override:</label>
            <select value={selectedEnv} onChange={e => setSelectedEnv(e.target.value)}
              className="px-3 py-1.5 rounded-lg bg-[rgb(var(--bg-inset))] border border-[rgb(var(--border-subtle))] text-sm text-[rgb(var(--text-primary))] focus:outline-none focus:border-cyan-500/50 cursor-pointer">
              {ENVIRONMENTS.map(env => <option key={env.value} value={env.value}>{env.label}</option>)}
            </select>
          </div>
          <span className="text-xs text-[rgb(var(--text-muted))] ml-auto">
            Overrides configuration files and ASPNETCORE_ENVIRONMENT variables for backend startup actions.
          </span>
        </div>
      )}

      {/* Development Servers */}
      <div>
        <div className="flex items-center gap-2 mb-3">
          <div className="w-2 h-2 rounded-full bg-green-400" />
          <h2 className="text-xs font-semibold text-[rgb(var(--text-muted))] uppercase tracking-wider">Development</h2>
        </div>
        <div className="grid gap-4">
          <ServiceCard icon={Server} title="Backend" running={backendRunning}
            commandId={backendCmdId ?? undefined}
            subtitle={config ? `Port ${config.backendPort ?? "?"} · ${config.backendFramework}` : "ASP.NET Core"}
            accent="bg-gradient-to-br from-blue-500 to-blue-600" delay={0.05}
            openUrl={config?.backendPort ? `http://localhost:${config.backendPort}/swagger` : undefined}
            onStart={() => act(() => engineApi.devBackend({ env: selectedEnv || undefined }), "Backend", setBackendCmdId)}
            onStop={() => stopService("dev backend")}
            onRestart={async () => {
              await stopService("dev backend");
              setTimeout(() => act(() => engineApi.devBackend({ env: selectedEnv || undefined }), "Backend restart", setBackendCmdId), 2000);
            }}
            onBuild={() => act(() => engineApi.buildBackend(), "Backend build")} />

          <ServiceCard icon={Globe} title="Frontend" running={frontendRunning}
            commandId={frontendCmdId ?? undefined}
            subtitle={config ? `Port ${config.frontendPort ?? "?"} · Next.js` : "Next.js"}
            accent="bg-gradient-to-br from-purple-500 to-purple-600" delay={0.1}
            openUrl={config?.frontendPort ? `http://localhost:${config.frontendPort}` : undefined}
            onStart={() => act(() => engineApi.devFrontend(), "Frontend", setFrontendCmdId)}
            onStop={() => stopService("dev frontend")}
            onRestart={async () => {
              await stopService("dev frontend");
              setTimeout(() => act(() => engineApi.devFrontend(), "Frontend restart", setFrontendCmdId), 2000);
            }}
            onBuild={() => act(() => engineApi.buildFrontend(), "Frontend build")} />
        </div>
      </div>

      {/* Production Servers */}
      <div>
        <div className="flex items-center gap-2 mb-3 mt-2">
          <div className="w-2 h-2 rounded-full bg-amber-400" />
          <h2 className="text-xs font-semibold text-[rgb(var(--text-muted))] uppercase tracking-wider">Production</h2>
          <div className="ml-auto flex items-center gap-2">
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={usePublished} onChange={e => setUsePublished(e.target.checked)}
                className="w-3.5 h-3.5 rounded border-[rgb(var(--border-subtle))] bg-[rgb(var(--bg-inset))] accent-amber-500" />
              <span className="text-[10px] text-[rgb(var(--text-muted))]">Use pre-built (--published)</span>
            </label>
          </div>
        </div>
        <div className="grid gap-4">
          <ServiceCard icon={Server} title="Backend (Production)" running={prodBackendRunning}
            subtitle={`dotnet run --Release${usePublished ? " (published)" : ""}`}
            accent="bg-gradient-to-br from-amber-500 to-orange-600" delay={0.15}
            openUrl={config?.backendPort ? `http://localhost:${config.backendPort}/swagger` : undefined}
            onStart={() => act(() => engineApi.startBackend({ published: usePublished, env: selectedEnv || undefined }), "Production Backend")}
            onStop={() => stopService("start backend")}
            onRestart={async () => {
              await stopService("start backend");
              setTimeout(() => act(() => engineApi.startBackend({ published: usePublished, env: selectedEnv || undefined }), "Production Backend restart"), 2000);
            }}
            onBuild={() => act(() => engineApi.buildBackend(), "Backend build")} />

          <ServiceCard icon={Globe} title="Frontend (Production)" running={prodFrontendRunning}
            subtitle="next start"
            accent="bg-gradient-to-br from-emerald-500 to-teal-600" delay={0.2}
            openUrl={config?.frontendPort ? `http://localhost:${config.frontendPort}` : `http://localhost:3000`}
            onStart={() => act(() => engineApi.startFrontend(), "Production Frontend")}
            onStop={() => stopService("start frontend")}
            onRestart={async () => {
              await stopService("start frontend");
              setTimeout(() => act(() => engineApi.startFrontend(), "Production Frontend restart"), 2000);
            }}
            onBuild={() => act(() => engineApi.buildFrontend(), "Frontend build")} />
        </div>
      </div>

      {/* Quick Actions */}
      {connected && (
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.25 }}
          className="glass-card p-4">
          <h3 className="text-xs font-semibold text-[rgb(var(--text-muted))] uppercase tracking-wider mb-2">Quick Actions</h3>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => act(() => engineApi.devAll({ env: selectedEnv || undefined }), "All Dev Servers")}
              className="flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-medium bg-indigo-500/10 text-indigo-400 border border-indigo-500/20 hover:bg-indigo-500/20 transition-all">
              <PlayCircle className="w-3.5 h-3.5" /> Start All (Dev)
            </button>
            <button onClick={() => act(() => engineApi.startAll({ published: usePublished, env: selectedEnv || undefined }), "All Production Servers")}
              className="flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-medium bg-amber-500/10 text-amber-400 border border-amber-500/20 hover:bg-amber-500/20 transition-all">
              <PlayCircle className="w-3.5 h-3.5" /> Start All (Production)
            </button>
            <button onClick={() => act(() => engineApi.buildAll(), "Build All")}
              className="flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-medium bg-blue-500/10 text-blue-400 border border-blue-500/20 hover:bg-blue-500/20 transition-all">
              <Hammer className="w-3.5 h-3.5" /> Build All
            </button>
            <button onClick={() => act(() => engineApi.buildCli(), "Build CLI")}
              className="flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-medium bg-violet-500/10 text-violet-400 border border-violet-500/20 hover:bg-violet-500/20 transition-all">
              <Hammer className="w-3.5 h-3.5" /> Build CLI
            </button>
            <button onClick={() => act(() => engineApi.install(), "Install Dependencies")}
              className="flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-medium bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 hover:bg-cyan-500/20 transition-all">
              <RotateCcw className="w-3.5 h-3.5" /> Install
            </button>
            <button onClick={() => act(() => engineApi.restore(), "Restore")}
              className="flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-medium bg-teal-500/10 text-teal-400 border border-teal-500/20 hover:bg-teal-500/20 transition-all">
              <RotateCcw className="w-3.5 h-3.5" /> Restore
            </button>
          </div>
        </motion.div>
      )}

      {/* Running Processes */}
      {connected && runningCmds.length > 0 && (
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }}
          className="glass-card p-5">
          <div className="flex items-center gap-2 mb-3">
            <Activity className="w-4 h-4 text-green-400" />
            <h3 className="text-sm font-semibold text-[rgb(var(--text-primary))]">Active Processes ({runningCmds.length})</h3>
          </div>
          {runningCmds.map(cmd => (
            <div key={cmd.id} className="flex items-center justify-between py-2 border-b border-[rgb(var(--border-subtle))] last:border-0">
              <div className="flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse" />
                <span className="text-xs font-mono text-[rgb(var(--text-primary))]">{cmd.command}</span>
              </div>
              <button onClick={() => engineApi.killCommand(cmd.id).then(() => { toast.info("Kill signal sent"); setTimeout(fetchStatus, 1000); })}
                className="text-xs text-red-400 hover:text-red-300 transition-colors">Kill</button>
            </div>
          ))}
        </motion.div>
      )}
    </div>
  );
}
