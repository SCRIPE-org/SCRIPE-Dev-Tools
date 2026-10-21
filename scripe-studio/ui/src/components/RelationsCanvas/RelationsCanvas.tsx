"use client";

import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  useNodesState,
  useEdgesState,
  addEdge,
  Connection,
  Edge,
  Node,
  ReactFlowProvider,
  useReactFlow,
  Panel,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import ELK from "elkjs/lib/elk.bundled.js";
import { toPng, toSvg } from "html-to-image";
import {
  LayoutDashboard,
  Download,
  Copy,
  Check,
  FileCode,
  FileDown,
  RefreshCw,
  Plus,
  Trash2,
  Maximize2,
  Info,
} from "lucide-react";
import type { ModuleBlueprint, EntitySpec, RelationSpec } from "@scripe/codegen";
import { renderErdMermaid, addRelation, removeRelation } from "@scripe/codegen";
import { EntityNode, type EntityNodeData } from "./EntityNode";
import { CrowFootEdge, type CrowFootEdgeData } from "./CrowFootEdge";
import { CrowFootMarkers } from "./CrowFootMarkers";
import { RelationPopover } from "./RelationPopover";
import { WorkspaceEntitiesSidebar, type WorkspaceModuleEntity } from "./WorkspaceEntitiesSidebar";
import { useBlueprintStore } from "../../stores/use-blueprint-store";

const elk = new ELK();

const nodeTypes = {
  entityNode: EntityNode,
};

const edgeTypes = {
  crowFoot: CrowFootEdge,
};

export interface RelationsCanvasProps {
  blueprint?: ModuleBlueprint;
  workspaceModules?: Record<string, ModuleBlueprint> | WorkspaceModuleEntity[];
  onSelectEntity?: (name: string) => void;
  onUpdateBlueprint?: (bp: ModuleBlueprint) => void;
  readOnly?: boolean;
}

