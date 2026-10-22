"use client";

import React from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Trash2, ArrowRight, Link2, Check, ShieldAlert } from "lucide-react";
import type { RelationSpec, RelationKind, DeleteBehavior } from "@scripe/codegen";
import { cn } from "@/lib/utils";

export interface RelationPopoverProps {
  relation: RelationSpec | null;
  isOpen: boolean;
  onClose: () => void;
  onUpdate: (updated: RelationSpec) => void;
  onDelete: (relationId: string) => void;
  onNormalizeManyToMany?: (source: string, target: string, name?: string) => void;
  currentModule?: string;
}

const CARDINALITY_OPTIONS: {
  kind: RelationKind;
  label: string;
  badge: string;
  description: string;
}[] = [
  {
    kind: "ManyToOne",
    label: "Many-to-One",
    badge: "N : 1",
    description: "Foreign key column on source pointing to target entity",
  },
  {
    kind: "OneToMany",
    label: "One-to-Many",
    badge: "1 : N",
    description: "Collection of related entities with target back-reference",
  },
  {
    kind: "OneToOne",
    label: "One-to-One",
    badge: "1 : 1",
    description: "Unique foreign key ensuring strict 1:1 pairing",
  },
  {
    kind: "ManyToMany",
    label: "Many-to-Many",
    badge: "M : N",
    description: "Normalizes into an explicit join table with composite key",
  },
];

