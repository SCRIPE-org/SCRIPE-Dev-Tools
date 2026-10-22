"use client";

import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  useNodesState,
  useEdgesState,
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
  Plus,
} from "lucide-react";
import type { ModuleBlueprint, EntitySpec, RelationSpec } from "@scripe/codegen";
import { renderErdMermaid, addRelation, removeRelation, normalizeManyToMany } from "@scripe/codegen";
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
  onChange?: (bp: ModuleBlueprint) => void;
  readOnly?: boolean;
}

function calculateEdgeHandles(edgeList: Edge[], posMap: Map<string, { x: number; y: number }>): Edge[] {
  return edgeList.map((edge) => {
    const sPos = posMap.get(edge.source);
    const tPos = posMap.get(edge.target);
    if (!sPos || !tPos) return edge;

    const dx = tPos.x - sPos.x;
    const dy = tPos.y - sPos.y;

    let sourceHandle = "right-source";
    let targetHandle = "left-target";

    if (Math.abs(dx) >= Math.abs(dy)) {
      if (dx >= 0) {
        sourceHandle = "right-source";
        targetHandle = "left-target";
      } else {
        sourceHandle = "left-source";
        targetHandle = "right-target";
      }
    } else {
      if (dy >= 0) {
        sourceHandle = "bottom-source";
        targetHandle = "top-target";
      } else {
        sourceHandle = "top-source";
        targetHandle = "bottom-target";
      }
    }

    return {
      ...edge,
      sourceHandle,
      targetHandle,
    };
  });
}

