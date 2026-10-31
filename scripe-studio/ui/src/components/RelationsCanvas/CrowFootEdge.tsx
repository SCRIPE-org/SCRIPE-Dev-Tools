"use client";

import React from "react";
import {
  BaseEdge,
  getSmoothStepPath,
  type EdgeProps,
  EdgeLabelRenderer,
} from "@xyflow/react";
import type { RelationSpec } from "@scripe/codegen";

export interface CrowFootEdgeData extends Record<string, unknown> {
  relation: RelationSpec;
  onSelectRelation?: (rel: RelationSpec) => void;
  isCrossModule?: boolean;
}

export function CrowFootEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
  selected,
}: EdgeProps) {
  const [edgePath, labelX, labelY] = getSmoothStepPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    borderRadius: 8,
  });

  const edgeData = data as CrowFootEdgeData | undefined;
  const rel = edgeData?.relation;

  const isCrossModule =
    edgeData?.isCrossModule !== undefined
      ? Boolean(edgeData.isCrossModule)
      : rel?.scope === "cross-module";
  const cardinality = rel?.kind || "ManyToOne";
  const onDelete = rel?.onDelete || "Restrict";

  // Card marker logic
  const markerStart = "url(#marker-exactly-one)";
  const markerEnd = cardinality === "OneToOne" ? "url(#marker-zero-one)" : "url(#marker-zero-many)";

  const strokeColor = isCrossModule
    ? "#f59e0b" // amber-500
    : selected
    ? "#3b82f6" // blue-500
    : "#94a3b8"; // slate-400

  const strokeDasharray = isCrossModule ? "6 4" : undefined;

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        markerStart={markerStart}
        markerEnd={markerEnd}
        style={{
          stroke: strokeColor,
          strokeWidth: selected ? 2.5 : 1.75,
          strokeDasharray,
          transition: "stroke 0.2s, stroke-width 0.2s",
        }}
      />
      <EdgeLabelRenderer>
        <div
          style={{
            position: "absolute",
            transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
            pointerEvents: "all",
          }}
          className="cursor-pointer group"
          onClick={() => rel && edgeData?.onSelectRelation?.(rel)}
        >
          <div
            className={`px-2 py-0.5 text-[10px] font-mono rounded shadow-sm border transition-all ${
              isCrossModule
                ? "bg-amber-950/80 text-amber-300 border-amber-600/50 hover:bg-amber-900"
                : selected
                ? "bg-blue-950/90 text-blue-200 border-blue-500 hover:bg-blue-900"
                : "bg-slate-900/90 text-slate-300 border-slate-700 hover:border-slate-500 hover:text-white"
            }`}
          >
            {isCrossModule ? (
              <span className="flex items-center gap-1">
                <span>Guid only</span>
                <span className="opacity-60">·</span>
                <span>no FK</span>
              </span>
            ) : (
              <span>
                {cardinality === "ManyToOne" ? "1 : N" : cardinality === "OneToMany" ? "N : 1" : "1 : 1"}
                {onDelete && onDelete !== "Restrict" ? ` · ${onDelete}` : ""}
              </span>
            )}
          </div>
        </div>
      </EdgeLabelRenderer>
    </>
  );
}
