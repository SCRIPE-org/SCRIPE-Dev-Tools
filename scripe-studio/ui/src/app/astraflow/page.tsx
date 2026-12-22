"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  Workflow,
  Download,
  Copy,
  Play,
  SquareTerminal,
  RefreshCcw,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  WifiOff,
  PackageCheck,
  Loader2,
  Check,
  CircleDot,
  Network,
  Bookmark,
  Stethoscope,
  Wrench,
  Search,
  FileCode,
  ShieldCheck,
  Terminal,
  FileJson,
  ChevronDown,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import {
  engineApi,
  type AstraFlowStatus,
  type AstraFlowCommandSpec,
  type AstraFlowPreview,
  type AstraFlowRunRequest,
} from "@/lib/engine-client";
import { useEngine } from "@/hooks/use-engine";
import { useRunCommand } from "@/hooks/use-run-command";
import { ConfirmationDialog } from "@/components/confirmation-dialog";
import { GraphViewer } from "@/components/astraflow/graph-viewer";
import { ReportView } from "@/components/astraflow/report-view";
import { BaselinesPanel, DoctorPanel, ExportCard } from "@/components/astraflow/workflow-panels";
import {
  decodeAstraFlowString,
  downloadText,
  moduleOf,
  parseReport,
  parseSarif,
  shortPath,
  type SarifReport,
  type AfReport,
} from "@/components/astraflow/af-types";

type CommandName = AstraFlowCommandSpec["name"];
type Tab = "workbench" | "graph" | "baselines" | "doctor";

const SCOPE_PRESETS = [
  { label: "Whole Backend", value: "SCRIPE-Backend", icon: "🌐", hint: "All 86 projects" },
  { label: "Core", value: "SCRIPE-Backend/src/Core", icon: "⚡", hint: "Kernel & Shared Application" },
  { label: "Venue", value: "SCRIPE-Backend/src/Modules/Venue", icon: "🏟️", hint: "Courts, Bookings, Resources" },
  { label: "Identity", value: "SCRIPE-Backend/src/Modules/Identity", icon: "👤", hint: "Auth, Customer Accounts, Roles, PBAC" },
  { label: "CRM", value: "SCRIPE-Backend/src/Modules/CRM", icon: "💼", hint: "Leads, Pipelines, Deals" },
  { label: "Finance", value: "SCRIPE-Backend/src/Modules/Finance", icon: "💳", hint: "Billing, Invoices, Subscriptions" },
  { label: "Work Management", value: "SCRIPE-Backend/src/Modules/WorkManagement", icon: "📋", hint: "Tasks, Projects, Stages" },
  { label: "HRMS", value: "SCRIPE-Backend/src/Modules/Hrms", icon: "👥", hint: "Employees, Shifts, Leaves" },
  { label: "Compliance", value: "SCRIPE-Backend/src/Modules/Compliance", icon: "🛡️", hint: "Regulations, Consents, Audit" },
  { label: "Plugins", value: "SCRIPE-Backend/src/Modules/Plugins", icon: "🔌", hint: "Integrations & Extensions" },
] as const;

const DEFAULT_OUTPUT: Partial<Record<CommandName, string>> = {
  inspect: "json",
  validate: "json",
  report: "json",
  scan: "json",
  diff: "json",
};

interface FormState {
  kind: string;
  path: string;
  isCustomPath: boolean;
  before: string;
  after: string;
  output: string;
  detail: boolean;
}

const emptyForm = (command: CommandName): FormState => ({
  kind: "",
  path: "SCRIPE-Backend",
  isCustomPath: false,
  before: "",
  after: "",
  output: DEFAULT_OUTPUT[command] ?? "json",
  detail: false,
});

function buildCliPreview(command: CommandName, f: FormState): string {
  const parts = ["scripe", "astraflow", command];
  if (command === "inspect" && f.kind) parts.push(f.kind);
  if (command === "diff") {
    parts.push(f.before || "<before.json>", f.after || "<after.json>");
  } else if (f.path) {
    parts.push(f.path);
  }
  if (f.output) parts.push("-o", f.output);
  if (command === "inspect" && f.detail) parts.push("--detail");
  return parts.join(" ");
}

function Segmented({
  options,
  value,
  onChange,
  label,
}: {
  options: readonly string[] | string[];
  value: string;
  onChange: (v: string) => void;
  label: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="inline-flex rounded-lg border border-[rgb(var(--border-default))] p-0.5 bg-[rgb(var(--bg-inset))]"
    >
      {options.map((o) => (
        <button
          key={o}
          type="button"
          role="radio"
          aria-checked={value === o}
          onClick={() => onChange(o)}
          className={cn(
            "px-3 py-1 text-xs rounded-md font-medium transition-colors",
            value === o
              ? "bg-[rgb(var(--bg-surface))] text-[rgb(var(--text-primary))] font-semibold shadow-xs"
              : "text-[rgb(var(--text-secondary))] hover:text-[rgb(var(--text-primary))]"
          )}
        >
          {o}
        </button>
      ))}
    </div>
  );
}

