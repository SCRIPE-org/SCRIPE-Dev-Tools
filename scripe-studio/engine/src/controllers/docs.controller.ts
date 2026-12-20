// ─── Docs Controller ──────────────────────────────────────────────
// Documentation management: tree, file read, stats, search, health,
// coverage, stale, reconcile, languages, ingest, and CLI doc actions.

import type { Request, Response } from "express";
import type { IController, ControllerContext } from "../interfaces/index.js";
import { executeCommand } from "../services/cli-executor.js";
import {
  upsertDocsPage, clearDocsPages,
  getDocsPagesByLang as dbGetDocsPagesByLang,
  getDocsStale as dbGetDocsStale,
  getAllDocsLangs as dbGetAllDocsLangs,
  getDatabase,
} from "../services/database.js";
import { sanitizeArg } from "../utils/sanitize.js";
import { resolve } from "path";
import { readFileSync, existsSync, readdirSync, statSync } from "fs";

// ── Types ─────────────────────────────────────────────────────────
type HealthCriterion = {
  criterion: string; maxPoints: number; earned: number;
  status: "pass" | "fail"; priority: "high" | "medium" | "low";
  suggestion?: string;
};

export class DocsController implements IController {
  readonly name = "Docs";

  private docsRoot = "";
  private docsTreeCache: any = null;
  private docsTreeCacheTime = 0;
  private readonly DOCS_CACHE_TTL = 5000;

  // ── Helpers ───────────────────────────────────────────────────
  private matchesScope(filePath: string, scope: string): boolean {
    if (scope === "both") return true;
    const rel = filePath.replace(/\\/g, "/").toLowerCase();
    const isComm = rel.includes("commercial") || rel.includes("comm-");
    return scope === "comm" ? isComm : !isComm;
  }

