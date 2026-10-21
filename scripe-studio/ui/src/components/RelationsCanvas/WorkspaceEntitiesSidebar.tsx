"use client";

import React, { useState } from "react";
import { ChevronRight, ChevronLeft, Search, Layers, Box, ExternalLink } from "lucide-react";

export interface WorkspaceModuleEntity {
  module: string;
  entities: string[];
}

export interface WorkspaceEntitiesSidebarProps {
  currentModule: string;
  workspaceModules?: WorkspaceModuleEntity[];
  onAddExternalEntity: (module: string, entity: string) => void;
  onClose?: () => void;
}

export function WorkspaceEntitiesSidebar({
  currentModule,
  workspaceModules = [],
  onAddExternalEntity,
}: WorkspaceEntitiesSidebarProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState("");

  const otherModules = workspaceModules.filter((m) => m.module !== currentModule);

  const filtered = otherModules
    .map((m) => ({
      ...m,
      entities: m.entities.filter(
        (e) =>
          e.toLowerCase().includes(search.toLowerCase()) ||
          m.module.toLowerCase().includes(search.toLowerCase())
      ),
    }))
    .filter((m) => m.entities.length > 0);

  return (
    <div
      className={`absolute right-0 top-0 bottom-0 z-20 flex transition-all duration-300 ${
        isOpen ? "translate-x-0" : "translate-x-[calc(100%-36px)]"
      }`}
    >
      {/* Toggle button */}
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="h-10 w-9 bg-card border border-r-0 border-border rounded-l-md shadow-md flex items-center justify-center self-start mt-4 text-muted-foreground hover:text-foreground"
        title={isOpen ? "Collapse Workspace Entities" : "Show Workspace Entities"}
      >
        {isOpen ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
      </button>

      {/* Drawer content */}
      <div className="w-64 bg-card border-l border-border shadow-xl flex flex-col h-full">
        <div className="p-3 border-b border-border flex items-center justify-between">
          <div className="flex items-center gap-1.5 font-semibold text-xs">
            <Layers className="w-4 h-4 text-primary" />
            <span>Workspace Entities</span>
          </div>
          <span className="text-[10px] text-muted-foreground">Cross-module</span>
        </div>

        <div className="p-2 border-b border-border">
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2 top-2.5 text-muted-foreground" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search other modules..."
              className="w-full pl-7 pr-2 py-1.5 text-xs rounded border border-input bg-background focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-3">
          {filtered.length === 0 ? (
            <div className="text-center py-8 text-xs text-muted-foreground">
              No cross-module entities found
            </div>
          ) : (
            filtered.map((mod) => (
              <div key={mod.module} className="space-y-1">
                <div className="text-[11px] font-semibold text-muted-foreground px-1 uppercase tracking-wider flex items-center gap-1">
                  <span>{mod.module}</span>
                </div>
                <div className="space-y-0.5">
                  {mod.entities.map((entity) => (
                    <div
                      key={entity}
                      className="group flex items-center justify-between px-2 py-1 rounded text-xs hover:bg-muted/60 transition-colors"
                    >
                      <div className="flex items-center gap-1.5 truncate">
                        <Box className="w-3 h-3 text-muted-foreground group-hover:text-primary shrink-0" />
                        <span className="truncate">{entity}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onAddExternalEntity(mod.module, entity)}
                        className="opacity-0 group-hover:opacity-100 p-1 text-primary hover:text-primary/80 transition-opacity"
                        title={`Add ${entity} reference`}
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
