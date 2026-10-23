"use client";

import { useEffect, useMemo, useState, useRef } from "react";
import {
  Code2, Copy, Check, GitCommit, Eye, Network, LayoutTemplate, FilePlus, FileEdit,
  FolderTree, Maximize2, Minimize2, Pin, Download, Upload, Trash2, Printer,
  AlertTriangle, AlertCircle, Info, Terminal, ChevronUp, ChevronDown, Loader2, Search, ZoomIn, ZoomOut, FileCheck, X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { serializeProperties, type PropertyItem } from "../PropertyBuilder/PropertyBuilder";
import type {
  CompositeIndexDef,
  CustomEndpointDef,
  EnterpriseToggles,
  EntityDraft,
  EntityUiConfigDef,
  SecurityGovernanceDef,
  StateMachineDef,
} from "@/lib/blueprint";
import {
  DEFAULT_ENTERPRISE,
  DEFAULT_SECURITY_POLICY,
  DEFAULT_UI_CONFIG,
  toModuleBlueprint,
  entitiesFromBlueprint,
} from "@/lib/blueprint";
import {
  renderModule,
  renderErdMermaid,
  validateBlueprint,
  type ModuleBlueprint,
  type Diagnostic,
} from "@scripe/codegen";
import { engineApi } from "@/lib/engine-client";
import { RelationsCanvas } from "@/components/RelationsCanvas";

export interface PreviewEntity {
  name: string;
  properties: PropertyItem[];
  paradigm: "ddd" | "standard";
  enterprise: EnterpriseToggles;
  stateMachine?: StateMachineDef;
  compositeIndexes?: CompositeIndexDef[];
  customEndpoints?: CustomEndpointDef[];
  securityPolicy?: SecurityGovernanceDef;
  uiConfig?: EntityUiConfigDef;
}

export interface VirtualFile {
  id: string;
  path: string;
  name: string;
  language: "csharp" | "typescript" | "json" | "diff";
  status: "NEW" | "MODIFIED" | "UNCHANGED" | "DELETED";
  content: string;
  diff?: string;
  beforeContent?: string;
}

export const camel = (s: string) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s);
export const plural = (s: string) =>
  /(s|x|ch|sh)$/i.test(s) ? `${s}es` : /[^aeiou]y$/i.test(s) ? `${s.slice(0, -1)}ies` : `${s}s`;

export function defaultWidget(p: PropertyItem): string {
  if (p.uiWidget && p.uiWidget !== "auto") return p.uiWidget;
  if (p.type === "enum") return "Badge";
  if (p.type === "bool") return "Switch";
  if (p.type === "datetime") return "DateTime";
  if (p.format === "money") return "Currency";
  if (p.format === "percentage") return "Percentage";
  if (p.isEncryptedPii) return "MaskedText";
  return "Text";
}

export function generateCqrsDiagram(entities: PreviewEntity[]): string {
  if (!entities || entities.length === 0) {
    return "flowchart LR\n  empty[\"No entities defined (Bare Skeleton)\"]";
  }
  const out = ["flowchart LR"];
  for (const e of entities) {
    const n = e.name;
    const pl = plural(n);
    out.push(`  ${n}Ctl["${pl}Controller"] --> ${n}Cmd["Create/Update/Delete ${n}Command"]`);
    out.push(`  ${n}Ctl --> ${n}Qry["Get${pl}Query"]`);
    out.push(`  ${n}Cmd --> ${n}H["Handler"] --> ${n}Repo[("I${n}Repository")]`);
    out.push(`  ${n}Qry --> ${n}Spec["${n}SearchSpec"] --> ${n}Repo`);
    if (e.enterprise?.outbox) out.push(`  ${n}H -. domain events .-> ${n}Out["Outbox"]`);
    if (e.enterprise?.webhooks) out.push(`  ${n}Out -.-> ${n}Wh["Webhook dispatcher"]`);
    if (e.stateMachine) {
      for (const t of e.stateMachine.transitions?.filter((x) => x.action) || []) {
        out.push(`  ${n}Ctl --> ${n}${t.action}["${t.action} (${t.from.join("|")} → ${t.to})"] --> ${n}H`);
      }
    }
    if (e.customEndpoints) {
      for (const ep of e.customEndpoints?.filter((x) => x.name) || []) {
        out.push(`  ${n}Ctl --> ${n}Ep${ep.name}["${ep.httpMethod} ${ep.route} (${ep.name})"] --> ${n}H`);
      }
    }
  }
  return out.join("\n");
}

