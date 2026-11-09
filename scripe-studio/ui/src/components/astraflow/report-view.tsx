"use client";

import { useEffect, useMemo, useState } from "react";
import { Search, Download, AlertTriangle, Info, XCircle, ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { downloadText, moduleOf, shortPath, toCsv, type AfFinding, type AfItem, type AfReport } from "./af-types";

const PAGE_SIZE = 50;

const SEVERITY_STYLE: Record<string, { icon: typeof Info; cls: string }> = {
  fatal: { icon: XCircle, cls: "text-red-500" },
  error: { icon: XCircle, cls: "text-red-500" },
  warning: { icon: AlertTriangle, cls: "text-amber-500" },
  info: { icon: Info, cls: "text-sky-500" },
};

const STATUS_STYLE: Record<string, string> = {
  ok: "border-emerald-500/40 text-emerald-500",
  empty: "border-amber-500/40 text-amber-500",
  candidates: "border-amber-500/40 text-amber-500",
  changed: "border-amber-500/40 text-amber-500",
  error: "border-red-500/40 text-red-500",
};

function Findings({ findings }: { findings: AfFinding[] }) {
  if (findings.length === 0) return null;
  return (
    <section aria-label="Findings" className="rounded-lg border border-[rgb(var(--border-default))]">
      <h3 className="px-3 py-2 text-xs font-semibold text-[rgb(var(--text-primary))] border-b border-[rgb(var(--border-subtle))]">Findings ({findings.length})</h3>
      <ul>
        {findings.map((f, i) => {
          const s = SEVERITY_STYLE[f.severity] ?? SEVERITY_STYLE.info;
          const Icon = s.icon;
          return (
            <li key={`${f.code}-${i}`} className="flex items-start gap-2 px-3 py-2 border-b last:border-b-0 border-[rgb(var(--border-subtle))]">
              <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", s.cls)} aria-label={f.severity} />
              <div className="min-w-0">
                <div className="text-xs text-[rgb(var(--text-primary))]"><span className="font-mono font-semibold">{f.code}</span> {f.message}</div>
                <div className="truncate text-[11px] font-mono text-[rgb(var(--text-muted))]" title={f.subject}>{f.subject}</div>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function ReportView({ report, filenameBase }: { report: AfReport; filenameBase: string }) {
  const [active, setActive] = useState(report.sections[0]?.name ?? "");
  const [query, setQuery] = useState("");
  const [type, setType] = useState("all");
  const [module, setModule] = useState("all");
  const [page, setPage] = useState(0);

  useEffect(() => { setActive(report.sections[0]?.name ?? ""); setQuery(""); setType("all"); setModule("all"); setPage(0); }, [report]);
  useEffect(() => { setPage(0); }, [active, query, type, module]);

  const section = report.sections.find((s) => s.name === active);
  const items = section?.items ?? [];
  const types = useMemo(() => ["all", ...new Set(items.map((i) => i.type))], [items]);
  const modules = useMemo(() => ["all", ...[...new Set(items.map((i) => moduleOf(i.source)))].sort()], [items]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((i) =>
      (type === "all" || i.type === type) &&
      (module === "all" || moduleOf(i.source) === module) &&
      (q === "" || `${i.id} ${i.source} ${i.detail ?? ""}`.toLowerCase().includes(q)));
  }, [items, query, type, module]);

  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const rows: AfItem[] = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const total = report.sections.reduce((n, s) => n + s.items.length, 0);

  const selectCls = "rounded-md border border-[rgb(var(--border-default))] bg-[rgb(var(--bg-base))] px-2 py-1.5 text-xs text-[rgb(var(--text-primary))]";

  return (
    <div className="space-y-4">
      {/* Header facts */}
      <div className="flex flex-wrap items-center gap-3 text-xs text-[rgb(var(--text-secondary))]">
        <span className={cn("rounded-full border px-2.5 py-0.5 font-semibold", STATUS_STYLE[report.status] ?? "border-[rgb(var(--border-default))]")}>{report.status}</span>
        <span>{total} items</span>
        <span className="truncate font-mono" title={report.path}>{shortPath(report.path)}</span>
        <span>{new Date(report.timestamp).toLocaleString()}</span>
      </div>

      {/* Section cards double as tabs */}
      {report.sections.length > 0 && (
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Report sections">
          {report.sections.map((s) => (
            <button key={s.name} type="button" role="tab" aria-selected={active === s.name} onClick={() => setActive(s.name)}
              className={cn("min-w-[8rem] rounded-lg border px-3 py-2 text-left transition-colors",
                active === s.name ? "border-[rgb(var(--accent-primary))] bg-[rgb(var(--accent-primary))]/10" : "border-[rgb(var(--border-default))] hover:bg-[rgb(var(--bg-inset))]")}>
              <div className="text-[11px] uppercase tracking-wide text-[rgb(var(--text-muted))]">{s.name}</div>
              <div className="text-xl font-semibold text-[rgb(var(--text-primary))]">{s.items.length}</div>
            </button>
          ))}
        </div>
      )}

      {section && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative">
              <span className="sr-only">Search items</span>
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[rgb(var(--text-muted))]" />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search id, file or detail"
                className="w-64 rounded-md border border-[rgb(var(--border-default))] bg-[rgb(var(--bg-base))] py-1.5 pl-8 pr-2 text-xs text-[rgb(var(--text-primary))] placeholder:text-[rgb(var(--text-muted))] focus:outline-none focus:border-[rgb(var(--accent-primary))]" />
            </label>
            {types.length > 2 && (
              <select aria-label="Filter by type" value={type} onChange={(e) => setType(e.target.value)} className={selectCls}>
                {types.map((t) => <option key={t} value={t}>{t === "all" ? "All types" : t}</option>)}
              </select>
            )}
            <select aria-label="Filter by module" value={module} onChange={(e) => setModule(e.target.value)} className={selectCls}>
              {modules.map((m) => <option key={m} value={m}>{m === "all" ? "All modules" : m}</option>)}
            </select>
            <span className="text-xs text-[rgb(var(--text-muted))]">{filtered.length} of {items.length}</span>
            <button type="button" onClick={() => downloadText(`${filenameBase}-${section.name}.csv`, toCsv(filtered), "text/csv")}
              className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-[rgb(var(--border-default))] px-2.5 py-1.5 text-xs text-[rgb(var(--text-primary))] hover:bg-[rgb(var(--bg-inset))]">
              <Download className="h-3.5 w-3.5" /> CSV ({filtered.length})
            </button>
          </div>

          <div className="overflow-auto rounded-lg border border-[rgb(var(--border-default))]">
            <table className="w-full text-xs">
              <caption className="sr-only">{section.name}</caption>
              <thead className="bg-[rgb(var(--bg-inset))]">
                <tr>
                  {["Item", "Type", "Module", "Source", "Detail"].map((h) => <th key={h} scope="col" className="px-3 py-2 text-left font-semibold text-[rgb(var(--text-primary))]">{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-t border-[rgb(var(--border-subtle))] align-top">
                    <td className="px-3 py-1.5 font-mono text-[rgb(var(--text-primary))] whitespace-nowrap">{r.id}</td>
                    <td className="px-3 py-1.5 text-[rgb(var(--text-secondary))] whitespace-nowrap">{r.type}</td>
                    <td className="px-3 py-1.5 text-[rgb(var(--text-secondary))] whitespace-nowrap">{moduleOf(r.source)}</td>
                    <td className="px-3 py-1.5 font-mono text-[rgb(var(--text-muted))] max-w-[16rem] truncate" title={r.source}>{shortPath(r.source)}</td>
                    <td className="px-3 py-1.5 font-mono text-[rgb(var(--text-secondary))] max-w-[28rem] truncate" title={r.detail ?? ""}>{r.detail ?? ""}</td>
                  </tr>
                ))}
                {rows.length === 0 && <tr><td colSpan={5} className="px-3 py-6 text-center text-[rgb(var(--text-muted))]">No items match.</td></tr>}
              </tbody>
            </table>
          </div>

          {pages > 1 && (
            <div className="flex items-center justify-end gap-2 text-xs text-[rgb(var(--text-secondary))]">
              <button type="button" aria-label="Previous page" disabled={page === 0} onClick={() => setPage((p) => p - 1)} className="rounded-md border border-[rgb(var(--border-default))] p-1.5 disabled:opacity-40"><ChevronLeft className="h-3.5 w-3.5" /></button>
              Page {page + 1} of {pages}
              <button type="button" aria-label="Next page" disabled={page >= pages - 1} onClick={() => setPage((p) => p + 1)} className="rounded-md border border-[rgb(var(--border-default))] p-1.5 disabled:opacity-40"><ChevronRight className="h-3.5 w-3.5" /></button>
            </div>
          )}
        </div>
      )}

      {report.sections.length === 0 && report.findings.length === 0 && (
        <p className="text-sm text-[rgb(var(--text-muted))]">Nothing to show for this path.</p>
      )}
      <Findings findings={report.findings} />
    </div>
  );
}
