"use client";

import { useState, useMemo, useEffect } from "react";
import {
  Plus,
  Trash2,
  Copy,
  Workflow,
  Sparkles,
  Shield,
  Database,
  Layout,
  Globe,
  Layers,
  KeyRound,
  Terminal,
  Lock,
  Check,
  Table2,
  FlaskConical,
  Languages,
  Network,
  Zap,
  ArrowRight,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Capability } from "@/components/Capability/Capability";
import { useBlueprintStore } from "@/stores/use-blueprint-store";
import { RelationsCanvas } from "@/components/RelationsCanvas";
import {
  PropertyBuilder,
  serializeProperties,
  inferArabicLabel,
  type PropertyItem,
  type WorkspaceEntityGroup,
  type UiWidgetType,
} from "@/components/PropertyBuilder/PropertyBuilder";
import { LucideIconPicker } from "@/components/IconPicker/LucideIconPicker";
import {
  ENTITY_NAME_RE,
  DEFAULT_SECURITY_POLICY,
  DEFAULT_UI_CONFIG,
  cloneEntity,
  makeEntity,
  newId,
  prop,
  type EntityDraft,
  type EnterpriseToggles,
  type StateTransition,
  type CompositeIndexDef,
  type CustomEndpointDef,
  type RowOwnershipPolicy,
  type RateLimitPolicyName,
  toModuleBlueprint,
  entitiesFromBlueprint,
} from "@/lib/blueprint";
import { toast } from "sonner";

export interface EntityConfigBuilderProps {
  moduleName?: string;
  entities: EntityDraft[];
  onChange: (next: EntityDraft[]) => void;
  availableModules?: string[];
  /** Full discovered workspace modules + their entities for the searchable FK combobox */
  workspaceModules?: WorkspaceEntityGroup[];
  /** Existing entities already present in the current module (when adding features to an existing module) */
  existingModuleEntities?: string[];
}

type WorkbenchTab = "schema" | "relations" | "workflow" | "security" | "ui" | "locales" | "all";

const WORKBENCH_TABS: { id: WorkbenchTab; label: string; icon: typeof Database }[] = [
  { id: "schema", label: "1. Schema & Indexes", icon: Database },
  { id: "relations", label: "2. Relations & ERD", icon: Network },
  { id: "workflow", label: "3. Workflow & API", icon: Workflow },
  { id: "security", label: "4. Security & RBAC", icon: Shield },
  { id: "ui", label: "5. UI Table & Form", icon: Layout },
  { id: "locales", label: "6. Locales & Tests", icon: Globe },
  { id: "all", label: "All-in-One", icon: Layers },
];

const TOGGLES: { key: keyof EnterpriseToggles; label: string; hint: string; capabilityId: string }[] = [
  { key: "outbox", label: "Transactional Outbox", hint: "Emit domain events via outbox_messages", capabilityId: "enterprise.outboxEvents" },
  { key: "webhooks", label: "Webhook Dispatcher", hint: "Dispatch signed outbound webhooks", capabilityId: "enterprise.webhooks" },
  { key: "cache", label: "Redis Cache + ETag", hint: "IInvalidatesCache & 304 ETag caching", capabilityId: "enterprise.caching" },
  { key: "customFields", label: "Custom Fields (JSONB)", hint: "Tenant-defined dynamic fields", capabilityId: "enterprise.customFields" },
  { key: "softDelete", label: "Soft Delete + Cleanup", hint: "IsDeleted filter + IAutoRegisteredJob", capabilityId: "enterprise.softDelete" },
  { key: "multiTenant", label: "Multi-Tenant Scope", hint: "ITenantScoped + TenantId query filter", capabilityId: "enterprise.multiTenant" },
  { key: "auditTrail", label: "Full Audit Trail", hint: "CreatedBy/At, UpdatedBy/At, DeletedBy/At", capabilityId: "enterprise.auditTrail" },
  { key: "optimisticConcurrency", label: "RowVersion Concurrency", hint: "byte[] RowVersion -> 409 Conflict guard", capabilityId: "enterprise.optimisticConcurrency" },
  { key: "distributedLock", label: "Distributed Lock", hint: "IDistributedLockProvider critical section", capabilityId: "concurrency.distributedLock" },
  { key: "idempotencyKey", label: "Idempotency Key", hint: "Idempotency-Key header deduplication on mutating commands", capabilityId: "concurrency.idempotentCommand" },
  { key: "dataExchange", label: "Data Exchange Studio", hint: "Typed Excel/CSV Import, Export & Smart Template", capabilityId: "enterprise.dataExchange" },
];

const ROLES = ["SuperAdmin", "TenantAdmin", "Manager", "Operator", "Viewer"] as const;
const BASE_ACTIONS = ["View", "Create", "Update", "Delete", "Export"] as const;

const INPUT =
  "w-full px-3 py-1.5 rounded-lg bg-[rgb(var(--surface-base))] border border-[rgb(var(--border-subtle))] text-xs text-[rgb(var(--text-primary))] outline-none focus:border-violet-500";

const HTTP_METHOD_STYLES: Record<string, { bg: string; text: string; border: string }> = {
  GET: { bg: "bg-emerald-500/15", text: "text-emerald-300", border: "border-emerald-500/40" },
  POST: { bg: "bg-violet-500/15", text: "text-violet-300", border: "border-violet-500/40" },
  PUT: { bg: "bg-blue-500/15", text: "text-blue-300", border: "border-blue-500/40" },
  DELETE: { bg: "bg-rose-500/15", text: "text-rose-300", border: "border-rose-500/40" },
  PATCH: { bg: "bg-amber-500/15", text: "text-amber-300", border: "border-amber-500/40" },
};

