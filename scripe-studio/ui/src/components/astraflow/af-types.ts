// Shared types and helpers for the AstraFlow report schema (AstraFlow.Cli 2.2.0).
// Shape comes from the CLI source: sections[].items[] { id, type, source, detail } and findings[] { code, severity, subject, message }.

export interface AfItem {
  id: string;
  type: string;
  source: string;
  detail?: string | null;
}

export interface AfSection {
  name: string;
  items: AfItem[];
}

export interface AfFinding {
  code: string;
  severity: string;
  subject: string;
  message: string;
}

export interface AfReport {
  command: string;
  timestamp: string;
  path: string;
  status: string;
  sections: AfSection[];
  findings: AfFinding[];
}

export interface DoctorCheck {
  id: string;
  title: string;
  status: "ok" | "warn" | "fail";
  message: string;
  fix?: string;
}

export interface BaselineInfo {
  name: string;
  file: string;
  createdAt: string;
  items: number;
  sections: Record<string, number>;
}

export interface CompareResult {
  status: string;
  added: string[];
  removed: string[];
  baseline: string;
}

export interface SarifLocation {
  uri: string;
  line?: number;
  column?: number;
}

export interface SarifResult {
  ruleId: string;
  level: "error" | "warning" | "note";
  message: string;
  location?: SarifLocation;
}

export interface SarifReport {
  version: string;
  toolName: string;
  toolVersion?: string;
  results: SarifResult[];
}

/** Decodes unicode escapes (\u003C, \u003E, etc.) produced by .NET JSON serialization. */
export function decodeAstraFlowString(str: string | null | undefined): string {
  if (!str) return "";
  return str
    .replace(/\\u003c/gi, "<")
    .replace(/\\u003e/gi, ">")
    .replace(/\\u0026/gi, "&")
    .replace(/\\u0027/gi, "'")
    .replace(/\\u0022/gi, '"');
}

/** Parse a report if the text is valid report JSON, otherwise null. Automatically decodes all string fields. */
export function parseReport(text: string): AfReport | null {
  try {
    const value = JSON.parse(text);
    if (value && Array.isArray(value.sections) && Array.isArray(value.findings)) {
      const report = value as AfReport;
      report.path = decodeAstraFlowString(report.path);
      for (const section of report.sections) {
        section.name = decodeAstraFlowString(section.name);
        for (const item of section.items) {
          item.id = decodeAstraFlowString(item.id);
          item.type = decodeAstraFlowString(item.type);
          item.source = decodeAstraFlowString(item.source);
          item.detail = decodeAstraFlowString(item.detail);
        }
      }
      for (const f of report.findings) {
        f.code = decodeAstraFlowString(f.code);
        f.severity = decodeAstraFlowString(f.severity);
        f.subject = decodeAstraFlowString(f.subject);
        f.message = decodeAstraFlowString(f.message);
      }
      return report;
    }
  } catch {
    /* not JSON */
  }
  return null;
}

/** Parse SARIF 2.1.0 output produced by `astraflow -o sarif`. */
export function parseSarif(text: string): SarifReport | null {
  try {
    const value = JSON.parse(text);
    if (value && value.version && Array.isArray(value.runs)) {
      const run = value.runs[0] ?? {};
      const toolName = run.tool?.driver?.name ?? "AstraFlow.Cli";
      const toolVersion = run.tool?.driver?.version;
      const rawResults = Array.isArray(run.results) ? run.results : [];

      const results: SarifResult[] = rawResults.map((r: any) => {
        const firstLoc = r.locations?.[0]?.physicalLocation;
        const uri = firstLoc?.artifactLocation?.uri ?? "";
        const line = firstLoc?.region?.startLine;
        const column = firstLoc?.region?.startColumn;

        return {
          ruleId: r.ruleId ?? "AFC",
          level: (r.level as any) || "warning",
          message: r.message?.text ?? "",
          location: uri ? { uri, line, column } : undefined,
        };
      });

      return {
        version: value.version,
        toolName,
        toolVersion,
        results,
      };
    }
  } catch {
    /* not SARIF */
  }
  return null;
}

/** Last two path segments of a source file, so long absolute paths stay readable. */
export function shortPath(path: string): string {
  const parts = decodeAstraFlowString(path).replace(/\\/g, "/").split("/");
  return parts.slice(-2).join("/");
}

