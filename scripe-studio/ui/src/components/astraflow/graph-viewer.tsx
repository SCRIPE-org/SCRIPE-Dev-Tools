"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, Copy, Maximize2, Minimize2, ZoomIn, ZoomOut, Scan, ImageDown, FileCode2, Loader2, AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { downloadBlob, downloadText, filterGraph, listGraphSections } from "./af-types";

const CAPS = [100, 250, 500, 1000] as const;

/** Reads the active Studio theme (CSS variables, "r g b" triplets) so the graph follows every theme. */
function readTheme() {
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

interface Props {
  /** Mermaid text exactly as printed by `astraflow graph --format mermaid`. */
  source: string;
  /** Raw DOT text when available, enabling a .dot download. */
  dotSource?: string;
}

export function GraphViewer({ source, dotSource }: Props) {
  const sections = useMemo(() => listGraphSections(source), [source]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [cap, setCap] = useState<number>(250);
  const [svg, setSvg] = useState<string>("");
  const [error, setError] = useState<string>("");
  const [rendering, setRendering] = useState(false);
  const [theme, setTheme] = useState<Theme | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const frameRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; vx: number; vy: number } | null>(null);
  const renderId = useRef(0);

  // Default selection: every section except the very large ones, so the first render is fast.
  useEffect(() => {
    const small = sections.filter((s) => s.items <= 150).map((s) => s.id);
    setSelected(new Set(small.length > 0 ? small : sections.map((s) => s.id)));
  }, [sections]);

  // Follow theme changes (Theme Lab switches CSS variables / attributes on <html>).
  useEffect(() => {
    setTheme(readTheme());
    const observer = new MutationObserver(() => setTheme(readTheme()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style", "data-theme"] });
    return () => observer.disconnect();
  }, []);

  const filtered = useMemo(() => filterGraph(source, selected, cap), [source, selected, cap]);

  useEffect(() => {
    if (!theme || selected.size === 0) { setSvg(""); return; }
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
          maxEdges: 20000,
          maxTextSize: 5_000_000,
          // htmlLabels off keeps text as real SVG text, so PNG export is not blocked by foreignObject.
          flowchart: { htmlLabels: false, useMaxWidth: false, curve: "basis" },
          themeVariables: {
            background: theme.surface,
            primaryColor: theme.inset,
            primaryTextColor: theme.text,
            primaryBorderColor: theme.accent,
            lineColor: theme.muted,
            secondaryColor: theme.surface,
            tertiaryColor: theme.surface,
            clusterBkg: theme.surface,
            clusterBorder: theme.border,
            fontFamily: "ui-sans-serif, system-ui, sans-serif",
          },
        });
        const out = await mermaid.render(`af-graph-${myId}`, filtered.text);
        if (myId === renderId.current) { setSvg(out.svg); setView({ x: 0, y: 0, k: 1 }); }
      } catch (e: any) {
        if (myId === renderId.current) { setSvg(""); setError(String(e?.message ?? e)); }
      } finally {
        if (myId === renderId.current) setRendering(false);
      }
    })();
  }, [filtered.text, theme, selected.size]);

  const fit = useCallback(() => {
    const frame = frameRef.current;
    const svgEl = frame?.querySelector("svg");
    if (!frame || !svgEl) return;
    const w = Number.parseFloat(svgEl.getAttribute("width") ?? "") || svgEl.getBoundingClientRect().width;
    const h = Number.parseFloat(svgEl.getAttribute("height") ?? "") || svgEl.getBoundingClientRect().height;
    if (!w || !h) return;
    const k = Math.min(frame.clientWidth / w, frame.clientHeight / h, 1);
    setView({ k, x: (frame.clientWidth - w * k) / 2, y: (frame.clientHeight - h * k) / 2 });
  }, []);

  useEffect(() => { if (svg) requestAnimationFrame(fit); }, [svg, fullscreen, fit]);

  const toggle = (id: string) => setSelected((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const onWheel = (e: React.WheelEvent) => {
    const frame = frameRef.current;
    if (!frame) return;
    const rect = frame.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    setView((v) => {
      const k = Math.min(8, Math.max(0.05, v.k * (e.deltaY < 0 ? 1.12 : 1 / 1.12)));
      return { k, x: px - ((px - v.x) / v.k) * k, y: py - ((py - v.y) / v.k) * k };
    });
  };

  const zoomBy = (factor: number) => setView((v) => ({ ...v, k: Math.min(8, Math.max(0.05, v.k * factor)) }));

  const exportSvg = () => {
    if (!svg) return;
    downloadText("astraflow-graph.svg", svg, "image/svg+xml");
  };

  const exportPng = async () => {
    if (!svg || !theme) return;
    try {
      const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
      const el = doc.documentElement;
      const w = Number.parseFloat(el.getAttribute("width") ?? "") || 1600;
      const h = Number.parseFloat(el.getAttribute("height") ?? "") || 900;
      el.setAttribute("xmlns", "http://www.w3.org/2000/svg");
      const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(el)], { type: "image/svg+xml;charset=utf-8" }));
      const img = new Image();
      await new Promise<void>((resolve, reject) => { img.onload = () => resolve(); img.onerror = () => reject(new Error("Could not rasterize the graph")); img.src = url; });
      const scale = Math.min(3, 12000 / Math.max(w, h));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(w * scale);
      canvas.height = Math.round(h * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas is not available");
      ctx.fillStyle = theme.surface;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      canvas.toBlob((blob) => {
        if (!blob) { toast.error("PNG export failed"); return; }
        downloadBlob("astraflow-graph.png", blob);
      }, "image/png");
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  const btn = "inline-flex items-center gap-1.5 rounded-lg border border-[rgb(var(--border-default))] px-2.5 py-1.5 text-xs text-[rgb(var(--text-primary))] hover:bg-[rgb(var(--bg-inset))] disabled:opacity-40";

  return (
    <div className={cn("space-y-3", fullscreen && "fixed inset-0 z-50 bg-[rgb(var(--bg-primary))] p-4 overflow-auto")}>
      {/* Controls */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Sections shown in the graph">
          {sections.map((s) => (
            <button key={s.id} type="button" aria-pressed={selected.has(s.id)} onClick={() => toggle(s.id)}
              className={cn("rounded-full border px-3 py-1 text-xs transition-colors",
                selected.has(s.id)
                  ? "border-[rgb(var(--accent-primary))] bg-[rgb(var(--accent-primary))]/15 text-[rgb(var(--text-primary))] font-semibold"
                  : "border-[rgb(var(--border-default))] text-[rgb(var(--text-secondary))]")}>
              {s.name} <span className="opacity-70">{s.items}</span>
            </button>
          ))}
        </div>
        <label className="ml-auto flex items-center gap-2 text-xs text-[rgb(var(--text-secondary))]">
          Max items per section
          <select value={cap} onChange={(e) => setCap(Number(e.target.value))}
            className="rounded-md border border-[rgb(var(--border-default))] bg-[rgb(var(--bg-base))] px-2 py-1 text-xs text-[rgb(var(--text-primary))]">
            {CAPS.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={btn} onClick={() => zoomBy(1.25)} aria-label="Zoom in"><ZoomIn className="w-3.5 h-3.5" /></button>
        <button type="button" className={btn} onClick={() => zoomBy(1 / 1.25)} aria-label="Zoom out"><ZoomOut className="w-3.5 h-3.5" /></button>
        <button type="button" className={btn} onClick={fit}><Scan className="w-3.5 h-3.5" /> Fit</button>
        <button type="button" className={btn} onClick={() => setFullscreen((f) => !f)}>
          {fullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />} {fullscreen ? "Exit" : "Fullscreen"}
        </button>
        <span className="mx-1 h-5 w-px bg-[rgb(var(--border-default))]" />
        <button type="button" className={btn} onClick={exportSvg} disabled={!svg}><Download className="w-3.5 h-3.5" /> SVG</button>
        <button type="button" className={btn} onClick={exportPng} disabled={!svg}><ImageDown className="w-3.5 h-3.5" /> PNG</button>
        <button type="button" className={btn} onClick={() => downloadText("astraflow-graph.mmd", filtered.text)}><FileCode2 className="w-3.5 h-3.5" /> Mermaid</button>
        <button type="button" className={btn} onClick={() => downloadText("astraflow-graph-full.mmd", source)}><FileCode2 className="w-3.5 h-3.5" /> Full .mmd</button>
        {dotSource && <button type="button" className={btn} onClick={() => downloadText("astraflow-graph.dot", dotSource)}><FileCode2 className="w-3.5 h-3.5" /> DOT</button>}
        <button type="button" className={btn} onClick={() => navigator.clipboard.writeText(filtered.text).then(() => toast.success("Mermaid copied"))}><Copy className="w-3.5 h-3.5" /> Copy</button>
        <span className="ml-auto text-xs text-[rgb(var(--text-muted))]">
          {filtered.shown} nodes shown{filtered.hidden > 0 ? `, ${filtered.hidden} hidden by the cap` : ""} · scroll to zoom, drag to pan
        </span>
      </div>

      {/* Canvas */}
      <div ref={frameRef} onWheel={onWheel}
        onPointerDown={(e) => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y }; }}
        onPointerMove={(e) => { const d = drag.current; if (d) setView((v) => ({ ...v, x: d.vx + e.clientX - d.x, y: d.vy + e.clientY - d.y })); }}
        onPointerUp={() => { drag.current = null; }}
        className={cn("relative overflow-hidden rounded-lg border border-[rgb(var(--border-default))] bg-[rgb(var(--bg-inset))] cursor-grab active:cursor-grabbing touch-none",
          fullscreen ? "h-[calc(100vh-10rem)]" : "h-[32rem]")}
        role="img" aria-label="AstraFlow handler and mapping graph">
        {rendering && <div className="absolute inset-0 z-10 flex items-center justify-center gap-2 text-sm text-[rgb(var(--text-secondary))]"><Loader2 className="w-4 h-4 animate-spin" /> Rendering graph…</div>}
        {selected.size === 0 && <div className="absolute inset-0 flex items-center justify-center text-sm text-[rgb(var(--text-muted))]">Select at least one section.</div>}
        {error && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center">
            <AlertTriangle className="w-5 h-5 text-red-500" />
            <p className="text-sm text-[rgb(var(--text-primary))]">The graph could not be drawn.</p>
            <p className="max-w-xl text-xs text-[rgb(var(--text-muted))]">{error}. Lower the item cap or deselect large sections. The Mermaid and DOT downloads still contain the full graph.</p>
          </div>
        )}
        {svg && (
          <div style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})`, transformOrigin: "0 0" }}
            className="absolute left-0 top-0" dangerouslySetInnerHTML={{ __html: svg }} />
        )}
      </div>
    </div>
  );
}
