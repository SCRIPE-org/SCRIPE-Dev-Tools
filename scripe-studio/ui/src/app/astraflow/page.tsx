"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  Workflow, Download, Copy, Play, SquareTerminal, RefreshCcw, Trash2, CheckCircle2, AlertTriangle, WifiOff,
  PackageCheck, Loader2, Check, CircleDot, Network, Bookmark, Stethoscope, Wrench,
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
import { downloadText, parseReport } from "@/components/astraflow/af-types";

type CommandName = AstraFlowCommandSpec["name"];
type Tab = "workbench" | "graph" | "baselines" | "doctor";

const DEFAULT_OUTPUT: Partial<Record<CommandName, string>> = {
  inspect: "json", validate: "json", report: "json", scan: "json", diff: "json",
};

interface FormState {
  kind: string; path: string; before: string; after: string; output: string; detail: boolean;
}

const emptyForm = (command: CommandName): FormState => ({
  kind: "", path: "", before: "", after: "", output: DEFAULT_OUTPUT[command] ?? "", detail: false,
});

function buildCliPreview(command: CommandName, f: FormState): string {
  const parts = ["scripe", "astraflow", command];
  if (command === "inspect" && f.kind) parts.push(f.kind);
  if (command === "diff") parts.push(f.before || "<before.json>", f.after || "<after.json>");
  else if (f.path) parts.push(f.path);
  if (f.output) parts.push("-o", f.output);
  if (command === "inspect" && f.detail) parts.push("--detail");
  return parts.join(" ");
}

function Segmented({ options, value, onChange, label }: {
  options: string[]; value: string; onChange: (v: string) => void; label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-lg border border-[rgb(var(--border-default))] p-0.5 bg-[rgb(var(--bg-inset))]">
      {options.map((o) => (
        <button key={o} type="button" role="radio" aria-checked={value === o} onClick={() => onChange(o)}
          className={cn("px-3 py-1 text-xs rounded-md transition-colors",
            value === o ? "bg-[rgb(var(--bg-surface))] text-[rgb(var(--text-primary))] font-semibold shadow-sm" : "text-[rgb(var(--text-secondary))] hover:text-[rgb(var(--text-primary))]")}>
          {o}
        </button>
      ))}
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label className="text-xs font-semibold text-[rgb(var(--text-primary))]">{label}</label>
      {children}
      {hint && <p className="text-[11px] text-[rgb(var(--text-muted))]">{hint}</p>}
    </div>
  );
}

