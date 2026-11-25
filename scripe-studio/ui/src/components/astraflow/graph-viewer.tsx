"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Download,
  Copy,
  Maximize2,
  Minimize2,
  ZoomIn,
  ZoomOut,
  Scan,
  ImageDown,
  FileCode2,
  Loader2,
  AlertTriangle,
  FolderTree,
  Network,
  Code2,
  Search,
  Check,
  RotateCcw,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  FileCode,
  Layers,
  Sparkles,
  Workflow,
  X,
  ExternalLink,
  Map as MapIcon,
  ShieldCheck,
  Zap,
  ArrowRight,
  CheckCircle2,
  Boxes,
  Database,
  Radio,
  FileJson,
  LayoutGrid,
  GitBranch,
  Eye,
  SlidersHorizontal,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import {
  downloadBlob,
  downloadText,
  filterGraph,
  listGraphSections,
  moduleOf,
  nodeLabel,
  shortPath,
  extractPipelineFlow,
  extractArchitectureFlow,
  generateSmartMermaidGraph,
  type PipelineElement,
  type ArchitectureChain,
  type ArchitectureFlowData,
  type AfReport,
} from "./af-types";

const CAPS = [25, 50, 100, 250, 500] as const;

/** Reads active Studio theme colors so graph and canvas seamlessly follow theme changes. */
function readTheme() {
  if (typeof window === "undefined") {
    return {
      surface: "#0f1428",
      inset: "#080c19",
      border: "#475569",
      text: "#e2e8f0",
      muted: "#94a3b8",
      accent: "#3b82f6",
    };
  }
  const css = getComputedStyle(document.documentElement);
  const rgb = (name: string, fallback: string) => {
    const v = css.getPropertyValue(name).trim();
    return v ? `rgb(${v.replace(/\s+/g, ",")})` : fallback;
  };
  return {
    surface: rgb("--bg-surface", "#0f1428"),
    inset: rgb("--bg-inset", "#080c19"),
    border: rgb("--border-default", "#475569"),
    text: rgb("--text-primary", "#e2e8f0"),
    muted: rgb("--text-secondary", "#94a3b8"),
    accent: rgb("--accent-primary", "#3b82f6"),
  };
}

type Theme = ReturnType<typeof readTheme>;
type ViewMode = "graph" | "pipeline" | "tree" | "source";
type GraphStyle = "bento" | "nodes" | "star";

interface Props {
  /** Mermaid text exactly as printed by `astraflow graph --format mermaid`. */
  source: string;
  /** Raw DOT text when available, enabling a .dot download. */
  dotSource?: string;
  /** Parsed JSON report when available, enabling rich generic contract extraction. */
  report?: AfReport | null;
  /** Active scope/path from the ScopeSelector. */
  activeModule?: string;
}

export interface ParsedGraphItem {
  id: string;
  section: string;
  module: string;
  className: string;
  line?: string;
  label: string;
  rawType: string;
}

const MODULE_ICONS: Record<string, string> = {
  Identity: "👤",
  CRM: "💼",
  Venue: "🏟️",
  Finance: "💳",
  WorkManagement: "📋",
  Hrms: "👥",
  Compliance: "🛡️",
  Plugins: "🔌",
  Core: "⚡",
  Host: "🖥️",
  Other: "📦",
};