function ScopeSelector({
  value,
  onChange,
  isCustom,
  onCustomToggle,
}: {
  value: string;
  onChange: (val: string) => void;
  isCustom: boolean;
  onCustomToggle: (custom: boolean) => void;
}) {
  const [detectedModules, setDetectedModules] = useState<{ name: string; entityCount?: number }[]>([]);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [moduleSearch, setModuleSearch] = useState("");
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Auto-detect modules dynamically from backend solution via engineApi
  useEffect(() => {
    let mounted = true;
    engineApi
      .getModules()
      .then((data) => {
        if (mounted && Array.isArray(data) && data.length > 0) {
          setDetectedModules(
            data.map((m) => ({
              name: m.name,
              entityCount: m.entityCount ?? (Array.isArray(m.entities) ? m.entities.length : undefined),
            }))
          );
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  // Close dropdown on click outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    if (dropdownOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [dropdownOpen]);

  // Primary 8 modules shown as quick-access chips
  const PRIMARY_NAMES = ["Core", "Venue", "Identity", "CRM", "Finance", "WorkManagement", "Hrms", "Compliance"];
  
  // All combined module names
  const allModuleNames = useMemo(() => {
    const names = new Set(PRIMARY_NAMES);
    for (const m of detectedModules) names.add(m.name);
    // Add known standard modules if not already detected
    for (const p of SCOPE_PRESETS) {
      if (p.label !== "Whole Backend") names.add(p.label.replace(/\s+/g, ""));
    }
    return Array.from(names);
  }, [detectedModules]);

  const primaryModules = allModuleNames.filter((name) => PRIMARY_NAMES.includes(name));
  const moreModules = allModuleNames.filter((name) => !PRIMARY_NAMES.includes(name));

  const filteredMore = useMemo(() => {
    const q = moduleSearch.trim().toLowerCase();
    if (!q) return moreModules;
    return moreModules.filter((name) => name.toLowerCase().includes(q));
  }, [moreModules, moduleSearch]);

  // Active module derivation
  const activeModuleName = useMemo(() => {
    if (value === "SCRIPE-Backend") return null;
    const match = /Modules\/([^/]+)/.exec(value);
    if (match) return match[1];
    if (value.includes("/Core")) return "Core";
    return null;
  }, [value]);

  const moduleIcon = (name: string) => {
    const icons: Record<string, string> = {
      Core: "⚡",
      Venue: "🏟️",
      Identity: "👤",
      CRM: "💼",
      Finance: "💳",
      WorkManagement: "📋",
      Hrms: "👥",
      Compliance: "🛡️",
      Plugins: "🔌",
      Analytics: "📊",
      CatalogPricing: "🏷️",
      Communication: "💬",
      CustomFields: "🧩",
      Entitlements: "📜",
      Integrations: "🔗",
      Marketplace: "🏪",
      Media: "🎬",
      OrganizationCore: "🏢",
      PartyKernel: "👥",
    };
    return icons[name] ?? "📦";
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <label className="text-xs font-semibold text-[rgb(var(--text-primary))]">
            Analysis Scope / Target Path
          </label>
          {detectedModules.length > 0 && (
            <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
              {detectedModules.length} modules auto-detected
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => onCustomToggle(!isCustom)}
          className="text-[11px] text-[rgb(var(--accent-primary))] hover:underline flex items-center gap-1 font-medium"
        >
          {isCustom ? "Select Preset" : "Custom Path"}
        </button>
      </div>

      {!isCustom ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Whole Backend Chip */}
          <button
            type="button"
            onClick={() => onChange("SCRIPE-Backend")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1 text-xs transition-colors",
              value === "SCRIPE-Backend"
                ? "border-[rgb(var(--accent-primary))] bg-[rgb(var(--accent-primary))]/15 text-[rgb(var(--text-primary))] font-semibold"
                : "border-[rgb(var(--border-default))] bg-[rgb(var(--bg-base))] text-[rgb(var(--text-muted))] hover:text-[rgb(var(--text-primary))] hover:bg-[rgb(var(--bg-inset))]"
            )}
            title="Scan entire solution across all modules"
          >
            <span>🌐</span>
            <span>Whole Backend</span>
          </button>

          {/* Primary Quick Chips */}
          {primaryModules.map((name) => {
            const path = name === "Core" ? "SCRIPE-Backend/src/Core" : `SCRIPE-Backend/src/Modules/${name}`;
            const selected = value === path;
            return (
              <button
                key={name}
                type="button"
                onClick={() => onChange(path)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs transition-colors",
                  selected
                    ? "border-[rgb(var(--accent-primary))] bg-[rgb(var(--accent-primary))]/15 text-[rgb(var(--text-primary))] font-semibold"
                    : "border-[rgb(var(--border-default))] bg-[rgb(var(--bg-base))] text-[rgb(var(--text-muted))] hover:text-[rgb(var(--text-primary))] hover:bg-[rgb(var(--bg-inset))]"
                )}
              >
                <span>{moduleIcon(name)}</span>
                <span>{name}</span>
              </button>
            );
          })}

          {/* More Modules Dropdown Popover */}
          {moreModules.length > 0 && (
            <div className="relative" ref={dropdownRef}>
              <button
                type="button"
                onClick={() => setDropdownOpen(!dropdownOpen)}
                className={cn(
                  "inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs transition-colors font-medium",
                  activeModuleName && moreModules.includes(activeModuleName)
                    ? "border-[rgb(var(--accent-primary))] bg-[rgb(var(--accent-primary))]/15 text-[rgb(var(--text-primary))] font-semibold"
                    : "border-[rgb(var(--border-default))] bg-[rgb(var(--bg-base))] text-[rgb(var(--text-secondary))] hover:text-[rgb(var(--text-primary))] hover:bg-[rgb(var(--bg-inset))]"
                )}
              >
                <span>More Modules ({moreModules.length})</span>
                <ChevronDown className={cn("w-3.5 h-3.5 transition-transform", dropdownOpen && "rotate-180")} />
              </button>

              {dropdownOpen && (
                <div className="absolute left-0 top-full mt-1.5 z-40 w-64 rounded-xl bg-[#0f172a] border border-slate-700 shadow-2xl p-2.5 space-y-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      placeholder="Search modules..."
                      value={moduleSearch}
                      onChange={(e) => setModuleSearch(e.target.value)}
                      autoFocus
                      className="w-full pl-8 pr-2.5 py-1 text-xs rounded-lg border border-slate-700 bg-slate-900 text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
                    />
                  </div>

                  <div className="max-h-52 overflow-y-auto space-y-1 pr-1">
                    {filteredMore.map((name) => {
                      const path = `SCRIPE-Backend/src/Modules/${name}`;
                      const isSel = value === path;
                      const entityCount = detectedModules.find((m) => m.name === name)?.entityCount;
                      return (
                        <button
                          key={name}
                          type="button"
                          onClick={() => {
                            onChange(path);
                            setDropdownOpen(false);
                          }}
                          className={cn(
                            "w-full text-left px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between transition-colors",
                            isSel
                              ? "bg-blue-600 text-white font-semibold"
                              : "text-slate-300 hover:bg-slate-800"
                          )}
                        >
                          <span className="flex items-center gap-2 truncate">
                            <span>{moduleIcon(name)}</span>
                            <span className="truncate">{name}</span>
                          </span>
                          {entityCount !== undefined && (
                            <span className="text-[10px] opacity-70 font-mono">
                              {entityCount} ent
                            </span>
                          )}
                        </button>
                      );
                    })}
                    {filteredMore.length === 0 && (
                      <p className="text-xs text-slate-500 text-center py-3">No modules match</p>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Active Module Reset Pill (when a specific module is chosen) */}
          {activeModuleName && (
            <div className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-xs text-emerald-400 font-medium">
              <span>{moduleIcon(activeModuleName)}</span>
              <span>Scope: {activeModuleName}</span>
              <button
                type="button"
                onClick={() => onChange("SCRIPE-Backend")}
                className="hover:text-emerald-200 ml-1 p-0.5"
                title="Reset to Whole Backend"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-1">
          <input
            className={inputCls}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder="SCRIPE-Backend/src/Modules/..."
          />
          <p className="text-[11px] text-[rgb(var(--text-muted))]">
            Relative path to target project or directory from repository root
          </p>
        </div>
      )}
    </div>
  );
}

/** Formatted SARIF Findings Viewer */
function SarifViewer({ report, rawJson }: { report: SarifReport; rawJson: string }) {
  const [copied, setCopied] = useState(false);
  const [viewRaw, setViewRaw] = useState(false);

  const copy = () => {
    navigator.clipboard.writeText(rawJson).then(() => {
      setCopied(true);
      toast.success("SARIF copied");
      setTimeout(() => setCopied(false), 2000);
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between border-b border-[rgb(var(--border-subtle))] pb-2">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-emerald-400" />
          <span className="text-xs font-bold text-[rgb(var(--text-primary))]">
            Static Analysis (SARIF {report.version})
          </span>
          <span className="text-[11px] font-mono rounded px-2 py-0.5 bg-[rgb(var(--bg-inset))] text-[rgb(var(--text-muted))]">
            {report.toolName} {report.toolVersion ?? "2.2.0"}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setViewRaw(!viewRaw)}
            className="text-xs text-[rgb(var(--accent-primary))] hover:underline"
          >
            {viewRaw ? "Formatted View" : "Raw SARIF"}
          </button>
          <button
            type="button"
            onClick={copy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[rgb(var(--border-default))] px-2.5 py-1 text-xs text-[rgb(var(--text-primary))] hover:bg-[rgb(var(--bg-inset))]"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? "Copied" : "Copy"}</span>
          </button>
        </div>
      </div>

      {!viewRaw ? (
        report.results.length === 0 ? (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-6 text-center space-y-2">
            <div className="w-10 h-10 rounded-full bg-emerald-500/10 text-emerald-400 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <h4 className="text-sm font-bold text-[rgb(var(--text-primary))]">
              Zero Architectural Violations Found
            </h4>
            <p className="text-xs text-[rgb(var(--text-muted))] max-w-md mx-auto">
              AstraFlow Roslyn static analyzer evaluated all CQRS handlers, compile-time mappings,
              and contracts across the selected scope. 0 rule violations or obsolete patterns found.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[rgb(var(--border-subtle))] rounded-xl border border-[rgb(var(--border-default))] bg-[rgb(var(--bg-surface))] overflow-hidden">
            {report.results.map((r, i) => (
              <div key={i} className="p-3.5 space-y-1 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-bold text-amber-400 bg-amber-500/10 border border-amber-500/20 rounded px-1.5 py-0.5">
                    {r.ruleId}
                  </span>
                  {r.location && (
                    <span className="font-mono text-[11px] text-[rgb(var(--text-muted))] truncate max-w-md" title={r.location.uri}>
                      {shortPath(r.location.uri)}{r.location.line ? `:${r.location.line}` : ""}
                    </span>
                  )}
                </div>
                <p className="text-[rgb(var(--text-primary))]">{r.message}</p>
              </div>
            ))}
          </div>
        )
      ) : (
        <pre className="max-h-[36rem] overflow-auto rounded-xl border border-[rgb(var(--border-default))] bg-[rgb(var(--bg-inset))] p-4 text-xs font-mono text-[rgb(var(--text-secondary))] leading-relaxed whitespace-pre-wrap">
          {rawJson}
        </pre>
      )}
    </div>
  );
}

/** Formatted markdown viewer with styled tables, search filter, and path formatting */
function MarkdownViewer({ markdown }: { markdown: string }) {
  const [copied, setCopied] = useState(false);
  const [viewMode, setViewMode] = useState<"formatted" | "raw">("formatted");
  const [filterQuery, setFilterQuery] = useState("");

  const lines = markdown.split(/\r?\n/);
  const parsedSections = useMemo(() => {
    const sections: { title: string; lines: string[] }[] = [];
    let currentTitle = "Overview";
    let currentLines: string[] = [];

    for (const line of lines) {
      if (/^#{1,3}\s+/.test(line)) {
        if (currentLines.length > 0) {
          sections.push({ title: currentTitle, lines: currentLines });
        }
        currentTitle = line.replace(/^#{1,3}\s+/, "").trim();
        currentLines = [];
      } else {
        currentLines.push(line);
      }
    }
    if (currentLines.length > 0) {
      sections.push({ title: currentTitle, lines: currentLines });
    }
    return sections;
  }, [lines]);

  const copy = () => {
    navigator.clipboard.writeText(markdown).then(() => {
      setCopied(true);
      toast.success("Markdown copied");
      setTimeout(() => setCopied(false), 2000);
    });
  };

  const copyCell = (text: string) => {
    navigator.clipboard.writeText(text).then(() => toast.success("Copied to clipboard"));
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[rgb(var(--border-subtle))] pb-2">
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-[rgb(var(--border-default))] p-0.5 bg-[rgb(var(--bg-inset))]">
            <button
              type="button"
              onClick={() => setViewMode("formatted")}
              className={cn(
                "px-3 py-1 text-xs rounded-md font-medium transition-colors",
                viewMode === "formatted"
                  ? "bg-[rgb(var(--bg-surface))] text-[rgb(var(--text-primary))] font-semibold"
                  : "text-[rgb(var(--text-secondary))]"
              )}
            >
              Formatted View
            </button>
            <button
              type="button"
              onClick={() => setViewMode("raw")}
              className={cn(
                "px-3 py-1 text-xs rounded-md font-medium transition-colors",
                viewMode === "raw"
                  ? "bg-[rgb(var(--bg-surface))] text-[rgb(var(--text-primary))] font-semibold"
                  : "text-[rgb(var(--text-secondary))]"
              )}
            >
              Raw Markdown
            </button>
          </div>

          {viewMode === "formatted" && (
            <div className="relative w-48">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[rgb(var(--text-muted))]" />
              <input
                value={filterQuery}
                onChange={(e) => setFilterQuery(e.target.value)}
                placeholder="Search rows…"
                className="w-full rounded-md border border-[rgb(var(--border-default))] bg-[rgb(var(--bg-base))] py-1 pl-8 pr-2 text-xs text-[rgb(var(--text-primary))] placeholder:text-[rgb(var(--text-muted))]"
              />
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={copy}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[rgb(var(--border-default))] px-2.5 py-1 text-xs text-[rgb(var(--text-primary))] hover:bg-[rgb(var(--bg-inset))]"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copied ? "Copied" : "Copy"}</span>
        </button>
      </div>

      {viewMode === "formatted" ? (
        <div className="space-y-4 max-h-[36rem] overflow-auto pr-1">
          {parsedSections.map((sec, idx) => {
            const tableRows = sec.lines.filter((l) => l.includes("|") && !l.includes("---"));
            const otherLines = sec.lines.filter((l) => !l.includes("|"));

            // Filter table rows if query exists
            const q = filterQuery.trim().toLowerCase();
            const matchingTableRows = tableRows.filter((row, rIdx) => {
              if (rIdx === 0) return true; // keep header
              if (!q) return true;
              return decodeAstraFlowString(row).toLowerCase().includes(q);
            });

            return (
              <div
                key={idx}
                className="rounded-xl border border-[rgb(var(--border-default))] bg-[rgb(var(--bg-surface))] p-4 space-y-3"
              >
                <div className="flex items-center justify-between border-b border-[rgb(var(--border-subtle))] pb-2">
                  <h3 className="text-sm font-bold text-[rgb(var(--text-primary))] capitalize">
                    {sec.title}
                  </h3>
                  {tableRows.length > 1 && (
                    <span className="text-xs font-mono text-[rgb(var(--text-muted))]">
                      {tableRows.length - 1} entries
                    </span>
                  )}
                </div>

                {otherLines.length > 0 && (
                  <div className="text-xs text-[rgb(var(--text-secondary))] space-y-1">
                    {otherLines
                      .filter((l) => l.trim().length > 0)
                      .map((l, lIdx) => (
                        <div key={lIdx} className="font-mono">
                          {decodeAstraFlowString(l)}
                        </div>
                      ))}
                  </div>
                )}

                {matchingTableRows.length > 1 ? (
                  <div className="overflow-x-auto rounded-lg border border-[rgb(var(--border-subtle))]">
                    <table className="w-full text-xs">
                      <tbody>
                        {matchingTableRows.map((row, rIdx) => {
                          const cells = row
                            .split("|")
                            .filter((_, i, arr) => i > 0 && i < arr.length - 1)
                            .map((c) => decodeAstraFlowString(c.trim()));

                          if (rIdx === 0) {
                            return (
                              <tr key={rIdx} className="bg-[rgb(var(--bg-inset))] font-semibold text-[rgb(var(--text-primary))]">
                                {cells.map((c, cIdx) => (
                                  <th key={cIdx} className="px-3 py-2 text-left font-mono">
                                    {c}
                                  </th>
                                ))}
                              </tr>
                            );
                          }

                          return (
                            <tr key={rIdx} className="border-t border-[rgb(var(--border-subtle))] hover:bg-[rgb(var(--bg-inset))]/40">
                              {cells.map((c, cIdx) => {
                                const clean = c.replace(/`/g, "");
                                const isFilePath = clean.includes("\\") || clean.includes("/");
                                const isGenericSignature = clean.includes("<") && clean.includes(">");

                                return (
                                  <td key={cIdx} className="px-3 py-2 font-mono text-[rgb(var(--text-secondary))]">
                                    {isFilePath ? (
                                      <div className="flex items-center gap-1.5">
                                        <span className="truncate max-w-xs text-[rgb(var(--text-primary))]" title={clean}>
                                          {shortPath(clean)}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() => copyCell(clean)}
                                          className="text-[rgb(var(--text-muted))] hover:text-[rgb(var(--text-primary))]"
                                          title="Copy full path"
                                        >
                                          <Copy className="w-3 h-3" />
                                        </button>
                                      </div>
                                    ) : isGenericSignature ? (
                                      <span className="text-emerald-400 font-semibold">{clean}</span>
                                    ) : (
                                      <span>{clean}</span>
                                    )}
                                  </td>
                                );
                              })}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  tableRows.length > 1 && (
                    <div className="p-4 text-center text-xs text-[rgb(var(--text-muted))]">
                      No rows match &quot;{filterQuery}&quot;
                    </div>
                  )
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <pre className="max-h-[36rem] overflow-auto rounded-xl border border-[rgb(var(--border-default))] bg-[rgb(var(--bg-inset))] p-4 text-xs font-mono text-[rgb(var(--text-secondary))] whitespace-pre-wrap leading-relaxed">
          {markdown}
        </pre>
      )}
    </div>
  );
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <label className="text-xs font-semibold text-[rgb(var(--text-primary))]">{label}</label>
      {children}
      {hint && <p className="text-[11px] text-[rgb(var(--text-muted))]">{hint}</p>}
    </div>
  );
}

const inputCls =
  "w-full rounded-lg border border-[rgb(var(--border-default))] bg-[rgb(var(--bg-base))] px-3 py-2 text-sm text-[rgb(var(--text-primary))] placeholder:text-[rgb(var(--text-muted))] focus:outline-none focus:border-[rgb(var(--accent-primary))]";
const iconBtn =
  "p-1.5 text-[rgb(var(--text-secondary))] hover:text-[rgb(var(--text-primary))] disabled:opacity-40 transition-colors";

export default function AstraFlowPage() {
  const { connected } = useEngine({ pollInterval: 10_000 });
  const { run: runCmd } = useRunCommand();

  const [tab, setTab] = useState<Tab>("workbench");
  const [status, setStatus] = useState<AstraFlowStatus | null>(null);
  const [commands, setCommands] = useState<AstraFlowCommandSpec[]>([]);
  const [active, setActive] = useState<CommandName>("report");
  const [form, setForm] = useState<FormState>(emptyForm("report"));
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<AstraFlowPreview | null>(null);
  const [resultFormat, setResultFormat] = useState<string>("json");
  const [resultTab, setResultTab] = useState<"view" | "raw">("view");
  const [confirmUninstall, setConfirmUninstall] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Graph tab state
  const [graphPath, setGraphPath] = useState("SCRIPE-Backend");
  const [graphCustom, setGraphCustom] = useState(false);
  const [graphDirection, setGraphDirection] = useState("LR"); // Default LR to spread horizontally and prevent barcode
  const [graphCluster, setGraphCluster] = useState(true);
  const [graphBusy, setGraphBusy] = useState(false);
  const [graphError, setGraphError] = useState("");
  const [graph, setGraph] = useState<{ mermaid: string; dot: string } | null>(null);
  const [graphReport, setGraphReport] = useState<AfReport | null>(null);

  const refresh = useCallback(async () => {
    try {
      setStatus(await engineApi.astraflowStatus());
    } catch {
      /* engine offline */
    }
  }, []);

  useEffect(() => {
    if (!connected) return;
    refresh();
    engineApi
      .astraflowCommands()
      .then((r) => setCommands(r.commands))
      .catch(() => {});
  }, [connected, refresh]);

  useEffect(() => () => {
    if (pollRef.current) clearInterval(pollRef.current);
  }, []);

  const installed = !!status?.installed;
  const spec = commands.find((c) => c.name === active);
  const workbenchCommands = commands.filter((c) => c.name !== "graph");

  const selectCommand = (name: CommandName) => {
    setActive(name);
    setForm(emptyForm(name));
    setResult(null);
  };

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => {
    if (k === "output" && form.output !== v) {
      setResult(null);
    }
    setForm((f) => ({ ...f, [k]: v }));
  };

  const pollStatus = () => {
    setWaiting(true);
    let tries = 0;
    if (pollRef.current) clearInterval(pollRef.current);
    pollRef.current = setInterval(async () => {
      tries += 1;
      await refresh();
      if (tries >= 20) {
        if (pollRef.current) clearInterval(pollRef.current);
        setWaiting(false);
      }
    }, 3000);
  };

  const lifecycle = async (action: "install" | "update" | "uninstall") => {
    if (!connected) {
      toast.error("Engine not connected");
      return;
    }
    const fn =
      action === "install"
        ? () => engineApi.astraflowInstall()
        : action === "update"
        ? () => engineApi.astraflowUpdate()
        : () => engineApi.astraflowUninstall();
    const r = await runCmd(fn, `AstraFlow CLI ${action}`, { navigate: false });
    if (r) pollStatus();
  };

  const toRequest = (): AstraFlowRunRequest => ({
    command: active,
    kind: form.kind || undefined,
    path: form.path || undefined,
    before: form.before || undefined,
    after: form.after || undefined,
    output: form.output || undefined,
    detail: form.detail || undefined,
  });

  const runPreview = async () => {
    if (!connected) {
      toast.error("Engine not connected");
      return;
    }
    setBusy(true);
    setResult(null);
    try {
      const r = await engineApi.astraflowPreview(toRequest());
      setResult(r);
      setResultFormat(form.output || "json");
      setResultTab("view");
      if (!r.ok && !r.stdout) toast.error("AstraFlow reported an error. See the output below.");
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const openInTerminal = () => runCmd(() => engineApi.astraflowRun(toRequest()), `astraflow ${active}`);

  const generateGraph = async () => {
    if (!connected) {
      toast.error("Engine not connected");
      return;
    }
    setGraphBusy(true);
    setGraphError("");
    try {
      const base = {
        command: "graph" as const,
        path: graphPath || undefined,
        cluster: graphCluster || undefined,
      };
      const [m, d, r] = await Promise.all([
        engineApi.astraflowPreview({ ...base, format: "mermaid", direction: graphDirection }),
        engineApi.astraflowPreview({ ...base, format: "dot" }),
        engineApi.astraflowPreview({ command: "report", path: graphPath || undefined, format: "json" }).catch(() => null),
      ]);
      if (!m.ok) throw new Error(m.stderr || "astraflow graph failed");
      setGraph({ mermaid: m.stdout, dot: d.ok ? d.stdout : "" });
      if (r && r.ok && r.stdout) {
        setGraphReport(parseReport(r.stdout));
      }
    } catch (e: any) {
      setGraph(null);
      setGraphError(e.message);
    } finally {
      setGraphBusy(false);
    }
  };

  const runFix = (fix: string) => {
    if (fix.startsWith("scripe astraflow update")) lifecycle("update");
    else if (fix.startsWith("scripe astraflow install")) lifecycle("install");
    else if (fix.startsWith("scripe astraflow scan")) {
      selectCommand("scan");
      setTab("workbench");
      toast.info("Pick an output format and press Run.");
    } else toast.info(`Run in a terminal: ${fix}`);
  };

  const cliLine = buildCliPreview(active, form);
  const copy = (text: string, what: string) =>
    navigator.clipboard.writeText(text).then(() => toast.success(`${what} copied`));

  const extension =
    resultFormat === "markdown"
      ? "md"
      : resultFormat === "sarif"
      ? "sarif"
      : resultFormat === "json"
      ? "json"
      : "txt";
  const mime =
    resultFormat === "json" || resultFormat === "sarif" ? "application/json" : "text/plain";

  const parsedReport =
    result?.stdout && resultFormat === "json" ? parseReport(result.stdout) : null;
  const parsedSarif =
    result?.stdout && resultFormat === "sarif" ? parseSarif(result.stdout) : null;

  const packages = Object.entries(status?.packages ?? {});

  const steps = [
    {
      label: "Install the AstraFlow CLI",
      done: installed,
      detail: installed
        ? `Version ${status?.installedVersion}`
        : "dotnet tool, installed at the pinned version",
    },
    {
      label: "Match the pinned package version",
      done: status?.inSync === true,
      detail: status?.pinnedCliVersion
        ? `Pinned: ${status.pinnedCliVersion}`
        : "Not pinned in Directory.Packages.props",
    },
    {
      label: "Run your first report",
      done: !!result?.ok || !!graph,
      detail: "Pick a command and press Run, or draw the graph",
    },
  ];

  const tabs: { id: Tab; label: string; icon: typeof Play }[] = [
    { id: "workbench", label: "Workbench", icon: Wrench },
    { id: "graph", label: "Graph", icon: Network },
    { id: "baselines", label: "Baselines", icon: Bookmark },
    { id: "doctor", label: "Doctor", icon: Stethoscope },
  ];

  if (!connected) {
    return (
      <div className="page-container flex items-center gap-3 text-[rgb(var(--text-secondary))]">
        <WifiOff className="w-5 h-5" /> Studio engine is not connected.
      </div>
    );
  }

  return (
    <div className="page-container page-container--xl space-y-6">
      {/* Header */}
      <motion.div
        initial={{ opacity: 0, y: -8 }}
        animate={{ opacity: 1, y: 0 }}
        className="flex flex-wrap items-center justify-between gap-4"
      >
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[rgb(var(--accent-primary))] flex items-center justify-center shadow-xs">
            <Workflow className="w-5 h-5 text-white" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-[rgb(var(--text-primary))]">AstraFlow Studio</h1>
              <span className="rounded-full bg-emerald-500/10 border border-emerald-500/30 px-2.5 py-0.5 text-[10px] font-bold text-emerald-400 font-mono">
                IN-HOUSE 2.2.0
              </span>
            </div>
            <p className="text-xs text-[rgb(var(--text-muted))]">
              Proprietary .NET 10 CQRS, compile-time mappings, and architectural intelligence
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold border",
              installed && status?.inSync !== false
                ? "border-emerald-500/40 text-emerald-500"
                : "border-amber-500/40 text-amber-500"
            )}
          >
            {installed && status?.inSync !== false ? (
              <CheckCircle2 className="w-3.5 h-3.5" />
            ) : (
              <AlertTriangle className="w-3.5 h-3.5" />
            )}
            {installed
              ? `CLI ${status?.installedVersion}${
                  status?.inSync === false ? ` (pinned ${status.pinnedCliVersion})` : ""
                }`
              : "CLI not installed"}
          </span>
          {!installed && (
            <button
              type="button"
              onClick={() => lifecycle("install")}
              className="inline-flex items-center gap-2 rounded-lg bg-[rgb(var(--accent-primary))] px-3 py-2 text-xs font-semibold text-white"
            >
              <PackageCheck className="w-4 h-4" /> Install CLI
            </button>
          )}
          {installed && status?.inSync === false && (
            <button
              type="button"
              onClick={() => lifecycle("update")}
              className="inline-flex items-center gap-2 rounded-lg bg-[rgb(var(--accent-primary))] px-3 py-2 text-xs font-semibold text-white"
            >
              <RefreshCcw className="w-4 h-4" /> Update to {status?.pinnedCliVersion}
            </button>
          )}
          {installed && (
            <button
              type="button"
              onClick={() => setConfirmUninstall(true)}
              aria-label="Uninstall AstraFlow CLI"
              className="rounded-lg border border-[rgb(var(--border-default))] p-2 text-[rgb(var(--text-secondary))] hover:text-red-500 transition-colors"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
          {waiting && (
            <Loader2
              className="w-4 h-4 animate-spin text-[rgb(var(--text-muted))]"
              aria-label="Waiting for the tool to finish"
            />
          )}
        </div>
      </motion.div>

      {/* Setup steps */}
      <section aria-label="Setup" className="glass-card p-4">
        <ol className="grid gap-3 md:grid-cols-3">
          {steps.map((s, i) => (
            <li key={s.label} className="flex items-start gap-3">
              <span
                className={cn(
                  "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold",
                  s.done
                    ? "bg-emerald-500 text-white"
                    : "border border-[rgb(var(--border-default))] text-[rgb(var(--text-muted))]"
                )}
              >
                {s.done ? <Check className="w-3.5 h-3.5" /> : i + 1}
              </span>
              <div>
                <div className="text-sm font-semibold text-[rgb(var(--text-primary))]">{s.label}</div>
                <div className="text-xs text-[rgb(var(--text-muted))]">{s.detail}</div>
              </div>
            </li>
          ))}
        </ol>
      </section>

      {/* Tabs */}
      <div
        role="tablist"
        aria-label="AstraFlow sections"
        className="flex gap-1 border-b border-[rgb(var(--border-subtle))]"
      >
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              "inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm transition-colors -mb-px",
              tab === t.id
                ? "border-[rgb(var(--accent-primary))] font-semibold text-[rgb(var(--text-primary))]"
                : "border-transparent text-[rgb(var(--text-secondary))] hover:text-[rgb(var(--text-primary))]"
            )}
          >
            <t.icon className="h-4 w-4" /> {t.label}
          </button>
        ))}
      </div>

      {/* Workbench */}
      {tab === "workbench" && (
        <section aria-label="Command workbench" className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
            {/* Commands sidebar */}
            <div className="glass-card p-2 h-fit" role="listbox" aria-label="AstraFlow commands">
              {workbenchCommands.map((c) => (
                <button
                  key={c.name}
                  type="button"
                  role="option"
                  aria-selected={active === c.name}
                  onClick={() => selectCommand(c.name)}
                  className={cn(
                    "w-full text-left rounded-lg px-3 py-2.5 transition-colors",
                    active === c.name
                      ? "bg-[rgb(var(--bg-inset))]"
                      : "hover:bg-[rgb(var(--bg-inset))]/60"
                  )}
                >
                  <div className="flex items-center gap-2">
                    <CircleDot
                      className={cn(
                        "w-3.5 h-3.5",
                        active === c.name
                          ? "text-[rgb(var(--accent-primary))]"
                          : "text-[rgb(var(--text-muted))]"
                      )}
                    />
                    <span className="text-sm font-semibold text-[rgb(var(--text-primary))]">
                      {c.name}
                    </span>
                  </div>
                  <p className="mt-0.5 pl-5 text-xs text-[rgb(var(--text-muted))]">{c.summary}</p>
                </button>
              ))}
              <button
                type="button"
                onClick={() => setTab("graph")}
                className="w-full text-left rounded-lg px-3 py-2.5 hover:bg-[rgb(var(--bg-inset))]/60 transition-colors"
              >
                <div className="flex items-center gap-2">
                  <Network className="w-3.5 h-3.5 text-[rgb(var(--text-muted))]" />
                  <span className="text-sm font-semibold text-[rgb(var(--text-primary))]">graph</span>
                </div>
                <p className="mt-0.5 pl-5 text-xs text-[rgb(var(--text-muted))]">
                  Opens interactive graph canvas & tree explorer
                </p>
              </button>
            </div>

            {/* Workbench command execution */}
            <div className="space-y-4">
              <div className="glass-card p-5 space-y-5">
                {spec && spec.name !== "graph" && (
                  <>
                    <div>
                      <h2 className="text-base font-semibold text-[rgb(var(--text-primary))]">
                        astraflow {spec.name}
                      </h2>
                      <p className="text-xs text-[rgb(var(--text-muted))] font-mono mt-1">
                        {spec.usage}
                      </p>
                    </div>

                    <div className="grid gap-4 md:grid-cols-2">
                      {spec.kinds.length > 0 && (
                        <Field label="What to inspect" hint="Filter by architectural element type">
                          <Segmented
                            label="Inspect kind"
                            options={["all", ...spec.kinds]}
                            value={form.kind || "all"}
                            onChange={(v) => set("kind", v === "all" ? "" : v)}
                          />
                        </Field>
                      )}

                      {spec.outputs.length > 0 && (
                        <Field label="Output format">
                          <Segmented
                            label="Output format"
                            options={spec.outputs}
                            value={form.output}
                            onChange={(v) => set("output", v)}
                          />
                        </Field>
                      )}

                      {spec.name !== "diff" ? (
                        <div className="md:col-span-2">
                          <ScopeSelector
                            value={form.path}
                            onChange={(p) => set("path", p)}
                            isCustom={form.isCustomPath}
                            onCustomToggle={(custom) => set("isCustomPath", custom)}
                          />
                        </div>
                      ) : (
                        <>
                          <Field
                            label="Before report"
                            hint="JSON report from earlier run (see Baselines tab)"
                          >
                            <input
                              className={inputCls}
                              value={form.before}
                              onChange={(e) => set("before", e.target.value)}
                              placeholder=".scripe/astraflow/baselines/baseline.json"
                            />
                          </Field>
                          <Field label="After report">
                            <input
                              className={inputCls}
                              value={form.after}
                              onChange={(e) => set("after", e.target.value)}
                              placeholder="reports/astraflow-after.json"
                            />
                          </Field>
                        </>
                      )}

                      {spec.flags.includes("detail") && (
                        <div className="md:col-span-2">
                          <label className="flex items-center gap-2 text-xs text-[rgb(var(--text-primary))] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={form.detail}
                              onChange={(e) => set("detail", e.target.checked)}
                              className="rounded border-[rgb(var(--border-default))]"
                            />
                            <span>Include source details (exact code matching line and signature)</span>
                          </label>
                        </div>
                      )}
                    </div>

                    {/* Preview Line */}
                    <div className="flex flex-wrap items-center gap-2 rounded-lg bg-[rgb(var(--bg-inset))] px-3 py-2 border border-[rgb(var(--border-subtle))]">
                      <code
                        className="flex-1 min-w-0 truncate text-xs font-mono text-[rgb(var(--text-primary))]"
                        title={cliLine}
                      >
                        {cliLine}
                      </code>
                      <button
                        type="button"
                        onClick={() => copy(cliLine, "Command")}
                        aria-label="Copy command"
                        className={iconBtn}
                      >
                        <Copy className="w-4 h-4" />
                      </button>
                    </div>

                    {/* Action buttons */}
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={runPreview}
                        disabled={busy || !installed}
                        className="inline-flex items-center gap-2 rounded-lg bg-[rgb(var(--accent-primary))] px-5 py-2 text-sm font-semibold text-white shadow-xs disabled:opacity-50 transition-colors"
                      >
                        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
                        <span>Run</span>
                      </button>
                      <button
                        type="button"
                        onClick={openInTerminal}
                        disabled={!installed}
                        className="inline-flex items-center gap-2 rounded-lg border border-[rgb(var(--border-default))] bg-[rgb(var(--bg-base))] px-4 py-2 text-sm text-[rgb(var(--text-primary))] hover:bg-[rgb(var(--bg-inset))] disabled:opacity-50 transition-colors"
                      >
                        <SquareTerminal className="w-4 h-4" /> Open in terminal
                      </button>
                      {busy && (
                        <span className="text-xs text-[rgb(var(--text-muted))] flex items-center gap-1.5">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Analyzing solution…
                        </span>
                      )}
                      {!installed && (
                        <span className="text-xs text-amber-500">
                          Install the CLI first to run commands.
                        </span>
                      )}
                    </div>
                  </>
                )}
              </div>

              {/* Result Area */}
              {result && (
                <div className="glass-card p-5 space-y-4" aria-live="polite">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[rgb(var(--border-subtle))] pb-3">
                    <div className="flex items-center gap-2.5">
                      {result.ok ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-amber-500" />
                      )}
                      <span className="text-sm font-semibold text-[rgb(var(--text-primary))]">
                        {result.ok ? "Analysis Complete" : `Finished with exit code ${result.exitCode ?? 1}`}
                      </span>
                      <span className="text-xs rounded px-2 py-0.5 bg-[rgb(var(--bg-inset))] font-mono text-[rgb(var(--text-muted))]">
                        {(result.durationMs / 1000).toFixed(2)}s
                      </span>
                      <span className="text-xs rounded px-2 py-0.5 bg-[rgb(var(--accent-primary))]/10 text-[rgb(var(--accent-primary))] font-mono font-semibold uppercase">
                        {resultFormat}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      {parsedReport && (
                        <Segmented
                          label="Result view"
                          options={["view", "raw"]}
                          value={resultTab}
                          onChange={(v) => setResultTab(v as "view" | "raw")}
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => copy(result.stdout || result.stderr || "", "Output")}
                        aria-label="Copy output"
                        className={iconBtn}
                        title="Copy raw output"
                      >
                        <Copy className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => downloadText(`astraflow-${active}.${extension}`, result.stdout, mime)}
                        disabled={!result.stdout}
                        aria-label="Download output"
                        className={iconBtn}
                        title="Download file"
                      >
                        <Download className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Render based on output format */}
                  {resultFormat === "json" && parsedReport && resultTab === "view" ? (
                    <ReportView report={parsedReport} filenameBase={`astraflow-${active}`} />
                  ) : resultFormat === "sarif" && parsedSarif ? (
                    <SarifViewer report={parsedSarif} rawJson={result.stdout} />
                  ) : resultFormat === "markdown" && result.stdout ? (
                    <MarkdownViewer markdown={result.stdout} />
                  ) : (
                    <pre className="max-h-[36rem] overflow-auto rounded-xl border border-[rgb(var(--border-default))] bg-[rgb(var(--bg-inset))] p-4 text-xs font-mono text-[rgb(var(--text-secondary))] whitespace-pre-wrap leading-relaxed">
                      {result.stdout || result.stderr || "No output"}
                      {result.stdout && result.stderr ? `\n\n--- Standard Error ---\n${result.stderr}` : ""}
                    </pre>
                  )}
                </div>
              )}
            </div>
          </div>

          <ExportCard
            installed={installed}
            onExport={() => runCmd(() => engineApi.astraflowExport(), "AstraFlow export")}
          />

          {packages.length > 0 && (
            <section aria-label="Pinned package family" className="glass-card p-5">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-semibold text-[rgb(var(--text-primary))]">
                  AstraFlow 15-Package Central Family
                </h2>
                <span className="text-xs text-[rgb(var(--text-muted))] font-mono">
                  Directory.Packages.props
                </span>
              </div>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {packages.map(([name, version]) => (
                  <div
                    key={name}
                    className="flex items-center justify-between rounded-lg border border-[rgb(var(--border-subtle))] px-3 py-2 bg-[rgb(var(--bg-surface))]"
                  >
                    <span className="text-xs font-mono text-[rgb(var(--text-primary))]">{name}</span>
                    <span className="text-xs font-semibold text-emerald-400 font-mono">{version}</span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </section>
      )}

      {/* Graph Tab */}
      {tab === "graph" && (
        <section aria-label="Graph" className="space-y-4">
          <div className="glass-card p-5 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-[rgb(var(--text-primary))]">
                Handler, Notification & Mapping Graph
              </h2>
              <p className="text-xs text-[rgb(var(--text-muted))] mt-1">
                Visualizes the complete CQRS and mapper topology across modules. Powered by AstraFlow&apos;s
                architectural analyzer with cycle prevention.
              </p>
            </div>

            <div className="space-y-3">
              <ScopeSelector
                value={graphPath}
                onChange={setGraphPath}
                isCustom={graphCustom}
                onCustomToggle={setGraphCustom}
              />

              <div className="flex flex-wrap items-center gap-4 pt-1">
                <Field label="Direction" hint="LR spreads horizontally to prevent squashing">
                  <Segmented
                    label="Graph direction"
                    options={["LR", "TB"]}
                    value={graphDirection}
                    onChange={setGraphDirection}
                  />
                </Field>

                <div className="pt-4">
                  <label className="flex items-center gap-2 text-xs text-[rgb(var(--text-primary))] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={graphCluster}
                      onChange={(e) => setGraphCluster(e.target.checked)}
                      className="rounded border-[rgb(var(--border-default))]"
                    />
                    <span>Group by architectural cluster (subgraphs)</span>
                  </label>
                </div>

                <div className="pt-4 ml-auto">
                  <button
                    type="button"
                    onClick={generateGraph}
                    disabled={graphBusy || !installed}
                    className="inline-flex items-center gap-2 rounded-lg bg-[rgb(var(--accent-primary))] px-5 py-2 text-sm font-semibold text-white shadow-xs disabled:opacity-50 transition-colors"
                  >
                    {graphBusy ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Network className="w-4 h-4" />
                    )}
                    <span>Generate Graph</span>
                  </button>
                </div>
              </div>
            </div>

            {graphError && <p className="text-xs text-red-500 font-mono">{graphError}</p>}
          </div>

          {graph && (
            <div className="glass-card p-5">
              <GraphViewer
                source={graph.mermaid}
                dotSource={graph.dot}
                report={graphReport || parsedReport}
                activeModule={graphPath}
              />
            </div>
          )}
        </section>
      )}

      {tab === "baselines" && <BaselinesPanel installed={installed} />}
      {tab === "doctor" && <DoctorPanel onRunFix={runFix} />}

      <ConfirmationDialog
        open={confirmUninstall}
        onClose={() => setConfirmUninstall(false)}
        onConfirm={() => {
          setConfirmUninstall(false);
          lifecycle("uninstall");
        }}
        severity="warning"
        title="Uninstall the AstraFlow CLI?"
        description="This removes the global AstraFlow.Cli dotnet tool. Your code and packages are not changed."
        consequences={[
          "The astraflow command stops working until you install it again",
          "Studio and scripe astraflow commands will ask you to reinstall",
        ]}
        confirmLabel="Uninstall"
      />
    </div>
  );
}