const inputCls = "w-full rounded-lg border border-[rgb(var(--border-default))] bg-[rgb(var(--bg-base))] px-3 py-2 text-sm text-[rgb(var(--text-primary))] placeholder:text-[rgb(var(--text-muted))] focus:outline-none focus:border-[rgb(var(--accent-primary))]";
const iconBtn = "p-1.5 text-[rgb(var(--text-secondary))] hover:text-[rgb(var(--text-primary))] disabled:opacity-40";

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
  const [resultTab, setResultTab] = useState<"view" | "raw">("view");
  const [confirmUninstall, setConfirmUninstall] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Graph tab state
  const [graphPath, setGraphPath] = useState("");
  const [graphDirection, setGraphDirection] = useState("TB");
  const [graphCluster, setGraphCluster] = useState(true);
  const [graphBusy, setGraphBusy] = useState(false);
  const [graphError, setGraphError] = useState("");
  const [graph, setGraph] = useState<{ mermaid: string; dot: string } | null>(null);

  const refresh = useCallback(async () => {
    try { setStatus(await engineApi.astraflowStatus()); } catch { /* engine offline */ }
  }, []);

  useEffect(() => {
    if (!connected) return;
    refresh();
    engineApi.astraflowCommands().then((r) => setCommands(r.commands)).catch(() => {});
  }, [connected, refresh]);

  useEffect(() => () => { if (pollRef.current) clearInterval(pollRef.current); }, []);

  const installed = !!status?.installed;
  const spec = commands.find((c) => c.name === active);
  const workbenchCommands = commands.filter((c) => c.name !== "graph");

  const selectCommand = (name: CommandName) => { setActive(name); setForm(emptyForm(name)); setResult(null); };
  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setForm((f) => ({ ...f, [k]: v }));

  /** After install/update/uninstall streams in the terminal, poll status until it settles. */
  const pollStatus = () => {
    setWaiting(true);
    let tries = 0;
    if (pollRef.current) clearInterval(pollRef.current);
    pollRef.current = setInterval(async () => {
      tries += 1;
      await refresh();
      if (tries >= 20) { if (pollRef.current) clearInterval(pollRef.current); setWaiting(false); }
    }, 3000);
  };

  const lifecycle = async (action: "install" | "update" | "uninstall") => {
    if (!connected) { toast.error("Engine not connected"); return; }
    const fn = action === "install" ? () => engineApi.astraflowInstall()
      : action === "update" ? () => engineApi.astraflowUpdate()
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
    if (!connected) { toast.error("Engine not connected"); return; }
    setBusy(true);
    setResult(null);
    try {
      const r = await engineApi.astraflowPreview(toRequest());
      setResult(r);
      setResultTab("view");
      if (!r.ok && !r.stdout) toast.error("AstraFlow reported an error. See the output below.");
    } catch (err: any) { toast.error(err.message); } finally { setBusy(false); }
  };

  const openInTerminal = () => runCmd(() => engineApi.astraflowRun(toRequest()), `astraflow ${active}`);

  const generateGraph = async () => {
    if (!connected) { toast.error("Engine not connected"); return; }
    setGraphBusy(true);
    setGraphError("");
    try {
      const base = { command: "graph" as const, path: graphPath || undefined, cluster: graphCluster || undefined };
      const [m, d] = await Promise.all([
        engineApi.astraflowPreview({ ...base, format: "mermaid", direction: graphDirection }),
        engineApi.astraflowPreview({ ...base, format: "dot" }),
      ]);
      if (!m.ok) throw new Error(m.stderr || "astraflow graph failed");
      setGraph({ mermaid: m.stdout, dot: d.ok ? d.stdout : "" });
    } catch (e: any) { setGraph(null); setGraphError(e.message); } finally { setGraphBusy(false); }
  };

  const runFix = (fix: string) => {
    if (fix.startsWith("scripe astraflow update")) lifecycle("update");
    else if (fix.startsWith("scripe astraflow install")) lifecycle("install");
    else if (fix.startsWith("scripe astraflow scan")) { selectCommand("scan"); setTab("workbench"); toast.info("Pick an output format and press Run."); }
    else toast.info(`Run in a terminal: ${fix}`);
  };

  const cliLine = buildCliPreview(active, form);
  const copy = (text: string, what: string) => navigator.clipboard.writeText(text).then(() => toast.success(`${what} copied`));

  const extension = form.output === "markdown" ? "md" : form.output === "sarif" ? "sarif" : form.output === "json" ? "json" : "txt";
  const mime = form.output === "json" || form.output === "sarif" ? "application/json" : "text/plain";
  const parsedReport = result?.stdout && form.output === "json" ? parseReport(result.stdout) : null;
  const packages = Object.entries(status?.packages ?? {});

  const steps = [
    { label: "Install the AstraFlow CLI", done: installed, detail: installed ? `Version ${status?.installedVersion}` : "dotnet tool, installed at the pinned version" },
    { label: "Match the pinned package version", done: status?.inSync === true, detail: status?.pinnedCliVersion ? `Pinned: ${status.pinnedCliVersion}` : "Not pinned in Directory.Packages.props" },
    { label: "Run your first report", done: !!result?.ok || !!graph, detail: "Pick a command and press Run, or draw the graph" },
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
      <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-[rgb(var(--accent-primary))] flex items-center justify-center"><Workflow className="w-5 h-5 text-white" /></div>
          <div>
            <h1 className="text-xl font-bold text-[rgb(var(--text-primary))]">AstraFlow</h1>
            <p className="text-xs text-[rgb(var(--text-muted))]">Install, inspect, graph, baseline and diagnose handlers, mappings and pipelines</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className={cn("inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold border",
            installed && status?.inSync !== false ? "border-emerald-500/40 text-emerald-500" : "border-amber-500/40 text-amber-500")}>
            {installed && status?.inSync !== false ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertTriangle className="w-3.5 h-3.5" />}
            {installed ? `CLI ${status?.installedVersion}${status?.inSync === false ? ` (pinned ${status.pinnedCliVersion})` : ""}` : "CLI not installed"}
          </span>
          {!installed && (
            <button type="button" onClick={() => lifecycle("install")} className="inline-flex items-center gap-2 rounded-lg bg-[rgb(var(--accent-primary))] px-3 py-2 text-xs font-semibold text-white">
              <PackageCheck className="w-4 h-4" /> Install CLI
            </button>
          )}
          {installed && status?.inSync === false && (
            <button type="button" onClick={() => lifecycle("update")} className="inline-flex items-center gap-2 rounded-lg bg-[rgb(var(--accent-primary))] px-3 py-2 text-xs font-semibold text-white">
              <RefreshCcw className="w-4 h-4" /> Update to {status?.pinnedCliVersion}
            </button>
          )}
          {installed && (
            <button type="button" onClick={() => setConfirmUninstall(true)} aria-label="Uninstall AstraFlow CLI" className="rounded-lg border border-[rgb(var(--border-default))] p-2 text-[rgb(var(--text-secondary))] hover:text-red-500">
              <Trash2 className="w-4 h-4" />
            </button>
          )}
          {waiting && <Loader2 className="w-4 h-4 animate-spin text-[rgb(var(--text-muted))]" aria-label="Waiting for the tool to finish" />}
        </div>
      </motion.div>

      {/* Setup steps */}
      <section aria-label="Setup" className="glass-card p-4">
        <ol className="grid gap-3 md:grid-cols-3">
          {steps.map((s, i) => (
            <li key={s.label} className="flex items-start gap-3">
              <span className={cn("mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold",
                s.done ? "bg-emerald-500 text-white" : "border border-[rgb(var(--border-default))] text-[rgb(var(--text-muted))]")}>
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
      <div role="tablist" aria-label="AstraFlow sections" className="flex gap-1 border-b border-[rgb(var(--border-subtle))]">
        {tabs.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
            className={cn("inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm transition-colors -mb-px",
              tab === t.id ? "border-[rgb(var(--accent-primary))] font-semibold text-[rgb(var(--text-primary))]" : "border-transparent text-[rgb(var(--text-secondary))] hover:text-[rgb(var(--text-primary))]")}>
            <t.icon className="h-4 w-4" /> {t.label}
          </button>
        ))}
      </div>

      {/* Workbench */}
      {tab === "workbench" && (
        <section aria-label="Command workbench" className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
            <div className="glass-card p-2 h-fit" role="listbox" aria-label="AstraFlow commands">
              {workbenchCommands.map((c) => (
                <button key={c.name} type="button" role="option" aria-selected={active === c.name} onClick={() => selectCommand(c.name)}
                  className={cn("w-full text-left rounded-lg px-3 py-2.5 transition-colors", active === c.name ? "bg-[rgb(var(--bg-inset))]" : "hover:bg-[rgb(var(--bg-inset))]/60")}>
                  <div className="flex items-center gap-2">
                    <CircleDot className={cn("w-3.5 h-3.5", active === c.name ? "text-[rgb(var(--accent-primary))]" : "text-[rgb(var(--text-muted))]")} />
                    <span className="text-sm font-semibold text-[rgb(var(--text-primary))]">{c.name}</span>
                  </div>
                  <p className="mt-0.5 pl-5 text-xs text-[rgb(var(--text-muted))]">{c.summary}</p>
                </button>
              ))}
              <button type="button" onClick={() => setTab("graph")} className="w-full text-left rounded-lg px-3 py-2.5 hover:bg-[rgb(var(--bg-inset))]/60">
                <div className="flex items-center gap-2"><Network className="w-3.5 h-3.5 text-[rgb(var(--text-muted))]" /><span className="text-sm font-semibold text-[rgb(var(--text-primary))]">graph</span></div>
                <p className="mt-0.5 pl-5 text-xs text-[rgb(var(--text-muted))]">Opens the interactive graph tab</p>
              </button>
            </div>

            <div className="space-y-4">
              <div className="glass-card p-5 space-y-5">
                {spec && spec.name !== "graph" && (
                  <>
                    <div>
                      <h2 className="text-base font-semibold text-[rgb(var(--text-primary))]">astraflow {spec.name}</h2>
                      <p className="text-xs text-[rgb(var(--text-muted))] font-mono mt-1">{spec.usage}</p>
                    </div>
                    <div className="grid gap-4 md:grid-cols-2">
                      {spec.kinds.length > 0 && (
                        <Field label="What to inspect" hint="Leave on all to include everything">
                          <Segmented label="Inspect kind" options={["all", ...spec.kinds]} value={form.kind || "all"} onChange={(v) => set("kind", v === "all" ? "" : v)} />
                        </Field>
                      )}
                      {spec.name !== "diff" ? (
                        <Field label="Path" hint="Relative to the SCRIPE root. Empty means SCRIPE-Backend">
                          <input className={inputCls} value={form.path} onChange={(e) => set("path", e.target.value)} placeholder="SCRIPE-Backend" />
                        </Field>
                      ) : (
                        <>
                          <Field label="Before report" hint="A JSON report from an earlier run (see the Baselines tab)">
                            <input className={inputCls} value={form.before} onChange={(e) => set("before", e.target.value)} placeholder=".scripe/astraflow/baselines/baseline.json" />
                          </Field>
                          <Field label="After report">
                            <input className={inputCls} value={form.after} onChange={(e) => set("after", e.target.value)} placeholder="reports/astraflow-after.json" />
                          </Field>
                        </>
                      )}
                      {spec.outputs.length > 0 && (
                        <Field label="Output format">
                          <Segmented label="Output format" options={spec.outputs} value={form.output} onChange={(v) => set("output", v)} />
                        </Field>
                      )}
                      {spec.flags.includes("detail") && (
                        <label className="flex items-center gap-2 text-xs text-[rgb(var(--text-primary))]">
                          <input type="checkbox" checked={form.detail} onChange={(e) => set("detail", e.target.checked)} /> Include detail rows (the matching source line)
                        </label>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 rounded-lg bg-[rgb(var(--bg-inset))] px-3 py-2">
                      <code className="flex-1 min-w-0 truncate text-xs font-mono text-[rgb(var(--text-primary))]" title={cliLine}>{cliLine}</code>
                      <button type="button" onClick={() => copy(cliLine, "Command")} aria-label="Copy command" className={iconBtn}><Copy className="w-4 h-4" /></button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button type="button" onClick={runPreview} disabled={busy || !installed}
                        className="inline-flex items-center gap-2 rounded-lg bg-[rgb(var(--accent-primary))] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />} Run
                      </button>
                      <button type="button" onClick={openInTerminal} disabled={!installed}
                        className="inline-flex items-center gap-2 rounded-lg border border-[rgb(var(--border-default))] px-4 py-2 text-sm text-[rgb(var(--text-primary))] disabled:opacity-50">
                        <SquareTerminal className="w-4 h-4" /> Open in terminal
                      </button>
                      {busy && <span className="text-xs text-[rgb(var(--text-muted))]">Analyzing the solution can take several seconds. Scan is the slowest.</span>}
                      {!installed && <span className="text-xs text-amber-500">Install the CLI first to run commands.</span>}
                    </div>
                  </>
                )}
              </div>

              {result && (
                <div className="glass-card p-5 space-y-3" aria-live="polite">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {result.ok ? <CheckCircle2 className="w-4 h-4 text-emerald-500" /> : <AlertTriangle className="w-4 h-4 text-amber-500" />}
                      <span className="text-sm font-semibold text-[rgb(var(--text-primary))]">{result.ok ? "Result" : `Finished with exit code ${result.exitCode ?? 1}`}</span>
                      <span className="text-xs text-[rgb(var(--text-muted))]">{(result.durationMs / 1000).toFixed(1)}s</span>
                    </div>
                    <div className="flex items-center gap-2">
                      {parsedReport && <Segmented label="Result view" options={["view", "raw"]} value={resultTab} onChange={(v) => setResultTab(v as "view" | "raw")} />}
                      <button type="button" onClick={() => copy(result.stdout || result.stderr || "", "Output")} aria-label="Copy output" className={iconBtn}><Copy className="w-4 h-4" /></button>
                      <button type="button" onClick={() => downloadText(`astraflow-${active}.${extension}`, result.stdout, mime)} disabled={!result.stdout} aria-label="Download output" className={iconBtn}><Download className="w-4 h-4" /></button>
                    </div>
                  </div>
                  {parsedReport && resultTab === "view"
                    ? <ReportView report={parsedReport} filenameBase={`astraflow-${active}`} />
                    : (
                      <pre className="max-h-96 overflow-auto rounded-lg bg-[rgb(var(--bg-inset))] p-3 text-xs font-mono text-[rgb(var(--text-secondary))] whitespace-pre-wrap">
                        {result.stdout || result.stderr || "No output"}{result.stdout && result.stderr ? `\n${result.stderr}` : ""}
                      </pre>
                    )}
                </div>
              )}
            </div>
          </div>

          <ExportCard installed={installed} onExport={() => runCmd(() => engineApi.astraflowExport(), "AstraFlow export")} />

          {packages.length > 0 && (
            <section aria-label="Pinned package family" className="glass-card p-5">
              <h2 className="text-sm font-semibold text-[rgb(var(--text-primary))] mb-3">Pinned package family</h2>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {packages.map(([name, version]) => (
                  <div key={name} className="flex items-center justify-between rounded-lg border border-[rgb(var(--border-subtle))] px-3 py-2">
                    <span className="text-xs font-mono text-[rgb(var(--text-primary))]">{name}</span>
                    <span className="text-xs font-semibold text-[rgb(var(--text-secondary))]">{version}</span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </section>
      )}

      {/* Graph */}
      {tab === "graph" && (
        <section aria-label="Graph" className="space-y-4">
          <div className="glass-card p-5 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-[rgb(var(--text-primary))]">Handler and mapping graph</h2>
              <p className="text-xs text-[rgb(var(--text-muted))] mt-1">Runs <code>astraflow graph</code> and draws it here. Large solutions have close to a thousand nodes, so the viewer starts with the smaller sections and lets you add the rest.</p>
            </div>
            <div className="flex flex-wrap items-end gap-4">
              <Field label="Path"><input className={cn(inputCls, "w-64")} value={graphPath} onChange={(e) => setGraphPath(e.target.value)} placeholder="SCRIPE-Backend" /></Field>
              <Field label="Direction"><Segmented label="Graph direction" options={["TB", "LR"]} value={graphDirection} onChange={setGraphDirection} /></Field>
              <label className="flex items-center gap-2 pb-2 text-xs text-[rgb(var(--text-primary))]"><input type="checkbox" checked={graphCluster} onChange={(e) => setGraphCluster(e.target.checked)} /> Group by section</label>
              <button type="button" onClick={generateGraph} disabled={graphBusy || !installed}
                className="inline-flex items-center gap-2 rounded-lg bg-[rgb(var(--accent-primary))] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                {graphBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Network className="w-4 h-4" />} Generate graph
              </button>
              {!installed && <span className="pb-2 text-xs text-amber-500">Install the CLI first.</span>}
            </div>
            {graphError && <p className="text-xs text-red-500">{graphError}</p>}
          </div>
          {graph && <div className="glass-card p-5"><GraphViewer source={graph.mermaid} dotSource={graph.dot} /></div>}
        </section>
      )}

      {tab === "baselines" && <BaselinesPanel installed={installed} />}
      {tab === "doctor" && <DoctorPanel onRunFix={runFix} />}

      <ConfirmationDialog
        open={confirmUninstall}
        onClose={() => setConfirmUninstall(false)}
        onConfirm={() => { setConfirmUninstall(false); lifecycle("uninstall"); }}
        severity="warning"
        title="Uninstall the AstraFlow CLI?"
        description="This removes the global AstraFlow.Cli dotnet tool. Your code and packages are not changed."
        consequences={["The astraflow command stops working until you install it again", "Studio and scripe astraflow commands will ask you to reinstall"]}
        confirmLabel="Uninstall"
      />
    </div>
  );
}
