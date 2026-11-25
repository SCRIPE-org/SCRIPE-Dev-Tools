"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  Bookmark, GitCompareArrows, Download, Loader2, Plus, Minus, CheckCircle2, AlertTriangle, XCircle,
  Stethoscope, RefreshCcw, SquareTerminal, PackageOpen,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { engineApi, type AstraFlowBaseline, type AstraFlowDoctorCheck } from "@/lib/engine-client";
import { downloadText, type CompareResult } from "./af-types";

const btn = "inline-flex items-center gap-1.5 rounded-lg border border-[rgb(var(--border-default))] px-2.5 py-1.5 text-xs text-[rgb(var(--text-primary))] hover:bg-[rgb(var(--bg-inset))] disabled:opacity-40";
const primary = "inline-flex items-center gap-2 rounded-lg bg-[rgb(var(--accent-primary))] px-3 py-2 text-xs font-semibold text-white disabled:opacity-50";

function DiffList({ title, items, kind }: { title: string; items: string[]; kind: "added" | "removed" }) {
  const Icon = kind === "added" ? Plus : Minus;
  return (
    <div className="rounded-lg border border-[rgb(var(--border-default))]">
      <h4 className={cn("flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border-b border-[rgb(var(--border-subtle))]", kind === "added" ? "text-emerald-500" : "text-red-500")}>
        <Icon className="h-3.5 w-3.5" /> {title} ({items.length})
      </h4>
      <ul className="max-h-72 overflow-auto">
        {items.slice(0, 300).map((i) => <li key={i} className="px-3 py-1 font-mono text-[11px] text-[rgb(var(--text-secondary))]">{i}</li>)}
        {items.length === 0 && <li className="px-3 py-3 text-xs text-[rgb(var(--text-muted))]">None</li>}
        {items.length > 300 && <li className="px-3 py-2 text-[11px] text-[rgb(var(--text-muted))]">Showing 300 of {items.length}.</li>}
      </ul>
    </div>
  );
}

