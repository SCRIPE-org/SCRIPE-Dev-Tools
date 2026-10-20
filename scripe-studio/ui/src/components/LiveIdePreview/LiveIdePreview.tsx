"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Code2, Copy, Check, GitCommit, Eye, Network, LayoutTemplate, FilePlus, FileEdit,
  FolderTree, Maximize2, Minimize2, Pin, Download, Upload, Trash2, Printer,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { PropertyItem } from "../PropertyBuilder/PropertyBuilder";
import type {
  CompositeIndexDef,
  CustomEndpointDef,
  EnterpriseToggles,
  EntityUiConfigDef,
  SecurityGovernanceDef,
  StateMachineDef,
} from "@/lib/blueprint";
import { DEFAULT_ENTERPRISE, DEFAULT_SECURITY_POLICY, DEFAULT_UI_CONFIG } from "@/lib/blueprint";
import {
  camel,
  defaultWidget,
  generateCqrsDiagram,
  generateErDiagram,
  generateFiles,
  type PreviewEntity,
} from "@/lib/preview-codegen";

export interface PreviewEntityInput {
  name: string;
  properties: PropertyItem[];
  paradigm?: "ddd" | "standard";
  enterprise?: EnterpriseToggles;
  stateMachine?: StateMachineDef;
  compositeIndexes?: CompositeIndexDef[];
  customEndpoints?: CustomEndpointDef[];
  securityPolicy?: SecurityGovernanceDef;
  uiConfig?: EntityUiConfigDef;
}

export interface LiveIdePreviewProps {
  moduleName: string;
  /** Single-entity mode (kept for backward compatibility) */
  entityName?: string;
  properties?: PropertyItem[];
  paradigm?: "ddd" | "standard";
  /** Multi-entity mode — takes precedence over entityName/properties */
  entities?: PreviewEntityInput[];
}

type Tab = "code" | "diff" | "diagram" | "mockup";

const TABS: { id: Tab; label: string; icon: typeof Eye }[] = [
  { id: "code", label: "Code", icon: Eye },
  { id: "diff", label: "Diff & DDL", icon: GitCommit },
  { id: "diagram", label: "Diagram", icon: Network },
  { id: "mockup", label: "UI Mockup", icon: LayoutTemplate },
];

function MermaidView({ source }: { source: string }) {
  const [svg, setSvg] = useState("");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const mermaid = (await import("mermaid")).default;
        mermaid.initialize({ startOnLoad: false, theme: "dark", securityLevel: "strict" });
        const id = `mmd-${Math.random().toString(36).slice(2)}`;
        const out = await mermaid.render(id, source);
        if (!cancelled) { setSvg(out.svg); setError(null); }
      } catch (e) {
        if (!cancelled) setError((e as Error).message);
      }
    })();
    return () => { cancelled = true; };
  }, [source]);
  if (error) {
    return <pre className="text-[11px] text-red-300 whitespace-pre-wrap p-3">Diagram render failed: {error}{"\n\n"}{source}</pre>;
  }
  // eslint-disable-next-line react/no-danger -- SVG produced by mermaid with securityLevel "strict"
  return <div className="p-3 overflow-auto [&_svg]:max-w-none" dangerouslySetInnerHTML={{ __html: svg }} />;
}

function sampleValue(p: PropertyItem, i: number): string {
  if (p.isEncryptedPii) return "••••••••";
  if (p.autoSequencePattern) return p.autoSequencePattern.replace("{YYYY}", "2026").replace("{MM}", "10").replace(/\{SEQ(?::(\d+))?\}/, (_, n) => String(i + 1).padStart(Number(n || 4), "0"));
  switch (p.type) {
    case "int": return String((i + 1) * 3);
    case "decimal": return p.format === "money" ? `$${((i + 1) * 149.5).toFixed(2)}` : ((i + 1) * 2.5).toFixed(2);
    case "bool": return i % 2 === 0 ? "Yes" : "No";
    case "enum": return p.enumValues?.[i % Math.max(1, p.enumValues.length)] ?? "Default";
    case "datetime": return "2026-01-0" + (i + 1);
    case "guid": case "FK": return p.fkEntity ? `${p.fkEntity} #${(i + 1) * 102}` : `#${(i + 1) * 1021}`;
    default: return p.format === "email" ? `user${i + 1}@example.com` : `${p.labelEn || p.name} ${i + 1}`;
  }
}

