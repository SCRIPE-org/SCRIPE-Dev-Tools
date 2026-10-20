"use client";

import { useState, useEffect, useId } from "react";
import {
  Plus,
  Trash2,
  AlertCircle,
  Sliders,
  Check,
  ChevronDown,
  ChevronUp,
  ShieldCheck,
  Tag,
  Link,
  Sparkles,
} from "lucide-react";
import { cn } from "@/lib/utils";

export type PropertyType =
  | "string"
  | "int"
  | "decimal"
  | "bool"
  | "datetime"
  | "guid"
  | "enum"
  | "FK";

export interface PropertyItem {
  id: string;
  name: string;
  type: PropertyType;
  isRequired: boolean;
  maxLength?: number;
  minLength?: number;
  minValue?: number;
  maxValue?: number;
  defaultValue?: string;
  enumValues?: string[];
  fkEntity?: string;
  isExpanded?: boolean;
}

interface PropertyBuilderProps {
  value?: string;
  onChange: (propertiesString: string, ast: PropertyItem[]) => void;
  availableModules?: string[];
}

const INHERITED_BASE_PROPERTIES = [
  { name: "Id", type: "Guid", description: "Primary Key (Auto-generated UUID)" },
  { name: "CreatedAt", type: "DateTime", description: "UTC Creation Timestamp" },
  { name: "CreatedBy", type: "string?", description: "Actor Identifier" },
  { name: "UpdatedAt", type: "DateTime?", description: "UTC Update Timestamp" },
  { name: "UpdatedBy", type: "string?", description: "Actor Identifier" },
  { name: "DeletedAt", type: "DateTime?", description: "Soft-delete UTC Timestamp" },
  { name: "DeletedBy", type: "string?", description: "Soft-delete Actor" },
  { name: "IsDeleted", type: "bool", description: "Soft-delete active flag" },
  { name: "RowVersion", type: "byte[]", description: "Optimistic Concurrency Token" },
];