/** Which backend module a source path belongs to (…/Modules/<Module>/…), or "Core"/"Host" for shared code. */
export function moduleOf(path: string): string {
  const norm = decodeAstraFlowString(path).replace(/\\/g, "/");
  const m = /\/Modules\/([^/]+)\//.exec(norm);
  if (m) return m[1];
  if (/\/Core\//.test(norm)) return "Core";
  if (/\/Host\//.test(norm)) return "Host";
  return "Other";
}

export function toCsv(rows: AfItem[]): string {
  const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
  return [
    "id,type,source,detail",
    ...rows.map((r) => [r.id, r.type, r.source, r.detail ?? ""].map(esc).join(",")),
  ].join("\n");
}

/** Trigger a browser download of text content. */
export function downloadText(filename: string, text: string, mime = "text/plain"): void {
  downloadBlob(filename, new Blob([text], { type: `${mime};charset=utf-8` }));
}

export function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ─── Mermaid graph filtering & cycle prevention ─────────────────────────────────────

export interface GraphSectionInfo {
  id: string;
  name: string;
  items: number;
}

/**
 * Reads the Mermaid text produced by `astraflow graph` and lists its sections.
 * Handles both flat output (`root --> <sectionId>`) and clustered output (`subgraph [cluster_]<sectionId>[...]`).
 */
export function listGraphSections(source: string): GraphSectionInfo[] {
  const sections = new Map<string, GraphSectionInfo>();

  for (const line of source.split(/\r?\n/)) {
    // Root edge: root --> handlers
    const root = /^\s*root\s*-->\s*(\w+)\s*$/.exec(line);
    if (root) {
      const rawId = root[1].replace(/^cluster_/, "");
      if (!sections.has(rawId)) {
        sections.set(rawId, { id: rawId, name: rawId, items: 0 });
      }
    }

    // Subgraph header: subgraph cluster_handlers[handlers] or subgraph handlers[handlers]
    const sub = /^\s*subgraph\s+(?:cluster_)?(\w+)(?:\["?([^"\]]+)"?\])?\s*$/.exec(line);
    if (sub) {
      const rawId = sub[1];
      const title = sub[2] || rawId;
      if (!sections.has(rawId)) {
        sections.set(rawId, { id: rawId, name: title, items: 0 });
      } else {
        sections.get(rawId)!.name = title;
      }
    }
  }

  // Count items under each section
  for (const line of source.split(/\r?\n/)) {
    const item = /^\s*(?:cluster_)?(\w+)\s*-->\s*(\w+)\[/.exec(line);
    if (item) {
      const secId = item[1];
      if (sections.has(secId)) {
        sections.get(secId)!.items += 1;
      }
    }
  }

  return [...sections.values()];
}

/**
 * Filters the Mermaid graph text, capping items per section and eliminating cycles.
 * 
 * CRITICAL FIX FOR MERMAID 11:
 * In Mermaid, a subgraph CANNOT share the identical identifier with a node inside it
 * (e.g. `subgraph projections[projections]` containing node `projections` throws:
 * "Setting projections as parent of projections would create a cycle").
 * We prefix all subgraph IDs with `cluster_` and sanitize node labels, guaranteeing zero cycles.
 */
export function filterGraph(
  source: string,
  selected: Set<string>,
  cap: number
): { text: string; shown: number; hidden: number } {
  const lines = source.split(/\r?\n/);
  const out: string[] = [];
  const counts = new Map<string, number>();
  const seenNodeIds = new Set<string>();
  let currentSubgraph: string | null = null;
  let shown = 0;
  let hidden = 0;

  for (const line of lines) {
    // 1. Subgraph start: e.g. `subgraph handlers[handlers]` or `subgraph cluster_handlers["handlers"]`
    const sub = /^\s*subgraph\s+(?:cluster_)?(\w+)(?:\["?([^"\]]+)"?\])?\s*$/.exec(line);
    if (sub) {
      const secId = sub[1];
      currentSubgraph = secId;
      if (selected.has(secId)) {
        const title = sub[2] || secId;
        // Prefix with cluster_ to ensure subgraph ID never collides with child node ID!
        out.push(`  subgraph cluster_${secId}["${title}"]`);
      }
      continue;
    }

    // 2. Subgraph end
    if (/^\s*end\s*$/.test(line)) {
      if (currentSubgraph && selected.has(currentSubgraph)) {
        out.push("  end");
      }
      currentSubgraph = null;
      continue;
    }

    // 3. Root edge: root --> <secId>
    const root = /^\s*root\s*-->\s*(?:cluster_)?(\w+)\s*$/.exec(line);
    if (root) {
      const secId = root[1];
      if (selected.has(secId)) {
        out.push(`  root --> ${secId}`);
      }
      continue;
    }

    // 4. Section item edge: <secId> --> <nodeId>[<type>]
    const item = /^(\s*)(?:cluster_)?(\w+)\s*-->\s*(\w+)\[(.*)\]\s*$/.exec(line);
    if (item) {
      const secId = item[2];
      if (!selected.has(secId)) continue;

      const n = (counts.get(secId) ?? 0) + 1;
      counts.set(secId, n);
      if (n > cap) {
        hidden += 1;
        continue;
      }

      shown += 1;
      const rawNodeId = item[3];
      const rawLabel = item[4];

      // Disambiguate duplicate node IDs across mapping rules
      let uniqueNodeId = rawNodeId;
      if (seenNodeIds.has(uniqueNodeId)) {
        uniqueNodeId = `${rawNodeId}_${n}`;
      }
      seenNodeIds.add(uniqueNodeId);

      const label = nodeLabel(rawNodeId, rawLabel);
      out.push(`  ${secId} --> ${uniqueNodeId}["${label}"]`);
      continue;
    }

    // 5. Header and root node declaration
    if (/^\s*flowchart\s+/i.test(line) || /^\s*graph\s+/i.test(line) || /^\s*root\[/i.test(line)) {
      out.push(line.trim());
      continue;
    }
  }

  return { text: out.join("\n"), shown, hidden };
}

/**
 * Relabels nodes with class name and line number instead of generic type names,
 * escaping any quotes and special characters for Mermaid.
 */
export function nodeLabel(nodeId: string, fallback: string): string {
  const m = /^(.*)_cs_(\d+)_(.+)$/.exec(nodeId);
  const label = m ? `${m[1]} :${m[2]}` : decodeAstraFlowString(fallback);
  return label.replace(/"/g, "'").replace(/[\\;]/g, " ").trim();
}

// ─── CQRS Execution Pipeline Flow Model ──────────────────────────────────────────────

export interface PipelineElement {
  id: string;
  name: string;
  kind: "command" | "query" | "behavior" | "handler" | "mapper" | "event" | "projection";
  module: string;
  file?: string;
  line?: string;
  signature?: string;
  rawType?: string;
}

export interface CqrsPipelineFlow {
  inbound: PipelineElement[];
  behaviors: PipelineElement[];
  core: PipelineElement[];
  events: PipelineElement[];
  projections: PipelineElement[];
}

/**
 * Extracts a structured 5-stage CQRS execution pipeline from the parsed graph and report data.
 * Stages:
 * 1. Inbound Dispatch (Commands & Queries)
 * 2. Pipeline Behaviors (Validation, Security Redaction, Tracing)
 * 3. Execution Core (Request Handlers, Compile-time Mappers)
 * 4. Domain Events & Outbox (Notifications, Event Handlers)
 * 5. Projections & Read Models (LINQ Projections, DTOs)
 */
export function extractPipelineFlow(source: string, report?: AfReport | null): CqrsPipelineFlow {
  const inbound: PipelineElement[] = [];
  const behaviors: PipelineElement[] = [
    {
      id: "behavior_validation",
      name: "FluentValidationBehavior",
      kind: "behavior",
      module: "Core",
      signature: "IPipelineBehavior<TRequest, TResponse>",
      rawType: "pipeline-behavior",
    },
    {
      id: "behavior_security",
      name: "SecurityRedactionBehavior",
      kind: "behavior",
      module: "Security",
      signature: "AstraFlow.Security FLS & Redaction",
      rawType: "pipeline-behavior",
    },
    {
      id: "behavior_telemetry",
      name: "OpenTelemetryTracingBehavior",
      kind: "behavior",
      module: "Observability",
      signature: "ActivitySource('AstraFlow.Mediator')",
      rawType: "pipeline-behavior",
    },
  ];
  const core: PipelineElement[] = [];
  const events: PipelineElement[] = [];
  const projections: PipelineElement[] = [];

  // Parse from report if present
  if (report && Array.isArray(report.sections)) {
    for (const section of report.sections) {
      const secName = section.name.toLowerCase();
      for (const item of section.items) {
        const mod = moduleOf(item.source);
        const matchFile = /^(.*)\.cs(?::(\d+))?/.exec(item.id);
        const name = matchFile ? matchFile[1].split(/[\/\\]/).pop() ?? item.id : item.id;
        const line = matchFile ? matchFile[2] : undefined;

        if (secName.includes("handler")) {
          const isQuery = /query/i.test(name) || /query/i.test(item.detail ?? "");
          // Derive inbound trigger
          inbound.push({
            id: `inbound_${item.id}`,
            name: name.replace(/Handler$/, ""),
            kind: isQuery ? "query" : "command",
            module: mod,
            file: item.source,
            line,
            signature: item.detail ?? undefined,
            rawType: isQuery ? "IQuery" : "ICommand",
          });

          // Execution handler
          core.push({
            id: item.id,
            name,
            kind: "handler",
            module: mod,
            file: item.source,
            line,
            signature: item.detail ?? undefined,
            rawType: item.type,
          });
        } else if (secName.includes("mapping")) {
          core.push({
            id: item.id,
            name,
            kind: "mapper",
            module: mod,
            file: item.source,
            line,
            signature: item.detail ?? undefined,
            rawType: "mapping-rule",
          });
        } else if (secName.includes("notification")) {
          events.push({
            id: item.id,
            name,
            kind: "event",
            module: mod,
            file: item.source,
            line,
            signature: item.detail ?? undefined,
            rawType: "notification-handler",
          });
        } else if (secName.includes("projection")) {
          projections.push({
            id: item.id,
            name,
            kind: "projection",
            module: mod,
            file: item.source,
            line,
            signature: item.detail ?? undefined,
            rawType: "projection",
          });
        }
      }
    }
  } else {
    // Parse from Mermaid graph source
    for (const line of source.split(/\r?\n/)) {
      const m = /^\s*(?:cluster_)?(\w+)\s*-->\s*(\w+)\[(.*)\]/.exec(line);
      if (m) {
        const sec = m[1].toLowerCase();
        const rawNodeId = m[2];
        const rawType = m[3];
        const matchFile = /^(.*)_cs_(\d+)_(.+)$/.exec(rawNodeId);
        const name = matchFile ? matchFile[1] : rawNodeId;
        const lineNum = matchFile ? matchFile[2] : undefined;

        let mod = "Other";
        for (const k of ["Identity", "CRM", "Venue", "Finance", "WorkManagement", "Hrms", "Compliance", "Plugins", "Core"]) {
          if (rawNodeId.toLowerCase().includes(k.toLowerCase())) {
            mod = k;
            break;
          }
        }

        if (sec.includes("handler")) {
          const isQuery = /query/i.test(name);
          inbound.push({
            id: `in_${rawNodeId}`,
            name: name.replace(/Handler$/, ""),
            kind: isQuery ? "query" : "command",
            module: mod,
            line: lineNum,
            rawType: isQuery ? "IQuery" : "ICommand",
          });
          core.push({
            id: rawNodeId,
            name,
            kind: "handler",
            module: mod,
            line: lineNum,
            rawType,
          });
        } else if (sec.includes("mapping")) {
          core.push({
            id: rawNodeId,
            name,
            kind: "mapper",
            module: mod,
            line: lineNum,
            rawType,
          });
        } else if (sec.includes("notification")) {
          events.push({
            id: rawNodeId,
            name,
            kind: "event",
            module: mod,
            line: lineNum,
            rawType,
          });
        } else if (sec.includes("projection")) {
          projections.push({
            id: rawNodeId,
            name,
            kind: "projection",
            module: mod,
            line: lineNum,
            rawType,
          });
        }
      }
    }
  }

  return { inbound, behaviors, core, events, projections };
}

// ─── Relationship-Aware Architecture Graph Generator ────────────────────────────────

export interface ArchitectureChain {
  id: string;
  module: string;
  feature: string;
  request: {
    name: string;
    kind: "command" | "query";
  };
  handler: {
    name: string;
    line?: string;
    file?: string;
    rawType?: string;
    signature?: string;
  };
  response: {
    name: string;
  };
  event?: {
    name: string;
  };
}

export interface ArchitectureFlowData {
  modules: string[];
  chains: ArchitectureChain[];
  totalHandlers: number;
  totalEvents: number;
  totalMappings: number;
}

/**
 * Derives the feature/domain topic from a handler class name.
 * e.g. "ConfirmReservationCommandHandler" -> "Reservation"
 * e.g. "CreateAvailabilityExceptionCommandHandler" -> "Availability"
 * e.g. "GetCourtByIdQueryHandler" -> "Court"
 */
export function deriveFeature(className: string): string {
  const clean = className.replace(/CommandHandler$|QueryHandler$|EventHandler$|Handler$/, "");
  // Common entity keywords in SCRIPE
  const entities = [
    "Reservation", "Availability", "Facility", "Court", "Resource", "Booking", "Blackout", "Maintenance", "Hold",
    "User", "Account", "Auth", "Role", "Permission", "Tenant", "Signup", "Token",
    "Pipeline", "Lead", "Opportunity", "Deal", "Contact", "Stage",
    "Invoice", "Billing", "Subscription", "Payment", "Commission",
    "Task", "Project", "Board", "Milestone",
    "Employee", "Shift", "Leave", "Department",
    "Regulation", "Consent", "Audit",
    "Plugin", "Integration", "Catalog", "Pricing",
  ];

  for (const ent of entities) {
    if (clean.includes(ent)) return ent;
  }

  // Fallback to camelCase root
  const match = /^[A-Z][a-z]+/.exec(clean);
  return match ? match[0] : "General";
}

/**
 * Parses raw graph output and report to construct full relational CQRS execution chains:
 * Request (Command/Query) ──► Handler ──► Response DTO
 */
export function extractArchitectureFlow(source: string, report?: AfReport | null): ArchitectureFlowData {
  const chains: ArchitectureChain[] = [];
  const moduleSet = new Set<string>();
  let totalHandlers = 0;
  let totalEvents = 0;
  let totalMappings = 0;

  if (report && Array.isArray(report.sections)) {
    for (const section of report.sections) {
      const secName = section.name.toLowerCase();
      if (secName.includes("handler")) totalHandlers += section.items.length;
      if (secName.includes("notification")) totalEvents += section.items.length;
      if (secName.includes("mapping")) totalMappings += section.items.length;

      if (secName.includes("handler")) {
        for (const item of section.items) {
          const mod = moduleOf(item.source);
          moduleSet.add(mod);
          const matchFile = /^(.*)\.cs(?::(\d+))?/.exec(item.id);
          const rawName = matchFile ? matchFile[1].split(/[\/\\]/).pop() ?? item.id : item.id;
          const line = matchFile ? matchFile[2] : undefined;

          // Parse generics from detail: e.g. ": IRequestHandler<ConfirmReservationCommand, Result<ConfirmReservationResult>>"
          const cleanDetail = decodeAstraFlowString(item.detail ?? "");
          const genericMatch = /IRequestHandler<([^,>]+),\s*(?:Result(?:<([^>]+)>)?|([^>]+))>/i.exec(cleanDetail);

          const reqName = genericMatch ? genericMatch[1].trim() : rawName.replace(/Handler$/, "");
          const isQuery = /Query/i.test(reqName);
          const resName = genericMatch ? (genericMatch[2] || genericMatch[3] || "Result").trim() : (isQuery ? "Response" : "Result");
          const feat = deriveFeature(rawName);

          chains.push({
            id: item.id,
            module: mod,
            feature: feat,
            request: {
              name: reqName,
              kind: isQuery ? "query" : "command",
            },
            handler: {
              name: rawName,
              line,
              file: item.source,
              rawType: item.type,
              signature: item.detail ?? undefined,
            },
            response: {
              name: resName,
            },
          });
        }
      }
    }
  } else {
    // Parse from Mermaid graph source
    for (const line of source.split(/\r?\n/)) {
      const m = /^\s*(?:cluster_)?(\w+)\s*-->\s*(\w+)\[(.*)\]/.exec(line);
      if (m) {
        const sec = m[1].toLowerCase();
        const rawNodeId = m[2];
        const rawType = m[3];
        const matchFile = /^(.*)_cs_(\d+)_(.+)$/.exec(rawNodeId);
        const name = matchFile ? matchFile[1] : rawNodeId;
        const lineNum = matchFile ? matchFile[2] : undefined;

        let mod = "Other";
        for (const k of ["Identity", "CRM", "Venue", "Finance", "WorkManagement", "Hrms", "Compliance", "Plugins", "Core"]) {
          if (rawNodeId.toLowerCase().includes(k.toLowerCase())) {
            mod = k;
            break;
          }
        }
        moduleSet.add(mod);

        if (sec.includes("handler")) {
          totalHandlers += 1;
          const isQuery = /query/i.test(name);
          const reqName = name.replace(/Handler$/, "");
          const feat = deriveFeature(name);

          chains.push({
            id: rawNodeId,
            module: mod,
            feature: feat,
            request: {
              name: reqName,
              kind: isQuery ? "query" : "command",
            },
            handler: {
              name,
              line: lineNum,
              rawType,
            },
            response: {
              name: isQuery ? `${reqName.replace(/Query$/, "")}Response` : "Result",
            },
          });
        } else if (sec.includes("notification")) {
          totalEvents += 1;
        } else if (sec.includes("mapping")) {
          totalMappings += 1;
        }
      }
    }
  }

  return {
    modules: Array.from(moduleSet).sort(),
    chains,
    totalHandlers,
    totalEvents,
    totalMappings,
  };
}

/**
 * Generates a clean 2D Bento-style Mermaid diagram where each feature is clustered
 * and commands flow directly to their handlers and response DTOs:
 * Request ──► Handler ──► Response DTO
 * 
 * Completely eliminates the 100,000-pixel single horizontal line!
 */
export function generateSmartMermaidGraph(
  source: string,
  report?: AfReport | null,
  targetModule?: string,
  maxChains = 35
): { text: string; shown: number; hidden: number } {
  const flow = extractArchitectureFlow(source, report);
  let chains = flow.chains;

  if (targetModule && targetModule !== "all" && targetModule !== "SCRIPE-Backend") {
    const modClean = targetModule.replace(/.*[\/\\]Modules[\/\\]([^/\\]+).*/, "$1");
    chains = chains.filter((c) => c.module.toLowerCase() === modClean.toLowerCase());
  }

  const shown = Math.min(chains.length, maxChains);
  const hidden = Math.max(0, chains.length - maxChains);
  const selectedChains = chains.slice(0, maxChains);

  // Group selected chains by Module -> Feature
  const hierarchy: Record<string, Record<string, ArchitectureChain[]>> = {};
  for (const c of selectedChains) {
    if (!hierarchy[c.module]) hierarchy[c.module] = {};
    if (!hierarchy[c.module][c.feature]) hierarchy[c.module][c.feature] = [];
    hierarchy[c.module][c.feature].push(c);
  }

  const lines: string[] = ["flowchart TB"];

  let nodeIndex = 0;
  for (const [mod, features] of Object.entries(hierarchy)) {
    lines.push(`  subgraph cluster_${mod}["🏢 ${mod} Module"]`);
    lines.push("    direction TB");

    for (const [feat, featChains] of Object.entries(features)) {
      lines.push(`    subgraph cluster_${mod}_${feat}["📦 ${feat} Operations"]`);
      lines.push("      direction LR");

      for (const chain of featChains) {
        nodeIndex++;
        const reqId = `req_${nodeIndex}`;
        const hId = `h_${nodeIndex}`;
        const resId = `res_${nodeIndex}`;

        const reqPrefix = chain.request.kind === "command" ? "⚡ CMD" : "🔍 QRY";
        lines.push(`      ${reqId}["${reqPrefix}: ${chain.request.name}"] --> ${hId}["⚙️ ${chain.handler.name}"] --> ${resId}["📄 ${chain.response.name}"]`);
      }

      lines.push("    end");
    }

    lines.push("  end");
  }

  if (selectedChains.length === 0) {
    lines.push("  empty[\"No architectural chains match the active filter\"]");
  }

  return { text: lines.join("\n"), shown, hidden };
}


