// Shared types and helpers for the AstraFlow report schema (AstraFlow.Cli 2.2.0).
// Shape comes from the CLI source: sections[].items[] { id, type, source, detail } and findings[] { code, severity, subject, message }.

export interface AfItem { id: string; type: string; source: string; detail?: string | null }
export interface AfSection { name: string; items: AfItem[] }
export interface AfFinding { code: string; severity: string; subject: string; message: string }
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

export interface CompareResult { status: string; added: string[]; removed: string[]; baseline: string }

/** Parse a report if the text is valid report JSON, otherwise null. */
export function parseReport(text: string): AfReport | null {
  try {
    const value = JSON.parse(text);
    if (value && Array.isArray(value.sections) && Array.isArray(value.findings)) return value as AfReport;
  } catch { /* not JSON */ }
  return null;
}

/** Last two path segments of a source file, so long absolute paths stay readable. */
export function shortPath(path: string): string {
  const parts = path.replace(/\\/g, "/").split("/");
  return parts.slice(-2).join("/");
}

/** Which backend module a source path belongs to (…/Modules/<Module>/…), or "Core"/"Host" for shared code. */
export function moduleOf(path: string): string {
  const norm = path.replace(/\\/g, "/");
  const m = /\/Modules\/([^/]+)\//.exec(norm);
  if (m) return m[1];
  if (/\/Core\//.test(norm)) return "Core";
  if (/\/Host\//.test(norm)) return "Host";
  return "Other";
}

export function toCsv(rows: AfItem[]): string {
  const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
  return ["id,type,source,detail", ...rows.map((r) => [r.id, r.type, r.source, r.detail ?? ""].map(esc).join(","))].join("\n");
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

// ─── Mermaid graph filtering ─────────────────────────────────────

export interface GraphSectionInfo { id: string; name: string; items: number }

/**
 * Reads the Mermaid text produced by `astraflow graph` and lists its sections.
 * Format (from the CLI source): `root --> <sectionId>` then `<sectionId> --> <itemId>[<type>]` per item.
 */
export function listGraphSections(source: string): GraphSectionInfo[] {
  const sections = new Map<string, GraphSectionInfo>();
  for (const line of source.split(/\r?\n/)) {
    const root = /^\s*root\s*-->\s*(\w+)\s*$/.exec(line);
    if (root) sections.set(root[1], { id: root[1], name: root[1], items: 0 });
    const sub = /^\s*subgraph\s+(\w+)\[(.*)\]\s*$/.exec(line);
    if (sub && sections.has(sub[1])) sections.get(sub[1])!.name = sub[2];
  }
  for (const line of source.split(/\r?\n/)) {
    const item = /^\s*(\w+)\s*-->\s*\w+\[/.exec(line);
    if (item && sections.has(item[1])) sections.get(item[1])!.items += 1;
  }
  return [...sections.values()];
}

/** Keep only the selected sections and at most `cap` items per section. Returns the filtered Mermaid text. */
export function filterGraph(source: string, selected: Set<string>, cap: number): { text: string; shown: number; hidden: number } {
  const lines = source.split(/\r?\n/);
  const out: string[] = [];
  const counts = new Map<string, number>();
  let currentSubgraph: string | null = null;
  let shown = 0;
  let hidden = 0;

  for (const line of lines) {
    const sub = /^\s*subgraph\s+(\w+)\[/.exec(line);
    if (sub) { currentSubgraph = sub[1]; if (selected.has(sub[1])) out.push(line); continue; }
    if (/^\s*end\s*$/.test(line)) { if (currentSubgraph && selected.has(currentSubgraph)) out.push(line); currentSubgraph = null; continue; }

    const root = /^\s*root\s*-->\s*(\w+)\s*$/.exec(line);
    if (root) { if (selected.has(root[1])) out.push(line); continue; }

    const item = /^(\s*)(\w+)\s*-->\s*(\w+)\[(.*)\]\s*$/.exec(line);
    if (item) {
      if (!selected.has(item[2])) continue;
      const n = (counts.get(item[2]) ?? 0) + 1;
      counts.set(item[2], n);
      if (n > cap) { hidden += 1; continue; }
      shown += 1;
      out.push(`${item[1]}${item[2]} --> ${item[3]}["${nodeLabel(item[3], item[4])}"]`);
      continue;
    }
    out.push(line); // flowchart header and root node
  }
  return { text: out.join("\n"), shown, hidden };
}

/**
 * The CLI labels every node with its type only (e.g. "request-handler"), which makes a large graph unreadable.
 * Its node ids are `<File>_cs_<line>_<type>` (sanitized), so the Studio view labels nodes `<File> :<line>` instead.
 * Downloads still contain the CLI's exact output.
 */
export function nodeLabel(nodeId: string, fallback: string): string {
  const m = /^(.*)_cs_(\d+)_(.+)$/.exec(nodeId);
  const label = m ? `${m[1]} :${m[2]}` : fallback;
  return label.replace(/"/g, "'");
}
