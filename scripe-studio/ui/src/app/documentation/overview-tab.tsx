"use client";
import { useState } from "react";
import { motion } from "framer-motion";
import {
  FileText, Play, RefreshCw, CheckCircle2, Download, Trash2,
  BarChart3, GitCompare, List, Shield, AlertTriangle, Clock,
  BookOpen, Search, FileDown, BookMarked,
} from "lucide-react";
import { StatCard, ActionBtn, HealthBadge, HealthBar } from "./components";
import { engineApi } from "@/lib/engine-client";
import { useRunCommand } from "@/hooks/use-run-command";
import { cn } from "@/lib/utils";

interface OverviewProps {
  stats: any; health: any[]; langs: any[]; stale: any[];
  lang: string; setActiveTab: (t: string) => void;
  onSearch: (q: string) => void; searchResults: any[];
  searching: boolean; onFileClick: (f: string) => void;
  scope: string; setScope: (s: string) => void;
}

// ── Scope Select ──────────────────────────────────────────────
function ScopeSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const opts = [
    { key: "both", label: "All Docs", icon: "📚" },
    { key: "tech", label: "Technical", icon: "⚙️" },
    { key: "comm", label: "Commercial", icon: "💼" },
  ];
  return (
    <div className="flex gap-1 p-0.5 glass-card">
      {opts.map(o => (
        <button key={o.key} onClick={() => onChange(o.key)}
          className={cn(
            "px-3 py-1.5 rounded-md text-[11px] font-medium transition-all flex items-center gap-1.5",
            value === o.key
              ? "bg-[rgb(var(--accent-primary))] text-white shadow-md"
              : "text-[rgb(var(--text-muted))] hover:text-[rgb(var(--text-primary))]"
          )}>
          <span>{o.icon}</span><span>{o.label}</span>
        </button>
      ))}
    </div>
  );
}