export function GraphViewer({ source, dotSource, report, activeModule }: Props) {
  const sections = useMemo(() => listGraphSections(source), [source]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [cap, setCap] = useState<number>(50);
  const [viewMode, setViewMode] = useState<ViewMode>("graph");
  const [graphStyle, setGraphStyle] = useState<GraphStyle>("bento");
  const [activeFilterModule, setActiveFilterModule] = useState<string>("all");
  const [hoveredChainId, setHoveredChainId] = useState<string | null>(null);

  const [treeQuery, setTreeQuery] = useState("");
  const [treeTypeFilter, setTreeTypeFilter] = useState("all");
  const [expandedModules, setExpandedModules] = useState<Set<string>>(new Set());
  const [svg, setSvg] = useState<string>("");
  const [error, setError] = useState<string>("");
  const [rendering, setRendering] = useState(false);
  const [theme, setTheme] = useState<Theme | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const [showMinimap, setShowMinimap] = useState(true);
  const [canvasSearch, setCanvasSearch] = useState("");
  const [inspectedItem, setInspectedItem] = useState<ParsedGraphItem | PipelineElement | ArchitectureChain | null>(null);

  const frameRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null);
  const renderId = useRef(0);

  // Extract relational architecture chains
  const flowData = useMemo(() => extractArchitectureFlow(source, report), [source, report]);

  // Default selection: select all sections if small, otherwise smaller sections first
  useEffect(() => {
    if (sections.length === 0) return;
    const small = sections.filter((s) => s.items <= 150).map((s) => s.id);
    setSelected(new Set(small.length > 0 ? small : sections.map((s) => s.id)));
  }, [sections]);

  // Sync activeFilterModule with activeModule if provided
  useEffect(() => {
    if (activeModule && activeModule !== "SCRIPE-Backend") {
      const match = /Modules\/([^/]+)/.exec(activeModule);
      if (match) setActiveFilterModule(match[1]);
      else if (activeModule.includes("/Core")) setActiveFilterModule("Core");
    }
  }, [activeModule]);

  // Handle body overflow during fullscreen and escape key listener
  useEffect(() => {
    if (fullscreen) {
      document.body.style.overflow = "hidden";
      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === "Escape") {
          setFullscreen(false);
        }
      };
      window.addEventListener("keydown", handleKeyDown);
      return () => {
        document.body.style.overflow = "";
        window.removeEventListener("keydown", handleKeyDown);
      };
    } else {
      document.body.style.overflow = "";
    }
  }, [fullscreen]);

  // Follow theme changes
  useEffect(() => {
    setTheme(readTheme());
    const observer = new MutationObserver(() => setTheme(readTheme()));
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "style", "data-theme"],
    });
    return () => observer.disconnect();
  }, []);

  // Compute active graph text: either Smart 2D Bento Graph (default) or Raw Star Graph
  const activeGraphData = useMemo(() => {
    if (graphStyle === "star") {
      return filterGraph(source, selected, cap);
    }
    return generateSmartMermaidGraph(source, report, activeFilterModule, cap);
  }, [source, report, graphStyle, activeFilterModule, cap, selected]);

  // Parse items for Tree View and Inspector
  const treeItems = useMemo<ParsedGraphItem[]>(() => {
    const items: ParsedGraphItem[] = [];
    for (const line of source.split(/\r?\n/)) {
      const m = /^\s*(?:cluster_)?(\w+)\s*-->\s*(\w+)\[(.*)\]/.exec(line);
      if (m) {
        const sec = m[1];
        const rawNodeId = m[2];
        const rawType = m[3];
        const parsed = nodeLabel(rawNodeId, rawType);

        const matchFile = /^(.*)_cs_(\d+)_(.+)$/.exec(rawNodeId);
        const className = matchFile ? matchFile[1] : rawNodeId;
        const lineNum = matchFile ? matchFile[2] : undefined;

        let mod = "Other";
        for (const k of ["Identity", "CRM", "Venue", "Finance", "WorkManagement", "Hrms", "Compliance", "Plugins", "Core"]) {
          if (rawNodeId.toLowerCase().includes(k.toLowerCase())) {
            mod = k;
            break;
          }
        }

        items.push({
          id: rawNodeId,
          section: sec,
          module: mod,
          className,
          line: lineNum,
          label: parsed,
          rawType,
        });
      }
    }
    return items;
  }, [source]);

  // CQRS Pipeline Flow Data
  const pipelineFlow = useMemo(() => extractPipelineFlow(source, report), [source, report]);

  // Filtered module groups for the tree explorer with search & section filter
  const filteredTreeModules = useMemo<Record<string, ParsedGraphItem[]>>(() => {
    const groups: Record<string, ParsedGraphItem[]> = {};
    const q = treeQuery.trim().toLowerCase();
    for (const item of treeItems) {
      if (treeTypeFilter !== "all" && item.section !== treeTypeFilter) continue;
      if (q && !item.className.toLowerCase().includes(q) && !item.id.toLowerCase().includes(q)) continue;
      if (!groups[item.module]) groups[item.module] = [];
      groups[item.module].push(item);
    }
    return groups;
  }, [treeItems, treeTypeFilter, treeQuery]);

  // Center and fit diagram
  const fit = useCallback(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const svgEl = frame.querySelector("svg");
    if (!svgEl) return;

    const w = Number.parseFloat(svgEl.getAttribute("width") ?? "") || svgEl.getBoundingClientRect().width;
    const h = Number.parseFloat(svgEl.getAttribute("height") ?? "") || svgEl.getBoundingClientRect().height;
    if (!w || !h) return;

    const naturalFit = Math.min(frame.clientWidth / w, frame.clientHeight / h, 1);
    const k = Math.min(1.2, Math.max(0.4, naturalFit));

    const x = Math.max(20, (frame.clientWidth - w * k) / 2);
    const y = 32;

    setView({ k, x, y });
  }, []);

  // Zoom anchored on mouse position
  const onWheelZoom = (e: React.WheelEvent) => {
    e.preventDefault();
    const frame = frameRef.current;
    if (!frame) return;
    const rect = frame.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;

    const factor = e.deltaY < 0 ? 1.15 : 0.87;
    const newK = Math.min(2.5, Math.max(0.15, view.k * factor));
    const newX = px - (px - view.x) * (newK / view.k);
    const newY = py - (py - view.y) * (newK / view.k);

    setView({ k: newK, x: newX, y: newY });
  };

  // Node search & jump
  const jumpToNode = (item: ParsedGraphItem | ArchitectureChain) => {
    setInspectedItem(item);
    const frame = frameRef.current;
    if (!frame) return;
    const targetName = "className" in item ? item.className : item.handler.name;
    const nodeEl = frame.querySelector(`[id*="${targetName}"]`) as SVGGraphicsElement;
    if (nodeEl && typeof nodeEl.getBBox === "function") {
      try {
        const box = nodeEl.getBBox();
        const targetK = 1.0;
        const targetX = frame.clientWidth / 2 - (box.x + box.width / 2) * targetK;
        const targetY = frame.clientHeight / 2 - (box.y + box.height / 2) * targetK;
        setView({ k: targetK, x: targetX, y: targetY });
      } catch {
        fit();
      }
    }
  };

  // Handle clicking inside the SVG to inspect nodes
  const handleCanvasClick = (e: React.MouseEvent) => {
    const target = (e.target as HTMLElement).closest(".node");
    if (target) {
      const id = target.id;
      const foundChain = flowData.chains.find((c) => id.includes(c.handler.name) || id.includes(c.request.name));
      if (foundChain) {
        setInspectedItem(foundChain);
        return;
      }
      const foundItem = treeItems.find((it) => id.includes(it.id) || it.id.includes(id));
      if (foundItem) {
        setInspectedItem(foundItem);
      }
    }
  };

  // Mermaid render with cycle prevention and theme isolation
  useEffect(() => {
    if (!theme || (graphStyle === "star" && selected.size === 0)) {
      setSvg("");
      return;
    }
    const myId = ++renderId.current;
    setRendering(true);
    setError("");

    (async () => {
      try {
        const mermaid = (await import("mermaid")).default;
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: "strict",
          theme: "base",
          maxEdges: 50000,
          maxTextSize: 10_000_000,
          suppressErrorRendering: true,
          flowchart: { htmlLabels: false, useMaxWidth: false, curve: "basis" },
          themeVariables: {
            background: "transparent",
            primaryColor: "#0f172a",
            primaryTextColor: "#f1f5f9",
            primaryBorderColor: "#38bdf8",
            lineColor: "#64748b",
            secondaryColor: "#1e293b",
            tertiaryColor: "#0f172a",
            clusterBkg: "#0c1322",
            clusterBorder: "#334155",
            fontFamily: "ui-sans-serif, system-ui, sans-serif",
          },
        });

        const out = await mermaid.render(`af-graph-${myId}`, activeGraphData.text);
        if (myId === renderId.current) {
          setSvg(out.svg);
          setRendering(false);
          requestAnimationFrame(() => fit());
        }
      } catch (err: any) {
        if (myId === renderId.current) {
          setRendering(false);
          const rawMsg = err?.message || String(err);
          const cleanMsg = rawMsg.replace(/Syntax error in text/gi, "").trim();
          setError(cleanMsg || "Mermaid layout error. Try selecting a specific module above.");
        }
      }
    })();
  }, [activeGraphData.text, theme, selected, graphStyle, fit]);

  const toggleSection = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAll = () => setSelected(new Set(sections.map((s) => s.id)));
  const deselectAll = () => setSelected(new Set());

  const zoomBy = (factor: number) => {
    setView((v) => {
      const frame = frameRef.current;
      const cx = frame ? frame.clientWidth / 2 : 0;
      const cy = frame ? frame.clientHeight / 2 : 0;
      const k = Math.min(2.5, Math.max(0.15, v.k * factor));
      return { k, x: cx - (cx - v.x) * (k / v.k), y: cy - (cy - v.y) * (k / v.k) };
    });
  };

  const setZoom = (k: number) => {
    setView((v) => {
      const frame = frameRef.current;
      const cx = frame ? frame.clientWidth / 2 : 0;
      const cy = frame ? frame.clientHeight / 2 : 0;
      return { k, x: cx - (cx - v.x) * (k / v.k), y: cy - (cy - v.y) * (k / v.k) };
    });
  };

  const exportSvg = () => {
    if (!svg) return;
    downloadText("astraflow-architecture-flow.svg", svg, "image/svg+xml");
    toast.success("Graph SVG downloaded");
  };

  const exportPng = () => {
    const frame = frameRef.current;
    if (!frame) return;
    const svgEl = frame.querySelector("svg");
    if (!svgEl) return;
    const w = Number.parseFloat(svgEl.getAttribute("width") ?? "") || svgEl.getBoundingClientRect().width;
    const h = Number.parseFloat(svgEl.getAttribute("height") ?? "") || svgEl.getBoundingClientRect().height;
    if (!w || !h) return;

    const canvas = document.createElement("canvas");
    const scale = 2;
    canvas.width = w * scale;
    canvas.height = h * scale;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const img = new Image();
    const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    img.onload = () => {
      ctx.fillStyle = theme?.inset ?? "#080c19";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      canvas.toBlob((b) => {
        if (b) {
          downloadBlob("astraflow-architecture-flow.png", b);
          toast.success("Graph PNG downloaded");
        }
      });
    };
    img.src = url;
  };

  const copyMermaid = () => {
    navigator.clipboard.writeText(activeGraphData.text).then(() => toast.success("Mermaid source copied"));
  };

  const copyDot = () => {
    if (!dotSource) return;
    navigator.clipboard.writeText(dotSource).then(() => toast.success("DOT source copied"));
  };

  // Filtered chains for the Native Node Board
  const filteredChains = useMemo(() => {
    let result = flowData.chains;
    if (activeFilterModule !== "all") {
      result = result.filter((c) => c.module.toLowerCase() === activeFilterModule.toLowerCase());
    }
    const q = canvasSearch.trim().toLowerCase();
    if (q) {
      result = result.filter(
        (c) =>
          c.request.name.toLowerCase().includes(q) ||
          c.handler.name.toLowerCase().includes(q) ||
          c.response.name.toLowerCase().includes(q) ||
          c.feature.toLowerCase().includes(q)
      );
    }
    return result;
  }, [flowData.chains, activeFilterModule, canvasSearch]);

  // Group filtered chains by feature for Native Node Board
  const featureBentoGroups = useMemo(() => {
    const groups: Record<string, ArchitectureChain[]> = {};
    for (const c of filteredChains) {
      const key = `${c.module} • ${c.feature}`;
      if (!groups[key]) groups[key] = [];
      groups[key].push(c);
    }
    return groups;
  }, [filteredChains]);

  const toggleModule = (mod: string) => {
    setExpandedModules((prev) => {
      const next = new Set(prev);
      if (next.has(mod)) next.delete(mod);
      else next.add(mod);
      return next;
    });
  };

  const expandAll = () => setExpandedModules(new Set(Object.keys(filteredTreeModules)));
  const collapseAll = () => setExpandedModules(new Set());

  const btn =
    "inline-flex items-center gap-1.5 rounded-lg border border-[rgb(var(--border-default))] bg-[rgb(var(--bg-base))] px-2.5 py-1 text-xs text-[rgb(var(--text-secondary))] hover:bg-[rgb(var(--bg-inset))] hover:text-[rgb(var(--text-primary))] transition-colors disabled:opacity-40";

  // The complete inner content
  const content = (
    <div
      className={cn(
        "space-y-4 transition-all duration-200",
        fullscreen &&
          "fixed inset-0 z-[99999] bg-[#070b14] p-5 overflow-hidden flex flex-col justify-between w-screen h-screen"
      )}
    >
      {/* Top Bar: View Mode Switcher + Fullscreen Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[rgb(var(--border-subtle))] pb-3">
        {/* Left: View Mode Pills */}
        <div className="flex flex-wrap items-center gap-2">
          {fullscreen && (
            <div className="flex items-center gap-2 mr-2 pr-3 border-r border-slate-700/60">
              <div className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
              <span className="text-xs font-bold text-slate-200 tracking-wide uppercase">
                AstraFlow Canvas
              </span>
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700">
                PRO 5.1.0
              </span>
            </div>
          )}

          <div className="inline-flex rounded-lg border border-[rgb(var(--border-default))] p-0.5 bg-[rgb(var(--bg-inset))]">
            <button
              type="button"
              onClick={() => setViewMode("graph")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors",
                viewMode === "graph"
                  ? "bg-[rgb(var(--accent-primary))] text-white shadow-xs"
                  : "text-[rgb(var(--text-secondary))] hover:text-[rgb(var(--text-primary))]"
              )}
            >
              <Network className="w-3.5 h-3.5" /> Graph Canvas
            </button>
            <button
              type="button"
              onClick={() => setViewMode("pipeline")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors",
                viewMode === "pipeline"
                  ? "bg-[rgb(var(--accent-primary))] text-white shadow-xs"
                  : "text-[rgb(var(--text-secondary))] hover:text-[rgb(var(--text-primary))]"
              )}
            >
              <Workflow className="w-3.5 h-3.5" /> CQRS Pipeline Flow
            </button>
            <button
              type="button"
              onClick={() => setViewMode("tree")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors",
                viewMode === "tree"
                  ? "bg-[rgb(var(--accent-primary))] text-white shadow-xs"
                  : "text-[rgb(var(--text-secondary))] hover:text-[rgb(var(--text-primary))]"
              )}
            >
              <FolderTree className="w-3.5 h-3.5" /> Tree Explorer ({treeItems.length})
            </button>
            <button
              type="button"
              onClick={() => setViewMode("source")}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors",
                viewMode === "source"
                  ? "bg-[rgb(var(--accent-primary))] text-white shadow-xs"
                  : "text-[rgb(var(--text-secondary))] hover:text-[rgb(var(--text-primary))]"
              )}
            >
              <Code2 className="w-3.5 h-3.5" /> Mermaid Source
            </button>
          </div>
        </div>

        {/* Right: Module Island Filter & Fullscreen Close Button */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Module Island Selector */}
          <div className="flex items-center gap-1.5 bg-slate-900 border border-slate-700/80 rounded-lg p-0.5">
            <span className="text-[11px] text-slate-400 pl-2 font-medium">Island:</span>
            <select
              value={activeFilterModule}
              onChange={(e) => setActiveFilterModule(e.target.value)}
              className="bg-transparent text-xs text-white font-medium pr-3 py-1 focus:outline-none cursor-pointer"
            >
              <option value="all" className="bg-slate-900">All Modules ({flowData.modules.length})</option>
              {flowData.modules.map((m) => (
                <option key={m} value={m} className="bg-slate-900">
                  {MODULE_ICONS[m] ?? "📦"} {m} ({flowData.chains.filter((c) => c.module === m).length} flows)
                </option>
              ))}
            </select>
          </div>

          {/* Fullscreen Close / Exit Button */}
          {fullscreen ? (
            <button
              type="button"
              onClick={() => setFullscreen(false)}
              className="inline-flex items-center gap-2 rounded-xl bg-red-500/15 hover:bg-red-500/25 border border-red-500/40 px-3.5 py-1.5 text-xs font-bold text-red-400 transition-all shadow-sm"
              title="Close Fullscreen (Esc)"
            >
              <Minimize2 className="w-4 h-4" />
              <span>Exit Fullscreen</span>
              <kbd className="text-[10px] bg-red-950/80 px-1.5 py-0.5 rounded border border-red-800/60 font-mono">
                Esc
              </kbd>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setFullscreen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[rgb(var(--border-default))] bg-[rgb(var(--bg-base))] px-3 py-1.5 text-xs font-semibold text-[rgb(var(--text-secondary))] hover:bg-[rgb(var(--bg-inset))] hover:text-[rgb(var(--text-primary))] transition-colors"
              title="Enter True Fullscreen"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              <span>Fullscreen</span>
            </button>
          )}
        </div>
      </div>

      {/* Toolbar for Graph Canvas: Layout Presets & Quick Tools */}
      {viewMode === "graph" && (
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {/* Layout Style Switcher */}
          <div className="flex items-center gap-1 bg-slate-900 border border-slate-700/70 rounded-lg p-0.5">
            <button
              type="button"
              onClick={() => setGraphStyle("bento")}
              className={cn(
                "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors",
                graphStyle === "bento"
                  ? "bg-blue-600 text-white shadow-xs"
                  : "text-slate-400 hover:text-white"
              )}
              title="Relationship-aware 2D Bento diagram (Cmd ──► Handler ──► DTO)"
            >
              <LayoutGrid className="w-3.5 h-3.5" /> Architecture Flow (Bento 2D)
            </button>
            <button
              type="button"
              onClick={() => setGraphStyle("nodes")}
              className={cn(
                "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors",
                graphStyle === "nodes"
                  ? "bg-blue-600 text-white shadow-xs"
                  : "text-slate-400 hover:text-white"
              )}
              title="Interactive node-based architecture board"
            >
              <GitBranch className="w-3.5 h-3.5" /> Interactive Node Board
            </button>
            <button
              type="button"
              onClick={() => setGraphStyle("star")}
              className={cn(
                "inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-semibold transition-colors",
                graphStyle === "star"
                  ? "bg-slate-700 text-white shadow-xs"
                  : "text-slate-500 hover:text-slate-300"
              )}
              title="Legacy raw CLI star output"
            >
              Raw CLI
            </button>
          </div>

          {/* Quick Node Search */}
          <div className="relative flex-1 max-w-xs min-w-[14rem]">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              value={canvasSearch}
              onChange={(e) => setCanvasSearch(e.target.value)}
              placeholder="Search command, handler, DTO..."
              className="w-full pl-8 pr-3 py-1 text-xs rounded-lg border border-[rgb(var(--border-default))] bg-[rgb(var(--bg-inset))] text-[rgb(var(--text-primary))] focus:outline-none focus:border-[rgb(var(--accent-primary))]"
            />
          </div>

          {/* Zoom controls & Exports */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" className={btn} onClick={() => zoomBy(1.25)} aria-label="Zoom in">
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button type="button" className={btn} onClick={() => zoomBy(1 / 1.25)} aria-label="Zoom out">
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button type="button" className={btn} onClick={fit}>
              <Scan className="w-3.5 h-3.5" /> Fit
            </button>
            <button type="button" className={btn} onClick={() => setZoom(1)}>
              <RotateCcw className="w-3.5 h-3.5" /> 100%
            </button>
            <span className="text-xs font-mono text-[rgb(var(--text-muted))] px-1.5">
              {Math.round(view.k * 100)}%
            </span>

            <span className="mx-1 h-4 w-px bg-[rgb(var(--border-default))]" />

            <button
              type="button"
              className={cn(btn, showMinimap && "border-blue-500/40 text-blue-400 bg-blue-500/10")}
              onClick={() => setShowMinimap(!showMinimap)}
              title="Toggle Minimap"
            >
              <MapIcon className="w-3.5 h-3.5" /> Minimap
            </button>

            <span className="mx-1 h-4 w-px bg-[rgb(var(--border-default))]" />

            <button type="button" className={btn} onClick={exportSvg} disabled={!svg}>
              <Download className="w-3.5 h-3.5" /> SVG
            </button>
            <button type="button" className={btn} onClick={exportPng} disabled={!svg}>
              <ImageDown className="w-3.5 h-3.5" /> PNG
            </button>
            <button type="button" className={btn} onClick={copyMermaid}>
              <FileCode2 className="w-3.5 h-3.5" /> Mermaid
            </button>
          </div>
        </div>
      )}

      {/* ─── Mode 1A: Architecture Flow (Bento 2D or Star in Canvas) ─────────────── */}
      {viewMode === "graph" && graphStyle !== "nodes" && (
        <div className={cn("relative flex-1 flex flex-col", fullscreen ? "min-h-0" : "space-y-2")}>
          <div
            ref={frameRef}
            onWheel={onWheelZoom}
            onClick={handleCanvasClick}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              drag.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y };
            }}
            onPointerMove={(e) => {
              const d = drag.current;
              if (d) {
                setView((v) => ({ ...v, x: d.vx + e.clientX - d.x, y: d.vy + e.clientY - d.y }));
              }
            }}
            onPointerUp={() => {
              drag.current = null;
            }}
            className={cn(
              "relative overflow-hidden rounded-xl border border-[rgb(var(--border-default))] bg-[#080c18] cursor-grab active:cursor-grabbing touch-none select-none transition-colors",
              fullscreen ? "flex-1 min-h-0" : "h-[38rem]"
            )}
            role="img"
            aria-label="AstraFlow handler and mapping graph"
          >
            {/* Interactive Infinite Canvas Dot Grid Pattern */}
            <svg className="absolute inset-0 w-full h-full pointer-events-none opacity-35">
              <defs>
                <pattern
                  id="canvas-dot-grid"
                  x={view.x % (28 * view.k)}
                  y={view.y % (28 * view.k)}
                  width={28 * view.k}
                  height={28 * view.k}
                  patternUnits="userSpaceOnUse"
                >
                  <circle
                    cx={2 * view.k}
                    cy={2 * view.k}
                    r={1.2 * Math.min(1.4, Math.max(0.7, view.k))}
                    fill="#94a3b8"
                  />
                </pattern>
              </defs>
              <rect width="100%" height="100%" fill="url(#canvas-dot-grid)" />
            </svg>

            {/* Subtle Vignette for Visual Focus */}
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_50%,rgba(15,23,42,0)_0%,rgba(7,11,20,0.75)_100%)]" />

            {rendering && (
              <div className="absolute inset-0 z-10 flex items-center justify-center gap-2 bg-[rgb(var(--bg-inset))]/80 text-sm text-[rgb(var(--text-secondary))] backdrop-blur-xs">
                <Loader2 className="w-5 h-5 animate-spin text-[rgb(var(--accent-primary))]" />
                <span>Computing relationship-aware topology & layout…</span>
              </div>
            )}

            {error && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center bg-[rgb(var(--bg-inset))]">
                <div className="w-10 h-10 rounded-full bg-amber-500/10 flex items-center justify-center text-amber-500">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div className="max-w-md space-y-1">
                  <h4 className="text-sm font-semibold text-[rgb(var(--text-primary))]">
                    Graph Layout Notice
                  </h4>
                  <p className="text-xs text-[rgb(var(--text-muted))] line-clamp-3">
                    {error}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setActiveFilterModule("Venue")}
                    className="rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white"
                  >
                    Filter to Venue Module
                  </button>
                  <button
                    type="button"
                    onClick={() => setGraphStyle("nodes")}
                    className="rounded-lg border border-[rgb(var(--border-default))] px-3.5 py-1.5 text-xs font-medium text-[rgb(var(--text-primary))]"
                  >
                    Open Interactive Node Board
                  </button>
                </div>
              </div>
            )}

            {svg && !error && (
              <div
                style={{
                  transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})`,
                  transformOrigin: "0 0",
                }}
                className="absolute left-0 top-0 transition-transform duration-75"
                dangerouslySetInnerHTML={{ __html: svg }}
              />
            )}

            {/* Floating Minimap in bottom-right */}
            {showMinimap && svg && !error && (
              <div className="absolute bottom-4 right-4 z-20 w-44 h-28 bg-[#0b0f19]/90 border border-slate-700/80 rounded-xl overflow-hidden backdrop-blur-md shadow-2xl p-2 select-none pointer-events-auto">
                <div className="flex items-center justify-between text-[10px] text-slate-400 font-mono border-b border-slate-800 pb-1 mb-1">
                  <span>MINIMAP</span>
                  <span>{activeGraphData.shown} flows</span>
                </div>
                <div className="relative w-full h-20 bg-slate-950/70 rounded border border-slate-800 flex items-center justify-center overflow-hidden">
                  <div className="scale-[0.06] opacity-60 pointer-events-none origin-center" dangerouslySetInnerHTML={{ __html: svg }} />
                  <div className="absolute inset-2 border-2 border-emerald-400/70 rounded pointer-events-none animate-pulse" />
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center justify-between text-xs text-[rgb(var(--text-muted))] px-1">
            <span>
              Showing {activeGraphData.shown} architectural chains
              {activeGraphData.hidden > 0 ? ` (${activeGraphData.hidden} hidden by cap — select an Island above to focus)` : ""}
            </span>
            <span>2D Bento Flow: Request ──► Handler ──► Response DTO • Click any node to inspect</span>
          </div>
        </div>
      )}

      {/* ─── Mode 1B: Interactive Pro Node Board (Native Canvas Flow) ─────────────── */}
      {viewMode === "graph" && graphStyle === "nodes" && (
        <div className={cn("relative flex-1 flex flex-col bg-[#070b14] rounded-xl border border-slate-800 overflow-hidden", fullscreen ? "min-h-0" : "h-[38rem]")}>
          {/* Bento Feature Clusters Grid */}
          <div className="flex-1 overflow-y-auto p-5 space-y-6">
            {Object.entries(featureBentoGroups).map(([groupTitle, chains]) => (
              <div
                key={groupTitle}
                className="rounded-2xl border border-slate-800 bg-[#0a0f1d]/90 p-4 shadow-xl space-y-3"
              >
                <div className="flex items-center justify-between border-b border-slate-800/80 pb-2">
                  <h4 className="text-sm font-bold text-white flex items-center gap-2">
                    <span className="text-base">{MODULE_ICONS[chains[0]?.module] ?? "📦"}</span>
                    <span>{groupTitle}</span>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-400 border border-blue-500/20">
                      {chains.length} Flows
                    </span>
                  </h4>
                  <span className="text-[11px] font-mono text-slate-500">
                    CQRS Relational Chain
                  </span>
                </div>

                <div className="grid gap-3">
                  {chains.map((chain) => {
                    const isHovered = hoveredChainId === chain.id;
                    return (
                      <div
                        key={chain.id}
                        onMouseEnter={() => setHoveredChainId(chain.id)}
                        onMouseLeave={() => setHoveredChainId(null)}
                        className={cn(
                          "flex flex-wrap md:flex-nowrap items-center gap-2 p-3 rounded-xl border transition-all duration-150",
                          isHovered
                            ? "bg-slate-850 border-blue-500/60 shadow-lg shadow-blue-500/5"
                            : "bg-slate-900/70 border-slate-800/80 hover:border-slate-700"
                        )}
                      >
                        {/* 1. Request Card */}
                        <div
                          onClick={() => setInspectedItem(chain)}
                          className="flex-1 min-w-[13rem] p-2.5 rounded-lg bg-blue-950/30 border border-blue-500/30 cursor-pointer hover:border-blue-400 transition-colors"
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-mono font-bold text-blue-400 uppercase">
                              {chain.request.kind === "command" ? "⚡ Command" : "🔍 Query"}
                            </span>
                            <span className="text-[10px] text-slate-400">{chain.module}</span>
                          </div>
                          <div className="text-xs font-semibold text-white mt-1 truncate">
                            {chain.request.name}
                          </div>
                        </div>

                        {/* Arrow 1 */}
                        <div className="hidden md:flex items-center text-slate-600 px-1">
                          <ArrowRight className={cn("w-4 h-4 transition-colors", isHovered && "text-blue-400 animate-pulse")} />
                        </div>

                        {/* 2. Handler Card */}
                        <div
                          onClick={() => setInspectedItem(chain)}
                          className="flex-1 min-w-[15rem] p-2.5 rounded-lg bg-emerald-950/30 border border-emerald-500/30 cursor-pointer hover:border-emerald-400 transition-colors"
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-mono font-bold text-emerald-400 uppercase">
                              ⚙️ Handler
                            </span>
                            {chain.handler.line && (
                              <span className="text-[10px] font-mono text-emerald-500">
                                Line {chain.handler.line}
                              </span>
                            )}
                          </div>
                          <div className="text-xs font-semibold text-white mt-1 truncate">
                            {chain.handler.name}
                          </div>
                        </div>

                        {/* Arrow 2 */}
                        <div className="hidden md:flex items-center text-slate-600 px-1">
                          <ArrowRight className={cn("w-4 h-4 transition-colors", isHovered && "text-emerald-400 animate-pulse")} />
                        </div>

                        {/* 3. Response Card */}
                        <div
                          onClick={() => setInspectedItem(chain)}
                          className="flex-1 min-w-[13rem] p-2.5 rounded-lg bg-purple-950/30 border border-purple-500/30 cursor-pointer hover:border-purple-400 transition-colors"
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-mono font-bold text-purple-400 uppercase">
                              📄 Outcome
                            </span>
                            <span className="text-[10px] text-slate-500">Result&lt;T&gt;</span>
                          </div>
                          <div className="text-xs font-semibold text-white mt-1 truncate">
                            {chain.response.name}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}

            {filteredChains.length === 0 && (
              <div className="p-12 text-center text-slate-500 text-xs">
                No architectural flows found matching filter criteria.
              </div>
            )}
          </div>
        </div>
      )}

      {/* ─── Mode 2: CQRS Pipeline Flow Explorer (Super Workflow View) ─────────────── */}
      {viewMode === "pipeline" && (
        <div className="space-y-4">
          <div className="p-4 rounded-xl bg-slate-900/60 border border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Workflow className="w-4 h-4 text-emerald-400" />
                <span>AstraFlow 2.2.0 CQRS Execution Pipeline Flow</span>
              </h3>
              <p className="text-xs text-slate-400">
                End-to-end lifecycle: Inbound dispatch → Pipeline behaviors → Core execution → Outbox events → Projections
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs font-mono text-slate-400">
              <span className="px-2.5 py-1 rounded bg-slate-800 border border-slate-700">
                {pipelineFlow.inbound.length} Dispatches
              </span>
              <span className="px-2.5 py-1 rounded bg-slate-800 border border-slate-700">
                {pipelineFlow.core.length} Handlers
              </span>
              <span className="px-2.5 py-1 rounded bg-slate-800 border border-slate-700">
                {pipelineFlow.events.length} Events
              </span>
            </div>
          </div>

          {/* 5-Stage Interactive Pipeline Columns */}
          <div className="grid grid-cols-1 md:grid-cols-5 gap-3.5">
            {/* Stage 1: Inbound Dispatch */}
            <div className="flex flex-col bg-[#0b101d] rounded-xl border border-blue-500/30 overflow-hidden shadow-lg">
              <div className="p-3 bg-blue-500/10 border-b border-blue-500/20 flex items-center justify-between">
                <span className="text-xs font-bold text-blue-400 flex items-center gap-1.5">
                  <Radio className="w-3.5 h-3.5" /> 1. Inbound Dispatch
                </span>
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-blue-950 text-blue-300">
                  {pipelineFlow.inbound.length}
                </span>
              </div>
              <div className="p-2.5 space-y-2 max-h-[32rem] overflow-y-auto">
                {pipelineFlow.inbound.slice(0, 50).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setInspectedItem(item)}
                    className="w-full text-left p-2.5 rounded-lg bg-slate-900/80 border border-slate-800 hover:border-blue-500/50 hover:bg-slate-850 transition-all group"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-blue-500/15 text-blue-300 font-semibold">
                        {item.kind.toUpperCase()}
                      </span>
                      <span className="text-[10px] text-slate-500">{item.module}</span>
                    </div>
                    <div className="text-xs font-semibold text-slate-200 mt-1 truncate group-hover:text-blue-300">
                      {item.name}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* Stage 2: Pipeline Behaviors */}
            <div className="flex flex-col bg-[#0b101d] rounded-xl border border-purple-500/30 overflow-hidden shadow-lg">
              <div className="p-3 bg-purple-500/10 border-b border-purple-500/20 flex items-center justify-between">
                <span className="text-xs font-bold text-purple-400 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5" /> 2. Middleware
                </span>
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-purple-950 text-purple-300">
                  {pipelineFlow.behaviors.length}
                </span>
              </div>
              <div className="p-2.5 space-y-2 max-h-[32rem] overflow-y-auto">
                {pipelineFlow.behaviors.map((item) => (
                  <div
                    key={item.id}
                    className="p-2.5 rounded-lg bg-slate-900/80 border border-slate-800"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-purple-500/15 text-purple-300 font-semibold">
                        PIPELINE BEHAVIOR
                      </span>
                      <span className="text-[10px] text-slate-500">{item.module}</span>
                    </div>
                    <div className="text-xs font-semibold text-slate-200 mt-1">
                      {item.name}
                    </div>
                    <div className="text-[10px] font-mono text-purple-400 mt-1 truncate">
                      {item.signature}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Stage 3: Execution Core */}
            <div className="flex flex-col bg-[#0b101d] rounded-xl border border-emerald-500/30 overflow-hidden shadow-lg">
              <div className="p-3 bg-emerald-500/10 border-b border-emerald-500/20 flex items-center justify-between">
                <span className="text-xs font-bold text-emerald-400 flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5" /> 3. Core Handlers
                </span>
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-950 text-emerald-300">
                  {pipelineFlow.core.length}
                </span>
              </div>
              <div className="p-2.5 space-y-2 max-h-[32rem] overflow-y-auto">
                {pipelineFlow.core.slice(0, 50).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setInspectedItem(item)}
                    className="w-full text-left p-2.5 rounded-lg bg-slate-900/80 border border-slate-800 hover:border-emerald-500/50 hover:bg-slate-850 transition-all group"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-emerald-500/15 text-emerald-300 font-semibold">
                        {item.kind.toUpperCase()}
                      </span>
                      <span className="text-[10px] text-slate-500">{item.module}</span>
                    </div>
                    <div className="text-xs font-semibold text-slate-200 mt-1 truncate group-hover:text-emerald-300">
                      {item.name}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* Stage 4: Domain Events & Outbox */}
            <div className="flex flex-col bg-[#0b101d] rounded-xl border border-amber-500/30 overflow-hidden shadow-lg">
              <div className="p-3 bg-amber-500/10 border-b border-amber-500/20 flex items-center justify-between">
                <span className="text-xs font-bold text-amber-400 flex items-center gap-1.5">
                  <Boxes className="w-3.5 h-3.5" /> 4. Domain Outbox
                </span>
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-950 text-amber-300">
                  {pipelineFlow.events.length}
                </span>
              </div>
              <div className="p-2.5 space-y-2 max-h-[32rem] overflow-y-auto">
                {pipelineFlow.events.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setInspectedItem(item)}
                    className="w-full text-left p-2.5 rounded-lg bg-slate-900/80 border border-slate-800 hover:border-amber-500/50 hover:bg-slate-850 transition-all group"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-300 font-semibold">
                        EVENT HANDLER
                      </span>
                      <span className="text-[10px] text-slate-500">{item.module}</span>
                    </div>
                    <div className="text-xs font-semibold text-slate-200 mt-1 truncate group-hover:text-amber-300">
                      {item.name}
                    </div>
                  </button>
                ))}
                {pipelineFlow.events.length === 0 && (
                  <p className="text-xs text-slate-500 text-center py-6">No event handlers in active scope</p>
                )}
              </div>
            </div>

            {/* Stage 5: Projections & Read Models */}
            <div className="flex flex-col bg-[#0b101d] rounded-xl border border-cyan-500/30 overflow-hidden shadow-lg">
              <div className="p-3 bg-cyan-500/10 border-b border-cyan-500/20 flex items-center justify-between">
                <span className="text-xs font-bold text-cyan-400 flex items-center gap-1.5">
                  <Database className="w-3.5 h-3.5" /> 5. Projections
                </span>
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-cyan-950 text-cyan-300">
                  {pipelineFlow.projections.length}
                </span>
              </div>
              <div className="p-2.5 space-y-2 max-h-[32rem] overflow-y-auto">
                {pipelineFlow.projections.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setInspectedItem(item)}
                    className="w-full text-left p-2.5 rounded-lg bg-slate-900/80 border border-slate-800 hover:border-cyan-500/50 hover:bg-slate-850 transition-all group"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-cyan-500/15 text-cyan-300 font-semibold">
                        PROJECTION
                      </span>
                      <span className="text-[10px] text-slate-500">{item.module}</span>
                    </div>
                    <div className="text-xs font-semibold text-slate-200 mt-1 truncate group-hover:text-cyan-300">
                      {item.name}
                    </div>
                  </button>
                ))}
                {pipelineFlow.projections.length === 0 && (
                  <p className="text-xs text-slate-500 text-center py-6">No projections in active scope</p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ─── Mode 3: Enterprise Architectural Hierarchy Tree Explorer ──────────────── */}
      {viewMode === "tree" && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-[rgb(var(--bg-surface))] rounded-xl border border-[rgb(var(--border-default))] p-3">
            <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[16rem]">
              <div className="relative flex-1 min-w-[14rem]">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[rgb(var(--text-muted))]" />
                <input
                  type="text"
                  placeholder="Search classes, handlers, commands..."
                  value={treeQuery}
                  onChange={(e) => setTreeQuery(e.target.value)}
                  className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-[rgb(var(--border-default))] bg-[rgb(var(--bg-inset))] text-[rgb(var(--text-primary))] placeholder:text-[rgb(var(--text-muted))] focus:outline-none focus:border-[rgb(var(--accent-primary))]"
                />
              </div>

              <select
                value={treeTypeFilter}
                onChange={(e) => setTreeTypeFilter(e.target.value)}
                className="rounded-lg border border-[rgb(var(--border-default))] bg-[rgb(var(--bg-inset))] px-3 py-1.5 text-xs text-[rgb(var(--text-primary))]"
              >
                <option value="all">All Sections</option>
                {sections.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.items})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-xs text-[rgb(var(--text-muted))] font-mono">
                {Object.values(filteredTreeModules).reduce((acc: number, items: ParsedGraphItem[]) => acc + items.length, 0)} items in{" "}
                {Object.keys(filteredTreeModules).length} modules
              </span>
              <button
                type="button"
                onClick={expandAll}
                className="text-xs text-[rgb(var(--accent-primary))] hover:underline px-2 py-1 font-medium"
              >
                Expand all
              </button>
              <button
                type="button"
                onClick={collapseAll}
                className="text-xs text-[rgb(var(--text-muted))] hover:underline px-2 py-1 font-medium"
              >
                Collapse all
              </button>
            </div>
          </div>

          <div className="space-y-3">
            {(Object.entries(filteredTreeModules) as [string, ParsedGraphItem[]][]).map(([mod, items]) => {
              const isExpanded = !expandedModules.has(mod);
              const icon = MODULE_ICONS[mod] ?? "📦";
              return (
                <div
                  key={mod}
                  className="rounded-xl border border-[rgb(var(--border-default))] bg-[rgb(var(--bg-surface))] overflow-hidden transition-all shadow-xs"
                >
                  <button
                    type="button"
                    onClick={() => toggleModule(mod)}
                    className="w-full flex items-center justify-between p-3.5 bg-[rgb(var(--bg-inset))] hover:bg-[rgb(var(--bg-inset))]/80 transition-colors text-left"
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="text-base">{icon}</span>
                      <span className="text-sm font-bold text-[rgb(var(--text-primary))]">{mod}</span>
                      <span className="rounded-full bg-[rgb(var(--bg-surface))] border border-[rgb(var(--border-default))] px-2 py-0.5 text-[11px] font-mono text-[rgb(var(--text-muted))]">
                        {items.length}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 text-xs text-[rgb(var(--text-muted))]">
                      <span className="font-mono">
                        {Array.from(new Set(items.map((i: ParsedGraphItem) => i.section)))
                          .map((sec: string) => `${items.filter((i: ParsedGraphItem) => i.section === sec).length}${sec[0]}`)
                          .join(" • ")}
                      </span>
                      {isExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                    </div>
                  </button>

                  {isExpanded && (
                    <div className="p-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {items.map((it: ParsedGraphItem) => (
                        <div
                          key={it.id}
                          className="group relative rounded-lg border border-[rgb(var(--border-subtle))] bg-[rgb(var(--bg-inset))] p-3 hover:border-[rgb(var(--accent-primary))] transition-all"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="font-semibold text-xs text-[rgb(var(--text-primary))] truncate font-mono">
                              {it.className} {it.line ? `:${it.line}` : ""}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard.writeText(it.className);
                                toast.success("Copied to clipboard");
                              }}
                              className="opacity-0 group-hover:opacity-100 text-[rgb(var(--text-muted))] hover:text-[rgb(var(--text-primary))] transition-opacity"
                              title="Copy element name"
                            >
                              <Copy className="w-3 h-3" />
                            </button>
                          </div>
                          <div className="flex items-center gap-2 mt-1.5">
                            <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-[rgb(var(--bg-surface))] text-[rgb(var(--text-muted))] font-medium border border-[rgb(var(--border-subtle))]">
                              {it.section}
                            </span>
                            <span className="text-[11px] text-[rgb(var(--text-muted))] truncate">
                              {it.rawType}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ─── Mode 4: Mermaid Source Inspector ──────────────────────────────────────── */}
      {viewMode === "source" && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs text-[rgb(var(--text-muted))] font-mono">
              Relationship-Aware Mermaid Graph Source ({activeGraphData.text.split(/\r?\n/).length} lines)
            </span>
            <button type="button" className={btn} onClick={copyMermaid}>
              <Copy className="w-3.5 h-3.5" /> Copy source
            </button>
          </div>
          <pre className="rounded-xl border border-[rgb(var(--border-default))] bg-[rgb(var(--bg-inset))] p-4 font-mono text-xs text-[rgb(var(--text-secondary))] overflow-x-auto max-h-[38rem]">
            {activeGraphData.text}
          </pre>
        </div>
      )}

      {/* ─── Element Inspector Drawer (Flyout on Click) ────────────────────────────── */}
      {inspectedItem && (
        <div className="absolute right-0 top-0 bottom-0 z-30 w-84 md:w-96 bg-[#0a0f1d]/95 backdrop-blur-md border-l border-slate-700/80 shadow-2xl flex flex-col justify-between p-5 text-slate-200 animate-in slide-in-from-right duration-200">
          <div className="space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-blue-500/15 border border-blue-500/30 text-blue-400 font-bold">
                  {"request" in inspectedItem
                    ? inspectedItem.request.kind.toUpperCase()
                    : "rawType" in inspectedItem
                    ? inspectedItem.rawType
                    : inspectedItem.kind}
                </span>
                <h3 className="text-base font-bold text-white mt-1 break-all">
                  {"request" in inspectedItem
                    ? inspectedItem.handler.name
                    : "className" in inspectedItem
                    ? inspectedItem.className
                    : inspectedItem.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setInspectedItem(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between py-1.5 border-b border-slate-800">
                <span className="text-slate-400">Architectural Module:</span>
                <span className="font-semibold text-slate-200 flex items-center gap-1">
                  <span>{MODULE_ICONS[inspectedItem.module] ?? "📦"}</span>
                  <span>{inspectedItem.module}</span>
                </span>
              </div>

              {"feature" in inspectedItem && (
                <div className="flex items-center justify-between py-1.5 border-b border-slate-800">
                  <span className="text-slate-400">Feature Lifecycle:</span>
                  <span className="font-mono text-purple-400 font-semibold">{inspectedItem.feature}</span>
                </div>
              )}

              {"request" in inspectedItem && (
                <div className="space-y-1.5 py-1.5 border-b border-slate-800">
                  <span className="text-slate-400 text-[11px]">CQRS Inbound Contract:</span>
                  <div className="p-2 rounded bg-slate-950 font-mono text-[11px] text-blue-300 border border-slate-800">
                    {inspectedItem.request.name}
                  </div>
                </div>
              )}

              {"response" in inspectedItem && (
                <div className="space-y-1.5 py-1.5 border-b border-slate-800">
                  <span className="text-slate-400 text-[11px]">Outcome / Return DTO:</span>
                  <div className="p-2 rounded bg-slate-950 font-mono text-[11px] text-emerald-300 border border-slate-800">
                    {inspectedItem.response.name}
                  </div>
                </div>
              )}

              {("line" in inspectedItem && inspectedItem.line) && (
                <div className="flex items-center justify-between py-1.5 border-b border-slate-800">
                  <span className="text-slate-400">Declaration Line:</span>
                  <span className="font-mono text-emerald-400">Line {inspectedItem.line}</span>
                </div>
              )}

              {("file" in inspectedItem && inspectedItem.file) && (
                <div className="space-y-1 pt-1">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400 text-[11px]">File Location:</span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(inspectedItem.file!);
                        toast.success("Path copied");
                      }}
                      className="text-[10px] text-blue-400 hover:underline flex items-center gap-1"
                    >
                      <Copy className="w-3 h-3" /> Copy
                    </button>
                  </div>
                  <div className="p-2 rounded bg-slate-950 text-[11px] font-mono text-slate-300 break-all border border-slate-800">
                    {inspectedItem.file}
                  </div>
                  <a
                    href={`vscode://file/${inspectedItem.file}`}
                    className="inline-flex items-center gap-1.5 text-xs text-blue-400 hover:underline pt-1"
                  >
                    <ExternalLink className="w-3.5 h-3.5" /> Open in IDE (VS Code)
                  </a>
                </div>
              )}
            </div>
          </div>

          <div className="pt-4 border-t border-slate-800 flex items-center justify-between">
            <button
              type="button"
              onClick={() => {
                if ("className" in inspectedItem || "handler" in inspectedItem) {
                  jumpToNode(inspectedItem as any);
                }
              }}
              className="w-full py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold text-xs shadow-md transition-colors"
            >
              Center & Focus Node
            </button>
          </div>
        </div>
      )}
    </div>
  );

  // If in fullscreen, portal to document.body to sit above sidebar, header, and entire application layout!
  if (fullscreen && typeof document !== "undefined") {
    return createPortal(content, document.body);
  }

  return content;
}
