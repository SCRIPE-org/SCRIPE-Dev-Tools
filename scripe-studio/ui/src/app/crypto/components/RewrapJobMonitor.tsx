"use client";

import { RefreshCw, Play, Database, Zap, Cpu } from "lucide-react";

interface RewrapJobMonitorProps {
  totalRecords?: number;
  rewrappedRecords?: number;
  activeBatchSize?: number;
  onStartRewrap?: () => void;
  isRunning?: boolean;
}

export function RewrapJobMonitor({
  totalRecords = 0,
  rewrappedRecords = 0,
  activeBatchSize = 500,
  onStartRewrap,
  isRunning = false,
}: RewrapJobMonitorProps) {
  const hasRecords = totalRecords > 0;
  const percent = hasRecords ? Math.min(Math.round((rewrappedRecords / totalRecords) * 100), 100) : 0;
  const isIdle = !hasRecords && !isRunning;

  return (
    <div className="glass-card p-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5">
        <div className="flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center text-white shrink-0 shadow-sm">
            <RefreshCw className={`h-5 w-5 ${isRunning ? "animate-spin" : ""}`} />
          </div>
          <div>
            <h2 className="text-base font-semibold text-[rgb(var(--text-primary))]">
              Live DB Rewrap Migration Engine
            </h2>
            <p className="text-xs text-[rgb(var(--text-muted))] mt-0.5">
              Re-encrypts historical records under active keys using cursor batching and zero table locks.
            </p>
          </div>
        </div>
        <button
          onClick={onStartRewrap}
          disabled={isRunning}
          className="inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 text-white font-medium text-xs hover:from-emerald-600 hover:to-teal-700 shadow-sm transition-all disabled:opacity-50"
        >
          {isRunning ? (
            <>
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              Running CLI Rewrap...
            </>
          ) : (
            <>
              <Play className="h-3.5 w-3.5" />
              Run DB Rewrap Migration
            </>
          )}
        </button>
      </div>

      <div className="space-y-4">
        <div className="flex items-center justify-between text-xs">
          <span className="text-[rgb(var(--text-muted))] font-medium flex items-center gap-2">
            <Database className="h-3.5 w-3.5 text-cyan-400" />
            Migration Progress
          </span>
          <span className="font-semibold text-[rgb(var(--text-primary))] font-mono">
            {hasRecords
              ? `${rewrappedRecords.toLocaleString()} / ${totalRecords.toLocaleString()} (${percent}%)`
              : "0 / 0 records (Idle — No active migration)"}
          </span>
        </div>

        <div className="h-2 w-full rounded-full bg-[rgb(var(--bg-inset))] overflow-hidden border border-[rgb(var(--border-subtle))]">
          <div
            className="h-full bg-gradient-to-r from-emerald-500 via-teal-500 to-cyan-500 rounded-full transition-all duration-500 shadow-sm"
            style={{ width: `${percent}%` }}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-[rgb(var(--border-subtle))]/60 text-xs">
          <div className="p-3 rounded-xl bg-[rgb(var(--bg-inset))] border border-[rgb(var(--border-subtle))] flex flex-col gap-1">
            <span className="text-[10px] uppercase font-semibold text-[rgb(var(--text-muted))] tracking-wider">Cursor Batch Size</span>
            <span className="font-mono font-semibold text-[rgb(var(--text-primary))]">{activeBatchSize} records / loop</span>
          </div>
          <div className="p-3 rounded-xl bg-[rgb(var(--bg-inset))] border border-[rgb(var(--border-subtle))] flex flex-col gap-1">
            <span className="text-[10px] uppercase font-semibold text-[rgb(var(--text-muted))] tracking-wider">Concurrency Policy</span>
            <span className="font-semibold text-emerald-400 flex items-center gap-1.5">
              <Zap className="h-3.5 w-3.5" />
              Zero Table Locks
            </span>
          </div>
          <div className="p-3 rounded-xl bg-[rgb(var(--bg-inset))] border border-[rgb(var(--border-subtle))] flex flex-col gap-1">
            <span className="text-[10px] uppercase font-semibold text-[rgb(var(--text-muted))] tracking-wider">Execution Model</span>
            <span className="font-semibold text-[rgb(var(--text-primary))] flex items-center gap-1.5">
              <Cpu className="h-3.5 w-3.5 text-violet-400" />
              IAutoRegisteredJob Worker
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
