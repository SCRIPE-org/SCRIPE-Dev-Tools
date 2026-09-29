"use client";

import { useEffect, useState, useCallback, useRef, useSyncExternalStore } from "react";
import { motion } from "framer-motion";
import {
  Server, Globe, Activity, Database, Container, Package, Zap, Timer,
  PlayCircle, Hammer, Sprout, RefreshCcw, ShieldCheck, TrendingUp,
  Clock, CheckCircle2, XCircle, AlertTriangle, WifiOff, Terminal, Square, Loader2,
  Layers, GitBranch, Code2, BarChart3, HardDrive, Gauge,
  Search, Trash2, FileCode, Bug, Paintbrush,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { engineApi, getEnginePort, type ScripeConfig, type ModuleInfo, type ActivityItem, type RunningCommand, type HealthScore } from "@/lib/engine-client";
import { toast } from "sonner";
import { useEngine } from "@/hooks/use-engine";
import { useRunCommand } from "@/hooks/use-run-command";
import { useRouter } from "next/navigation";

function subscribeClock(callback: () => void) {
  const id = setInterval(callback, 1000);
  return () => clearInterval(id);
}

// ─── Client-Only Clock ────────────────────────────────────────────
function LiveClock() {
  const time = useSyncExternalStore(
    subscribeClock,
    () => new Date().toLocaleTimeString(),
    () => ""
  );
  if (!time) return null;
  return (
    <div className="flex items-center gap-2 text-xs text-[rgb(var(--text-muted))]">
      <Clock className="w-3.5 h-3.5" /><span>{time}</span>
    </div>
  );
}

// ─── Compact Status Card ──────────────────────────────────────────
function StatusCard({ icon: Icon, title, status, detail, accent, delay = 0 }: {
  icon: any; title: string; status: string; detail: string; accent: string; delay?: number;
}) {
  return (
    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
      transition={{ delay, duration: 0.4, ease: [0.4, 0, 0.2, 1] }} className="glass-card p-4 flex flex-col gap-2.5">
      <div className="flex items-center justify-between">
        <div className={cn("flex items-center justify-center w-9 h-9 rounded-xl", accent)}>
          <Icon className="w-4.5 h-4.5 text-white" />
        </div>
        <div className="flex items-center gap-1.5">
          <div className={cn("status-dot", {
            "status-dot-running": status === "running", "status-dot-stopped": status === "stopped",
            "status-dot-error": status === "error", "status-dot-building": status === "building",
          })} />
          <span className={cn("text-xs font-medium capitalize", {
            "text-green-400": status === "running", "text-[rgb(var(--text-muted))]": status === "stopped",
            "text-red-400": status === "error", "text-amber-400": status === "building",
          })}>{status}</span>
        </div>
      </div>
      <div>
        <h3 className="text-sm font-semibold text-[rgb(var(--text-primary))]">{title}</h3>
        <p className="text-xs text-[rgb(var(--text-muted))] mt-0.5 truncate">{detail}</p>
      </div>
    </motion.div>
  );
}

// ─── Health Gauge ─────────────────────────────────────────────────
function HealthGauge({ score, connected, delay = 0 }: { score: number | null; connected: boolean; delay?: number }) {
  const displayScore = score ?? 0;
  const circumference = 2 * Math.PI * 45;
  const offset = circumference - (displayScore / 100) * circumference;
  const color = !connected ? "rgb(var(--text-muted))"
    : displayScore >= 80 ? "rgb(var(--accent-green))"
    : displayScore >= 50 ? "rgb(var(--accent-amber))" : "rgb(var(--accent-red))";

  return (
    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
      transition={{ delay, duration: 0.4 }} className="glass-card p-4 flex flex-col items-center justify-center gap-1.5">
      <div className="relative w-24 h-24">
        <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90">
          <circle cx="50" cy="50" r="45" fill="none" stroke="rgb(var(--border-subtle))" strokeWidth="6" />
          {connected && score !== null && (
            <motion.circle cx="50" cy="50" r="45" fill="none" stroke={color} strokeWidth="6"
              strokeLinecap="round" strokeDasharray={circumference}
              initial={{ strokeDashoffset: circumference }} animate={{ strokeDashoffset: offset }}
              transition={{ delay: delay + 0.3, duration: 1.2, ease: "easeOut" }} />
          )}
        </svg>
        <div className="absolute inset-0 flex items-center justify-center">
          {connected && score !== null
            ? <span className="text-2xl font-bold text-[rgb(var(--text-primary))]">{score}</span>
            : <span className="text-lg font-bold text-[rgb(var(--text-muted))]">—</span>}
        </div>
      </div>
      <div className="text-center">
        <h3 className="text-sm font-semibold text-[rgb(var(--text-primary))]">Health Score</h3>
        <p className="text-[10px] text-[rgb(var(--text-muted))]">{connected ? "Platform status" : "Connect engine"}</p>
      </div>
    </motion.div>
  );
}

// ─── Health Breakdown Bar ─────────────────────────────────────────
function HealthBreakdown({ healthData, connected, delay = 0 }: { healthData: HealthScore | null; connected: boolean; delay?: number }) {
  const details = healthData?.details ?? {};
  const categories = Object.entries(details).sort((a, b) => a[0].localeCompare(b[0]));

  const getBarColor = (score: number) =>
    score >= 80 ? "bg-green-500" : score >= 50 ? "bg-amber-500" : "bg-red-500";

  return (
    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
      transition={{ delay, duration: 0.4 }} className="glass-card p-5 flex flex-col">
      <div className="flex items-center gap-2 mb-4">
        <BarChart3 className="w-4 h-4 text-violet-400" />
        <h3 className="text-sm font-semibold text-[rgb(var(--text-primary))]">Health Breakdown</h3>
      </div>
      {!connected || categories.length === 0 ? (
        <div className="flex-1 flex items-center justify-center">
          <p className="text-xs text-[rgb(var(--text-muted))]">{connected ? "No breakdown data" : "Connect engine"}</p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {categories.map(([key, value]) => (
            <div key={key}>
              <div className="flex items-center justify-between mb-1">
                <span className="text-[11px] text-[rgb(var(--text-secondary))] capitalize">{key.replace(/_/g, " ")}</span>
                <span className={cn("text-[11px] font-bold", value >= 80 ? "text-green-400" : value >= 50 ? "text-amber-400" : "text-red-400")}>{value}%</span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-[rgb(var(--bg-inset))]">
                <motion.div
                  className={cn("h-full rounded-full", getBarColor(value))}
                  initial={{ width: 0 }} animate={{ width: `${value}%` }}
                  transition={{ delay: delay + 0.3, duration: 0.8, ease: "easeOut" }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </motion.div>
  );
}

// ─── Metric Card ──────────────────────────────────────────────────
function MetricCard({ icon: Icon, label, value, sub, color, delay = 0 }: {
  icon: any; label: string; value: string | number; sub?: string; color: string; delay?: number;
}) {
  return (
    <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }}
      transition={{ delay, duration: 0.3 }}
      className="glass-card p-4 flex items-center gap-3">
      <div className={cn("w-9 h-9 rounded-xl flex items-center justify-center shrink-0", color)}>
        <Icon className="w-4 h-4 text-white" />
      </div>
      <div className="min-w-0">
        <p className="text-lg font-bold text-[rgb(var(--text-primary))] leading-tight">{value}</p>
        <p className="text-[11px] text-[rgb(var(--text-muted))] truncate">{label}</p>
        {sub && <p className="text-[10px] text-[rgb(var(--text-muted))] truncate">{sub}</p>}
      </div>
    </motion.div>
  );
}

// ─── Infrastructure Strip ─────────────────────────────────────────
function InfraStrip({ config, connected, delay = 0 }: { config: ScripeConfig | null; connected: boolean; delay?: number }) {
  if (!connected || !config) return null;

  const items = [
    { label: "Cache", value: config.cacheMode ?? "None", icon: HardDrive },
    { label: "Events", value: config.eventBusProvider ?? "None", icon: Zap },
    { label: "Storage", value: config.blobStorageProvider ?? "None", icon: Package },
    { label: "Locks", value: config.distributedLockProvider ?? "None", icon: ShieldCheck },
    { label: "Jobs", value: config.backgroundJobsProvider ?? "None", icon: Timer },
  ];

  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}
      transition={{ delay, duration: 0.3 }}
      className="glass-card px-5 py-3 flex items-center gap-6 overflow-x-auto">
      <div className="flex items-center gap-2 shrink-0">
        <Layers className="w-4 h-4 text-cyan-400" />
        <span className="text-xs font-semibold text-[rgb(var(--text-primary))]">Infrastructure</span>
      </div>
      <div className="h-4 w-px bg-[rgb(var(--border-subtle))]" />
      {items.map(({ label, value, icon: I }) => (
        <div key={label} className="flex items-center gap-2 shrink-0">
          <I className="w-3 h-3 text-[rgb(var(--text-muted))]" />
          <span className="text-[11px] text-[rgb(var(--text-muted))]">{label}:</span>
          <span className={cn("text-[11px] font-medium", value === "None" ? "text-[rgb(var(--text-muted))]" : "text-cyan-400")}>{value}</span>
        </div>
      ))}
    </motion.div>
  );
}

// ─── Quick Action ─────────────────────────────────────────────────
function QuickAction({ icon: Icon, label, onClick, variant = "default", disabled = false }: {
  icon: any; label: string; onClick: () => void; variant?: "default" | "success" | "warning" | "danger"; disabled?: boolean;
}) {
  const variants = {
    default: "hover:bg-blue-500/10 hover:text-blue-400 hover:border-blue-500/30",
    success: "hover:bg-green-500/10 hover:text-green-400 hover:border-green-500/30",
    warning: "hover:bg-amber-500/10 hover:text-amber-400 hover:border-amber-500/30",
    danger: "hover:bg-red-500/10 hover:text-red-400 hover:border-red-500/30",
  };
  return (
    <button onClick={onClick} disabled={disabled} className={cn(
      "flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium w-full cursor-pointer",
      "text-[rgb(var(--text-secondary))] border border-[rgb(var(--border-subtle))] transition-all duration-200",
      disabled ? "opacity-50 cursor-not-allowed" : variants[variant]
    )}>
      <Icon className="w-3.5 h-3.5 shrink-0" /><span>{label}</span>
    </button>
  );
}

// ─── Activity Item ────────────────────────────────────────────────
function ActivityItemRow({ title, time, status }: { title: string; time: string; status: string }) {
  const icons: Record<string, React.ReactNode> = {
    success: <CheckCircle2 className="w-3.5 h-3.5 text-green-400" />,
    failed: <XCircle className="w-3.5 h-3.5 text-red-400" />,
    warning: <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />,
    info: <Zap className="w-3.5 h-3.5 text-blue-400" />,
  };
  return (
    <div className="flex items-start gap-2.5 py-2 border-b border-[rgb(var(--border-subtle))] last:border-0">
      <div className="mt-0.5">{icons[status] ?? icons.info}</div>
      <div className="flex-1 min-w-0">
        <p className="text-xs text-[rgb(var(--text-primary))] truncate">{title}</p>
        <p className="text-[10px] text-[rgb(var(--text-muted))]">{time}</p>
      </div>
    </div>
  );
}

// ─── Mini Terminal for Running Commands ───────────────────────────
function MiniTerminal({ cmd, socket }: { cmd: RunningCommand; socket: any }) {
  const [lines, setLines] = useState<string[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const router = useRouter();

  useEffect(() => {
    engineApi.getCommandOutput(cmd.id).then(out => {
      setLines(out.lines.slice(-50));
    }).catch(() => {});
  }, [cmd.id]);

  useEffect(() => {
    if (!socket) return;
    const handler = (data: { id: string; line: string; done?: boolean }) => {
      if (data.id !== cmd.id) return;
      if (data.line) {
        setLines(prev => [...prev.slice(-100), data.line.replace(/\x1B\[[0-9;]*[A-Za-z]/g, "")]);
      }
    };
    socket.on("command:output", handler);
    return () => { socket.off("command:output", handler); };
  }, [socket, cmd.id]);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [lines]);

  return (
    <div className="glass-card overflow-hidden">
      <div className="flex items-center gap-2 px-4 py-2.5 border-b border-[rgb(var(--border-subtle))]">
        <Loader2 className="w-3 h-3 text-green-400 animate-spin" />
        <span className="text-xs font-mono text-[rgb(var(--text-primary))] truncate flex-1">{cmd.command}</span>
        <button onClick={() => router.push("/terminal")}
          className="text-[10px] text-[rgb(var(--text-muted))] hover:text-blue-400 cursor-pointer transition-colors">
          Open in Terminal →
        </button>
        <button onClick={() => engineApi.killCommand(cmd.id).then(() => toast.success("Killed")).catch(() => {})}
          className="p-1 rounded hover:bg-red-500/10 text-red-400 cursor-pointer transition-colors" title="Kill">
          <Square className="w-3 h-3" />
        </button>
      </div>
      <div ref={scrollRef}
        className="h-32 overflow-y-auto p-3 font-mono text-[10px] leading-relaxed bg-[rgb(var(--bg-inset))]">
        {lines.length === 0 ? (
          <p className="text-[rgb(var(--text-muted))]">Waiting for output...</p>
        ) : lines.map((line, i) => (
          <div key={i} className={cn("whitespace-pre-wrap break-all",
            line.startsWith("[stderr]") ? "text-red-400" :
            line.includes("error") ? "text-red-400" :
            line.includes("warn") ? "text-amber-400" :
            "text-[rgb(var(--text-secondary))]"
          )}>{line}</div>
        ))}
      </div>
    </div>
  );
}

// ─── Helpers ──────────────────────────────────────────────────────
function deriveServiceStatus(running: RunningCommand[], keyword: string): "running" | "stopped" {
  return running.some(c => c.command.includes(keyword)) ? "running" : "stopped";
}

// ─── Dashboard ────────────────────────────────────────────────────
export default function DashboardPage() {
  const { connected, retry, socket, enginePort } = useEngine({ enableSocket: true, pollInterval: 10_000 });
  const [config, setConfig] = useState<ScripeConfig | null>(null);
  const [activity, setActivity] = useState<ActivityItem[]>([]);
  const [modules, setModules] = useState<ModuleInfo[]>([]);
  const [running, setRunning] = useState<RunningCommand[]>([]);
  const [healthScore, setHealthScore] = useState<number | null>(null);
  const [healthData, setHealthData] = useState<HealthScore | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const fetchData = useCallback(async () => {
    setIsRefreshing(true);
    try {
      const [cfg, mods, acts, cmds] = await Promise.all([
        engineApi.getConfig(),
        engineApi.getModules(),
        engineApi.getActivity(10),
        engineApi.getRunningCommands(),
      ]);
      setConfig(cfg); setModules(mods); setActivity(acts); setRunning(cmds);
      try {
        const hs = await engineApi.getHealthScore();
        setHealthScore(hs.score);
        setHealthData(hs);
      } catch {}
    } catch {} finally {
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (!connected) return;
    fetchData();
    const id = setInterval(fetchData, 15_000);
    return () => clearInterval(id);
  }, [connected, fetchData]);

  const { run: runCmd } = useRunCommand();

  const act = (fn: () => Promise<unknown>, name: string) => {
    if (!connected) { toast.error("Engine not connected"); return; }
    runCmd(() => fn() as Promise<{ id: string }>, name);
    setTimeout(fetchData, 2000);
  };

  const isBackendAlive = healthData?.externalServices?.backend ?? false;
  const isFrontendAlive = healthData?.externalServices?.frontend ?? false;
  const isDockerAlive = healthData?.externalServices?.docker ?? false;

  const backendStatus = connected ? (isBackendAlive || deriveServiceStatus(running, "dev backend") === "running" ? "running" : "stopped") : "stopped";
  const frontendStatus = connected ? (isFrontendAlive || deriveServiceStatus(running, "dev frontend") === "running" ? "running" : "stopped") : "stopped";
  const dockerStatus = connected ? (isDockerAlive || deriveServiceStatus(running, "docker") === "running" ? "running" : "stopped") : "stopped";

  const backendDetail = connected && config
    ? `Port ${config.backendPort ?? "?"} · ${config.backendFramework}${config.architectureMode ? ` · ${config.architectureMode}` : ""}`
    : "Connect engine to see";

  const frontendDetail = connected && config
    ? `Port ${config.frontendPort ?? "?"} · Next.js`
    : "Connect engine to see";

  let dbDetail: string;
  if (!connected || !config) {
    dbDetail = "Connect engine to see";
  } else if (config.databaseMode === "Multi" && config.databaseModules.length > 0) {
    const providers = [...new Set(config.databaseModules.map(m => m.provider))];
    dbDetail = `${providers.join(" / ")} · Multi mode · ${config.databaseModules.length} modules`;
  } else {
    dbDetail = `${config.databaseProvider ?? "Unknown"} · ${config.databaseMode ?? "?"} mode`;
  }

  const dockerDetail = connected
    ? `${running.filter(c => c.command.includes("docker")).length} container commands active`
    : "Connect engine to see";

  const pkgDetail = connected ? "Audited via engine" : "Connect engine to check";

  // Computed metrics
  const totalEntities = modules.reduce((sum, m) => sum + m.entityCount, 0);
  const totalMigrations = modules.reduce((sum, m) => sum + m.migrationCount, 0);
  const pendingMigrations = modules.reduce((sum, m) => sum + m.pendingMigrations, 0);
  const hasBackend = modules.filter(m => m.hasBackend).length;
  const hasFrontend = modules.filter(m => m.hasFrontend).length;

  return (
    <div className="page-container">
      {!connected && (
        <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}
          className="flex items-center gap-3 px-4 py-3 rounded-xl mb-4 bg-amber-500/10 border border-amber-500/20">
          <WifiOff className="w-4 h-4 text-amber-400 shrink-0" />
          <div className="flex-1">
            <p className="text-sm text-amber-300 font-medium">Engine not connected</p>
            <p className="text-xs text-amber-400/70">Start the engine on port {enginePort} to get live data.</p>
          </div>
          <button onClick={retry} className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium text-amber-400 border border-amber-500/30 hover:bg-amber-500/10 transition-all cursor-pointer">
            <RefreshCcw className="w-3 h-3" /> Retry
          </button>
        </motion.div>
      )}

      {/* Header */}
      <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[rgb(var(--text-primary))]">Mission Control</h1>
          <p className="text-sm text-[rgb(var(--text-secondary))] mt-0.5">Your platform. One screen. Total control.</p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={fetchData}
            disabled={isRefreshing || !connected}
            className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-[rgb(var(--border-subtle))] bg-[rgb(var(--bg-surface))] hover:bg-[rgb(var(--surface-hover))] transition-colors disabled:opacity-50 disabled:cursor-not-allowed text-sm text-[rgb(var(--text-secondary))]"
          >
            <RefreshCcw className={`w-4 h-4 ${isRefreshing ? 'animate-spin text-blue-400' : ''}`} />
            Refresh
          </button>
          <LiveClock />
        </div>
      </motion.div>

      {/* Infrastructure Strip */}
      <InfraStrip config={config} connected={connected} delay={0.05} />

      {/* Key Metrics Row */}
      {connected && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.1 }}
          className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <MetricCard icon={Layers} label="Modules" value={modules.length} color="bg-gradient-to-br from-violet-500 to-violet-600" delay={0.1} />
          <MetricCard icon={Code2} label="Entities" value={totalEntities} color="bg-gradient-to-br from-blue-500 to-blue-600" delay={0.12} />
          <MetricCard icon={GitBranch} label="Migrations" value={totalMigrations}
            sub={pendingMigrations > 0 ? `${pendingMigrations} pending` : undefined}
            color="bg-gradient-to-br from-cyan-500 to-cyan-600" delay={0.14} />
          <MetricCard icon={Server} label="Backend Modules" value={hasBackend} color="bg-gradient-to-br from-emerald-500 to-emerald-600" delay={0.16} />
          <MetricCard icon={Globe} label="Frontend Modules" value={hasFrontend} color="bg-gradient-to-br from-purple-500 to-purple-600" delay={0.18} />
          <MetricCard icon={Gauge} label="Running Commands" value={running.length}
            color="bg-gradient-to-br from-amber-500 to-amber-600" delay={0.2} />
        </motion.div>
      )}

      {/* Main Grid */}
      <div className="bento-grid">
        {/* Status Cards Row */}
        <StatusCard icon={Server} title="Backend" status={backendStatus} detail={backendDetail}
          accent="bg-gradient-to-br from-blue-500 to-blue-600" delay={0.15} />
        <StatusCard icon={Globe} title="Frontend" status={frontendStatus} detail={frontendDetail}
          accent="bg-gradient-to-br from-purple-500 to-purple-600" delay={0.2} />
        <HealthGauge score={connected ? healthScore : null} connected={connected} delay={0.25} />
        <StatusCard icon={Database} title="Database" status={connected && config?.databaseProvider ? "running" : "stopped"}
          detail={dbDetail} accent="bg-gradient-to-br from-cyan-500 to-cyan-600" delay={0.3} />
        <StatusCard icon={Container} title="Docker" status={dockerStatus} detail={dockerDetail}
          accent="bg-gradient-to-br from-sky-500 to-sky-600" delay={0.35} />
        <StatusCard icon={Package} title="Packages" status={connected ? "running" : "stopped"} detail={pkgDetail}
          accent="bg-gradient-to-br from-amber-500 to-amber-600" delay={0.4} />

        {/* Quick Actions */}
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.45, duration: 0.4 }} className="glass-card p-5 bento-item-1x2 flex flex-col h-[380px]">
          <div className="flex items-center gap-2 mb-3 shrink-0">
            <Zap className="w-4 h-4 text-amber-400" />
            <h3 className="text-sm font-semibold text-[rgb(var(--text-primary))]">Quick Actions</h3>
          </div>
          <div className="flex-1 overflow-y-auto pr-1 space-y-1.5">
            <p className="text-[10px] text-[rgb(var(--text-muted))] uppercase tracking-wider mt-1 mb-1">Development</p>
            <QuickAction icon={PlayCircle} label="Start All Servers" variant="success" disabled={!connected}
              onClick={() => act(() => engineApi.executeCommand("scripe", ["dev", "all"]), "Dev servers")} />
            <QuickAction icon={Hammer} label="Build All" disabled={!connected}
              onClick={() => act(() => engineApi.buildAll(), "Build")} />
            <QuickAction icon={Bug} label="Run Doctor" disabled={!connected}
              onClick={() => act(() => engineApi.doctor(), "Doctor")} />

            <p className="text-[10px] text-[rgb(var(--text-muted))] uppercase tracking-wider mt-3 mb-1">Database</p>
            <QuickAction icon={RefreshCcw} label="Run Migrations" disabled={!connected}
              onClick={() => act(() => engineApi.updateDatabase(undefined, true), "Migrations")} />
            <QuickAction icon={Sprout} label="Seed Database" variant="success" disabled={!connected}
              onClick={() => act(() => engineApi.seed(), "Seeding")} />

            <p className="text-[10px] text-[rgb(var(--text-muted))] uppercase tracking-wider mt-3 mb-1">Quality</p>
            <QuickAction icon={ShieldCheck} label="Run Check" variant="warning" disabled={!connected}
              onClick={() => act(() => engineApi.check(), "Quality check")} />
            <QuickAction icon={Paintbrush} label="Lint & Fix" disabled={!connected}
              onClick={() => act(() => engineApi.lint({ fix: true }), "Lint")} />
            <QuickAction icon={FileCode} label="Format Code" disabled={!connected}
              onClick={() => act(() => engineApi.format(), "Format")} />
            <QuickAction icon={Search} label="Audit Dependencies" disabled={!connected}
              onClick={() => act(() => engineApi.audit(), "Audit")} />
            <QuickAction icon={TrendingUp} label="Analyze Bundle" disabled={!connected}
              onClick={() => act(() => engineApi.analyze(), "Analyze")} />
            <QuickAction icon={Trash2} label="Clean Build Caches" variant="danger" disabled={!connected}
              onClick={() => act(() => engineApi.clean(), "Clean")} />
          </div>
        </motion.div>

        {/* Recent Activity */}
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.5, duration: 0.4 }} className="glass-card p-5 flex flex-col h-[380px]">
          <div className="flex items-center gap-2 mb-3 shrink-0">
            <Activity className="w-4 h-4 text-blue-400" />
            <h3 className="text-sm font-semibold text-[rgb(var(--text-primary))]">Recent Activity</h3>
          </div>
          <div className="flex-1 overflow-y-auto pr-2">
            {activity.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-8 text-[rgb(var(--text-muted))]">
                <Timer className="w-8 h-8 mb-2 opacity-30" />
                <p className="text-xs">{connected ? "No activity yet" : "Engine not connected"}</p>
                <p className="text-[10px] mt-1">{connected ? "Run a command to see it here" : "Start the engine to track activity"}</p>
              </div>
            ) : activity.map((item, i) => (
              <ActivityItemRow key={item.id ?? i} title={item.title}
                time={item.created_at ?? item.createdAt ?? "just now"} status={item.status} />
            ))}
          </div>
        </motion.div>

        {/* Health Breakdown */}
        <HealthBreakdown healthData={healthData} connected={connected} delay={0.55} />

        {/* Modules Panel */}
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.6, duration: 0.4 }} className="glass-card p-5 flex flex-col h-[380px]">
          <div className="flex items-center justify-between mb-3 shrink-0">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-violet-500 to-violet-600 flex items-center justify-center">
                <Layers className="w-4 h-4 text-white" />
              </div>
              <h3 className="text-sm font-semibold text-[rgb(var(--text-primary))]">Modules</h3>
            </div>
            <span className="text-lg font-bold text-[rgb(var(--text-primary))]">{connected ? modules.length : "—"}</span>
          </div>
          <div className="flex-1 overflow-y-auto pr-2">
            {connected ? (
              modules.length > 0 ? modules.map(mod => (
                <div key={mod.name} className="flex items-center justify-between py-2 border-b border-[rgb(var(--border-subtle))] last:border-0">
                  <div className="min-w-0">
                    <p className="text-xs text-[rgb(var(--text-primary))] font-medium">{mod.name}</p>
                    <div className="flex items-center gap-2 mt-0.5">
                      {mod.hasBackend && <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-400">Backend</span>}
                      {mod.hasFrontend && <span className="text-[10px] px-1.5 py-0.5 rounded bg-purple-500/10 text-purple-400">Frontend</span>}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-xs text-[rgb(var(--text-secondary))] font-medium">{mod.entityCount} entities</p>
                    {mod.pendingMigrations > 0 && (
                      <p className="text-[10px] text-amber-400">{mod.pendingMigrations} pending</p>
                    )}
                  </div>
                </div>
              )) : <p className="text-xs text-[rgb(var(--text-muted))] text-center py-4">No modules found</p>
            ) : <p className="text-xs text-[rgb(var(--text-muted))] text-center py-4">Connect engine to scan</p>}

            {connected && config?.databaseMode === "Multi" && config.databaseModules.length > 0 && (
              <div className="mt-3 pt-3 border-t border-[rgb(var(--border-subtle))]">
                <p className="text-[10px] text-[rgb(var(--text-muted))] uppercase tracking-wider mb-2">Database Providers</p>
                {config.databaseModules.map(m => (
                  <div key={m.name} className="flex items-center justify-between py-1 text-xs">
                    <span className="text-[rgb(var(--text-secondary))]">{m.name}</span>
                    <span className="text-cyan-400 font-mono text-[10px]">{m.provider}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </motion.div>
      </div>

      {/* Running Commands Mini-Terminals */}
      {connected && running.length > 0 && (
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.65, duration: 0.4 }}>
          <div className="flex items-center gap-2 mb-3">
            <Terminal className="w-4 h-4 text-green-400" />
            <h3 className="text-sm font-semibold text-[rgb(var(--text-primary))]">Running Commands</h3>
            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-green-500/10 text-green-400">{running.length}</span>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {running.map(cmd => (
              <MiniTerminal key={cmd.id} cmd={cmd} socket={socket} />
            ))}
          </div>
        </motion.div>
      )}
    </div>
  );
}