// ── Export Panel ──────────────────────────────────────────────
function ExportPanel({ lang, scope }: { lang: string; scope: string }) {
  const { run } = useRunCommand();
  const [format, setFormat] = useState("html");
  const [bookMode, setBookMode] = useState(true);
  const [theme, setTheme] = useState("light");

  const fmts = [
    { key: "html", label: "HTML", icon: "🌐" },
    { key: "md", label: "Markdown", icon: "📝" },
    { key: "pdf", label: "PDF", icon: "📄" },
    { key: "docx", label: "DOCX", icon: "📘" },
  ];

  const handleExport = () => {
    run(
      () => engineApi.docsExport({
        format, scope, lang,
        book: bookMode, toc: true, cover: bookMode, theme,
      }),
      `Export ${format.toUpperCase()} ${bookMode ? "Book" : "Pages"} (${lang})`
    );
  };

  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}
      className="glass-card p-5 border-violet-500/20">
      <div className="flex items-center gap-2 mb-4">
        <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-violet-500 to-purple-600 flex items-center justify-center">
          <FileDown className="w-4 h-4 text-white" />
        </div>
        <div>
          <h3 className="text-sm font-semibold text-[rgb(var(--text-primary))]">Export Documentation</h3>
          <p className="text-[10px] text-[rgb(var(--text-muted))]">Generate professional outputs in multiple formats</p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Format selector */}
        <div>
          <label className="text-[10px] text-[rgb(var(--text-muted))] uppercase tracking-wider font-semibold mb-2 block">Format</label>
          <div className="grid grid-cols-2 gap-1.5">
            {fmts.map(f => (
              <button key={f.key} onClick={() => setFormat(f.key)}
                className={cn(
                  "px-3 py-2 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 border",
                  format === f.key
                    ? "bg-violet-500/15 text-violet-400 border-violet-500/40"
                    : "bg-[rgb(var(--bg-secondary))] text-[rgb(var(--text-muted))] border-transparent hover:border-[rgb(var(--border-primary))]"
                )}>
                <span>{f.icon}</span><span>{f.label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Mode & Theme */}
        <div className="space-y-3">
          <div>
            <label className="text-[10px] text-[rgb(var(--text-muted))] uppercase tracking-wider font-semibold mb-2 block">Mode</label>
            <div className="flex gap-1.5">
              <button onClick={() => setBookMode(true)}
                className={cn("flex-1 px-3 py-2 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 justify-center border",
                  bookMode ? "bg-violet-500/15 text-violet-400 border-violet-500/40" : "bg-[rgb(var(--bg-secondary))] text-[rgb(var(--text-muted))] border-transparent")}>
                <BookMarked className="w-3.5 h-3.5" /> Reference Book
              </button>
              <button onClick={() => setBookMode(false)}
                className={cn("flex-1 px-3 py-2 rounded-lg text-xs font-medium transition-all flex items-center gap-1.5 justify-center border",
                  !bookMode ? "bg-violet-500/15 text-violet-400 border-violet-500/40" : "bg-[rgb(var(--bg-secondary))] text-[rgb(var(--text-muted))] border-transparent")}>
                <FileText className="w-3.5 h-3.5" /> Individual Files
              </button>
            </div>
          </div>
          {(format === "html" || format === "pdf") && (
            <div>
              <label className="text-[10px] text-[rgb(var(--text-muted))] uppercase tracking-wider font-semibold mb-2 block">Theme</label>
              <div className="flex gap-1.5">
                {["light", "dark"].map(t => (
                  <button key={t} onClick={() => setTheme(t)}
                    className={cn("flex-1 px-3 py-1.5 rounded-lg text-xs font-medium transition-all border capitalize",
                      theme === t ? "bg-violet-500/15 text-violet-400 border-violet-500/40" : "bg-[rgb(var(--bg-secondary))] text-[rgb(var(--text-muted))] border-transparent")}>
                    {t === "light" ? "☀️" : "🌙"} {t}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Action */}
        <div className="flex flex-col justify-end">
          <button onClick={handleExport}
            className="w-full px-4 py-3 rounded-xl bg-gradient-to-r from-violet-600 to-purple-600 text-white text-sm font-semibold hover:from-violet-500 hover:to-purple-500 transition-all shadow-lg shadow-violet-500/25 flex items-center justify-center gap-2">
            <Download className="w-4 h-4" />
            Export {bookMode ? "Book" : "Files"} ({format.toUpperCase()})
          </button>
          <p className="text-[9px] text-[rgb(var(--text-muted))] text-center mt-2">
            Scope: {scope === "both" ? "All" : scope} · Lang: {lang.toUpperCase()} · {bookMode ? "With TOC & Cover" : "Per-file"}
          </p>
        </div>
      </div>
    </motion.div>
  );
}

// ── Main Overview ────────────────────────────────────────────
export function OverviewTab({ stats, health, langs, stale, lang, setActiveTab, onSearch, searchResults, searching, onFileClick, scope, setScope }: OverviewProps) {
  const { run } = useRunCommand();
  const avgHealth = stats?.avgHealth || (health.length > 0 ? Math.round(health.reduce((s: number, h: any) => s + h.score, 0) / health.length) : 0);
  const syncedLangs = langs.filter((l: any) => l.synced).length;
  const excellent = health.filter((h: any) => h.score >= 90).length;
  const good = health.filter((h: any) => h.score >= 70 && h.score < 90).length;
  const needsWork = health.filter((h: any) => h.score >= 50 && h.score < 70).length;
  const poor = health.filter((h: any) => h.score < 50).length;
  const lowHealth = health.filter((h: any) => h.score < 70);

  const [sq, setSq] = useState("");

  const handleSync = () => run(() => engineApi.docsSync({ lang }), `Docs Sync (${lang})`);
  const handleSyncClean = () => run(() => engineApi.docsSync({ clean: true, lang }), `Docs Sync Clean (${lang})`);
  const handleValidate = () => run(() => engineApi.docsValidate({ strict: true, lang }), `Docs Validate (${lang})`);
  const handleClean = () => run(() => engineApi.docsClean({ lang }), `Docs Clean (${lang})`);
  const handleCoverage = () => run(() => engineApi.docsCoverage({ lang }), `Docs Coverage (${lang})`);
  const handleDiff = () => run(() => engineApi.docsDiff({ lang }), `Docs Diff (${lang})`);
  const handleList = () => run(() => engineApi.docsList({ lang }), `Docs List (${lang})`);
  const handleCi = () => run(() => engineApi.docsCi({ lang }), `Docs CI Check (${lang})`);

  return (
    <div className="space-y-6">
      {/* Scope filter */}
      <div className="flex items-center justify-between">
        <span className="text-xs text-[rgb(var(--text-muted))]">Filter scope:</span>
        <ScopeSelect value={scope} onChange={setScope} />
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        <StatCard icon={FileText} label="Total Pages" value={stats?.totalPages ?? "—"} accent="bg-violet-500" delay={0} />
        <StatCard icon={BookOpen} label="Total Words" value={stats?.totalWords?.toLocaleString() ?? "—"} accent="bg-blue-500" delay={0.05} />
        <StatCard icon={Clock} label="Total Read Time" value={stats?.totalReadingTimeMin ? (stats.totalReadingTimeMin >= 60 ? `${(stats.totalReadingTimeMin / 60).toFixed(1)}h` : `${stats.totalReadingTimeMin}m`) : "—"} accent="bg-cyan-500" delay={0.1} />
        <StatCard icon={AlertTriangle} label="Avg Health" value={avgHealth > 0 ? avgHealth : "—"} accent="bg-emerald-500" delay={0.15} />
        <StatCard icon={FileText} label="Languages" value={`${syncedLangs}/${langs.length || 7}`} accent="bg-amber-500" delay={0.2} />
      </div>

      {/* Health Distribution */}
      {health.length > 0 && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="glass-card p-5">
          <h2 className="text-sm font-semibold text-[rgb(var(--text-primary))] mb-3">Health Distribution</h2>
          <div className="space-y-2">
            <HealthBar label="Excellent (90+)" count={excellent} total={health.length} color="bg-emerald-500" />
            <HealthBar label="Good (70-89)" count={good} total={health.length} color="bg-amber-500" />
            <HealthBar label="Needs Work (50-69)" count={needsWork} total={health.length} color="bg-orange-500" />
            <HealthBar label="Poor (<50)" count={poor} total={health.length} color="bg-red-500" />
          </div>
        </motion.div>
      )}

      {/* Export Panel */}
      <ExportPanel lang={lang} scope={scope} />

      {/* Quick Actions */}
      <div>
        <h2 className="text-sm font-semibold text-[rgb(var(--text-primary))] mb-3">Quick Actions</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-3">
          <ActionBtn icon={Play} title="Sync Docs" desc={`Generate (${lang})`} accent="bg-emerald-500" onClick={handleSync} delay={0.05} />
          <ActionBtn icon={RefreshCw} title="Sync Clean" desc={`Clean rebuild (${lang})`} accent="bg-teal-500" onClick={handleSyncClean} delay={0.07} />
          <ActionBtn icon={CheckCircle2} title="Validate" desc={`Quality audit (${lang})`} accent="bg-blue-500" onClick={handleValidate} delay={0.09} />
          <ActionBtn icon={Trash2} title="Clean Docs" desc={`Remove generated (${lang})`} accent="bg-red-500" onClick={handleClean} delay={0.11} />
        </div>
      </div>

      {/* Analysis */}
      <div>
        <h2 className="text-sm font-semibold text-[rgb(var(--text-primary))] mb-3">Analysis & Reports</h2>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <ActionBtn icon={BarChart3} title="Coverage" desc="Nav vs generated pages" accent="bg-indigo-500" onClick={handleCoverage} delay={0.05} />
          <ActionBtn icon={GitCompare} title="Diff" desc="Changes since last sync" accent="bg-pink-500" onClick={handleDiff} delay={0.07} />
          <ActionBtn icon={List} title="List Pages" desc="All docs with filters" accent="bg-cyan-500" onClick={handleList} delay={0.09} />
          <ActionBtn icon={Shield} title="CI Check" desc="Full pipeline validation" accent="bg-orange-500" onClick={handleCi} delay={0.11} />
        </div>
      </div>

      {/* Search */}
      <div>
        <h2 className="text-sm font-semibold text-[rgb(var(--text-primary))] mb-3">Search Documentation</h2>
        <div className="flex gap-2">
          <div className="flex-1 relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[rgb(var(--text-muted))]" />
            <input value={sq} onChange={e => setSq(e.target.value)}
              onKeyDown={e => { if (e.key === "Enter") onSearch(sq); }}
              placeholder="Search across all docs..."
              className="w-full pl-9 pr-3 py-2.5 bg-[rgb(var(--bg-secondary))] border border-[rgb(var(--border-primary))] rounded-lg text-sm text-[rgb(var(--text-primary))] placeholder:text-[rgb(var(--text-muted))] focus:outline-none focus:border-[rgb(var(--accent-primary))]" />
          </div>
          <button onClick={() => onSearch(sq)} disabled={searching}
            className="glass-card px-4 py-2 text-xs font-medium hover:border-[rgb(var(--accent-primary))] transition-all">
            {searching ? "..." : "Search"}
          </button>
        </div>
        {searchResults.length > 0 && (
          <div className="mt-3 space-y-2 max-h-64 overflow-y-auto">
            {searchResults.map((r: any, i: number) => (
              <div key={i} className="glass-card p-3 cursor-pointer hover:border-[rgb(var(--accent-primary))] transition-all"
                onClick={() => onFileClick(r.file)}>
                <div className="flex items-center gap-2 mb-1">
                  <FileText className="w-3.5 h-3.5 text-violet-400" />
                  <span className="text-xs font-medium text-[rgb(var(--text-primary))]">{r.file}</span>
                  <span className="text-[10px] text-[rgb(var(--text-muted))]">line {r.line}</span>
                </div>
                <pre className="text-[11px] text-[rgb(var(--text-muted))] whitespace-pre-wrap line-clamp-2">{r.context}</pre>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Stale */}
      {stale.length > 0 && (
        <div className="glass-card p-4 border-amber-500/30">
          <div className="flex items-center gap-2 mb-2">
            <Clock className="w-4 h-4 text-amber-400" />
            <span className="text-sm font-semibold text-amber-400">{stale.length} stale pages (90+ days)</span>
          </div>
          <div className="space-y-1.5">
            {stale.slice(0, 5).map((s: any) => (
              <div key={s.file} className="flex items-center justify-between text-xs">
                <span className="text-[rgb(var(--text-muted))]">{s.file}</span>
                <span className="text-amber-400">{s.daysSince}d ago</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Low health */}
      {lowHealth.length > 0 && avgHealth > 0 && (
        <div className="glass-card p-4 border-orange-500/30">
          <div className="flex items-center gap-2 mb-2">
            <AlertTriangle className="w-4 h-4 text-orange-400" />
            <span className="text-sm font-semibold text-orange-400">{lowHealth.length} pages need attention</span>
          </div>
          <div className="space-y-1.5">
            {lowHealth.slice(0, 5).map((h: any) => (
              <div key={h.slug} className="flex items-center justify-between text-xs">
                <span className="text-[rgb(var(--text-muted))]">{h.slug}</span>
                <HealthBadge score={h.score} />
              </div>
            ))}
            {lowHealth.length > 5 && (
              <button onClick={() => setActiveTab("health")} className="text-[11px] text-violet-400 hover:underline mt-1">
                View all {lowHealth.length} pages →
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
