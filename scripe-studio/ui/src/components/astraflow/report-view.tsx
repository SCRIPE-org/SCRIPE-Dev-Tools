"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Search,
  Download,
  AlertTriangle,
  Info,
  XCircle,
  ChevronLeft,
  ChevronRight,
  Copy,
  Check,
  ChevronDown,
  ChevronUp,
  FileCode,
  Layers,
  ArrowUpDown,
  Filter,
  FileJson,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import {
  decodeAstraFlowString,
  downloadText,
  moduleOf,
  shortPath,
  toCsv,
  type AfFinding,
  type AfItem,
  type AfReport,
} from "./af-types";

const PAGE_SIZE = 25;

const SEVERITY_STYLE: Record<string, { icon: typeof Info; cls: string; bg: string }> = {
  fatal: { icon: XCircle, cls: "text-red-400", bg: "bg-red-500/10 border-red-500/20" },
  error: { icon: XCircle, cls: "text-red-400", bg: "bg-red-500/10 border-red-500/20" },
  warning: { icon: AlertTriangle, cls: "text-amber-400", bg: "bg-amber-500/10 border-amber-500/20" },
  info: { icon: Info, cls: "text-sky-400", bg: "bg-sky-500/10 border-sky-500/20" },
};

const MODULE_COLORS: Record<string, { badge: string; text: string; dot: string }> = {
  Identity: { badge: "bg-purple-500/10 border-purple-500/30 text-purple-400", text: "text-purple-400", dot: "bg-purple-400" },
  CRM: { badge: "bg-sky-500/10 border-sky-500/30 text-sky-400", text: "text-sky-400", dot: "bg-sky-400" },
  Venue: { badge: "bg-emerald-500/10 border-emerald-500/30 text-emerald-400", text: "text-emerald-400", dot: "bg-emerald-400" },
  Finance: { badge: "bg-amber-500/10 border-amber-500/30 text-amber-400", text: "text-amber-400", dot: "bg-amber-400" },
  WorkManagement: { badge: "bg-teal-500/10 border-teal-500/30 text-teal-400", text: "text-teal-400", dot: "bg-teal-400" },
  Hrms: { badge: "bg-rose-500/10 border-rose-500/30 text-rose-400", text: "text-rose-400", dot: "bg-rose-400" },
  Compliance: { badge: "bg-indigo-500/10 border-indigo-500/30 text-indigo-400", text: "text-indigo-400", dot: "bg-indigo-400" },
  Plugins: { badge: "bg-cyan-500/10 border-cyan-500/30 text-cyan-400", text: "text-cyan-400", dot: "bg-cyan-400" },
  Core: { badge: "bg-orange-500/10 border-orange-500/30 text-orange-400", text: "text-orange-400", dot: "bg-orange-400" },
  Host: { badge: "bg-blue-500/10 border-blue-500/30 text-blue-400", text: "text-blue-400", dot: "bg-blue-400" },
  Other: { badge: "bg-slate-500/10 border-slate-500/30 text-slate-400", text: "text-slate-400", dot: "bg-slate-400" },
};

const TYPE_COLORS: Record<string, string> = {
  "request-handler": "border-blue-500/30 bg-blue-500/10 text-blue-400",
  "notification-handler": "border-purple-500/30 bg-purple-500/10 text-purple-400",
  "mapping-rule": "border-emerald-500/30 bg-emerald-500/10 text-emerald-400",
  "projection": "border-amber-500/30 bg-amber-500/10 text-amber-400",
  "stream-handler": "border-teal-500/30 bg-teal-500/10 text-teal-400",
};

