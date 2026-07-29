"use client";

import { motion } from "framer-motion";
import {
  Container, ArrowUp, ArrowDown, Hammer, ScrollText, Activity, Trash2, RefreshCcw, WifiOff,
  Play, Layers, Eye,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { engineApi, getEnginePort, type ScripeConfig } from "@/lib/engine-client";
import { useEngine } from "@/hooks/use-engine";
import { useRunCommand } from "@/hooks/use-run-command";
import { ConfirmationDialog } from "@/components/confirmation-dialog";
import { toast } from "sonner";
import { useEffect, useState } from "react";

const COMPOSE_PROFILES = [
  { id: "default", label: "Default", flag: undefined, desc: "Standard compose file" },
  { id: "monolith", label: "Monolith", flag: "--monolith", desc: "Monolithic deployment" },
  { id: "observability", label: "Observability", flag: "--observability", desc: "Jaeger + OpenTelemetry" },
  { id: "monitoring", label: "Monitoring", flag: "--monitoring", desc: "Prometheus + Grafana" },
  { id: "all", label: "All Profiles", flag: "--all", desc: "Merge all compose files" },
] as const;

function ActionCard({ icon: Icon, title, description, accent, delay = 0, onClick, disabled }: {
  icon: any; title: string; description: string; accent: string; delay?: number; onClick: () => void; disabled?: boolean;
}) {
  return (
    <motion.button initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
      transition={{ delay, duration: 0.4 }} whileHover={{ y: -2, scale: 1.01 }}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "glass-card p-5 text-left w-full flex items-start gap-4 hover:border-[rgb(var(--accent-primary))] transition-all",
        disabled && "opacity-50 cursor-not-allowed"
      )}>
      <div className={cn("w-10 h-10 rounded-xl flex items-center justify-center shrink-0", accent)}>
        <Icon className="w-5 h-5 text-white" />
      </div>
      <div>
        <h3 className="text-sm font-semibold text-[rgb(var(--text-primary))]">{title}</h3>
        <p className="text-xs text-[rgb(var(--text-muted))] mt-0.5">{description}</p>
      </div>
    </motion.button>
  );
}

