"use client";

import React from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Trash2, AlertCircle } from "lucide-react";
import type { RelationSpec, RelationKind, DeleteBehavior } from "@scripe/codegen";

export interface RelationPopoverProps {
  relation: RelationSpec | null;
  isOpen: boolean;
  onClose: () => void;
  onUpdate: (updated: RelationSpec) => void;
  onDelete: (relationId: string) => void;
  onNormalizeManyToMany?: (source: string, target: string, name?: string) => void;
}

export function RelationPopover({
  relation,
  isOpen,
  onClose,
  onUpdate,
  onDelete,
  onNormalizeManyToMany,
}: RelationPopoverProps) {
  if (!relation) return null;

  const isCrossModule = Boolean(relation.target.module);

  const handleKindChange = (newKind: RelationKind) => {
    if (newKind === "ManyToMany" && onNormalizeManyToMany) {
      // Prompt user or automatically normalize into join entity
      onNormalizeManyToMany(relation.sourceEntity ?? "", relation.target.entity, relation.name);
      onClose();
      return;
    }
    onUpdate({
      ...relation,
      kind: newKind,
    });
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open: boolean) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base font-semibold">
            Relation: {relation.name} → {relation.target.entity}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-2 text-sm">
          {/* Cross module alert */}
          {isCrossModule && (
            <div className="p-2.5 rounded-md bg-amber-950/40 border border-amber-600/40 text-amber-200 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" />
              <span>
                Cross-module relation references {relation.target.module}.{relation.target.entity}.
                Physical foreign keys and cascade deletes are forbidden by SCRIPE architecture; references will be stored as logical Guid only.
              </span>
            </div>
          )}

          {/* Relation name */}
          <div>
            <label className="text-xs font-medium text-muted-foreground block mb-1">
              Relation Name
            </label>
            <input
              type="text"
              value={relation.name}
              onChange={(e) => onUpdate({ ...relation, name: e.target.value })}
              className="w-full px-3 py-1.5 rounded-md border border-input bg-background text-sm font-mono focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>

          {/* Cardinality */}
          <div>
            <label className="text-xs font-medium text-muted-foreground block mb-1">
              Cardinality
            </label>
            <select
              value={relation.kind}
              onChange={(e) => handleKindChange(e.target.value as RelationKind)}
              className="w-full px-3 py-1.5 rounded-md border border-input bg-background text-sm focus:outline-none focus:ring-1 focus:ring-primary"
            >
              <option value="ManyToOne">Many-to-One (N : 1)</option>
              <option value="OneToMany">One-to-Many (1 : N)</option>
              <option value="OneToOne">One-to-One (1 : 1)</option>
              <option value="ManyToMany">Many-to-Many (Auto-join entity)</option>
            </select>
          </div>

          {/* Required / Nullable */}
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium">Required Relationship</span>
            <input
              type="checkbox"
              checked={relation.required ?? true}
              onChange={(e) => onUpdate({ ...relation, required: e.target.checked })}
              className="w-4 h-4 rounded border-input"
            />
          </div>

          {/* On Delete */}
          <div>
            <label className="text-xs font-medium text-muted-foreground block mb-1">
              On Delete Behavior
            </label>
            <select
              value={relation.onDelete ?? "Restrict"}
              disabled={isCrossModule}
              onChange={(e) => onUpdate({ ...relation, onDelete: e.target.value as DeleteBehavior })}
              className="w-full px-3 py-1.5 rounded-md border border-input bg-background text-sm focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-50"
            >
              <option value="Restrict">Restrict (Default)</option>
              <option value="Cascade">Cascade Delete</option>
              <option value="SetNull">Set Null</option>
            </select>
          </div>

          {/* Navigation Property */}
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium">Generate Navigation Property</span>
            <input
              type="checkbox"
              disabled={isCrossModule}
              checked={!isCrossModule && Boolean(relation.navigationProperty)}
              onChange={(e) => onUpdate({ ...relation, navigationProperty: e.target.checked ? relation.name : undefined })}
              className="w-4 h-4 rounded border-input disabled:opacity-50"
            />
          </div>

          {/* Inverse Collection */}
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium">Generate Inverse Collection</span>
            <input
              type="checkbox"
              disabled={isCrossModule || relation.kind === "OneToOne"}
              checked={!isCrossModule && Boolean(relation.inverseCollection)}
              onChange={(e) => onUpdate({ ...relation, inverseCollection: e.target.checked ? `${relation.sourceEntity || "Items"}` : undefined })}
              className="w-4 h-4 rounded border-input disabled:opacity-50"
            />
          </div>
        </div>

        <DialogFooter className="flex items-center justify-between pt-2">
          <button
            type="button"
            onClick={() => onDelete(relation.name)}
            className="px-3 py-1.5 text-xs text-red-400 hover:text-red-300 flex items-center gap-1.5 rounded hover:bg-red-950/30"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Delete Relation
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 text-xs bg-primary text-primary-foreground rounded hover:bg-primary/90"
          >
            Done
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
