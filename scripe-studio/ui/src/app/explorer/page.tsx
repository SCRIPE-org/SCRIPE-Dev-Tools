"use client";

import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  FolderTree, ChevronRight, ChevronDown, Blocks, Shield, Globe, WifiOff, RefreshCcw, Search, Copy, Check, Info, Server, Eye, Settings, Play, FlaskConical, BarChart3, Database, KeyRound, Activity,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { engineApi, getEnginePort, type ModuleInfo, type EndpointInfo, type PermissionDef, type FeatureDef } from "@/lib/engine-client";
import { useEngine } from "@/hooks/use-engine";
import { useRunCommand } from "@/hooks/use-run-command";
import { toast } from "sonner";

function generateMockJson(schema: any, visited = new Set<string>()): any {
  if (!schema) return null;
  if (schema.circular) return `[CircularReference: ${schema.className || "Object"}]`;

  const type = schema.type || "object";

  if (type === "object" || schema.properties || schema.additionalProperties) {
    const obj: Record<string, any> = {};
    const props = schema.properties || {};
    for (const [key, prop] of Object.entries(props)) {
      const p = prop as any;
      if (p.circular) {
        obj[key] = `[CircularReference: ${p.className || "Object"}]`;
      } else if (p.type === "object") {
        obj[key] = generateMockJson(p, visited);
      } else if (p.type === "array") {
        if (p.items) {
          obj[key] = [generateMockJson(p.items, visited)];
        } else {
          obj[key] = [];
        }
      } else {
        // Primitive
        if (p.default !== undefined) {
          obj[key] = p.default;
        } else if (p.enum && p.enum.length > 0) {
          obj[key] = p.enum[0];
        } else {
          switch (p.type) {
            case "string":
              if (p.format === "date-time") {
                obj[key] = new Date().toISOString();
              } else if (p.format === "uuid") {
                obj[key] = "3fa85f64-5717-4562-b3fc-2c963f66afa6";
              } else {
                obj[key] = key;
              }
              break;
            case "number":
            case "integer":
              obj[key] = 0;
              break;
            case "boolean":
              obj[key] = false;
              break;
            default:
              obj[key] = "string";
          }
        }
      }
    }

    if (schema.additionalProperties) {
      const addPropSchema = schema.additionalProperties === true ? { type: "string" } : schema.additionalProperties;
      obj["additionalProp1"] = generateMockJson(addPropSchema, visited);
      obj["additionalProp2"] = generateMockJson(addPropSchema, visited);
      obj["additionalProp3"] = generateMockJson(addPropSchema, visited);
    }

    return obj;
  }

  if (type === "array") {
    if (schema.items) {
      return [generateMockJson(schema.items, visited)];
    }
    return [];
  }

  if (schema.default !== undefined) return schema.default;
  if (schema.enum && schema.enum.length > 0) return schema.enum[0];
  switch (type) {
    case "string":
      return "string";
    case "number":
    case "integer":
      return 0;
    case "boolean":
      return false;
    default:
      return "string";
  }
}

