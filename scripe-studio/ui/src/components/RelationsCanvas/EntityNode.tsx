"use client";

import React, { memo } from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import { Box, Key, Link2, ExternalLink } from "lucide-react";
import type { EntitySpec } from "@scripe/codegen";

export interface EntityNodeData extends Record<string, unknown> {
  entity: EntitySpec;
  moduleName?: string;
  isExternal?: boolean;
  externalModule?: string;
  selected?: boolean;
  onSelectEntity?: (name: string) => void;
}

export const EntityNode = memo(function EntityNode({ data, selected }: NodeProps) {
  const nodeData = data as unknown as EntityNodeData;
  const entity = nodeData.entity;
  const isExternal = Boolean(nodeData.isExternal);
  const isJoin = entity.kind === "join";
  const isAggregate = entity.paradigm !== "anemic" && !isJoin && !isExternal;

  return (
    <div
      onClick={() => nodeData.onSelectEntity?.(entity.name)}
      className={`min-w-[220px] rounded-lg border shadow-md bg-card transition-all text-card-foreground select-none ${
        isExternal
          ? "border-dashed border-amber-600/70 bg-amber-950/20"
          : selected
          ? "border-blue-500 ring-2 ring-blue-500/20 shadow-blue-500/10"
          : "border-border hover:border-slate-500"
      }`}
    >
      {/* Top multi-point handles */}
      <Handle
        type="target"
        position={Position.Top}
        id="top-left-target"
        isConnectable={true}
        style={{ left: "20%" }}
        className="w-2.5 h-2.5 !bg-blue-400 border-2 !border-slate-900 rounded-full hover:!bg-blue-300 hover:scale-125 transition-all shadow-sm cursor-crosshair"
      />
      <Handle
        type="source"
        position={Position.Top}
        id="top-left-source"
        isConnectable={true}
        style={{ left: "28%" }}
        className="w-2.5 h-2.5 !bg-violet-500 border-2 !border-slate-900 rounded-full hover:!bg-violet-400 hover:scale-125 transition-all shadow-sm cursor-crosshair"
      />
      <Handle
        type="target"
        position={Position.Top}
        id="top-target"
        isConnectable={true}
        style={{ left: "46%" }}
        className="w-3 h-3 !bg-blue-400 border-2 !border-slate-900 rounded-full hover:!bg-blue-300 hover:scale-125 transition-all shadow-sm cursor-crosshair"
      />
      <Handle
        type="source"
        position={Position.Top}
        id="top-source"
        isConnectable={true}
        style={{ left: "54%" }}
        className="w-3 h-3 !bg-violet-500 border-2 !border-slate-900 rounded-full hover:!bg-violet-400 hover:scale-125 transition-all shadow-sm cursor-crosshair"
      />
      <Handle
        type="target"
        position={Position.Top}
        id="top-right-target"
        isConnectable={true}
        style={{ left: "72%" }}
        className="w-2.5 h-2.5 !bg-blue-400 border-2 !border-slate-900 rounded-full hover:!bg-blue-300 hover:scale-125 transition-all shadow-sm cursor-crosshair"
      />
      <Handle
        type="source"
        position={Position.Top}
        id="top-right-source"
        isConnectable={true}
        style={{ left: "80%" }}
        className="w-2.5 h-2.5 !bg-violet-500 border-2 !border-slate-900 rounded-full hover:!bg-violet-400 hover:scale-125 transition-all shadow-sm cursor-crosshair"
      />

      {/* Right multi-point handles */}
      <Handle
        type="source"
        position={Position.Right}
        id="right-top-source"
        isConnectable={true}
        style={{ top: "20%" }}
        className="w-2.5 h-2.5 !bg-violet-500 border-2 !border-slate-900 rounded-full hover:!bg-violet-400 hover:scale-125 transition-all shadow-sm cursor-crosshair"
      />
      <Handle
        type="target"
        position={Position.Right}
        id="right-top-target"
        isConnectable={true}
        style={{ top: "28%" }}
        className="w-2.5 h-2.5 !bg-blue-400 border-2 !border-slate-900 rounded-full hover:!bg-blue-300 hover:scale-125 transition-all shadow-sm cursor-crosshair"
      />
      <Handle
        type="source"
        position={Position.Right}
        id="right-source"
        isConnectable={true}
        style={{ top: "46%" }}
        className="w-3 h-3 !bg-violet-500 border-2 !border-slate-900 rounded-full hover:!bg-violet-400 hover:scale-125 transition-all shadow-sm cursor-crosshair"
      />
      <Handle
        type="target"
        position={Position.Right}
        id="right-target"
        isConnectable={true}
        style={{ top: "54%" }}
        className="w-3 h-3 !bg-blue-400 border-2 !border-slate-900 rounded-full hover:!bg-blue-300 hover:scale-125 transition-all shadow-sm cursor-crosshair"
      />
      <Handle
        type="source"
        position={Position.Right}
        id="right-bottom-source"
        isConnectable={true}
        style={{ top: "72%" }}
        className="w-2.5 h-2.5 !bg-violet-500 border-2 !border-slate-900 rounded-full hover:!bg-violet-400 hover:scale-125 transition-all shadow-sm cursor-crosshair"
      />
      <Handle
        type="target"
        position={Position.Right}
        id="right-bottom-target"
        isConnectable={true}
        style={{ top: "80%" }}
        className="w-2.5 h-2.5 !bg-blue-400 border-2 !border-slate-900 rounded-full hover:!bg-blue-300 hover:scale-125 transition-all shadow-sm cursor-crosshair"
      />

      {/* Bottom multi-point handles */}
      <Handle
        type="source"
        position={Position.Bottom}
        id="bottom-left-source"
        isConnectable={true}
        style={{ left: "20%" }}
        className="w-2.5 h-2.5 !bg-violet-500 border-2 !border-slate-900 rounded-full hover:!bg-violet-400 hover:scale-125 transition-all shadow-sm cursor-crosshair"
      />
      <Handle
        type="target"
        position={Position.Bottom}
        id="bottom-left-target"
        isConnectable={true}
        style={{ left: "28%" }}
        className="w-2.5 h-2.5 !bg-blue-400 border-2 !border-slate-900 rounded-full hover:!bg-blue-300 hover:scale-125 transition-all shadow-sm cursor-crosshair"
      />
      <Handle
        type="source"
        position={Position.Bottom}
        id="bottom-source"
        isConnectable={true}
        style={{ left: "46%" }}
        className="w-3 h-3 !bg-violet-500 border-2 !border-slate-900 rounded-full hover:!bg-violet-400 hover:scale-125 transition-all shadow-sm cursor-crosshair"
      />
      <Handle
        type="target"
        position={Position.Bottom}
        id="bottom-target"
        isConnectable={true}
        style={{ left: "54%" }}
        className="w-3 h-3 !bg-blue-400 border-2 !border-slate-900 rounded-full hover:!bg-blue-300 hover:scale-125 transition-all shadow-sm cursor-crosshair"
      />
      <Handle
        type="source"
        position={Position.Bottom}
        id="bottom-right-source"
        isConnectable={true}
        style={{ left: "72%" }}
        className="w-2.5 h-2.5 !bg-violet-500 border-2 !border-slate-900 rounded-full hover:!bg-violet-400 hover:scale-125 transition-all shadow-sm cursor-crosshair"
      />
      <Handle
        type="target"
        position={Position.Bottom}
        id="bottom-right-target"
        isConnectable={true}
        style={{ left: "80%" }}
        className="w-2.5 h-2.5 !bg-blue-400 border-2 !border-slate-900 rounded-full hover:!bg-blue-300 hover:scale-125 transition-all shadow-sm cursor-crosshair"
      />

      {/* Left multi-point handles */}
      <Handle
        type="target"
        position={Position.Left}
        id="left-top-target"
        isConnectable={true}
        style={{ top: "20%" }}
        className="w-2.5 h-2.5 !bg-blue-400 border-2 !border-slate-900 rounded-full hover:!bg-blue-300 hover:scale-125 transition-all shadow-sm cursor-crosshair"
      />
      <Handle
        type="source"
        position={Position.Left}
        id="left-top-source"
        isConnectable={true}
        style={{ top: "28%" }}
        className="w-2.5 h-2.5 !bg-violet-500 border-2 !border-slate-900 rounded-full hover:!bg-violet-400 hover:scale-125 transition-all shadow-sm cursor-crosshair"
      />
      <Handle
        type="target"
        position={Position.Left}
        id="left-target"
        isConnectable={true}
        style={{ top: "46%" }}
        className="w-3 h-3 !bg-blue-400 border-2 !border-slate-900 rounded-full hover:!bg-blue-300 hover:scale-125 transition-all shadow-sm cursor-crosshair"
      />
      <Handle
        type="source"
        position={Position.Left}
        id="left-source"
        isConnectable={true}
        style={{ top: "54%" }}
        className="w-3 h-3 !bg-violet-500 border-2 !border-slate-900 rounded-full hover:!bg-violet-400 hover:scale-125 transition-all shadow-sm cursor-crosshair"
      />
      <Handle
        type="target"
        position={Position.Left}
        id="left-bottom-target"
        isConnectable={true}
        style={{ top: "72%" }}
        className="w-2.5 h-2.5 !bg-blue-400 border-2 !border-slate-900 rounded-full hover:!bg-blue-300 hover:scale-125 transition-all shadow-sm cursor-crosshair"
      />
      <Handle
        type="source"
        position={Position.Left}
        id="left-bottom-source"
        isConnectable={true}
        style={{ top: "80%" }}
        className="w-2.5 h-2.5 !bg-violet-500 border-2 !border-slate-900 rounded-full hover:!bg-violet-400 hover:scale-125 transition-all shadow-sm cursor-crosshair"
      />

      {/* Header */}
      <div
        className={`px-3 py-2 border-b flex items-center justify-between gap-2 rounded-t-lg ${
          isExternal
            ? "bg-amber-900/30 border-amber-800/40"
            : isJoin
            ? "bg-purple-950/40 border-purple-800/40"
            : "bg-muted/50 border-border"
        }`}
      >
        <div className="flex items-center gap-1.5 overflow-hidden">
          {isExternal ? (
            <ExternalLink className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          ) : (
            <Box className="w-3.5 h-3.5 text-primary shrink-0" />
          )}
          <span className="font-semibold text-xs tracking-tight truncate">{entity.name}</span>
        </div>
        <span
          className={`text-[9px] px-1.5 py-0.5 rounded font-mono uppercase tracking-wider shrink-0 ${
            isExternal
              ? "bg-amber-500/20 text-amber-300 border border-amber-500/30"
              : isJoin
              ? "bg-purple-500/20 text-purple-300 border border-purple-500/30"
              : isAggregate
              ? "bg-blue-500/20 text-blue-300 border border-blue-500/30"
              : "bg-muted text-muted-foreground"
          }`}
        >
          {isExternal
            ? `Ext · ${nodeData.externalModule ?? "Module"}`
            : isJoin
            ? "Join"
            : isAggregate
            ? "Aggregate"
            : "Entity"}
        </span>
      </div>

      {/* Fields */}
      <div className="p-2 space-y-1 text-[11px] font-mono">
        {/* PK row with individual property handles */}
        <div className="relative group/row flex items-center justify-between text-amber-400/90 py-0.5 px-1 rounded hover:bg-muted/30">
          <Handle
            type="target"
            position={Position.Left}
            id="prop-Id-left"
            isConnectable={true}
            className="!w-2 !h-2 !bg-blue-400 !border !border-slate-900 rounded-full !-left-2 opacity-40 group-hover/row:opacity-100 hover:!scale-150 transition-all cursor-crosshair"
          />
          <div className="flex items-center gap-1">
            <Key className="w-3 h-3 text-amber-400 shrink-0" />
            <span className="font-semibold">Id</span>
          </div>
          <span className="text-[10px] text-muted-foreground">guid (PK)</span>
          <Handle
            type="source"
            position={Position.Right}
            id="prop-Id-right"
            isConnectable={true}
            className="!w-2 !h-2 !bg-violet-500 !border !border-slate-900 rounded-full !-right-2 opacity-40 group-hover/row:opacity-100 hover:!scale-150 transition-all cursor-crosshair"
          />
        </div>

        {/* Regular properties with individual property handles */}
        {entity.properties.map((prop) => (
          <div key={prop.name} className="relative group/row flex items-center justify-between text-foreground/80 py-0.5 px-1 rounded hover:bg-muted/30">
            <Handle
              type="target"
              position={Position.Left}
              id={`prop-${prop.name}-left`}
              isConnectable={true}
              className="!w-2 !h-2 !bg-blue-400 !border !border-slate-900 rounded-full !-left-2 opacity-40 group-hover/row:opacity-100 hover:!scale-150 transition-all cursor-crosshair"
            />
            <div className="flex items-center gap-1 truncate">
              <span className="w-3 shrink-0" />
              <span className="truncate">{prop.name}</span>
              {prop.required && <span className="text-red-400 font-bold text-[10px]">*</span>}
            </div>
            <div className="flex items-center gap-1 text-[10px] text-muted-foreground shrink-0">
              {prop.unique && <span className="text-emerald-400 font-sans text-[9px] uppercase">UK</span>}
              <span>{prop.type}</span>
            </div>
            <Handle
              type="source"
              position={Position.Right}
              id={`prop-${prop.name}-right`}
              isConnectable={true}
              className="!w-2 !h-2 !bg-violet-500 !border !border-slate-900 rounded-full !-right-2 opacity-40 group-hover/row:opacity-100 hover:!scale-150 transition-all cursor-crosshair"
            />
          </div>
        ))}

        {/* Relations (as derived FK columns) with individual connection handles */}
        {entity.relations?.map((rel) => {
          const isCross = Boolean(rel.target.module && rel.target.module !== (nodeData.moduleName || entity.name));
          return (
            <div key={rel.name} className="relative group/row flex items-center justify-between text-blue-400/90 py-0.5 px-1 rounded hover:bg-muted/30">
              <Handle
                type="target"
                position={Position.Left}
                id={`rel-${rel.name}-left`}
                isConnectable={true}
                className="!w-2 !h-2 !bg-blue-400 !border !border-slate-900 rounded-full !-left-2 opacity-40 group-hover/row:opacity-100 hover:!scale-150 transition-all cursor-crosshair"
              />
              <div className="flex items-center gap-1 truncate">
                <Link2 className="w-3 h-3 text-blue-400 shrink-0" />
                <span className="truncate">{rel.name}Id</span>
              </div>
              <span className={`text-[9px] px-1 rounded ${isCross ? "bg-amber-950/60 text-amber-300" : "bg-blue-950/60 text-blue-300"}`}>
                FK → {isCross ? `${rel.target.module}.${rel.target.entity}` : rel.target.entity}
              </span>
              <Handle
                type="source"
                position={Position.Right}
                id={`rel-${rel.name}-right`}
                isConnectable={true}
                className="!w-2 !h-2 !bg-violet-500 !border !border-slate-900 rounded-full !-right-2 opacity-40 group-hover/row:opacity-100 hover:!scale-150 transition-all cursor-crosshair"
              />
            </div>
          );
        })}
      </div>
    </div>
  );
});