export function EntityConfigBuilder({
  moduleName,
  entities,
  onChange,
  availableModules,
  workspaceModules,
  existingModuleEntities = [],
}: EntityConfigBuilderProps) {
  const [activeIdx, setActiveIdx] = useState(0);
  const [activeTab, setActiveTab] = useState<WorkbenchTab>("schema");
  const setStoreBlueprint = useBlueprintStore((s) => s.setBlueprint);
  const idx = Math.min(activeIdx, Math.max(0, entities.length - 1));
  const cur = entities[idx];

  if (!cur) return null;

  const patch = (i: number, u: Partial<EntityDraft>) =>
    onChange(entities.map((e, k) => (k === i ? { ...e, ...u } : e)));

  const setProps = (i: number, properties: PropertyItem[]) =>
    patch(i, { properties, propsString: serializeProperties(properties) });

  const addEntity = () => {
    let nextNum = entities.length + 1;
    while (
      entities.some((e) => e.name.toLowerCase() === `Entity${nextNum}`.toLowerCase()) ||
      existingModuleEntities.some((en) => en.toLowerCase() === `Entity${nextNum}`.toLowerCase())
    ) {
      nextNum++;
    }
    const n = `Entity${nextNum}`;
    const next = [
      ...entities,
      makeEntity(n, [
        prop("Title", "string"),
        prop("Amount", "decimal", { minValue: 0, format: "money", uiWidget: "CurrencyInput" }),
        prop("Status", "enum", {
          enumValues: ["Draft", "Active", "Archived"],
          defaultValue: "Draft",
          isIndexed: true,
          uiWidget: "Badge",
        }),
      ]),
    ];
    onChange(next);
    setActiveIdx(next.length - 1);
  };

  const duplicate = (i: number) => {
    const next = [...entities, cloneEntity(entities[i], `${entities[i].name}Copy`)];
    onChange(next);
    setActiveIdx(next.length - 1);
  };

  const remove = (i: number) => {
    if (entities.length <= 1) return;
    onChange(entities.filter((_, k) => k !== i));
    setActiveIdx(Math.max(0, i - 1));
  };

  // Combine in-flight blueprint entities + existing entities in the module for Intra-Module FK selection
  const combinedBlueprintEntities = [
    ...entities.map((e) => ({
      name: e.name,
      properties: e.properties.map((p) => ({ name: p.name, type: p.type })),
    })),
    ...existingModuleEntities
      .filter((en) => !entities.some((e) => e.name.toLowerCase() === en.toLowerCase()))
      .map((en) => ({ name: en, properties: [{ name: "Name", type: "string" }] })),
  ];

  // 1-Click Bidirectional Inverse Collection Sync
  const handleAddInverseCollection = (
    targetEntityName: string,
    inversePropName: string,
    sourceEntityName: string
  ) => {
    const targetIdx = entities.findIndex((e) => e.name === targetEntityName);
    if (targetIdx < 0) {
      toast.info(`"${targetEntityName}" is an existing entity outside this draft.`);
      return;
    }
    const targetEntity = entities[targetIdx];
    if (targetEntity.properties.some((p) => p.name === inversePropName)) {
      toast.info(`${targetEntityName}.${inversePropName} already exists!`);
      return;
    }
    const newCollectionProp = prop(inversePropName, "FK", {
      fkEntity: sourceEntityName,
      relationshipType: "one-to-many-collection",
      cardinality: "OneToMany",
      showInList: false,
      showInForm: false,
      showInDetail: true,
    });
    const updatedProps = [...targetEntity.properties, newCollectionProp];
    patch(targetIdx, {
      properties: updatedProps,
      propsString: serializeProperties(updatedProps),
    });
    toast.success(`Added IReadOnlyCollection<${sourceEntityName}> ${inversePropName} to ${targetEntityName}!`);
  };

  const enumProps = cur.properties.filter((p) => p.type === "enum" && (p.enumValues?.length ?? 0) > 0);
  const sm = cur.stateMachine;
  const smProp = enumProps.find((p) => p.name === sm?.field) ?? enumProps[0];
  const states = smProp?.enumValues ?? [];

  const setTransitions = (field: string, transitions: StateTransition[]) =>
    patch(idx, { stateMachine: transitions.length ? { field, transitions } : undefined });

  const compositeIndexes = cur.compositeIndexes ?? [];
  const customEndpoints = cur.customEndpoints ?? [];
  const sec = cur.securityPolicy ?? DEFAULT_SECURITY_POLICY;
  const uiCfg = cur.uiConfig ?? DEFAULT_UI_CONFIG;

  const updateSec = (u: Partial<typeof sec>) => patch(idx, { securityPolicy: { ...sec, ...u } });
  const updateUi = (u: Partial<typeof uiCfg>) => patch(idx, { uiConfig: { ...uiCfg, ...u } });

  const toggleRoleAction = (role: string, action: string) => {
    const current = sec.rbacMatrix[role] ?? [];
    const next = current.includes(action)
      ? current.filter((a) => a !== action)
      : [...current, action];
    updateSec({ rbacMatrix: { ...sec.rbacMatrix, [role]: next } });
  };

  const nameValid = ENTITY_NAME_RE.test(cur.name);
  const allActionsForRbac = [
    ...BASE_ACTIONS,
    ...(sm?.transitions.map((t) => t.action).filter(Boolean) ?? []),
    ...customEndpoints.map((ep) => ep.name).filter(Boolean),
  ];

  const currentBlueprint = useMemo(() => {
    return toModuleBlueprint({
      module: moduleName?.trim() || availableModules?.[0] || "ActiveModule",
      workspaceType: "Module",
      contextScope: "TenantOnly",
      entities,
    });
  }, [moduleName, availableModules, entities]);

  useEffect(() => {
    setStoreBlueprint(currentBlueprint);
  }, [currentBlueprint, setStoreBlueprint]);

  const showSection = (tab: WorkbenchTab) => activeTab === "all" || activeTab === tab;

  return (
    <div className="space-y-3" data-testid="entity-config-builder">
      {/* ── Top Entity Switcher Tabs (1..N Entities in Blueprint) ───── */}
      <div className="flex items-center gap-1.5 flex-wrap border-b border-[rgb(var(--border-subtle))] pb-2.5">
        {entities.map((e, i) => {
          const bad = !ENTITY_NAME_RE.test(e.name) || e.properties.filter((p) => p.name.trim()).length === 0;
          const isExisting = existingModuleEntities.some((en) => en.toLowerCase() === e.name.toLowerCase());
          return (
            <button
              key={e.id}
              type="button"
              onClick={() => setActiveIdx(i)}
              className={cn(
                "px-3 py-1.5 rounded-lg text-xs font-mono flex items-center gap-1.5 border transition-all cursor-pointer",
                i === idx
                  ? "bg-violet-500/20 text-violet-300 border-violet-500/40 shadow-sm"
                  : isExisting
                  ? "text-[rgb(var(--text-secondary))] border-emerald-500/20 bg-emerald-500/5 hover:bg-emerald-500/10"
                  : "text-[rgb(var(--text-secondary))] border-[rgb(var(--border-subtle))] hover:bg-[rgb(var(--surface-hover))]",
                bad && "border-amber-500/50"
              )}
            >
              {isExisting ? (
                <span className="text-[9px] px-1.5 py-0.2 rounded font-sans uppercase tracking-wider bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 flex items-center gap-0.5">
                  <Check className="w-2.5 h-2.5" /> Existing
                </span>
              ) : (
                <span className="text-[9px] px-1.5 py-0.2 rounded font-sans uppercase tracking-wider bg-violet-500/20 text-violet-300 border border-violet-500/30">
                  New
                </span>
              )}
              <span className="font-semibold">{e.name || "(unnamed)"}</span>
              <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-black/30 opacity-80">
                {e.properties.length}
              </span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={addEntity}
          className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-violet-300 bg-violet-500/10 border border-violet-500/30 hover:bg-violet-500/20 flex items-center gap-1 cursor-pointer transition-colors"
        >
          <Plus className="w-3.5 h-3.5" /> Add Entity
        </button>
        <div className="ml-auto flex items-center gap-1">
          <button
            type="button"
            onClick={() => duplicate(idx)}
            title="Duplicate active entity"
            className="p-1.5 rounded-lg text-[rgb(var(--text-muted))] hover:text-[rgb(var(--text-primary))] hover:bg-[rgb(var(--surface-hover))] cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
          </button>
          {entities.length > 1 && (
            <button
              type="button"
              onClick={() => remove(idx)}
              title="Remove active entity"
              className="p-1.5 rounded-lg text-[rgb(var(--text-muted))] hover:text-red-400 hover:bg-red-500/10 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* ── Active Entity Header: Name + Paradigm + Compact Popover Icon ── */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-start">
        <div className="sm:col-span-5">
          <label className="text-[10px] uppercase tracking-wider font-semibold text-[rgb(var(--text-muted))] mb-1 block">
            Entity Name (Singular PascalCase)
          </label>
          <input
            value={cur.name}
            onChange={(e) => patch(idx, { name: e.target.value.trim() })}
            placeholder="e.g. Invoice, Subscription, Ticket"
            className={cn(INPUT, "font-mono font-semibold", !nameValid && "border-amber-500/60")}
          />
          {!nameValid && (
            <p className="text-[10px] text-amber-400 mt-0.5">
              Must start with an uppercase letter (PascalCase)
            </p>
          )}
        </div>

        <div className="sm:col-span-4">
          <label className="text-[10px] uppercase tracking-wider font-semibold text-[rgb(var(--text-muted))] mb-1 block">
            Domain Architecture Paradigm
          </label>
          <div className="flex gap-1.5">
            {(["ddd", "standard"] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => patch(idx, { paradigm: p })}
                className={cn(
                  "flex-1 py-1.5 px-2 rounded-lg text-xs font-medium border cursor-pointer transition-colors",
                  cur.paradigm === p
                    ? "bg-violet-500/20 text-violet-300 border-violet-500/40"
                    : "text-[rgb(var(--text-muted))] border-[rgb(var(--border-subtle))] hover:bg-[rgb(var(--surface-hover))]"
                )}
              >
                {p === "ddd" ? "DDD AggregateRoot" : "Standard CRUD"}
              </button>
            ))}
          </div>
        </div>

        <div className="sm:col-span-3">
          <label className="text-[10px] uppercase tracking-wider font-semibold text-[rgb(var(--text-muted))] mb-1 block">
            Navigation Icon
          </label>
          <LucideIconPicker
            mode="popover"
            selectedIcon={cur.icon}
            onSelectIcon={(icon) => patch(idx, { icon })}
          />
        </div>
      </div>

      {/* ── Studio 3.0 5-Step Workbench Navigation Bar ──────────────── */}
      <div className="flex items-center gap-1 overflow-x-auto p-1 rounded-xl bg-black/25 border border-[rgb(var(--border-subtle))]">
        {WORKBENCH_TABS.map(({ id, label, icon: Icon }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={cn(
                "flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-all cursor-pointer",
                isActive
                  ? "bg-violet-500 text-white shadow-sm"
                  : "text-[rgb(var(--text-secondary))] hover:text-[rgb(var(--text-primary))] hover:bg-white/5"
              )}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
              {id === "schema" && (
                <span className="px-1.5 py-0.2 rounded-full bg-black/25 text-[10px] font-mono">
                  {cur.properties.length}
                </span>
              )}
              {id === "workflow" && (sm?.transitions.length || customEndpoints.length) ? (
                <span className="px-1.5 py-0.2 rounded-full bg-cyan-500/30 text-[10px] font-mono">
                  {(sm?.transitions.length ?? 0) + customEndpoints.length}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {/* ══════════════════════════════════════════════════════════════
          TAB 1: SCHEMA, RELATIONS & COMPOSITE INDEXES
         ══════════════════════════════════════════════════════════════ */}
      {showSection("schema") && (
        <div className="space-y-4">
          <PropertyBuilder
            key={cur.id}
            initialProperties={cur.properties}
            availableModules={availableModules}
            workspaceModules={workspaceModules}
            blueprintEntities={combinedBlueprintEntities}
            currentEntityName={cur.name}
            onAddInverseCollection={handleAddInverseCollection}
            contextMode="entity"
            onChange={(_s, raw) => setProps(idx, raw)}
          />

          {/* Composite Indexes & Multi-Column Unique Constraints Builder */}
          <div className="rounded-xl border border-[rgb(var(--border-subtle))] bg-black/15 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-[rgb(var(--text-primary))]">
                <KeyRound className="w-3.5 h-3.5 text-amber-400" />
                <span>Composite Indexes &amp; Multi-Column Unique Constraints</span>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-300 font-mono">
                  {compositeIndexes.length} defined
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  const defaultCols = cur.properties.slice(0, 2).map((p) => p.name).filter(Boolean);
                  const nextIx: CompositeIndexDef = {
                    id: newId("ix"),
                    name: `IX_${cur.name}_${defaultCols.join("_") || "Composite"}`,
                    columns: defaultCols,
                    isUnique: false,
                  };
                  patch(idx, { compositeIndexes: [...compositeIndexes, nextIx] });
                }}
                className="px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-[11px] font-medium text-amber-300 flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3 h-3" /> Add Composite Index
              </button>
            </div>

            {compositeIndexes.length === 0 ? (
              <p className="text-[11px] text-[rgb(var(--text-muted))]">
                Define multi-column EF Core indexes (e.g., <code className="font-mono">HasIndex(x =&gt; new &#123; x.TenantId, x.Code &#125;).IsUnique()</code>) for high-throughput queries.
              </p>
            ) : (
              <div className="space-y-2">
                {compositeIndexes.map((ix, ixPos) => (
                  <div
                    key={ix.id}
                    className="p-3.5 rounded-xl bg-[rgb(var(--surface-base))] border border-[rgb(var(--border-subtle))] space-y-3 text-xs"
                  >
                    {/* Top row: Name, UNIQUE toggle, Delete */}
                    <div className="flex items-center gap-2">
                      <div className="flex-1 min-w-[200px]">
                        <input
                          value={ix.name}
                          onChange={(e) => {
                            const next = compositeIndexes.map((item, k) =>
                              k === ixPos ? { ...item, name: e.target.value } : item
                            );
                            patch(idx, { compositeIndexes: next });
                          }}
                          placeholder="IX_Entity_Col1_Col2"
                          className="w-full px-2.5 py-1.5 rounded-lg bg-[rgb(var(--surface-elevated))] border border-[rgb(var(--border-subtle))] font-mono text-xs text-white"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const next = compositeIndexes.map((item, k) =>
                            k === ixPos ? { ...item, isUnique: !item.isUnique } : item
                          );
                          patch(idx, { compositeIndexes: next });
                        }}
                        className={cn(
                          "px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition shrink-0",
                          ix.isUnique
                            ? "bg-amber-500/20 text-amber-300 border-amber-500/40 shadow-sm"
                            : "border-[rgb(var(--border-subtle))] text-[rgb(var(--text-muted))] hover:text-white"
                        )}
                      >
                        {ix.isUnique ? "UNIQUE Constraint" : "Standard Index"}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          patch(idx, {
                            compositeIndexes: compositeIndexes.filter((_, k) => k !== ixPos),
                          })
                        }
                        className="p-1.5 text-[rgb(var(--text-muted))] hover:text-rose-400 hover:bg-rose-500/10 rounded-lg cursor-pointer transition shrink-0"
                        title="Delete Index"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {/* Column row: list of columns with order badge indicators (1st, 2nd, etc.) and toggle buttons */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] uppercase font-semibold text-[rgb(var(--text-muted))]">
                          Index Columns (Click in desired order)
                        </span>
                        {ix.columns.length > 0 && (
                          <span className="text-[10px] font-mono text-amber-400/90">
                            Order: {ix.columns.map((c, i) => `${i + 1}. ${c}`).join(" → ")}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {cur.properties.filter((p) => p.name.trim()).map((p) => {
                          const colIdx = ix.columns.indexOf(p.name);
                          const included = colIdx >= 0;
                          const ordinal = colIdx === 0 ? "1st" : colIdx === 1 ? "2nd" : colIdx === 2 ? "3rd" : `${colIdx + 1}th`;
                          return (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => {
                                const cols = included
                                  ? ix.columns.filter((c) => c !== p.name)
                                  : [...ix.columns, p.name];
                                const next = compositeIndexes.map((item, k) =>
                                  k === ixPos
                                    ? {
                                        ...item,
                                        columns: cols,
                                        name: `${item.isUnique ? "UQ" : "IX"}_${cur.name}_${cols.join("_") || "Idx"}`,
                                      }
                                    : item
                                );
                                patch(idx, { compositeIndexes: next });
                              }}
                              className={cn(
                                "px-2.5 py-1 rounded-md text-xs font-mono border cursor-pointer flex items-center gap-1.5 transition-all",
                                included
                                  ? "bg-amber-500/20 text-amber-200 border-amber-500/40 font-semibold shadow-sm"
                                  : "border-[rgb(var(--border-subtle))] text-[rgb(var(--text-muted))] hover:text-white"
                              )}
                            >
                              {included && (
                                <span className="px-1 py-0.2 rounded text-[9px] bg-amber-400 text-black font-bold font-sans">
                                  {ordinal}
                                </span>
                              )}
                              <span>{p.name}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* SQL Filter row: full-width input for filterSql with quick helper chips */}
                    <div className="space-y-1.5 pt-1 border-t border-[rgb(var(--border-subtle))]/50">
                      <div className="flex items-center justify-between">
                        <label className="text-[10px] uppercase font-semibold text-[rgb(var(--text-muted))]">
                          Optional SQL Filter (Filtered / Partial Index)
                        </label>
                        <div className="flex items-center gap-1 text-[10px]">
                          <span className="text-[rgb(var(--text-muted))]">Presets:</span>
                          {[
                            { label: "[IsDeleted] = 0", val: "[IsDeleted] = 0" },
                            { label: "[TenantId] IS NOT NULL", val: "[TenantId] IS NOT NULL" },
                            { label: "[Status] = 1", val: "[Status] = 1" },
                            { label: "[IsActive] = 1", val: "[IsActive] = 1" },
                          ].map((chip) => (
                            <button
                              key={chip.label}
                              type="button"
                              onClick={() => {
                                const next = compositeIndexes.map((item, k) =>
                                  k === ixPos ? { ...item, filterSql: chip.val } : item
                                );
                                patch(idx, { compositeIndexes: next });
                              }}
                              className="px-1.5 py-0.5 rounded bg-muted/60 hover:bg-muted text-[10px] font-mono text-cyan-300 border border-border cursor-pointer transition"
                            >
                              {chip.label}
                            </button>
                          ))}
                          {ix.filterSql && (
                            <button
                              type="button"
                              onClick={() => {
                                const next = compositeIndexes.map((item, k) =>
                                  k === ixPos ? { ...item, filterSql: undefined } : item
                                );
                                patch(idx, { compositeIndexes: next });
                              }}
                              className="px-1.5 py-0.5 rounded bg-rose-500/15 hover:bg-rose-500/25 text-[10px] text-rose-300 border border-rose-500/30 cursor-pointer transition"
                            >
                              Clear
                            </button>
                          )}
                        </div>
                      </div>
                      <input
                        value={ix.filterSql ?? ""}
                        onChange={(e) => {
                          const next = compositeIndexes.map((item, k) =>
                            k === ixPos ? { ...item, filterSql: e.target.value || undefined } : item
                          );
                          patch(idx, { compositeIndexes: next });
                        }}
                        placeholder='e.g. [IsDeleted] = 0 OR [Status] = 1'
                        className="w-full px-2.5 py-1.5 rounded-lg bg-[rgb(var(--surface-elevated))] border border-[rgb(var(--border-subtle))] font-mono text-xs text-white"
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════
          TAB 2: RELATIONS & ERD VISUALIZER
         ══════════════════════════════════════════════════════════════ */}
      {showSection("relations") && (
        <div className="space-y-4">
          <div className="rounded-xl border border-[rgb(var(--border-subtle))] bg-black/15 p-3.5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-[rgb(var(--text-primary))]">
                <Network className="w-4 h-4 text-blue-400" />
                <span>Interactive Crow's Foot Relations &amp; ERD Visualizer</span>
              </div>
              <span className="text-[10px] text-[rgb(var(--text-muted))]">
                Drag handles to link entities. Auto-layout with ELK layered algorithm.
              </span>
            </div>
            <div className="h-[550px] w-full">
              <RelationsCanvas
                blueprint={currentBlueprint}
                workspaceModules={workspaceModules}
                onUpdateBlueprint={(updatedBp) => {
                  onChange(entitiesFromBlueprint(updatedBp));
                  setStoreBlueprint(updatedBp);
                }}
                onSelectEntity={(name) => {
                  const targetIdx = entities.findIndex((e) => e.name === name);
                  if (targetIdx >= 0) setActiveIdx(targetIdx);
                }}
              />
            </div>
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════
          TAB 3: WORKFLOW STATE MACHINE & CUSTOM ACTION ENDPOINTS
         ══════════════════════════════════════════════════════════════ */}
      {showSection("workflow") && (
        <div className="space-y-4">
          {/* State machine */}
          <div className="rounded-xl border border-[rgb(var(--border-subtle))] bg-black/15 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-[rgb(var(--text-primary))]">
                <Workflow className="w-4 h-4 text-cyan-400" />
                <span>Declarative State Machine &amp; Domain Transition Guards</span>
              </div>
              {enumProps.length === 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    const statusProp = prop("Status", "enum", {
                      enumValues: ["Draft", "Submitted", "Approved", "Rejected"],
                      defaultValue: "Draft",
                      isIndexed: true,
                      uiWidget: "Badge",
                    });
                    const nextProps = [...cur.properties, statusProp];
                    patch(idx, {
                      properties: nextProps,
                      propsString: serializeProperties(nextProps),
                      stateMachine: {
                        field: "Status",
                        transitions: [
                          { action: "Submit", from: ["Draft"], to: "Submitted" },
                          { action: "Approve", from: ["Submitted"], to: "Approved" },
                          { action: "Reject", from: ["Submitted"], to: "Rejected" },
                        ],
                      },
                    });
                  }}
                  className="px-2.5 py-1 rounded-lg bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                >
                  <Sparkles className="w-3 h-3" /> + Add Status Enum &amp; Approval Workflow
                </button>
              ) : (
                <div className="flex items-center gap-2 flex-wrap">
                  <select
                    value={smProp?.name ?? ""}
                    onChange={(e) => setTransitions(e.target.value, sm?.transitions ?? [])}
                    className="px-2 py-1 rounded bg-[rgb(var(--surface-base))] border border-[rgb(var(--border-subtle))] text-xs font-mono"
                  >
                    {enumProps.map((p) => (
                      <option key={p.id} value={p.name}>
                        State field: {p.name}
                      </option>
                    ))}
                  </select>
                  {states.length >= 2 && (
                    <button
                      type="button"
                      onClick={() =>
                        setTransitions(
                          smProp!.name,
                          states.slice(0, -1).map((s, k) => ({
                            action: `AdvanceTo${states[k + 1]}`,
                            from: [s],
                            to: states[k + 1],
                          }))
                        )
                      }
                      className="px-2 py-1 rounded bg-violet-500/15 text-violet-300 border border-violet-500/30 text-[11px] flex items-center gap-1 cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3" /> Auto-Chain States
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      setTransitions(smProp!.name, [
                        ...(sm?.transitions ?? []),
                        {
                          action: `Action${(sm?.transitions.length ?? 0) + 1}`,
                          from: [states[0] ?? "Draft"],
                          to: states[1] ?? states[0] ?? "Active",
                        },
                      ])
                    }
                    className="px-2.5 py-1 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 text-[11px] flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> Add Transition
                  </button>
                </div>
              )}
            </div>

            {(sm?.transitions ?? []).map((t, ti) => (
              <div
                key={ti}
                className="p-3.5 rounded-xl bg-[rgb(var(--surface-base))] border border-[rgb(var(--border-subtle))] space-y-3"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="p-1.5 rounded-lg bg-cyan-500/20 text-cyan-300">
                      <Zap className="w-3.5 h-3.5" />
                    </span>
                    <input
                      value={t.action}
                      placeholder="Action (e.g. Submit, Approve, Reject)"
                      onChange={(e) => {
                        const next = [...(sm?.transitions ?? [])];
                        next[ti] = { ...t, action: e.target.value.trim() };
                        setTransitions(smProp!.name, next);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[rgb(var(--surface-elevated))] border border-[rgb(var(--border-subtle))] font-mono text-xs font-semibold text-white w-56"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setTransitions(
                        smProp!.name,
                        (sm?.transitions ?? []).filter((_, k) => k !== ti)
                      )
                    }
                    className="p-1.5 text-[rgb(var(--text-muted))] hover:text-rose-400 hover:bg-rose-500/10 rounded-lg cursor-pointer transition"
                    title="Delete Transition"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Visual Transition Flow Cards */}
                <div className="flex flex-wrap items-center gap-3 p-3 rounded-lg bg-black/20 border border-[rgb(var(--border-subtle))] text-xs">
                  <div className="space-y-1.5 flex-1 min-w-[200px]">
                    <span className="text-[10px] uppercase font-semibold text-[rgb(var(--text-muted))] block">
                      Allowed From States (Click to Toggle)
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {states.map((s) => {
                        const on = t.from.includes(s);
                        return (
                          <button
                            key={s}
                            type="button"
                            onClick={() => {
                              const from = on ? t.from.filter((x) => x !== s) : [...t.from, s];
                              const next = [...(sm?.transitions ?? [])];
                              next[ti] = { ...t, from };
                              setTransitions(smProp!.name, next);
                            }}
                            className={cn(
                              "px-2.5 py-1 rounded-md text-[11px] font-mono border cursor-pointer transition-all",
                              on
                                ? "bg-cyan-500/20 text-cyan-200 border-cyan-500/40 font-semibold shadow-sm"
                                : "border-[rgb(var(--border-subtle))] text-[rgb(var(--text-muted))] hover:text-white"
                            )}
                          >
                            {s}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 text-slate-500 shrink-0 px-2">
                    <span className="text-[10px] font-mono uppercase text-cyan-400 font-semibold">Triggers</span>
                    <ArrowRight className="w-4 h-4 text-cyan-400" />
                  </div>

                  <div className="space-y-1.5 shrink-0 min-w-[140px]">
                    <span className="text-[10px] uppercase font-semibold text-[rgb(var(--text-muted))] block">
                      Transition Target State
                    </span>
                    <select
                      value={t.to}
                      onChange={(e) => {
                        const next = [...(sm?.transitions ?? [])];
                        next[ti] = { ...t, to: e.target.value };
                        setTransitions(smProp!.name, next);
                      }}
                      className="w-full px-3 py-1.5 rounded-lg bg-[rgb(var(--surface-elevated))] border border-[rgb(var(--border-subtle))] font-mono text-xs text-white font-medium"
                    >
                      {states.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Custom Action Endpoints & CQRS Commands Builder */}
          <div className="rounded-xl border border-[rgb(var(--border-subtle))] bg-black/15 p-3.5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-[rgb(var(--text-primary))]">
                <Terminal className="w-4 h-4 text-violet-400" />
                <span>Custom Action Endpoints &amp; CQRS Commands</span>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-300 font-mono">
                  {customEndpoints.length} endpoints
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  const ep: CustomEndpointDef = {
                    id: newId("ep"),
                    name: `Process${cur.name}`,
                    httpMethod: "POST",
                    route: "{id}/process",
                    requestFields: "Notes:string,Reason:string",
                    summary: `Processes ${cur.name} workflow request`,
                    emitsEvent: `${cur.name}ProcessedEvent`,
                    permission: `${cur.name}s.Process`,
                    rateLimitPolicy: "per-user",
                  };
                  patch(idx, { customEndpoints: [...customEndpoints, ep] });
                }}
                className="px-2.5 py-1 rounded-lg bg-violet-500/15 hover:bg-violet-500/25 border border-violet-500/30 text-[11px] font-medium text-violet-300 flex items-center gap-1 cursor-pointer transition-colors"
              >
                <Plus className="w-3 h-3" /> Add Custom Endpoint
              </button>
            </div>

            {/* 1-Click Workflow Action Presets */}
            <div className="flex flex-wrap items-center gap-1.5 p-2 rounded-lg bg-[rgb(var(--surface-elevated))] border border-[rgb(var(--border-subtle))]">
              <span className="text-[10px] uppercase font-semibold text-[rgb(var(--text-muted))] mr-1">
                Presets:
              </span>
              <button
                type="button"
                onClick={() => {
                  const ep: CustomEndpointDef = {
                    id: newId("ep"),
                    name: `Approve${cur.name}`,
                    httpMethod: "POST",
                    route: "{id}/approve",
                    requestFields: "Reason:string?",
                    summary: `Approves ${cur.name} workflow request`,
                    emitsEvent: `${cur.name}ApprovedEvent`,
                    permission: `${cur.name}s.Approve`,
                    rateLimitPolicy: "per-user",
                  };
                  patch(idx, { customEndpoints: [...customEndpoints, ep] });
                }}
                className="px-2 py-0.5 rounded text-[11px] font-medium bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25 border border-emerald-500/30 transition cursor-pointer"
              >
                + Approve
              </button>
              <button
                type="button"
                onClick={() => {
                  const ep: CustomEndpointDef = {
                    id: newId("ep"),
                    name: `Reject${cur.name}`,
                    httpMethod: "POST",
                    route: "{id}/reject",
                    requestFields: "Reason:string",
                    summary: `Rejects ${cur.name} with reason`,
                    emitsEvent: `${cur.name}RejectedEvent`,
                    permission: `${cur.name}s.Reject`,
                    rateLimitPolicy: "per-user",
                  };
                  patch(idx, { customEndpoints: [...customEndpoints, ep] });
                }}
                className="px-2 py-0.5 rounded text-[11px] font-medium bg-rose-500/15 text-rose-300 hover:bg-rose-500/25 border border-rose-500/30 transition cursor-pointer"
              >
                + Reject
              </button>
              <button
                type="button"
                onClick={() => {
                  const ep: CustomEndpointDef = {
                    id: newId("ep"),
                    name: `Submit${cur.name}`,
                    httpMethod: "POST",
                    route: "{id}/submit",
                    requestFields: "Comments:string?",
                    summary: `Submits ${cur.name} for approval`,
                    emitsEvent: `${cur.name}SubmittedEvent`,
                    permission: `${cur.name}s.Submit`,
                    rateLimitPolicy: "per-user",
                  };
                  patch(idx, { customEndpoints: [...customEndpoints, ep] });
                }}
                className="px-2 py-0.5 rounded text-[11px] font-medium bg-blue-500/15 text-blue-300 hover:bg-blue-500/25 border border-blue-500/30 transition cursor-pointer"
              >
                + Submit
              </button>
              <button
                type="button"
                onClick={() => {
                  const ep: CustomEndpointDef = {
                    id: newId("ep"),
                    name: `Cancel${cur.name}`,
                    httpMethod: "POST",
                    route: "{id}/cancel",
                    requestFields: "CancellationReason:string",
                    summary: `Cancels active ${cur.name}`,
                    emitsEvent: `${cur.name}CancelledEvent`,
                    permission: `${cur.name}s.Cancel`,
                    rateLimitPolicy: "per-user",
                  };
                  patch(idx, { customEndpoints: [...customEndpoints, ep] });
                }}
                className="px-2 py-0.5 rounded text-[11px] font-medium bg-amber-500/15 text-amber-300 hover:bg-amber-500/25 border border-amber-500/30 transition cursor-pointer"
              >
                + Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const ep: CustomEndpointDef = {
                    id: newId("ep"),
                    name: `BulkImport${cur.name}s`,
                    httpMethod: "POST",
                    route: "bulk-import",
                    requestFields: "PayloadJson:string",
                    summary: `Bulk imports multiple ${cur.name} records`,
                    emitsEvent: `${cur.name}sBulkImportedEvent`,
                    permission: `${cur.name}s.Create`,
                    rateLimitPolicy: "strict-write",
                  };
                  patch(idx, { customEndpoints: [...customEndpoints, ep] });
                }}
                className="px-2 py-0.5 rounded text-[11px] font-medium bg-purple-500/15 text-purple-300 hover:bg-purple-500/25 border border-purple-500/30 transition cursor-pointer"
              >
                + Bulk Import
              </button>
              <button
                type="button"
                onClick={() => {
                  const ep: CustomEndpointDef = {
                    id: newId("ep"),
                    name: `Refund${cur.name}`,
                    httpMethod: "POST",
                    route: "{id}/refund",
                    requestFields: "Amount:decimal,Reason:string",
                    summary: `Refunds ${cur.name} amount`,
                    emitsEvent: `${cur.name}RefundedEvent`,
                    permission: `${cur.name}s.Refund`,
                    rateLimitPolicy: "strict-write",
                  };
                  patch(idx, { customEndpoints: [...customEndpoints, ep] });
                }}
                className="px-2 py-0.5 rounded text-[11px] font-medium bg-cyan-500/15 text-cyan-300 hover:bg-cyan-500/25 border border-cyan-500/30 transition cursor-pointer"
              >
                + Refund
              </button>
            </div>

            {customEndpoints.length === 0 ? (
              <p className="text-[11px] text-[rgb(var(--text-muted))]">
                Add custom REST + CQRS command/query endpoints beyond standard CRUD (e.g., <code className="font-mono">POST /api/v1/{cur.name.toLowerCase()}s/&#123;id&#125;/refund</code>, <code className="font-mono">POST /bulk-import</code>).
              </p>
            ) : (
              <div className="space-y-3">
                {customEndpoints.map((ep, epIdx) => (
                  <div
                    key={ep.id}
                    className="p-3.5 rounded-xl bg-[rgb(var(--surface-base))] border border-[rgb(var(--border-subtle))] space-y-3"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={ep.httpMethod}
                        onChange={(e) => {
                          const next = customEndpoints.map((item, k) =>
                            k === epIdx ? { ...item, httpMethod: e.target.value as CustomEndpointDef["httpMethod"] } : item
                          );
                          patch(idx, { customEndpoints: next });
                        }}
                        className={cn(
                          "px-2.5 py-1 rounded-md border font-mono text-xs font-bold uppercase",
                          HTTP_METHOD_STYLES[ep.httpMethod]?.bg ?? "bg-violet-500/15",
                          HTTP_METHOD_STYLES[ep.httpMethod]?.text ?? "text-violet-300",
                          HTTP_METHOD_STYLES[ep.httpMethod]?.border ?? "border-violet-500/40"
                        )}
                      >
                        <option value="GET" className="bg-slate-900 text-emerald-300">GET</option>
                        <option value="POST" className="bg-slate-900 text-violet-300">POST</option>
                        <option value="PUT" className="bg-slate-900 text-blue-300">PUT</option>
                        <option value="DELETE" className="bg-slate-900 text-rose-300">DELETE</option>
                        <option value="PATCH" className="bg-slate-900 text-amber-300">PATCH</option>
                      </select>

                      <div className="flex-1 min-w-[140px]">
                        <input
                          value={ep.name}
                          onChange={(e) => {
                            const next = customEndpoints.map((item, k) =>
                              k === epIdx ? { ...item, name: e.target.value } : item
                            );
                            patch(idx, { customEndpoints: next });
                          }}
                          placeholder="Command Name (e.g. RefundPayment)"
                          className="w-full px-2.5 py-1 rounded-lg bg-[rgb(var(--surface-elevated))] border border-[rgb(var(--border-subtle))] font-mono text-xs text-white"
                        />
                      </div>

                      <div className="flex-1 min-w-[160px]">
                        <input
                          value={ep.route}
                          onChange={(e) => {
                            const next = customEndpoints.map((item, k) =>
                              k === epIdx ? { ...item, route: e.target.value } : item
                            );
                            patch(idx, { customEndpoints: next });
                          }}
                          placeholder="Route (e.g. {id}/refund or bulk-import)"
                          className="w-full px-2.5 py-1 rounded-lg bg-[rgb(var(--surface-elevated))] border border-[rgb(var(--border-subtle))] font-mono text-xs text-slate-300"
                        />
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          patch(idx, {
                            customEndpoints: customEndpoints.filter((_, k) => k !== epIdx),
                          })
                        }
                        className="p-1.5 text-[rgb(var(--text-muted))] hover:text-rose-400 hover:bg-rose-500/10 rounded-lg cursor-pointer transition"
                        title="Delete Endpoint"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {/* Extended Endpoint Metadata Details */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 pt-2 border-t border-[rgb(var(--border-subtle))] text-[11px]">
                      <div>
                        <label className="text-[10px] text-[rgb(var(--text-muted))] uppercase font-semibold block mb-1">
                          Summary / Purpose
                        </label>
                        <input
                          value={ep.summary || ""}
                          onChange={(e) => {
                            const next = customEndpoints.map((item, k) =>
                              k === epIdx ? { ...item, summary: e.target.value } : item
                            );
                            patch(idx, { customEndpoints: next });
                          }}
                          placeholder="e.g. Refunds invoice total"
                          className="w-full px-2.5 py-1 rounded bg-[rgb(var(--surface-elevated))] border border-[rgb(var(--border-subtle))] text-xs text-slate-200"
                        />
                      </div>

                      <div>
                        <label className="text-[10px] text-[rgb(var(--text-muted))] uppercase font-semibold block mb-1">
                          Request DTO Fields
                        </label>
                        <input
                          value={ep.requestFields}
                          onChange={(e) => {
                            const next = customEndpoints.map((item, k) =>
                              k === epIdx ? { ...item, requestFields: e.target.value } : item
                            );
                            patch(idx, { customEndpoints: next });
                          }}
                          placeholder="Reason:string,Amount:decimal"
                          className="w-full px-2.5 py-1 rounded bg-[rgb(var(--surface-elevated))] border border-[rgb(var(--border-subtle))] font-mono text-xs text-slate-200"
                        />
                      </div>

                      <div>
                        <label className="text-[10px] text-[rgb(var(--text-muted))] uppercase font-semibold block mb-1">
                          Emits Domain Event
                        </label>
                        <input
                          value={ep.emitsEvent || ""}
                          onChange={(e) => {
                            const next = customEndpoints.map((item, k) =>
                              k === epIdx ? { ...item, emitsEvent: e.target.value } : item
                            );
                            patch(idx, { customEndpoints: next });
                          }}
                          placeholder="e.g. PaymentRefundedEvent"
                          className="w-full px-2.5 py-1 rounded bg-[rgb(var(--surface-elevated))] border border-[rgb(var(--border-subtle))] font-mono text-xs text-cyan-300"
                        />
                      </div>

                      <div>
                        <label className="text-[10px] text-[rgb(var(--text-muted))] uppercase font-semibold block mb-1">
                          Permission Policy
                        </label>
                        <input
                          value={ep.permission || ""}
                          onChange={(e) => {
                            const next = customEndpoints.map((item, k) =>
                              k === epIdx ? { ...item, permission: e.target.value } : item
                            );
                            patch(idx, { customEndpoints: next });
                          }}
                          placeholder="e.g. Invoices.Refund"
                          className="w-full px-2.5 py-1 rounded bg-[rgb(var(--surface-elevated))] border border-[rgb(var(--border-subtle))] font-mono text-xs text-amber-300"
                        />
                      </div>

                      <div>
                        <label className="text-[10px] text-[rgb(var(--text-muted))] uppercase font-semibold block mb-1">
                          Rate Limit Policy
                        </label>
                        <select
                          value={ep.rateLimitPolicy || "per-user"}
                          onChange={(e) => {
                            const next = customEndpoints.map((item, k) =>
                              k === epIdx ? { ...item, rateLimitPolicy: e.target.value as any } : item
                            );
                            patch(idx, { customEndpoints: next });
                          }}
                          className="w-full px-2.5 py-1 rounded bg-[rgb(var(--surface-elevated))] border border-[rgb(var(--border-subtle))] font-mono text-xs text-violet-300"
                        >
                          <option value="per-user">per-user (Default)</option>
                          <option value="strict-write">strict-write (30/m)</option>
                          <option value="public-read">public-read (300/m)</option>
                          <option value="global">global (1000/m)</option>
                          <option value="none">none (Unmetered)</option>
                        </select>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════
          TAB 3: SECURITY, RBAC MATRIX & DATA GOVERNANCE
         ══════════════════════════════════════════════════════════════ */}
      {showSection("security") && (
        <div className="space-y-4">
          {/* Enterprise Toggles (11 capabilities) */}
          <div className="rounded-xl border border-[rgb(var(--border-subtle))] bg-black/15 p-3.5 space-y-2.5">
            <div className="text-xs font-semibold text-[rgb(var(--text-primary))] flex items-center gap-2">
              <Shield className="w-4 h-4 text-emerald-400" />
              <span>Enterprise Architecture Capabilities</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {TOGGLES.map(({ key, label, hint, capabilityId }) => {
                const isBlockedForDataExchange =
                  key === "dataExchange" &&
                  (/^(tenant|tenants)$/i.test(cur.name) ||
                    /^tenants$/i.test(moduleName ?? "") ||
                    cur.enterprise.multiTenant === false);
                const on = !isBlockedForDataExchange && Boolean(cur.enterprise[key]);
                return (
                  <Capability key={key} id={capabilityId} mode="hide">
                    <button
                      type="button"
                      disabled={isBlockedForDataExchange}
                      title={
                        isBlockedForDataExchange
                          ? "Blocked on sovereign Tenant entity and non-tenant-scoped entities"
                          : hint
                      }
                      onClick={() => {
                        if (isBlockedForDataExchange) return;
                        patch(idx, {
                          enterprise: { ...cur.enterprise, [key]: !on },
                        });
                      }}
                      className={cn(
                        "px-2.5 py-2 rounded-lg text-[11px] font-medium border text-left transition-all flex flex-col justify-between gap-1 w-full",
                        isBlockedForDataExchange
                          ? "opacity-45 cursor-not-allowed text-[rgb(var(--text-muted))] border-[rgb(var(--border-subtle))]"
                          : on
                            ? "cursor-pointer bg-emerald-500/15 text-emerald-300 border-emerald-500/35"
                            : "cursor-pointer text-[rgb(var(--text-muted))] border-[rgb(var(--border-subtle))] hover:bg-[rgb(var(--surface-hover))]"
                      )}
                    >
                      <div className="flex items-center justify-between w-full">
                        <span className="font-semibold">{label}</span>
                        {on && <Check className="w-3 h-3 text-emerald-400 shrink-0" />}
                      </div>
                      <span className="text-[9px] opacity-75 line-clamp-1">
                        {isBlockedForDataExchange
                          ? "Blocked for Tenant / non-multi-tenant"
                          : hint}
                      </span>
                    </button>
                  </Capability>
                );
              })}
            </div>
          </div>

          {/* Row Ownership, Rate Limiting & Data Retention Policies */}
          <div className="rounded-xl border border-[rgb(var(--border-subtle))] bg-black/15 p-3.5 grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
            <div>
              <label className="text-[10px] uppercase tracking-wider font-semibold text-[rgb(var(--text-muted))] mb-1 block">
                Row-Level Ownership
              </label>
              <select
                value={sec.rowOwnership}
                onChange={(e) => updateSec({ rowOwnership: e.target.value as RowOwnershipPolicy })}
                className={INPUT}
              >
                <option value="TenantScoped">TenantScoped (All Tenant Users)</option>
                <option value="OwnerOnly">OwnerOnly (CreatedBy == CurrentUser)</option>
                <option value="DepartmentScoped">Department / OrgUnit Scoped</option>
                <option value="PublicRead">PublicRead + Authenticated Write</option>
              </select>
            </div>
            <div>
              <label className="text-[10px] uppercase tracking-wider font-semibold text-[rgb(var(--text-muted))] mb-1 block">
                Rate Limit Policy
              </label>
              <select
                value={sec.rateLimitPolicy}
                onChange={(e) => updateSec({ rateLimitPolicy: e.target.value as RateLimitPolicyName })}
                className={INPUT}
              >
                <option value="per-user">per-user (100 req / 1m)</option>
                <option value="strict-write">strict-write (20 req / 1m)</option>
                <option value="public-read">public-read (300 req / 1m)</option>
                <option value="global">global (1000 req / 1m)</option>
              </select>
            </div>
            <div>
              <label className="text-[10px] uppercase tracking-wider font-semibold text-[rgb(var(--text-muted))] mb-1 block">
                Soft-Delete Retention
              </label>
              <select
                value={sec.retentionDays}
                onChange={(e) => updateSec({ retentionDays: Number(e.target.value) })}
                className={INPUT}
              >
                <option value={30}>Purge after 30 days</option>
                <option value={90}>Purge after 90 days</option>
                <option value={365}>Purge after 365 days</option>
                <option value={0}>Retain Forever (Compliance)</option>
              </select>
            </div>
            <div className="flex flex-col justify-end">
              <button
                type="button"
                onClick={() => updateSec({ gdprAnonymizePii: !sec.gdprAnonymizePii })}
                className={cn(
                  "px-3 py-2 rounded-lg border text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer",
                  sec.gdprAnonymizePii
                    ? "bg-rose-500/15 text-rose-300 border-rose-500/35"
                    : "border-[rgb(var(--border-subtle))] text-[rgb(var(--text-muted))]"
                )}
              >
                <Lock className="w-3.5 h-3.5" />
                GDPR PII Erasure Hook
              </button>
            </div>
          </div>

          {/* Interactive RBAC Role Permission Matrix */}
          <div className="rounded-xl border border-[rgb(var(--border-subtle))] bg-black/15 p-3.5 space-y-2.5 overflow-x-auto">
            <div className="text-xs font-semibold text-[rgb(var(--text-primary))] flex items-center justify-between">
              <span>RBAC Default Role Permission Matrix (Seeded in PermissionSeeder.cs)</span>
              <span className="text-[10px] font-mono text-violet-300">
                {cur.name}.{`{Action}`}
              </span>
            </div>
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-[rgb(var(--border-subtle))] text-[10px] uppercase text-[rgb(var(--text-muted))]">
                  <th className="py-1.5 px-2 text-left">Role</th>
                  {allActionsForRbac.map((act) => (
                    <th key={act} className="py-1.5 px-2 text-center font-mono">
                      {act}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ROLES.map((role) => {
                  const granted = sec.rbacMatrix[role] ?? [];
                  return (
                    <tr key={role} className="border-b border-[rgb(var(--border-subtle))]/50">
                      <td className="py-1.5 px-2 font-mono font-medium text-[rgb(var(--text-secondary))]">
                        {role}
                      </td>
                      {allActionsForRbac.map((act) => {
                        const isGranted = granted.includes(act);
                        return (
                          <td key={act} className="py-1.5 px-2 text-center">
                            <button
                              type="button"
                              onClick={() => toggleRoleAction(role, act)}
                              className={cn(
                                "w-5 h-5 rounded inline-flex items-center justify-center border transition-all cursor-pointer",
                                isGranted
                                  ? "bg-violet-500 text-white border-violet-400"
                                  : "bg-[rgb(var(--surface-base))] border-[rgb(var(--border-subtle))] text-transparent hover:border-violet-500/40"
                              )}
                            >
                              <Check className="w-3 h-3" />
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════
          TAB 4: FRONTEND UI VIEWS, TABLE COLUMNS & FORM GRID DESIGNER
         ══════════════════════════════════════════════════════════════ */}
      {showSection("ui") && (
        <div className="space-y-4">
          <div className="rounded-xl border border-[rgb(var(--border-subtle))] bg-black/15 p-3.5 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[10px] uppercase tracking-wider font-semibold text-[rgb(var(--text-muted))] mb-1.5 block">
                  Frontend View Modes (Multi-Select)
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {(["Table", "Kanban", "CardGrid", "Calendar", "SplitPane"] as const).map((vm) => {
                    const on = uiCfg.viewModes.includes(vm);
                    return (
                      <button
                        key={vm}
                        type="button"
                        onClick={() => {
                          const next = on
                            ? uiCfg.viewModes.length > 1
                              ? uiCfg.viewModes.filter((v) => v !== vm)
                              : uiCfg.viewModes
                            : [...uiCfg.viewModes, vm];
                          updateUi({ viewModes: next });
                        }}
                        className={cn(
                          "px-2.5 py-1 rounded-lg text-[11px] font-medium border cursor-pointer transition-all",
                          on
                            ? "bg-violet-500/20 text-violet-300 border-violet-500/40"
                            : "text-[rgb(var(--text-muted))] border-[rgb(var(--border-subtle))]"
                        )}
                      >
                        {vm}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="text-[10px] uppercase tracking-wider font-semibold text-[rgb(var(--text-muted))] mb-1.5 block">
                  Create / Edit Form Surface
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {(["SlideOverDrawer", "ModalDialog", "FullPageWizard"] as const).map((fs) => (
                    <button
                      key={fs}
                      type="button"
                      onClick={() => updateUi({ formSurface: fs })}
                      className={cn(
                        "px-2.5 py-1 rounded-lg text-[11px] font-medium border cursor-pointer transition-all",
                        uiCfg.formSurface === fs
                          ? "bg-cyan-500/20 text-cyan-300 border-cyan-500/40"
                          : "text-[rgb(var(--text-muted))] border-[rgb(var(--border-subtle))]"
                      )}
                    >
                      {fs}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Bulk Toolbar & Export Capabilities */}
            <div className="pt-2 border-t border-[rgb(var(--border-subtle))] flex flex-wrap items-center gap-2">
              <span className="text-[10px] uppercase tracking-wider font-semibold text-[rgb(var(--text-muted))] mr-1">
                Table Toolbar &amp; Bulk Ops:
              </span>
              {(
                [
                  ["enableCsvExport", "CSV / Excel Export"],
                  ["enableCsvImport", "CSV Bulk Import Modal"],
                  ["enableBulkDelete", "Multi-Row Bulk Delete"],
                  ["enablePdfPrint", "PDF / Print Dossier"],
                ] as const
              ).map(([k, label]) => {
                const on = Boolean(uiCfg[k]);
                return (
                  <button
                    key={k}
                    type="button"
                    onClick={() => updateUi({ [k]: !on })}
                    className={cn(
                      "px-2.5 py-1 rounded-lg text-[11px] font-medium border cursor-pointer",
                      on
                        ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/35"
                        : "text-[rgb(var(--text-muted))] border-[rgb(var(--border-subtle))]"
                    )}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Visual Table Column & Form Grid Designer Matrix */}
          <div className="rounded-xl border border-[rgb(var(--border-subtle))] bg-black/15 p-3.5 space-y-2 overflow-x-auto">
            <div className="flex items-center gap-2 text-xs font-semibold text-[rgb(var(--text-primary))]">
              <Table2 className="w-4 h-4 text-violet-400" />
              <span>Visual Table Columns &amp; Form Grid Layout Matrix</span>
            </div>
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-[rgb(var(--border-subtle))] text-[10px] uppercase text-[rgb(var(--text-muted))]">
                  <th className="py-1.5 px-2 text-left">Field</th>
                  <th className="py-1.5 px-2 text-center">Table Col</th>
                  <th className="py-1.5 px-2 text-center">Pin Col</th>
                  <th className="py-1.5 px-2 text-center">Sortable</th>
                  <th className="py-1.5 px-2 text-center">Form Input</th>
                  <th className="py-1.5 px-2 text-center">Grid Span</th>
                  <th className="py-1.5 px-2 text-left">UI Component (@core/ui/*)</th>
                </tr>
              </thead>
              <tbody>
                {cur.properties.map((p, pi) => (
                  <tr key={p.id} className="border-b border-[rgb(var(--border-subtle))]/50">
                    <td className="py-1.5 px-2 font-mono font-semibold text-[rgb(var(--text-primary))]">
                      {p.name}
                    </td>
                    <td className="py-1.5 px-2 text-center">
                      <input
                        type="checkbox"
                        checked={p.showInList !== false}
                        onChange={(e) => {
                          const next = [...cur.properties];
                          next[pi] = { ...p, showInList: e.target.checked };
                          setProps(idx, next);
                        }}
                        className="accent-violet-500 cursor-pointer"
                      />
                    </td>
                    <td className="py-1.5 px-2 text-center">
                      <select
                        value={p.pinColumn ?? "none"}
                        onChange={(e) => {
                          const next = [...cur.properties];
                          next[pi] = { ...p, pinColumn: e.target.value as "none" | "left" | "right" };
                          setProps(idx, next);
                        }}
                        className="px-1.5 py-0.5 rounded bg-[rgb(var(--surface-base))] border border-[rgb(var(--border-subtle))] text-[10px]"
                      >
                        <option value="none">—</option>
                        <option value="left">Pin Left</option>
                        <option value="right">Pin Right</option>
                      </select>
                    </td>
                    <td className="py-1.5 px-2 text-center">
                      <input
                        type="checkbox"
                        checked={p.isSortable !== false}
                        onChange={(e) => {
                          const next = [...cur.properties];
                          next[pi] = { ...p, isSortable: e.target.checked };
                          setProps(idx, next);
                        }}
                        className="accent-violet-500 cursor-pointer"
                      />
                    </td>
                    <td className="py-1.5 px-2 text-center">
                      <input
                        type="checkbox"
                        checked={p.showInForm !== false}
                        onChange={(e) => {
                          const next = [...cur.properties];
                          next[pi] = { ...p, showInForm: e.target.checked };
                          setProps(idx, next);
                        }}
                        className="accent-violet-500 cursor-pointer"
                      />
                    </td>
                    <td className="py-1.5 px-2 text-center">
                      <button
                        type="button"
                        onClick={() => {
                          const next = [...cur.properties];
                          next[pi] = { ...p, formColSpan: p.formColSpan === 2 ? 1 : 2 };
                          setProps(idx, next);
                        }}
                        className={cn(
                          "px-2 py-0.5 rounded text-[10px] font-mono border cursor-pointer",
                          p.formColSpan === 2
                            ? "bg-violet-500/20 text-violet-300 border-violet-500/40"
                            : "border-[rgb(var(--border-subtle))] text-[rgb(var(--text-muted))]"
                        )}
                      >
                        {p.formColSpan === 2 ? "2/2 Full" : "1/2 Half"}
                      </button>
                    </td>
                    <td className="py-1.5 px-2">
                      <select
                        value={p.uiWidget ?? "auto"}
                        onChange={(e) => {
                          const next = [...cur.properties];
                          next[pi] = { ...p, uiWidget: e.target.value as UiWidgetType };
                          setProps(idx, next);
                        }}
                        className="w-full px-2 py-1 rounded bg-[rgb(var(--surface-base))] border border-[rgb(var(--border-subtle))] text-[11px]"
                      >
                        <option value="auto">Auto</option>
                        <option value="Input">Input</option>
                        <option value="Textarea">Textarea</option>
                        <option value="RichText">RichText</option>
                        <option value="CurrencyInput">CurrencyInput</option>
                        <option value="Select">Select</option>
                        <option value="Combobox">Searchable Combobox</option>
                        <option value="Switch">Switch</option>
                        <option value="DatePicker">DatePicker</option>
                        <option value="Badge">Badge</option>
                        <option value="FileUpload">FileUpload</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════
          TAB 5: BILINGUAL LOCALES (EN/AR), SEEDERS & TEST SUITES
         ══════════════════════════════════════════════════════════════ */}
      {showSection("locales") && (
        <div className="space-y-4">
          {/* Bilingual EN / AR RTL Dictionary Editor */}
          <div className="rounded-xl border border-[rgb(var(--border-subtle))] bg-black/15 p-3.5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-[rgb(var(--text-primary))]">
                <Languages className="w-4 h-4 text-emerald-400" />
                <span>Bilingual Sub-Module Locales (English LTR + Arabic RTL Parity)</span>
              </div>
              <span className="text-[10px] font-mono text-emerald-300">
                Auto-verified by scripe validate-locales
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="text-[10px] text-[rgb(var(--text-muted))] mb-1 block">
                  Entity Display Title (English)
                </label>
                <input
                  value={uiCfg.titleEn ?? cur.name}
                  onChange={(e) => updateUi({ titleEn: e.target.value })}
                  className={INPUT}
                />
              </div>
              <div>
                <label className="text-[10px] text-[rgb(var(--text-muted))] mb-1 block">
                  Entity Display Title (Arabic — العربية)
                </label>
                <input
                  dir="rtl"
                  value={uiCfg.titleAr ?? inferArabicLabel(cur.name)}
                  onChange={(e) => updateUi({ titleAr: e.target.value })}
                  className={INPUT}
                />
              </div>
            </div>

            <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
              {cur.properties.map((p, pi) => (
                <div key={p.id} className="grid grid-cols-12 gap-2 items-center text-xs">
                  <span className="col-span-3 font-mono text-[11px] text-[rgb(var(--text-muted))] truncate">
                    {p.name}
                  </span>
                  <input
                    value={p.labelEn ?? p.name.replace(/([a-z])([A-Z])/g, "$1 $2")}
                    onChange={(e) => {
                      const next = [...cur.properties];
                      next[pi] = { ...p, labelEn: e.target.value };
                      setProps(idx, next);
                    }}
                    placeholder="English Label"
                    className="col-span-4 px-2.5 py-1 rounded bg-[rgb(var(--surface-base))] border border-[rgb(var(--border-subtle))] text-xs"
                  />
                  <input
                    dir="rtl"
                    value={p.labelAr ?? inferArabicLabel(p.name)}
                    onChange={(e) => {
                      const next = [...cur.properties];
                      next[pi] = { ...p, labelAr: e.target.value };
                      setProps(idx, next);
                    }}
                    placeholder="التسمية بالعربية"
                    className="col-span-5 px-2.5 py-1 rounded bg-[rgb(var(--surface-base))] border border-[rgb(var(--border-subtle))] text-xs"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Seeder & Automated Test Generation */}
          <div className="rounded-xl border border-[rgb(var(--border-subtle))] bg-black/15 p-3.5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-[rgb(var(--text-primary))]">
                <FlaskConical className="w-4 h-4 text-amber-400" />
                <span>Database Seeder &amp; Automated Verification Suite</span>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <span className="text-[11px] text-[rgb(var(--text-muted))]">Dev Seed Rows:</span>
                <select
                  value={uiCfg.seedRowCount}
                  onChange={(e) => updateUi({ seedRowCount: Number(e.target.value) })}
                  className="px-2 py-1 rounded bg-[rgb(var(--surface-base))] border border-[rgb(var(--border-subtle))] text-xs font-mono"
                >
                  <option value={0}>0 (No Seeder)</option>
                  <option value={5}>5 Sample Rows</option>
                  <option value={10}>10 Sample Rows</option>
                  <option value={25}>25 Sample Rows</option>
                  <option value={50}>50 Sample Rows</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(
                [
                  ["generateUnitTests", "xUnit Domain & Handler Tests"],
                  ["generateIntegrationTests", "WebApplicationFactory API Tests"],
                  ["generateE2eSpec", "Playwright E2E CRUD Spec"],
                  ["generateStorybook", "Storybook CSF3 Stories"],
                ] as const
              ).map(([k, label]) => {
                const on = Boolean(uiCfg[k]);
                return (
                  <button
                    key={k}
                    type="button"
                    onClick={() => updateUi({ [k]: !on })}
                    className={cn(
                      "px-2.5 py-2 rounded-lg text-[11px] font-medium border text-left cursor-pointer transition-all",
                      on
                        ? "bg-amber-500/15 text-amber-300 border-amber-500/35"
                        : "text-[rgb(var(--text-muted))] border-[rgb(var(--border-subtle))]"
                    )}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
