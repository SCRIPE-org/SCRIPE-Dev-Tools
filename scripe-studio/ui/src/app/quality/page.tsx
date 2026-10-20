"use client";

import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  ShieldCheck, Wand2, FileCode, Stethoscope, CheckSquare, WifiOff,
  FlaskConical, BookOpen, Braces, Trash2, GitCompare, SearchCode, BarChart3, Layers,
  Building2, Download, FileText, ChevronDown, ChevronUp, Filter, AlertTriangle,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  engineApi, getEnginePort,
  type ModuleInfo, type ArchCheckReport, type ArchViolation, type ArchModuleScore,
} from "@/lib/engine-client";
import { useEngine } from "@/hooks/use-engine";
import { useRunCommand } from "@/hooks/use-run-command";
import { toast } from "sonner";

function QualityAction({ icon: Icon, title, description, accent, delay = 0, onClick, disabled = false }: {
  icon: any; title: string; description: string; accent: string; delay?: number; onClick: () => void; disabled?: boolean;
}) {
  return (
    <motion.button initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
      transition={{ delay, duration: 0.4 }} whileHover={disabled ? {} : { y: -2 }}
      onClick={onClick} disabled={disabled}
      className={cn(
        "glass-card p-5 text-left w-full flex items-start gap-4 transition-all",
        disabled ? "opacity-50 cursor-not-allowed" : "hover:border-[rgb(var(--accent-primary))]"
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

// ── Score helpers ──────────────────────────────────────

function scoreColor(score: number) {
  if (score >= 80) return "text-emerald-400";
  if (score >= 50) return "text-amber-400";
  return "text-red-400";
}
function scoreBg(score: number) {
  if (score >= 80) return "bg-emerald-500";
  if (score >= 50) return "bg-amber-500";
  return "bg-red-500";
}
function severityColor(s: string) {
  return s === "critical" ? "text-red-400" : s === "warning" ? "text-amber-400" : "text-blue-400";
}
function severityBorder(s: string) {
  return s === "critical" ? "border-l-red-500" : s === "warning" ? "border-l-amber-500" : "border-l-blue-500";
}
function severityEmoji(s: string) {
  return s === "critical" ? "🔴" : s === "warning" ? "🟡" : "🔵";
}

// ── Architecture Compliance Section ───────────────────

function ArchCheckSection({ connected }: { connected: boolean }) {
  const [report, setReport] = useState<ArchCheckReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [fixing, setFixing] = useState(false);
  const [target, setTarget] = useState<string>("all");
  const [depth, setDepth] = useState<string>("deep");
  const [severityFilter, setSeverityFilter] = useState<string>("all");
  const [expandedModules, setExpandedModules] = useState<Set<string>>(new Set());

  const runAutoFix = async () => {
    setFixing(true);
    try {
      toast.info("Running architecture auto-remediation (scripe arch-check --fix)...");
      await engineApi.executeCommand("scripe", ["arch-check", "--fix", "--target", target, "--depth", depth]);
      toast.success("Auto-remediation complete! Re-scanning...");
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
      toast.success(`Audit complete — Score: ${result.overallScore}/100`);
    } catch (err: any) {
      toast.error(`Audit failed: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  const exportReport = async (format: "docx" | "html") => {
    try {
      toast.info(`Generating ${format.toUpperCase()} report...`);
      const blob = await engineApi.archCheckExport({ target, depth }, format);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `scripe-arch-report.${format}`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(`${format.toUpperCase()} downloaded!`);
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

  const filteredViolations = report?.violations.filter(v =>
    severityFilter === "all" || v.severity === severityFilter
  ) ?? [];

  return (
    <section>
      <h2 className="text-xs font-semibold text-[rgb(var(--text-muted))] uppercase tracking-wider mb-3 flex items-center gap-2">
        <Building2 className="w-3.5 h-3.5" /> Architecture Compliance
      </h2>

      {/* Controls */}
      <div className="flex flex-wrap items-center gap-3 mb-4 p-3 rounded-xl bg-[rgb(var(--bg-surface))] border border-[rgb(var(--border-subtle))]">
        <div className="flex items-center gap-2">
          <label className="text-xs text-[rgb(var(--text-muted))] font-medium">Target:</label>
          <select value={target} onChange={e => setTarget(e.target.value)}
            className="px-3 py-1.5 rounded-lg bg-[rgb(var(--bg-inset))] border border-[rgb(var(--border-subtle))] text-sm text-[rgb(var(--text-primary))] focus:outline-none focus:border-violet-500/50">
            <option value="all">All</option>
            <option value="frontend">Frontend</option>
            <option value="backend">Backend</option>
          </select>
        </div>
        <div className="flex items-center gap-2">
          <label className="text-xs text-[rgb(var(--text-muted))] font-medium">Depth:</label>
          <select value={depth} onChange={e => setDepth(e.target.value)}
            className="px-3 py-1.5 rounded-lg bg-[rgb(var(--bg-inset))] border border-[rgb(var(--border-subtle))] text-sm text-[rgb(var(--text-primary))] focus:outline-none focus:border-violet-500/50">
            <option value="quick">Quick (structure)</option>
            <option value="standard">Standard (+imports)</option>
            <option value="deep">Deep (full validation)</option>
          </select>
        </div>
        <div className="flex items-center gap-2 ml-auto">
          <button onClick={runAutoFix} disabled={!connected || loading || fixing}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/25 transition-all disabled:opacity-40">
            {fixing ? "Fixing..." : "⚡ Auto-Fix"}
          </button>
          <button onClick={runAudit} disabled={!connected || loading}
            className={cn(
              "px-4 py-1.5 rounded-lg text-sm font-medium transition-all",
              loading ? "bg-violet-500/30 text-violet-300 cursor-wait"
                : connected ? "bg-violet-600 hover:bg-violet-500 text-white" : "bg-gray-600 text-gray-400 cursor-not-allowed"
            )}>
            {loading ? "Scanning..." : "🔍 Run Audit"}
          </button>
          {report && (
            <>
              <button onClick={() => exportReport("docx")} className="px-3 py-1.5 rounded-lg text-xs bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 transition-all flex items-center gap-1">
                <Download className="w-3 h-3" /> DOCX
              </button>
              <button onClick={() => exportReport("html")} className="px-3 py-1.5 rounded-lg text-xs bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 transition-all flex items-center gap-1">
                <FileText className="w-3 h-3" /> HTML
              </button>
            </>
          )}
        </div>
      </div>

      {/* Results */}
      <AnimatePresence>
        {report && (
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="space-y-4">

            {/* Score Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="glass-card p-4 text-center">
                <div className={cn("text-3xl font-bold", scoreColor(report.overallScore))}>{report.overallScore}</div>
                <div className="text-xs text-[rgb(var(--text-muted))] mt-1">Overall Score</div>
                <div className="mt-2 h-2 bg-[rgb(var(--bg-inset))] rounded-full overflow-hidden">
                  <div className={cn("h-full rounded-full transition-all duration-700", scoreBg(report.overallScore))} style={{ width: `${report.overallScore}%` }} />
                </div>
              </div>
              <div className="glass-card p-4 text-center">
                <div className={cn("text-3xl font-bold", report.frontendScore !== null ? scoreColor(report.frontendScore) : "text-gray-500")}>
                  {report.frontendScore ?? "—"}
                </div>
                <div className="text-xs text-[rgb(var(--text-muted))] mt-1">Frontend</div>
              </div>
              <div className="glass-card p-4 text-center">
                <div className={cn("text-3xl font-bold", report.backendScore !== null ? scoreColor(report.backendScore) : "text-gray-500")}>
                  {report.backendScore ?? "—"}
                </div>
                <div className="text-xs text-[rgb(var(--text-muted))] mt-1">Backend</div>
              </div>
              <div className="glass-card p-4 text-center">
                <div className="text-3xl font-bold text-[rgb(var(--text-primary))]">{report.totalViolations}</div>
                <div className="text-xs text-[rgb(var(--text-muted))] mt-1">
                  <span className="text-red-400">🔴{report.bySeverity.critical}</span>
                  {" "}
                  <span className="text-amber-400">🟡{report.bySeverity.warning}</span>
                  {" "}
                  <span className="text-blue-400">🔵{report.bySeverity.info}</span>
                </div>
                <div className="text-[10px] text-[rgb(var(--text-muted))] mt-1">{report.duration_ms}ms</div>
              </div>
            </div>

            {/* Module Scores */}
            {report.modules.length > 0 && (
              <div className="glass-card overflow-hidden">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-[rgb(var(--border-subtle))] text-[rgb(var(--text-muted))]">
                      <th className="text-left px-4 py-2.5 font-medium">Module</th>
                      <th className="text-center px-3 py-2.5 font-medium">Target</th>
                      <th className="text-center px-3 py-2.5 font-medium">Score</th>
                      <th className="text-center px-3 py-2.5 font-medium">🔴</th>
                      <th className="text-center px-3 py-2.5 font-medium">🟡</th>
                      <th className="text-center px-3 py-2.5 font-medium">🔵</th>
                      <th className="w-8"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.modules.map((m, i) => {
                      const key = `${m.module}-${m.target}`;
                      const expanded = expandedModules.has(key);
                      return (
                        <>
                          <tr key={key} onClick={() => toggleModule(key)}
                            className="border-b border-[rgb(var(--border-subtle))]/50 hover:bg-[rgb(var(--bg-surface))] cursor-pointer transition-colors">
                            <td className="px-4 py-2 font-medium text-[rgb(var(--text-primary))]">{m.module}</td>
                            <td className="text-center px-3 py-2">
                              <span className={cn("px-2 py-0.5 rounded-full text-[10px] font-medium",
                                m.target === "frontend" ? "bg-blue-500/15 text-blue-400" : "bg-emerald-500/15 text-emerald-400")}>
                                {m.target}
                              </span>
                            </td>
                            <td className={cn("text-center px-3 py-2 font-bold", scoreColor(m.score))}>{m.score}</td>
                            <td className={cn("text-center px-3 py-2", m.criticalCount > 0 ? "text-red-400 font-semibold" : "text-gray-600")}>{m.criticalCount}</td>
                            <td className={cn("text-center px-3 py-2", m.warningCount > 0 ? "text-amber-400 font-semibold" : "text-gray-600")}>{m.warningCount}</td>
                            <td className={cn("text-center px-3 py-2", m.infoCount > 0 ? "text-blue-400 font-semibold" : "text-gray-600")}>{m.infoCount}</td>
                            <td className="px-2">{expanded ? <ChevronUp className="w-3.5 h-3.5 text-gray-500" /> : <ChevronDown className="w-3.5 h-3.5 text-gray-500" />}</td>
                          </tr>
                          {expanded && m.featureScores.map(fs => (
                            <tr key={`${key}/${fs.feature}`} className="bg-[rgb(var(--bg-inset))]/50">
                              <td className="px-6 py-1.5 text-xs text-[rgb(var(--text-secondary))]">↳ {fs.feature}</td>
                              <td></td>
                              <td className={cn("text-center text-xs font-bold", scoreColor(fs.score))}>{fs.score}</td>
                              <td className="text-center text-xs text-gray-500">{fs.criticalCount}</td>
                              <td className="text-center text-xs text-gray-500">{fs.warningCount}</td>
                              <td className="text-center text-xs text-gray-500">{fs.infoCount}</td>
                              <td></td>
                            </tr>
                          ))}
                        </>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Violation Filter + List */}
            {report.violations.length > 0 && (
              <div className="space-y-3">
                <div className="flex items-center gap-3">
                  <Filter className="w-3.5 h-3.5 text-[rgb(var(--text-muted))]" />
                  <div className="flex gap-1">
                    {["all", "critical", "warning", "info"].map(s => (
                      <button key={s} onClick={() => setSeverityFilter(s)} className={cn(
                        "px-3 py-1 rounded-full text-xs font-medium transition-all",
                        severityFilter === s ? "bg-violet-600 text-white" : "bg-[rgb(var(--bg-surface))] text-[rgb(var(--text-muted))] hover:text-[rgb(var(--text-primary))]"
                      )}>
                        {s === "all" ? `All (${report.violations.length})` :
                          `${severityEmoji(s)} ${s.charAt(0).toUpperCase() + s.slice(1)} (${report.bySeverity[s as keyof typeof report.bySeverity]})`}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2 max-h-[500px] overflow-y-auto pr-1">
                  {filteredViolations.map((v, i) => (
                    <motion.div key={`${v.id}-${v.module}-${v.feature}-${i}`}
                      initial={{ opacity: 0, x: -5 }} animate={{ opacity: 1, x: 0 }}
                      transition={{ delay: Math.min(i * 0.03, 0.5) }}
                      className={cn("p-3 rounded-lg bg-[rgb(var(--bg-surface))] border-l-2", severityBorder(v.severity))}>
                      <div className="flex items-start justify-between">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-mono font-bold text-[rgb(var(--text-muted))]">{v.id}</span>
                          <span className="font-medium text-sm text-[rgb(var(--text-primary))]">{v.rule}</span>
                          <span className="text-xs text-[rgb(var(--text-muted))]">{v.module}{v.feature ? `/${v.feature}` : ""}</span>
                        </div>
                      </div>
                      <p className="text-xs text-[rgb(var(--text-secondary))] mt-1">{v.message}</p>
                      {v.file && <p className="text-[10px] text-[rgb(var(--text-muted))] mt-1 font-mono">📁 {v.file}{v.line ? `:${v.line}` : ""}</p>}
                      {v.fix && <p className="text-[10px] text-emerald-400/80 mt-1">💡 {v.fix}</p>}
                    </motion.div>
                  ))}
                </div>
              </div>
            )}

            {report.violations.length === 0 && (
              <div className="text-center py-8">
                <div className="text-4xl mb-2">✅</div>
                <p className="text-emerald-400 font-semibold">Architecture is fully compliant!</p>
                <p className="text-xs text-[rgb(var(--text-muted))] mt-1">No violations found</p>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

// ── Main Page ─────────────────────────────────────────

export default function QualityPage() {
  const { connected, enginePort } = useEngine({ pollInterval: 10_000 });
  const { run } = useRunCommand();
  const [modules, setModules] = useState<ModuleInfo[]>([]);
  const [diagModule, setDiagModule] = useState("");
  const [diffSince, setDiffSince] = useState("7d");

  useEffect(() => {
    if (!connected) return;
    let ignore = false;
    engineApi
      .getModules()
      .then((mods) => {
        if (ignore) return;
        setModules(mods);
        if (mods.length > 0) {
          setDiagModule((prev) => prev || mods[0].name);
        }
      })
      .catch(() => {});
    return () => {
      ignore = true;
    };
  }, [connected]);

  return (
    <div className="page-container">
      {/* Header */}
      <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-500 to-emerald-600 flex items-center justify-center">
          <ShieldCheck className="w-5 h-5 text-white" />
        </div>
        <div>
          <h1 className="text-2xl font-bold text-[rgb(var(--text-primary))]">Code Quality</h1>
          <p className="text-sm text-[rgb(var(--text-secondary))]">Lint, format, test, diagnose & validate your platform</p>
        </div>
      </motion.div>

      {!connected && (
        <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}
          className="flex items-center gap-3 px-4 py-3 rounded-xl bg-amber-500/10 border border-amber-500/20">
          <WifiOff className="w-4 h-4 text-amber-400" />
          <p className="text-sm text-amber-300">Start the engine on port {enginePort} to run quality checks.</p>
        </motion.div>
      )}

      {/* ── Architecture Compliance ── */}
      <ArchCheckSection connected={connected} />

      {/* ── Quality Gate ── */}
      <section>
        <h2 className="text-xs font-semibold text-[rgb(var(--text-muted))] uppercase tracking-wider mb-3 flex items-center gap-2">
          <CheckSquare className="w-3.5 h-3.5" /> Quality Gate
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <QualityAction icon={CheckSquare} title="Full Quality Check" description="scripe check — lint, format, build, test, locales" accent="bg-gradient-to-br from-emerald-500 to-emerald-600" delay={0.05} disabled={!connected}
            onClick={() => run(() => engineApi.check(), "Quality check")} />
          <QualityAction icon={CheckSquare} title="Quick Check" description="scripe check --quick — lint + build only" accent="bg-gradient-to-br from-green-500 to-green-600" delay={0.08} disabled={!connected}
            onClick={() => run(() => engineApi.check({ quick: true }), "Quick check")} />
          <QualityAction icon={CheckSquare} title="Check + Auto-Fix" description="scripe check --fix — auto-fix then verify" accent="bg-gradient-to-br from-teal-500 to-teal-600" delay={0.1} disabled={!connected}
            onClick={() => run(() => engineApi.check({ fix: true }), "Check fix")} />
        </div>
      </section>

      {/* ── Lint & Format ── */}
      <section>
        <h2 className="text-xs font-semibold text-[rgb(var(--text-muted))] uppercase tracking-wider mb-3 flex items-center gap-2">
          <Wand2 className="w-3.5 h-3.5" /> Lint & Format
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <QualityAction icon={Wand2} title="Lint (Auto-fix)" description="scripe lint --fix — oxlint + Roslynator" accent="bg-gradient-to-br from-amber-500 to-amber-600" delay={0.12} disabled={!connected}
            onClick={() => run(() => engineApi.lint({ fix: true }), "Lint fix")} />
          <QualityAction icon={FileCode} title="Format Code" description="scripe format — oxfmt + CSharpier" accent="bg-gradient-to-br from-blue-500 to-blue-600" delay={0.15} disabled={!connected}
            onClick={() => run(() => engineApi.format(), "Format")} />
          <QualityAction icon={FileCode} title="Format (Verify)" description="scripe format --check — verify-only for CI" accent="bg-gradient-to-br from-cyan-500 to-cyan-600" delay={0.18} disabled={!connected}
            onClick={() => run(() => engineApi.formatCheck(), "Format check")} />
        </div>
      </section>

      {/* ── Testing ── */}
      <section>
        <h2 className="text-xs font-semibold text-[rgb(var(--text-muted))] uppercase tracking-wider mb-3 flex items-center gap-2">
          <FlaskConical className="w-3.5 h-3.5" /> Testing
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <QualityAction icon={FlaskConical} title="Run E2E Tests" description="scripe e2e — Run Playwright end-to-end tests" accent="bg-gradient-to-br from-violet-500 to-violet-600" delay={0.2} disabled={!connected}
            onClick={() => run(() => engineApi.runE2e({}), "E2E Tests")} />
          <QualityAction icon={FlaskConical} title="E2E Headed" description="scripe e2e --headed — visible browser mode" accent="bg-gradient-to-br from-purple-500 to-purple-600" delay={0.22} disabled={!connected}
            onClick={() => run(() => engineApi.runE2e({ headed: true }), "E2E Headed")} />
          <QualityAction icon={FlaskConical} title="E2E UI Mode" description="scripe e2e --ui — Playwright interactive UI" accent="bg-gradient-to-br from-fuchsia-500 to-fuchsia-600" delay={0.24} disabled={!connected}
            onClick={() => run(() => engineApi.runE2e({ ui: true }), "E2E UI")} />
          <QualityAction icon={BookOpen} title="Storybook" description="scripe storybook — Start component explorer" accent="bg-gradient-to-br from-pink-500 to-rose-500" delay={0.26} disabled={!connected}
            onClick={() => run(() => engineApi.storybook({}), "Storybook")} />
          <QualityAction icon={BookOpen} title="Build Storybook" description="scripe storybook --build — Static output" accent="bg-gradient-to-br from-rose-500 to-red-500" delay={0.28} disabled={!connected}
            onClick={() => run(() => engineApi.storybook({ build: true }), "Storybook Build")} />
          <QualityAction icon={Layers} title="Merge Coverage" description="Merge coverage reports from multiple test runs" accent="bg-gradient-to-br from-indigo-500 to-indigo-600" delay={0.3} disabled={!connected}
            onClick={() => run(() => engineApi.mergeCoverage(), "Coverage Merge")} />
        </div>
      </section>

      {/* ── Diagnostics ── */}
      <section>
        <h2 className="text-xs font-semibold text-[rgb(var(--text-muted))] uppercase tracking-wider mb-3 flex items-center gap-2">
          <BarChart3 className="w-3.5 h-3.5" /> Diagnostics
        </h2>

        {/* Module selector for diagnostics */}
        {connected && modules.length > 0 && (
          <div className="flex items-center gap-3 mb-4 p-3 rounded-xl bg-[rgb(var(--bg-surface))] border border-[rgb(var(--border-subtle))]">
            <label className="text-xs text-[rgb(var(--text-muted))] font-medium">Module:</label>
            <select value={diagModule} onChange={e => setDiagModule(e.target.value)}
              className="px-3 py-1.5 rounded-lg bg-[rgb(var(--bg-inset))] border border-[rgb(var(--border-subtle))] text-sm text-[rgb(var(--text-primary))] focus:outline-none focus:border-violet-500/50">
              {modules.map(m => <option key={m.name} value={m.name}>{m.name}</option>)}
            </select>
            <div className="flex items-center gap-2 ml-auto">
              <label className="text-xs text-[rgb(var(--text-muted))] font-medium">Diff Since:</label>
              <select value={diffSince} onChange={e => setDiffSince(e.target.value)}
                className="px-3 py-1.5 rounded-lg bg-[rgb(var(--bg-inset))] border border-[rgb(var(--border-subtle))] text-sm text-[rgb(var(--text-primary))] focus:outline-none focus:border-violet-500/50">
                {["1d","3d","7d","14d","30d","90d"].map(v => <option key={v} value={v}>{v}</option>)}
              </select>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <QualityAction icon={Braces} title="Code Complexity" description={`Analyze cyclomatic complexity${diagModule ? ` — ${diagModule}` : ""}`} accent="bg-gradient-to-br from-orange-500 to-orange-600" delay={0.32} disabled={!connected}
            onClick={() => run(() => engineApi.getComplexity(diagModule || undefined), `Complexity (${diagModule})`)} />
          <QualityAction icon={SearchCode} title="Find Unused Code" description="Dead code detection — unused exports & imports" accent="bg-gradient-to-br from-yellow-500 to-amber-600" delay={0.34} disabled={!connected}
            onClick={() => run(() => engineApi.scanUnused({ module: diagModule || undefined }), `Unused Code (${diagModule})`)} />
          <QualityAction icon={GitCompare} title="Module Diff" description={`Changes since ${diffSince}${diagModule ? ` — ${diagModule}` : ""}`} accent="bg-gradient-to-br from-sky-500 to-blue-600" delay={0.36} disabled={!connected}
            onClick={() => run(() => engineApi.getDiff(diagModule, diffSince), `Diff (${diagModule})`)} />
          <QualityAction icon={Stethoscope} title="Run Doctor" description="scripe doctor — prerequisites and health check" accent="bg-gradient-to-br from-emerald-500 to-teal-600" delay={0.38} disabled={!connected}
            onClick={() => run(() => engineApi.doctor(), "Doctor")} />
          <QualityAction icon={Stethoscope} title="Doctor + Auto-Heal" description="scripe doctor --fix — repair env, secrets & deps" accent="bg-gradient-to-br from-teal-500 to-cyan-600" delay={0.39} disabled={!connected}
            onClick={() => run(() => engineApi.executeCommand("scripe", ["doctor", "--fix"]), "Doctor Auto-Heal")} />
          <QualityAction icon={Wand2} title="Undo Last Scaffold" description="scripe undo --confirm — revert last transaction" accent="bg-gradient-to-br from-amber-500 to-orange-600" delay={0.395} disabled={!connected}
            onClick={() => run(() => engineApi.executeCommand("scripe", ["undo", "--confirm"]), "Undo Last Scaffold")} />
          <QualityAction icon={ShieldCheck} title="Security Audit" description="scripe audit — pnpm audit + dotnet vulnerable" accent="bg-gradient-to-br from-red-500 to-red-600" delay={0.4} disabled={!connected}
            onClick={() => run(() => engineApi.audit(), "Security audit")} />
          <QualityAction icon={Wand2} title="Analyze Bundle" description="scripe analyze frontend — bundle size analysis" accent="bg-gradient-to-br from-pink-500 to-pink-600" delay={0.42} disabled={!connected}
            onClick={() => run(() => engineApi.analyze("frontend"), "Bundle analysis")} />
          <QualityAction icon={Trash2} title="Clean Artifacts" description="scripe clean --deep — remove build caches" accent="bg-gradient-to-br from-slate-500 to-slate-600" delay={0.44} disabled={!connected}
            onClick={() => run(() => engineApi.clean({ deep: true }), "Deep clean")} />
        </div>
      </section>
    </div>
  );
}
