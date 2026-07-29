// ─── Docs Client ─────────────────────────────────────────────────
import { request } from "./http";

export const docsClient = {
  // CLI actions
  docsSync: (opts?: { clean?: boolean; dryRun?: boolean; category?: string; lang?: string; force?: boolean; verbose?: boolean }) =>
    request<{ id: string }>("/actions/docs-sync", { method: "POST", body: JSON.stringify(opts ?? {}) }),
  docsValidate: (opts?: { strict?: boolean; category?: string; lang?: string; fix?: boolean }) =>
    request<{ id: string }>("/actions/docs-validate", { method: "POST", body: JSON.stringify(opts ?? {}) }),
  docsExport: (opts?: { format?: string; scope?: string; lang?: string; book?: boolean; page?: string; toc?: boolean; cover?: boolean; theme?: string; noLogo?: boolean; noHeader?: boolean; selfContained?: boolean; flat?: boolean; output?: string }) =>
    request<{ id: string }>("/actions/docs-export", { method: "POST", body: JSON.stringify(opts ?? {}) }),
  docsNew: (category: string, slug: string, opts?: { title?: string; template?: string }) =>
    request<{ id: string }>("/actions/docs-new", { method: "POST", body: JSON.stringify({ category, slug, ...opts }) }),
  docsClean: (opts?: { dryRun?: boolean; orphansOnly?: boolean; lang?: string }) =>
    request<{ id: string }>("/actions/docs-clean", { method: "POST", body: JSON.stringify(opts ?? {}) }),
  docsCoverage: (opts?: { category?: string; lang?: string }) =>
    request<{ id: string }>("/actions/docs-coverage", { method: "POST", body: JSON.stringify(opts ?? {}) }),
  docsDiff: (opts?: { since?: string; stat?: boolean; lang?: string }) =>
    request<{ id: string }>("/actions/docs-diff", { method: "POST", body: JSON.stringify(opts ?? {}) }),
  docsList: (opts?: { orphans?: boolean; stale?: boolean; lowHealth?: boolean; category?: string; lang?: string; sort?: string }) =>
    request<{ id: string }>("/actions/docs-list", { method: "POST", body: JSON.stringify(opts ?? {}) }),
  docsCi: (opts?: { failOnDrift?: boolean; failOnOrphans?: boolean; failOnCoverage?: boolean; failOnHealth?: number; lang?: string }) =>
    request<{ id: string }>("/actions/docs-ci", { method: "POST", body: JSON.stringify(opts ?? {}) }),

  // Content queries
  getDocsTree: (lang?: string) =>
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    request<any[]>(`/docs/tree${lang ? `?lang=${lang}` : "?lang=en"}`),
  getDocsFile: (filePath: string, lang?: string) =>
    request<{ content: string; size: number; modified: string; path: string; lang: string }>(
      `/docs/file?path=${encodeURIComponent(filePath)}&lang=${lang || "en"}`
    ),
  getDocsStats: (opts?: { lang?: string; scope?: string }) =>
    request<{ totalPages: number; totalWords: number; avgHealth: number; totalReadingTimeMin: number }>(
      `/docs/stats?lang=${opts?.lang || "en"}&scope=${opts?.scope || "both"}`
    ),
  searchDocs: (q: string, opts?: { limit?: number; lang?: string }) =>
    request<{ file: string; line: number; context: string }[]>(
      `/docs/search?q=${encodeURIComponent(q)}${opts?.limit ? `&limit=${opts.limit}` : ""}${opts?.lang ? `&lang=${opts.lang}` : "&lang=en"}`
    ),
  getDocsHealth: (opts?: { min?: number; lang?: string; scope?: string }) =>
    request<{ slug: string; score: number; grade: string; file: string }[]>(
      `/docs/health?lang=${opts?.lang || "en"}&scope=${opts?.scope || "both"}${opts?.min !== undefined ? `&min=${opts.min}` : ""}`
    ),
  getDocsHealthDetail: (slug: string, lang?: string) =>
    request<{
      slug: string; score: number; grade: string; words: number;
      breakdown: Array<{ criterion: string; maxPoints: number; earned: number; status: "pass" | "fail"; priority: "high" | "medium" | "low"; suggestion?: string }>;
    }>(`/docs/health-detail?slug=${encodeURIComponent(slug)}&lang=${lang || "en"}`),
  getDocsStale: (opts?: { days?: number; lang?: string }) =>
    request<{ file: string; lastUpdated: string; daysSince: number }[]>(
      `/docs/stale?lang=${opts?.lang || "en"}${opts?.days ? `&days=${opts.days}` : ""}`
    ),
  getDocsLanguages: () =>
    request<{ code: string; synced: boolean; pageCount: number }[]>("/docs/languages"),
  reconcileDocs: (lang: string) =>
    request<{ reconciled: boolean; removed: number; remaining: number }>("/docs/reconcile", {
      method: "POST",
      body: JSON.stringify({ lang }),
    }),
};
