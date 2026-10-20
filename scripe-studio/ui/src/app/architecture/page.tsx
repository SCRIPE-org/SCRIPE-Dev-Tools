"use client";

import { useState, useMemo, useEffect, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Building2, Download, FileText, ChevronDown, ChevronRight, Filter,
  AlertTriangle, CheckCircle2, Info, Search, RefreshCw, Layers, BarChart3,
  ArrowUpRight, ArrowDownRight, Minus, XCircle, Shield, Code2, Eye, EyeOff, Wand2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  engineApi,
  type ArchCheckReport, type ArchViolation, type ArchModuleScore, type ArchHistoryResponse,
} from "@/lib/engine-client";
import { useEngine } from "@/hooks/use-engine";
import { toast } from "sonner";

// ── Helpers ────────────────────────────────────────────

function scoreColor(score: number) {
  if (score >= 80) return "text-emerald-400";
  if (score >= 60) return "text-amber-400";
  return "text-red-400";
}
function scoreBg(score: number) {
  if (score >= 80) return "bg-emerald-500";
  if (score >= 60) return "bg-amber-500";
  return "bg-red-500";
}
function scoreBgSoft(score: number) {
  if (score >= 80) return "bg-emerald-500/10 border-emerald-500/20";
  if (score >= 60) return "bg-amber-500/10 border-amber-500/20";
  return "bg-red-500/10 border-red-500/20";
}
function scoreLabel(score: number) {
  if (score >= 90) return "Excellent";
  if (score >= 80) return "Good";
  if (score >= 60) return "Needs Work";
  if (score >= 40) return "Poor";
  return "Critical";
}
function severityColor(s: string) {
  return s === "critical" ? "text-red-400" : s === "warning" ? "text-amber-400" : "text-blue-400";
}
function severityBg(s: string) {
  return s === "critical" ? "bg-red-500/10 border-red-500/20 text-red-400"
    : s === "warning" ? "bg-amber-500/10 border-amber-500/20 text-amber-400"
    : "bg-blue-500/10 border-blue-500/20 text-blue-400";
}
function severityBorder(s: string) {
  return s === "critical" ? "border-l-red-500" : s === "warning" ? "border-l-amber-500" : "border-l-blue-500";
}
function severityIcon(s: string) {
  return s === "critical" ? XCircle : s === "warning" ? AlertTriangle : Info;
}

// ── Score Ring (SVG) ───────────────────────────────────

function ScoreRing({ score, size = 120, label }: { score: number; size?: number; label: string }) {
  const r = (size - 12) / 2;
  const circ = 2 * Math.PI * r;
  const offset = circ - (score / 100) * circ;
  const color = score >= 80 ? "#22c55e" : score >= 60 ? "#f59e0b" : "#ef4444";

  return (
    <div className="flex flex-col items-center gap-2">
      <div className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90">
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgb(var(--border-subtle))" strokeWidth="6" />
          <motion.circle
            cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth="6"
            strokeLinecap="round" strokeDasharray={circ}
            initial={{ strokeDashoffset: circ }}
            animate={{ strokeDashoffset: offset }}
            transition={{ duration: 1.2, ease: "easeOut" }}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-2xl font-bold" style={{ color }}>{score}</span>
          <span className="text-[10px] text-[rgb(var(--text-muted))] uppercase tracking-wider">/100</span>
        </div>
      </div>
      <span className="text-xs font-medium text-[rgb(var(--text-muted))] uppercase tracking-wider">{label}</span>
    </div>
  );
}

// ── Module Row ─────────────────────────────────────────