export function PropertyBuilder({ onChange, availableModules = [] }: PropertyBuilderProps) {
  const [properties, setProperties] = useState<PropertyItem[]>([
    {
      id: "prop-1",
      name: "Title",
      type: "string",
      isRequired: true,
      maxLength: 200,
    },
    {
      id: "prop-2",
      name: "Amount",
      type: "decimal",
      isRequired: true,
      minValue: 0,
    },
    {
      id: "prop-3",
      name: "Status",
      type: "enum",
      isRequired: true,
      enumValues: ["Draft", "Pending", "Active", "Cancelled"],
      defaultValue: "Draft",
    },
  ]);

  const [showBaseProps, setShowBaseProps] = useState(false);
  const [newEnumInputs, setNewEnumInputs] = useState<Record<string, string>>({});

  // Serialize properties to SCRIPE CLI shorthand string format
  const serializeProperties = (items: PropertyItem[]): string => {
    return items
      .filter((p) => p.name.trim().length > 0)
      .map((p) => {
        const name = p.name.trim();
        const parts: string[] = [name];

        if (p.type === "enum") {
          const vals = (p.enumValues || []).filter((v) => v.trim().length > 0).join("|");
          parts.push(`enum(${vals || "Default"})`);
        } else if (p.type === "FK") {
          parts.push(`guid:FK${p.fkEntity?.trim() || "Entity"}`);
        } else {
          parts.push(p.type);
        }

        if (p.isRequired) {
          parts.push("required");
        }

        if (p.type === "string" && p.maxLength && p.maxLength > 0) {
          parts.push(`max(${p.maxLength})`);
        }
        if (p.type === "string" && p.minLength && p.minLength > 0) {
          parts.push(`min(${p.minLength})`);
        }
        if ((p.type === "decimal" || p.type === "int") && p.minValue !== undefined) {
          parts.push(`min(${p.minValue})`);
        }
        if ((p.type === "decimal" || p.type === "int") && p.maxValue !== undefined) {
          parts.push(`max(${p.maxValue})`);
        }
        if (p.defaultValue && p.defaultValue.trim().length > 0) {
          parts.push(`default(${p.defaultValue.trim()})`);
        }

        return parts.join(":");
      })
      .join(",");
  };

  useEffect(() => {
    const serialized = serializeProperties(properties);
    onChange(serialized, properties);
  }, [properties]);

  const addProperty = (preset?: Partial<PropertyItem>) => {
    const id = `prop-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    const newProp: PropertyItem = {
      id,
      name: preset?.name || "",
      type: preset?.type || "string",
      isRequired: preset?.isRequired ?? true,
      maxLength: preset?.type === "string" ? 200 : undefined,
      minValue: preset?.type === "decimal" ? 0 : undefined,
      enumValues: preset?.enumValues,
      fkEntity: preset?.fkEntity,
      defaultValue: preset?.defaultValue,
      isExpanded: true,
    };
    setProperties((prev) => [...prev, newProp]);
  };

  const removeProperty = (id: string) => {
    setProperties((prev) => prev.filter((p) => p.id !== id));
  };

  const updateProperty = (id: string, updates: Partial<PropertyItem>) => {
    setProperties((prev) =>
      prev.map((p) => (p.id === id ? { ...p, ...updates } : p))
    );
  };

  const toggleExpand = (id: string) => {
    setProperties((prev) =>
      prev.map((p) => (p.id === id ? { ...p, isExpanded: !p.isExpanded } : p))
    );
  };

  const addEnumValue = (propId: string) => {
    const val = (newEnumInputs[propId] || "").trim();
    if (!val) return;
    setProperties((prev) =>
      prev.map((p) => {
        if (p.id !== propId) return p;
        const current = p.enumValues || [];
        if (current.includes(val)) return p;
        return { ...p, enumValues: [...current, val] };
      })
    );
    setNewEnumInputs((prev) => ({ ...prev, [propId]: "" }));
  };

  const removeEnumValue = (propId: string, valToRemove: string) => {
    setProperties((prev) =>
      prev.map((p) => {
        if (p.id !== propId) return p;
        return {
          ...p,
          enumValues: (p.enumValues || []).filter((v) => v !== valToRemove),
        };
      })
    );
  };

  const isCollisionWithBase = (name: string): boolean => {
    const lower = name.trim().toLowerCase();
    return INHERITED_BASE_PROPERTIES.some((b) => b.name.toLowerCase() === lower);
  };

  return (
    <div className="space-y-4">
      {/* ── Base Properties Banner ─────────────────────────────────── */}
      <div className="rounded-xl border border-blue-500/20 bg-blue-500/5 overflow-hidden transition-all">
        <button
          type="button"
          onClick={() => setShowBaseProps(!showBaseProps)}
          className="w-full px-4 py-2.5 flex items-center justify-between text-left cursor-pointer hover:bg-blue-500/10 transition-colors"
        >
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-blue-400" />
            <span className="text-xs font-semibold text-blue-300">
              Inherited Base Properties ({INHERITED_BASE_PROPERTIES.length} fields)
            </span>
            <span className="text-[10px] text-blue-400/80 bg-blue-500/20 px-2 py-0.5 rounded-full">
              AggregateRoot&lt;Guid&gt; &amp; AuditableEntity
            </span>
          </div>
          <div className="flex items-center gap-1 text-[11px] text-blue-400">
            <span>{showBaseProps ? "Hide" : "Show fields"}</span>
            {showBaseProps ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </div>
        </button>

        {showBaseProps && (
          <div className="p-3 pt-0 grid grid-cols-2 sm:grid-cols-3 gap-2 border-t border-blue-500/10 bg-black/20">
            {INHERITED_BASE_PROPERTIES.map((prop) => (
              <div
                key={prop.name}
                className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[rgb(var(--surface-base))] border border-blue-500/15 text-[11px]"
              >
                <span className="font-mono font-medium text-blue-200">{prop.name}</span>
                <span className="text-[10px] text-[rgb(var(--text-muted))] font-mono">{prop.type}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ── Quick Add Presets Bar ──────────────────────────────────── */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs text-[rgb(var(--text-muted))]">
        <span className="flex items-center gap-1 text-[11px] font-medium text-[rgb(var(--text-secondary))] shrink-0">
          <Sparkles className="w-3 h-3 text-amber-400" /> Presets:
        </span>
        <button
          type="button"
          onClick={() => addProperty({ name: "Description", type: "string", isRequired: false, maxLength: 1000 })}
          className="px-2.5 py-1 rounded-md bg-[rgb(var(--surface-base))] hover:bg-[rgb(var(--surface-hover))] border border-[rgb(var(--border-subtle))] text-[11px] font-medium text-[rgb(var(--text-secondary))] shrink-0 cursor-pointer transition-colors"
        >
          + Description
        </button>
        <button
          type="button"
          onClick={() => addProperty({ name: "Price", type: "decimal", isRequired: true, minValue: 0 })}
          className="px-2.5 py-1 rounded-md bg-[rgb(var(--surface-base))] hover:bg-[rgb(var(--surface-hover))] border border-[rgb(var(--border-subtle))] text-[11px] font-medium text-[rgb(var(--text-secondary))] shrink-0 cursor-pointer transition-colors"
        >
          + Price (decimal)
        </button>
        <button
          type="button"
          onClick={() =>
            addProperty({
              name: "Status",
              type: "enum",
              isRequired: true,
              enumValues: ["Draft", "Active", "Archived"],
              defaultValue: "Draft",
            })
          }
          className="px-2.5 py-1 rounded-md bg-[rgb(var(--surface-base))] hover:bg-[rgb(var(--surface-hover))] border border-[rgb(var(--border-subtle))] text-[11px] font-medium text-[rgb(var(--text-secondary))] shrink-0 cursor-pointer transition-colors"
        >
          + Status Enum
        </button>
        <button
          type="button"
          onClick={() => addProperty({ name: "CategoryId", type: "FK", isRequired: true, fkEntity: "Category" })}
          className="px-2.5 py-1 rounded-md bg-[rgb(var(--surface-base))] hover:bg-[rgb(var(--surface-hover))] border border-[rgb(var(--border-subtle))] text-[11px] font-medium text-[rgb(var(--text-secondary))] shrink-0 cursor-pointer transition-colors"
        >
          + Foreign Key
        </button>
      </div>

      {/* ── Property Rows Table ─────────────────────────────────────── */}
      <div className="space-y-2">
        {properties.map((prop, index) => {
          const hasCollision = isCollisionWithBase(prop.name);

          return (
            <div
              key={prop.id}
              className={cn(
                "rounded-xl border transition-all bg-[rgb(var(--surface-base))]",
                hasCollision
                  ? "border-red-500/50 ring-1 ring-red-500/30"
                  : "border-[rgb(var(--border-subtle))] hover:border-[rgb(var(--border-strong))]"
              )}
            >
              {/* Primary Row Header */}
              <div className="p-3 flex items-center gap-3">
                <span className="text-[11px] font-mono text-[rgb(var(--text-muted))] w-5 text-center">
                  #{index + 1}
                </span>

                {/* Property Name Input */}
                <div className="flex-1 min-w-[140px]">
                  <input
                    type="text"
                    value={prop.name}
                    onChange={(e) => updateProperty(prop.id, { name: e.target.value })}
                    placeholder="PropertyName (e.g. Title)"
                    className={cn(
                      "w-full px-2.5 py-1.5 rounded-lg bg-[rgb(var(--surface-elevated))] border text-xs font-mono font-medium outline-none transition-colors",
                      hasCollision
                        ? "border-red-500 text-red-300"
                        : "border-[rgb(var(--border-subtle))] text-[rgb(var(--text-primary))] focus:border-violet-500"
                    )}
                  />
                </div>

                {/* Type Selector */}
                <select
                  value={prop.type}
                  onChange={(e) => updateProperty(prop.id, { type: e.target.value as PropertyType })}
                  className="px-2.5 py-1.5 rounded-lg bg-[rgb(var(--surface-elevated))] border border-[rgb(var(--border-subtle))] text-xs text-[rgb(var(--text-primary))] outline-none focus:border-violet-500 cursor-pointer"
                >
                  <option value="string">string</option>
                  <option value="int">int</option>
                  <option value="decimal">decimal</option>
                  <option value="bool">bool</option>
                  <option value="datetime">datetime (UTC)</option>
                  <option value="guid">guid</option>
                  <option value="enum">enum</option>
                  <option value="FK">FK (Foreign Key)</option>
                </select>

                {/* Required Toggle */}
                <label className="flex items-center gap-1.5 text-xs text-[rgb(var(--text-secondary))] select-none cursor-pointer">
                  <input
                    type="checkbox"
                    checked={prop.isRequired}
                    onChange={(e) => updateProperty(prop.id, { isRequired: e.target.checked })}
                    className="w-3.5 h-3.5 rounded border-[rgb(var(--border-subtle))] accent-violet-500 cursor-pointer"
                  />
                  <span>Required</span>
                </label>

                {/* Quick Constraints Toggle Button */}
                <button
                  type="button"
                  onClick={() => toggleExpand(prop.id)}
                  title="Configure constraints & options"
                  className={cn(
                    "p-1.5 rounded-lg border text-xs cursor-pointer transition-colors flex items-center gap-1",
                    prop.isExpanded
                      ? "bg-violet-500/20 border-violet-500/40 text-violet-300"
                      : "bg-[rgb(var(--surface-elevated))] border-[rgb(var(--border-subtle))] text-[rgb(var(--text-muted))] hover:text-[rgb(var(--text-secondary))]"
                  )}
                >
                  <Sliders className="w-3.5 h-3.5" />
                  <span className="text-[10px] hidden sm:inline">Options</span>
                </button>

                {/* Delete Button */}
                <button
                  type="button"
                  onClick={() => removeProperty(prop.id)}
                  title="Remove property"
                  className="p-1.5 rounded-lg hover:bg-red-500/10 text-[rgb(var(--text-muted))] hover:text-red-400 cursor-pointer transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Collision Error Alert */}
              {hasCollision && (
                <div className="px-3 pb-2 flex items-center gap-1.5 text-[11px] text-red-400">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    &quot;{prop.name}&quot; is already inherited from AuditableEntity and will collide. Please rename it.
                  </span>
                </div>
              )}

              {/* ── Expanded Configuration Drawer ─────────────────── */}
              {prop.isExpanded && (
                <div className="px-4 py-3 border-t border-[rgb(var(--border-subtle))] bg-black/10 space-y-3">
                  {/* Enum Value Chips Editor */}
                  {prop.type === "enum" && (
                    <div className="space-y-1.5">
                      <label className="text-[11px] font-medium text-[rgb(var(--text-secondary))] flex items-center gap-1">
                        <Tag className="w-3 h-3 text-purple-400" /> Enum Values (C# Enum &amp; TypeScript Union):
                      </label>
                      <div className="flex flex-wrap gap-1.5 items-center">
                        {(prop.enumValues || []).map((val) => (
                          <span
                            key={val}
                            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-purple-500/15 border border-purple-500/30 text-purple-300 text-xs font-mono"
                          >
                            {val}
                            <button
                              type="button"
                              onClick={() => removeEnumValue(prop.id, val)}
                              className="text-purple-400/60 hover:text-purple-300 cursor-pointer ml-1"
                            >
                              &times;
                            </button>
                          </span>
                        ))}
                        <div className="flex items-center gap-1">
                          <input
                            type="text"
                            placeholder="Add choice..."
                            value={newEnumInputs[prop.id] || ""}
                            onChange={(e) =>
                              setNewEnumInputs((prev) => ({ ...prev, [prop.id]: e.target.value }))
                            }
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                addEnumValue(prop.id);
                              }
                            }}
                            className="px-2 py-0.5 rounded bg-[rgb(var(--surface-base))] border border-[rgb(var(--border-subtle))] text-xs font-mono text-[rgb(var(--text-primary))] outline-none w-28 focus:border-purple-500"
                          />
                          <button
                            type="button"
                            onClick={() => addEnumValue(prop.id)}
                            className="px-2 py-0.5 rounded bg-purple-500 text-white text-[11px] hover:bg-purple-600 transition-colors cursor-pointer"
                          >
                            Add
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Foreign Key Entity Config */}
                  {prop.type === "FK" && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="text-[11px] font-medium text-[rgb(var(--text-secondary))] flex items-center gap-1 mb-1">
                          <Link className="w-3 h-3 text-cyan-400" /> Target Foreign Entity Name:
                        </label>
                        <input
                          type="text"
                          value={prop.fkEntity || ""}
                          onChange={(e) => updateProperty(prop.id, { fkEntity: e.target.value })}
                          placeholder="e.g. Client, Venue, User"
                          className="w-full px-2.5 py-1.5 rounded bg-[rgb(var(--surface-base))] border border-[rgb(var(--border-subtle))] text-xs font-mono text-[rgb(var(--text-primary))] outline-none focus:border-cyan-500"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-medium text-[rgb(var(--text-secondary))] mb-1 block">
                          Relationship Boundary:
                        </label>
                        <div className="flex items-center gap-2 mt-1">
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-cyan-500/10 border border-cyan-500/20 text-cyan-400">
                            Logical ID Reference (Zero Physical Cross-Module FK)
                          </span>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* String Constraints */}
                  {prop.type === "string" && (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="text-[11px] text-[rgb(var(--text-muted))] mb-1 block">Max Length</label>
                        <input
                          type="number"
                          value={prop.maxLength ?? 200}
                          onChange={(e) =>
                            updateProperty(prop.id, {
                              maxLength: e.target.value ? parseInt(e.target.value, 10) : undefined,
                            })
                          }
                          className="w-full px-2.5 py-1 rounded bg-[rgb(var(--surface-base))] border border-[rgb(var(--border-subtle))] text-xs text-[rgb(var(--text-primary))] outline-none focus:border-violet-500"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] text-[rgb(var(--text-muted))] mb-1 block">Min Length</label>
                        <input
                          type="number"
                          value={prop.minLength ?? ""}
                          placeholder="0"
                          onChange={(e) =>
                            updateProperty(prop.id, {
                              minLength: e.target.value ? parseInt(e.target.value, 10) : undefined,
                            })
                          }
                          className="w-full px-2.5 py-1 rounded bg-[rgb(var(--surface-base))] border border-[rgb(var(--border-subtle))] text-xs text-[rgb(var(--text-primary))] outline-none focus:border-violet-500"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] text-[rgb(var(--text-muted))] mb-1 block">Default Value</label>
                        <input
                          type="text"
                          value={prop.defaultValue ?? ""}
                          placeholder='e.g. "Standard"'
                          onChange={(e) => updateProperty(prop.id, { defaultValue: e.target.value })}
                          className="w-full px-2.5 py-1 rounded bg-[rgb(var(--surface-base))] border border-[rgb(var(--border-subtle))] text-xs text-[rgb(var(--text-primary))] outline-none focus:border-violet-500"
                        />
                      </div>
                    </div>
                  )}

                  {/* Numeric Constraints */}
                  {(prop.type === "decimal" || prop.type === "int") && (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="text-[11px] text-[rgb(var(--text-muted))] mb-1 block">Min Value</label>
                        <input
                          type="number"
                          value={prop.minValue ?? ""}
                          placeholder="0"
                          onChange={(e) =>
                            updateProperty(prop.id, {
                              minValue: e.target.value ? parseFloat(e.target.value) : undefined,
                            })
                          }
                          className="w-full px-2.5 py-1 rounded bg-[rgb(var(--surface-base))] border border-[rgb(var(--border-subtle))] text-xs text-[rgb(var(--text-primary))] outline-none focus:border-violet-500"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] text-[rgb(var(--text-muted))] mb-1 block">Max Value</label>
                        <input
                          type="number"
                          value={prop.maxValue ?? ""}
                          placeholder="None"
                          onChange={(e) =>
                            updateProperty(prop.id, {
                              maxValue: e.target.value ? parseFloat(e.target.value) : undefined,
                            })
                          }
                          className="w-full px-2.5 py-1 rounded bg-[rgb(var(--surface-base))] border border-[rgb(var(--border-subtle))] text-xs text-[rgb(var(--text-primary))] outline-none focus:border-violet-500"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] text-[rgb(var(--text-muted))] mb-1 block">Precision (EF Core)</label>
                        <div className="text-xs font-mono text-[rgb(var(--text-secondary))] pt-1">
                          {prop.type === "decimal" ? "HasPrecision(18, 2)" : "int32 standard"}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* ── Add Property Button ─────────────────────────────────────── */}
      <button
        type="button"
        onClick={() => addProperty()}
        className="w-full py-2.5 rounded-xl border border-dashed border-[rgb(var(--border-subtle))] hover:border-violet-500/50 hover:bg-violet-500/5 text-xs font-medium text-[rgb(var(--text-secondary))] hover:text-violet-400 flex items-center justify-center gap-2 cursor-pointer transition-all"
      >
        <Plus className="w-4 h-4" /> Add Custom Property
      </button>

      {/* ── Generated CLI Props Preview ─────────────────────────────── */}
      <div className="p-2.5 rounded-lg bg-black/25 border border-[rgb(var(--border-subtle))]">
        <div className="flex items-center justify-between text-[10px] text-[rgb(var(--text-muted))] mb-1">
          <span className="font-mono">CLI Property String Representation:</span>
          <span>{properties.filter((p) => p.name.trim()).length} defined</span>
        </div>
        <code className="text-xs font-mono text-amber-300/90 break-all select-all">
          {serializeProperties(properties) || "(no properties defined)"}
        </code>
      </div>
    </div>
  );
}