export function RelationPopover({
  relation,
  isOpen,
  onClose,
  onUpdate,
  onDelete,
  onNormalizeManyToMany,
  currentModule,
}: RelationPopoverProps) {
  if (!relation) return null;

  const isCrossModule = Boolean(
    relation.target.module &&
    currentModule &&
    relation.target.module.toLowerCase() !== currentModule.toLowerCase()
  );

  const handleKindChange = (newKind: RelationKind) => {
    if (newKind === "ManyToMany" && onNormalizeManyToMany) {
      onNormalizeManyToMany(relation.sourceEntity ?? "", relation.target.entity, relation.name);
      onClose();
      return;
    }
    onUpdate({
      ...relation,
      kind: newKind,
    });
  };

  const navProp = relation.navigationProperty !== undefined
    ? relation.navigationProperty
    : relation.name;
  const hasNavProp = !isCrossModule && relation.navigationProperty !== undefined;

  const inverseProp = relation.inverseCollection !== undefined
    ? relation.inverseCollection
    : (relation.inverse || `${relation.sourceEntity || "Items"}`);
  const hasInverseProp = !isCrossModule && (relation.inverseCollection !== undefined || Boolean(relation.inverse));

  return (
    <Dialog open={isOpen} onOpenChange={(open: boolean) => !open && onClose()}>
      <DialogContent className="max-w-lg bg-slate-900 border-slate-700 text-slate-100 shadow-2xl p-6">
        <DialogHeader className="pb-2 border-b border-slate-800">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-violet-500/20 text-violet-300">
              <Link2 className="w-4 h-4" />
            </div>
            <div>
              <DialogTitle className="text-base font-semibold text-white flex items-center gap-2">
                <span>{relation.sourceEntity || "Entity"}</span>
                <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                <span className="text-violet-300">
                  {isCrossModule ? `${relation.target.module}.${relation.target.entity}` : relation.target.entity}
                </span>
              </DialogTitle>
              <p className="text-xs text-slate-400 mt-0.5">
                Configure relation cardinality, foreign key mappings, and cascading rules.
              </p>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-4 py-2 text-sm">
          {/* Cross module alert banner */}
          {isCrossModule ? (
            <div className="p-3 rounded-lg bg-amber-950/40 border border-amber-500/40 text-amber-200 text-xs flex items-start gap-2.5">
              <ShieldAlert className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" />
              <div className="space-y-1">
                <span className="font-semibold block text-amber-300">Cross-Module Boundary Enforced</span>
                <span className="leading-relaxed block text-amber-200/90">
                  Target entity belongs to module <code className="px-1 py-0.5 rounded bg-black/40 font-mono text-[11px] text-amber-300">{relation.target.module}</code>.
                  Physical foreign keys, navigation properties, and cascade deletes are strictly forbidden by SCRIPE architecture. Stored as a logical <code className="font-mono text-[11px]">Guid</code> reference.
                </span>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-emerald-950/30 border border-emerald-600/30 text-emerald-300 text-xs">
              <div className="flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-emerald-400" />
                <span>Intra-Module Entity Relationship (Physical EF Core FK &amp; Navigations Active)</span>
              </div>
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-300">
                {currentModule || "Intra"}
              </span>
            </div>
          )}

          {/* Relation name & FK column */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-slate-300 block mb-1">
                Relation Name
              </label>
              <input
                type="text"
                value={relation.name}
                onChange={(e) => onUpdate({ ...relation, name: e.target.value })}
                className="w-full px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-950 text-sm font-mono text-white focus:outline-none focus:ring-1 focus:ring-violet-500"
                placeholder="e.g. Category"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-300 block mb-1">
                Foreign Key Column
              </label>
              <div className="relative">
                <input
                  type="text"
                  value={relation.name ? (relation.name.endsWith("Id") ? relation.name : `${relation.name}Id`) : ""}
                  onChange={(e) => {
                    const val = e.target.value.trim();
                    const cleanName = val.endsWith("Id") && val.length > 2 ? val.slice(0, -2) : val;
                    onUpdate({ ...relation, name: cleanName || val });
                  }}
                  className="w-full pl-3 pr-12 py-1.5 rounded-lg border border-slate-700 bg-slate-950 text-sm font-mono text-violet-300 focus:outline-none focus:ring-1 focus:ring-violet-500"
                  placeholder="e.g. CategoryId"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-slate-500 font-mono">
                  Guid
                </span>
              </div>
            </div>
          </div>

          {/* Cardinality Selector */}
          <div>
            <label className="text-xs font-medium text-slate-300 block mb-1.5">
              Cardinality
            </label>
            <div className="grid grid-cols-2 gap-2">
              {CARDINALITY_OPTIONS.map((opt) => {
                const isSelected = relation.kind === opt.kind;
                return (
                  <button
                    key={opt.kind}
                    type="button"
                    onClick={() => handleKindChange(opt.kind)}
                    className={cn(
                      "text-left p-2.5 rounded-lg border transition-all cursor-pointer relative",
                      isSelected
                        ? "bg-violet-500/20 border-violet-500 text-white shadow-sm ring-1 ring-violet-500/50"
                        : "bg-slate-950/50 border-slate-800 hover:border-slate-700 text-slate-300"
                    )}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-semibold text-xs text-white">{opt.label}</span>
                      <span className={cn(
                        "text-[10px] font-mono px-1.5 py-0.5 rounded font-bold",
                        isSelected ? "bg-violet-500 text-white" : "bg-slate-800 text-slate-400"
                      )}>
                        {opt.badge}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 leading-tight">
                      {opt.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Required / Nullable */}
          <div className="flex items-center justify-between p-2.5 rounded-lg bg-slate-950/50 border border-slate-800">
            <div>
              <span className="text-xs font-medium text-white block">Required Relationship</span>
              <span className="text-[11px] text-slate-400">
                {relation.required ?? true ? "Foreign Key cannot be null (Non-nullable Guid)" : "Optional reference (Nullable Guid?)"}
              </span>
            </div>
            <input
              type="checkbox"
              checked={relation.required ?? true}
              onChange={(e) => onUpdate({ ...relation, required: e.target.checked })}
              className="w-4 h-4 rounded border-slate-700 bg-slate-900 text-violet-600 focus:ring-violet-500 cursor-pointer"
            />
          </div>

          {/* On Delete Behavior */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-medium text-slate-300">
                On Delete Behavior
              </label>
              {isCrossModule && (
                <span className="text-[10px] text-amber-400">Disabled for cross-module</span>
              )}
            </div>
            <select
              value={relation.onDelete ?? "Restrict"}
              disabled={isCrossModule}
              onChange={(e) => onUpdate({ ...relation, onDelete: e.target.value as DeleteBehavior })}
              className="w-full px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-950 text-sm text-white focus:outline-none focus:ring-1 focus:ring-violet-500 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <option value="Restrict">Restrict (Default — Prevents accidental cascade delete)</option>
              <option value="Cascade">Cascade (Deletes child records when parent is deleted)</option>
              <option value="SetNull">Set Null (Clears foreign key to null when parent is deleted)</option>
            </select>
          </div>

          {/* Navigation Properties */}
          <div className="space-y-2 pt-1 border-t border-slate-800">
            {/* Direct Navigation Property */}
            <div className="p-2.5 rounded-lg bg-slate-950/50 border border-slate-800 space-y-2">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-xs font-medium text-white block">Direct Navigation Property</span>
                  <span className="text-[11px] text-slate-400">
                    Generates <code className="font-mono text-violet-300">virtual {relation.target.entity} {navProp}</code>
                  </span>
                </div>
                <input
                  type="checkbox"
                  disabled={isCrossModule}
                  checked={hasNavProp}
                  onChange={(e) =>
                    onUpdate({
                      ...relation,
                      navigationProperty: e.target.checked ? relation.name : undefined,
                    })
                  }
                  className="w-4 h-4 rounded border-slate-700 bg-slate-900 text-violet-600 focus:ring-violet-500 disabled:opacity-50 cursor-pointer"
                />
              </div>
              {hasNavProp && (
                <div className="pt-1.5 flex items-center gap-2">
                  <span className="text-[11px] text-slate-400 shrink-0">Property Name:</span>
                  <input
                    type="text"
                    value={relation.navigationProperty || relation.name}
                    onChange={(e) => onUpdate({ ...relation, navigationProperty: e.target.value })}
                    className="flex-1 px-2.5 py-1 rounded border border-slate-700 bg-slate-900 font-mono text-xs text-white focus:outline-none focus:ring-1 focus:ring-violet-500"
                    placeholder="e.g. Category"
                  />
                </div>
              )}
            </div>

            {/* Inverse Collection */}
            <div className="p-2.5 rounded-lg bg-slate-950/50 border border-slate-800 space-y-2">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-xs font-medium text-white block">Inverse Collection on Target</span>
                  <span className="text-[11px] text-slate-400">
                    Generates <code className="font-mono text-violet-300">ICollection&lt;{relation.sourceEntity || "Entity"}&gt; {inverseProp}</code>
                  </span>
                </div>
                <input
                  type="checkbox"
                  disabled={isCrossModule || relation.kind === "OneToOne"}
                  checked={hasInverseProp}
                  onChange={(e) =>
                    onUpdate({
                      ...relation,
                      inverseCollection: e.target.checked ? `${relation.sourceEntity || "Items"}` : undefined,
                      inverse: e.target.checked ? `${relation.sourceEntity || "Items"}` : undefined,
                    })
                  }
                  className="w-4 h-4 rounded border-slate-700 bg-slate-900 text-violet-600 focus:ring-violet-500 disabled:opacity-50 cursor-pointer"
                />
              </div>
              {hasInverseProp && (
                <div className="pt-1.5 flex items-center gap-2">
                  <span className="text-[11px] text-slate-400 shrink-0">Collection Name:</span>
                  <input
                    type="text"
                    value={relation.inverseCollection || relation.inverse || ""}
                    onChange={(e) =>
                      onUpdate({
                        ...relation,
                        inverseCollection: e.target.value,
                        inverse: e.target.value,
                      })
                    }
                    className="flex-1 px-2.5 py-1 rounded border border-slate-700 bg-slate-900 font-mono text-xs text-white focus:outline-none focus:ring-1 focus:ring-violet-500"
                    placeholder="e.g. Products"
                  />
                </div>
              )}
            </div>
          </div>
        </div>

        <DialogFooter className="flex items-center justify-between pt-3 border-t border-slate-800">
          <button
            type="button"
            onClick={() => onDelete(relation.name)}
            className="px-3 py-1.5 text-xs text-rose-400 hover:text-rose-300 flex items-center gap-1.5 rounded-lg hover:bg-rose-950/40 border border-rose-500/20 transition cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Delete Relation
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-medium bg-violet-600 hover:bg-violet-500 text-white rounded-lg transition shadow-md cursor-pointer"
          >
            Done
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