function ModuleRow({
  module, violations, expanded, onToggle,
}: {
  module: ArchModuleScore;
  violations: ArchViolation[];
  expanded: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="border border-[rgb(var(--border-subtle))] rounded-xl overflow-hidden">
      <button
        onClick={onToggle}
        className={cn(
          "w-full flex items-center gap-4 p-4 text-left transition-all hover:bg-[rgb(var(--bg-surface))]",
          expanded && "bg-[rgb(var(--bg-surface))]"
        )}
      >
        <div className={cn("w-1.5 h-10 rounded-full shrink-0", scoreBg(module.score))} />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-sm text-[rgb(var(--text-primary))] truncate">{module.module}</span>
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-[rgb(var(--bg-inset))] text-[rgb(var(--text-muted))] uppercase tracking-wider">{module.target}</span>
          </div>
        </div>
        <div className="flex items-center gap-4">
          <span className={cn("text-lg font-bold", scoreColor(module.score))}>{module.score}</span>
          {module.criticalCount > 0 && <span className="text-xs font-medium text-red-400">{module.criticalCount} crit</span>}
          {module.warningCount > 0 && <span className="text-xs font-medium text-amber-400">{module.warningCount} warn</span>}
          {module.infoCount > 0 && <span className="text-xs font-medium text-blue-400">{module.infoCount} info</span>}
          {expanded ? <ChevronDown className="w-4 h-4 text-[rgb(var(--text-muted))]" /> : <ChevronRight className="w-4 h-4 text-[rgb(var(--text-muted))]" />}
        </div>
      </button>
      <AnimatePresence>
        {expanded && violations.length > 0 && (
          <motion.div
            initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2 }}
            className="overflow-hidden border-t border-[rgb(var(--border-subtle))]"
          >
            <div className="p-3 space-y-2 bg-[rgb(var(--bg-inset))]">
              {violations.map((v, i) => {
                const Icon = severityIcon(v.severity);
                return (
                  <div key={i} className={cn("p-3 rounded-lg border-l-2 bg-[rgb(var(--bg-surface))]", severityBorder(v.severity))}>
                    <div className="flex items-start gap-2">
                      <Icon className={cn("w-4 h-4 mt-0.5 shrink-0", severityColor(v.severity))} />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={cn("text-[10px] font-bold px-1.5 py-0.5 rounded border", severityBg(v.severity))}>{v.severity.toUpperCase()}</span>
                          <span className="text-xs font-mono font-bold text-[rgb(var(--text-primary))]">{v.id}</span>
                          <span className="text-xs text-[rgb(var(--text-muted))]">{v.rule}</span>
                        </div>
                        <p className="text-sm text-[rgb(var(--text-secondary))] mt-1">{v.message}</p>
                        {v.file && <p className="text-xs text-[rgb(var(--text-muted))] mt-1 truncate font-mono opacity-70">{v.file}{v.line ? `:${v.line}` : ""}</p>}
                        {v.fix && <p className="text-xs text-emerald-400 mt-1">💡 {v.fix}</p>}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// ── Main Page ──────────────────────────────────────────

export default function ArchitecturePage() {
  const { connected } = useEngine();
  const [report, setReport] = useState<ArchCheckReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [fixing, setFixing] = useState(false);
  const [target, setTarget] = useState<string>("all");
  const [depth, setDepth] = useState<string>("deep");
  const [severityFilter, setSeverityFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [expandedModules, setExpandedModules] = useState<Set<string>>(new Set());
  const [showPassing, setShowPassing] = useState(false);
  const [history, setHistory] = useState<ArchHistoryResponse | null>(null);

  const fetchHistory = useCallback(async () => {
    try {
      const h = await engineApi.archCheckHistory();
      setHistory(h);
    } catch {}
  }, []);

  const runAutoFix = async () => {
    setFixing(true);
    try {
      toast.info("Running architecture auto-remediation (scripe arch-check --fix)...");
      await engineApi.executeCommand("scripe", ["arch-check", "--fix", "--target", target, "--depth", depth]);
      toast.success("Auto-remediation finished! Re-running compliance audit...");
      await runAudit();
    } catch (err: any) {
      toast.error(`Auto-fix failed: ${err.message}`);
    } finally {
      setFixing(false);
    }
  };

  const runAudit = async () => {
    setLoading(true);
    try {
      const result = await engineApi.archCheck({ target, depth });
      setReport(result);
      setExpandedModules(new Set());
      // Persist to sessionStorage
      try { sessionStorage.setItem("scripe-arch-report", JSON.stringify(result)); } catch {}
      toast.success(`Audit complete — Score: ${result.overallScore}/100 (${scoreLabel(result.overallScore)})`);
      // Refresh history after new audit
      fetchHistory();
    } catch (err: any) {
      toast.error(`Audit failed: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  // Restore from sessionStorage on mount + fetch history
  useEffect(() => {
    if (!report) {
      try {
        const saved = sessionStorage.getItem("scripe-arch-report");
        if (saved) setReport(JSON.parse(saved));
      } catch {}
    }
    fetchHistory();
  }, []);

  const exportReport = async (format: "docx" | "html") => {
    try {
      toast.info(`Generating ${format.toUpperCase()} report...`);
      const blob = await engineApi.archCheckExport({ target, depth }, format);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `scripe-arch-report.${format}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast.success(`${format.toUpperCase()} report downloaded!`);
    } catch (err: any) {
      toast.error(`Export failed: ${err.message}`);
    }
  };

  const toggleModule = (key: string) => {
    setExpandedModules(prev => {
      const next = new Set(prev);
      next.has(key) ? next.delete(key) : next.add(key);
      return next;
    });
  };

  const expandAll = () => {
    if (!report) return;
    setExpandedModules(new Set(report.modules.map(m => m.module)));
  };
  const collapseAll = () => setExpandedModules(new Set());

  // Filtered violations
  const filteredViolations = useMemo(() => {
    if (!report) return [];
    return report.violations.filter(v => {
      if (severityFilter !== "all" && v.severity !== severityFilter) return false;
      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        return v.module.toLowerCase().includes(q) || v.message.toLowerCase().includes(q) || v.rule.toLowerCase().includes(q) || (v.file?.toLowerCase().includes(q) ?? false);
      }
      return true;
    });
  }, [report, severityFilter, searchQuery]);

  // Filtered modules (respects severity filter)
  const filteredModules = useMemo(() => {
    if (!report) return [];
    let modules = report.modules;
    // Filter by severity: only show modules that have violations of the selected severity
    if (severityFilter !== "all") {
      modules = modules.filter(m => {
        const moduleViols = filteredViolations.filter(v => v.module === m.module);
        return moduleViols.length > 0;
      });
    } else {
      // "Hide Passing" = hide modules with NO critical/warning violations (only info or zero)
      if (!showPassing) modules = modules.filter(m => m.criticalCount > 0 || m.warningCount > 0);
    }
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      modules = modules.filter(m =>
        m.module.toLowerCase().includes(q) ||
        filteredViolations.some(v => v.module === m.module)
      );
    }
    return modules;
  }, [report, showPassing, searchQuery, severityFilter, filteredViolations]);

  return (
    <div className="page-container">
      {/* Header */}
      <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[rgb(var(--text-primary))] flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-violet-600/20 flex items-center justify-center">
              <Building2 className="w-5 h-5 text-violet-400" />
            </div>
            Architecture Compliance
          </h1>
          <p className="text-sm text-[rgb(var(--text-muted))] mt-1">
            Deep analysis of Clean Architecture, CQRS, DDD patterns across frontend and backend
          </p>
        </div>
        {!connected && (
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-red-500/10 border border-red-500/20">
            <div className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
            <span className="text-xs text-red-400 font-medium">Engine Disconnected</span>
          </div>
        )}
      </motion.div>

      {/* Control Bar */}
      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}
        className="flex flex-wrap items-center gap-3 p-4 rounded-2xl bg-[rgb(var(--bg-surface))] border border-[rgb(var(--border-subtle))]">
        <div className="flex items-center gap-2">
          <label className="text-xs text-[rgb(var(--text-muted))] font-medium">Target</label>
          <select value={target} onChange={e => setTarget(e.target.value)}
            className="px-3 py-1.5 rounded-lg bg-[rgb(var(--bg-inset))] border border-[rgb(var(--border-subtle))] text-sm text-[rgb(var(--text-primary))] focus:outline-none focus:border-violet-500/50">
            <option value="all">All</option>
            <option value="frontend">Frontend Only</option>
            <option value="backend">Backend Only</option>
          </select>
        </div>
        <div className="flex items-center gap-2">
          <label className="text-xs text-[rgb(var(--text-muted))] font-medium">Depth</label>
          <select value={depth} onChange={e => setDepth(e.target.value)}
            className="px-3 py-1.5 rounded-lg bg-[rgb(var(--bg-inset))] border border-[rgb(var(--border-subtle))] text-sm text-[rgb(var(--text-primary))] focus:outline-none focus:border-violet-500/50">
            <option value="quick">Quick (structure only)</option>
            <option value="standard">Standard (+imports)</option>
            <option value="deep">Deep (full validation)</option>
          </select>
        </div>

        <div className="flex items-center gap-2 ml-auto">
          {report && (
            <>
              <button onClick={() => exportReport("html")}
                className="px-3 py-1.5 rounded-lg text-xs bg-emerald-600/15 hover:bg-emerald-600/25 text-emerald-300 border border-emerald-500/20 transition-all flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5" /> HTML
              </button>
              <button onClick={() => exportReport("docx")}
                className="px-3 py-1.5 rounded-lg text-xs bg-blue-600/15 hover:bg-blue-600/25 text-blue-300 border border-blue-500/20 transition-all flex items-center gap-1.5">
                <Download className="w-3.5 h-3.5" /> DOCX
              </button>
            </>
          )}
          <button onClick={runAutoFix} disabled={!connected || loading || fixing}
            className="px-4 py-2 rounded-xl text-xs font-semibold bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/25 transition-all flex items-center gap-1.5 disabled:opacity-40">
            <Wand2 className={cn("w-3.5 h-3.5", fixing && "animate-spin")} />
            {fixing ? "Auto-Fixing..." : "⚡ Auto-Fix Violations"}
          </button>
          <button onClick={runAudit} disabled={!connected || loading}
            className={cn(
              "px-5 py-2 rounded-xl text-sm font-semibold transition-all flex items-center gap-2",
              loading ? "bg-violet-500/20 text-violet-300 cursor-wait"
                : connected ? "bg-violet-600 hover:bg-violet-500 text-white shadow-lg shadow-violet-500/20" : "bg-gray-700 text-gray-400 cursor-not-allowed"
            )}>
            <RefreshCw className={cn("w-4 h-4", loading && "animate-spin")} />
            {loading ? "Scanning..." : "Run Audit"}
          </button>
        </div>
      </motion.div>

      {/* Empty State */}
      {!report && !loading && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.3 }}
          className="flex flex-col items-center justify-center py-24 text-center">
          <div className="w-20 h-20 rounded-2xl bg-violet-600/10 border border-violet-500/20 flex items-center justify-center mb-6">
            <Building2 className="w-10 h-10 text-violet-400/60" />
          </div>
          <h3 className="text-lg font-semibold text-[rgb(var(--text-primary))] mb-2">No Audit Results Yet</h3>
          <p className="text-sm text-[rgb(var(--text-muted))] max-w-md">
            Run an architecture compliance audit to analyze your codebase against 30+ Clean Architecture,
            CQRS, and DDD rules across all frontend and backend modules.
          </p>
        </motion.div>
      )}

      {/* Results */}
      {report && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-6">

          {/* Score Cards */}
          <div className="grid grid-cols-3 gap-4">
            {[
              { score: report.overallScore, label: "Overall", icon: Shield },
              { score: report.frontendScore ?? 0, label: "Frontend", icon: Code2 },
              { score: report.backendScore ?? 0, label: "Backend", icon: Layers },
            ].map((item, i) => (
              <motion.div key={item.label} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.1 }}
                className={cn("rounded-2xl border p-6 flex items-center gap-5", scoreBgSoft(item.score))}
              >
                <ScoreRing score={item.score} size={90} label="" />
                <div>
                  <div className="text-xs text-[rgb(var(--text-muted))] uppercase tracking-wider font-medium mb-1">{item.label}</div>
                  <div className={cn("text-2xl font-bold", scoreColor(item.score))}>{scoreLabel(item.score)}</div>
                  <div className="text-xs text-[rgb(var(--text-muted))] mt-1">{item.score}/100 points</div>
                </div>
              </motion.div>
            ))}
          </div>

          {/* Executive Summary */}
          {(report as any).overallExplanation && (
            <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.25 }}
              className="p-4 rounded-xl bg-[rgb(var(--bg-surface))] border border-[rgb(var(--border-subtle))]">
              <p className="text-sm text-[rgb(var(--text-secondary))] leading-relaxed">{(report as any).overallExplanation}</p>
            </motion.div>
          )}

          {/* History Trend */}
          {history && history.entries.length > 1 && (
            <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.28 }}
              className="rounded-2xl border border-[rgb(var(--border-subtle))] bg-[rgb(var(--bg-surface))] p-5">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-sm font-semibold text-[rgb(var(--text-primary))] flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-violet-400" />
                  Score History
                  <span className="text-xs font-normal text-[rgb(var(--text-muted))]">
                    ({history.entries.length} runs)
                  </span>
                </h3>
                {history.delta && (
                  <div className={cn(
                    "flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold",
                    history.delta.overall > 0 ? "bg-emerald-500/10 text-emerald-400"
                      : history.delta.overall < 0 ? "bg-red-500/10 text-red-400"
                      : "bg-gray-500/10 text-gray-400"
                  )}>
                    {history.delta.overall > 0 ? <ArrowUpRight className="w-3.5 h-3.5" />
                      : history.delta.overall < 0 ? <ArrowDownRight className="w-3.5 h-3.5" />
                      : <Minus className="w-3.5 h-3.5" />}
                    {history.delta.overall > 0 ? "+" : ""}{history.delta.overall} pts vs previous
                  </div>
                )}
              </div>

              {/* Visual Sparkline */}
              <div className="flex items-end gap-1 h-16">
                {history.entries.slice(-20).map((entry, i, arr) => {
                  const maxScore = 100;
                  const h = Math.max(4, (entry.overallScore / maxScore) * 100);
                  const isLatest = i === arr.length - 1;
                  return (
                    <div key={entry.timestamp} className="flex-1 h-full flex flex-col justify-end items-center gap-1 group relative">
                      <div
                        className={cn(
                          "w-full rounded-t transition-all",
                          isLatest ? "bg-violet-500" : entry.overallScore >= 80 ? "bg-emerald-500/60" : entry.overallScore >= 60 ? "bg-amber-500/60" : "bg-red-500/60",
                          "group-hover:opacity-100 opacity-80"
                        )}
                        style={{ height: `${h}%` }}
                      />
                      {/* Tooltip */}
                      <div className="absolute -top-10 left-1/2 -translate-x-1/2 hidden group-hover:block z-10
                        bg-[rgb(var(--bg-overlay))] border border-[rgb(var(--border-subtle))] rounded-lg px-2 py-1 text-xs whitespace-nowrap shadow-lg">
                        <span className={scoreColor(entry.overallScore)}>{entry.overallScore}</span>
                        <span className="text-[rgb(var(--text-muted))] ml-1">
                          {new Date(entry.timestamp).toLocaleDateString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Module deltas */}
              {history.delta && history.delta.modules.length > 0 && (
                <div className="flex flex-wrap gap-2 mt-3 pt-3 border-t border-[rgb(var(--border-subtle))]">
                  {history.delta.modules.map(m => (
                    <div key={`${m.module}-${m.target}`}
                      className={cn(
                        "flex items-center gap-1 px-2 py-0.5 rounded text-xs",
                        m.delta > 0 ? "bg-emerald-500/10 text-emerald-400"
                          : m.delta < 0 ? "bg-red-500/10 text-red-400"
                          : "bg-gray-500/10 text-gray-400"
                      )}>
                      <span className="font-medium">{m.module}</span>
                      <span className="text-[10px] opacity-60">({m.target})</span>
                      {m.delta > 0 ? <ArrowUpRight className="w-3 h-3" /> : m.delta < 0 ? <ArrowDownRight className="w-3 h-3" /> : <Minus className="w-3 h-3" />}
                      {m.delta > 0 ? "+" : ""}{m.delta}
                    </div>
                  ))}
                </div>
              )}
            </motion.div>
          )}

          {/* Severity Summary */}
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }}
            className="grid grid-cols-4 gap-3">
            {[
              { label: "Total", count: report.totalViolations, color: "text-[rgb(var(--text-primary))]", bg: "bg-[rgb(var(--bg-surface))]" },
              { label: "Critical", count: report.bySeverity.critical, color: "text-red-400", bg: "bg-red-500/5" },
              { label: "Warning", count: report.bySeverity.warning, color: "text-amber-400", bg: "bg-amber-500/5" },
              { label: "Info", count: report.bySeverity.info, color: "text-blue-400", bg: "bg-blue-500/5" },
            ].map(item => (
              <div key={item.label} className={cn("rounded-xl border border-[rgb(var(--border-subtle))] p-4 text-center", item.bg)}>
                <div className={cn("text-3xl font-bold", item.color)}>{item.count}</div>
                <div className="text-xs text-[rgb(var(--text-muted))] mt-1 uppercase tracking-wider">{item.label}</div>
              </div>
            ))}
          </motion.div>

          {/* Filter Bar */}
          <div className="flex items-center gap-3 p-3 rounded-xl bg-[rgb(var(--bg-surface))] border border-[rgb(var(--border-subtle))]">
            <div className="relative flex-1 max-w-xs">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[rgb(var(--text-muted))]" />
              <input
                type="text" value={searchQuery} onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search modules, rules, messages..."
                className="w-full pl-9 pr-3 py-1.5 rounded-lg bg-[rgb(var(--bg-inset))] border border-[rgb(var(--border-subtle))] text-sm text-[rgb(var(--text-primary))] placeholder:text-[rgb(var(--text-muted))] focus:outline-none focus:border-violet-500/50"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <Filter className="w-3.5 h-3.5 text-[rgb(var(--text-muted))]" />
              {["all", "critical", "warning", "info"].map(s => (
                <button key={s} onClick={() => setSeverityFilter(s)}
                  className={cn(
                    "px-2.5 py-1 rounded-lg text-xs font-medium transition-all capitalize",
                    severityFilter === s
                      ? s === "all" ? "bg-violet-600 text-white" : cn("border", severityBg(s))
                      : "bg-[rgb(var(--bg-inset))] text-[rgb(var(--text-muted))] hover:text-[rgb(var(--text-secondary))]"
                  )}>
                  {s}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2 ml-auto">
              <button onClick={() => setShowPassing(!showPassing)}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs text-[rgb(var(--text-muted))] hover:text-[rgb(var(--text-secondary))] bg-[rgb(var(--bg-inset))] transition-all">
                {showPassing ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                {showPassing ? "Showing All" : "Hiding Passing"}
              </button>
              <button onClick={expandAll} className="px-2.5 py-1 rounded-lg text-xs text-[rgb(var(--text-muted))] hover:text-[rgb(var(--text-secondary))] bg-[rgb(var(--bg-inset))] transition-all">
                Expand All
              </button>
              <button onClick={collapseAll} className="px-2.5 py-1 rounded-lg text-xs text-[rgb(var(--text-muted))] hover:text-[rgb(var(--text-secondary))] bg-[rgb(var(--bg-inset))] transition-all">
                Collapse All
              </button>
            </div>
          </div>

          {/* Module List */}
          <div className="space-y-3">
            <h2 className="text-xs font-semibold text-[rgb(var(--text-muted))] uppercase tracking-wider flex items-center gap-2">
              <BarChart3 className="w-3.5 h-3.5" />
              Modules ({filteredModules.length})
              {report.duration_ms && <span className="ml-auto font-normal">Scanned in {report.duration_ms}ms</span>}
            </h2>
            {filteredModules.map(m => {
              const moduleViolations = filteredViolations.filter(v => v.module === m.module);
              return (
                <ModuleRow
                  key={m.module}
                  module={m}
                  violations={moduleViolations}
                  expanded={expandedModules.has(m.module)}
                  onToggle={() => toggleModule(m.module)}
                />
              );
            })}
            {filteredModules.length === 0 && (
              <div className="text-center py-12 text-[rgb(var(--text-muted))]">
                {searchQuery ? "No modules match your search" : "All modules are passing — great job! 🎉"}
              </div>
            )}
          </div>
        </motion.div>
      )}
    </div>
  );
}
