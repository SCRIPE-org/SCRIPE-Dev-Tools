"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  Wand2, Search, Loader2, FileCode, Play, Eye, Copy, Check, AlertCircle, WifiOff,
  Sliders, Code2, Clock, Workflow, Sparkles, PanelLeftClose, PanelLeftOpen, Database,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useEngine } from "@/hooks/use-engine";
import { useRunCommand } from "@/hooks/use-run-command";
import { engineApi, type ModuleInfo } from "@/lib/engine-client";
import { generatorsClient, type CatalogEntry, type CatalogField, type GeneratorPreview } from "@/lib/engine/generators-client";
import { LiveIdePreview } from "@/components/LiveIdePreview/LiveIdePreview";
import { EntityConfigBuilder } from "@/components/EntityBuilder/EntityConfigBuilder";
import { PropertyBuilder, serializeProperties } from "@/components/PropertyBuilder/PropertyBuilder";
import { makeEntity, parsePropertyDsl, prop, toModuleBlueprint, type EntityDraft } from "@/lib/blueprint";

const GROUPS: CatalogEntry["group"][] = ["Scaffold", "Backend", "Frontend", "Quality"];
const INPUT = "w-full px-3 py-1.5 rounded-lg bg-[rgb(var(--surface-base))] border border-[rgb(var(--border-subtle))] text-xs text-[rgb(var(--text-primary))] outline-none focus:border-violet-500";

const CRON_PRESETS = [
  { label: "Every 5m", value: "*/5 * * * *" },
  { label: "Every 15m", value: "*/15 * * * *" },
  { label: "Hourly", value: "0 * * * *" },
  { label: "Daily 3 AM", value: "0 3 * * *" },
  { label: "Weekly Sun", value: "0 0 * * 0" },
  { label: "Monthly 1st", value: "0 0 1 * *" },
];

const STATE_MACHINE_PRESETS = [
  {
    label: "Invoice Flow",
    value: "Status:Send=Draft~Sent/MarkPaid=Sent|Overdue~Paid/Cancel=Draft|Sent~Cancelled",
  },
  {
    label: "Order Fulfillment",
    value: "Status:Confirm=Pending~Confirmed/Ship=Confirmed~Shipped/Deliver=Shipped~Delivered",
  },
  {
    label: "Approval Workflow",
    value: "Status:Submit=Draft~Submitted/Approve=Submitted~Approved/Reject=Submitted~Rejected",
  },
];

function requiredMissing(entry: CatalogEntry, values: Record<string, string | boolean>): string | null {
  for (const f of entry.fields) {
    if (f.required && !String(values[f.name] ?? "").trim()) return f.label;
  }
  return null;
}

function defaultValuesForEntry(entry: CatalogEntry, modules: ModuleInfo[]): Record<string, string | boolean> {
  const firstMod = modules[0]?.name || "Billing";
  const firstEntity = modules[0]?.entities[0] || "Invoice";
  const out: Record<string, string | boolean> = {};
  for (const f of entry.fields) {
    if (f.kind === "boolean") {
      out[f.name] = false;
      continue;
    }
    switch (f.name) {
      case "module":
        out[f.name] = firstMod;
        break;
      case "entity":
        out[f.name] = firstEntity;
        break;
      case "name":
        out[f.name] = f.placeholder?.split(",")[0]?.replace(/^e\.g\.\s*/i, "").trim() || `${firstEntity}Item`;
        break;
      case "properties":
        out[f.name] = entry.id === "evolve-entity"
          ? "Notes:string?:max(500)"
          : (f.placeholder || "Title:string:required,Amount:decimal:min(0)");
        break;
      case "filter":
        out[f.name] = f.placeholder || "Title:contains,Status:eq";
        break;
      case "values":
        out[f.name] = f.placeholder || "Draft,Active,Archived";
        break;
      case "schedule":
        out[f.name] = "0 3 * * *";
        break;
      case "spec":
        out[f.name] = STATE_MACHINE_PRESETS[0].value;
        break;
      case "route":
        out[f.name] = f.placeholder || "/billing/invoices";
        break;
      case "url":
        out[f.name] = f.placeholder || "https://localhost:5001/swagger/v1/swagger.json";
        break;
      case "type":
      case "kind":
      case "scope":
      case "operation":
      case "target":
        out[f.name] = f.options?.[0] ?? "";
        break;
      default:
        if (f.required && f.placeholder) {
          out[f.name] = f.placeholder.split(",")[0].replace(/^e\.g\.\s*/i, "").trim();
        }
        break;
    }
  }
  return out;
}