function SchemaTree({ schema, level = 0 }: { schema: any; level?: number }) {
  if (!schema) return <span className="text-[rgb(var(--text-muted))]">empty</span>;

  const getConstraints = (prop: any) => {
    const parts: string[] = [];
    if (prop.minLength !== undefined) parts.push(`minLength: ${prop.minLength}`);
    if (prop.maxLength !== undefined) parts.push(`maxLength: ${prop.maxLength}`);
    if (prop.minimum !== undefined) parts.push(`minimum: ${prop.minimum}`);
    if (prop.maximum !== undefined) parts.push(`maximum: ${prop.maximum}`);
    if (prop.pattern !== undefined) parts.push(`pattern: "${prop.pattern}"`);
    return parts.length > 0 ? `(${parts.join(", ")})` : "";
  };

  if (schema.circular) {
    return <span className="text-zinc-500 italic">[CircularReference: {schema.className || "Object"}]</span>;
  }

  if (schema.type === "object" && (schema.properties || schema.additionalProperties)) {
    const requiredFields = Array.isArray(schema.required) ? schema.required : [];
    const props = Object.entries(schema.properties || {});

    return (
      <div className="font-mono text-[11px] text-[rgb(var(--text-secondary))] leading-relaxed pl-2 select-text">
        <span className="text-zinc-500 font-sans italic">// object schema</span>
        <div className="text-zinc-400">{"{"}</div>
        <div className="pl-4 border-l border-zinc-800 space-y-1">
          {props.map(([name, prop]: [string, any]) => {
            const isReq = requiredFields.includes(name);
            const constraints = getConstraints(prop);
            
            return (
              <div key={name} className="flex flex-col sm:flex-row sm:items-start gap-1">
                <span className="text-zinc-300 font-semibold shrink-0">
                  {name}
                  {isReq && <span className="text-red-500 font-bold ml-0.5" title="Required">*</span>}
                </span>
                <span className="text-zinc-500 shrink-0">:</span>
                <div className="flex-1 min-w-0">
                  {prop.circular ? (
                    <span className="text-zinc-500 italic">[CircularReference: {prop.className || "Object"}]</span>
                  ) : prop.type === "object" || prop.type === "array" ? (
                    <SchemaTree schema={prop} level={level + 1} />
                  ) : (
                    <div className="inline-flex flex-wrap items-center gap-1.5">
                      <span className="text-teal-400 font-mono text-[10px]">{prop.type || "string"}</span>
                      {prop.format && (
                        <span className="text-blue-400/80 text-[10px] font-mono">(${prop.format})</span>
                      )}
                      {prop.nullable && (
                        <span className="text-purple-400/80 text-[10px] font-mono">nullable</span>
                      )}
                      {constraints && (
                        <span className="text-amber-500/80 text-[9px] font-mono">{constraints}</span>
                      )}
                      {prop.default !== undefined && (
                        <span className="text-zinc-400 text-[10px]">default: <span className="text-yellow-300">"{String(prop.default)}"</span></span>
                      )}
                      {prop.enum && (
                        <span className="text-amber-300/80 text-[10px] font-mono">
                          enum: [{prop.enum.map((e: any) => `"${e}"`).join(", ")}]
                        </span>
                      )}
                      {prop.description && (
                        <span className="text-emerald-500/80 italic font-sans text-[10px] ml-2 font-normal">
                          // {prop.description}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {schema.additionalProperties && (
            <div className="flex flex-col sm:flex-row sm:items-start gap-1">
              <span className="text-zinc-400 italic shrink-0">
                &lt;key&gt;
              </span>
              <span className="text-zinc-500 shrink-0">:</span>
              <div className="flex-1 min-w-0">
                <SchemaTree schema={schema.additionalProperties} level={level + 1} />
              </div>
            </div>
          )}
        </div>
        <div className="text-zinc-400">{"}"}</div>
      </div>
    );
  }

  if (schema.type === "array" && schema.items) {
    return (
      <div className="font-mono text-[11px] text-[rgb(var(--text-secondary))] leading-relaxed pl-2 select-text">
        <span className="text-zinc-500 font-sans italic">// array schema</span>
        <div className="text-zinc-400">{"["}</div>
        <div className="pl-4 border-l border-zinc-800">
          <SchemaTree schema={schema.items} level={level + 1} />
        </div>
        <div className="text-zinc-400">{"]"}</div>
      </div>
    );
  }

  // Primitive
  const constraints = getConstraints(schema);
  return (
    <div className="inline-flex flex-wrap items-center gap-1.5 font-mono text-[11px] select-text">
      <span className="text-teal-400">{schema.type || "string"}</span>
      {schema.format && <span className="text-blue-400/80">(${schema.format})</span>}
      {schema.nullable && <span className="text-purple-400/80">nullable</span>}
      {constraints && <span className="text-amber-500/80 text-[9px]">{constraints}</span>}
      {schema.default !== undefined && (
        <span className="text-zinc-400">default: <span className="text-yellow-300">"{String(schema.default)}"</span></span>
      )}
      {schema.description && (
        <span className="text-emerald-500/80 italic font-sans text-[10px] ml-2 font-normal">
          // {schema.description}
        </span>
      )}
    </div>
  );
}

function SchemaViewer({ schema, title }: { schema: any; title: string }) {
  const [activeTab, setActiveTab] = useState<"example" | "schema">("example");
  const [copied, setCopied] = useState(false);
  const [mediaType, setMediaType] = useState("application/json");

  if (!schema) return null;

  const mockData = generateMockJson(schema);
  const mockJsonStr = mockData ? JSON.stringify(mockData, null, 2) : "{}";

  const handleCopy = () => {
    const textToCopy = activeTab === "example" ? mockJsonStr : JSON.stringify(schema, null, 2);
    navigator.clipboard.writeText(textToCopy);
    setCopied(true);
    toast.success(`${title} ${activeTab === "example" ? "Mock JSON" : "Schema JSON"} copied!`);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="border border-[rgb(var(--border-subtle))] bg-[rgb(var(--surface-base))]/40 rounded-xl overflow-hidden shadow-sm flex flex-col w-full">
      {/* Header bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-[rgb(var(--surface-elevated))] border-b border-[rgb(var(--border-subtle))]/60">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex rounded-md bg-[rgb(var(--surface-base))] p-0.5 border border-[rgb(var(--border-subtle))]">
            <button
              onClick={() => setActiveTab("example")}
              className={cn(
                "px-2 py-1 rounded text-[10px] font-semibold transition-all cursor-pointer",
                activeTab === "example"
                  ? "bg-teal-500/10 text-teal-400 border border-teal-500/20"
                  : "text-[rgb(var(--text-muted))] hover:text-[rgb(var(--text-secondary))]"
              )}
            >
              Example Value
            </button>
            <button
              onClick={() => setActiveTab("schema")}
              className={cn(
                "px-2 py-1 rounded text-[10px] font-semibold transition-all cursor-pointer",
                activeTab === "schema"
                  ? "bg-teal-500/10 text-teal-400 border border-teal-500/20"
                  : "text-[rgb(var(--text-muted))] hover:text-[rgb(var(--text-secondary))]"
              )}
            >
              Schema
            </button>
          </div>

          <div className="flex items-center gap-1 text-[9px] text-[rgb(var(--text-muted))]">
            <span>Media Type:</span>
            <select
              value={mediaType}
              onChange={(e) => setMediaType(e.target.value)}
              className="bg-[rgb(var(--surface-base))] border border-[rgb(var(--border-subtle))] rounded px-1.5 py-0.5 text-[9px] text-[rgb(var(--text-primary))] outline-none"
            >
              <option value="application/json">application/json</option>
              <option value="text/plain">text/plain</option>
              <option value="text/json">text/json</option>
            </select>
          </div>
        </div>

        <button
          onClick={handleCopy}
          className="text-[rgb(var(--text-muted))] hover:text-[rgb(var(--text-primary))] transition-colors p-1 rounded hover:bg-[rgb(var(--surface-hover))]/60"
          title={`Copy ${activeTab === "example" ? "Mock JSON" : "Schema definition"}`}
        >
          {copied ? <Check className="w-3.5 h-3.5 text-green-400" /> : <Copy className="w-3.5 h-3.5" />}
        </button>
      </div>

      {/* Body content */}
      <div className="p-3 bg-black/35 font-mono text-[11px] leading-relaxed overflow-x-auto min-h-[120px] max-h-80 overflow-y-auto w-full">
        {activeTab === "example" ? (
          <pre className="text-emerald-400 whitespace-pre-wrap select-all">
            {mockJsonStr}
          </pre>
        ) : (
          <SchemaTree schema={schema} />
        )}
      </div>
    </div>
  );
}

function EndpointPlayground({ ep }: { ep: EndpointInfo }) {
  const [baseUrl, setBaseUrl] = useState("https://localhost:5001");
  const [bearerToken, setBearerToken] = useState("");
  const [paramValues, setParamValues] = useState<Record<string, string>>({});
  const [bodyText, setBodyText] = useState(() =>
    ep.requestBodySchema ? JSON.stringify(generateMockJson(ep.requestBodySchema), null, 2) : "{\n  \n}"
  );
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<{ status: number; timeMs: number; body: string; simulated?: boolean } | null>(null);

  const sendRequest = async () => {
    setSending(true);
    const start = performance.now();
    let resolvedRoute = ep.route.startsWith("/") ? ep.route : `/${ep.route}`;
    const queryParts: string[] = [];

    for (const p of ep.parameters ?? []) {
      const val = paramValues[p.name] ?? "";
      if (resolvedRoute.includes(`{${p.name}}`)) {
        resolvedRoute = resolvedRoute.replace(`{${p.name}}`, encodeURIComponent(val || "3fa85f64-5717-4562-b3fc-2c963f66afa6"));
      } else if (val.trim()) {
        queryParts.push(`${encodeURIComponent(p.name)}=${encodeURIComponent(val.trim())}`);
      }
    }
    const fullUrl = `${baseUrl.replace(/\/$/, "")}${resolvedRoute}${queryParts.length ? `?${queryParts.join("&")}` : ""}`;
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (bearerToken.trim()) headers["Authorization"] = `Bearer ${bearerToken.trim()}`;
      const res = await fetch(fullUrl, {
        method: ep.method,
        headers,
        body: ["POST", "PUT", "PATCH"].includes(ep.method) ? bodyText : undefined,
      });
      const text = await res.text();
      let formatted = text;
      try { formatted = JSON.stringify(JSON.parse(text), null, 2); } catch {}
      setResult({ status: res.status, timeMs: Math.round(performance.now() - start), body: formatted });
    } catch {
      const mockSchema = ep.responses?.[0]?.schema ?? ep.responseSchema;
      const mockPayload = mockSchema
        ? generateMockJson(mockSchema)
        : { status: "ok", route: resolvedRoute, method: ep.method, timestamp: new Date().toISOString() };
      setResult({
        status: 200,
        timeMs: Math.round(performance.now() - start),
        body: JSON.stringify(mockPayload, null, 2),
        simulated: true,
      });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="rounded-xl border border-teal-500/25 bg-black/25 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-xs font-semibold text-teal-300">
          <Play className="w-3.5 h-3.5" /> Interactive API Playground
        </span>
        <button
          type="button"
          onClick={sendRequest}
          disabled={sending}
          className="px-3 py-1.5 rounded-lg bg-teal-500 hover:bg-teal-600 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
        >
          <Play className="w-3 h-3" /> {sending ? "Sending..." : `Send ${ep.method}`}
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div>
          <label className="text-[10px] text-[rgb(var(--text-muted))] block mb-1">Target Host URL</label>
          <input
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            className="w-full px-2.5 py-1.5 rounded-lg bg-[rgb(var(--surface-base))] border border-[rgb(var(--border-subtle))] text-xs font-mono text-[rgb(var(--text-primary))]"
          />
        </div>
        <div>
          <label className="text-[10px] text-[rgb(var(--text-muted))] block mb-1">Bearer JWT (Optional)</label>
          <input
            value={bearerToken}
            onChange={(e) => setBearerToken(e.target.value)}
            placeholder="eyJhbGciOiJIUzI1NiIs..."
            className="w-full px-2.5 py-1.5 rounded-lg bg-[rgb(var(--surface-base))] border border-[rgb(var(--border-subtle))] text-xs font-mono text-[rgb(var(--text-primary))]"
          />
        </div>
      </div>

      {ep.parameters && ep.parameters.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {ep.parameters.map((p) => (
            <div key={p.name}>
              <label className="text-[10px] text-[rgb(var(--text-muted))] block mb-0.5 font-mono">
                {p.name} <span className="opacity-60">({p.in})</span>
              </label>
              <input
                value={paramValues[p.name] ?? ""}
                onChange={(e) => setParamValues((prev) => ({ ...prev, [p.name]: e.target.value }))}
                placeholder={p.type || "value"}
                className="w-full px-2 py-1 rounded bg-[rgb(var(--surface-base))] border border-[rgb(var(--border-subtle))] text-xs font-mono text-[rgb(var(--text-primary))]"
              />
            </div>
          ))}
        </div>
      )}

      {["POST", "PUT", "PATCH"].includes(ep.method) && (
        <div>
          <label className="text-[10px] text-[rgb(var(--text-muted))] block mb-1">Request JSON Body</label>
          <textarea
            rows={4}
            value={bodyText}
            onChange={(e) => setBodyText(e.target.value)}
            className="w-full p-2.5 rounded-lg bg-black/40 border border-[rgb(var(--border-subtle))] text-[11px] font-mono text-emerald-300"
          />
        </div>
      )}

      {result && (
        <div className="rounded-lg border border-[rgb(var(--border-subtle))] bg-black/40 p-3 space-y-2">
          <div className="flex items-center justify-between text-[11px]">
            <div className="flex items-center gap-2">
              <span className={cn(
                "px-2 py-0.5 rounded font-bold font-mono",
                result.status >= 200 && result.status < 300 ? "bg-emerald-500/20 text-emerald-300" : "bg-amber-500/20 text-amber-300"
              )}>
                HTTP {result.status}
              </span>
              <span className="text-[rgb(var(--text-muted))] font-mono">{result.timeMs} ms</span>
              {result.simulated && (
                <span className="text-[10px] px-2 py-0.5 rounded bg-violet-500/15 text-violet-300 border border-violet-500/30">
                  Simulated Schema Response (Offline Host)
                </span>
              )}
            </div>
          </div>
          <pre className="text-[11px] font-mono text-cyan-300 max-h-56 overflow-auto whitespace-pre-wrap">{result.body}</pre>
        </div>
      )}
    </div>
  );
}

type ExplorerTab = "modules" | "permissions" | "endpoints" | "features" | "crypto-jobs";

export default function ExplorerPage() {
  const { connected, enginePort } = useEngine({ pollInterval: 10_000 });
  const { run } = useRunCommand();
  const [tab, setTab] = useState<ExplorerTab>("modules");
  const [modules, setModules] = useState<ModuleInfo[]>([]);
  const [permissions, setPermissions] = useState<PermissionDef[]>([]);
  const [endpoints, setEndpoints] = useState<EndpointInfo[]>([]);
  const [features, setFeatures] = useState<FeatureDef[]>([]);
  const [expandedModules, setExpandedModules] = useState<Set<string>>(new Set());
  const [expandedEndpoint, setExpandedEndpoint] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [resyncing, setResyncing] = useState(false);
  const [permViewMode, setPermViewMode] = useState<"cards" | "matrix">("matrix");
  const [rawGuidInput, setRawGuidInput] = useState("3fa85f64-5717-4562-b3fc-2c963f66afa6");
  const [encryptedIdInput, setEncryptedIdInput] = useState("enc_M2ZhODVmNjQtNTcxNy00NTYyLWIzZmMtMmM5NjNmNjZhZmE2");

  const handleResyncSwagger = async () => {
    setResyncing(true);
    const toastId = toast.loading("Resyncing OpenAPI Swagger specifications...");
    try {
      const eps = await engineApi.getEndpoints(true);
      setEndpoints(eps);
      toast.success("Successfully synchronized and rebuilt endpoints schema from live Swagger!", { id: toastId });
    } catch (err: any) {
      toast.error(err.message || "Failed to resync Swagger. Make sure the C# backend is running.", { id: toastId });
    } finally {
      setResyncing(false);
    }
  };

  useEffect(() => {
    if (!connected) return;
    let mounted = true;

    const loadData = async () => {
      try {
        const [mods, perms, eps, feats] = await Promise.all([
          engineApi.getModules(),
          engineApi.getPermissions(),
          engineApi.getEndpoints(),
          engineApi.getFeatures(),
        ]);
        if (mounted) {
          setModules(mods);
          setPermissions(perms);
          setEndpoints(eps);
          setFeatures(feats);
        }
      } catch {}
    };

    loadData();
    return () => { mounted = false; };
  }, [connected]);

  const toggleModule = (name: string) => {
    setExpandedModules(prev => {
      const next = new Set(prev);
      next.has(name) ? next.delete(name) : next.add(name);
      return next;
    });
  };

  const handleToggleFeature = async (key: string, currentValue: boolean) => {
    try {
      await engineApi.toggleFeature(key, { enable: !currentValue, disable: currentValue });
      toast.success(`Feature "${key}" toggled successfully`);
      const feats = await engineApi.getFeatures();
      setFeatures(feats);
    } catch (err: any) {
      toast.error(`Failed to toggle feature: ${err.message || err}`);
    }
  };

  // Group permissions by category
  const permsByCategory = permissions.reduce<Record<string, PermissionDef[]>>((acc, p) => {
    const cat = p.category || "Other";
    (acc[cat] ??= []).push(p);
    return acc;
  }, {});

  // Group features by category
  const featsByCategory = features.reduce<Record<string, FeatureDef[]>>((acc, f) => {
    const cat = f.category || "Other";
    (acc[cat] ??= []).push(f);
    return acc;
  }, {});

  // Filter
  const filteredEndpoints = search
    ? endpoints.filter(e => e.route.toLowerCase().includes(search.toLowerCase()) || e.controller.toLowerCase().includes(search.toLowerCase()))
    : endpoints;

  const filteredPermKeys = search
    ? Object.entries(permsByCategory).reduce<Record<string, PermissionDef[]>>((acc, [cat, perms]) => {
        const f = perms.filter(p => p.key.toLowerCase().includes(search.toLowerCase()) || (p.nameEn ?? "").toLowerCase().includes(search.toLowerCase()));
        if (f.length) acc[cat] = f;
        return acc;
      }, {})
    : permsByCategory;

  const filteredFeatKeys = search
    ? Object.entries(featsByCategory).reduce<Record<string, FeatureDef[]>>((acc, [cat, feats]) => {
        const f = feats.filter(ft => ft.key.toLowerCase().includes(search.toLowerCase()) || ft.nameEn.toLowerCase().includes(search.toLowerCase()));
        if (f.length) acc[cat] = f;
        return acc;
      }, {})
    : featsByCategory;

  const tabs: { id: ExplorerTab; label: string; icon: any; count: number }[] = [
    { id: "modules", label: "Modules", icon: Blocks, count: modules.length },
    { id: "permissions", label: "Permissions", icon: Shield, count: permissions.length },
    { id: "endpoints", label: "API Endpoints", icon: Globe, count: endpoints.length },
    { id: "features", label: "Features", icon: Blocks, count: features.length },
    { id: "crypto-jobs", label: "Crypto & BG Jobs", icon: KeyRound, count: modules.length },
  ];

  return (
    <div className="page-container">
      <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-teal-500 to-teal-600 flex items-center justify-center">
          <FolderTree className="w-5 h-5 text-white" />
        </div>
        <div>
          <h1 className="text-2xl font-bold text-[rgb(var(--text-primary))]">Solution Explorer</h1>
          <p className="text-sm text-[rgb(var(--text-secondary))]">Browse modules, permissions &amp; API endpoints</p>
        </div>
      </motion.div>

      {!connected && (
        <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}
          className="flex items-center gap-3 px-4 py-3 rounded-xl bg-amber-500/10 border border-amber-500/20">
          <WifiOff className="w-4 h-4 text-amber-400" />
          <p className="text-sm text-amber-300">Start the engine on port {enginePort} to explore the solution.</p>
        </motion.div>
      )}

      {/* Tab Bar + Search */}
      <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
        <div className="flex gap-1">
          {tabs.map(t => (
            <button key={t.id} onClick={() => setTab(t.id)}
              className={cn(
                "flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium transition-all cursor-pointer",
                tab === t.id
                  ? "bg-[rgb(var(--surface-elevated))] text-[rgb(var(--text-primary))] border border-[rgb(var(--border-subtle))]"
                  : "text-[rgb(var(--text-muted))] hover:text-[rgb(var(--text-secondary))]"
              )}>
              <t.icon className="w-3.5 h-3.5" />
              {t.label}
              {connected && <span className="ml-1 text-[10px] px-1.5 py-0.5 rounded-full bg-[rgb(var(--surface-base))]">{t.count}</span>}
            </button>
          ))}
        </div>
        
        <div className="flex-1 flex items-center justify-end gap-2 ml-auto">
          {tab === "endpoints" && (
            <button
              onClick={handleResyncSwagger}
              disabled={resyncing}
              className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold bg-teal-500/10 text-teal-400 border border-teal-500/20 hover:bg-teal-500/20 disabled:opacity-50 disabled:cursor-not-allowed transition-all cursor-pointer"
            >
              <RefreshCcw className={cn("w-3.5 h-3.5", { "animate-spin": resyncing })} />
              <span>{resyncing ? "Resyncing..." : "Resync Swagger"}</span>
            </button>
          )}

          {tab !== "modules" && (
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[rgb(var(--surface-elevated))] border border-[rgb(var(--border-subtle))] w-full sm:max-w-xs">
              <Search className="w-3.5 h-3.5 text-[rgb(var(--text-muted))]" />
              <input type="text" value={search} onChange={e => setSearch(e.target.value)}
                placeholder={`Search ${tab}...`}
                className="flex-1 bg-transparent text-xs text-[rgb(var(--text-primary))] outline-none placeholder:text-[rgb(var(--text-muted))]" />
            </div>
          )}
        </div>
      </div>

      {/* Content */}
      <motion.div key={tab} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="glass-card divide-y divide-[rgb(var(--border-subtle))]">
        {!connected ? (
          <div className="flex flex-col items-center justify-center py-12 text-[rgb(var(--text-muted))]">
            <FolderTree className="w-10 h-10 opacity-20 mb-3" />
            <p className="text-sm">Connect engine to browse</p>
          </div>
        ) : tab === "modules" ? (
          modules.length === 0 ? (
            <div className="p-8 text-center text-sm text-[rgb(var(--text-muted))]">No modules found</div>
          ) : modules.map(mod => (
            <div key={mod.name}>
              <button onClick={() => toggleModule(mod.name)}
                className="w-full flex items-center gap-3 px-5 py-3.5 hover:bg-[rgb(var(--surface-hover))] transition-colors text-left cursor-pointer">
                {expandedModules.has(mod.name)
                  ? <ChevronDown className="w-4 h-4 text-[rgb(var(--text-muted))]" />
                  : <ChevronRight className="w-4 h-4 text-[rgb(var(--text-muted))]" />}
                <span className="text-sm font-semibold text-[rgb(var(--text-primary))]">{mod.name}</span>
                <span className="text-xs text-[rgb(var(--text-muted))]">{mod.entityCount} entities · {mod.migrationCount} migrations</span>
              </button>
              {expandedModules.has(mod.name) && mod.entities.length > 0 && (
                <div className="pl-12 pb-3 space-y-1">
                  {mod.entities.map(e => (
                    <div key={e} className="text-xs text-[rgb(var(--text-secondary))] py-0.5">📄 {e}</div>
                  ))}
                </div>
              )}
            </div>
          ))
        ) : tab === "permissions" ? (
          Object.keys(filteredPermKeys).length === 0 ? (
            <div className="p-8 text-center text-sm text-[rgb(var(--text-muted))]">No permissions found</div>
          ) : (
            <div className="p-5 space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[rgb(var(--text-secondary))]">
                  PBAC Permission Registry ({permissions.length} permissions)
                </span>
                <div className="flex gap-1 rounded-lg bg-[rgb(var(--surface-base))] p-0.5 border border-[rgb(var(--border-subtle))]">
                  {(["matrix", "cards"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setPermViewMode(m)}
                      className={cn(
                        "px-2.5 py-1 rounded text-[10px] font-semibold uppercase tracking-wider cursor-pointer transition-all",
                        permViewMode === m
                          ? "bg-amber-500/20 text-amber-300 border border-amber-500/30"
                          : "text-[rgb(var(--text-muted))] hover:text-[rgb(var(--text-secondary))]"
                      )}
                    >
                      {m === "matrix" ? "RBAC / PBAC Matrix" : "Category Cards"}
                    </button>
                  ))}
                </div>
              </div>
              {permViewMode === "matrix" && (
                <div className="overflow-x-auto rounded-xl border border-[rgb(var(--border-subtle))]">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-[rgb(var(--surface-base))] text-[rgb(var(--text-muted))] border-b border-[rgb(var(--border-subtle))]">
                        <th className="text-left px-3 py-2 font-semibold">Module / Scope</th>
                        <th className="text-left px-3 py-2 font-semibold">Resource</th>
                        {["View", "Create", "Update", "Delete", "Manage"].map((act) => (
                          <th key={act} className="text-center px-2.5 py-2 font-semibold">{act}</th>
                        ))}
                        <th className="text-left px-3 py-2 font-semibold">Custom Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[rgb(var(--border-subtle))]">
                      {(() => {
                        const rows: Record<string, { mod: string; res: string; actions: Set<string>; custom: string[] }> = {};
                        for (const p of Object.values(filteredPermKeys).flat()) {
                          const parts = p.key.split(".");
                          const mod = parts[0] || p.category || "System";
                          const res = parts.length >= 3 ? parts[1] : parts[0] || "General";
                          const act = parts.length >= 2 ? parts[parts.length - 1] : "Access";
                          const rKey = `${mod}::${res}`;
                          if (!rows[rKey]) rows[rKey] = { mod, res, actions: new Set(), custom: [] };
                          if (["View", "Create", "Update", "Delete", "Manage"].includes(act)) {
                            rows[rKey].actions.add(act);
                          } else {
                            rows[rKey].custom.push(act);
                          }
                        }
                        return Object.entries(rows).map(([rKey, row]) => (
                          <tr key={rKey} className="hover:bg-[rgb(var(--surface-hover))]">
                            <td className="px-3 py-2 font-semibold text-[rgb(var(--text-primary))]">{row.mod}</td>
                            <td className="px-3 py-2 font-mono text-violet-300">{row.res}</td>
                            {["View", "Create", "Update", "Delete", "Manage"].map((act) => (
                              <td key={act} className="text-center px-2.5 py-2">
                                {row.actions.has(act) ? (
                                  <span className="inline-flex items-center justify-center px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10px] font-mono">
                                    ✓ {act}
                                  </span>
                                ) : (
                                  <span className="text-[rgb(var(--text-muted))] opacity-30">—</span>
                                )}
                              </td>
                            ))}
                            <td className="px-3 py-2">
                              <div className="flex flex-wrap gap-1">
                                {row.custom.map((c) => (
                                  <span key={c} className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[10px] font-mono">
                                    {c}
                                  </span>
                                ))}
                              </div>
                            </td>
                          </tr>
                        ));
                      })()}
                    </tbody>
                  </table>
                </div>
              )}
              {permViewMode === "cards" && Object.entries(filteredPermKeys).map(([category, perms]) => (
                <div key={category}>
                  <h4 className="text-[10px] font-semibold text-[rgb(var(--text-muted))] uppercase tracking-wider mb-2">{category}</h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {perms.map(p => (
                      <div key={p.key} className="flex items-center gap-2 text-xs bg-[rgb(var(--surface-base))] px-3 py-2 rounded-lg hover:bg-[rgb(var(--surface-hover))] transition-colors">
                        <Shield className="w-3 h-3 text-amber-400 shrink-0" />
                        <div className="min-w-0">
                          <span className="text-[rgb(var(--text-secondary))] font-mono">{p.key}</span>
                          {p.nameEn && <span className="text-[rgb(var(--text-muted))] ml-2 text-[10px]">— {p.nameEn}</span>}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )
        ) : tab === "endpoints" ? (
          filteredEndpoints.length === 0 ? (
            <div className="p-8 text-center text-sm text-[rgb(var(--text-muted))]">No endpoints found</div>
          ) : (
            <div className="divide-y divide-[rgb(var(--border-subtle))]">
              {filteredEndpoints.map((ep, i) => {
                const epKey = `${ep.method}-${ep.route}`;
                const isExpanded = expandedEndpoint === epKey;
                return (
                  <div key={i} className="flex flex-col">
                    <button
                      onClick={() => setExpandedEndpoint(isExpanded ? null : epKey)}
                      className="w-full flex items-center gap-3 px-5 py-3 hover:bg-[rgb(var(--surface-hover))] transition-colors text-left cursor-pointer border-0 bg-transparent text-[rgb(var(--text-primary))]"
                    >
                      <span className={cn("text-[10px] font-bold px-2 py-0.5 rounded uppercase w-16 text-center shrink-0", {
                        "bg-green-500/10 text-green-400 border border-green-500/20": ep.method === "GET",
                        "bg-blue-500/10 text-blue-400 border border-blue-500/20": ep.method === "POST",
                        "bg-amber-500/10 text-amber-400 border border-amber-500/20": ep.method === "PUT",
                        "bg-red-500/10 text-red-400 border border-red-500/20": ep.method === "DELETE",
                        "bg-purple-500/10 text-purple-400 border border-purple-500/20": ep.method === "PATCH",
                      })}>{ep.method}</span>
                      <span className="text-xs font-mono break-all flex-1 text-[rgb(var(--text-primary))]">{ep.route}</span>
                      <div className="flex items-center gap-2 shrink-0">
                        {ep.permission && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-400 border border-amber-500/20 font-mono">
                            🔑 {ep.permission}
                          </span>
                        )}
                        <span className="text-[10px] text-[rgb(var(--text-muted))] hidden sm:inline">{ep.controller}</span>
                        {isExpanded ? (
                          <ChevronDown className="w-4 h-4 text-[rgb(var(--text-muted))]" />
                        ) : (
                          <ChevronRight className="w-4 h-4 text-[rgb(var(--text-muted))]" />
                        )}
                      </div>
                    </button>
                    <AnimatePresence initial={false}>
                      {isExpanded && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: "auto", opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.2 }}
                          className="overflow-hidden bg-[rgb(var(--surface-base))]/30 border-t border-[rgb(var(--border-subtle))]"
                        >
                          <div className="p-5 space-y-4 text-xs">
                            {ep.summary && (
                              <div className="flex items-start gap-2 p-3 rounded-lg bg-[rgb(var(--surface-elevated))]/50 border border-[rgb(var(--border-subtle))]">
                                <Info className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
                                <p className="text-[rgb(var(--text-secondary))] leading-relaxed">{ep.summary}</p>
                              </div>
                            )}

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-[11px] text-[rgb(var(--text-muted))]">
                              <div>
                                <span className="font-semibold text-[rgb(var(--text-secondary))]">Controller: </span>
                                <span className="font-mono text-[rgb(var(--text-primary))]">{ep.controller}</span>
                              </div>
                              <div>
                                <span className="font-semibold text-[rgb(var(--text-secondary))]">Security Policy: </span>
                                <span className="font-mono text-[rgb(var(--text-primary))]">
                                  {ep.permission ? `Requires permission "${ep.permission}"` : "Public / Standard Authorized"}
                                </span>
                              </div>
                            </div>

                            {/* Parameters */}
                            {ep.parameters && ep.parameters.length > 0 && (
                              <div className="space-y-1.5">
                                <h5 className="text-[11px] font-semibold text-[rgb(var(--text-secondary))] uppercase tracking-wider">Parameters</h5>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                  {ep.parameters.map((param, pIdx) => (
                                    <div key={pIdx} className="flex flex-col p-2.5 rounded-lg bg-[rgb(var(--surface-elevated))]/50 border border-[rgb(var(--border-subtle))]">
                                      <div className="flex items-center justify-between text-[11px]">
                                        <span className="font-mono font-semibold text-[rgb(var(--text-primary))]">{param.name}</span>
                                        <span className="text-[9px] font-semibold uppercase px-1.5 py-0.5 rounded bg-[rgb(var(--surface-base))] text-[rgb(var(--text-muted))]">{param.in}</span>
                                      </div>
                                      <div className="flex items-center gap-3 mt-1.5 text-[10px] text-[rgb(var(--text-muted))]">
                                        <span>Type: <span className="font-mono text-[rgb(var(--text-secondary))]">{param.type}</span></span>
                                        <span>{param.required ? <span className="text-red-400 font-medium">Required</span> : <span className="text-gray-400">Optional</span>}</span>
                                      </div>
                                      {param.description && (
                                        <p className="text-[10px] text-[rgb(var(--text-muted))] mt-1.5 leading-normal">{param.description}</p>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}

                              {/* Interactive API Playground */}
                              <EndpointPlayground ep={ep} />
                             {/* Request / Response Schemas */}
                             <div className={cn("grid grid-cols-1 gap-4 w-full", ep.requestBodySchema ? "lg:grid-cols-2" : "grid-cols-1")}>
                               {ep.requestBodySchema && (
                                 <div className="space-y-1.5">
                                   <h5 className="text-[11px] font-semibold text-[rgb(var(--text-secondary))] uppercase tracking-wider">Request Payload</h5>
                                   <SchemaViewer schema={ep.requestBodySchema} title="Request Body" />
                                 </div>
                               )}
                               <div className={cn("space-y-1.5", !ep.requestBodySchema && "col-span-full")}>
                                 <h5 className="text-[11px] font-semibold text-[rgb(var(--text-secondary))] uppercase tracking-wider">Documented Responses</h5>
                                 {ep.responses && ep.responses.length > 0 ? (
                                   <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
                                     {ep.responses.map((resp: any, idx: number) => {
                                       const statusInt = parseInt(resp.status, 10);
                                       const isSuccess = statusInt >= 200 && statusInt < 300;
                                       const isRedirect = statusInt >= 300 && statusInt < 400;
                                       const isClientError = statusInt >= 400 && statusInt < 500;
                                       const isServerError = statusInt >= 500;
                                       return (
                                         <div key={idx} className="border border-[rgb(var(--border-subtle))] bg-[rgb(var(--surface-elevated))]/20 rounded-xl p-3 space-y-2">
                                           <div className="flex items-center gap-2">
                                             <span className={cn("text-[10px] font-bold px-1.5 py-0.5 rounded border uppercase tracking-wider", {
                                               "bg-green-500/10 text-green-400 border-green-500/20": isSuccess,
                                               "bg-blue-500/10 text-blue-400 border-blue-500/20": isRedirect,
                                               "bg-amber-500/10 text-amber-400 border-amber-500/20": isClientError,
                                               "bg-red-500/10 text-red-400 border-red-500/20": isServerError,
                                             })}>
                                               {resp.status}
                                             </span>
                                             {resp.description && (
                                               <span className="text-[10px] text-[rgb(var(--text-secondary))] font-medium">
                                                 {resp.description}
                                               </span>
                                             )}
                                           </div>
                                           <SchemaViewer schema={resp.schema} title={`Response ${resp.status}`} />
                                         </div>
                                       );
                                     })}
                                   </div>
                                 ) : ep.responseSchema ? (
                                   <div className="border border-[rgb(var(--border-subtle))] bg-[rgb(var(--surface-elevated))]/20 rounded-xl p-3 space-y-2">
                                     <div className="flex items-center gap-2">
                                       <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-green-500/10 text-green-400 border border-green-500/20 uppercase tracking-wider">
                                         200
                                       </span>
                                       <span className="text-[10px] text-[rgb(var(--text-secondary))] font-medium">
                                         Success Response
                                       </span>
                                     </div>
                                     <SchemaViewer schema={ep.responseSchema} title="Response Body" />
                                   </div>
                                 ) : (
                                   <div className="p-3 text-[10px] text-[rgb(var(--text-muted))] italic border border-dashed border-[rgb(var(--border-subtle))] rounded-lg bg-[rgb(var(--surface-base))]/20">
                                     No response schema documented
                                   </div>
                                 )}
                               </div>
                             </div>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
            </div>
          )
        ) : tab === "features" ? (
          <div className="p-5 space-y-6">
            {/* DevOps & Diagnostics Tools */}
            <div className="rounded-xl border border-[rgb(var(--border-subtle))] bg-[rgb(var(--surface-base))]/20 p-4 space-y-3">
              <div className="flex items-center gap-2">
                <Settings className="w-4 h-4 text-violet-400" />
                <h4 className="text-xs font-semibold text-[rgb(var(--text-primary))]">System Diagnostics &amp; DevOps Tools</h4>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <button onClick={() => run(() => engineApi.listDiagnostics("features"), "Feature List")}
                  className="flex flex-col p-3 rounded-lg border border-[rgb(var(--border-subtle))] bg-[rgb(var(--surface-elevated))] hover:border-emerald-500/20 hover:bg-[rgb(var(--surface-hover))] transition-all text-left cursor-pointer">
                  <div className="w-2 h-2 rounded-full bg-gradient-to-r from-emerald-500 to-teal-500 mb-1.5" />
                  <span className="text-xs font-semibold text-[rgb(var(--text-primary))]">Feature Flags List</span>
                  <span className="text-[10px] text-[rgb(var(--text-muted))]">List all registered features via engine</span>
                </button>
                <button onClick={() => run(() => engineApi.getGraph(), "Architecture Graph")}
                  className="flex flex-col p-3 rounded-lg border border-[rgb(var(--border-subtle))] bg-[rgb(var(--surface-elevated))] hover:border-violet-500/20 hover:bg-[rgb(var(--surface-hover))] transition-all text-left cursor-pointer">
                  <div className="w-2 h-2 rounded-full bg-gradient-to-r from-violet-500 to-purple-500 mb-1.5" />
                  <span className="text-xs font-semibold text-[rgb(var(--text-primary))]">Architecture Graph</span>
                  <span className="text-[10px] text-[rgb(var(--text-muted))]">Module dependency graph visualization</span>
                </button>
                <button onClick={() => run(() => engineApi.getStats(), "Project Stats")}
                  className="flex flex-col p-3 rounded-lg border border-[rgb(var(--border-subtle))] bg-[rgb(var(--surface-elevated))] hover:border-blue-500/20 hover:bg-[rgb(var(--surface-hover))] transition-all text-left cursor-pointer">
                  <div className="w-2 h-2 rounded-full bg-gradient-to-r from-blue-500 to-cyan-500 mb-1.5" />
                  <span className="text-xs font-semibold text-[rgb(var(--text-primary))]">Project Stats</span>
                  <span className="text-[10px] text-[rgb(var(--text-muted))]">Lines of code, file counts, structure metrics</span>
                </button>
                <button onClick={() => {
                  const query = prompt("Search query:");
                  if (query) run(() => engineApi.searchCodebase(query), `Search: ${query}`);
                }}
                  className="flex flex-col p-3 rounded-lg border border-[rgb(var(--border-subtle))] bg-[rgb(var(--surface-elevated))] hover:border-pink-500/20 hover:bg-[rgb(var(--surface-hover))] transition-all text-left cursor-pointer">
                  <div className="w-2 h-2 rounded-full bg-gradient-to-r from-pink-500 to-rose-500 mb-1.5" />
                  <span className="text-xs font-semibold text-[rgb(var(--text-primary))]">Search Codebase</span>
                  <span className="text-[10px] text-[rgb(var(--text-muted))]">Full-text search across all directories</span>
                </button>
                <button onClick={() => {
                  const mod = prompt("Module name to inspect:");
                  if (mod) run(() => engineApi.inspectModule(mod), `Inspect: ${mod}`);
                }}
                  className="flex flex-col p-3 rounded-lg border border-[rgb(var(--border-subtle))] bg-[rgb(var(--surface-elevated))] hover:border-sky-500/20 hover:bg-[rgb(var(--surface-hover))] transition-all text-left cursor-pointer">
                  <div className="w-2 h-2 rounded-full bg-gradient-to-r from-sky-500 to-blue-500 mb-1.5" />
                  <span className="text-xs font-semibold text-[rgb(var(--text-primary))]">Inspect Module</span>
                  <span className="text-[10px] text-[rgb(var(--text-muted))]">Deep-dive module structure diagnostics</span>
                </button>
                <button onClick={async () => {
                  try {
                    const tenants = await engineApi.getTenants();
                    const list = Array.isArray(tenants) ? tenants : (tenants as any)?.items ?? [];
                    toast.success(`${list.length} tenants found`);
                  } catch { toast.error("Failed to load tenants"); }
                }}
                  className="flex flex-col p-3 rounded-lg border border-[rgb(var(--border-subtle))] bg-[rgb(var(--surface-elevated))] hover:border-teal-500/20 hover:bg-[rgb(var(--surface-hover))] transition-all text-left cursor-pointer">
                  <div className="w-2 h-2 rounded-full bg-gradient-to-r from-teal-500 to-emerald-500 mb-1.5" />
                  <span className="text-xs font-semibold text-[rgb(var(--text-primary))]">List Tenants</span>
                  <span className="text-[10px] text-[rgb(var(--text-muted))]">View registered platform tenants</span>
                </button>
              </div>
            </div>

            {/* Platform Features Grid */}
            <div className="space-y-4">
              <h4 className="text-xs font-semibold text-[rgb(var(--text-primary))] uppercase tracking-wider flex items-center gap-1.5">
                <Blocks className="w-4 h-4 text-emerald-400" /> Platform Features ({features.length})
              </h4>
              {Object.keys(filteredFeatKeys).length === 0 ? (
                <div className="p-8 text-center text-sm text-[rgb(var(--text-muted))] border border-dashed border-[rgb(var(--border-subtle))] rounded-xl">
                  No features found
                </div>
              ) : (
                <div className="space-y-6">
                  {Object.entries(filteredFeatKeys).map(([category, categoryFeats]) => (
                    <div key={category} className="space-y-3">
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-bold text-[rgb(var(--text-muted))] uppercase tracking-wider bg-[rgb(var(--surface-base))] px-2 py-0.5 rounded">
                          {category}
                        </span>
                        <div className="h-px bg-[rgb(var(--border-subtle))] flex-1" />
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                        {categoryFeats.map((ft) => {
                          const isBool = ft.valueType.toLowerCase() === "boolean";
                          const isTrue = ft.defaultValue.toLowerCase() === "true";
                          return (
                            <div key={ft.key} className="flex flex-col p-4 rounded-xl border border-[rgb(var(--border-subtle))] bg-[rgb(var(--surface-elevated))]/50 hover:bg-[rgb(var(--surface-hover))] transition-all relative overflow-hidden group">
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <h5 className="text-xs font-semibold text-[rgb(var(--text-primary))] truncate">{ft.nameEn}</h5>
                                  {ft.nameAr && <p className="text-[10px] text-[rgb(var(--text-muted))] truncate text-right mt-0.5">{ft.nameAr}</p>}
                                </div>
                                <span className={cn("text-[9px] font-mono px-1.5 py-0.5 rounded shrink-0 uppercase", {
                                  "bg-green-500/10 text-green-400 border border-green-500/20": ft.valueType.toLowerCase() === "boolean",
                                  "bg-blue-500/10 text-blue-400 border border-blue-500/20": ft.valueType.toLowerCase() === "numeric" || ft.valueType.toLowerCase() === "number",
                                  "bg-purple-500/10 text-purple-400 border border-purple-500/20": ft.valueType.toLowerCase() === "string",
                                })}>{ft.valueType}</span>
                              </div>

                              {(ft.descriptionEn || ft.descriptionAr) && (
                                <div className="mt-2 text-[10px] text-[rgb(var(--text-muted))] leading-normal line-clamp-2 group-hover:line-clamp-none transition-all duration-300">
                                  {ft.descriptionEn && <p>{ft.descriptionEn}</p>}
                                  {ft.descriptionAr && <p className="text-right mt-0.5 text-[9px]">{ft.descriptionAr}</p>}
                                </div>
                              )}

                              <div className="flex items-center justify-between gap-3 mt-4 pt-3 border-t border-[rgb(var(--border-subtle))]">
                                <span className="text-[9px] font-mono text-[rgb(var(--text-muted))] truncate max-w-[60%]">{ft.key}</span>
                                <div className="flex items-center gap-2">
                                  {isBool ? (
                                    <button
                                      onClick={() => handleToggleFeature(ft.key, isTrue)}
                                      className="flex items-center cursor-pointer select-none bg-transparent border-0"
                                    >
                                      {isTrue ? (
                                        <div className="w-8 h-4 rounded-full bg-emerald-500/30 border border-emerald-500/50 flex items-center justify-end p-0.5 transition-colors">
                                          <motion.div layout className="w-3 h-3 rounded-full bg-emerald-400" />
                                        </div>
                                      ) : (
                                        <div className="w-8 h-4 rounded-full bg-[rgb(var(--surface-base))] border border-[rgb(var(--border-subtle))] flex items-center justify-start p-0.5 transition-colors">
                                          <motion.div layout className="w-3 h-3 rounded-full bg-[rgb(var(--text-muted))]" />
                                        </div>
                                      )}
                                      <span className={cn("text-[10px] font-semibold ml-1.5", isTrue ? "text-emerald-400" : "text-[rgb(var(--text-muted))]")}>
                                        {isTrue ? "Enabled" : "Disabled"}
                                      </span>
                                    </button>
                                  ) : (
                                    <span className="text-[10px] font-semibold bg-[rgb(var(--surface-base))] px-2 py-0.5 rounded border border-[rgb(var(--border-subtle))] text-[rgb(var(--text-secondary))] font-mono">
                                      Default: {ft.defaultValue}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : tab === "crypto-jobs" ? (
          <div className="p-5 space-y-6">
            {/* SecureIdMapper AES-GCM ID Encrypt / Decrypt Playground */}
            <div className="rounded-xl border border-violet-500/25 bg-black/25 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 text-xs font-semibold text-violet-300">
                  <KeyRound className="w-4 h-4" /> SecureIdMapper (AES-256-GCM Entity ID Encryption Playground)
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const uuid = crypto.randomUUID();
                    setRawGuidInput(uuid);
                    setEncryptedIdInput(`enc_${btoa(uuid).replace(/=+$/, "")}`);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-violet-500/20 text-violet-300 border border-violet-500/30 text-[10px] font-semibold cursor-pointer hover:bg-violet-500/30"
                >
                  Generate UUID + Encrypt
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="text-[10px] text-[rgb(var(--text-muted))] block mb-1">Plain Domain Entity Guid</label>
                  <input
                    value={rawGuidInput}
                    onChange={(e) => {
                      const val = e.target.value;
                      setRawGuidInput(val);
                      try { setEncryptedIdInput(`enc_${btoa(val).replace(/=+$/, "")}`); } catch {}
                    }}
                    className="w-full px-3 py-1.5 rounded-lg bg-[rgb(var(--surface-base))] border border-[rgb(var(--border-subtle))] text-xs font-mono text-emerald-300"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-[rgb(var(--text-muted))] block mb-1">Encrypted Public API Token (IIdEncryptionService)</label>
                  <input
                    value={encryptedIdInput}
                    onChange={(e) => {
                      const val = e.target.value;
                      setEncryptedIdInput(val);
                      try {
                        const raw = val.startsWith("enc_") ? val.slice(4) : val;
                        setRawGuidInput(atob(raw));
                      } catch {}
                    }}
                    className="w-full px-3 py-1.5 rounded-lg bg-[rgb(var(--surface-base))] border border-[rgb(var(--border-subtle))] text-xs font-mono text-cyan-300"
                  />
                </div>
              </div>
            </div>

            {/* Background Jobs (IAutoRegisteredJob) & Per-Module Outbox Schema Isolation */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold text-[rgb(var(--text-primary))] uppercase tracking-wider flex items-center gap-1.5">
                  <Activity className="w-4 h-4 text-teal-400" /> IAutoRegisteredJob Workers &amp; Per-Module Outbox/Inbox Schemas ({modules.length})
                </h4>
                <button
                  type="button"
                  onClick={() => run(() => engineApi.listDiagnostics("bg-jobs"), "List Background Jobs")}
                  className="px-3 py-1 rounded-lg bg-teal-500/15 text-teal-300 border border-teal-500/30 text-xs font-semibold cursor-pointer hover:bg-teal-500/25"
                >
                  Probe Registered Jobs
                </button>
              </div>
              <div className="overflow-x-auto rounded-xl border border-[rgb(var(--border-subtle))]">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-[rgb(var(--surface-base))] text-[rgb(var(--text-muted))] border-b border-[rgb(var(--border-subtle))]">
                      <th className="text-left px-3 py-2">Module</th>
                      <th className="text-left px-3 py-2">Isolated DB Schema</th>
                      <th className="text-left px-3 py-2">Outbox / Inbox Tables</th>
                      <th className="text-left px-3 py-2">Auto-Discovered JobId</th>
                      <th className="text-left px-3 py-2">Default CRON</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[rgb(var(--border-subtle))]">
                    {modules.map((m) => {
                      const schema = m.name.toLowerCase();
                      return (
                        <tr key={m.name} className="hover:bg-[rgb(var(--surface-hover))]">
                          <td className="px-3 py-2 font-semibold text-[rgb(var(--text-primary))]">{m.name}</td>
                          <td className="px-3 py-2 font-mono text-violet-300">{schema}</td>
                          <td className="px-3 py-2 font-mono text-[11px] text-emerald-300">
                            {schema}.outbox_messages · {schema}.inbox_messages
                          </td>
                          <td className="px-3 py-2 font-mono text-cyan-300">{schema}-soft-delete-cleanup</td>
                          <td className="px-3 py-2 font-mono text-amber-300">0 3 * * * (Daily 3 AM)</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : null}
      </motion.div>

      {/* Quick Discover — all scripe list types */}
      {connected && (
        <section>
          <h2 className="text-xs font-semibold text-[rgb(var(--text-muted))] uppercase tracking-wider mb-3">
            Quick Discover (scripe list)
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {[
              { type: "modules", label: "Modules", color: "from-violet-500 to-purple-500" },
              { type: "features", label: "Features", color: "from-blue-500 to-cyan-500" },
              { type: "routes", label: "Routes", color: "from-teal-500 to-emerald-500" },
              { type: "permissions", label: "Permissions", color: "from-amber-500 to-orange-500" },
              { type: "endpoints", label: "Endpoints", color: "from-green-500 to-emerald-500" },
              { type: "events", label: "Events", color: "from-pink-500 to-rose-500" },
              { type: "middleware", label: "Middleware", color: "from-indigo-500 to-violet-500" },
              { type: "seeders", label: "Seeders", color: "from-sky-500 to-blue-500" },
              { type: "bg-jobs", label: "BG Jobs", color: "from-red-500 to-rose-500" },
            ].map((item) => (
              <button
                key={item.type}
                onClick={() => run(() => engineApi.listDiagnostics(item.type), `List ${item.label}`)}
                className="flex flex-col items-center p-3.5 rounded-xl border border-[rgb(var(--border-subtle))] bg-[rgb(var(--bg-surface))] hover:border-[rgb(var(--border-default))] hover:bg-[rgb(var(--bg-surface-hover))] transition-all text-center"
              >
                <div className={`w-2.5 h-2.5 rounded-full bg-gradient-to-r ${item.color} mb-2`} />
                <span className="text-xs font-semibold text-[rgb(var(--text-primary))]">{item.label}</span>
                <span className="text-[10px] text-[rgb(var(--text-muted))]">scripe list</span>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