export function generateSqlDdl(blueprint: ModuleBlueprint): string {
  const schema = (blueprint.module.name || "App").toLowerCase();
  const lines: string[] = [
    `-- =============================================================================`,
    `-- SCRIPE Migration DDL Preview: ${blueprint.module.name}`,
    `-- Multi-DB Target: PostgreSQL / SQL Server Compatible`,
    `-- =============================================================================\n`,
    `CREATE SCHEMA IF NOT EXISTS "${schema}";\n`,
  ];

  if (!blueprint.entities || blueprint.entities.length === 0) {
    lines.push(`-- Bare skeleton: No entity tables defined yet.`);
    lines.push(`-- Add an entity to preview table schema and indexes.`);
    return lines.join("\n");
  }

  for (const entity of blueprint.entities) {
    const tableName = plural(entity.name);
    lines.push(`-- Table: ${schema}.${tableName}`);
    lines.push(`CREATE TABLE IF NOT EXISTS "${schema}"."${tableName}" (`);
    lines.push(`    "Id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),`);
    lines.push(`    "TenantId" UUID NOT NULL,`);

    for (const prop of entity.properties || []) {
      let sqlType = "VARCHAR(255)";
      if (prop.type === "int") sqlType = "INTEGER";
      else if (prop.type === "decimal") {
        const p = prop.precision?.[0] ?? 18;
        const s = prop.precision?.[1] ?? 2;
        sqlType = `NUMERIC(${p}, ${s})`;
      } else if (prop.type === "bool") sqlType = "BOOLEAN";
      else if (prop.type === "datetime") sqlType = "TIMESTAMP WITH TIME ZONE";
      else if (prop.type === "guid") sqlType = "UUID";
      else if (prop.type === "enum") sqlType = "VARCHAR(50)";
      else if (prop.type === "json") sqlType = "JSONB";
      else if (prop.type === "string") {
        sqlType = prop.maxLength ? `VARCHAR(${prop.maxLength})` : "TEXT";
      }

      const nullability = prop.required && !prop.isNullable ? "NOT NULL" : "NULL";
      const unique = prop.unique ? " UNIQUE" : "";
      const defaultVal = prop.defaultValue ? ` DEFAULT '${prop.defaultValue}'` : "";
      lines.push(`    "${prop.name}" ${sqlType} ${nullability}${unique}${defaultVal},`);
    }

    lines.push(`    "CreatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,`);
    lines.push(`    "CreatedBy" UUID NULL,`);
    lines.push(`    "UpdatedAt" TIMESTAMP WITH TIME ZONE NULL,`);
    lines.push(`    "UpdatedBy" UUID NULL,`);
    lines.push(`    "IsDeleted" BOOLEAN NOT NULL DEFAULT FALSE,`);
    lines.push(`    "DeletedAt" TIMESTAMP WITH TIME ZONE NULL,`);
    lines.push(`    "DeletedBy" UUID NULL,`);
    lines.push(`    "RowVersion" BYTEA NOT NULL DEFAULT '\\x'`);
    lines.push(`);\n`);

    // Indexes
    lines.push(`CREATE INDEX IF NOT EXISTS "IX_${tableName}_TenantId" ON "${schema}"."${tableName}" ("TenantId");`);
    lines.push(`CREATE INDEX IF NOT EXISTS "IX_${tableName}_IsDeleted" ON "${schema}"."${tableName}" ("IsDeleted");`);

    for (const prop of entity.properties || []) {
      if (prop.indexed) {
        lines.push(`CREATE INDEX IF NOT EXISTS "IX_${tableName}_${prop.name}" ON "${schema}"."${tableName}" ("${prop.name}");`);
      }
    }

    if (entity.indexes) {
      for (const idx of entity.indexes) {
        const cols = idx.columns.map((c) => `"${c}"`).join(", ");
        const idxName = idx.name || `IX_${tableName}_${idx.columns.join("_")}`;
        const u = idx.unique ? "UNIQUE " : "";
        const whereClause = idx.filter ? ` WHERE ${idx.filter}` : "";
        lines.push(`CREATE ${u}INDEX IF NOT EXISTS "${idxName}" ON "${schema}"."${tableName}" (${cols})${whereClause};`);
      }
    }
    lines.push("");
  }

  return lines.join("\n");
}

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
  onChange?: (next: EntityDraft[]) => void;
  workspaceModules?: { module: string; entities: string[] }[];
  targetStack?: "full" | "backend" | "frontend";
  existingEntityNames?: Set<string> | string[];
  baselineBlueprint?: ModuleBlueprint | null;
  isExistingModule?: boolean;
}

export function isBackendFile(path: string): boolean {
  const p = path.toLowerCase().replace(/\\/g, "/");
  return (
    p.endsWith(".cs") ||
    p.endsWith(".csproj") ||
    p.includes("/backend/") ||
    p.includes(".domain/") ||
    p.includes(".application/") ||
    p.includes(".infrastructure/")
  );
}

export function isFrontendFile(path: string): boolean {
  const p = path.toLowerCase().replace(/\\/g, "/");
  return (
    p.endsWith(".ts") ||
    p.endsWith(".tsx") ||
    p.endsWith(".css") ||
    p.includes("/frontend/") ||
    p.includes("src/modules/") ||
    p.includes("domain/entities/") ||
    p.includes("presentation/") ||
    p.includes("locales/")
  );
}

type Tab = "code" | "diff" | "diagram" | "mockup";

const TABS: { id: Tab; label: string; icon: typeof Eye }[] = [
  { id: "code", label: "Code", icon: Eye },
  { id: "diff", label: "Diff & DDL", icon: GitCommit },
  { id: "diagram", label: "Diagram", icon: Network },
  { id: "mockup", label: "UI Mockup", icon: LayoutTemplate },
];

export function MermaidViewer({ source, title: _title }: { source: string; title?: string }) {
  const [svg, setSvg] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const mermaid = (await import("mermaid")).default;
        mermaid.initialize({ startOnLoad: false, theme: "dark", securityLevel: "strict" });
        const id = `mmd-${Math.random().toString(36).slice(2)}`;
        const out = await mermaid.render(id, source);
        if (!cancelled) {
          setSvg(out.svg);
          setError(null);
          setZoom(1);
          setPan({ x: 0, y: 0 });
        }
      } catch (e) {
        if (!cancelled) setError((e as Error).message);
      }
    })();
    return () => { cancelled = true; };
  }, [source]);

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.15 : 0.88;
    setZoom((z) => Math.min(Math.max(z * factor, 0.15), 5));
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    setIsDragging(true);
    setDragStart({ x: e.clientX - pan.x, y: e.clientY - pan.y });
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDragging) return;
    setPan({ x: e.clientX - dragStart.x, y: e.clientY - dragStart.y });
  };

  const handleMouseUp = () => setIsDragging(false);

  const zoomIn = () => setZoom((z) => Math.min(z * 1.25, 5));
  const zoomOut = () => setZoom((z) => Math.max(z * 0.8, 0.15));
  const resetZoom = () => { setZoom(1); setPan({ x: 0, y: 0 }); };
  const handleCopy = () => {
    void navigator.clipboard.writeText(source);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (error) {
    return (
      <div className="p-4 text-xs text-rose-300 bg-rose-950/20 border border-rose-800/40 rounded-xl space-y-2">
        <p className="font-semibold flex items-center gap-1.5"><AlertCircle className="w-4 h-4 text-rose-400" /> Diagram Render Error</p>
        <pre className="text-[11px] whitespace-pre-wrap font-mono opacity-80">{error}</pre>
        <pre className="text-[10px] whitespace-pre-wrap font-mono p-2 bg-black/40 rounded border border-white/5 max-h-40 overflow-auto">{source}</pre>
      </div>
    );
  }

  return (
    <div
      onWheel={handleWheel}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
      className={cn(
        "relative w-full h-full min-h-[420px] overflow-hidden select-none bg-slate-950/50 rounded-xl flex items-center justify-center border border-[rgb(var(--border-subtle))]",
        isDragging ? "cursor-grabbing" : "cursor-grab"
      )}
    >
      {/* Floating Controls Toolbar */}
      <div className="absolute top-3 right-3 z-20 flex items-center gap-1.5 p-1 bg-black/80 backdrop-blur-md border border-white/10 rounded-xl shadow-2xl">
        <button
          type="button"
          onClick={zoomIn}
          title="Zoom In (+)"
          className="p-1.5 rounded-lg hover:bg-white/15 text-slate-300 hover:text-white transition cursor-pointer"
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={zoomOut}
          title="Zoom Out (-)"
          className="p-1.5 rounded-lg hover:bg-white/15 text-slate-300 hover:text-white transition cursor-pointer"
        >
          <ZoomOut className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={resetZoom}
          title="Reset Zoom & Pan (1:1)"
          className="px-2 py-1 rounded-lg hover:bg-white/15 text-[10px] font-mono text-slate-300 hover:text-white transition cursor-pointer"
        >
          {Math.round(zoom * 100)}%
        </button>
        <div className="w-[1px] h-4 bg-white/20 my-auto" />
        <button
          type="button"
          onClick={handleCopy}
          title="Copy Mermaid Code"
          className="p-1.5 rounded-lg hover:bg-white/15 text-slate-300 hover:text-white transition cursor-pointer"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-slate-300" />}
        </button>
      </div>

      {/* Floating Navigation Hint */}
      <div className="absolute bottom-3 left-3 z-20 pointer-events-none px-2.5 py-1 rounded-md bg-black/70 backdrop-blur border border-white/10 text-[10px] font-mono text-slate-400">
        Drag to Pan · Scroll to Zoom
      </div>

      {/* Scaled & Translated SVG Container */}
      <div
        style={{
          transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          transformOrigin: "center center",
          transition: isDragging ? "none" : "transform 0.08s ease-out",
        }}
        className="[&_svg]:max-w-none [&_svg]:h-auto flex items-center justify-center p-6"
        dangerouslySetInnerHTML={{ __html: svg }}
      />
    </div>
  );
}

