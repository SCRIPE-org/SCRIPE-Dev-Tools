"use client";

import { useState, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  FileText, ChevronDown, CheckCircle2, XCircle,
  AlertTriangle, Info, Zap, Loader2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { engineApi } from "@/lib/engine-client";
import { HealthBadge } from "./components";

// ── Types ──────────────────────────────────────────────────────
interface DocsHealthEntry {
  slug: string;
  score: number;
  grade: string;
  file: string;
}

interface CriterionBreakdown {
  criterion: string;
  maxPoints: number;
  earned: number;
  status: "pass" | "fail";
  priority: "high" | "medium" | "low";
  suggestion?: string;
}

interface DetailData {
  slug: string;
  score: number;
  grade: string;
  words: number;
  breakdown: CriterionBreakdown[];
}

// ── Priority Badge ──────────────────────────────────────────────
function PriorityBadge({ priority }: { priority: "high" | "medium" | "low" }) {
  const styles = {
    high: "bg-red-500/15 text-red-400 border-red-500/30",
    medium: "bg-amber-500/15 text-amber-400 border-amber-500/30",
    low: "bg-blue-500/15 text-blue-400 border-blue-500/30",
  };
  return (
    <span className={cn("px-1.5 py-0.5 rounded text-[9px] font-bold uppercase border", styles[priority])}>
      {priority}
    </span>
  );
}

// ── Criterion Row ──────────────────────────────────────────────
function CriterionRow({ c, index }: { c: CriterionBreakdown; index: number }) {
  const pct = c.maxPoints > 0 ? Math.round((c.earned / c.maxPoints) * 100) : 0;
  const barColor = c.status === "pass" ? "bg-emerald-500" : "bg-red-500";

  return (
    <motion.div
      initial={{ opacity: 0, x: -8 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ delay: index * 0.03, duration: 0.25 }}
      className="group"
    >
      <div className="flex items-center gap-3 py-2">
        {/* Status icon */}
        {c.status === "pass" ? (
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
        ) : (
          <XCircle className="w-3.5 h-3.5 text-red-400 shrink-0" />
        )}

        {/* Criterion name */}
        <span className="text-xs font-medium text-[rgb(var(--text-primary))] w-36 shrink-0">
          {c.criterion}
        </span>

        {/* Progress bar */}
        <div className="flex-1 flex items-center gap-2">
          <div className="flex-1 h-1.5 bg-[rgb(var(--bg-inset))] rounded-full overflow-hidden">
            <motion.div
              initial={{ width: 0 }}
              animate={{ width: `${pct}%` }}
              transition={{ delay: index * 0.03 + 0.15, duration: 0.4, ease: "easeOut" }}
              className={cn("h-full rounded-full", barColor)}
            />
          </div>
          <span className={cn(
            "text-[10px] font-bold w-10 text-right",
            c.status === "pass" ? "text-emerald-400" : "text-red-400"
          )}>
            {c.earned}/{c.maxPoints}
          </span>
        </div>

        {/* Priority */}
        <PriorityBadge priority={c.priority} />
      </div>

      {/* Suggestion */}
      {c.suggestion && (
        <div className="ml-7 mb-2 flex items-start gap-1.5">
          <Zap className="w-3 h-3 text-amber-400 shrink-0 mt-0.5" />
          <span className="text-[10px] text-amber-300/80 leading-relaxed">{c.suggestion}</span>
        </div>
      )}
    </motion.div>
  );
}

// ── Expandable Health Row ──────────────────────────────────────
function HealthRow({ entry, lang, index }: { entry: DocsHealthEntry; lang: string; index: number }) {
  const [expanded, setExpanded] = useState(false);
  const [detail, setDetail] = useState<DetailData | null>(null);
  const [loading, setLoading] = useState(false);

  const toggleExpand = useCallback(async () => {
    if (expanded) {
      setExpanded(false);
      return;
    }
    setExpanded(true);
    if (!detail) {
      setLoading(true);
      try {
        const effectiveLang = lang === "all" ? "en" : lang;
        const data = await engineApi.getDocsHealthDetail(entry.slug, effectiveLang);
        setDetail(data);
      } catch {
        setDetail(null);
      }
      setLoading(false);
    }
  }, [expanded, detail, entry.slug, lang]);

  const scoreColor = entry.score >= 90
    ? "border-emerald-500/30"
    : entry.score >= 70
      ? "border-amber-500/30"
      : entry.score >= 50
        ? "border-orange-500/30"
        : "border-red-500/30";

  return (
    <motion.div
      initial={{ opacity: 0, x: -10 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ delay: index * 0.02 }}
      className={cn("glass-card overflow-hidden transition-all duration-200", expanded && scoreColor)}
    >
      {/* Header row */}
      <button
        onClick={toggleExpand}
        className="w-full p-3 flex items-center justify-between hover:bg-[rgb(var(--bg-hover))]/50 transition-colors"
      >
        <div className="flex items-center gap-3">
          <FileText className="w-4 h-4 text-[rgb(var(--text-muted))]" />
          <div className="text-left">
            <span className="text-xs font-medium text-[rgb(var(--text-primary))]">{entry.slug}</span>
            <span className="text-[10px] text-[rgb(var(--text-muted))] ml-2">{entry.file}</span>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-[10px] text-[rgb(var(--text-muted))]">{entry.grade}</span>
          <HealthBadge score={entry.score} />
          <ChevronDown className={cn(
            "w-3.5 h-3.5 text-[rgb(var(--text-muted))] transition-transform duration-200",
            expanded && "rotate-180"
          )} />
        </div>
      </button>

      {/* Expandable detail panel */}
      <AnimatePresence>
        {expanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.25, ease: "easeInOut" }}
            className="overflow-hidden"
          >
            <div className="px-4 pb-4 pt-1 border-t border-[rgb(var(--border-subtle))]">
              {loading ? (
                <div className="flex items-center justify-center py-6 gap-2">
                  <Loader2 className="w-4 h-4 text-violet-400 animate-spin" />
                  <span className="text-xs text-[rgb(var(--text-muted))]">Analyzing...</span>
                </div>
              ) : detail ? (
                <div className="space-y-1 mt-2">
                  {/* Summary badges */}
                  <div className="flex items-center gap-3 mb-3">
                    <span className="text-[10px] text-[rgb(var(--text-muted))]">
                      {detail.words} words
                    </span>
                    <span className="text-[10px] text-[rgb(var(--text-muted))]">•</span>
                    <span className="text-[10px] text-emerald-400">
                      {detail.breakdown.filter(b => b.status === "pass").length} passed
                    </span>
                    <span className="text-[10px] text-red-400">
                      {detail.breakdown.filter(b => b.status === "fail").length} failed
                    </span>
                    <span className="text-[10px] text-[rgb(var(--text-muted))]">•</span>
                    <span className="text-[10px] text-red-400 font-medium">
                      {detail.breakdown.filter(b => b.status === "fail" && b.priority === "high").length} high-priority issues
                    </span>
                  </div>

                  {/* Criteria list */}
                  <div className="space-y-0.5">
                    {detail.breakdown.map((c, i) => (
                      <CriterionRow key={c.criterion} c={c} index={i} />
                    ))}
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-2 py-4">
                  <Info className="w-4 h-4 text-[rgb(var(--text-muted))]" />
                  <span className="text-xs text-[rgb(var(--text-muted))]">
                    Could not load breakdown for this page.
                  </span>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

// ── Main Health Tab ──────────────────────────────────────────────
export function HealthTab({ health, lang }: { health: DocsHealthEntry[]; lang: string }) {
  const [filter, setFilter] = useState<"all" | "excellent" | "good" | "needs-work" | "poor">("all");

  const filtered = health.filter(h => {
    if (filter === "all") return true;
    if (filter === "excellent") return h.score >= 90;
    if (filter === "good") return h.score >= 70 && h.score < 90;
    if (filter === "needs-work") return h.score >= 50 && h.score < 70;
    if (filter === "poor") return h.score < 50;
    return true;
  });

  const counts = {
    excellent: health.filter(h => h.score >= 90).length,
    good: health.filter(h => h.score >= 70 && h.score < 90).length,
    needsWork: health.filter(h => h.score >= 50 && h.score < 70).length,
    poor: health.filter(h => h.score < 50).length,
  };

  const filters: Array<{ key: typeof filter; label: string; count: number; color: string }> = [
    { key: "all", label: "All", count: health.length, color: "text-[rgb(var(--text-primary))]" },
    { key: "excellent", label: "Excellent", count: counts.excellent, color: "text-emerald-400" },
    { key: "good", label: "Good", count: counts.good, color: "text-amber-400" },
    { key: "needs-work", label: "Needs Work", count: counts.needsWork, color: "text-orange-400" },
    { key: "poor", label: "Poor", count: counts.poor, color: "text-red-400" },
  ];

  return (
    <div className="space-y-4">
      {/* Header with filter pills */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <h2 className="text-sm font-semibold text-[rgb(var(--text-primary))]">
          Page Health Scores — {lang.toUpperCase()} ({health.length} pages)
        </h2>
        <div className="flex items-center gap-1 p-1 glass-card">
          {filters.map(f => (
            <button
              key={f.key}
              onClick={() => setFilter(f.key)}
              className={cn(
                "px-3 py-1.5 rounded-md text-[11px] font-medium transition-all flex items-center gap-1.5",
                filter === f.key
                  ? "bg-[rgb(var(--accent-primary))] text-white shadow-md"
                  : "text-[rgb(var(--text-muted))] hover:text-[rgb(var(--text-primary))]"
              )}
            >
              <span>{f.label}</span>
              <span className={cn("text-[9px] opacity-60", filter === f.key && "opacity-80")}>
                {f.count}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Tip */}
      <div className="flex items-center gap-2 text-[11px] text-[rgb(var(--text-muted))]">
        <Info className="w-3.5 h-3.5 shrink-0 text-violet-400" />
        Click any row to expand a 10-criterion diagnostic breakdown with actionable suggestions.
      </div>

      {/* Health rows */}
      <div className="space-y-2">
        {filtered.map((h, i) => (
          <HealthRow key={h.slug} entry={h} lang={lang} index={i} />
        ))}
        {filtered.length === 0 && (
          <div className="flex flex-col items-center py-12 text-[rgb(var(--text-muted))]">
            <AlertTriangle className="w-8 h-8 mb-3 opacity-30" />
            <p className="text-xs">
              {health.length === 0
                ? "No health data available. Run sync first."
                : "No pages match the selected filter."}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