/** Formats C# signature without awkward line-breaks. */
function CSharpSignature({ raw }: { raw?: string | null }) {
  if (!raw) {
    return <span className="text-[rgb(var(--text-muted))] italic">none</span>;
  }
  const clean = decodeAstraFlowString(raw)
    .replace(/^\s*[:=]\s*/, "")
    .replace(/^public\s+sealed\s+class\s+/, "")
    .replace(/^\)\s*:\s*/, "");

  const match = /^(\w+)<(.*)>$/.exec(clean);
  if (match) {
    const [, iface, generics] = match;
    const parts = generics.split(/,\s*(?![^<]*>)/);

    return (
      <div className="font-mono text-xs space-y-0.5 max-w-lg">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-[rgb(var(--accent-primary))] font-semibold text-[11px]">
            {iface}
          </span>
          <span className="text-[rgb(var(--text-muted))] text-[11px]">&lt;</span>
          <span className="font-semibold text-[rgb(var(--text-primary))] text-[11px]">
            {parts[0]}
          </span>
          {parts.length > 1 && (
            <>
              <span className="text-[rgb(var(--text-muted))] text-[11px]">,</span>
              <span className="text-emerald-400 font-semibold text-[11px]">
                {parts.slice(1).join(", ")}
              </span>
            </>
          )}
          <span className="text-[rgb(var(--text-muted))] text-[11px]">&gt;</span>
        </div>
      </div>
    );
  }

  return (
    <span className="font-mono text-xs text-[rgb(var(--text-secondary))] break-words line-clamp-2" title={clean}>
      {clean}
    </span>
  );
}

function parseItemId(id: string): { name: string; line?: string } {
  const parts = id.split(":");
  if (parts.length >= 2) {
    const name = parts[0].replace(/\.cs$/i, "");
    const line = parts[1] !== "??" ? parts[1] : undefined;
    return { name, line };
  }
  return { name: id };
}