function InnerRelationsCanvas({
  blueprint: propBlueprint,
  workspaceModules: propWorkspaceModules,
  onSelectEntity,
  onUpdateBlueprint,
  readOnly = false,
}: RelationsCanvasProps) {
  const store = useBlueprintStore();
  const blueprint = propBlueprint || store.blueprint;
  const workspaceModules = propWorkspaceModules || store.workspaceModules;

  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [selectedRelation, setSelectedRelation] = useState<RelationSpec | null>(null);
  const [isPopoverOpen, setIsPopoverOpen] = useState(false);
  const [copiedMermaid, setCopiedMermaid] = useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [externalEntities, setExternalEntities] = useState<{ module: string; entity: EntitySpec }[]>([]);

  const reactFlowWrapper = useRef<HTMLDivElement>(null);
  const { fitView } = useReactFlow();

  // Convert blueprint to initial nodes and edges
  const rawNodesAndEdges = useMemo(() => {
    if (!blueprint) return { initialNodes: [], initialEdges: [] };

    const initialNodes: Node[] = [];
    const initialEdges: Edge[] = [];

    // Local module entities
    for (const entity of blueprint.entities) {
      initialNodes.push({
        id: entity.name,
        type: "entityNode",
        position: { x: 0, y: 0 },
        data: {
          entity,
          isExternal: false,
          onSelectEntity,
        } as EntityNodeData,
      });

      // Relations originating from this entity
      if (entity.relations) {
        for (const rel of entity.relations) {
          const targetId = rel.target.entity;
          initialEdges.push({
            id: `${entity.name}->${rel.name}->${targetId}`,
            source: entity.name,
            target: targetId,
            type: "crowFoot",
            data: {
              relation: { ...rel, sourceEntity: entity.name },
              onSelectRelation: (r: RelationSpec) => {
                setSelectedRelation(r);
                setIsPopoverOpen(true);
              },
            } as CrowFootEdgeData,
          });
        }
      }
    }

    // External dragged/added entities
    for (const ext of externalEntities) {
      if (!initialNodes.some((n) => n.id === ext.entity.name)) {
        initialNodes.push({
          id: ext.entity.name,
          type: "entityNode",
          position: { x: 0, y: 0 },
          data: {
            entity: ext.entity,
            isExternal: true,
            externalModule: ext.module,
            onSelectEntity,
          } as EntityNodeData,
        });
      }
    }

    return { initialNodes, initialEdges };
  }, [blueprint, externalEntities, onSelectEntity]);

  // Compute ELK layout
  const applyElkLayout = useCallback(async (nodesToLayout: Node[], edgesToLayout: Edge[]) => {
    if (nodesToLayout.length === 0) return;

    try {
      const graph = {
        id: "root",
        layoutOptions: {
          "elk.algorithm": "layered",
          "elk.direction": "RIGHT",
          "elk.spacing.nodeNode": "80",
          "elk.layered.spacing.nodeNodeBetweenLayers": "120",
          "elk.layered.spacing.edgeNodeBetweenLayers": "60",
          "elk.padding": "[top=50,left=50,bottom=50,right=50]",
        },
        children: nodesToLayout.map((node) => ({
          id: node.id,
          width: 260,
          height: 180 + ((node.data as any)?.entity?.properties?.length || 0) * 24,
        })),
        edges: edgesToLayout.map((edge) => ({
          id: edge.id,
          sources: [edge.source],
          targets: [edge.target],
        })),
      };

      const layout = await elk.layout(graph);

      const positionedNodes = nodesToLayout.map((node) => {
        const layoutNode = layout.children?.find((c) => c.id === node.id);
        return {
          ...node,
          position: {
            x: layoutNode?.x ?? node.position.x,
            y: layoutNode?.y ?? node.position.y,
          },
        };
      });

      setNodes(positionedNodes);
      setEdges(edgesToLayout);
      setTimeout(() => fitView({ padding: 0.2 }), 50);
    } catch (err) {
      console.error("ELK layout failed, falling back to grid", err);
      // Fallback: grid layout
      const gridNodes = nodesToLayout.map((node, i) => ({
        ...node,
        position: { x: (i % 3) * 340 + 50, y: Math.floor(i / 3) * 300 + 50 },
      }));
      setNodes(gridNodes);
      setEdges(edgesToLayout);
    }
  }, [fitView, setNodes, setEdges]);

  // Sync with rawNodesAndEdges initially
  useEffect(() => {
    if (rawNodesAndEdges.initialNodes.length > 0) {
      applyElkLayout(rawNodesAndEdges.initialNodes, rawNodesAndEdges.initialEdges);
    } else {
      setNodes([]);
      setEdges([]);
    }
  }, [rawNodesAndEdges, applyElkLayout]);

  // Handle drag connect
  const onConnect = useCallback(
    (connection: Connection) => {
      if (readOnly || !connection.source || !connection.target) return;

      const sourceNode = nodes.find((n) => n.id === connection.source);
      const targetNode = nodes.find((n) => n.id === connection.target);
      if (!sourceNode || !targetNode) return;

      const isCrossModule = (targetNode.data as any)?.isExternal;
      const targetModule = (targetNode.data as any)?.externalModule;

      const newRelation: RelationSpec = {
        name: `${connection.target}Ref`,
        kind: "ManyToOne",
        target: {
          entity: connection.target,
          module: isCrossModule ? targetModule : undefined,
        },
        sourceEntity: connection.source,
        onDelete: isCrossModule ? "Restrict" : "Cascade",
      };

      if (blueprint) {
        const updated = addRelation(blueprint, connection.source, newRelation);
        if (onUpdateBlueprint) {
          onUpdateBlueprint(updated);
        } else {
          store.setBlueprint(updated);
        }
      }

      setSelectedRelation(newRelation);
      setIsPopoverOpen(true);
    },
    [nodes, readOnly, blueprint, onUpdateBlueprint, store]
  );

  // Update relation from popover
  const handleUpdateRelation = (updated: RelationSpec) => {
    if (!blueprint || !updated.sourceEntity) return;

    // Remove existing, add updated
    let bp = removeRelation(blueprint, updated.sourceEntity, updated.name);
    bp = addRelation(bp, updated.sourceEntity, updated);

    if (onUpdateBlueprint) {
      onUpdateBlueprint(bp);
    } else {
      store.setBlueprint(bp);
    }
    setIsPopoverOpen(false);
  };

  // Delete relation
  const handleDeleteRelation = (relationName: string) => {
    if (!blueprint || !selectedRelation?.sourceEntity) return;

    const bp = removeRelation(blueprint, selectedRelation.sourceEntity, relationName);
    if (onUpdateBlueprint) {
      onUpdateBlueprint(bp);
    } else {
      store.setBlueprint(bp);
    }
    setIsPopoverOpen(false);
  };

  // Export handlers
  const handleExportMermaid = () => {
    if (!blueprint) return;
    const mermaid = renderErdMermaid(blueprint);
    navigator.clipboard.writeText(mermaid);
    setCopiedMermaid(true);
    setTimeout(() => setCopiedMermaid(false), 2000);
  };

  const handleExportPng = async () => {
    if (!reactFlowWrapper.current) return;
    try {
      const dataUrl = await toPng(reactFlowWrapper.current, {
        backgroundColor: "#0b0f19",
        quality: 0.95,
      });
      const link = document.createElement("a");
      link.download = `${blueprint?.module.name || "erd"}-relations.png`;
      link.href = dataUrl;
      link.click();
    } catch (e) {
      console.error("Export PNG failed", e);
    }
  };

  const handleExportSvg = async () => {
    if (!reactFlowWrapper.current) return;
    try {
      const dataUrl = await toSvg(reactFlowWrapper.current, {
        backgroundColor: "#0b0f19",
      });
      const link = document.createElement("a");
      link.download = `${blueprint?.module.name || "erd"}-relations.svg`;
      link.href = dataUrl;
      link.click();
    } catch (e) {
      console.error("Export SVG failed", e);
    }
  };

  const handleExportJson = () => {
    if (!blueprint) return;
    const blob = new Blob([JSON.stringify(blueprint, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.download = `${blueprint.module.name}.blueprint.json`;
    link.href = url;
    link.click();
    URL.revokeObjectURL(url);
  };

  // Convert workspaceModules to sidebar format
  const sidebarModules: WorkspaceModuleEntity[] = useMemo(() => {
    if (!workspaceModules) return [];
    if (Array.isArray(workspaceModules)) return workspaceModules as WorkspaceModuleEntity[];
    return Object.entries(workspaceModules).map(([modName, bp]) => ({
      module: modName,
      entities: bp.entities?.map((e) => e.name) || [],
    }));
  }, [workspaceModules]);

  // Add external entity from sidebar
  const handleAddExternalEntity = (module: string, entityName: string) => {
    if (externalEntities.some((e) => e.entity.name === entityName)) return;
    const dummyEntity: EntitySpec = {
      name: entityName,
      properties: [],
    };
    setExternalEntities((prev) => [...prev, { module, entity: dummyEntity }]);
  };

  return (
    <div className="relative w-full h-full min-h-[500px] flex overflow-hidden bg-slate-950 text-slate-100 rounded-lg border border-border">
      {/* Canvas */}
      <div ref={reactFlowWrapper} className="flex-1 h-full relative">
        <CrowFootMarkers />
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          fitView
          attributionPosition="bottom-left"
          deleteKeyCode={readOnly ? null : ["Backspace", "Delete"]}
          className="bg-slate-950"
        >
          <Background color="#334155" gap={16} size={1} />
          <Controls className="!bg-slate-900 !border-slate-700 !text-slate-200 fill-slate-200" />
          <MiniMap
            nodeColor={(node) => ((node.data as any)?.isExternal ? "#f59e0b" : "#3b82f6")}
            className="!bg-slate-900/80 !border-slate-800 rounded-lg overflow-hidden"
            zoomable
            pannable
          />

          {/* Action Toolbar */}
          <Panel position="top-right" className="flex items-center gap-2 bg-slate-900/90 p-1.5 rounded-lg border border-slate-700 backdrop-blur shadow-lg">
            <button
              onClick={() => applyElkLayout(nodes, edges)}
              title="Auto-layout with ELK"
              className="p-1.5 rounded hover:bg-slate-800 text-slate-300 hover:text-white transition flex items-center gap-1 text-xs"
            >
              <LayoutDashboard className="w-4 h-4 text-blue-400" />
              <span>Layout</span>
            </button>

            <div className="w-px h-4 bg-slate-700" />

            <button
              onClick={handleExportMermaid}
              title="Copy Mermaid ERD"
              className="p-1.5 rounded hover:bg-slate-800 text-slate-300 hover:text-white transition flex items-center gap-1 text-xs"
            >
              {copiedMermaid ? <Check className="w-4 h-4 text-green-400" /> : <Copy className="w-4 h-4 text-purple-400" />}
              <span>{copiedMermaid ? "Copied" : "Mermaid"}</span>
            </button>

            <button
              onClick={handleExportPng}
              title="Export as PNG image"
              className="p-1.5 rounded hover:bg-slate-800 text-slate-300 hover:text-white transition flex items-center gap-1 text-xs"
            >
              <FileDown className="w-4 h-4 text-emerald-400" />
              <span>PNG</span>
            </button>

            <button
              onClick={handleExportSvg}
              title="Export as SVG image"
              className="p-1.5 rounded hover:bg-slate-800 text-slate-300 hover:text-white transition flex items-center gap-1 text-xs"
            >
              <Download className="w-4 h-4 text-teal-400" />
              <span>SVG</span>
            </button>

            <button
              onClick={handleExportJson}
              title="Export Blueprint JSON"
              className="p-1.5 rounded hover:bg-slate-800 text-slate-300 hover:text-white transition flex items-center gap-1 text-xs"
            >
              <FileCode className="w-4 h-4 text-amber-400" />
              <span>JSON</span>
            </button>

            {workspaceModules && Object.keys(workspaceModules).length > 0 && (
              <>
                <div className="w-px h-4 bg-slate-700" />
                <button
                  onClick={() => setIsSidebarOpen((prev) => !prev)}
                  title="Cross-Module Entities Sidebar"
                  className={`p-1.5 rounded transition flex items-center gap-1 text-xs ${
                    isSidebarOpen ? "bg-amber-600/30 text-amber-300 border border-amber-500/50" : "hover:bg-slate-800 text-slate-300 hover:text-white"
                  }`}
                >
                  <Plus className="w-4 h-4 text-amber-400" />
                  <span>Workspace</span>
                </button>
              </>
            )}
          </Panel>
        </ReactFlow>
      </div>

      {/* Cross Module Entities Sidebar */}
      {isSidebarOpen && sidebarModules.length > 0 && (
        <WorkspaceEntitiesSidebar
          currentModule={blueprint?.module.name || ""}
          workspaceModules={sidebarModules}
          onAddExternalEntity={handleAddExternalEntity}
          onClose={() => setIsSidebarOpen(false)}
        />
      )}

      {/* Relation Config Popover / Dialog */}
      <RelationPopover
        relation={selectedRelation}
        isOpen={isPopoverOpen}
        onClose={() => setIsPopoverOpen(false)}
        onUpdate={handleUpdateRelation}
        onDelete={handleDeleteRelation}
      />
    </div>
  );
}

export function RelationsCanvas(props: RelationsCanvasProps) {
  return (
    <ReactFlowProvider>
      <InnerRelationsCanvas {...props} />
    </ReactFlowProvider>
  );
}