function MockupView({ entity }: { entity: PreviewEntity }) {
  const cols = entity.properties.filter((p) => p.name.trim() && p.showInList !== false && p.relationshipType !== "one-to-many-collection");
  const fields = entity.properties.filter((p) => p.name.trim() && p.showInForm !== false && p.relationshipType !== "one-to-many-collection" && !p.isComputed);
  const [selected, setSelected] = useState<string | null>("0");
  const sm = entity.stateMachine;
  const ui = entity.uiConfig ?? DEFAULT_UI_CONFIG;
  const customEps = (entity.customEndpoints ?? []).filter((ep) => ep.name.trim());

  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 p-4 text-xs" data-testid="ui-mockup">
      <div className="rounded-lg border border-[rgb(var(--border-subtle))] overflow-hidden flex flex-col">
        <div className="px-3 py-2 bg-black/20 font-semibold flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5">
            <span>{entity.name} List</span>
            <span className="text-[9px] px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-300 font-mono">
              {ui.viewModes.join(" · ")}
            </span>
          </div>
          <div className="flex items-center gap-1">
            {ui.enableCsvExport && <span title="CSV Export" className="px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-300 text-[9px] flex items-center gap-0.5"><Download className="w-2.5 h-2.5" /> CSV</span>}
            {ui.enableCsvImport && <span title="CSV Import" className="px-1.5 py-0.5 rounded bg-cyan-500/10 text-cyan-300 text-[9px] flex items-center gap-0.5"><Upload className="w-2.5 h-2.5" /> Import</span>}
            {ui.enableBulkDelete && <span title="Bulk Delete" className="px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-300 text-[9px] flex items-center gap-0.5"><Trash2 className="w-2.5 h-2.5" /> Bulk</span>}
            {ui.enablePdfPrint && <span title="PDF Print" className="px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-300 text-[9px] flex items-center gap-0.5"><Printer className="w-2.5 h-2.5" /> PDF</span>}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="text-left text-[10px] uppercase text-[rgb(var(--text-muted))]">
                {cols.map((p) => (
                  <th key={p.id} className="px-3 py-1.5 whitespace-nowrap">
                    {p.pinColumn && p.pinColumn !== "none" && <Pin className="w-2.5 h-2.5 inline text-violet-400 mr-0.5" />}
                    {p.labelEn || p.name}
                    {p.isSortable !== false ? " ↕" : ""}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[0, 1, 2].map((i) => (
                <tr key={i} onClick={() => setSelected(String(i))}
                  className={cn("border-t border-[rgb(var(--border-subtle))] cursor-pointer hover:bg-white/5", selected === String(i) && "bg-violet-500/10")}>
                  {cols.map((p) => (
                    <td key={p.id} className="px-3 py-1.5 whitespace-nowrap">
                      {defaultWidget(p) === "Badge"
                        ? <span className="px-1.5 py-0.5 rounded-full bg-violet-500/20 text-violet-300 text-[10px]">{sampleValue(p, i)}</span>
                        : sampleValue(p, i)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {(sm || customEps.length > 0) && (
          <div className="px-3 py-2 border-t border-[rgb(var(--border-subtle))] flex flex-wrap gap-1.5 mt-auto">
            {sm?.transitions.filter((t) => t.action).map((t) => (
              <button key={t.action} type="button" disabled={!selected}
                title={`${t.from.join(" | ")} → ${t.to}`}
                className="px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 text-[10px] disabled:opacity-40">{t.action}</button>
            ))}
            {customEps.map((ep) => (
              <button key={ep.id} type="button" disabled={!selected}
                title={`${ep.httpMethod} /${ep.route}`}
                className="px-2 py-0.5 rounded bg-violet-500/15 text-violet-300 border border-violet-500/30 text-[10px] disabled:opacity-40">
                {ep.httpMethod} · {ep.name}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="rounded-lg border border-[rgb(var(--border-subtle))] overflow-hidden">
        <div className="px-3 py-2 bg-black/20 font-semibold flex items-center justify-between">
          <span>Create {entity.name}</span>
          <span className="text-[9px] px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 font-mono">{ui.formSurface}</span>
        </div>
        <div className="p-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
          {fields.map((p) => {
            const w = defaultWidget(p);
            const fullRow = p.formColSpan === 2 || w === "Textarea" || w === "RichText";
            return (
              <div key={p.id} className={cn(fullRow ? "sm:col-span-2" : "")}>
                <label className="block text-[10px] text-[rgb(var(--text-muted))] mb-1">
                  {p.labelEn || p.name}{p.isRequired ? " *" : ""} <span className="opacity-60">· {w}</span>
                  {p.labelAr && <span className="ml-1 text-emerald-300/70" dir="rtl">({p.labelAr})</span>}
                </label>
                {w === "Select" || w === "Badge" ? (
                  <select disabled={p.isReadOnly} className="w-full px-2 py-1 rounded bg-[rgb(var(--surface-base))] border border-[rgb(var(--border-subtle))]">
                    {(p.enumValues ?? ["…"]).map((v) => <option key={v}>{v}</option>)}
                  </select>
                ) : w === "Combobox" ? (
                  <select disabled={p.isReadOnly} className="w-full px-2 py-1 rounded bg-[rgb(var(--surface-base))] border border-cyan-500/30 text-cyan-200">
                    <option>{p.fkEntity || "Target"} ({p.fkDisplayField || "Name"})…</option>
                  </select>
                ) : w === "Switch" || w === "Checkbox" ? (
                  <input type="checkbox" disabled={p.isReadOnly} />
                ) : w === "Textarea" || w === "RichText" ? (
                  <textarea disabled={p.isReadOnly} rows={2} className="w-full px-2 py-1 rounded bg-[rgb(var(--surface-base))] border border-[rgb(var(--border-subtle))]" />
                ) : (
                  <input disabled={p.isReadOnly || Boolean(p.autoSequencePattern)}
                    type={p.isEncryptedPii ? "password" : w === "DatePicker" ? "date" : p.type === "int" || p.type === "decimal" ? "number" : "text"}
                    placeholder={p.autoSequencePattern || (p.format && p.format !== "none" ? p.format : "")}
                    className="w-full px-2 py-1 rounded bg-[rgb(var(--surface-base))] border border-[rgb(var(--border-subtle))]" />
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function LiveIdePreview({ moduleName, entityName, properties, paradigm = "ddd", entities }: LiveIdePreviewProps) {
  const [activeTab, setActiveTab] = useState<Tab>("code");
  const [selectedFileId, setSelectedFileId] = useState("");
  const [diagramKind, setDiagramKind] = useState<"er" | "cqrs">("er");
  const [mockupEntity, setMockupEntity] = useState("");
  const [copied, setCopied] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);

  const mod = moduleName.trim() || "Inventory";

  const model: PreviewEntity[] = useMemo(() => {
    const source: PreviewEntityInput[] = entities && entities.length > 0
      ? entities
      : [{ name: entityName?.trim() || "Item", properties: properties ?? [], paradigm }];
    return source.map((e) => ({
      name: e.name.trim() || "Item",
      properties: e.properties,
      paradigm: e.paradigm ?? paradigm,
      enterprise: e.enterprise ?? DEFAULT_ENTERPRISE,
      stateMachine: e.stateMachine,
      compositeIndexes: e.compositeIndexes ?? [],
      customEndpoints: e.customEndpoints ?? [],
      securityPolicy: e.securityPolicy ?? DEFAULT_SECURITY_POLICY,
      uiConfig: e.uiConfig ?? DEFAULT_UI_CONFIG,
    }));
  }, [entities, entityName, properties, paradigm]);

  const files = useMemo(() => generateFiles(mod, model), [mod, model]);
  const er = useMemo(() => generateErDiagram(model), [model]);
  const cqrs = useMemo(() => generateCqrsDiagram(model), [model]);

  const visible = files.filter((f) => (activeTab === "diff" ? f.status === "MODIFIED" : f.status === "NEW"));
  const selected = files.find((f) => f.id === selectedFileId && visible.includes(f)) ?? visible[0];
  const mockEntity = model.find((e) => e.name === mockupEntity) ?? model[0];

  const copySource = activeTab === "diagram" ? (diagramKind === "er" ? er : cqrs) : selected?.content ?? "";
  const handleCopy = () => {
    void navigator.clipboard.writeText(copySource);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className={cn(
      "rounded-xl border border-[rgb(var(--border-subtle))] bg-[rgb(var(--surface-base))] overflow-hidden flex flex-col transition-all",
      fullscreen
        ? "fixed inset-4 z-50 shadow-2xl shadow-black/90 h-[calc(100vh-2rem)]"
        : "h-[calc(100vh-8rem)] min-h-[540px] max-h-[820px]"
    )}>
      <div className="p-3 border-b border-[rgb(var(--border-subtle))] bg-black/20 flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <Code2 className="w-4 h-4 text-violet-400" />
          <span className="text-xs font-bold text-[rgb(var(--text-primary))]">Live IDE Preview 3.0</span>
          <span className="text-[10px] px-2 py-0.5 rounded-full bg-violet-500/10 border border-violet-500/20 text-violet-300 font-mono">
            {model.length} entit{model.length === 1 ? "y" : "ies"} · {files.length} files
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <div className="flex items-center p-0.5 rounded-lg bg-[rgb(var(--surface-elevated))] border border-[rgb(var(--border-subtle))]" role="tablist">
            {TABS.map(({ id, label, icon: Icon }) => (
              <button key={id} type="button" role="tab" aria-selected={activeTab === id} onClick={() => setActiveTab(id)}
                className={cn("px-2.5 py-1 rounded-md text-[11px] font-medium flex items-center gap-1 cursor-pointer",
                  activeTab === id ? "bg-violet-500 text-white" : "text-[rgb(var(--text-muted))] hover:text-[rgb(var(--text-secondary))]")}>
                <Icon className="w-3 h-3" /> {label}
              </button>
            ))}
          </div>
          {activeTab !== "mockup" && (
            <button type="button" onClick={handleCopy} title="Copy code / diagram"
              className="p-1.5 rounded-lg border border-[rgb(var(--border-subtle))] bg-[rgb(var(--surface-elevated))] text-xs flex items-center gap-1 cursor-pointer">
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
          )}
          <button
            type="button"
            onClick={() => setFullscreen((v) => !v)}
            title={fullscreen ? "Restore Split View" : "Expand Fullscreen Preview"}
            className="p-1.5 rounded-lg border border-[rgb(var(--border-subtle))] bg-[rgb(var(--surface-elevated))] text-xs flex items-center gap-1 cursor-pointer text-[rgb(var(--text-secondary))] hover:text-[rgb(var(--text-primary))]"
          >
            {fullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {(activeTab === "code" || activeTab === "diff") && (
        <div className="flex-1 flex overflow-hidden">
          <div className="w-60 border-r border-[rgb(var(--border-subtle))] bg-black/10 overflow-y-auto p-2 space-y-1">
            <div className="text-[10px] font-mono text-[rgb(var(--text-muted))] uppercase px-2 py-1 flex items-center gap-1">
              <FolderTree className="w-3 h-3 text-violet-400" /> Planned changes ({visible.length})
            </div>
            {visible.map((file) => (
              <button key={file.id} type="button" onClick={() => setSelectedFileId(file.id)}
                className={cn("w-full text-left px-2.5 py-1.5 rounded-lg text-xs flex items-center gap-2 cursor-pointer",
                  selected?.id === file.id ? "bg-violet-500/15 border border-violet-500/30 text-violet-200" : "hover:bg-[rgb(var(--surface-elevated))] text-[rgb(var(--text-secondary))]")}>
                {file.status === "NEW" ? <FilePlus className="w-3.5 h-3.5 text-emerald-400 shrink-0" /> : <FileEdit className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                <div className="truncate flex-1">
                  <div className="font-mono text-[11px] truncate">{file.name}</div>
                  <div className="text-[9px] text-[rgb(var(--text-muted))] truncate">{file.path}</div>
                </div>
              </button>
            ))}
          </div>
          <div className="flex-1 flex flex-col overflow-hidden">
            {selected && (
              <>
                <div className="px-4 py-2 border-b border-[rgb(var(--border-subtle))] flex items-center justify-between text-xs font-mono">
                  <span className="truncate text-[rgb(var(--text-secondary))]">{selected.path}</span>
                  <span className="text-[10px] text-violet-400 bg-violet-500/10 px-2 py-0.5 rounded uppercase">{selected.language}</span>
                </div>
                <div className="flex-1 overflow-auto p-4 font-mono text-xs leading-relaxed">
                  <pre>
                    {selected.content.split("\n").map((line, idx) => (
                      <div key={idx} className={cn("flex gap-3 px-1 rounded",
                        selected.language === "diff" && line.startsWith("+") && "bg-emerald-500/15 text-emerald-300",
                        selected.language === "diff" && line.startsWith("-") && "bg-red-500/15 text-red-300",
                        selected.language === "diff" && line.startsWith("@") && "text-cyan-400 font-bold")}>
                        <span className="w-8 select-none text-right opacity-50 shrink-0">{idx + 1}</span>
                        <span className="flex-1 whitespace-pre">{line || " "}</span>
                      </div>
                    ))}
                  </pre>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {activeTab === "diagram" && (
        <div className="flex-1 flex flex-col overflow-hidden">
          <div className="px-3 py-2 border-b border-[rgb(var(--border-subtle))] flex gap-2 text-[11px]">
            {(["er", "cqrs"] as const).map((k) => (
              <button key={k} type="button" onClick={() => setDiagramKind(k)}
                className={cn("px-2 py-0.5 rounded border cursor-pointer",
                  diagramKind === k ? "bg-violet-500/20 border-violet-500/40 text-violet-300" : "border-[rgb(var(--border-subtle))] text-[rgb(var(--text-muted))]")}>
                {k === "er" ? "ER Diagram (FK & Cardinality)" : "CQRS & Custom Endpoints Flow"}
              </button>
            ))}
          </div>
          <div className="flex-1 overflow-auto"><MermaidView source={diagramKind === "er" ? er : cqrs} /></div>
        </div>
      )}

      {activeTab === "mockup" && (
        <div className="flex-1 overflow-auto">
          {model.length > 1 && (
            <div className="px-4 pt-3 flex gap-1.5 flex-wrap">
              {model.map((e) => (
                <button key={e.name} type="button" onClick={() => setMockupEntity(e.name)}
                  className={cn("px-2 py-0.5 rounded border text-[11px] font-mono cursor-pointer",
                    mockEntity.name === e.name ? "bg-violet-500/20 border-violet-500/40 text-violet-300" : "border-[rgb(var(--border-subtle))] text-[rgb(var(--text-muted))]")}>
                  {e.name}
                </button>
              ))}
            </div>
          )}
          <MockupView key={mockEntity.name} entity={mockEntity} />
          <p className="px-4 pb-3 text-[10px] text-[rgb(var(--text-muted))]">
            Live interactive preview — columns reflect showInList &amp; pinColumn, form fields reflect showInForm &amp; colSpan, and buttons reflect state-machine transitions + custom endpoints ({camel(mockEntity.name)}CrudConfig).
          </p>
        </div>
      )}
    </div>
  );
}