function Findings({ findings }: { findings: AfFinding[] }) {
  if (findings.length === 0) return null;
  return (
    <section aria-label="Findings" className="rounded-xl border border-[rgb(var(--border-default))] overflow-hidden">
      <div className="flex items-center gap-2 bg-[rgb(var(--bg-inset))] px-4 py-2.5 border-b border-[rgb(var(--border-subtle))]">
        <AlertTriangle className="w-4 h-4 text-amber-400" />
        <h3 className="text-xs font-semibold text-[rgb(var(--text-primary))]">
          Architectural Findings ({findings.length})
        </h3>
      </div>
      <div className="divide-y divide-[rgb(var(--border-subtle))]">
        {findings.map((f, i) => {
          const s = SEVERITY_STYLE[f.severity] ?? SEVERITY_STYLE.info;
          const Icon = s.icon;
          return (
            <div key={`${f.code}-${i}`} className="flex items-start gap-3 p-3 bg-[rgb(var(--bg-surface))] text-xs">
              <span className={cn("inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold shrink-0", s.bg, s.cls)}>
                <Icon className="h-3.5 w-3.5" /> {f.code}
              </span>
              <div className="min-w-0 space-y-1">
                <div className="text-[rgb(var(--text-primary))] font-medium">{f.message}</div>
                <div className="text-[11px] font-mono text-[rgb(var(--text-muted))] truncate" title={f.subject}>
                  {f.subject}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

type SortField = "name" | "type" | "module";
type SortDir = "asc" | "desc";

export function ReportView({
  report,
  filenameBase,
}: {
  report: AfReport;
  filenameBase: string;
}) {
  const [active, setActive] = useState(report.sections[0]?.name ?? "");
  const [query, setQuery] = useState("");
  const [type, setType] = useState("all");
  const [module, setModule] = useState("all");
  const [kindFilter, setKindFilter] = useState<"all" | "commands" | "queries">("all");
  const [sortField, setSortField] = useState<SortField>("name");
  const [sortDir, setSortDir] = useState<SortDir>("asc");
  const [page, setPage] = useState(0);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    setActive(report.sections[0]?.name ?? "");
    setQuery("");
    setType("all");
    setModule("all");
    setKindFilter("all");
    setPage(0);
    setExpandedId(null);
  }, [report]);

  useEffect(() => {
    setPage(0);
  }, [active, query, type, module, kindFilter, sortField, sortDir]);

  const section = report.sections.find((s) => s.name === active);
  const items = section?.items ?? [];
  const types = useMemo(() => ["all", ...new Set(items.map((i) => i.type))], [items]);
  const modules = useMemo(
    () => ["all", ...[...new Set(items.map((i) => moduleOf(i.source)))].sort()],
    [items]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const result = items.filter((i) => {
      const matchType = type === "all" || i.type === type;
      const matchMod = module === "all" || moduleOf(i.source) === module;
      const decodedDetail = decodeAstraFlowString(i.detail ?? "");

      // Kind filter (commands vs queries)
      let matchKind = true;
      if (kindFilter === "commands") {
        matchKind = i.id.includes("Command") || decodedDetail.includes("Command");
      } else if (kindFilter === "queries") {
        matchKind = i.id.includes("Query") || decodedDetail.includes("Query");
      }

      const matchQuery =
        !q ||
        i.id.toLowerCase().includes(q) ||
        i.source.toLowerCase().includes(q) ||
        decodedDetail.toLowerCase().includes(q);

      return matchType && matchMod && matchKind && matchQuery;
    });

    // Sort items
    result.sort((a, b) => {
      let cmp = 0;
      if (sortField === "name") {
        cmp = parseItemId(a.id).name.localeCompare(parseItemId(b.id).name);
      } else if (sortField === "type") {
        cmp = a.type.localeCompare(b.type);
      } else if (sortField === "module") {
        cmp = moduleOf(a.source).localeCompare(moduleOf(b.source));
      }
      return sortDir === "asc" ? cmp : -cmp;
    });

    return result;
  }, [items, query, type, module, kindFilter, sortField, sortDir]);

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDir("asc");
    }
  };

  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const rows: AfItem[] = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const total = report.sections.reduce((n, s) => n + s.items.length, 0);

  const copyText = (txt: string, label: string) => {
    navigator.clipboard.writeText(txt).then(() => toast.success(`${label} copied`));
  };

  const exportJson = () => {
    const jsonStr = JSON.stringify(filtered, null, 2);
    downloadText(`${filenameBase}-${section?.name ?? "items"}.json`, jsonStr, "application/json");
  };

  const selectCls =
    "rounded-lg border border-[rgb(var(--border-default))] bg-[rgb(var(--bg-base))] px-3 py-1.5 text-xs text-[rgb(var(--text-primary))] focus:outline-none focus:border-[rgb(var(--accent-primary))]";

  return (
    <div className="space-y-4">
      {/* Overview Stat Strip */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {report.sections.map((s) => {
          const isCurrent = active === s.name;
          return (
            <button
              key={s.name}
              type="button"
              role="tab"
              aria-selected={isCurrent}
              onClick={() => setActive(s.name)}
              className={cn(
                "flex items-center justify-between rounded-xl border p-4 text-left transition-all",
                isCurrent
                  ? "border-[rgb(var(--accent-primary))] bg-[rgb(var(--accent-primary))]/10 shadow-xs"
                  : "border-[rgb(var(--border-default))] bg-[rgb(var(--bg-surface))] hover:border-[rgb(var(--border-strong))]"
              )}
            >
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-[rgb(var(--text-muted))]">
                  {s.name}
                </div>
                <div className="text-2xl font-bold text-[rgb(var(--text-primary))] mt-0.5">
                  {s.items.length}
                </div>
              </div>
              <div
                className={cn(
                  "w-10 h-10 rounded-xl flex items-center justify-center font-bold text-xs",
                  isCurrent
                    ? "bg-[rgb(var(--accent-primary))] text-white"
                    : "bg-[rgb(var(--bg-inset))] text-[rgb(var(--text-muted))]"
                )}
              >
                {Math.round((s.items.length / Math.max(1, total)) * 100)}%
              </div>
            </button>
          );
        })}
      </div>

      {section && (
        <div className="space-y-3">
          {/* Controls Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-[rgb(var(--bg-surface))] rounded-xl border border-[rgb(var(--border-default))] p-3">
            <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[16rem]">
              <div className="relative flex-1 min-w-[12rem] max-w-sm">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[rgb(var(--text-muted))]" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Filter by class, command, return type…"
                  className="w-full rounded-lg border border-[rgb(var(--border-default))] bg-[rgb(var(--bg-base))] py-1.5 pl-9 pr-3 text-xs text-[rgb(var(--text-primary))] placeholder:text-[rgb(var(--text-muted))] focus:outline-none focus:border-[rgb(var(--accent-primary))]"
                />
              </div>

              {/* Kind Filters */}
              {active === "handlers" && (
                <div className="inline-flex rounded-lg border border-[rgb(var(--border-default))] p-0.5 bg-[rgb(var(--bg-base))]">
                  <button
                    type="button"
                    onClick={() => setKindFilter("all")}
                    className={cn(
                      "px-2.5 py-1 text-xs rounded-md font-medium transition-colors",
                      kindFilter === "all"
                        ? "bg-[rgb(var(--bg-surface))] text-[rgb(var(--text-primary))] font-semibold"
                        : "text-[rgb(var(--text-secondary))]"
                    )}
                  >
                    All
                  </button>
                  <button
                    type="button"
                    onClick={() => setKindFilter("commands")}
                    className={cn(
                      "px-2.5 py-1 text-xs rounded-md font-medium transition-colors",
                      kindFilter === "commands"
                        ? "bg-[rgb(var(--bg-surface))] text-[rgb(var(--text-primary))] font-semibold"
                        : "text-[rgb(var(--text-secondary))]"
                    )}
                  >
                    Commands
                  </button>
                  <button
                    type="button"
                    onClick={() => setKindFilter("queries")}
                    className={cn(
                      "px-2.5 py-1 text-xs rounded-md font-medium transition-colors",
                      kindFilter === "queries"
                        ? "bg-[rgb(var(--bg-surface))] text-[rgb(var(--text-primary))] font-semibold"
                        : "text-[rgb(var(--text-secondary))]"
                    )}
                  >
                    Queries
                  </button>
                </div>
              )}

              {types.length > 2 && (
                <select
                  aria-label="Filter by type"
                  value={type}
                  onChange={(e) => setType(e.target.value)}
                  className={selectCls}
                >
                  {types.map((t) => (
                    <option key={t} value={t}>
                      {t === "all" ? "All types" : t}
                    </option>
                  ))}
                </select>
              )}

              <select
                aria-label="Filter by module"
                value={module}
                onChange={(e) => setModule(e.target.value)}
                className={selectCls}
              >
                {modules.map((m) => (
                  <option key={m} value={m}>
                    {m === "all" ? "All modules" : m}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-xs text-[rgb(var(--text-muted))] font-mono">
                {filtered.length} of {items.length} items
              </span>
              <button
                type="button"
                onClick={() =>
                  downloadText(`${filenameBase}-${section.name}.csv`, toCsv(filtered), "text/csv")
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-[rgb(var(--border-default))] bg-[rgb(var(--bg-base))] px-3 py-1.5 text-xs font-semibold text-[rgb(var(--text-primary))] hover:bg-[rgb(var(--bg-inset))] transition-colors"
                title="Download CSV"
              >
                <Download className="h-3.5 w-3.5" /> CSV
              </button>
              <button
                type="button"
                onClick={exportJson}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[rgb(var(--border-default))] bg-[rgb(var(--bg-base))] px-3 py-1.5 text-xs font-semibold text-[rgb(var(--text-primary))] hover:bg-[rgb(var(--bg-inset))] transition-colors"
                title="Download JSON"
              >
                <FileJson className="h-3.5 w-3.5" /> JSON
              </button>
            </div>
          </div>

          {/* Interactive Table */}
          <div className="rounded-xl border border-[rgb(var(--border-default))] bg-[rgb(var(--bg-surface))] overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[rgb(var(--bg-inset))] border-b border-[rgb(var(--border-default))] text-[rgb(var(--text-muted))] uppercase text-[10px] tracking-wider">
                  <tr>
                    <th className="w-10 px-3 py-2.5 text-center">#</th>
                    <th
                      className="px-4 py-2.5 text-left font-semibold cursor-pointer hover:text-[rgb(var(--text-primary))]"
                      onClick={() => toggleSort("name")}
                    >
                      <div className="flex items-center gap-1">
                        <span>Element / Handler</span>
                        <ArrowUpDown className="w-3 h-3 opacity-60" />
                      </div>
                    </th>
                    <th
                      className="px-3 py-2.5 text-left font-semibold cursor-pointer hover:text-[rgb(var(--text-primary))]"
                      onClick={() => toggleSort("type")}
                    >
                      <div className="flex items-center gap-1">
                        <span>Type</span>
                        <ArrowUpDown className="w-3 h-3 opacity-60" />
                      </div>
                    </th>
                    <th
                      className="px-3 py-2.5 text-left font-semibold cursor-pointer hover:text-[rgb(var(--text-primary))]"
                      onClick={() => toggleSort("module")}
                    >
                      <div className="flex items-center gap-1">
                        <span>Module</span>
                        <ArrowUpDown className="w-3 h-3 opacity-60" />
                      </div>
                    </th>
                    <th className="px-4 py-2.5 text-left font-semibold">Contract Signature</th>
                    <th className="w-16 px-3 py-2.5 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[rgb(var(--border-subtle))]">
                  {rows.map((r, idx) => {
                    const parsed = parseItemId(r.id);
                    const mod = moduleOf(r.source);
                    const modColor = MODULE_COLORS[mod] ?? MODULE_COLORS.Other;
                    const typeColor = TYPE_COLORS[r.type] ?? "border-slate-500/30 bg-slate-500/10 text-slate-400";
                    const isExpanded = expandedId === r.id;

                    return (
                      <tr
                        key={r.id}
                        className={cn(
                          "group hover:bg-[rgb(var(--bg-inset))]/50 transition-colors align-top",
                          isExpanded && "bg-[rgb(var(--bg-inset))]/80"
                        )}
                      >
                        <td className="px-3 py-2.5 text-center text-[rgb(var(--text-muted))] font-mono text-[11px]">
                          {page * PAGE_SIZE + idx + 1}
                        </td>
                        <td className="px-4 py-2.5 font-mono">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-semibold text-[rgb(var(--text-primary))]">
                              {parsed.name}
                            </span>
                            {parsed.line && (
                              <span className="text-[10px] rounded px-1 py-0.5 bg-[rgb(var(--bg-inset))] text-[rgb(var(--text-muted))] font-mono">
                                :{parsed.line}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-[rgb(var(--text-muted))] font-sans flex items-center gap-1 mt-0.5">
                            <FileCode className="w-3 h-3 opacity-60" />
                            <span className="truncate max-w-xs" title={r.source}>
                              {shortPath(r.source)}
                            </span>
                          </div>
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <span
                            className={cn(
                              "inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium",
                              typeColor
                            )}
                          >
                            {r.type}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <span
                            className={cn(
                              "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-0.5 text-[11px] font-medium",
                              modColor.badge
                            )}
                          >
                            <span className={cn("w-1.5 h-1.5 rounded-full", modColor.dot)} />
                            {mod}
                          </span>
                        </td>
                        <td className="px-4 py-2.5">
                          <CSharpSignature raw={r.detail} />
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => copyText(r.source, "Source path")}
                              className="p-1 rounded text-[rgb(var(--text-muted))] hover:text-[rgb(var(--text-primary))] hover:bg-[rgb(var(--bg-base))] transition-colors"
                              title="Copy source path"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setExpandedId(isExpanded ? null : r.id)}
                              className="p-1 rounded text-[rgb(var(--text-muted))] hover:text-[rgb(var(--text-primary))] hover:bg-[rgb(var(--bg-base))] transition-colors"
                              title={isExpanded ? "Collapse" : "Expand details"}
                            >
                              {isExpanded ? (
                                <ChevronUp className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {rows.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-[rgb(var(--text-muted))]">
                        <Layers className="w-6 h-6 mx-auto mb-2 opacity-40" />
                        No architectural elements match your search criteria.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            {pages > 1 && (
              <div className="flex items-center justify-between border-t border-[rgb(var(--border-default))] px-4 py-2.5 bg-[rgb(var(--bg-inset))] text-xs text-[rgb(var(--text-secondary))]">
                <span>
                  Showing {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, filtered.length)} of{" "}
                  {filtered.length} elements
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-label="Previous page"
                    disabled={page === 0}
                    onClick={() => setPage((p) => p - 1)}
                    className="rounded-md border border-[rgb(var(--border-default))] p-1 text-[rgb(var(--text-primary))] disabled:opacity-40 hover:bg-[rgb(var(--bg-base))]"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <span className="font-mono text-xs px-2">
                    {page + 1} / {pages}
                  </span>
                  <button
                    type="button"
                    aria-label="Next page"
                    disabled={page >= pages - 1}
                    onClick={() => setPage((p) => p + 1)}
                    className="rounded-md border border-[rgb(var(--border-default))] p-1 text-[rgb(var(--text-primary))] disabled:opacity-40 hover:bg-[rgb(var(--bg-base))]"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Findings */}
      <Findings findings={report.findings} />
    </div>
  );
}