const MermaidView = MermaidViewer;

export interface RankedFile {
  file: VirtualFile;
  score: number;
}

export function rankFiles(files: VirtualFile[], query: string): VirtualFile[] {
  const q = query.trim().toLowerCase();
  if (!q) return files;

  const scored: { file: VirtualFile; score: number }[] = [];

  for (const file of files) {
    const name = file.name.toLowerCase();
    const p = file.path.toLowerCase().replace(/\\/g, "/");

    let score = 0;

    // 1. Exact filename match
    if (name === q) {
      score += 2500;
    } else if (name.startsWith(q)) {
      score += 1200 + (100 - name.length);
    } else if (name.includes(q)) {
      score += 700 + (100 - name.length);
    } else if (p.includes(q)) {
      score += 350;
    } else {
      // Fuzzy subsequence match in name
      let qIdx = 0;
      let consecutive = 0;
      let matched = false;
      for (let i = 0; i < name.length; i++) {
        if (name[i] === q[qIdx]) {
          qIdx++;
          consecutive++;
          score += 15 + consecutive * 8;
          if (qIdx === q.length) {
            matched = true;
            break;
          }
        } else {
          consecutive = 0;
        }
      }
      if (!matched) {
        // Fuzzy subsequence match in full path
        qIdx = 0;
        consecutive = 0;
        for (let i = 0; i < p.length; i++) {
          if (p[i] === q[qIdx]) {
            qIdx++;
            consecutive++;
            score += 5 + consecutive * 3;
            if (qIdx === q.length) {
              matched = true;
              break;
            }
          } else {
            consecutive = 0;
          }
        }
      }
      if (!matched) continue;
    }

    scored.push({ file, score });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.map((s) => s.file);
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

function MockupView({ entity }: { entity?: PreviewEntity }) {
  if (!entity || !entity.properties || entity.properties.length === 0) {
    return (
      <div className="p-12 flex flex-col items-center justify-center text-center text-xs text-[rgb(var(--text-muted))] space-y-2">
        <LayoutTemplate className="w-10 h-10 text-slate-500/50 mb-1" />
        <p className="font-semibold text-slate-300 text-sm">No Entity Available for UI Mockup</p>
        <p className="text-[11px] text-slate-400 max-w-sm">
          Add an entity with properties to preview its auto-generated table, search/filter bars, and forms.
        </p>
      </div>
    );
  }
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
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[0, 1, 2].map((i) => (
                <tr
                  key={i}
                  onClick={() => setSelected(String(i))}
                  className={cn(
                    "border-t border-[rgb(var(--border-subtle))] cursor-pointer transition-colors",
                    selected === String(i) ? "bg-violet-500/15" : "hover:bg-white/5"
                  )}
                >
                  {cols.map((p) => (
                    <td key={p.id} className="px-3 py-1.5 whitespace-nowrap">
                      {defaultWidget(p) === "Badge" ? (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-violet-500/20 text-violet-300">
                          {sampleValue(p, i)}
                        </span>
                      ) : (
                        sampleValue(p, i)
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="rounded-lg border border-[rgb(var(--border-subtle))] p-4 space-y-3 flex flex-col">
        <div className="font-semibold text-xs text-[rgb(var(--text-primary))] flex items-center justify-between">
          <span>{entity.name} Form &amp; Action Panel</span>
          {sm && (
            <span className="text-[10px] px-2 py-0.5 rounded bg-cyan-500/10 text-cyan-300 font-mono">
              State: {sm.field}
            </span>
          )}
        </div>

        {/* State Machine Transition Actions */}
        {sm && sm.transitions.length > 0 && (
          <div className="p-2 rounded bg-cyan-950/20 border border-cyan-800/40 space-y-1.5">
            <span className="text-[10px] uppercase font-semibold text-cyan-400 block">Available Transitions</span>
            <div className="flex flex-wrap gap-1.5">
              {sm.transitions.map((t, idx) => (
                <button
                  key={idx}
                  type="button"
                  className="px-2 py-1 rounded bg-cyan-600/20 border border-cyan-500/30 text-cyan-200 text-[10px] font-mono hover:bg-cyan-600/30"
                >
                  {t.action} ({t.from.join("|")} → {t.to})
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Custom Endpoints Actions */}
        {customEps.length > 0 && (
          <div className="p-2 rounded bg-purple-950/20 border border-purple-800/40 space-y-1.5">
            <span className="text-[10px] uppercase font-semibold text-purple-400 block">Custom Endpoints</span>
            <div className="flex flex-wrap gap-1.5">
              {customEps.map((ep, idx) => (
                <span
                  key={idx}
                  className="px-2 py-1 rounded bg-purple-600/20 border border-purple-500/30 text-purple-200 text-[10px] font-mono"
                >
                  {ep.httpMethod} {ep.route}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Form fields */}
        <div className="space-y-2 overflow-y-auto max-h-75 pr-1">
          {fields.map((p) => {
            const w = defaultWidget(p);
            return (
              <div key={p.id} className="space-y-1">
                <label className="text-[10px] uppercase tracking-wider text-[rgb(var(--text-muted))] flex items-center justify-between">
                  <span>{p.labelEn || p.name}</span>
                  <span className="font-mono text-[9px] text-violet-400 lowercase">{w}</span>
                </label>
                {w === "Switch" ? (
                  <div className="flex items-center gap-2">
                    <input type="checkbox" defaultChecked className="rounded accent-violet-500" />
                    <span className="text-xs text-[rgb(var(--text-secondary))]">Enabled</span>
                  </div>
                ) : (
                  <input
                    type="text"
                    defaultValue={sampleValue(p, 0)}
                    disabled={p.isReadOnly}
                    className="w-full px-2 py-1 rounded bg-[rgb(var(--surface-base))] border border-[rgb(var(--border-subtle))] text-xs"
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}


function detectEntityFromPath(filePath: string, entities: Array<{ name: string }>): string | null {
  const norm = filePath.replace(/\\/g, "/");
  const fileName = norm.split("/").pop() || "";
  const sorted = [...entities].sort((a, b) => b.name.length - a.name.length);
  for (const ent of sorted) {
    const kebab = ent.name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
    if (fileName.includes(ent.name) || norm.includes(`/${kebab}/`) || fileName.startsWith(`${kebab}.`)) {
      return ent.name;
    }
  }
  return null;
}

export function LiveIdePreview({
  moduleName,
  entityName,
  properties,
  paradigm = "ddd",
  entities,
  onChange,
  workspaceModules,
  targetStack,
  existingEntityNames,
  baselineBlueprint,
  isExistingModule,
}: LiveIdePreviewProps) {
  const [activeTab, setActiveTab] = useState<Tab>("code");
  const [codeSubTab, setCodeSubTab] = useState<"all" | "backend" | "frontend">("all");
  const [fileFilter, setFileFilter] = useState<"changes" | "all">("changes");
  const [selectedFileId, setSelectedFileId] = useState("");
  const [diagramKind, setDiagramKind] = useState<"canvas" | "er" | "cqrs">("canvas");
  const [mockupEntity, setMockupEntity] = useState("");
  const [copied, setCopied] = useState(false);
  const [copiedCli, setCopiedCli] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [showProblems, setShowProblems] = useState(false);
  const [serverFiles, setServerFiles] = useState<VirtualFile[] | null>(null);
  const [serverSummary, setServerSummary] = useState<{
    new: number;
    modified: number;
    deleted: number;
    unchanged: number;
    totalChanges: number;
  } | null>(null);
  const [serverLoading, setServerLoading] = useState(false);
  const [serverDiagnostics, setServerDiagnostics] = useState<Diagnostic[] | null>(null);
  const [localOverrideBp, setLocalOverrideBp] = useState<ModuleBlueprint | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Quick Open Ctrl+P / Cmd+P listener and Escape listener
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "p") {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      } else if (e.key === "Escape") {
        if (fullscreen) {
          setFullscreen(false);
        } else if (document.activeElement === searchInputRef.current) {
          setSearchQuery("");
          searchInputRef.current?.blur();
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [fullscreen]);

  useEffect(() => {
    if (targetStack === "backend") setCodeSubTab("backend");
    else if (targetStack === "frontend") setCodeSubTab("frontend");
    else setCodeSubTab("all");
  }, [targetStack]);

  const mod = moduleName.trim() || "Inventory";

  const model: PreviewEntity[] = useMemo(() => {
    const source: PreviewEntityInput[] = Array.isArray(entities)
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

  useEffect(() => {
    setLocalOverrideBp(null);
  }, [mod, model]);

  // Construct complete ModuleBlueprint using toModuleBlueprint for 100% fidelity
  const blueprint: ModuleBlueprint = useMemo(() => {
    if (localOverrideBp) return localOverrideBp;
    return toModuleBlueprint({
      module: mod,
      workspaceType: "Module",
      contextScope: "TenantOnly",
      entities: model.map((e, i) => ({
        id: `preview-${i}`,
        name: e.name,
        icon: "Layers",
        paradigm: e.paradigm,
        properties: e.properties,
        propsString: serializeProperties(e.properties),
        enterprise: e.enterprise,
        stateMachine: e.stateMachine,
        compositeIndexes: e.compositeIndexes,
        customEndpoints: e.customEndpoints,
        securityPolicy: e.securityPolicy,
        uiConfig: e.uiConfig,
      })),
    });
  }, [mod, model, localOverrideBp]);

  // Local synchronous validation diagnostics + merged server diagnostics
  const diagnostics: Diagnostic[] = useMemo(() => {
    const local = validateBlueprint(blueprint);
    if (!serverDiagnostics || serverDiagnostics.length === 0) return local;
    const seen = new Set(local.map((d) => `${d.code}:${d.path}`));
    const merged = [...local];
    for (const sd of serverDiagnostics) {
      if (!seen.has(`${sd.code}:${sd.path}`)) {
        merged.push(sd);
      }
    }
    return merged;
  }, [blueprint, serverDiagnostics]);

  const errorCount = diagnostics.filter((d) => d.severity === "error").length;
  const warnCount = diagnostics.filter((d) => d.severity === "warning").length;

  const existingSet = useMemo(() => {
    if (!existingEntityNames) return new Set<string>();
    if (existingEntityNames instanceof Set) return existingEntityNames;
    return new Set(existingEntityNames.map((n) => n.toLowerCase()));
  }, [existingEntityNames]);

  // Pure synchronous fallback for files from @scripe/codegen
  const newFiles: VirtualFile[] = useMemo(() => {
    try {
      const rendered = renderModule(blueprint);
      return rendered.files.map((file) => {
        const matchedEntity = (file as any).entity || detectEntityFromPath(file.path, blueprint.entities);
        const isEntityExisting = matchedEntity
          ? (existingSet.size > 0 ? existingSet.has(matchedEntity.toLowerCase()) : isExistingModule)
          : isExistingModule;
        return {
          id: file.path,
          path: file.path,
          name: file.path.split("/").pop() || file.path,
          language: file.path.endsWith(".cs")
            ? "csharp"
            : file.path.endsWith(".ts") || file.path.endsWith(".tsx")
            ? "typescript"
            : file.path.endsWith(".json")
            ? "json"
            : "diff",
          status: isEntityExisting ? ("UNCHANGED" as const) : ("NEW" as const),
          content: file.content,
        };
      });
    } catch (err) {
      console.error("renderModule failed in LiveIdePreview", err);
      return [];
    }
  }, [blueprint, existingSet, isExistingModule]);

  // Debounce-fetch disk-compared preview from engine /api/codegen/preview
  useEffect(() => {
    let cancelled = false;
    setServerLoading(true);
    const timer = setTimeout(async () => {
      try {
        const data = await engineApi.previewBlueprint(blueprint, undefined, baselineBlueprint);
        if (cancelled) return;
        if (data.diagnostics) {
          setServerDiagnostics(data.diagnostics);
        }
        if (Array.isArray(data.files)) {
          const vFiles: VirtualFile[] = data.files.map((f) => ({
            id: f.path,
            path: f.path,
            name: f.path.split("/").pop() || f.path,
            language: (f.status === "MODIFIED" || f.status === "DELETED") && f.diff
              ? "diff"
              : f.path.endsWith(".cs")
              ? "csharp"
              : f.path.endsWith(".ts") || f.path.endsWith(".tsx")
              ? "typescript"
              : f.path.endsWith(".json")
              ? "json"
              : "diff",
            status: f.status,
            content: (f.status === "MODIFIED" || f.status === "DELETED") && f.diff ? f.diff : f.content,
            diff: f.diff,
            beforeContent: f.beforeContent,
          }));
          setServerFiles(vFiles);
          if (data.summary) {
            setServerSummary(data.summary);
          }
        }
      } catch {
        // Fallback gracefully if engine is offline or call fails
      } finally {
        if (!cancelled) setServerLoading(false);
      }
    }, 250);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [blueprint, baselineBlueprint]);

  const allCandidateFiles = useMemo(() => {
    if (serverFiles && serverFiles.length > 0) {
      return serverFiles;
    }
    return newFiles;
  }, [serverFiles, newFiles]);

  const allFiles = useMemo(() => {
    if (targetStack === "backend") return allCandidateFiles.filter((f) => isBackendFile(f.path));
    if (targetStack === "frontend") return allCandidateFiles.filter((f) => isFrontendFile(f.path));
    return allCandidateFiles;
  }, [allCandidateFiles, targetStack]);

  const changeFiles = useMemo(() => {
    return allFiles.filter((f) => f.status !== "UNCHANGED");
  }, [allFiles]);

  const summary = useMemo(() => {
    if (serverSummary) return serverSummary;
    const n = allFiles.filter((f) => f.status === "NEW").length;
    const m = allFiles.filter((f) => f.status === "MODIFIED").length;
    const d = allFiles.filter((f) => f.status === "DELETED").length;
    const u = allFiles.filter((f) => f.status === "UNCHANGED").length;
    return {
      new: n,
      modified: m,
      deleted: d,
      unchanged: u,
      totalChanges: n + m + d,
    };
  }, [serverSummary, allFiles]);

  const ddlFile: VirtualFile = useMemo(() => {
    return {
      id: "schema-ddl-migration",
      path: `src/Modules/${mod}/${mod}.Infrastructure/Persistence/Migrations/${mod}_DDL_Migration.sql`,
      name: `${mod}_DDL_Migration.sql`,
      language: "diff",
      status: "NEW",
      content: generateSqlDdl(blueprint),
    };
  }, [mod, blueprint]);

  const er = useMemo(() => {
    if (!blueprint.entities || blueprint.entities.length === 0) {
      return "erDiagram\n    EMPTY_MODULE {\n        string Status \"No Entities\"\n    }";
    }
    return renderErdMermaid(blueprint);
  }, [blueprint]);
  const cqrs = useMemo(() => generateCqrsDiagram(model), [model]);

  const baseFiles = useMemo(() => {
    if (activeTab === "diff") {
      const changed = allFiles.filter((f) => f.status !== "UNCHANGED");
      if (targetStack !== "frontend" && changed.length > 0) {
        return [ddlFile, ...changed];
      }
      return changed;
    }
    if (fileFilter === "all") {
      return allFiles;
    }
    return changeFiles;
  }, [allFiles, changeFiles, activeTab, fileFilter, targetStack, ddlFile]);

  const visible = useMemo(() => {
    const effectiveSubTab = targetStack === "backend" ? "backend" : targetStack === "frontend" ? "frontend" : codeSubTab;
    if (effectiveSubTab === "backend") return baseFiles.filter((f) => isBackendFile(f.path));
    if (effectiveSubTab === "frontend") return baseFiles.filter((f) => isFrontendFile(f.path));
    return baseFiles;
  }, [baseFiles, codeSubTab, targetStack]);

  const filteredAndRankedFiles = useMemo(() => {
    if (!searchQuery.trim()) return visible;
    return rankFiles(visible, searchQuery);
  }, [visible, searchQuery]);

  const activeEntityName = model[0]?.name || entityName || "Item";
  const preferredFile =
    filteredAndRankedFiles.find((f) => f.path.endsWith(`Domain/Entities/${activeEntityName}.cs`)) ??
    filteredAndRankedFiles.find((f) => f.path.endsWith(`${activeEntityName}.cs`)) ??
    filteredAndRankedFiles[0];
  const selected = filteredAndRankedFiles.find((f) => f.id === selectedFileId) ?? preferredFile;
  const mockEntity = model.find((e) => e.name === mockupEntity) ?? model[0];

  const copySource = activeTab === "diagram" ? (diagramKind === "er" ? er : cqrs) : selected?.content ?? "";
  const handleCopy = () => {
    void navigator.clipboard.writeText(copySource);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const cliCommand = useMemo(() => {
    return model
      .map((e) => {
        const dsl = serializeProperties(e.properties);
        const flags: string[] = [];
        if (e.paradigm === "standard") flags.push("--paradigm standard");
        if (e.enterprise?.webhooks) flags.push("--with-webhooks");
        if (e.enterprise && !e.enterprise.cache) flags.push("--no-cache");
        if (e.enterprise?.multiTenant) flags.push("--requires-tenant-context");
        return `scripe new-feature ${mod} ${e.name} -p "${dsl}"${flags.length ? " " + flags.join(" ") : ""}`;
      })
      .join(" && ");
  }, [mod, model]);

  const handleCopyCli = () => {
    void navigator.clipboard.writeText(cliCommand);
    setCopiedCli(true);
    setTimeout(() => setCopiedCli(false), 2000);
  };

  return (
    <div className={cn(
      "rounded-xl border border-[rgb(var(--border-subtle))] bg-[rgb(var(--surface-base))] overflow-hidden flex flex-col transition-all",
      fullscreen
        ? "fixed inset-4 z-50 shadow-2xl shadow-black/90 h-[calc(100vh-2rem)]"
        : "h-[calc(100vh-8rem)] min-h-135 max-h-205"
    )}>
      <div className="p-3 border-b border-[rgb(var(--border-subtle))] bg-black/20 flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <Code2 className="w-4 h-4 text-violet-400" />
          <span className="text-xs font-bold text-[rgb(var(--text-primary))]">Live IDE Preview 3.0</span>
          {fullscreen && (
            <button
              type="button"
              onClick={() => setFullscreen(false)}
              className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-300 text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition shadow-lg mr-1"
              title="Exit Fullscreen (Esc)"
            >
              <Minimize2 className="w-3.5 h-3.5" />
              <span>Exit Fullscreen</span>
            </button>
          )}
          {isExistingModule || existingSet.size > 0 ? (
            summary.totalChanges === 0 ? (
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 font-mono flex items-center gap-1">
                <Check className="w-3 h-3 text-emerald-400" />
                {model.length} entit{model.length === 1 ? "y" : "ies"} · Up to date (0 pending changes)
              </span>
            ) : (
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/10 border border-amber-500/20 text-amber-300 font-mono flex items-center gap-1.5">
                <GitCommit className="w-3 h-3 text-amber-400" />
                <span>{model.length} entit{model.length === 1 ? "y" : "ies"} · {summary.totalChanges} change{summary.totalChanges === 1 ? "" : "s"}</span>
                <span className="text-[9px] font-mono opacity-80">
                  ({summary.new > 0 && <span className="text-emerald-400 font-bold">+{summary.new} </span>}
                  {summary.modified > 0 && <span className="text-amber-400 font-bold">~{summary.modified} </span>}
                  {summary.deleted > 0 && <span className="text-rose-400 font-bold">-{summary.deleted}</span>})
                </span>
              </span>
            )
          ) : (
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-violet-500/10 border border-violet-500/20 text-violet-300 font-mono">
              {model.length} entit{model.length === 1 ? "y" : "ies"} · {allFiles.length} files to scaffold
            </span>
          )}
          {serverLoading && (
            <span title="Checking changes against disk...">
              <Loader2 className="w-3.5 h-3.5 text-violet-400 animate-spin shrink-0" />
            </span>
          )}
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
          <button
            type="button"
            onClick={handleCopyCli}
            title={`Copy CLI command: ${cliCommand}`}
            className="px-2 py-1 rounded-lg border border-[rgb(var(--border-subtle))] bg-[rgb(var(--surface-elevated))] text-[11px] font-mono flex items-center gap-1 cursor-pointer text-[rgb(var(--text-secondary))] hover:text-[rgb(var(--text-primary))]"
          >
            {copiedCli ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Terminal className="w-3.5 h-3.5 text-violet-400" />}
            <span className="hidden sm:inline">CLI</span>
          </button>
          {activeTab !== "mockup" && activeTab !== "diagram" && (
            <button type="button" onClick={handleCopy} title="Copy code"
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
          <div className="w-64 border-r border-[rgb(var(--border-subtle))] bg-black/10 flex flex-col shrink-0">
            {/* Pinned Top Header with Title and prominently visible Sub-tabs */}
            <div className="p-2 border-b border-[rgb(var(--border-subtle))] bg-black/20 space-y-2 shrink-0">
              <div className="text-[10px] font-mono text-[rgb(var(--text-muted))] uppercase px-1 flex items-center justify-between">
                <span className="flex items-center gap-1">
                  <FolderTree className="w-3 h-3 text-violet-400" />
                  {activeTab === "diff" ? "Diff & Migration DDL" : "Files Tree"}
                </span>
                <span className="text-violet-300 font-mono">({visible.length})</span>
              </div>

              {/* VS Code Quick Search (Ctrl+P) */}
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && filteredAndRankedFiles.length > 0) {
                      setSelectedFileId(filteredAndRankedFiles[0].id);
                    }
                  }}
                  placeholder="Quick search... (Ctrl+P)"
                  className="w-full pl-8 pr-14 py-1.5 rounded-lg bg-black/50 border border-[rgb(var(--border-subtle))] text-[11px] font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-violet-500 focus:ring-1 focus:ring-violet-500 transition-all"
                />
                {searchQuery ? (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] text-slate-400 hover:text-white p-0.5 rounded cursor-pointer"
                    title="Clear search (Esc)"
                  >
                    <X className="w-3 h-3" />
                  </button>
                ) : (
                  <kbd className="absolute right-2 top-1/2 -translate-y-1/2 text-[8px] font-mono px-1 py-0.5 rounded bg-white/10 text-slate-400 border border-white/10 pointer-events-none">
                    Ctrl+P
                  </kbd>
                )}
              </div>

              {/* Filter: Changes vs All Files (for code tab) */}
              {activeTab === "code" && (
                <div className="grid grid-cols-2 gap-1 p-0.5 bg-black/40 rounded-lg border border-[rgb(var(--border-subtle))]">
                  <button
                    type="button"
                    onClick={() => setFileFilter("changes")}
                    className={cn(
                      "px-1.5 py-1 rounded text-[10px] font-medium transition cursor-pointer text-center truncate flex items-center justify-center gap-1.5",
                      fileFilter === "changes"
                        ? "bg-violet-600 text-white font-semibold shadow-sm"
                        : "text-[rgb(var(--text-muted))] hover:text-white hover:bg-white/5"
                    )}
                    title={`Pending changes only (${changeFiles.length})`}
                  >
                    <span>Changes</span>
                    <span className={cn(
                      "text-[9px] px-1 py-0.2 rounded font-mono font-semibold",
                      changeFiles.length > 0 ? "bg-amber-400/20 text-amber-300 border border-amber-500/30" : "bg-emerald-400/20 text-emerald-300 border border-emerald-500/30"
                    )}>
                      {changeFiles.length}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setFileFilter("all")}
                    className={cn(
                      "px-1.5 py-1 rounded text-[10px] font-medium transition cursor-pointer text-center truncate flex items-center justify-center gap-1.5",
                      fileFilter === "all"
                        ? "bg-violet-600 text-white font-semibold shadow-sm"
                        : "text-[rgb(var(--text-muted))] hover:text-white hover:bg-white/5"
                    )}
                    title={`All module files (${allFiles.length})`}
                  >
                    <span>All Files</span>
                    <span className="text-[9px] px-1 py-0.2 rounded bg-white/10 text-slate-300 font-mono">
                      {allFiles.length}
                    </span>
                  </button>
                </div>
              )}

              {/* Stack Sub-tabs for Code & Diff tabs: All / .NET / TS */}
              <div className="grid grid-cols-3 gap-1 p-1 bg-black/40 rounded-lg border border-[rgb(var(--border-subtle))]">
                <button
                  type="button"
                  onClick={() => setCodeSubTab("all")}
                  className={cn(
                    "px-1 py-1 rounded text-[10px] font-medium transition cursor-pointer text-center truncate",
                    codeSubTab === "all"
                      ? "bg-violet-600 text-white font-semibold shadow-sm"
                      : "text-[rgb(var(--text-muted))] hover:text-white hover:bg-white/5"
                  )}
                  title={`All Files (${baseFiles.length})`}
                >
                  All ({baseFiles.length})
                </button>
                <button
                  type="button"
                  onClick={() => setCodeSubTab("backend")}
                  className={cn(
                    "px-1 py-1 rounded text-[10px] font-medium transition cursor-pointer text-center truncate",
                    codeSubTab === "backend"
                      ? "bg-emerald-600 text-white font-semibold shadow-sm"
                      : "text-[rgb(var(--text-muted))] hover:text-white hover:bg-white/5"
                  )}
                  title={`.NET Backend (${baseFiles.filter((f) => isBackendFile(f.path)).length})`}
                >
                  .NET ({baseFiles.filter((f) => isBackendFile(f.path)).length})
                </button>
                <button
                  type="button"
                  onClick={() => setCodeSubTab("frontend")}
                  className={cn(
                    "px-1 py-1 rounded text-[10px] font-medium transition cursor-pointer text-center truncate",
                    codeSubTab === "frontend"
                      ? "bg-blue-600 text-white font-semibold shadow-sm"
                      : "text-[rgb(var(--text-muted))] hover:text-white hover:bg-white/5"
                  )}
                  title={`Frontend TS (${baseFiles.filter((f) => isFrontendFile(f.path)).length})`}
                >
                  TS ({baseFiles.filter((f) => isFrontendFile(f.path)).length})
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {filteredAndRankedFiles.length === 0 ? (
                <div className="p-4 text-center text-xs text-[rgb(var(--text-muted))] space-y-2">
                  {fileFilter === "changes" && changeFiles.length === 0 ? (
                    <>
                      <div className="w-8 h-8 rounded-full bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center mx-auto text-emerald-400">
                        <Check className="w-4 h-4" />
                      </div>
                      <p className="font-semibold text-slate-200">Schema Up to Date</p>
                      <p className="text-[11px] text-slate-400">0 pending changes against disk.</p>
                      <button
                        type="button"
                        onClick={() => setFileFilter("all")}
                        className="mt-1 px-2.5 py-1 rounded-md bg-white/5 hover:bg-white/10 text-violet-300 text-[10px] font-mono border border-violet-500/30 cursor-pointer transition"
                      >
                        View All Files ({allFiles.length})
                      </button>
                    </>
                  ) : (
                    <>
                      <p className="font-semibold text-slate-300">No matching files</p>
                      <p className="text-[11px]">Adjust stack filters or click &quot;+ Add Feature&quot; to define new features.</p>
                    </>
                  )}
                </div>
              ) : (
                filteredAndRankedFiles.map((file) => (
                  <button key={file.id} type="button" onClick={() => setSelectedFileId(file.id)}
                    className={cn("w-full text-left px-2 py-1.5 rounded-lg text-xs flex items-center gap-2 cursor-pointer transition-colors",
                      selected?.id === file.id ? "bg-violet-500/15 border border-violet-500/30 text-violet-200" : "hover:bg-[rgb(var(--surface-elevated))] text-[rgb(var(--text-secondary))]")}>
                    {file.status === "NEW" ? (
                      <FilePlus className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    ) : file.status === "MODIFIED" ? (
                      <FileEdit className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    ) : file.status === "DELETED" ? (
                      <Trash2 className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                    ) : (
                      <FileCheck className="w-3.5 h-3.5 text-blue-400/80 shrink-0" />
                    )}
                    <div className="truncate flex-1 min-w-0">
                      <div className="font-mono text-[11px] truncate flex items-center justify-between gap-1">
                        <span className="truncate">{file.name}</span>
                        <span
                          className={cn(
                            "text-[8px] px-1 py-0.2 rounded font-mono shrink-0 uppercase font-semibold",
                            file.status === "NEW" && "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30",
                            file.status === "MODIFIED" && "bg-amber-500/20 text-amber-300 border border-amber-500/30",
                            file.status === "DELETED" && "bg-rose-500/20 text-rose-300 border border-rose-500/30",
                            file.status === "UNCHANGED" && "bg-blue-500/15 text-blue-300 border border-blue-500/30"
                          )}
                        >
                          {file.status === "UNCHANGED" ? "ON DISK" : file.status === "MODIFIED" ? "MOD" : file.status === "DELETED" ? "DEL" : "+ NEW"}
                        </span>
                      </div>
                      <div className="text-[9px] text-[rgb(var(--text-muted))] truncate">{file.path}</div>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
          <div className="flex-1 flex flex-col overflow-hidden">
            {selected ? (
              <>
                <div className="px-4 py-2 border-b border-[rgb(var(--border-subtle))] flex items-center justify-between text-xs font-mono">
                  <div className="flex items-center gap-2 truncate">
                    <span className="truncate text-[rgb(var(--text-secondary))]">{selected.path}</span>
                    <span
                      className={cn(
                        "text-[9px] px-1.5 py-0.5 rounded font-mono shrink-0 font-semibold uppercase",
                        selected.status === "NEW" && "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30",
                        selected.status === "MODIFIED" && "bg-amber-500/20 text-amber-300 border border-amber-500/30",
                        selected.status === "DELETED" && "bg-rose-500/20 text-rose-300 border border-rose-500/30",
                        selected.status === "UNCHANGED" && "bg-slate-500/20 text-slate-400 border border-slate-500/30"
                      )}
                    >
                      {selected.status === "UNCHANGED" ? "CLEAN / ON DISK" : selected.status}
                    </span>
                  </div>
                  <span className="text-[10px] text-violet-400 bg-violet-500/10 px-2 py-0.5 rounded uppercase">{selected.language}</span>
                </div>
                <div className="flex-1 overflow-auto p-4 font-mono text-xs leading-relaxed">
                  <pre>
                    {selected.content.split("\n").map((line, idx) => {
                      const isDiff = selected.language === "diff" || selected.content.includes("@@");
                      const isAdd = isDiff && line.startsWith("+") && !line.startsWith("+++");
                      const isDel = isDiff && line.startsWith("-") && !line.startsWith("---");
                      const isHunk = isDiff && line.startsWith("@");
                      const isComment = line.startsWith("--");
                      return (
                        <div
                          key={idx}
                          className={cn(
                            "flex gap-3 px-1 rounded transition-colors",
                            isAdd && "bg-emerald-500/15 text-emerald-300 font-medium",
                            isDel && "bg-rose-500/15 text-rose-300 font-medium",
                            isHunk && "bg-cyan-950/40 text-cyan-300 font-bold border-y border-cyan-800/40 my-0.5",
                            isComment && "text-slate-500 italic"
                          )}
                        >
                          <span className="w-8 select-none text-right opacity-40 shrink-0 text-[10px] font-mono">
                            {idx + 1}
                          </span>
                          <span className="flex-1 whitespace-pre font-mono">{line || " "}</span>
                        </div>
                      );
                    })}
                  </pre>
                </div>
              </>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-xs text-[rgb(var(--text-muted))] space-y-3">
                <div className="w-12 h-12 rounded-full bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400">
                  <Check className="w-6 h-6" />
                </div>
                <div>
                  <p className="font-semibold text-slate-200 text-sm">Working Tree Clean · 0 Pending Changes</p>
                  <p className="max-w-md text-slate-400 mt-1 text-xs">
                    All {model.length} entities and their generated CQRS files match the workspace on disk.
                    Modify an entity or add a new feature to stage changes.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setFileFilter("all")}
                  className="px-3.5 py-1.5 rounded-lg bg-violet-600/20 hover:bg-violet-600/30 text-violet-300 text-xs font-medium border border-violet-500/30 cursor-pointer transition"
                >
                  Browse All Module Files ({allFiles.length})
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === "diagram" && (
        <div className="flex-1 flex flex-col overflow-hidden">
          <div className="px-3 py-2 border-b border-[rgb(var(--border-subtle))] flex gap-2 text-[11px]">
            {(["canvas", "er", "cqrs"] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setDiagramKind(k)}
                className={cn(
                  "px-2 py-0.5 rounded border cursor-pointer",
                  diagramKind === k
                    ? "bg-violet-500/20 border-violet-500/40 text-violet-300"
                    : "border-[rgb(var(--border-subtle))] text-[rgb(var(--text-muted))]"
                )}
              >
                {k === "canvas"
                  ? "Interactive Relations Canvas"
                  : k === "er"
                  ? "Mermaid ERD"
                  : "CQRS Flow"}
              </button>
            ))}
          </div>
          <div className="flex-1 overflow-auto relative">
            {diagramKind === "canvas" ? (
              <RelationsCanvas
                blueprint={blueprint}
                workspaceModules={workspaceModules}
                onUpdateBlueprint={(updatedBp) => {
                  if (onChange) {
                    onChange(entitiesFromBlueprint(updatedBp));
                  } else {
                    setLocalOverrideBp(updatedBp);
                  }
                }}
                readOnly={false}
              />
            ) : (
              <MermaidView source={diagramKind === "er" ? er : cqrs} />
            )}
          </div>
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

      {/* Collapsible Problems / Blueprint Diagnostics Drawer */}
      <div className="border-t border-[rgb(var(--border-subtle))] bg-black/25">
        <button
          type="button"
          onClick={() => setShowProblems((v) => !v)}
          className="w-full px-3 py-1.5 flex items-center justify-between text-[11px] font-mono text-[rgb(var(--text-secondary))] hover:bg-white/5 cursor-pointer"
        >
          <div className="flex items-center gap-2">
            <span>Problems</span>
            <span className={cn(
              "px-1.5 py-0.5 rounded text-[10px] flex items-center gap-1",
              errorCount > 0 ? "bg-red-500/20 text-red-300" : "bg-white/5 text-[rgb(var(--text-muted))]"
            )}>
              <AlertCircle className="w-3 h-3" /> {errorCount}
            </span>
            <span className={cn(
              "px-1.5 py-0.5 rounded text-[10px] flex items-center gap-1",
              warnCount > 0 ? "bg-amber-500/20 text-amber-300" : "bg-white/5 text-[rgb(var(--text-muted))]"
            )}>
              <AlertTriangle className="w-3 h-3" /> {warnCount}
            </span>
          </div>
          {showProblems ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
        </button>
        {showProblems && (
          <div className="max-h-36 overflow-y-auto border-t border-[rgb(var(--border-subtle))] p-2 space-y-1 text-[11px] font-mono">
            {diagnostics.length === 0 ? (
              <div className="text-emerald-400 px-2 py-1 flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5" /> 0 blueprint problems detected — schema, relations &amp; capabilities valid.
              </div>
            ) : (
              diagnostics.map((d, i) => (
                <div
                  key={`${d.code}-${d.path}-${i}`}
                  className="px-2 py-1 rounded bg-[rgb(var(--surface-base))] flex items-start gap-2"
                >
                  {d.severity === "error" ? (
                    <AlertCircle className="w-3.5 h-3.5 text-red-400 shrink-0 mt-0.5" />
                  ) : d.severity === "warning" ? (
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                  ) : (
                    <Info className="w-3.5 h-3.5 text-cyan-400 shrink-0 mt-0.5" />
                  )}
                  <span className="text-violet-300 shrink-0">[{d.code}]</span>
                  <span className="text-[rgb(var(--text-primary))] flex-1">{d.message}</span>
                  <span className="text-[rgb(var(--text-muted))] text-[10px] shrink-0">{d.path}</span>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