  private buildDocsTree(dir: string, relBase: string): any[] {
    if (!existsSync(dir)) return [];
    return readdirSync(dir, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((entry) => {
        const rel = `${relBase}/${entry.name}`.replace(/^\//, "");
        const abs = resolve(dir, entry.name);
        if (entry.isDirectory()) {
          return { name: entry.name, path: rel, type: "dir", children: this.buildDocsTree(abs, rel) };
        }
        if (entry.name.endsWith(".md")) {
          const stat = statSync(abs);
          return { name: entry.name, path: rel, type: "file", size: stat.size, modified: stat.mtime };
        }
        return null;
      })
      .filter(Boolean);
  }

  private computeUnifiedHealth(content: string, filePath: string, dbPage?: any) {
    const lines = content.split("\n");
    const words = content.replace(/```[\s\S]*?```/g, "").replace(/[#*>`\[\]]/g, "").trim().split(/\s+/).filter(Boolean).length;
    const headings = lines.filter(l => /^#{1,4}\s/.test(l)).length;
    const codeBlocks = Math.floor((content.match(/```/g) || []).length / 2);
    const mermaid = (content.match(/```mermaid/g) || []).length;
    const tableRows = lines.filter(l => /^\|.*\|$/.test(l.trim())).length;
    const callouts = lines.filter(l => /^>\s*\[!/.test(l)).length;
    const linkCount = lines.filter(l => /\[.*\]\(.*\)/.test(l)).length;
    const hasIntro = lines.slice(1).some(l => l.trim().length > 30 && !l.startsWith("#") && !l.startsWith("|") && !l.startsWith(">") && !l.startsWith("```"));
    const hasSeeAlso = content.includes("## See Also");
    const isComm = filePath.replace(/\\/g, "/").toLowerCase().includes("commercial");
    const sections = lines.filter(l => /^#{2,4}\s/.test(l)).length;

    const breakdown: HealthCriterion[] = [];
    let total = 0;

    const add = (criterion: string, max: number, earned: number, priority: HealthCriterion["priority"], suggestion?: string) => {
      total += earned;
      breakdown.push({ criterion, maxPoints: max, earned, status: earned > 0 ? "pass" : "fail", priority, ...(earned === 0 && suggestion ? { suggestion } : {}) });
    };

    add("Description / Intro", 10, hasIntro ? 10 : 0, "high", "Add an introductory paragraph after the title");
    add("Word Count", 15, words >= (isComm ? 80 : 150) ? 15 : 0, "high", `Expand content — currently ${words} words`);
    add("Code Examples", 15, isComm ? 15 : (codeBlocks >= 1 ? 15 : 0), "high", "Add code blocks with examples");
    add("Visual Aids", 10, (mermaid > 0 || tableRows >= 4 || callouts > 0) ? 10 : 0, "medium", "Add a diagram, table, or comparison");
    add("Reference Tables", 10, tableRows >= 4 ? 10 : (isComm && linkCount >= 2 ? 10 : 0), "medium", "Add a reference table for structured data");
    add("Related Links", 10, (hasSeeAlso || linkCount >= 2) ? 10 : 0, "low", "Add relatedSlugs or cross-references");

    let freshnessEarned = 10;
    let freshnessSuggestion: string | undefined;
    const lastUpdated = dbPage?.last_updated;
    if (lastUpdated) {
      const days = Math.floor((Date.now() - new Date(lastUpdated).getTime()) / 86400000);
      if (days > 90) { freshnessEarned = 0; freshnessSuggestion = `Content is ${days} days old — update lastUpdated`; }
    }
    add("Freshness", 10, freshnessEarned, "high", freshnessSuggestion);
    add("Section Depth", 10, sections >= 2 ? 10 : 0, "low", "Add more sub-sections for depth");
    add("Heading Structure", 5, headings >= 2 ? 5 : 0, "low", "Add heading hierarchy (## / ###)");
    add("Callouts / Tips", 5, callouts >= 1 ? 5 : 0, "low", "Add info boxes or tips (> [!NOTE])");

    const score = Math.min(total, 100);
    const grade = score >= 90 ? "Excellent" : score >= 70 ? "Good" : score >= 50 ? "Needs Work" : "Poor";
    return { score, grade, words, breakdown };
  }

  register({ router, io, scripeRoot }: ControllerContext): void {
    this.docsRoot = resolve(scripeRoot, "docs");
    const docsRoot = this.docsRoot;

    // GET /api/docs/tree
    router.get("/docs/tree", (req: Request, res: Response) => {
      const lang = String(req.query.lang || "en");
      const langDir = resolve(docsRoot, lang);
      if (!existsSync(langDir)) { res.json([]); return; }
      const cacheKey = `tree:${lang}`;
      const now = Date.now();
      if (this.docsTreeCache?._key === cacheKey && now - this.docsTreeCacheTime < this.DOCS_CACHE_TTL) {
        res.json(this.docsTreeCache.data); return;
      }
      const tree = this.buildDocsTree(langDir, "");
      this.docsTreeCache = { _key: cacheKey, data: tree };
      this.docsTreeCacheTime = now;
      res.json(tree);
    });

    // GET /api/docs/file
    router.get("/docs/file", (req: Request, res: Response) => {
      const rel = String(req.query.path || "");
      const lang = String(req.query.lang || "en");
      const langDir = resolve(docsRoot, lang);
      const abs = resolve(langDir, rel);
      if (!abs.startsWith(docsRoot)) { res.status(403).json({ error: "Path traversal denied" }); return; }
      if (!existsSync(abs)) { res.status(404).json({ error: "File not found" }); return; }
      const content = readFileSync(abs, "utf-8");
      const stat = statSync(abs);
      res.json({ content, size: stat.size, modified: stat.mtime, path: rel, lang });
    });

    // GET /api/docs/stats
    router.get("/docs/stats", (req: Request, res: Response) => {
      const lang = String(req.query.lang || "en");
      const scope = String(req.query.scope || "both");
      const langDir = resolve(docsRoot, lang);
      if (!existsSync(langDir)) { res.json({ totalPages: 0, totalWords: 0, avgHealth: 0, totalReadingTimeMin: 0 }); return; }
      let totalPages = 0, totalWords = 0, totalHealth = 0;
      const scan = (dir: string) => {
        for (const e of readdirSync(dir, { withFileTypes: true })) {
          const full = resolve(dir, e.name);
          if (e.isDirectory()) { scan(full); continue; }
          if (!e.name.endsWith(".md") || e.name === "README.md") continue;
          if (!this.matchesScope(full, scope)) continue;
          const content = readFileSync(full, "utf-8");
          totalPages++;
          totalWords += content.replace(/```[\s\S]*?```/g, "").replace(/[#*>`\[\]]/g, "").trim().split(/\s+/).filter(Boolean).length;
          totalHealth += this.computeUnifiedHealth(content, full).score;
        }
      };
      scan(langDir);
      res.json({ totalPages, totalWords, avgHealth: totalPages > 0 ? Math.round(totalHealth / totalPages) : 0, totalReadingTimeMin: totalPages > 0 ? Math.round(totalWords / 200) : 0 });
    });

    // GET /api/docs/search
    router.get("/docs/search", (req: Request, res: Response) => {
      const q = String(req.query.q || "").toLowerCase();
      const limit = Math.min(Number(req.query.limit) || 20, 100);
      const lang = String(req.query.lang || "en");
      if (!q) { res.json([]); return; }
      const base = lang === "en" ? docsRoot : resolve(docsRoot, lang);
      const results: any[] = [];
      const scan = (dir: string) => {
        if (results.length >= limit || !existsSync(dir)) return;
        for (const e of readdirSync(dir, { withFileTypes: true })) {
          const full = resolve(dir, e.name);
          if (e.isDirectory()) { scan(full); continue; }
          if (!e.name.endsWith(".md")) continue;
          const content = readFileSync(full, "utf-8");
          const lines = content.split("\n");
          for (let i = 0; i < lines.length; i++) {
            if (lines[i].toLowerCase().includes(q)) {
              const rel = full.replace(base + "/", "").replace(base + "\\", "");
              results.push({ file: rel, line: i + 1, context: lines.slice(Math.max(0, i - 1), i + 3).join("\n") });
              break;
            }
          }
        }
      };
      scan(base);
      res.json(results.slice(0, limit));
    });

    // GET /api/docs/coverage
    router.get("/docs/coverage", (_req: Request, res: Response) => {
      try {
        const id = executeCommand("scripe", ["docs", "coverage", "--json"], io, { cwd: scripeRoot });
        res.json({ id, message: "Coverage scan started — subscribe to command output" });
      } catch (err: any) { res.status(500).json({ error: err.message }); }
    });

    // GET /api/docs/stale
    router.get("/docs/stale", (req: Request, res: Response) => {
      const days = Number(req.query.days) || 90;
      const lang = String(req.query.lang || "en");
      try {
        const stalePages = dbGetDocsStale(lang, days);
        res.json(stalePages.map(p => ({
          file: p.file_path, lastUpdated: p.last_updated || "unknown",
          daysSince: p.last_updated ? Math.floor((Date.now() - new Date(p.last_updated).getTime()) / 86400000) : 999,
        })));
      } catch { res.json([]); }
    });

    // GET /api/docs/health
    router.get("/docs/health", (req: Request, res: Response) => {
      const min = Number(req.query.min) || 0;
      const lang = String(req.query.lang || "en");
      const scope = String(req.query.scope || "both");
      const health: any[] = [];
      if (!existsSync(docsRoot)) { res.json([]); return; }
      const scan = (dir: string) => {
        for (const e of readdirSync(dir, { withFileTypes: true })) {
          const full = resolve(dir, e.name);
          if (e.isDirectory()) { scan(full); continue; }
          if (!e.name.endsWith(".md") || e.name === "README.md") continue;
          if (!this.matchesScope(full, scope)) continue;
          const content = readFileSync(full, "utf-8");
          const { score, grade } = this.computeUnifiedHealth(content, full);
          const rel = full.replace(/\\/g, "/");
          const slug = rel.substring(rel.lastIndexOf("/") + 1).replace(".md", "");
          if (score >= min) health.push({ slug, score, grade, file: full.replace(docsRoot, "").replace(/\\/g, "/") });
        }
      };
      const healthLangDir = resolve(docsRoot, lang);
      if (existsSync(healthLangDir)) scan(healthLangDir);
      res.json(health.sort((a, b) => a.score - b.score));
    });

    // GET /api/docs/health-detail
    router.get("/docs/health-detail", (req: Request, res: Response) => {
      const slug = String(req.query.slug || "");
      const lang = String(req.query.lang || "en");
      if (!slug) { res.status(400).json({ error: "slug is required" }); return; }
      const dbPages = dbGetDocsPagesByLang(lang);
      const page = dbPages.find(p => p.slug === slug);
      let filePath = "";
      if (page?.file_path) {
        filePath = resolve(docsRoot, lang, page.file_path.replace(/^[\\\/]+/, ""));
      } else {
        const langDir = resolve(docsRoot, lang);
        const slugEnd = slug.split("/").pop() || slug;
        const findFile = (dir: string): string | null => {
          if (!existsSync(dir)) return null;
          for (const e of readdirSync(dir, { withFileTypes: true })) {
            const full = resolve(dir, e.name);
            if (e.isDirectory()) { const r = findFile(full); if (r) return r; }
            else if (e.name.endsWith(".md") && e.name.includes(slugEnd)) return full;
          }
          return null;
        };
        filePath = findFile(langDir) || "";
      }
      if (!filePath || !existsSync(filePath)) { res.status(404).json({ error: `File not found for slug: ${slug}` }); return; }
      const content = readFileSync(filePath, "utf-8");
      const result = this.computeUnifiedHealth(content, filePath, page);
      res.json({ slug, score: result.score, grade: result.grade, words: result.words, breakdown: result.breakdown });
    });

    // POST /api/docs/reconcile
    router.post("/docs/reconcile", (req: Request, res: Response) => {
      try {
        const lang = String(req.body.lang || "en");
        const dbPages = dbGetDocsPagesByLang(lang);
        const langDir = resolve(docsRoot, lang);
        let removed = 0;
        if (!existsSync(langDir)) {
          clearDocsPages(lang); removed = dbPages.length;
        } else {
          for (const p of dbPages) {
            const fullPath = resolve(langDir, p.file_path.replace(/^[\\\/]+/, ""));
            if (!existsSync(fullPath)) {
              getDatabase().prepare("DELETE FROM docs_pages WHERE slug = ? AND lang = ?").run(p.slug, p.lang);
              removed++;
            }
          }
        }
        this.docsTreeCache = null;
        res.json({ reconciled: true, removed, remaining: dbPages.length - removed });
      } catch (err: any) { res.status(500).json({ error: err.message }); }
    });

    // GET /api/docs/languages
    router.get("/docs/languages", (_req: Request, res: Response) => {
      const langs = ["en", "ar", "fr", "ru", "zh", "es", "de"];
      const dbLangs = dbGetAllDocsLangs();
      const dbMap = new Map(dbLangs.map(l => [l.lang, l.pageCount]));
      const result = langs.map((code) => {
        const dir = resolve(docsRoot, code);
        let fsCount = 0;
        if (existsSync(dir)) {
          const count = (d: string) => {
            for (const e of readdirSync(d, { withFileTypes: true })) {
              if (e.isDirectory()) count(resolve(d, e.name));
              else if (e.name.endsWith(".md") && e.name !== "README.md") fsCount++;
            }
          };
          count(dir);
        }
        const pageCount = Math.max(fsCount, dbMap.get(code) || 0);
        return { code, synced: pageCount > 0, pageCount };
      });
      res.json(result);
    });

    // POST /api/docs/ingest
    router.post("/docs/ingest", (req: Request, res: Response) => {
      try {
        const { pages, lang } = req.body;
        if (!pages || !Array.isArray(pages)) { res.status(400).json({ error: "pages array is required" }); return; }
        const targetLang = lang || "en";
        clearDocsPages(targetLang);
        for (const p of pages) {
          upsertDocsPage({
            slug: p.slug, lang: targetLang, title: p.title || "", description: p.description || null,
            category: p.category || "", page_order: p.order || 0, file_path: p.filePath || p.path || "",
            word_count: p.words || 0, section_count: p.sections || 0,
            health_score: p.health || p.healthScore || 0, health_grade: p.healthGrade || p.grade || "—",
            last_updated: p.lastUpdated || null,
          });
        }
        res.json({ inserted: pages.length, lang: targetLang });
      } catch (err: any) { res.status(500).json({ error: err.message }); }
    });

    // CLI doc actions (sync, validate, export, new, clean, coverage, diff, list, ci)
    const docAction = (route: string, buildArgs: (body: any) => string[]) => {
      router.post(`/actions/${route}`, (req: Request, res: Response) => {
        try {
          const args = buildArgs(req.body);
          const id = executeCommand("scripe", args, io, { cwd: scripeRoot });
          if (route.includes("sync") || route.includes("new") || route.includes("clean")) this.docsTreeCache = null;
          res.json({ id });
        } catch (err: any) { res.status(400).json({ error: err.message }); }
      });
    };

    docAction("docs-sync", (b) => {
      const a = ["docs", "sync"];
      if (b.clean) a.push("--clean"); if (b.dryRun) a.push("--dry-run"); if (b.json) a.push("--json");
      if (b.category) a.push("--category", sanitizeArg(b.category, "category"));
      if (b.scope) a.push("--scope", sanitizeArg(b.scope, "scope"));
      if (b.lang) a.push("--lang", sanitizeArg(b.lang, "lang"));
      return a;
    });
    docAction("docs-validate", (b) => {
      const a = ["docs", "validate"];
      if (b.strict) a.push("--strict");
      if (b.category) a.push("--category", sanitizeArg(b.category, "category"));
      if (b.scope) a.push("--scope", sanitizeArg(b.scope, "scope"));
      if (b.lang) a.push("--lang", sanitizeArg(b.lang, "lang"));
      a.push("--json"); return a;
    });
    docAction("docs-export", (b) => {
      const a = ["docs", "export"];
      if (b.format) a.push("--format", sanitizeArg(b.format, "format"));
      if (b.scope) a.push("--scope", sanitizeArg(b.scope, "scope"));
      if (b.lang) a.push("--lang", sanitizeArg(b.lang, "lang"));
      if (b.book) a.push("--book"); if (b.page) a.push("--page", sanitizeArg(b.page, "page"));
      if (b.toc) a.push("--toc"); if (b.cover) a.push("--cover");
      if (b.theme) a.push("--theme", sanitizeArg(b.theme, "theme"));
      if (b.noLogo) a.push("--no-logo"); if (b.noHeader) a.push("--no-header");
      if (b.selfContained) a.push("--self-contained"); if (b.flat) a.push("--flat");
      if (b.output) a.push("--out", sanitizeArg(b.output, "output"));
      return a;
    });
    docAction("docs-new", (b) => {
      if (!b.category || !b.slug) throw new Error("category and slug are required");
      const a = ["docs", "new", sanitizeArg(b.category, "category"), sanitizeArg(b.slug, "slug")];
      if (b.title) a.push("--title", sanitizeArg(b.title, "title"));
      if (b.template) a.push("--template", sanitizeArg(b.template, "template"));
      return a;
    });
    docAction("docs-clean", (b) => {
      const a = ["docs", "clean"];
      if (b.dryRun) a.push("--dry-run"); if (b.orphansOnly) a.push("--orphans-only");
      if (b.scope) a.push("--scope", sanitizeArg(b.scope, "scope"));
      if (b.lang) a.push("--lang", sanitizeArg(b.lang, "lang"));
      return a;
    });
    docAction("docs-coverage", (b) => {
      const a = ["docs", "coverage", "--json"];
      if (b.category) a.push("--category", sanitizeArg(b.category, "category"));
      if (b.scope) a.push("--scope", sanitizeArg(b.scope, "scope"));
      if (b.lang) a.push("--lang", sanitizeArg(b.lang, "lang"));
      return a;
    });
    docAction("docs-diff", (b) => {
      const a = ["docs", "diff"];
      if (b.since) a.push("--since", sanitizeArg(b.since, "since"));
      if (b.stat) a.push("--stat"); if (b.lang) a.push("--lang", sanitizeArg(b.lang, "lang"));
      return a;
    });
    docAction("docs-list", (b) => {
      const a = ["docs", "list"];
      if (b.orphans) a.push("--orphans"); if (b.stale) a.push("--stale"); if (b.lowHealth) a.push("--low-health");
      if (b.category) a.push("--category", sanitizeArg(b.category, "category"));
      if (b.scope) a.push("--scope", sanitizeArg(b.scope, "scope"));
      if (b.lang) a.push("--lang", sanitizeArg(b.lang, "lang"));
      if (b.sort) a.push("--sort", sanitizeArg(b.sort, "sort"));
      return a;
    });
    docAction("docs-ci", (b) => {
      const a = ["docs", "ci", "--json"];
      if (b.failOnDrift === false) a.push("--no-fail-on-drift");
      else if (b.failOnDrift) a.push("--fail-on-drift");
      if (b.failOnOrphans) a.push("--fail-on-orphans");
      if (b.failOnCoverage) a.push("--fail-on-coverage");
      if (b.failOnHealth) a.push("--fail-on-health", String(b.failOnHealth));
      if (b.scope) a.push("--scope", sanitizeArg(b.scope, "scope"));
      if (b.lang) a.push("--lang", sanitizeArg(b.lang, "lang"));
      return a;
    });
  }
}