function Field({
  field,
  entryId,
  value,
  onChange,
  modules,
  selectedModuleName,
}: {
  field: CatalogField;
  entryId: string;
  value: string | boolean | undefined;
  onChange: (v: string | boolean) => void;
  modules: ModuleInfo[];
  selectedModuleName: string;
}) {
  const [visualMode, setVisualMode] = useState(field.name === "properties");
  const strValue = String(value ?? "");

  const moduleEntities = useMemo(() => {
    const matched = modules.find((m) => m.name.toLowerCase() === selectedModuleName.toLowerCase());
    if (matched && matched.entities.length > 0) return matched.entities;
    return modules.flatMap((m) => m.entities).slice(0, 12);
  }, [modules, selectedModuleName]);

  // 1. Properties field -> Visual PropertyBuilder 3.0 + Raw DSL toggle
  if (field.name === "properties") {
    const isEntityContext = entryId === "feature" || entryId === "module" || entryId === "evolve-entity";
    return (
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <label className="text-[11px] font-medium text-[rgb(var(--text-secondary))]">
            {entryId === "evolve-entity" ? "New Properties to Add" : field.label}{field.required && <span className="text-red-400"> *</span>}
            {entryId === "evolve-entity" && (
              <span className="ml-1.5 text-[10px] text-emerald-300 font-mono">(Appended non-destructively to existing entity)</span>
            )}
            {!isEntityContext && (
              <span className="ml-1.5 text-[10px] text-cyan-300 font-mono">(Payload / Schema Fields)</span>
            )}
          </label>
          <button
            type="button"
            onClick={() => setVisualMode((v) => !v)}
            className="flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium border border-violet-500/30 text-violet-300 hover:bg-violet-500/15 cursor-pointer"
          >
            {visualMode ? <><Code2 className="w-3 h-3" /> Raw DSL</> : <><Sliders className="w-3 h-3" /> Visual Builder</>}
          </button>
        </div>
        {visualMode ? (
          <div className="p-3 rounded-xl bg-black/15 border border-[rgb(var(--border-subtle))]">
            <PropertyBuilder
              contextMode={isEntityContext ? "entity" : "dto-or-event"}
              availableModules={modules.map((m) => m.name)}
              workspaceModules={modules.map((m) => ({ module: m.name, entities: m.entities }))}
              blueprintEntities={moduleEntities.map((name) => ({ name }))}
              initialProperties={strValue.trim() ? parsePropertyDsl(strValue) : undefined}
              onChange={(serialized) => {
                if (serialized !== strValue) onChange(serialized);
              }}
            />
          </div>
        ) : (
          <textarea
            rows={3}
            value={strValue}
            placeholder={field.placeholder}
            onChange={(e) => onChange(e.target.value)}
            className={cn(INPUT, "font-mono")}
          />
        )}
      </div>
    );
  }

  return (
    <div className="space-y-1">
      <label className="text-[11px] text-[rgb(var(--text-muted))] block">
        {field.label}{field.required && <span className="text-red-400"> *</span>}
      </label>
      {field.kind === "textarea" ? (
        <textarea rows={3} value={strValue} placeholder={field.placeholder} onChange={(e) => onChange(e.target.value)} className={cn(INPUT, "font-mono")} />
      ) : field.kind === "select" ? (
        <select value={strValue} onChange={(e) => onChange(e.target.value)} className={INPUT}>
          <option value="">(default)</option>
          {field.options?.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      ) : field.kind === "boolean" ? (
        <label className="flex items-center gap-2 text-xs cursor-pointer">
          <input type="checkbox" checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)} className="accent-violet-500" /> Enabled
        </label>
      ) : (
        <input value={strValue} placeholder={field.placeholder} onChange={(e) => onChange(e.target.value)} className={cn(INPUT, field.kind === "identifier" && "font-mono")} />
      )}

      {/* Quick-select Module Pills */}
      {field.name === "module" && modules.length > 0 && (
        <div className="flex flex-wrap gap-1 pt-0.5">
          {modules.map((m) => (
            <button
              key={m.name}
              type="button"
              onClick={() => onChange(m.name)}
              className={cn(
                "px-2 py-0.5 rounded text-[10px] font-mono border transition-all cursor-pointer",
                strValue.toLowerCase() === m.name.toLowerCase()
                  ? "bg-violet-500/20 text-violet-300 border-violet-500/40"
                  : "border-[rgb(var(--border-subtle))] text-[rgb(var(--text-muted))] hover:text-[rgb(var(--text-secondary))]"
              )}
            >
              {m.name}
            </button>
          ))}
        </div>
      )}

      {/* Quick-select Entity Pills */}
      {field.name === "entity" && moduleEntities.length > 0 && (
        <div className="flex flex-wrap gap-1 pt-0.5">
          {moduleEntities.map((ent) => (
            <button
              key={ent}
              type="button"
              onClick={() => onChange(ent)}
              className={cn(
                "px-2 py-0.5 rounded text-[10px] font-mono border transition-all cursor-pointer",
                strValue.toLowerCase() === ent.toLowerCase()
                  ? "bg-cyan-500/20 text-cyan-300 border-cyan-500/40"
                  : "border-[rgb(var(--border-subtle))] text-[rgb(var(--text-muted))] hover:text-[rgb(var(--text-secondary))]"
              )}
            >
              {ent}
            </button>
          ))}
        </div>
      )}

      {/* CRON Schedule Presets */}
      {field.name === "schedule" && (
        <div className="flex flex-wrap items-center gap-1 pt-0.5">
          <Clock className="w-3 h-3 text-violet-400 mr-0.5" />
          {CRON_PRESETS.map((preset) => (
            <button
              key={preset.value}
              type="button"
              onClick={() => onChange(preset.value)}
              className={cn(
                "px-2 py-0.5 rounded text-[10px] font-mono border transition-all cursor-pointer",
                strValue === preset.value
                  ? "bg-violet-500/20 text-violet-300 border-violet-500/40"
                  : "border-[rgb(var(--border-subtle))] text-[rgb(var(--text-muted))] hover:text-[rgb(var(--text-secondary))]"
              )}
            >
              {preset.label}
            </button>
          ))}
        </div>
      )}

      {/* State Machine Spec Presets */}
      {field.name === "spec" && (
        <div className="flex flex-wrap items-center gap-1 pt-0.5">
          <Workflow className="w-3 h-3 text-violet-400 mr-0.5" />
          {STATE_MACHINE_PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => onChange(preset.value)}
              className={cn(
                "px-2 py-0.5 rounded text-[10px] font-medium border transition-all cursor-pointer",
                strValue === preset.value
                  ? "bg-violet-500/20 text-violet-300 border-violet-500/40"
                  : "border-[rgb(var(--border-subtle))] text-[rgb(var(--text-muted))] hover:text-[rgb(var(--text-secondary))]"
              )}
            >
              <Sparkles className="w-2.5 h-2.5 inline mr-1" />
              {preset.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function GeneratorsPage() {
  const { connected } = useEngine({ pollInterval: 10_000 });
  const { run } = useRunCommand();
  const [catalog, setCatalog] = useState<CatalogEntry[]>([]);
  const [modules, setModules] = useState<ModuleInfo[]>([]);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState("");
  const [query, setQuery] = useState("");
  const [values, setValues] = useState<Record<string, string | boolean>>({});
  const [preview, setPreview] = useState<GeneratorPreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [fileIdx, setFileIdx] = useState(0);
  const [copied, setCopied] = useState(false);
  const [catalogCollapsed, setCatalogCollapsed] = useState(false);
  const [blueprintEntities, setBlueprintEntities] = useState<EntityDraft[]>(() => [
    makeEntity("Item", [prop("Title", "string"), prop("Amount", "decimal", { minValue: 0, format: "money", uiWidget: "CurrencyInput" })]),
  ]);
  const [inspectedEntity, setInspectedEntity] = useState<{
    module: string;
    entity: any;
    properties: any[];
    sourceCode: string;
    configurationCode: string;
  } | null>(null);
  const [inspectLoading, setInspectLoading] = useState(false);
  const seq = useRef(0);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const id = params.get("id");
    if (id) {
      setSelectedId(id);
      const initial: Record<string, string | boolean> = {};
      params.forEach((val, key) => {
        if (key !== "id") initial[key] = val;
      });
      if (Object.keys(initial).length > 0) {
        setValues((prev) => ({ ...initial, ...prev }));
      }
    }
  }, []);

  useEffect(() => {
    if (!connected) return;
    Promise.all([
      generatorsClient.getCatalog(),
      engineApi.getModules().catch(() => [] as ModuleInfo[]),
    ])
      .then(([c, mods]) => {
        setCatalog(c);
        setModules(mods);
        setCatalogError(null);
        setSelectedId((id) => {
          const chosen = id || c[0]?.id || "";
          const found = c.find((g) => g.id === chosen);
          if (found) {
            setValues((prev) => ({ ...defaultValuesForEntry(found, mods), ...prev }));
          }
          return chosen;
        });
      })
      .catch((e: Error) => setCatalogError(e.message));
  }, [connected]);

  const entry = catalog.find((g) => g.id === selectedId);
  const isFullWorkbench = entry?.id === "feature" || entry?.id === "module";

  // Keep `values.entity` and `values.properties` synchronized with `blueprintEntities[0]` when in Full Workbench mode
  useEffect(() => {
    if (!isFullWorkbench || blueprintEntities.length === 0) return;
    const primary = blueprintEntities[0];
    const dsl = serializeProperties(primary.properties);
    setValues((prev) => {
      if (prev.entity === primary.name && prev.properties === dsl) return prev;
      return {
        ...prev,
        entity: primary.name,
        properties: dsl,
      };
    });
  }, [isFullWorkbench, blueprintEntities]);

  // When in Evolve Entity mode, dynamically inspect and load real entity properties from workspace
  useEffect(() => {
    if (selectedId !== "evolve-entity" || !connected) {
      setInspectedEntity(null);
      return;
    }
    const targetModule = String(values.module ?? "");
    const targetEntity = String(values.entity ?? "");
    if (!targetModule || !targetEntity) return;

    let cancelled = false;
    setInspectLoading(true);
    generatorsClient.getEntity(targetModule, targetEntity)
      .then((data) => {
        if (cancelled) return;
        setInspectedEntity(data);
        setValues((prev) => {
          const currentProps = String(prev.properties ?? "");
          if (!currentProps || currentProps.includes("Title:string:required")) {
            return {
              ...prev,
              properties: "Notes:string:max(500)",
            };
          }
          return prev;
        });
      })
      .catch(() => {
        if (!cancelled) setInspectedEntity(null);
      })
      .finally(() => {
        if (!cancelled) setInspectLoading(false);
      });

    return () => { cancelled = true; };
  }, [selectedId, values.module, values.entity, connected]);

  const missing = entry ? requiredMissing(entry, values) : "n/a";

  // Debounced live preview (race-safe via sequence number)
  useEffect(() => {
    if (!entry || missing || isFullWorkbench) { setPreview(null); setPreviewError(null); return; }
    const mine = ++seq.current;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const res = await generatorsClient.previewGenerator(entry.id, values);
        if (mine !== seq.current) return;
        setPreview(res);
        setPreviewError(res.mode === "files" ? res.error ?? null : null);
        setFileIdx(0);
      } catch (e) {
        if (mine === seq.current) { setPreview(null); setPreviewError((e as Error).message); }
      } finally {
        if (mine === seq.current) setLoading(false);
      }
    }, 350);
    return () => clearTimeout(t);
  }, [entry, values, missing, isFullWorkbench]);

  const grouped = useMemo(() => {
    const q = query.trim().toLowerCase();
    return GROUPS.map((g) => ({
      group: g,
      items: catalog.filter((c) => c.group === g && (!q || `${c.title} ${c.description} ${c.id}`.toLowerCase().includes(q))),
    })).filter((g) => g.items.length > 0);
  }, [catalog, query]);

  const select = (id: string) => {
    setSelectedId(id);
    const found = catalog.find((g) => g.id === id);
    setValues(found ? defaultValuesForEntry(found, modules) : {});
    setPreview(null);
    setPreviewError(null);
  };
  const set = (name: string, v: string | boolean) => setValues((prev) => ({ ...prev, [name]: v }));

  const generate = (dryRun: boolean) => {
    if (!entry || missing) { toast.error(`Missing: ${missing}`); return; }
    if (entry.id === "module" && blueprintEntities.length > 0) {
      const modName = String(values.name ?? "").trim();
      const bp = toModuleBlueprint({
        module: modName,
        workspaceType: "Module",
        contextScope: "TenantOnly",
        entities: blueprintEntities,
      });
      void run(
        () => engineApi.createModule(modName, {
          blueprint: bp,
          withWebhooks: blueprintEntities.some((e) => e.enterprise.webhooks) || undefined,
          dryRun: dryRun || undefined,
        }),
        `${entry.title}${dryRun ? " (dry run)" : ""}`
      );
      return;
    }
    if (entry.id === "feature" && blueprintEntities.length > 0) {
      const modName = String(values.module ?? "").trim();
      const primary = blueprintEntities[0];
      const bp = toModuleBlueprint({
        module: modName,
        workspaceType: "Module",
        contextScope: "TenantOnly",
        entities: blueprintEntities,
      });
      void run(
        () => engineApi.addFeature(modName, primary.name.trim(), serializeProperties(primary.properties), {
          paradigm: primary.paradigm,
          stateMachine: primary.stateMachine,
          withWebhooks: primary.enterprise.webhooks || undefined,
          noCache: !primary.enterprise.cache || undefined,
          noCustomFields: !primary.enterprise.customFields || undefined,
          requiresTenantContext: primary.enterprise.multiTenant || undefined,
          dryRun: dryRun || undefined,
          blueprint: bp,
        }),
        `${entry.title}${dryRun ? " (dry run)" : ""}`
      );
      return;
    }
    void run(() => generatorsClient.runGenerator(entry.id, values, dryRun), `${entry.title}${dryRun ? " (dry run)" : ""}`);
  };

  const file = preview?.mode === "files" ? preview.files[fileIdx] : undefined;
  const copy = () => {
    if (!file) return;
    void navigator.clipboard.writeText(file.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  if (!connected) {
    return (
      <div className="page-container">
        <div className="glass-card p-12 flex flex-col items-center text-center">
          <WifiOff className="w-12 h-12 opacity-20 mb-3" /><p className="text-sm text-[rgb(var(--text-muted))]">Engine not connected</p>
        </div>
      </div>
    );
  }

  return (
    <div className="page-container">
      <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-fuchsia-500 to-violet-600 flex items-center justify-center"><Wand2 className="w-5 h-5 text-white" /></div>
          <div>
            <h1 className="text-2xl font-bold text-[rgb(var(--text-primary))]">Generators Workbench 3.0</h1>
            <p className="text-sm text-[rgb(var(--text-secondary))]">{catalog.length} full-option generators · wide split-pane form &amp; sticky live IDE preview</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setCatalogCollapsed((v) => !v)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border border-[rgb(var(--border-subtle))] text-[rgb(var(--text-secondary))] hover:bg-[rgb(var(--surface-hover))] cursor-pointer"
          >
            {catalogCollapsed ? <><PanelLeftOpen className="w-3.5 h-3.5 text-violet-400" /> Show Catalog Sidebar</> : <><PanelLeftClose className="w-3.5 h-3.5 text-violet-400" /> Collapse Catalog for Wide View</>}
          </button>
        </div>
      </motion.div>

      {/* Compact Top Generator Switcher when Sidebar is Collapsed */}
      {catalogCollapsed && (
        <div className="glass-card p-2.5 flex items-center gap-1.5 overflow-x-auto">
          <span className="text-[10px] uppercase tracking-wider text-[rgb(var(--text-muted))] px-2 shrink-0">Generator:</span>
          {catalog.map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => select(g.id)}
              className={cn(
                "px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap transition-all cursor-pointer",
                g.id === selectedId
                  ? "bg-violet-500 text-white"
                  : "bg-[rgb(var(--surface-base))] text-[rgb(var(--text-secondary))] hover:bg-[rgb(var(--surface-hover))]"
              )}
            >
              {g.title}
            </button>
          ))}
        </div>
      )}

      {catalogError && (
        <div className="flex items-center gap-2 px-4 py-3 rounded-xl bg-red-500/10 border border-red-500/20 text-xs text-red-300">
          <AlertCircle className="w-4 h-4" /> Could not load the generator catalog: {catalogError}
        </div>
      )}

      <div className={cn(
        "grid grid-cols-1 gap-5 items-start",
        catalogCollapsed
          ? "xl:grid-cols-12"
          : "xl:grid-cols-[230px_minmax(460px,1.15fr)_minmax(440px,1fr)]"
      )}>
        {/* Collapsible Catalog Sidebar */}
        {!catalogCollapsed && (
          <div className="glass-card p-3 space-y-3 max-h-[calc(100vh-8rem)] xl:sticky xl:top-20 overflow-y-auto">
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-[rgb(var(--text-muted))]" />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search 26 generators…" className={cn(INPUT, "pl-8")} />
            </div>
            {grouped.map(({ group, items }) => (
              <div key={group}>
                <div className="text-[10px] uppercase tracking-wider text-[rgb(var(--text-muted))] px-1 mb-1">{group}</div>
                {items.map((g) => (
                  <button key={g.id} type="button" onClick={() => select(g.id)}
                    className={cn("w-full text-left px-2.5 py-1.5 rounded-lg text-xs transition-all cursor-pointer",
                      g.id === selectedId ? "bg-violet-500/20 text-violet-300 border border-violet-500/30" : "hover:bg-[rgb(var(--surface-hover))] text-[rgb(var(--text-secondary))]")}>
                    <div className="font-medium">{g.title}</div>
                    <div className="text-[10px] text-[rgb(var(--text-muted))] truncate">{g.description}</div>
                  </button>
                ))}
              </div>
            ))}
          </div>
        )}

        {/* Form Column */}
        {entry && (
          <div className={cn("glass-card p-5 space-y-4 min-w-0", catalogCollapsed && "xl:col-span-7")}>
            <div className="flex items-center justify-between border-b border-[rgb(var(--border-subtle))] pb-3">
              <div>
                <h3 className="text-sm font-bold text-[rgb(var(--text-primary))]">{entry.title}</h3>
                <p className="text-[11px] font-mono text-violet-300">scripe {entry.command}</p>
              </div>
              <span className="px-2 py-0.5 rounded-full bg-violet-500/10 border border-violet-500/20 text-[10px] text-violet-300">
                {entry.group}
              </span>
            </div>

            {isFullWorkbench ? (
              <div className="space-y-4">
                {/* Module or Name selector + Full Studio 3.0 EntityConfigBuilder */}
                {entry.id === "module" ? (
                  <Field
                    field={{ name: "name", label: "Module Name", kind: "identifier", required: true, placeholder: "Billing" }}
                    entryId={entry.id}
                    value={values.name}
                    onChange={(v) => set("name", v)}
                    modules={modules}
                    selectedModuleName={String(values.name ?? "")}
                  />
                ) : (
                  <Field
                    field={{ name: "module", label: "Target Module", kind: "identifier", required: true, placeholder: "Billing" }}
                    entryId={entry.id}
                    value={values.module}
                    onChange={(v) => set("module", v)}
                    modules={modules}
                    selectedModuleName={String(values.module ?? "")}
                  />
                )}

                <div className="p-3.5 rounded-xl bg-black/15 border border-[rgb(var(--border-subtle))]">
                  <EntityConfigBuilder
                    entities={blueprintEntities}
                    onChange={setBlueprintEntities}
                    availableModules={modules.map((m) => m.name)}
                    workspaceModules={modules.map((m) => ({ module: m.name, entities: m.entities }))}
                    existingModuleEntities={
                      modules.find((m) => m.name.toLowerCase() === String(values.module ?? values.name ?? "").toLowerCase())?.entities ?? []
                    }
                  />
                </div>
              </div>
            ) : (
              <>
                {entry.id === "evolve-entity" && (
                  <div className="space-y-2">
                    {inspectLoading && (
                      <div className="flex items-center gap-2 p-3 rounded-xl bg-violet-500/10 border border-violet-500/20 text-xs text-violet-300 animate-pulse">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-violet-400" />
                        <span>Inspecting workspace entity <strong className="text-white">{String(values.entity || "")}</strong> in module <strong className="text-white">{String(values.module || "")}</strong>...</span>
                      </div>
                    )}
                    {inspectedEntity && (
                      <div className="p-3.5 rounded-xl bg-violet-500/10 border border-violet-500/25 space-y-2">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <Database className="w-4 h-4 text-violet-400" />
                            <span className="text-xs font-semibold text-[rgb(var(--text-primary))]">
                              Existing Entity: <span className="font-mono text-violet-300">{inspectedEntity.entity?.name || inspectedEntity.module}</span>
                            </span>
                            {inspectedEntity.entity?.paradigm && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] uppercase font-mono font-bold bg-violet-500/20 text-violet-300 border border-violet-500/30">
                                {inspectedEntity.entity.paradigm}
                              </span>
                            )}
                          </div>
                          <span className="text-[10px] text-[rgb(var(--text-muted))]">
                            {inspectedEntity.properties?.length ?? 0} existing properties
                          </span>
                        </div>

                        {inspectedEntity.properties && inspectedEntity.properties.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {inspectedEntity.properties.map((p: any, idx: number) => (
                              <span
                                key={idx}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-mono bg-black/20 border border-[rgb(var(--border-subtle))] text-[rgb(var(--text-secondary))]"
                              >
                                <span className="font-semibold text-white/90">{p.name}</span>
                                <span className="text-violet-400">:{p.type}</span>
                                {p.isFlags && <span className="text-[9px] text-amber-400 font-bold">[Flags]</span>}
                                {p.required && <span className="text-[9px] text-red-400">*</span>}
                              </span>
                            ))}
                          </div>
                        )}

                        <p className="text-[11px] text-[rgb(var(--text-muted))] border-t border-violet-500/20 pt-2">
                          💡 <strong>Note:</strong> Specify below only the <em>NEW</em> properties to add. Existing properties and configurations are preserved.
                        </p>
                      </div>
                    )}
                  </div>
                )}
                {entry.fields.map((f) => (
                  <Field
                    key={f.name}
                    field={f}
                    entryId={entry.id}
                    value={values[f.name]}
                    onChange={(v) => set(f.name, v)}
                    modules={modules}
                    selectedModuleName={String(values.module ?? "")}
                  />
                ))}
              </>
            )}

            <div className="flex gap-2 pt-2">
              <button type="button" onClick={() => generate(false)} disabled={Boolean(missing)}
                className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-violet-500 text-white text-xs font-semibold hover:bg-violet-600 disabled:opacity-40 cursor-pointer shadow-lg shadow-violet-500/20">
                <Play className="w-3.5 h-3.5" /> Generate {entry.title}
              </button>
              <button type="button" onClick={() => generate(true)} disabled={Boolean(missing)}
                className="px-3.5 py-2.5 rounded-xl border border-[rgb(var(--border-subtle))] text-xs flex items-center gap-1.5 disabled:opacity-40 cursor-pointer hover:bg-[rgb(var(--surface-hover))]">
                <Eye className="w-3.5 h-3.5" /> Dry Run
              </button>
            </div>
            {missing && <p className="text-[10px] text-amber-400">Fill in “{missing}” to enable preview &amp; generation.</p>}
          </div>
        )}

        {/* Sticky Live Preview Column */}
        <div className={cn("xl:sticky xl:top-20 self-start min-w-0", catalogCollapsed && "xl:col-span-5")} data-testid="generator-preview">
          {isFullWorkbench ? (
            <LiveIdePreview
              moduleName={String(values.module || values.name || "Billing")}
              entities={blueprintEntities}
              entityName={blueprintEntities[0]?.name}
              properties={blueprintEntities[0]?.properties}
            />
          ) : (
            <div className="glass-card overflow-hidden min-h-[520px] flex flex-col">
              <div className="px-3.5 py-2.5 border-b border-[rgb(var(--border-subtle))] bg-black/20 flex items-center justify-between text-xs">
                <span className="flex items-center gap-2 font-semibold">
                  <FileCode className="w-4 h-4 text-violet-400" /> Live Code Preview
                  {loading && <Loader2 className="w-3 h-3 animate-spin text-violet-400" />}
                </span>
                {file && (
                  <button type="button" onClick={copy} className="flex items-center gap-1 text-[11px] text-[rgb(var(--text-secondary))] cursor-pointer">
                    {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />} Copy
                  </button>
                )}
              </div>

              {previewError ? (
                <pre className="p-4 text-xs text-red-300 whitespace-pre-wrap">{previewError}</pre>
              ) : preview?.mode === "dry-run" ? (
                <pre className="p-4 text-[11px] font-mono whitespace-pre-wrap max-h-[70vh] overflow-auto">{preview.output}</pre>
              ) : preview?.mode === "files" ? (
                <div className="flex flex-col flex-1">
                  <div className="flex gap-1 flex-wrap p-2 border-b border-[rgb(var(--border-subtle))] bg-black/10">
                    {preview.files.map((f, i) => (
                      <button key={f.path} type="button" onClick={() => setFileIdx(i)}
                        className={cn("px-2.5 py-1 rounded-md text-[11px] font-mono cursor-pointer", i === fileIdx ? "bg-violet-500/20 text-violet-300 border border-violet-500/30" : "text-[rgb(var(--text-muted))] hover:bg-[rgb(var(--surface-hover))]")}>
                        {f.path.split(/[\\/]/).pop()}
                      </button>
                    ))}
                  </div>
                  {file && (
                    <>
                      <div className="px-3.5 py-1.5 text-[10px] font-mono text-[rgb(var(--text-muted))] border-b border-[rgb(var(--border-subtle))] truncate">{file.path}</div>
                      <pre className="p-4 text-[11px] font-mono leading-relaxed overflow-auto max-h-[68vh]">{file.content}</pre>
                    </>
                  )}
                </div>
              ) : (
                <p className="p-6 text-xs text-[rgb(var(--text-muted))]">Fill in the required fields — the exact files this generator writes appear here in real time, without touching disk.</p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
