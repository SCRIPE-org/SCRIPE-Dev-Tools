"use client";

import { useCallback, useEffect, useState } from "react";
import { motion } from "framer-motion";
import {
  Activity, Filter, Pause, Play, Trash2, CheckCircle2, XCircle, AlertTriangle, Zap, WifiOff, RefreshCcw,
  Gauge, BarChart3, HardDrive, Flame,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { engineApi, getEnginePort, type ActivityItem, type HealthScore } from "@/lib/engine-client";
import { useEngine } from "@/hooks/use-engine";
import { useRunCommand } from "@/hooks/use-run-command";
import { toast } from "sonner";

type StatusFilter = "all" | "success" | "failed" | "warning" | "info";

export default function MonitoringPage() {
  const { connected, onActivity, enginePort } = useEngine({ enableSocket: true, pollInterval: 10_000 });
  const { run } = useRunCommand();
  const [activity, setActivity] = useState<ActivityItem[]>([]);
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [paused, setPaused] = useState(false);
  const [healthScore, setHealthScore] = useState<HealthScore | null>(null);
  const [healthHistory, setHealthHistory] = useState<{ score: number; created_at?: string }[]>([]);
  const [cacheStats, setCacheStats] = useState<Record<string, unknown> | null>(null);

  const fetchExtras = useCallback(() => {
    if (!connected) return;
    Promise.allSettled([
      engineApi.getHealthScore(),
      engineApi.getCacheStats(),
    ])
      .then(([hs, cs]) => {
        if (hs.status === "fulfilled") setHealthScore(hs.value as HealthScore);
        if (cs.status === "fulfilled") setCacheStats(cs.value as Record<string, unknown>);
      })
      .catch(() => {});
  }, [connected]);

  useEffect(() => {
    if (!connected) return;
    let ignore = false;

    const loadActivity = () => {
      if (paused) return;
      engineApi
        .getActivity(100)
        .then((data) => {
          if (!ignore) setActivity(data);
        })
        .catch(() => {});
    };

    loadActivity();
    fetchExtras();

    const id = setInterval(loadActivity, 5_000);
    const id2 = setInterval(fetchExtras, 15_000);

    return () => {
      ignore = true;
      clearInterval(id);
      clearInterval(id2);
    };
  }, [connected, fetchExtras, paused]);

  // Subscribe to WebSocket for instant updates
  useEffect(() => {
    if (paused) return;
    const unsubscribe = onActivity((item) => {
      setActivity(prev => [item, ...prev].slice(0, 200));
    });
    return unsubscribe;
  }, [onActivity, paused]);

  const clearActivity = () => {
    setActivity([]);
    toast.success("Activity log cleared");
  };

  const filtered = filter === "all" ? activity : activity.filter(a => a.status === filter);

  const statusIcons: Record<string, React.ReactNode> = {
    success: <CheckCircle2 className="w-4 h-4 text-green-400" />,
    failed: <XCircle className="w-4 h-4 text-red-400" />,
    warning: <AlertTriangle className="w-4 h-4 text-amber-400" />,
    info: <Zap className="w-4 h-4 text-blue-400" />,
  };

  const filterButtons: { value: StatusFilter; label: string; color: string }[] = [
    { value: "all", label: "All", color: "text-[rgb(var(--text-primary))]" },
    { value: "success", label: "Success", color: "text-green-400" },
    { value: "failed", label: "Failed", color: "text-red-400" },
    { value: "warning", label: "Warning", color: "text-amber-400" },
    { value: "info", label: "Info", color: "text-blue-400" },
  ];

  // Health score breakdown
  const healthDetails = healthScore?.details ?? {};
  const healthCategories = Object.entries(healthDetails).sort((a, b) => a[0].localeCompare(b[0]));
  const getBarColor = (score: number) =>
    score >= 80 ? "bg-green-500" : score >= 50 ? "bg-amber-500" : "bg-red-500";

  return (
    <div className="page-container">
      {/* Header */}
      <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-rose-500 to-rose-600 flex items-center justify-center">
            <Activity className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-[rgb(var(--text-primary))]">Monitoring</h1>
            <p className="text-sm text-[rgb(var(--text-secondary))]">Health, cache, activity & operations</p>
          </div>
        </div>
        <div className="flex items-center gap-2 text-xs text-[rgb(var(--text-muted))]">
          {connected && !paused && <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse" /> Live</span>}
          {paused && <span className="text-amber-400">Paused</span>}
        </div>
      </motion.div>

      {!connected && (
        <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}
          className="flex items-center gap-3 px-4 py-3 rounded-xl bg-amber-500/10 border border-amber-500/20">
          <WifiOff className="w-4 h-4 text-amber-400" />
          <p className="text-sm text-amber-300">Connect the engine on port {enginePort} to monitor activity.</p>
        </motion.div>
      )}

      {/* ── Health Score & Cache Stats ── */}
      {connected && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Health Score Gauge */}
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 }}
            className="glass-card p-5 flex items-center gap-5">
            <div className="relative w-20 h-20 shrink-0">
              <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90">
                <circle cx="50" cy="50" r="40" fill="none" stroke="rgb(var(--border-subtle))" strokeWidth="8" />
                {healthScore && (
                  <motion.circle cx="50" cy="50" r="40" fill="none"
                    stroke={healthScore.score >= 80 ? "rgb(var(--accent-green))" : healthScore.score >= 50 ? "rgb(var(--accent-amber))" : "rgb(var(--accent-red))"}
                    strokeWidth="8" strokeLinecap="round"
                    strokeDasharray={2 * Math.PI * 40}
                    initial={{ strokeDashoffset: 2 * Math.PI * 40 }}
                    animate={{ strokeDashoffset: 2 * Math.PI * 40 - (healthScore.score / 100) * 2 * Math.PI * 40 }}
                    transition={{ duration: 1.2, ease: "easeOut" }}
                  />
                )}
              </svg>
              <div className="absolute inset-0 flex items-center justify-center">
                <span className="text-xl font-bold text-[rgb(var(--text-primary))]">{healthScore?.score ?? "—"}</span>
              </div>
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[rgb(var(--text-primary))] flex items-center gap-2">
                <Gauge className="w-4 h-4 text-emerald-400" /> Health Score
              </h3>
              <p className="text-xs text-[rgb(var(--text-muted))] mt-1">Overall platform health</p>
              {healthScore?.externalServices && (
                <div className="flex items-center gap-2 mt-2">
                  {(["backend", "frontend", "docker"] as const).map(svc => (
                    <span key={svc} className={cn("text-[10px] px-1.5 py-0.5 rounded",
                      healthScore.externalServices?.[svc] ? "bg-green-500/10 text-green-400" : "bg-red-500/10 text-red-400"
                    )}>{svc}</span>
                  ))}
                </div>
              )}
            </div>
          </motion.div>

          {/* Health Breakdown */}
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.08 }}
            className="glass-card p-5">
            <h3 className="text-sm font-semibold text-[rgb(var(--text-primary))] flex items-center gap-2 mb-3">
              <BarChart3 className="w-4 h-4 text-violet-400" /> Breakdown
            </h3>
            {healthCategories.length === 0 ? (
              <p className="text-xs text-[rgb(var(--text-muted))]">No breakdown data</p>
            ) : (
              <div className="space-y-2">
                {healthCategories.map(([key, value]) => (
                  <div key={key}>
                    <div className="flex items-center justify-between mb-0.5">
                      <span className="text-[11px] text-[rgb(var(--text-secondary))] capitalize">{key.replace(/_/g, " ")}</span>
                      <span className={cn("text-[11px] font-bold", value >= 80 ? "text-green-400" : value >= 50 ? "text-amber-400" : "text-red-400")}>{value}%</span>
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-[rgb(var(--bg-inset))]">
                      <motion.div className={cn("h-full rounded-full", getBarColor(value))}
                        initial={{ width: 0 }} animate={{ width: `${value}%` }}
                        transition={{ duration: 0.8, ease: "easeOut" }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </motion.div>

          {/* Cache Stats */}
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}
            className="glass-card p-5">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold text-[rgb(var(--text-primary))] flex items-center gap-2">
                <HardDrive className="w-4 h-4 text-cyan-400" /> Cache
              </h3>
              <button onClick={() => {
                run(() => engineApi.flushCache({ all: true }), "Flush Cache");
                setTimeout(fetchExtras, 2000);
              }}
                className="flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-medium text-red-400 border border-red-500/20 hover:bg-red-500/10 transition-all">
                <Flame className="w-3 h-3" /> Flush All
              </button>
            </div>
            {cacheStats ? (
              <div className="space-y-2">
                {Object.entries(cacheStats).map(([key, value]) => (
                  <div key={key} className="flex items-center justify-between py-1 border-b border-[rgb(var(--border-subtle))] last:border-0">
                    <span className="text-[11px] text-[rgb(var(--text-secondary))] capitalize">{key.replace(/_/g, " ")}</span>
                    <span className="text-[11px] font-mono text-cyan-400">{String(value)}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[rgb(var(--text-muted))]">No cache data available</p>
            )}
          </motion.div>

          {/* Health History */}
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 }}
            className="glass-card p-5">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold text-[rgb(var(--text-primary))] flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-violet-400" /> Health Trend (24h)
              </h3>
              <button onClick={async () => {
                try {
                  const history = await engineApi.getHealthHistory(24);
                  const points = (history as { score: number; created_at?: string }[]) ?? [];
                  if (points.length === 0) { toast.info("No health history yet"); return; }
                  setHealthHistory(points);
                  toast.success(`${points.length} health snapshots loaded (last 24h)`);
                } catch { toast.error("Failed to load health history"); }
              }}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[10px] font-medium bg-violet-500/10 text-violet-400 border border-violet-500/20 hover:bg-violet-500/20 transition-all cursor-pointer">
                <BarChart3 className="w-3 h-3" /> Load History
              </button>
            </div>
            {healthHistory.length > 0 ? (
              <div className="flex items-end gap-1 h-14 pt-2">
                {healthHistory.slice(-24).map((pt, idx) => {
                  const s = Math.max(10, Math.min(100, Number(pt.score) || 0));
                  return (
                    <div
                      key={idx}
                      title={`Score: ${pt.score}% (${pt.created_at ?? ""})`}
                      style={{ height: `${s}%` }}
                      className={cn(
                        "flex-1 rounded-t transition-all",
                        s >= 80 ? "bg-emerald-500/80" : s >= 50 ? "bg-amber-500/80" : "bg-red-500/80"
                      )}
                    />
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-[rgb(var(--text-muted))]">Click &ldquo;Load History&rdquo; to view 24h health sparkline</p>
            )}
          </motion.div>
        </div>
      )}

      {/* Toolbar: Filter + Pause + Clear */}
      <div className="flex items-center gap-2 flex-wrap">
        {filterButtons.map(btn => (
          <button key={btn.value} onClick={() => setFilter(btn.value)}
            className={cn(
              "flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all border",
              filter === btn.value
                ? `${btn.color} bg-[rgb(var(--surface-elevated))] border-[rgb(var(--border-subtle))]`
                : "text-[rgb(var(--text-muted))] border-transparent hover:bg-[rgb(var(--surface-elevated))]"
            )}>
            {btn.value === "all" ? <Filter className="w-3 h-3" /> : statusIcons[btn.value]}
            {btn.label}
            {btn.value !== "all" && (
              <span className="ml-1 text-[10px] opacity-60">
                ({activity.filter(a => a.status === btn.value).length})
              </span>
            )}
          </button>
        ))}

        <div className="flex-1" />

        <button onClick={() => setPaused(!paused)}
          className={cn(
            "flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all border border-[rgb(var(--border-subtle))]",
            paused ? "text-green-400 bg-green-500/10" : "text-amber-400 hover:bg-amber-500/10"
          )}>
          {paused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
          {paused ? "Resume" : "Pause"}
        </button>

        <button onClick={clearActivity}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-red-400 hover:bg-red-500/10 transition-all border border-[rgb(var(--border-subtle))]">
          <Trash2 className="w-3 h-3" /> Clear
        </button>
      </div>

      {/* Ops Actions */}
      {connected && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            { label: "Health Check", desc: "scripe health", color: "from-emerald-500 to-teal-500", action: () => run(() => engineApi.healthCheck({}), "Health Check") },
            { label: "Readiness Check", desc: "scripe health --ready", color: "from-green-500 to-emerald-500", action: () => run(() => engineApi.healthCheck({ ready: true }), "Readiness Check") },
            { label: "System Doctor", desc: "scripe doctor --full", color: "from-indigo-500 to-violet-500", action: () => run(() => engineApi.doctor(), "System Doctor") },
            { label: "Doctor + Auto-Heal", desc: "scripe doctor --fix", color: "from-emerald-500 to-cyan-500", action: () => run(() => engineApi.executeCommand("scripe", ["doctor", "--fix"]), "Doctor + Auto-Heal") },
            { label: "Arch Check + Auto-Fix", desc: "scripe arch-check --fix", color: "from-amber-500 to-orange-500", action: () => run(() => engineApi.executeCommand("scripe", ["arch-check", "--fix"]), "Architecture Auto-Fix") },
            { label: "Docs Sync", desc: "scripe docs sync", color: "from-violet-500 to-fuchsia-500", action: () => run(() => engineApi.docsSync({}), "Docs Sync") },
            { label: "Undo Last Scaffold", desc: "scripe undo --confirm", color: "from-rose-500 to-amber-500", action: () => run(() => engineApi.executeCommand("scripe", ["undo", "--confirm"]), "Undo Last Scaffold") },
            { label: "Backend Logs", desc: "scripe logs backend", color: "from-blue-500 to-cyan-500", action: () => run(() => engineApi.viewLogs({ target: "backend" }), "Backend Logs") },
            { label: "Docker Logs", desc: "scripe logs docker", color: "from-violet-500 to-purple-500", action: () => run(() => engineApi.viewLogs({ target: "docker" }), "Docker Logs") },
            { label: "Error Logs", desc: "scripe logs backend --level Error", color: "from-red-500 to-rose-500", action: () => run(() => engineApi.viewLogs({ target: "backend", level: "Error" }), "Error Logs") },
            { label: "Recent Logs (1h)", desc: "scripe logs docker --since 1h", color: "from-amber-500 to-orange-500", action: () => run(() => engineApi.viewLogs({ target: "docker", since: "1h" }), "Recent Docker Logs") },
            { label: "Health Watch", desc: "scripe health --watch", color: "from-sky-500 to-blue-500", action: () => run(() => engineApi.healthCheck({ watch: true }), "Health Watch") },
            { label: "Storybook", desc: "scripe storybook", color: "from-pink-500 to-rose-500", action: () => run(() => engineApi.storybook({}), "Storybook") },
          ].map((item) => (
            <button key={item.label} onClick={item.action}
              className="flex flex-col p-3.5 rounded-xl border border-[rgb(var(--border-subtle))] bg-[rgb(var(--bg-surface))] hover:border-[rgb(var(--border-default))] hover:bg-[rgb(var(--bg-surface-hover))] transition-all text-left">
              <div className={`w-2 h-2 rounded-full bg-gradient-to-r ${item.color} mb-2`} />
              <div className="text-xs font-semibold text-[rgb(var(--text-primary))]">{item.label}</div>
              <div className="text-[10px] text-[rgb(var(--text-muted))] mt-0.5">{item.desc}</div>
            </button>
          ))}
        </div>
      )}

      {/* Activity List */}
      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}
        className="glass-card divide-y divide-[rgb(var(--border-subtle))]">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-[rgb(var(--text-muted))]">
            <Activity className="w-10 h-10 mb-3 opacity-20" />
            <p className="text-sm">{filter !== "all" ? `No ${filter} activities` : "No activity recorded yet"}</p>
            <p className="text-xs mt-1">Run commands from Dashboard, Terminal, or DevServer to see activity here</p>
          </div>
        ) : (
          filtered.map((item, i) => (
            <div key={item.id ?? i} className="flex items-start gap-3 px-5 py-3.5 hover:bg-[rgb(var(--surface-hover))] transition-colors">
              <div className="mt-0.5">{statusIcons[item.status] ?? statusIcons.info}</div>
              <div className="flex-1 min-w-0">
                <p className="text-sm text-[rgb(var(--text-primary))] font-medium">{item.title}</p>
                {item.detail && <p className="text-xs text-[rgb(var(--text-muted))] mt-0.5">{item.detail}</p>}
              </div>
              <span className="text-[10px] text-[rgb(var(--text-muted))] shrink-0">
                {item.created_at ?? item.createdAt ?? "just now"}
              </span>
            </div>
          ))
        )}
      </motion.div>
    </div>
  );
}
