// ─── Diagnostics & Architecture Client ───────────────────────────
import { request, rawFetch } from "./http";
import type { ArchCheckReport, ArchHistoryResponse } from "./types";

export const diagnosticsClient = {
  getInfo: () => request<{ id: string }>("/diagnostics/info"),
  listDiagnostics: (type: string, module?: string) =>
    request<{ id: string }>(`/diagnostics/list/${type}${module ? `?module=${module}` : ""}`),

  // Architecture Intelligence
  getGraph: () => request<{ id: string }>("/diagnostics/graph"),
  getStats: () => request<{ id: string }>("/diagnostics/stats"),
  getDiff: (module: string, since?: string) =>
    request<{ id: string }>("/diagnostics/diff", { method: "POST", body: JSON.stringify({ module, since }) }),
  inspectModule: (module: string) => request<{ id: string }>(`/diagnostics/inspect/${module}`),
  scanUnused: (opts?: { type?: string; module?: string }) =>
    request<{ id: string }>("/diagnostics/unused", { method: "POST", body: JSON.stringify(opts ?? {}) }),
  getComplexity: (module?: string) =>
    request<{ id: string }>("/diagnostics/complexity", { method: "POST", body: JSON.stringify({ module }) }),
  mergeCoverage: () => request<{ id: string }>("/diagnostics/coverage-merge", { method: "POST" }),

  // Architecture Compliance Auditor
  archCheck: (opts?: { target?: string; depth?: string; modules?: string[]; exclude?: string[]; features?: string[]; rules?: string[] }) =>
    request<ArchCheckReport>("/diagnostics/arch-check", { method: "POST", body: JSON.stringify(opts ?? {}) }),
  archCheckExport: async (opts: { target?: string; depth?: string; modules?: string[]; exclude?: string[]; features?: string[]; rules?: string[] }, format: "docx" | "html" = "docx") => {
    const res = await rawFetch("/diagnostics/arch-check/export", {
      method: "POST",
      body: JSON.stringify({ options: opts, format }),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`Export failed: ${res.status} ${text}`);
    }
    return res.blob();
  },
  archCheckHistory: () => request<ArchHistoryResponse>("/diagnostics/arch-check/history"),
  getCoverageReport: () => request<{
    percent: number;
    passed: boolean;
    totalLines: number;
    coveredLines: number;
    classes: Array<{ name: string; covered: number; total: number; rate: number }>;
  }>("/diagnostics/coverage-report"),
};