function InnerRelationsCanvas({
  blueprint: propBlueprint,
  workspaceModules: propWorkspaceModules,
  onSelectEntity,
  onUpdateBlueprint,
  onChange,
  readOnly = false,
}: RelationsCanvasProps) {
  const store = useBlueprintStore();
  const blueprint = propBlueprint || store.blueprint;
  const workspaceModules = propWorkspaceModules || store.workspaceModules;

  const emitBlueprint = useCallback(
    (updatedBp: ModuleBlueprint) => {
      store.setBlueprint(updatedBp);
      if (onUpdateBlueprint) onUpdateBlueprint(updatedBp);
      if (onChange) onChange(updatedBp);
    },
    [onUpdateBlueprint, onChange, store]
  );

  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [selectedRelation, setSelectedRelation] = useState<RelationSpec | null>(null);
  const [isPopoverOpen, setIsPopoverOpen] = useState(false);
  const [copiedMermaid, setCopiedMermaid] = useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [externalEntities, setExternalEntities] = useState<{ module: string; entity: EntitySpec; position?: { x: number; y: number } }[]>([]);

  const reactFlowWrapper = useRef<HTMLDivElement>(null);
  const { fitView, screenToFlowPosition } = useReactFlow();

  const resolveExternalEntitySpec = useCallback(
    (modName: string | undefined, entName: string): EntitySpec => {
      const entLower = entName.toLowerCase();
      const inBp = blueprint?.entities?.find((e) => e.name.toLowerCase() === entLower);
      if (inBp) return inBp;

      if (workspaceModules) {
        if (!Array.isArray(workspaceModules)) {
          if (modName && workspaceModules[modName]) {
            const found = workspaceModules[modName].entities?.find((e) => e.name.toLowerCase() === entLower);
            if (found) return found;
          }
          for (const [_mName, mBp] of Object.entries(workspaceModules)) {
            const found = mBp.entities?.find((e) => e.name.toLowerCase() === entLower);
            if (found) return found;
          }
        } else {
          const foundMod = workspaceModules.find((m) =>
            (!modName || m.module.toLowerCase() === modName.toLowerCase()) &&
            m.entities.some((e) => e.toLowerCase() === entLower)
          );
          if (foundMod) {
            const actualName = foundMod.entities.find((e) => e.toLowerCase() === entLower) || entName;
            return { name: actualName, properties: [] };
          }
        }
      }
      return { name: entName, properties: [] };
    },
    [blueprint, workspaceModules]
  );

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
          moduleName: blueprint.module.name,
          isExternal: false,
          onSelectEntity,
        } as EntityNodeData,
      });

      // Relations originating from this entity
      if (entity.relations) {
        for (const rel of entity.relations) {
          const isCross = Boolean(rel.target.module && rel.target.module !== blueprint.module.name);
          const targetId = isCross ? `${rel.target.module}.${rel.target.entity}` : rel.target.entity;

          // Always ensure a node exists in ReactFlow for the target entity
          if (!initialNodes.some((n) => n.id === targetId)) {
            const resolvedSpec = resolveExternalEntitySpec(rel.target.module || blueprint.module.name, rel.target.entity);
            const isTargetInCurrentDraft = blueprint.entities.some((e) => e.name.toLowerCase() === rel.target.entity.toLowerCase());
            initialNodes.push({
              id: targetId,
              type: "entityNode",
              position: { x: 0, y: 0 },
              data: {
                entity: resolvedSpec,
                moduleName: rel.target.module || blueprint.module.name,
                isExternal: isCross || !isTargetInCurrentDraft,
                isGhost: !isTargetInCurrentDraft,
                externalModule: isCross ? rel.target.module : (!isTargetInCurrentDraft ? blueprint.module.name : undefined),
                onSelectEntity,
              } as EntityNodeData,
            });
          }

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
              isCrossModule: isCross,
            } as CrowFootEdgeData,
          });
        }
      }

      // Detect foreign keys from entity.properties (for existing modules or imported schemas)
      if (entity.properties) {
        const ignoredFkNames = new Set([
          "id", "tenantid", "createdbyid", "updatedbyid", "deletedbyid",
          "createdby", "updatedby", "deletedby", "rowversion", "correlationid", "concurrencystamp"
        ]);

        for (const p of entity.properties) {
          const pNameLower = p.name.toLowerCase();
          if (ignoredFkNames.has(pNameLower)) continue;

          let candidateEntityName: string | null = null;
          if ((p as any).fkEntity) {
            candidateEntityName = (p as any).fkEntity;
          } else if (p.name.endsWith("Id") && p.name.length > 2) {
            if (p.name === "ParentId") {
              candidateEntityName = entity.name;
            } else {
              candidateEntityName = p.name.slice(0, -2);
            }
          } else if ((p as any).type === "FK") {
            candidateEntityName = p.name;
          }

          if (candidateEntityName) {
            const candidateLower = candidateEntityName.toLowerCase();
            const targetEntity = blueprint.entities.find(
              (e) => e.name.toLowerCase() === candidateLower
            );

            if (targetEntity) {
              const edgeId = `${entity.name}->${p.name}->${targetEntity.name}`;
              const alreadyExists = initialEdges.some(
                (e) => e.id === edgeId || (e.source === entity.name && e.target === targetEntity.name && (e.data as any)?.relation?.name === candidateEntityName)
              );
              if (!alreadyExists) {
                initialEdges.push({
                  id: edgeId,
                  source: entity.name,
                  target: targetEntity.name,
                  type: "crowFoot",
                  data: {
                    relation: {
                      name: candidateEntityName,
                      target: { entity: targetEntity.name, module: blueprint.module.name },
                      kind: "ManyToOne",
                      scope: "intra-module",
                      required: p.required ?? !p.isNullable,
                      sourceEntity: entity.name,
                      navigationProperty: candidateEntityName,
                    },
                    onSelectRelation: (r: RelationSpec) => {
                      setSelectedRelation(r);
                      setIsPopoverOpen(true);
                    },
                    isCrossModule: false,
                  } as CrowFootEdgeData,
                });
              }
            } else {
              // Search workspaceModules (both Array and Record shapes!)
              let matchedModule: string | null = null;
              let matchedEntityName: string = candidateEntityName;

              if (workspaceModules) {
                if (Array.isArray(workspaceModules)) {
                  const extMod = workspaceModules.find((m) =>
                    m.entities.some((e) => e.toLowerCase() === candidateLower)
                  );
                  if (extMod) {
                    matchedModule = extMod.module;
                    matchedEntityName = extMod.entities.find((e) => e.toLowerCase() === candidateLower) || candidateEntityName;
                  }
                } else {
                  for (const [mName, mBp] of Object.entries(workspaceModules)) {
                    const found = mBp.entities?.find((e) => e.name.toLowerCase() === candidateLower);
                    if (found) {
                      matchedModule = mName;
                      matchedEntityName = found.name;
                      break;
                    }
                  }
                }
              }

              const isCross = Boolean(matchedModule && matchedModule.toLowerCase() !== blueprint.module.name.toLowerCase());
              const targetId = isCross ? `${matchedModule}.${matchedEntityName}` : matchedEntityName;

              // Ensure ghost/external node exists in initialNodes so ELK/ReactFlow always draw it!
              if (!initialNodes.some((n) => n.id === targetId)) {
                initialNodes.push({
                  id: targetId,
                  type: "entityNode",
                  position: { x: 0, y: 0 },
                  data: {
                    entity: resolveExternalEntitySpec(matchedModule || blueprint.module.name, matchedEntityName),
                    moduleName: matchedModule || blueprint.module.name,
                    isExternal: true,
                    isGhost: true,
                    externalModule: matchedModule || (isCross ? undefined : blueprint.module.name),
                    onSelectEntity,
                  } as EntityNodeData,
                });
              }

              const edgeId = `${entity.name}->${p.name}->${targetId}`;
              const alreadyExists = initialEdges.some(
                (e) => e.id === edgeId || (e.source === entity.name && e.target === targetId && (e.data as any)?.relation?.name === candidateEntityName)
              );
              if (!alreadyExists) {
                initialEdges.push({
                  id: edgeId,
                  source: entity.name,
                  target: targetId,
                  type: "crowFoot",
                  data: {
                    relation: {
                      name: candidateEntityName,
                      target: { entity: matchedEntityName, module: matchedModule || blueprint.module.name },
                      kind: "ManyToOne",
                      scope: isCross ? "cross-module" : "intra-module",
                      required: p.required ?? !p.isNullable,
                      sourceEntity: entity.name,
                      navigationProperty: candidateEntityName,
                    },
                    onSelectRelation: (r: RelationSpec) => {
                      setSelectedRelation(r);
                      setIsPopoverOpen(true);
                    },
                    isCrossModule: isCross,
                  } as CrowFootEdgeData,
                });
              }
            }
          }
        }
      }
    }

    // External dragged/added entities
    for (const ext of externalEntities) {
      const extNodeId = `${ext.module}.${ext.entity.name}`;
      if (!initialNodes.some((n) => n.id === extNodeId || n.id === ext.entity.name)) {
        initialNodes.push({
          id: extNodeId,
          type: "entityNode",
          position: ext.position || { x: 0, y: 0 },
          data: {
            entity: ext.entity,
            moduleName: ext.module,
            isExternal: true,
            isGhost: true,
            externalModule: ext.module,
            onSelectEntity,
          } as EntityNodeData,
        });
      }
    }

    return { initialNodes, initialEdges };
  }, [blueprint, externalEntities, onSelectEntity, resolveExternalEntitySpec, workspaceModules]);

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

      const nodePosMap = new Map<string, { x: number; y: number }>();
      positionedNodes.forEach((n) => nodePosMap.set(n.id, n.position));

      setNodes(positionedNodes);
      setEdges(calculateEdgeHandles(edgesToLayout, nodePosMap));
      setTimeout(() => fitView({ padding: 0.2 }), 50);
    } catch (err) {
      console.error("ELK layout failed, falling back to grid", err);
      // Fallback: grid layout
      const gridNodes = nodesToLayout.map((node, i) => ({
        ...node,
        position: { x: (i % 3) * 340 + 50, y: Math.floor(i / 3) * 300 + 50 },
      }));
      const gridPosMap = new Map<string, { x: number; y: number }>();
      gridNodes.forEach((n) => gridPosMap.set(n.id, n.position));

      setNodes(gridNodes);
      setEdges(calculateEdgeHandles(edgesToLayout, gridPosMap));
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
  }, [rawNodesAndEdges, applyElkLayout, setNodes, setEdges]);

  // Handle drag connect
  const onConnect = useCallback(
    (connection: Connection) => {
      if (readOnly || !connection.source || !connection.target) return;

      const sourceNode = nodes.find((n) => n.id === connection.source);
      const targetNode = nodes.find((n) => n.id === connection.target);
      if (!sourceNode || !targetNode) return;

      const isCrossModule = Boolean((targetNode.data as any)?.isExternal);
      const targetModule = (targetNode.data as any)?.externalModule;
      const targetEntityName = (targetNode.data as EntityNodeData)?.entity?.name || connection.target;

      const newRelation: RelationSpec = {
        name: `${targetEntityName}Ref`,
        kind: "ManyToOne",
        target: {
          entity: targetEntityName,
          module: isCrossModule ? targetModule : undefined,
        },
        sourceEntity: connection.source,
        onDelete: isCrossModule ? undefined : "Cascade",
      };

      if (blueprint) {
        const updated = addRelation(blueprint, connection.source, newRelation);
        emitBlueprint(updated);
      }

      setSelectedRelation(newRelation);
      setIsPopoverOpen(true);
    },
    [nodes, readOnly, blueprint, emitBlueprint]
  );

  // Update relation from popover
  const handleUpdateRelation = (updated: RelationSpec) => {
    const srcEnt = selectedRelation?.sourceEntity || updated.sourceEntity;
    if (!blueprint || !srcEnt) return;

    const oldName = selectedRelation?.name || updated.name;
    let bp = removeRelation(blueprint, srcEnt, oldName);
    bp = addRelation(bp, srcEnt, { ...updated, sourceEntity: srcEnt });

    emitBlueprint(bp);
    setSelectedRelation({ ...selectedRelation, ...updated, sourceEntity: srcEnt });
  };

  // Delete relation
  const handleDeleteRelation = (relationName: string) => {
    if (!blueprint || !selectedRelation?.sourceEntity) return;

    const bp = removeRelation(blueprint, selectedRelation.sourceEntity, relationName);
    emitBlueprint(bp);
    setIsPopoverOpen(false);
    setSelectedRelation(null);
  };

  // Normalize Many-to-Many into explicit join entity
  const handleNormalizeM2M = (source: string, target: string, name?: string) => {
    const srcEnt = source || selectedRelation?.sourceEntity;
    if (!blueprint || !srcEnt) return;
    let bp = blueprint;
    if (name) {
      bp = removeRelation(bp, srcEnt, name);
    }
    bp = normalizeManyToMany(bp, srcEnt, target, {
      joinEntityName: `${srcEnt}${target}`,
    });
    emitBlueprint(bp);
    setIsPopoverOpen(false);
    setSelectedRelation(null);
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

  // Add external entity from sidebar or drag-and-drop
  const handleAddExternalEntity = useCallback(
    (module: string, entityName: string, position?: { x: number; y: number }) => {
      if (externalEntities.some((e) => e.module === module && e.entity.name === entityName)) return;
      const extEntity = resolveExternalEntitySpec(module, entityName);
      setExternalEntities((prev) => [...prev, { module, entity: extEntity, position }]);
    },
    [externalEntities, resolveExternalEntitySpec]
  );

  const onDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  }, []);

  const onDrop = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();
      const raw = event.dataTransfer.getData("application/scripe-entity");
      if (!raw) return;
      try {
        const { module: modName, entity: entityName } = JSON.parse(raw);
        if (!modName || !entityName) return;
        const position = screenToFlowPosition({
          x: event.clientX,
          y: event.clientY,
        });
        handleAddExternalEntity(modName, entityName, position);
      } catch (err) {
        console.error("Drop entity failed:", err);
      }
    },
    [screenToFlowPosition, handleAddExternalEntity]
  );

  const onNodeDragStop = useCallback(
    (_event: MouseEvent | TouchEvent, node: Node) => {
      setEdges((prevEdges) => {
        const posMap = new Map<string, { x: number; y: number }>();
        nodes.forEach((n) => {
          posMap.set(n.id, n.id === node.id ? node.position : n.position);
        });
        return calculateEdgeHandles(prevEdges, posMap);
      });
    },
    [nodes, setEdges]
  );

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
          onDragOver={onDragOver}
          onDrop={onDrop}
          onNodeDragStop={onNodeDragStop}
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
          </Panel>
        </ReactFlow>
      </div>

      {/* Cross Module Entities Sidebar */}
      {isSidebarOpen && (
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
        onNormalizeManyToMany={handleNormalizeM2M}
        currentModule={blueprint?.module.name || ""}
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