export default function DockerPage() {
  const { connected, enginePort } = useEngine({ pollInterval: 10_000 });
  const { run: runCmd } = useRunCommand();
  const [config, setConfig] = useState<ScripeConfig | null>(null);
  const [showDestroyVolumes, setShowDestroyVolumes] = useState(false);

  // Compose profile
  const [profile, setProfile] = useState("default");

  // Service filtering
  const [serviceInput, setServiceInput] = useState("");

  // Log options
  const [logService, setLogService] = useState("");
  const [logFollow, setLogFollow] = useState(false);
  const [logTail, setLogTail] = useState("100");

  useEffect(() => {
    if (!connected) return;
    engineApi.getConfig().then(setConfig).catch(() => {});
  }, [connected]);

  const getProfileFlags = (): string[] => {
    const p = COMPOSE_PROFILES.find(cp => cp.id === profile);
    return p?.flag ? [p.flag] : [];
  };

  const getServices = (): string[] => {
    if (!serviceInput.trim()) return [];
    return serviceInput.split(",").map(s => s.trim()).filter(Boolean);
  };

  const run = (action: string, services?: string[], flags?: string[]) => {
    if (!connected) { toast.error("Engine not connected"); return; }
    runCmd(() => engineApi.dockerAction(action, services, flags), `Docker ${action}`);
  };

  return (
    <div className="page-container">
      {/* Header */}
      <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-sky-500 to-sky-600 flex items-center justify-center">
          <Container className="w-5 h-5 text-white" />
        </div>
        <div>
          <h1 className="text-2xl font-bold text-[rgb(var(--text-primary))]">Docker</h1>
          <p className="text-sm text-[rgb(var(--text-secondary))]">Container orchestration &amp; service management</p>
        </div>
      </motion.div>

      {!connected && (
        <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}
          className="flex items-center gap-3 px-4 py-3 rounded-xl bg-amber-500/10 border border-amber-500/20">
          <WifiOff className="w-4 h-4 text-amber-400" />
          <p className="text-sm text-amber-300">Start the engine on port {enginePort} to manage Docker services.</p>
        </motion.div>
      )}

      {/* Config Info */}
      {connected && config && (
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 }}
          className="glass-card p-4 flex items-center gap-4 text-xs text-[rgb(var(--text-muted))]">
          <span>DB: <strong className="text-[rgb(var(--text-secondary))]">{config.databaseProvider ?? "?"}</strong></span>
          <span>Mode: <strong className="text-[rgb(var(--text-secondary))]">{config.databaseMode ?? "?"}</strong></span>
          {config.backgroundJobsProvider && <span>Jobs: <strong className="text-[rgb(var(--text-secondary))]">{config.backgroundJobsProvider}</strong></span>}
          {config.cacheMode && <span>Cache: <strong className="text-[rgb(var(--text-secondary))]">{config.cacheMode}</strong></span>}
        </motion.div>
      )}

      {/* Compose Profile & Service Filter */}
      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.08 }}
        className="glass-card p-4 space-y-3">
        <div className="flex items-center gap-2 mb-1">
          <Layers className="w-4 h-4 text-sky-400" />
          <h3 className="text-sm font-semibold text-[rgb(var(--text-primary))]">Compose Profile & Services</h3>
        </div>
        {/* Profile selector */}
        <div className="flex flex-wrap gap-2">
          {COMPOSE_PROFILES.map(cp => (
            <button key={cp.id} onClick={() => setProfile(cp.id)}
              className={cn(
                "px-3 py-1.5 rounded-lg text-xs font-medium transition-all border",
                profile === cp.id
                  ? "bg-sky-500/20 text-sky-400 border-sky-500/30"
                  : "text-[rgb(var(--text-muted))] border-[rgb(var(--border-subtle))] hover:bg-[rgb(var(--surface-hover))]"
              )}
              title={cp.desc}
            >
              {cp.label}
            </button>
          ))}
        </div>
        {/* Service filter */}
        <div>
          <label className="text-xs text-[rgb(var(--text-muted))] mb-1 block">Service Filter (comma-separated, optional)</label>
          <input
            type="text"
            value={serviceInput}
            onChange={e => setServiceInput(e.target.value)}
            placeholder="e.g. redis, rabbitmq, gateway"
            className="w-full px-3 py-2 rounded-lg bg-[rgb(var(--bg-base))] border border-[rgb(var(--border-subtle))] text-sm text-[rgb(var(--text-primary))] placeholder:text-[rgb(var(--text-muted))] outline-none focus:ring-1 focus:ring-sky-500/50 transition-all"
          />
        </div>
      </motion.div>

      {/* Actions Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <ActionCard icon={ArrowUp} title="Start Services" description={`docker compose up -d${profile !== "default" ? ` (${profile})` : ""}`} accent="bg-gradient-to-br from-green-500 to-green-600" delay={0.05}
          onClick={() => run("up", getServices().length ? getServices() : undefined, getProfileFlags())} disabled={!connected} />
        <ActionCard icon={ArrowDown} title="Stop Services" description="docker compose down" accent="bg-gradient-to-br from-red-500 to-red-600" delay={0.1}
          onClick={() => run("down")} disabled={!connected} />
        <ActionCard icon={Trash2} title="Stop + Remove Volumes" description="docker compose down -v" accent="bg-gradient-to-br from-rose-600 to-rose-700" delay={0.15}
          onClick={() => setShowDestroyVolumes(true)} disabled={!connected} />
        <ActionCard icon={Hammer} title="Build Images" description="docker compose build" accent="bg-gradient-to-br from-blue-500 to-blue-600" delay={0.2}
          onClick={() => run("build", getServices().length ? getServices() : undefined, getProfileFlags())} disabled={!connected} />
        <ActionCard icon={RefreshCcw} title="Rebuild (No Cache)" description="docker compose build --no-cache" accent="bg-gradient-to-br from-amber-500 to-amber-600" delay={0.25}
          onClick={() => run("build", getServices().length ? getServices() : undefined, [...getProfileFlags(), "--no-cache"])} disabled={!connected} />
        <ActionCard icon={Activity} title="Container Status" description="docker compose ps" accent="bg-gradient-to-br from-cyan-500 to-cyan-600" delay={0.35}
          onClick={() => run("status")} disabled={!connected} />
      </div>

      {/* Log Viewer Controls */}
      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.4 }}
        className="glass-card p-4 space-y-3">
        <div className="flex items-center gap-2">
          <ScrollText className="w-4 h-4 text-purple-400" />
          <h3 className="text-sm font-semibold text-[rgb(var(--text-primary))]">Container Logs</h3>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="text-xs text-[rgb(var(--text-muted))] mb-1 block">Service (optional)</label>
            <input
              type="text"
              value={logService}
              onChange={e => setLogService(e.target.value)}
              placeholder="e.g. gateway, redis"
              className="w-full px-3 py-2 rounded-lg bg-[rgb(var(--bg-base))] border border-[rgb(var(--border-subtle))] text-sm text-[rgb(var(--text-primary))] placeholder:text-[rgb(var(--text-muted))] outline-none focus:ring-1 focus:ring-purple-500/50"
            />
          </div>
          <div>
            <label className="text-xs text-[rgb(var(--text-muted))] mb-1 block">Tail Lines</label>
            <input
              type="number"
              value={logTail}
              onChange={e => setLogTail(e.target.value)}
              min={10}
              max={5000}
              className="w-full px-3 py-2 rounded-lg bg-[rgb(var(--bg-base))] border border-[rgb(var(--border-subtle))] text-sm text-[rgb(var(--text-primary))] outline-none focus:ring-1 focus:ring-purple-500/50"
            />
          </div>
          <div className="flex items-end gap-2">
            <label className={cn(
              "flex items-center gap-2 px-3 py-2 rounded-lg cursor-pointer border text-xs font-medium transition-all select-none h-[38px]",
              logFollow
                ? "bg-purple-500/20 text-purple-400 border-purple-500/30"
                : "text-[rgb(var(--text-muted))] border-[rgb(var(--border-subtle))] hover:bg-[rgb(var(--surface-hover))]"
            )}>
              <input type="checkbox" className="sr-only" checked={logFollow} onChange={e => setLogFollow(e.target.checked)} />
              <Eye className="w-3.5 h-3.5" />
              Follow
            </label>
          </div>
        </div>
        <button
          onClick={() => {
            if (!connected) { toast.error("Engine not connected"); return; }
            const services = logService.trim() ? [logService.trim()] : undefined;
            const flags = [];
            if (logFollow) flags.push("-f");
            if (logTail) flags.push("--tail", logTail);
            run("logs", services, flags.length > 0 ? flags : undefined);
          }}
          disabled={!connected}
          className="w-full py-2 px-4 rounded-xl bg-gradient-to-r from-purple-500 to-violet-500 text-white text-sm font-semibold hover:from-purple-600 hover:to-violet-600 disabled:opacity-50 transition-all flex items-center justify-center gap-2"
        >
          <ScrollText className="w-4 h-4" />
          View Logs
        </button>
      </motion.div>

      {/* Destroy Volumes Confirmation (Critical tier) */}
      <ConfirmationDialog
        open={showDestroyVolumes}
        onClose={() => setShowDestroyVolumes(false)}
        onConfirm={() => {
          run("down", undefined, ["-v"]);
          setShowDestroyVolumes(false);
        }}
        severity="critical"
        title="Stop Containers & Remove Volumes"
        description={<>You are about to <strong className="text-red-400">stop all Docker containers</strong> and <strong className="text-red-400">permanently delete all volumes</strong>.</>}
        consequences={[
          "Stop all running Docker containers",
          "Permanently delete all Docker volumes",
          "Destroy all persisted database data in containers",
          "Destroy all cached data (Redis, RabbitMQ, etc.)",
          "You will need to re-seed databases after restart",
        ]}
        confirmText="DESTROY"
        confirmLabel="Stop & Destroy Volumes"
      />
    </div>
  );
}
