"use client";
import { motion } from "framer-motion";
import { cn } from "@/lib/utils";
import { FileText, FolderTree } from "lucide-react";
import { useState } from "react";

export function StatCard({ icon: Icon, label, value, accent, delay = 0 }: {
  icon: any; label: string; value: string | number; accent: string; delay?: number;
}) {
  return (
    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
      transition={{ delay, duration: 0.4 }} className="glass-card p-5 flex items-center gap-4">
      <div className={cn("w-11 h-11 rounded-xl flex items-center justify-center shrink-0", accent)}>
        <Icon className="w-5 h-5 text-white" />
      </div>
      <div>
        <p className="text-2xl font-bold text-[rgb(var(--text-primary))]">{value}</p>
        <p className="text-xs text-[rgb(var(--text-muted))]">{label}</p>
      </div>
    </motion.div>
  );
}

export function ActionBtn({ icon: Icon, title, desc, accent, onClick, disabled = false, delay = 0 }: {
  icon: any; title: string; desc: string; accent: string; onClick: () => void; disabled?: boolean; delay?: number;
}) {
  return (
    <motion.button initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
      transition={{ delay, duration: 0.4 }} whileHover={disabled ? {} : { y: -2 }}
      onClick={onClick} disabled={disabled}
      className={cn(
        "glass-card p-4 text-left w-full flex items-start gap-3 transition-all",
        disabled ? "opacity-50 cursor-not-allowed" : "hover:border-[rgb(var(--accent-primary))]"
      )}>
      <div className={cn("w-9 h-9 rounded-lg flex items-center justify-center shrink-0", accent)}>
        <Icon className="w-4 h-4 text-white" />
      </div>
      <div>
        <h3 className="text-sm font-semibold text-[rgb(var(--text-primary))]">{title}</h3>
        <p className="text-[11px] text-[rgb(var(--text-muted))] mt-0.5">{desc}</p>
      </div>
    </motion.button>
  );
}

export function HealthBadge({ score }: { score: number }) {
  const color = score >= 90 ? "text-emerald-400" : score >= 70 ? "text-amber-400" : "text-red-400";
  const bg = score >= 90 ? "bg-emerald-500/10" : score >= 70 ? "bg-amber-500/10" : "bg-red-500/10";
  return <span className={cn("px-2 py-0.5 rounded-full text-xs font-bold", color, bg)}>{score}</span>;
}

export function HealthBar({ label, count, total, color }: { label: string; count: number; total: number; color: string }) {
  const pct = total > 0 ? Math.round((count / total) * 100) : 0;
  return (
    <div className="flex items-center gap-3 text-xs">
      <span className={cn("w-2 h-2 rounded-full shrink-0", color)} />
      <span className="text-[rgb(var(--text-muted))] w-20">{label}</span>
      <div className="flex-1 h-2 bg-[rgb(var(--bg-inset))] rounded-full overflow-hidden">
        <div className={cn("h-full rounded-full transition-all", color)} style={{ width: `${pct}%` }} />
      </div>
      <span className="text-[rgb(var(--text-primary))] font-bold w-8 text-right">{count}</span>
    </div>
  );
}

export function LangSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const langs = [
    { code: "en", label: "English", flag: "🇺🇸" }, { code: "ar", label: "Arabic", flag: "🇸🇦" },
    { code: "fr", label: "French", flag: "🇫🇷" }, { code: "ru", label: "Russian", flag: "🇷🇺" },
    { code: "zh", label: "Chinese", flag: "🇨🇳" }, { code: "es", label: "Spanish", flag: "🇪🇸" },
    { code: "de", label: "German", flag: "🇩🇪" }, { code: "all", label: "All Languages", flag: "🌐" },
  ];
  const current = langs.find(l => l.code === value) || langs[0];
  return (
    <div className="relative">
      <button onClick={() => setOpen(!open)}
        className="glass-card px-3 py-2 text-xs flex items-center gap-2 hover:border-[rgb(var(--accent-primary))] transition-all min-w-[140px] justify-between">
        <span className="flex items-center gap-1.5">
          <span>{current.flag}</span>
          <span className="text-[rgb(var(--text-primary))] font-medium">{current.label} ({current.code})</span>
        </span>
        <svg className={cn("w-3 h-3 text-[rgb(var(--text-muted))] transition-transform", open && "rotate-180")}
          fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" /></svg>
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute right-0 top-full mt-1 z-50 bg-[#0B0D14] p-1 min-w-[180px] shadow-2xl border border-[rgb(var(--border-primary))] rounded-lg overflow-hidden">
            {langs.map(l => (
              <button key={l.code} onClick={() => { onChange(l.code); setOpen(false); }}
                className={cn(
                  "w-full text-left px-3 py-2 text-xs rounded-md flex items-center gap-2 transition-colors",
                  l.code === value
                    ? "bg-[rgb(var(--accent-primary))]/15 text-[rgb(var(--accent-primary))]"
                    : "text-[rgb(var(--text-secondary))] hover:bg-[rgb(var(--bg-hover))] hover:text-[rgb(var(--text-primary))]"
                )}>
                <span>{l.flag}</span>
                <span className="font-medium">{l.label}</span>
                <span className="text-[rgb(var(--text-muted))] ml-auto">{l.code}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export function TreeView({ nodes, onFileClick, selectedFile, depth }: {
  nodes: any[]; onFileClick: (p: string) => void; selectedFile: string | null; depth: number;
}) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  return (
    <div className="space-y-0.5" style={{ paddingLeft: depth * 12 }}>
      {nodes.map(node => (
        <div key={node.path}>
          {node.type === "dir" ? (
            <>
              <button onClick={() => setExpanded(p => ({ ...p, [node.path]: !p[node.path] }))}
                className="flex items-center gap-1.5 w-full text-left py-1 px-1.5 rounded hover:bg-[rgb(var(--bg-hover))] transition-colors">
                <FolderTree className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span className="text-xs text-[rgb(var(--text-secondary))] truncate">{node.name}</span>
              </button>
              {expanded[node.path] && node.children && (
                <TreeView nodes={node.children} onFileClick={onFileClick} selectedFile={selectedFile} depth={depth + 1} />
              )}
            </>
          ) : (
            <button onClick={() => onFileClick(node.path)}
              className={cn(
                "flex items-center gap-1.5 w-full text-left py-1 px-1.5 rounded transition-colors",
                selectedFile === node.path
                  ? "bg-[rgb(var(--accent-primary))]/10 text-[rgb(var(--accent-primary))]"
                  : "hover:bg-[rgb(var(--bg-hover))] text-[rgb(var(--text-muted))]"
              )}>
              <FileText className="w-3.5 h-3.5 shrink-0" />
              <span className="text-xs truncate">{node.name}</span>
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