export function BaselinesPanel({ installed }: { installed: boolean }) {
  const [list, setList] = useState<AstraFlowBaseline[]>([]);
  const [name, setName] = useState("baseline");
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<CompareResult | null>(null);

  const load = useCallback(async () => {
    try { setList((await engineApi.astraflowBaselines()).baselines); } catch { /* engine offline */ }
  }, []);
  useEffect(() => { load(); }, [load]);

  const save = async () => {
    setBusy("save");
    try {
      const r = await engineApi.astraflowBaseline(name);
      toast.success(`Baseline "${r.name}" saved (${r.total} items)`);
      await load();
    } catch (e: any) { toast.error(e.message); } finally { setBusy(null); }
  };

  const compare = async (baseline: string) => {
    setBusy(`compare:${baseline}`);
    setResult(null);
    try { setResult(await engineApi.astraflowCompare(baseline)); }
    catch (e: any) { toast.error(e.message); } finally { setBusy(null); }
  };

  const download = async (baseline: string) => {
    try {
      const content = await engineApi.astraflowBaselineContent(baseline);
      downloadText(`astraflow-baseline-${baseline}.json`, JSON.stringify(content), "application/json");
    } catch (e: any) { toast.error(e.message); }
  };

  const nameOk = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(name);

  return (
    <div className="space-y-4">
      <div className="glass-card p-5 space-y-3">
        <div>
          <h2 className="text-base font-semibold text-[rgb(var(--text-primary))]">Baselines</h2>
          <p className="text-xs text-[rgb(var(--text-muted))] mt-1">
            A baseline is a saved JSON report. Compare later to see which handlers, notifications, mappings and projections were added or removed.
            Item ids contain line numbers, so inserting a line above a handler shows up as one removal and one addition.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="space-y-1">
            <span className="text-xs font-semibold text-[rgb(var(--text-primary))]">Name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} aria-invalid={!nameOk}
              className="block w-56 rounded-lg border border-[rgb(var(--border-default))] bg-[rgb(var(--bg-base))] px-3 py-2 text-sm text-[rgb(var(--text-primary))] focus:outline-none focus:border-[rgb(var(--accent-primary))]" />
          </label>
          <button type="button" className={primary} disabled={!installed || !nameOk || busy !== null} onClick={save}>
            {busy === "save" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Bookmark className="h-4 w-4" />} Save baseline
          </button>
          {!nameOk && <span className="text-xs text-red-500">Letters, digits, dot, dash, underscore.</span>}
          {!installed && <span className="text-xs text-amber-500">Install the CLI first.</span>}
          <span className="ml-auto text-[11px] text-[rgb(var(--text-muted))]">Analyzing SCRIPE-Backend takes several seconds.</span>
        </div>
      </div>

      <div className="glass-card p-2">
        {list.length === 0 && <p className="p-4 text-sm text-[rgb(var(--text-muted))]">No baselines yet. Save one to start comparing.</p>}
        {list.map((b) => (
          <div key={b.name} className="flex flex-wrap items-center gap-3 rounded-lg px-3 py-2.5 hover:bg-[rgb(var(--bg-inset))]/60">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-[rgb(var(--text-primary))]">{b.name}</div>
              <div className="text-[11px] text-[rgb(var(--text-muted))]">
                {b.items} items · {b.createdAt ? new Date(b.createdAt).toLocaleString() : "unknown date"} ·{" "}
                {Object.entries(b.sections).map(([k, v]) => `${k} ${v}`).join(", ")}
              </div>
            </div>
            <button type="button" className={btn} onClick={() => download(b.name)} aria-label={`Download baseline ${b.name}`}><Download className="h-3.5 w-3.5" /> JSON</button>
            <button type="button" className={btn} disabled={!installed || busy !== null} onClick={() => compare(b.name)}>
              {busy === `compare:${b.name}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <GitCompareArrows className="h-3.5 w-3.5" />} Compare now
            </button>
          </div>
        ))}
      </div>

      {result && (
        <div className="glass-card p-5 space-y-3" aria-live="polite">
          <div className="flex items-center gap-2">
            {result.status === "ok" ? <CheckCircle2 className="h-4 w-4 text-emerald-500" /> : <AlertTriangle className="h-4 w-4 text-amber-500" />}
            <span className="text-sm font-semibold text-[rgb(var(--text-primary))]">
              {result.status === "ok" ? `No changes since "${result.baseline}"` : `Changed since "${result.baseline}"`}
            </span>
            <button type="button" className={cn(btn, "ml-auto")} onClick={() => downloadText(`astraflow-compare-${result.baseline}.json`, JSON.stringify(result, null, 2), "application/json")}>
              <Download className="h-3.5 w-3.5" /> JSON
            </button>
          </div>
          {result.status !== "ok" && (
            <div className="grid gap-3 md:grid-cols-2">
              <DiffList title="Added" items={result.added} kind="added" />
              <DiffList title="Removed" items={result.removed} kind="removed" />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const CHECK_STYLE = {
  ok: { icon: CheckCircle2, cls: "text-emerald-500", label: "Pass" },
  warn: { icon: AlertTriangle, cls: "text-amber-500", label: "Warning" },
  fail: { icon: XCircle, cls: "text-red-500", label: "Fail" },
} as const;

export function DoctorPanel({ onRunFix }: { onRunFix: (fix: string) => void }) {
  const [checks, setChecks] = useState<AstraFlowDoctorCheck[] | null>(null);
  const [busy, setBusy] = useState(false);

  const run = useCallback(async () => {
    setBusy(true);
    try { setChecks((await engineApi.astraflowDoctor()).checks); }
    catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  }, []);
  useEffect(() => { run(); }, [run]);

  const failing = checks?.filter((c) => c.status === "fail").length ?? 0;
  const warning = checks?.filter((c) => c.status === "warn").length ?? 0;

  return (
    <div className="glass-card p-5 space-y-4">
      <div className="flex items-center gap-3">
        <Stethoscope className="h-5 w-5 text-[rgb(var(--accent-primary))]" />
        <div>
          <h2 className="text-base font-semibold text-[rgb(var(--text-primary))]">Doctor</h2>
          <p className="text-xs text-[rgb(var(--text-muted))]">Checks the CLI, package family lockstep, central package management and generator isolation.</p>
        </div>
        <button type="button" className={cn(btn, "ml-auto")} onClick={run} disabled={busy}>
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCcw className="h-3.5 w-3.5" />} Re-run
        </button>
      </div>

      {checks && (
        <p className="text-xs text-[rgb(var(--text-secondary))]" aria-live="polite">
          {failing === 0 && warning === 0 ? "Everything is healthy." : `${failing} failing, ${warning} warning.`}
        </p>
      )}

      <ul className="divide-y divide-[rgb(var(--border-subtle))]">
        {(checks ?? []).map((c) => {
          const s = CHECK_STYLE[c.status];
          const Icon = s.icon;
          const isCommand = c.fix?.startsWith("scripe ");
          return (
            <li key={c.id} className="flex items-start gap-3 py-3">
              <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", s.cls)} aria-label={s.label} />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-[rgb(var(--text-primary))]">{c.title}</div>
                <div className="text-xs text-[rgb(var(--text-secondary))]">{c.message}</div>
                {c.fix && c.status !== "ok" && <div className="mt-1 text-[11px] font-mono text-[rgb(var(--text-muted))]">Fix: {c.fix}</div>}
              </div>
              {isCommand && c.status !== "ok" && (
                <button type="button" className={btn} onClick={() => onRunFix(c.fix!)}><SquareTerminal className="h-3.5 w-3.5" /> Run fix</button>
              )}
            </li>
          );
        })}
        {checks === null && <li className="py-6 text-sm text-[rgb(var(--text-muted))]">Running checks…</li>}
      </ul>
    </div>
  );
}

export function ExportCard({ installed, onExport }: { installed: boolean; onExport: () => void }) {
  return (
    <div className="glass-card p-5 flex flex-wrap items-center gap-4">
      <PackageOpen className="h-6 w-6 text-[rgb(var(--accent-primary))]" />
      <div className="min-w-0 flex-1">
        <h2 className="text-base font-semibold text-[rgb(var(--text-primary))]">Export everything</h2>
        <p className="text-xs text-[rgb(var(--text-muted))]">
          Writes report (json, markdown, sarif, text), the graph (mermaid and dot), scan and validate into <code>reports/astraflow/&lt;timestamp&gt;</code>.
          Use it for CI artifacts and reviews. Progress streams in the terminal.
        </p>
      </div>
      <button type="button" className={primary} disabled={!installed} onClick={onExport}><SquareTerminal className="h-4 w-4" /> Export bundle</button>
    </div>
  );
}
