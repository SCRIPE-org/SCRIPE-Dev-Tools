"use client";

import { useState } from "react";
import { engineApi, type ModuleInfo } from "@/lib/engine-client";
import { useQuery } from "@tanstack/react-query";
import { useRunCommand } from "@/hooks/use-run-command";
import { cn } from "@/lib/utils";
import {
  Languages, Loader2,
  FileCheck, FilePlus, RefreshCw, BookOpen,
  BarChart3, AlertTriangle, Download, Settings2, ChevronDown,
} from "lucide-react";

export default function LocalizationPage() {
  const { run } = useRunCommand();
  const [newLang, setNewLang] = useState("");
  const [syncModule, setSyncModule] = useState("");
  const [includeDocs, setIncludeDocs] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);

  // Advanced validate-locales options
  const [valModule, setValModule] = useState("");
  const [valDeep, setValDeep] = useState(false);
  const [valUnused, setValUnused] = useState(false);
  const [valMissing, setValMissing] = useState(false);
  const [valReport, setValReport] = useState(false);
  const [valDryRun, setValDryRun] = useState(false);

  // Fix-undefined options
  const [fixModule, setFixModule] = useState("");
  const [fixDryRun, setFixDryRun] = useState(false);

  // Export options
  const [exportModule, setExportModule] = useState("");

  const [pending, setPending] = useState<string | null>(null);

  const { data: modules = [] } = useQuery<ModuleInfo[]>({
    queryKey: ["modules"],
    queryFn: () => engineApi.getModules(),
  });

  const runAction = (action: string, fn: () => Promise<any>) => {
    setPending(action);
    run(fn, action).finally(() => setPending(null));
  };

  const getAdvancedOpts = () => ({
    module: valModule || undefined,
    deep: valDeep || undefined,
    unused: valUnused || undefined,
    missing: valMissing || undefined,
    report: valReport || undefined,
    dryRun: valDryRun || undefined,
  });

  return (
    <div className="page-container page-container--md">
      {/* Header */}
      <div className="flex items-center gap-3">
        <div className="p-2.5 rounded-xl bg-gradient-to-br from-amber-500/20 to-orange-500/20 border border-amber-500/20">
          <Languages className="w-6 h-6 text-amber-400" />
        </div>
        <div>
          <h1 className="text-2xl font-bold text-[rgb(var(--text-primary))]">Localization</h1>
          <p className="text-sm text-[rgb(var(--text-muted))]">
            Validate, add, sync, and audit translation keys across EN/AR and all supported languages
          </p>
        </div>
      </div>

      {/* Quick Actions */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          onClick={() => runAction("Validate Locales", () => engineApi.validateLocales(getAdvancedOpts()))}
          disabled={!!pending}
          className="group flex flex-col p-5 rounded-2xl border border-[rgb(var(--border-subtle))] bg-[rgb(var(--bg-surface))] hover:border-[rgb(var(--border-default))] hover:bg-[rgb(var(--bg-surface-hover))] transition-all text-left"
        >
          <div className="p-2.5 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-500 w-fit mb-3">
            {pending === "Validate Locales" ? <Loader2 className="w-5 h-5 text-white animate-spin" /> : <FileCheck className="w-5 h-5 text-white" />}
          </div>
          <div className="text-sm font-semibold text-[rgb(var(--text-primary))]">Validate</div>
          <div className="text-xs text-[rgb(var(--text-muted))] mt-1">Check EN↔AR parity</div>
        </button>

        <button
          onClick={() => runAction("Validate + Fix", () => engineApi.validateLocales({ fix: true, ...getAdvancedOpts() }))}
          disabled={!!pending}
          className="group flex flex-col p-5 rounded-2xl border border-[rgb(var(--border-subtle))] bg-[rgb(var(--bg-surface))] hover:border-[rgb(var(--border-default))] hover:bg-[rgb(var(--bg-surface-hover))] transition-all text-left"
        >
          <div className="p-2.5 rounded-xl bg-gradient-to-br from-amber-500 to-orange-500 w-fit mb-3">
            {pending === "Validate + Fix" ? <Loader2 className="w-5 h-5 text-white animate-spin" /> : <FileCheck className="w-5 h-5 text-white" />}
          </div>
          <div className="text-sm font-semibold text-[rgb(var(--text-primary))]">Validate + Fix</div>
          <div className="text-xs text-[rgb(var(--text-muted))] mt-1">Add [MISSING] placeholders</div>
        </button>

        <button
          onClick={() => runAction("Validate Docs", () => engineApi.validateLocales({ docs: true, ...getAdvancedOpts() }))}
          disabled={!!pending}
          className="group flex flex-col p-5 rounded-2xl border border-[rgb(var(--border-subtle))] bg-[rgb(var(--bg-surface))] hover:border-[rgb(var(--border-default))] hover:bg-[rgb(var(--bg-surface-hover))] transition-all text-left"
        >
          <div className="p-2.5 rounded-xl bg-gradient-to-br from-blue-500 to-indigo-500 w-fit mb-3">
            <BookOpen className="w-5 h-5 text-white" />
          </div>
          <div className="text-sm font-semibold text-[rgb(var(--text-primary))]">Validate Docs</div>
          <div className="text-xs text-[rgb(var(--text-muted))] mt-1">Include 7-language docs</div>
        </button>

        <button
          onClick={() => runAction("Sync All", () => engineApi.syncLocales({ module: syncModule || undefined }))}
          disabled={!!pending}
          className="group flex flex-col p-5 rounded-2xl border border-[rgb(var(--border-subtle))] bg-[rgb(var(--bg-surface))] hover:border-[rgb(var(--border-default))] hover:bg-[rgb(var(--bg-surface-hover))] transition-all text-left"
        >
          <div className="p-2.5 rounded-xl bg-gradient-to-br from-violet-500 to-purple-500 w-fit mb-3">
            {pending === "Sync All" ? <Loader2 className="w-5 h-5 text-white animate-spin" /> : <RefreshCw className="w-5 h-5 text-white" />}
          </div>
          <div className="text-sm font-semibold text-[rgb(var(--text-primary))]">Sync All</div>
          <div className="text-xs text-[rgb(var(--text-muted))] mt-1">Sync missing keys across languages</div>
        </button>
      </div>

      {/* Advanced Validate Options */}
      <div className="rounded-2xl border border-[rgb(var(--border-subtle))] bg-[rgb(var(--bg-surface))] overflow-hidden">
        <button
          onClick={() => setShowAdvanced(!showAdvanced)}
          className="w-full flex items-center justify-between p-4 text-sm font-semibold text-[rgb(var(--text-primary))] hover:bg-[rgb(var(--bg-surface-hover))] transition-all"
        >
          <div className="flex items-center gap-2">
            <Settings2 className="w-4 h-4 text-[rgb(var(--text-muted))]" />
            Advanced Validation Options
          </div>
          <ChevronDown className={cn("w-4 h-4 text-[rgb(var(--text-muted))] transition-transform", showAdvanced && "rotate-180")} />
        </button>
        {showAdvanced && (
          <div className="px-4 pb-4 space-y-4 border-t border-[rgb(var(--border-subtle))]">
            <p className="text-xs text-[rgb(var(--text-muted))] pt-3">
              These options apply to all Validate actions above.
            </p>
            {/* Module filter */}
            <div>
              <label className="text-xs text-[rgb(var(--text-muted))] mb-1 block">Filter by Module</label>
              <select
                value={valModule}
                onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setValModule(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[rgb(var(--bg-base))] border border-[rgb(var(--border-subtle))] text-sm text-[rgb(var(--text-primary))] focus:outline-none focus:ring-1 focus:ring-blue-500/50"
              >
                <option value="">All Modules</option>
                {modules.map((m: ModuleInfo) => (
                  <option key={m.name} value={m.name}>{m.name}</option>
                ))}
              </select>
            </div>
            {/* Flag toggles */}
            <div className="flex flex-wrap gap-3">
              {([
                { key: "deep", label: "Deep Audit", desc: "Cross-ref definitions vs usage", state: valDeep, setter: setValDeep, color: "purple" },
                { key: "unused", label: "Detect Unused", desc: "Find dead keys", state: valUnused, setter: setValUnused, color: "rose" },
                { key: "missing", label: "Detect Missing", desc: "Keys used but not defined", state: valMissing, setter: setValMissing, color: "amber" },
                { key: "report", label: "Generate Report", desc: "Machine-readable output", state: valReport, setter: setValReport, color: "blue" },
                { key: "dryRun", label: "Dry Run", desc: "Preview only, no changes", state: valDryRun, setter: setValDryRun, color: "cyan" },
              ] as const).map(({ key, label, desc, state, setter, color }) => (
                <label key={key} className={cn(
                  "flex flex-col px-3 py-2 rounded-lg cursor-pointer border text-xs font-medium transition-all select-none min-w-[120px]",
                  state
                    ? `bg-${color}-500/20 text-${color}-400 border-${color}-500/30`
                    : "text-[rgb(var(--text-muted))] border-[rgb(var(--border-subtle))] hover:bg-[rgb(var(--surface-hover))]"
                )}>
                  <div className="flex items-center gap-2">
                    <input type="checkbox" className="rounded text-violet-500 w-3.5 h-3.5" checked={state} onChange={e => setter(e.target.checked)} />
                    {label}
                  </div>
                  <span className="text-[10px] opacity-70 mt-0.5">{desc}</span>
                </label>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Locale Stats / Fix Undefined / Export — NEW */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {/* Stats Dashboard */}
        <button
          onClick={() => runAction("Locale Stats", () => engineApi.localeStats(valModule || undefined))}
          disabled={!!pending}
          className="group flex flex-col p-5 rounded-2xl border border-[rgb(var(--border-subtle))] bg-[rgb(var(--bg-surface))] hover:border-[rgb(var(--border-default))] hover:bg-[rgb(var(--bg-surface-hover))] transition-all text-left"
        >
          <div className="p-2.5 rounded-xl bg-gradient-to-br from-sky-500 to-cyan-500 w-fit mb-3">
            {pending === "Locale Stats" ? <Loader2 className="w-5 h-5 text-white animate-spin" /> : <BarChart3 className="w-5 h-5 text-white" />}
          </div>
          <div className="text-sm font-semibold text-[rgb(var(--text-primary))]">Locale Stats</div>
          <div className="text-xs text-[rgb(var(--text-muted))] mt-1">Parity %, key counts, module breakdown</div>
        </button>

        {/* Fix Undefined */}
        <div className="rounded-2xl border border-[rgb(var(--border-subtle))] bg-[rgb(var(--bg-surface))] p-5 space-y-3">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-xl bg-gradient-to-br from-orange-500 to-red-500 w-fit">
              <AlertTriangle className="w-4 h-4 text-white" />
            </div>
            <div>
              <div className="text-sm font-semibold text-[rgb(var(--text-primary))]">Fix Undefined</div>
              <div className="text-xs text-[rgb(var(--text-muted))]">Scaffold [TODO] keys for undefined t() calls</div>
            </div>
          </div>
          <div className="flex gap-2 items-center">
            <select
              value={fixModule}
              onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setFixModule(e.target.value)}
              className="flex-1 px-2 py-1.5 rounded-lg bg-[rgb(var(--bg-base))] border border-[rgb(var(--border-subtle))] text-xs text-[rgb(var(--text-primary))] focus:outline-none"
            >
              <option value="">All Modules</option>
              {modules.map((m: ModuleInfo) => (
                <option key={m.name} value={m.name}>{m.name}</option>
              ))}
            </select>
            <label className="flex items-center gap-1 text-xs text-[rgb(var(--text-secondary))]">
              <input type="checkbox" checked={fixDryRun} onChange={e => setFixDryRun(e.target.checked)} className="rounded" />
              Dry
            </label>
          </div>
          <button
            onClick={() => runAction("Fix Undefined", () => engineApi.localeFixUndefined({ module: fixModule || undefined, dryRun: fixDryRun || undefined }))}
            disabled={!!pending}
            className="w-full py-1.5 px-3 rounded-xl bg-gradient-to-r from-orange-500 to-red-500 text-white text-xs font-semibold hover:from-orange-600 hover:to-red-600 disabled:opacity-50 transition-all flex items-center justify-center gap-1.5"
          >
            {pending === "Fix Undefined" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <AlertTriangle className="w-3.5 h-3.5" />}
            Fix Undefined Keys
          </button>
        </div>

        {/* Export */}
        <div className="rounded-2xl border border-[rgb(var(--border-subtle))] bg-[rgb(var(--bg-surface))] p-5 space-y-3">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-xl bg-gradient-to-br from-teal-500 to-green-500 w-fit">
              <Download className="w-4 h-4 text-white" />
            </div>
            <div>
              <div className="text-sm font-semibold text-[rgb(var(--text-primary))]">Export Audit</div>
              <div className="text-xs text-[rgb(var(--text-muted))]">Export full locale audit as JSON</div>
            </div>
          </div>
          <select
            value={exportModule}
            onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setExportModule(e.target.value)}
            className="w-full px-2 py-1.5 rounded-lg bg-[rgb(var(--bg-base))] border border-[rgb(var(--border-subtle))] text-xs text-[rgb(var(--text-primary))] focus:outline-none"
          >
            <option value="">All Modules</option>
            {modules.map((m: ModuleInfo) => (
              <option key={m.name} value={m.name}>{m.name}</option>
            ))}
          </select>
          <button
            onClick={() => runAction("Export Locales", () => engineApi.localeExport({ module: exportModule || undefined }))}
            disabled={!!pending}
            className="w-full py-1.5 px-3 rounded-xl bg-gradient-to-r from-teal-500 to-green-500 text-white text-xs font-semibold hover:from-teal-600 hover:to-green-600 disabled:opacity-50 transition-all flex items-center justify-center gap-1.5"
          >
            {pending === "Export Locales" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
            Export Audit JSON
          </button>
        </div>
      </div>

      {/* Add Language & Sync Module */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Add Language */}
        <div className="rounded-2xl border border-[rgb(var(--border-subtle))] bg-[rgb(var(--bg-surface))] p-6 space-y-4">
          <div className="flex items-center gap-2">
            <FilePlus className="w-5 h-5 text-blue-400" />
            <h2 className="text-base font-semibold text-[rgb(var(--text-primary))]">Add Language</h2>
          </div>
          <p className="text-xs text-[rgb(var(--text-muted))]">
            Scaffold locale files for a new language (e.g., fr, de, es, ru, zh)
          </p>
          <div className="flex gap-2">
            <input
              type="text"
              value={newLang}
              onChange={(e) => setNewLang(e.target.value.toLowerCase())}
              placeholder="Language code (e.g. fr)"
              maxLength={5}
              className="flex-1 px-3 py-2 rounded-lg bg-[rgb(var(--bg-base))] border border-[rgb(var(--border-subtle))] text-sm text-[rgb(var(--text-primary))] placeholder:text-[rgb(var(--text-muted))] focus:outline-none focus:ring-1 focus:ring-blue-500/50"
            />
            <label className="flex items-center gap-1.5 text-xs text-[rgb(var(--text-secondary))]">
              <input
                type="checkbox"
                checked={includeDocs}
                onChange={(e) => setIncludeDocs(e.target.checked)}
                className="rounded"
              />
              + Docs
            </label>
          </div>
          <button
            onClick={() => runAction(`Add locale: ${newLang}`, () => engineApi.addLocale(newLang, { docs: includeDocs }))}
            disabled={!newLang || !!pending}
            className="w-full py-2 px-4 rounded-xl bg-gradient-to-r from-blue-500 to-cyan-500 text-white text-sm font-semibold hover:from-blue-600 hover:to-cyan-600 disabled:opacity-50 transition-all flex items-center justify-center gap-2"
          >
            {pending?.startsWith("Add locale") ? <Loader2 className="w-4 h-4 animate-spin" /> : <FilePlus className="w-4 h-4" />}
            Add Language
          </button>
        </div>

        {/* Sync Module */}
        <div className="rounded-2xl border border-[rgb(var(--border-subtle))] bg-[rgb(var(--bg-surface))] p-6 space-y-4">
          <div className="flex items-center gap-2">
            <RefreshCw className="w-5 h-5 text-violet-400" />
            <h2 className="text-base font-semibold text-[rgb(var(--text-primary))]">Sync Module Locales</h2>
          </div>
          <p className="text-xs text-[rgb(var(--text-muted))]">
            Sync missing keys for a specific module across all languages
          </p>
          <select
            value={syncModule}
            onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setSyncModule(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-[rgb(var(--bg-base))] border border-[rgb(var(--border-subtle))] text-sm text-[rgb(var(--text-primary))] focus:outline-none focus:ring-1 focus:ring-blue-500/50"
          >
            <option value="">All Modules</option>
            {modules.map((m: ModuleInfo) => (
              <option key={m.name} value={m.name}>{m.name}</option>
            ))}
          </select>
          <button
            onClick={() => runAction(`Sync ${syncModule || "all"} locales`, () => engineApi.syncLocales({ module: syncModule || undefined }))}
            disabled={!!pending}
            className="w-full py-2 px-4 rounded-xl bg-gradient-to-r from-violet-500 to-purple-500 text-white text-sm font-semibold hover:from-violet-600 hover:to-purple-600 disabled:opacity-50 transition-all flex items-center justify-center gap-2"
          >
            {pending?.includes("locales") ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
            Sync Locales
          </button>
        </div>
      </div>
    </div>
  );
}
