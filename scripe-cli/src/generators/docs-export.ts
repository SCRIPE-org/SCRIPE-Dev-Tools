#!/usr/bin/env tsx
/**
 * SCRIPE Documentation Export Engine v2
 * Professional multi-format export: MD, HTML, PDF, DOCX
 * With syntax highlighting, Mermaid diagrams, and Tech/Comm split
 */

import * as fs from "fs";
import * as path from "path";
import * as os from "os";
import { marked } from "marked";
// @ts-ignore
import hljs from "highlight.js";

function findChromePath(): string | undefined {
  if (process.env.PUPPETEER_EXECUTABLE_PATH) {
    return process.env.PUPPETEER_EXECUTABLE_PATH;
  }

  const homeDir = os.homedir();
  const puppeteerCache = path.join(homeDir, ".cache", "puppeteer", "chrome");
  if (fs.existsSync(puppeteerCache)) {
    try {
      const versions = fs.readdirSync(puppeteerCache);
      for (const ver of versions.reverse()) {
        const verPath = path.join(puppeteerCache, ver);
        if (fs.statSync(verPath).isDirectory()) {
          const platformDirs = fs.readdirSync(verPath);
          for (const pDir of platformDirs) {
            const pDirPath = path.join(verPath, pDir);
            if (fs.statSync(pDirPath).isDirectory()) {
              const exeName = os.platform() === "win32" ? "chrome.exe" : "chrome";
              const possiblePath = path.join(pDirPath, exeName);
              if (fs.existsSync(possiblePath)) {
                return possiblePath;
              }
            }
          }
        }
      }
    } catch (e) {
      // ignore
    }
  }

  // Fallback to common system paths
  if (os.platform() === "win32") {
    const paths = [
      "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
      "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
      "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
      "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"
    ];
    for (const p of paths) {
      if (fs.existsSync(p)) return p;
    }
  } else if (os.platform() === "darwin") {
    const paths = [
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"
    ];
    for (const p of paths) {
      if (fs.existsSync(p)) return p;
    }
  } else {
    // Linux
    const paths = [
      "/usr/bin/google-chrome",
      "/usr/bin/chromium",
      "/usr/bin/chromium-browser"
    ];
    for (const p of paths) {
      if (fs.existsSync(p)) return p;
    }
  }
  return undefined;
}

// ── CLI Args ──────────────────────────────────────────────────
const args = process.argv.slice(2);
function getArg(name: string, def = ""): string {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : def;
}
function hasFlag(name: string): boolean { return args.includes(`--${name}`); }

const FORMAT = getArg("format", "html") as "md" | "html" | "pdf" | "docx";
const SCOPE = getArg("scope", "both") as "tech" | "comm" | "both";
const LANG = getArg("lang", "en");
const BOOK = hasFlag("book");
const TOC = hasFlag("toc") || BOOK;
const COVER = hasFlag("cover") || BOOK;
const PAGE = getArg("page");
const THEME = getArg("theme", "light");
const OUT_DIR = getArg("out", "");
const NO_LOGO = hasFlag("no-logo");
const NO_HEADER = hasFlag("no-header");
const SELF_CONTAINED = hasFlag("self-contained");
const FLAT = hasFlag("flat");
const PRIMARY = getArg("primary", "#0f172a");   // slate-900 (deep navy)
const ACCENT = getArg("accent", "#0ea5e9");      // sky-500 (professional blue)

const ROOT = process.cwd();
const DOCS_ROOT = path.join(ROOT, "docs");
const DEFAULT_OUT = path.join(ROOT, "docs-export");
const outDir = OUT_DIR || DEFAULT_OUT;

// ── Heading slug helper for marked renderer ──────────────────
function headingSlug(text: string): string {
  return text.replace(/<[^>]+>/g, "").replace(/[^a-zA-Z0-9\s-]/g, "").trim().replace(/\s+/g, "-").toLowerCase();
}

// ── Configure marked with syntax highlighting + heading IDs ──
const renderer = new marked.Renderer();
renderer.heading = function (this: any, { tokens, depth }: { tokens: any[]; depth: number }) {
  const text = this.parser.parseInline(tokens);
  const id = headingSlug(text);
  return `<h${depth} id="${id}">${text}</h${depth}>\n`;
};
marked.setOptions({
  renderer,
  highlight(code: string, lang: string) {
    if (lang && hljs.getLanguage(lang)) {
      return hljs.highlight(code, { language: lang }).value;
    }
    return hljs.highlightAuto(code).value;
  },
} as any);

// ── Scope classifier ─────────────────────────────────────────
function isCommercialPath(filePath: string): boolean {
  const rel = filePath.replace(/\\/g, "/").toLowerCase();
  return rel.includes("commercial") || rel.includes("comm-");
}
function matchesScope(filePath: string): boolean {
  if (SCOPE === "both") return true;
  return SCOPE === "comm" ? isCommercialPath(filePath) : !isCommercialPath(filePath);
}

// ── Collect markdown files ───────────────────────────────────
interface DocFile { relPath: string; absPath: string; content: string; title: string; category: string; isCommercial: boolean; }

function collectFiles(lang: string): DocFile[] {
  const langDir = path.join(DOCS_ROOT, lang);
  if (!fs.existsSync(langDir)) return [];
  const files: DocFile[] = [];
  function scan(dir: string) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) { scan(full); continue; }
      if (!e.name.endsWith(".md") || e.name === "README.md") continue;
      if (!matchesScope(full)) continue;
      if (PAGE && !full.includes(PAGE)) continue;
      const content = fs.readFileSync(full, "utf-8");
      const relPath = path.relative(langDir, full).replace(/\\/g, "/");
      const titleMatch = content.match(/^#\s+(.+)/m);
      const title = titleMatch ? titleMatch[1].trim() : e.name.replace(".md", "");
      const parts = relPath.split("/");
      const category = parts.length > 1 ? parts[0] : "General";
      files.push({ relPath, absPath: full, content, title, category, isCommercial: isCommercialPath(full) });
    }
  }
  scan(langDir);
  files.sort((a, b) => a.relPath.localeCompare(b.relPath));
  return files;
}

// ── Split files for "both" mode ──────────────────────────────
function splitByScope(files: DocFile[]): { tech: DocFile[]; comm: DocFile[] } {
  return {
    tech: files.filter(f => !f.isCommercial),
    comm: files.filter(f => f.isCommercial),
  };
}

// ── Logo base64 ──────────────────────────────────────────────
function getLogoBase64(): string {
  const candidatePaths = [
    path.join(ROOT, "SCRIPE-Frontend/public/brand/app-logo-1024.png"),
    path.join(ROOT, "SCRIPE-Frontend/public/app-logo.png"),
    path.join(ROOT, "SCRIPE-Dev-Tools/scripe-studio/ui/public/brand/app-logo-1024.png"),
    path.join(ROOT, "SCRIPE-Dev-Tools/scripe-studio/ui/public/app-logo.png"),
  ];
  for (const p of candidatePaths) {
    if (fs.existsSync(p)) return fs.readFileSync(p).toString("base64");
  }
  return "";
}

// ── Professional CSS ─────────────────────────────────────────
function getCSS(): string {
  const accent = ACCENT;
  const primary = PRIMARY;
  const fontImport = SELF_CONTAINED
    ? `/* self-contained: fonts rely on system fallbacks */`
    : `@import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Fira+Code:wght@400;500&display=swap');`;
  return `
${fontImport}
:root{--bg:#f8fafc;--page-bg:#ffffff;--fg:#1e293b;--muted:#64748b;--accent:${accent};--primary:${primary};--code-bg:#f1f5f9;--border:#e2e8f0;--card-bg:#f8fafc;--pre-bg:#1e293b;--shadow:0 0 40px rgba(0,0,0,0.06)}
@media(prefers-color-scheme:dark){:root:not([data-theme="light"]){--bg:#0d1117;--page-bg:#161b22;--fg:#e6edf3;--muted:#8b949e;--code-bg:#0d1117;--border:#30363d;--card-bg:#161b22;--pre-bg:#0d1117;--shadow:none}}
[data-theme="dark"]{--bg:#0d1117;--page-bg:#161b22;--fg:#e6edf3;--muted:#8b949e;--code-bg:#0d1117;--border:#30363d;--card-bg:#161b22;--pre-bg:#0d1117;--shadow:none}
*{box-sizing:border-box;margin:0;padding:0}
html{scroll-behavior:smooth}
body{font-family:'Inter',system-ui,sans-serif;background:var(--bg);color:var(--fg);line-height:1.75;font-size:15px;transition:background .3s,color .3s}
.container{max-width:880px;margin:0 auto;padding:48px 40px;background:var(--page-bg);min-height:100vh;box-shadow:var(--shadow);transition:background .3s}
h1{font-size:1.9em;font-weight:800;margin:2em 0 .5em;color:var(--primary);border-bottom:3px solid ${accent}40;padding-bottom:10px;letter-spacing:-.02em}
h2{font-size:1.45em;font-weight:700;margin:1.6em 0 .5em;color:var(--primary);letter-spacing:-.01em;position:relative}
h3{font-size:1.15em;font-weight:600;margin:1.3em 0 .4em;color:var(--fg);position:relative}
h4{font-size:1em;font-weight:600;margin:1em 0 .3em;color:var(--muted)}
h2 .anchor-link,h3 .anchor-link{opacity:0;font-size:.7em;margin-left:.4em;color:var(--accent);text-decoration:none;border:none;transition:opacity .2s;cursor:pointer;vertical-align:middle}
h2:hover .anchor-link,h3:hover .anchor-link{opacity:.7}
h2 .anchor-link:hover,h3 .anchor-link:hover{opacity:1}
p{margin:.75em 0}
a{color:var(--accent);text-decoration:none;border-bottom:1px solid ${accent}40;transition:border-color .2s}
a:hover{border-bottom-color:var(--accent)}
code{background:var(--code-bg);padding:2px 7px;border-radius:5px;font-size:.85em;font-family:'Fira Code',monospace;border:1px solid var(--border)}
pre{background:var(--pre-bg);border:1px solid var(--border);border-radius:10px;padding:20px;overflow-x:auto;margin:1.2em 0;font-size:.85em;line-height:1.6;color:#e2e8f0;position:relative}
pre code{background:none;padding:0;border:none;font-size:1em;color:inherit}
.copy-btn{position:absolute;top:8px;right:8px;background:rgba(255,255,255,.1);border:1px solid rgba(255,255,255,.15);color:#94a3b8;border-radius:6px;padding:4px 10px;font-size:.72em;font-family:'Inter',system-ui,sans-serif;cursor:pointer;opacity:0;transition:opacity .2s,background .2s}
pre:hover .copy-btn{opacity:1}
.copy-btn:hover{background:rgba(255,255,255,.2);color:#e2e8f0}
.copy-btn.copied{color:#10b981;border-color:#10b981}
.hljs-keyword,.hljs-selector-tag,.hljs-built_in{color:#c678dd}
.hljs-string,.hljs-attr{color:#98c379}
.hljs-number,.hljs-literal{color:#d19a66}
.hljs-comment{color:#5c6370;font-style:italic}
.hljs-function .hljs-title,.hljs-title.function_{color:#61afef}
.hljs-type,.hljs-class .hljs-title{color:#e5c07b}
.hljs-variable,.hljs-template-variable{color:#e06c75}
table{width:100%;border-collapse:collapse;margin:1.2em 0;font-size:.9em;border-radius:8px;overflow:hidden;border:1px solid var(--border)}
th{background:var(--primary);font-weight:600;color:#fff;text-transform:uppercase;font-size:.75em;letter-spacing:.06em}
th,td{border:1px solid var(--border);padding:10px 16px;text-align:left}
tr:nth-child(even){background:var(--card-bg)}
blockquote{border-left:4px solid var(--accent);padding:14px 20px;margin:1.2em 0;background:${accent}0a;border-radius:0 8px 8px 0;color:var(--fg);font-style:normal}
blockquote p:first-child strong{color:var(--accent);font-weight:700;font-style:normal}
.callout-note{border-left-color:#3b82f6;background:#3b82f60a}
.callout-tip{border-left-color:#10b981;background:#10b9810a}
.callout-important{border-left-color:#8b5cf6;background:#8b5cf60a}
.callout-warning{border-left-color:#f59e0b;background:#f59e0b0a}
.callout-caution{border-left-color:#ef4444;background:#ef44440a}
hr{border:none;height:1px;background:linear-gradient(to right,transparent,var(--border),transparent);margin:2.5em 0}
ul,ol{margin:.6em 0;padding-left:1.6em}
li{margin:.35em 0}
li::marker{color:var(--accent)}
img{max-width:100%;border-radius:8px}
.mermaid{background:var(--page-bg);border:1px solid var(--border);border-radius:10px;padding:24px;margin:1.2em 0;text-align:center;overflow-x:auto}
.mermaid svg{max-width:100%}
.cover{min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:80px 40px;page-break-after:always;background:linear-gradient(160deg,${primary}08 0%,var(--page-bg) 40%,${accent}06 100%);border-bottom:4px solid ${accent}}
.cover .logo{width:120px;margin-bottom:40px;filter:drop-shadow(0 8px 24px ${accent}30)}
.cover h1{font-size:3.6em;border:none;color:var(--primary);margin:0 0 .15em;letter-spacing:-.04em}
.cover .subtitle{font-size:1.4em;color:var(--muted);margin-bottom:2em;font-weight:500}
.cover .meta{font-size:.95em;color:var(--muted);line-height:2.2}
.cover .badge{display:inline-block;background:var(--accent);color:white;padding:6px 20px;border-radius:20px;font-size:.8em;font-weight:600;margin-top:28px}
.toc{page-break-after:always;padding:60px 0}
.toc h2{color:var(--primary);font-size:1.6em;margin-bottom:1em;border-bottom:2px solid ${accent}40;padding-bottom:8px}
.toc ul{list-style:none;padding:0}
.toc li{padding:10px 0;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;transition:background .15s}
.toc li:hover{background:${accent}06;padding-left:8px;border-radius:6px}
.toc a{color:var(--fg);font-weight:500;text-decoration:none;border:none}
.toc a:hover{color:var(--accent)}
.toc .cat{font-size:.78em;color:var(--muted);font-family:'Fira Code',monospace}
.toc .part-header{font-weight:700;font-size:1.1em;color:var(--accent);margin-top:20px;padding-bottom:6px;border-bottom:2px solid ${accent}30}
.chapter-sep{page-break-before:always;min-height:200px;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:60px 0 24px;text-align:center}
.chapter-sep h2{color:var(--primary);font-size:1.8em;font-weight:800;letter-spacing:-.02em}
.chapter-sep .line{width:60px;height:4px;background:linear-gradient(to right,${accent},${primary});margin:12px auto;border-radius:2px}
.page-header{display:flex;justify-content:space-between;align-items:center;padding:6px 0;margin-bottom:16px;border-bottom:1px solid var(--border);font-size:.7em;color:var(--muted);font-weight:500}
#progress-bar{position:fixed;top:0;left:0;height:3px;background:linear-gradient(to right,${accent},${primary});z-index:9999;transition:width .1s}
#back-to-top{position:fixed;bottom:32px;right:32px;width:44px;height:44px;border-radius:50%;background:var(--primary);color:#fff;border:none;font-size:20px;cursor:pointer;opacity:0;transition:opacity .3s;z-index:999;box-shadow:0 4px 12px rgba(0,0,0,.2);display:flex;align-items:center;justify-content:center}
#back-to-top.visible{opacity:1}
#back-to-top:hover{background:var(--accent);transform:scale(1.1)}
#theme-toggle{position:fixed;bottom:32px;right:88px;width:44px;height:44px;border-radius:50%;background:var(--card-bg);color:var(--fg);border:1px solid var(--border);font-size:18px;cursor:pointer;z-index:999;box-shadow:0 4px 12px rgba(0,0,0,.1);display:flex;align-items:center;justify-content:center;transition:all .3s}
#theme-toggle:hover{background:var(--accent);color:#fff;border-color:var(--accent)}
@media(max-width:640px){.container{padding:20px 16px}h1{font-size:1.5em}.cover h1{font-size:2.4em}.toc li{flex-direction:column;align-items:flex-start;gap:4px}table{font-size:.8em}th,td{padding:6px 8px}#back-to-top,#theme-toggle{width:38px;height:38px;font-size:16px}#theme-toggle{right:78px}}
@media print{body{font-size:11pt;background:#fff;color:#1e293b}.container{box-shadow:none;padding:0;background:#fff}@page{margin:.9in .8in;@bottom-center{content:counter(page);font-size:9pt;color:#64748b}}#progress-bar,#back-to-top,#theme-toggle{display:none!important}.cover{min-height:auto;padding-top:200px}th{background:#0f172a;color:#fff}tr:nth-child(even){background:#f8fafc}}
`;
}


// ── Cover Page HTML ──────────────────────────────────────────
function buildCoverHTML(fileCount: number, lang: string): string {
  const logo64 = getLogoBase64();
  const logoTag = logo64 && !NO_LOGO ? `<img class="logo" src="data:image/png;base64,${logo64}" alt="SCRIPE" />` : "";
  const scopeLabel = SCOPE === "tech" ? "Technical Documentation" : SCOPE === "comm" ? "Commercial Documentation" : "Complete Reference";
  const date = new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
  const version = "v3.0";
 return `<div class="cover">${logoTag}<h1>SCRIPE</h1><p class="subtitle">${scopeLabel}</p><p class="meta">${fileCount} pages ${lang.toUpperCase()} Generated ${date}</p><span class="badge">${version}</span></div>`;
}

// ── TOC Builder (with Tech/Comm split for "both" mode) ───────
function buildTocHTML(files: DocFile[]): string {
  let html = `<div class="toc"><h2>Table of Contents</h2><ul>`;
  if (SCOPE === "both") {
    const { tech, comm } = splitByScope(files);
    let idx = 1;
    if (tech.length > 0) {
 html += `<li class="part-header">Part I -- Technical Documentation</li>`;
      for (const f of tech) { html += `<li><a href="#chapter-${slugify(f.relPath)}">${idx}. ${f.title}</a><span class="cat">${f.category}</span></li>`; idx++; }
    }
    if (comm.length > 0) {
 html += `<li class="part-header">Part II -- Commercial Documentation</li>`;
      for (const f of comm) { html += `<li><a href="#chapter-${slugify(f.relPath)}">${idx}. ${f.title}</a><span class="cat">${f.category}</span></li>`; idx++; }
    }
  } else {
    let idx = 1;
    const byCategory = new Map<string, DocFile[]>();
    for (const f of files) { const list = byCategory.get(f.category) || []; list.push(f); byCategory.set(f.category, list); }
    for (const [cat, catFiles] of byCategory) {
      html += `<li style="font-weight:700;margin-top:12px">${cat}</li>`;
      for (const f of catFiles) { html += `<li><a href="#chapter-${slugify(f.relPath)}">${idx}. ${f.title}</a><span class="cat">${f.relPath}</span></li>`; idx++; }
    }
  }
  html += `</ul></div>`;
  return html;
}

// ── Slug helper ─────────────────────────────────────────────
function slugify(relPath: string): string {
  return relPath.replace(/\.md$/i, "").replace(/[\/\\]/g, "-").replace(/[^a-zA-Z0-9-]/g, "").toLowerCase();
}

// ── Order files with Tech first, then Comm for "both" mode ──
function orderFiles(files: DocFile[]): DocFile[] {
  if (SCOPE !== "both") return files;
  const { tech, comm } = splitByScope(files);
  return [...tech, ...comm];
}

// ── Resolve See Also / relative links in book mode ──────────
function resolveBookLinks(html: string, allFiles: DocFile[]): string {
  const fileMap = new Map<string, string>();
  // Map of directory paths to first file's slug (for links pointing to directories)
  const dirMap = new Map<string, string>();
  for (const f of allFiles) {
    const slug = slugify(f.relPath);
    fileMap.set(f.relPath, slug);
    fileMap.set(f.relPath.replace(/\.md$/i, ""), slug);
    fileMap.set(path.basename(f.relPath, ".md"), slug);
    const parts = f.relPath.replace(/\.md$/i, "").split(/[\/\\]/);
    if (parts.length >= 2) fileMap.set(parts.slice(-2).join("/"), slug);
    // Build directory map: technical-docs/03-features → first file in that dir
    const dirPath = path.dirname(f.relPath).replace(/\\/g, "/");
    if (!dirMap.has(dirPath)) dirMap.set(dirPath, slug);
    // Also map just the last 2 segments of the dir: 09-modules/entitlements
    const dirParts = dirPath.split("/");
    if (dirParts.length >= 2) {
      const short = dirParts.slice(-2).join("/");
      if (!dirMap.has(short)) dirMap.set(short, slug);
    }
  }
  return html.replace(/href="([^"#]*?)"/g, (_m, href: string) => {
    if (href.startsWith("http") || href.startsWith("#") || href.startsWith("mailto:")) return _m;
    let clean = decodeURIComponent(href).replace(/^file:\/\/\//g, "");
    clean = clean.replace(/^(\.\.\/)+/g, "").replace(/^\.\//g, "");
    const withoutMd = clean.replace(/\.md$/i, "");
    // Try exact file match first
    for (const [key, slug] of fileMap) {
      if (clean === key || withoutMd === key || clean.endsWith(key) || withoutMd.endsWith(key) || key.endsWith(withoutMd)) {
        return `href="#chapter-${slug}"`;
      }
    }
    // Try directory match (See Also links often point to directories)
    for (const [dir, slug] of dirMap) {
      if (withoutMd === dir || withoutMd.endsWith(dir) || dir.endsWith(withoutMd)) {
        return `href="#chapter-${slug}"`;
      }
    }
    return _m;
  });
}

// ── Convert markdown to styled HTML ─────────────────────────
function mdToHtml(content: string, allFiles?: DocFile[]): string {
  let md = content.replace(/^---[\s\S]*?---\n*/m, "");
  md = md.replace(/<!--[\s\S]*?-->/g, "");
  // Strip raw locale keys like [features.emailSystem.pipelineTitle] or [commercial.roadmap.tblNextR1C1]
  // ── Pattern: [word.word.wordOrCamelCase123]  must have at least 2 dots ──
  md = md.replace(/\[([a-zA-Z]+\.[a-zA-Z]+\.[a-zA-Z0-9_.]+)\]/g, "");
  // Mermaid blocks
  md = md.replace(/```mermaid\n([\s\S]*?)```/g, (_m, code) => `<div class="mermaid">${code.trim()}</div>`);
  // Callouts with CSS classes
  md = md.replace(/^>\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\n((?:>.*\n?)*)/gm, (_m, type, body) => {
    const text = body.replace(/^>\s?/gm, "").trim();
    const cls = `callout-${type.toLowerCase()}`;
    return `<blockquote class="${cls}"><p><strong>${type}</strong></p><p>${text}</p></blockquote>\n`;
  });
  let html = marked.parse(md, { async: false }) as string;
  // Sanitize literal <script> tags in doc content (e.g. security docs discussing XSS)
  html = html.replace(/<script(?![^>]*src=)/gi, "&lt;script");
  html = html.replace(/<\/script>/gi, "&lt;/script&gt;");
  // Post-parse cleanup: strip any locale keys that survived markdown processing (e.g. inside tables/links)
  html = html.replace(/\[([a-zA-Z]+\.[a-zA-Z]+\.[a-zA-Z0-9_.]+)\]/g, "");
  // Remove table rows where ALL cells are empty (left behind after locale key stripping)
  html = html.replace(/<tr>\s*(<td[^>]*>\s*<\/td>\s*)+<\/tr>/gi, "");
  // Remove tables that have only a header row and no data rows left
  html = html.replace(/<table>\s*<thead>[\s\S]*?<\/thead>\s*<tbody>\s*<\/tbody>\s*<\/table>/gi, "");
  // Resolve links in book mode
  if (BOOK && allFiles) html = resolveBookLinks(html, allFiles);
  return html;
}

// ── Build full HTML document ────────────────────────────────
function buildFullHTML(files: DocFile[]): string {
  const css = getCSS();
  const ordered = orderFiles(files);
  let body = "";
  if (COVER) body += buildCoverHTML(files.length, LANG);
  if (TOC) body += buildTocHTML(ordered);
  let idx = 1;
  let prevComm: boolean | null = null;
  for (const f of ordered) {
    if (SCOPE === "both" && prevComm === null) {
 body += `<div class="chapter-sep"><div class="line"></div><h2>Part I -- Technical</h2><div class="line"></div></div>`;
    }
    if (SCOPE === "both" && prevComm !== null && f.isCommercial !== prevComm && f.isCommercial) {
 body += `<div class="chapter-sep"><div class="line"></div><h2>Part II -- Commercial</h2><div class="line"></div></div>`;
    }
    prevComm = f.isCommercial;
    if (!NO_HEADER && BOOK) {
 body += `<div class="page-header"><span>SCRIPE ${f.category}</span><span>Ch ${idx}</span></div>`;
    }
    body += `<div id="chapter-${slugify(f.relPath)}">${mdToHtml(f.content, ordered)}</div>`;
    if (BOOK) body += `<hr />`;
    idx++;
  }
  // Mermaid: classic script tag (ESM blocked on file:// by CORS)
  // ── In self-contained mode, skip CDN  diagrams render as raw text ──
  const mermaidScript = SELF_CONTAINED ? `<!-- self-contained: mermaid CDN skipped -->` : `<script src="https://cdn.jsdelivr.net/npm/mermaid@10/dist/mermaid.min.js"></script>
<script>
document.addEventListener('DOMContentLoaded',function(){
  if(typeof mermaid!=='undefined'){
    var isDark=document.documentElement.getAttribute('data-theme')==='dark'||(!document.documentElement.getAttribute('data-theme')&&window.matchMedia('(prefers-color-scheme:dark)').matches);
    mermaid.initialize({startOnLoad:false,theme:isDark?'dark':'default',securityLevel:'loose'});
    mermaid.run({querySelector:'.mermaid'}).catch(function(){});
  }
});
</script>`;
  // Interactive JS: progress bar + back-to-top + theme toggle
  const interactiveJS = `<script>
document.addEventListener('DOMContentLoaded',function(){
  var pb=document.getElementById('progress-bar');
  var btn=document.getElementById('back-to-top');
  var toggle=document.getElementById('theme-toggle');
  // Progress bar + back-to-top
  if(pb&&btn){
    window.addEventListener('scroll',function(){
      var h=document.documentElement.scrollHeight-window.innerHeight;
      var p=h>0?(window.scrollY/h)*100:0;
      pb.style.width=p+'%';
      if(window.scrollY>400){btn.classList.add('visible')}else{btn.classList.remove('visible')}
    });
    btn.addEventListener('click',function(){window.scrollTo({top:0,behavior:'smooth'})});
  }
  // Theme toggle with localStorage persistence
  if(toggle){
    var saved=localStorage.getItem('scripe-docs-theme');
    if(saved){document.documentElement.setAttribute('data-theme',saved);updateIcon(saved==='dark');}
    toggle.addEventListener('click',function(){
      var current=document.documentElement.getAttribute('data-theme');
      var isDark=current==='dark'||(current!=='light'&&window.matchMedia('(prefers-color-scheme:dark)').matches);
      var next=isDark?'light':'dark';
      document.documentElement.setAttribute('data-theme',next);
      localStorage.setItem('scripe-docs-theme',next);
      updateIcon(next==='dark');
    });
  }
  function updateIcon(dark){if(toggle)toggle.textContent=dark?'\u2600':'\u263D';}
  // Set initial icon
  var initDark=document.documentElement.getAttribute('data-theme')==='dark'||(!document.documentElement.getAttribute('data-theme')&&window.matchMedia('(prefers-color-scheme:dark)').matches);
  updateIcon(initDark);
  // Copy-to-clipboard for code blocks
  document.querySelectorAll('pre').forEach(function(pre){
    var btn=document.createElement('button');btn.className='copy-btn';btn.textContent='Copy';
    btn.addEventListener('click',function(){
      var code=pre.querySelector('code');var text=(code?code.textContent:pre.textContent)||'';
      function onSuccess(){btn.textContent='Copied!';btn.classList.add('copied');setTimeout(function(){btn.textContent='Copy';btn.classList.remove('copied')},1500);}
      if(navigator.clipboard&&navigator.clipboard.writeText){
        navigator.clipboard.writeText(text).then(onSuccess).catch(fallbackCopy);
      }else{fallbackCopy();}
      function fallbackCopy(){var ta=document.createElement('textarea');ta.value=text;ta.style.cssText='position:fixed;left:-9999px';document.body.appendChild(ta);ta.select();try{document.execCommand('copy');onSuccess();}catch(e){}document.body.removeChild(ta);}
    });
    pre.appendChild(btn);
  });
  // Heading anchor links
  document.querySelectorAll('h2[id],h3[id]').forEach(function(h){
    var a=document.createElement('a');a.className='anchor-link';a.href='#'+h.id;a.textContent='\u00A7';a.title='Link to this section';
    h.appendChild(a);
  });
});
</script>`;
  return `<!DOCTYPE html><html lang="${LANG}"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SCRIPE Documentation</title><style>${css}</style></head><body><div id="progress-bar"></div><div class="container">${body}</div><button id="theme-toggle" title="Toggle dark/light mode">&#9789;</button><button id="back-to-top" title="Back to top">&#8593;</button>${mermaidScript}${interactiveJS}</body></html>`;
}

// ── Grouping helpers ────────────────────────────────────────
/** Convert folder name like "03-features" → "Features" */
function prettifyFolder(name: string): string {
  return name.replace(/^\d+-/, "").replace(/-/g, " ").replace(/\b\w/g, c => c.toUpperCase());
}

/** Group files by their directory tree: { dirPath → DocFile[] } */
function groupByDirectory(files: DocFile[]): Map<string, DocFile[]> {
  const map = new Map<string, DocFile[]>();
  for (const f of files) {
    const parts = f.relPath.split("/");
    const dir = parts.slice(0, -1).join("/"); // e.g. "technical-docs/03-features"
    if (!map.has(dir)) map.set(dir, []);
    map.get(dir)!.push(f);
  }
  return map;
}

/** Build a lightweight index page (hub or section) */
function buildIndexPage(title: string, breadcrumbs: { label: string; href: string }[], sections: { label: string; href: string; count: number; description?: string }[], isLeaf = false): string {
  const css = getCSS();
  const logo = getLogoBase64();
 const bc = breadcrumbs.map(b => `<a href="${b.href}" style="color:var(--accent);text-decoration:none">${b.label}</a>`).join(` <span style="color:var(--muted)"></span> `);
  const logoImg = logo ? `<img src="data:image/png;base64,${logo}" style="height:36px;margin-right:12px;vertical-align:middle" />` : "";
  const cards = sections.map(s => {
    const meta = isLeaf
      ? `Chapter ${s.count}`
 : `${s.count} page${s.count !== 1 ? "s" : ""}${s.description ? ` ${s.description}` : ""}`;
    return `
    <a href="${s.href}" class="index-card">
      <div class="card-title">${s.label}</div>
      <div class="card-meta">${meta}</div>
    </a>`;
  }).join("\n");
 return `<!DOCTYPE html><html lang="${LANG}"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} -- SCRIPE</title>
<style>${css}
.index-header{text-align:center;padding:60px 20px 40px}
.index-header h1{font-size:2rem;margin:12px 0 4px;color:var(--fg)}
.index-header .subtitle{color:var(--muted);font-size:.95em}
.breadcrumb{padding:12px 40px;font-size:.85em;color:var(--muted)}
.index-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:16px;padding:0 40px 60px;max-width:1100px;margin:0 auto}
.index-card{display:block;background:var(--card-bg);border:1px solid var(--border);border-radius:12px;padding:24px;text-decoration:none;transition:transform .15s,box-shadow .15s,border-color .15s}
.index-card:hover{transform:translateY(-2px);box-shadow:0 8px 24px rgba(0,0,0,.08);border-color:var(--accent)}
.card-title{font-size:1.1em;font-weight:600;color:var(--fg);margin-bottom:6px}
.card-meta{font-size:.82em;color:var(--muted)}
.scope-badge{display:inline-block;padding:3px 10px;border-radius:20px;font-size:.7em;font-weight:600;text-transform:uppercase;letter-spacing:.05em;margin-left:8px}
.scope-tech{background:rgba(14,165,233,.12);color:#0ea5e9}
.scope-comm{background:rgba(168,85,247,.12);color:#a855f7}
</style></head><body>
<div class="index-header">
  ${logoImg}<h1>${title}</h1>
 <div class="subtitle">SCRIPE Documentation Export ${LANG.toUpperCase()}</div>
</div>
${breadcrumbs.length > 0 ? `<div class="breadcrumb">${bc}</div>` : ""}
<div class="index-grid">${cards}</div>
<button id="theme-toggle" title="Toggle dark/light mode">&#9789;</button>
<script>
(function(){
  var t=document.getElementById('theme-toggle');
  var s=localStorage.getItem('scripe-docs-theme');
  if(s)document.documentElement.setAttribute('data-theme',s);
  function u(d){if(t)t.textContent=d?'\u2600':'\u263D';}
  u(s==='dark'||(!s&&window.matchMedia('(prefers-color-scheme:dark)').matches));
  if(t)t.addEventListener('click',function(){
    var c=document.documentElement.getAttribute('data-theme');
    var d=c==='dark'||(c!=='light'&&window.matchMedia('(prefers-color-scheme:dark)').matches);
    var n=d?'light':'dark';
    document.documentElement.setAttribute('data-theme',n);
    localStorage.setItem('scripe-docs-theme',n);u(n==='dark');
  });
})();
</script>
</body></html>`;
}

// ── Export HTML ─────────────────────────────────────────────
function exportHTML(files: DocFile[]) {
  fs.mkdirSync(outDir, { recursive: true });
  if (BOOK) {
    const outPath = path.join(outDir, `scripe-docs-${SCOPE}-${LANG}.html`);
    fs.writeFileSync(outPath, buildFullHTML(files), "utf-8");
    console.log(`✅ HTML book → ${outPath}`);
    return;
  }
  if (FLAT) {
    // Legacy flat export
    for (const f of files) {
      const slug = f.relPath.replace(/\//g, "-").replace(".md", "");
      fs.writeFileSync(path.join(outDir, `${slug}.html`), buildFullHTML([f]), "utf-8");
    }
    console.log(`✅ ${files.length} HTML files (flat) → ${outDir}/`);
    return;
  }
  // ── Grouped export ──────────────────────────────────────
  const grouped = groupByDirectory(files);
  const scopeDirs = new Map<string, { label: string; count: number; badge: string }>();
  let totalFiles = 0;
  // Write individual HTML files into grouped directories
  for (const [dir, dirFiles] of grouped) {
    const outSubDir = path.join(outDir, dir);
    fs.mkdirSync(outSubDir, { recursive: true });
    for (const f of dirFiles) {
      const fileName = path.basename(f.relPath, ".md") + ".html";
      fs.writeFileSync(path.join(outSubDir, fileName), buildFullHTML([f]), "utf-8");
      totalFiles++;
    }
    // Build section index
    const parts = dir.split("/");
    const sectionTitle = prettifyFolder(parts[parts.length - 1]);
    const parentDir = parts.slice(0, -1).join("/");
    const depth = parts.length;
    const breadcrumbs: { label: string; href: string }[] = [{ label: "Home", href: "../".repeat(depth) + "index.html" }];
    for (let i = 0; i < parts.length - 1; i++) {
      breadcrumbs.push({ label: prettifyFolder(parts[i]), href: "../".repeat(depth - 1 - i) + "index.html" });
    }
    const pageSections = dirFiles.map(f => ({
      label: f.title,
      href: path.basename(f.relPath, ".md") + ".html",
      count: 1,
    }));
    // Use a simple numbered list layout for section index
    const sectionIndex = buildIndexPage(sectionTitle, breadcrumbs, pageSections.map((s, i) => ({ ...s, count: i + 1, description: undefined })), true);
    fs.writeFileSync(path.join(outSubDir, "index.html"), sectionIndex, "utf-8");
    // Track scope directories for parent indices
    const scopeDir = parts[0]; // "technical-docs" or "commercial-docs"
    if (!scopeDirs.has(scopeDir)) {
      const isComm = scopeDir.includes("commercial");
      scopeDirs.set(scopeDir, { label: isComm ? "Commercial Documentation" : "Technical Documentation", count: 0, badge: isComm ? "comm" : "tech" });
    }
    scopeDirs.get(scopeDir)!.count += dirFiles.length;
  }
  // Build scope-level indices (technical-docs/index.html, commercial-docs/index.html)
  for (const [scopeDir, info] of scopeDirs) {
    const scopeSubDirs = [...grouped.keys()].filter(d => d.startsWith(scopeDir + "/")).sort();
    const sections = scopeSubDirs.map(d => {
 const sectionName = d.split("/").slice(1).map(prettifyFolder).join(" ");
      const count = grouped.get(d)?.length || 0;
      return { label: sectionName, href: d.replace(scopeDir + "/", "") + "/index.html", count };
    });
    const scopeIndex = buildIndexPage(info.label, [{ label: "Home", href: "../index.html" }], sections);
    fs.mkdirSync(path.join(outDir, scopeDir), { recursive: true });
    fs.writeFileSync(path.join(outDir, scopeDir, "index.html"), scopeIndex, "utf-8");
  }
  // Build root hub index
  const hubSections = [...scopeDirs.entries()].map(([dir, info]) => ({
    label: info.label,
    href: dir + "/index.html",
    count: info.count,
    description: info.badge === "tech" ? "Architecture, API, Security, Tutorials" : "Platform, Pricing, Modules, Support",
  }));
  const hubIndex = buildIndexPage("SCRIPE Documentation", [], hubSections);
  fs.writeFileSync(path.join(outDir, "index.html"), hubIndex, "utf-8");
  const dirCount = grouped.size;
  console.log(`✅ ${totalFiles} HTML files in ${dirCount} sections → ${outDir}/`);
  console.log(`   Hub: ${outDir}/index.html`);
}

// ── Export MD ───────────────────────────────────────────────
function exportMD(files: DocFile[]) {
  fs.mkdirSync(outDir, { recursive: true });
  if (BOOK) {
    const ordered = orderFiles(files);
    let md = `# SCRIPE Documentation\n\n---\n\n`;
    if (SCOPE === "both") {
      const { tech, comm } = splitByScope(files);
 md += `## Part I -- Technical\n\n---\n\n`;
      for (const f of tech) md += f.content.replace(/^---[\s\S]*?---\n*/m, "").replace(/\[([a-zA-Z]+\.[a-zA-Z]+\.[a-zA-Z0-9_.]+)\]/g, "") + "\n\n---\n\n";
 md += `## Part II -- Commercial\n\n---\n\n`;
      for (const f of comm) md += f.content.replace(/^---[\s\S]*?---\n*/m, "").replace(/\[([a-zA-Z]+\.[a-zA-Z]+\.[a-zA-Z0-9_.]+)\]/g, "") + "\n\n---\n\n";
    } else {
      for (const f of ordered) md += f.content.replace(/^---[\s\S]*?---\n*/m, "").replace(/\[([a-zA-Z]+\.[a-zA-Z]+\.[a-zA-Z0-9_.]+)\]/g, "") + "\n\n---\n\n";
    }
    const outPath = path.join(outDir, `scripe-docs-${SCOPE}-${LANG}.md`);
    fs.writeFileSync(outPath, md, "utf-8");
    console.log(`✅ MD book → ${outPath}`);
    return;
  }
  if (FLAT) {
    for (const f of files) {
      const slug = f.relPath.replace(/\//g, "-").replace(".md", "");
      fs.writeFileSync(path.join(outDir, `${slug}.md`), f.content, "utf-8");
    }
    console.log(`✅ ${files.length} MD files (flat) → ${outDir}/`);
    return;
  }
  // Grouped export: mirror source directory
  const grouped = groupByDirectory(files);
  let totalFiles = 0;
  for (const [dir, dirFiles] of grouped) {
    const outSubDir = path.join(outDir, dir);
    fs.mkdirSync(outSubDir, { recursive: true });
    // Section README.md with links
    let readme = `# ${prettifyFolder(dir.split("/").pop()!)}\n\n`;
    for (const f of dirFiles) {
      const fileName = path.basename(f.relPath);
      fs.writeFileSync(path.join(outSubDir, fileName), f.content, "utf-8");
      readme += `- [${f.title}](./${fileName})\n`;
      totalFiles++;
    }
    fs.writeFileSync(path.join(outSubDir, "README.md"), readme, "utf-8");
  }
  // Root README
  let rootReadme = `# SCRIPE Documentation\n\n`;
  for (const dir of [...grouped.keys()].sort()) {
    const parts = dir.split("/");
    const indent = "  ".repeat(parts.length - 1);
    rootReadme += `${indent}- [${prettifyFolder(parts[parts.length - 1])}](./${dir}/README.md) (${grouped.get(dir)!.length} pages)\n`;
  }
  fs.writeFileSync(path.join(outDir, "README.md"), rootReadme, "utf-8");
  console.log(`✅ ${totalFiles} MD files in ${grouped.size} sections → ${outDir}/`);
}

// ── Export PDF (HTML → Puppeteer) ────────────────────────────
async function renderPDF(browser: any, htmlContent: string, pdfPath: string, title: string) {
  const tmpHtml = path.join(outDir, `_tmp_${Date.now()}.html`);
  fs.writeFileSync(tmpHtml, htmlContent, "utf-8");
  try {
    const page = await browser.newPage();
    await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "light" }]);
    await page.goto(`file://${tmpHtml.replace(/\\/g, "/")}`, { waitUntil: "networkidle0", timeout: 60000 });
    await page.evaluate(() => document.documentElement.setAttribute("data-theme", "light"));
    await new Promise(r => setTimeout(r, 1000));
    await page.pdf({
      path: pdfPath,
      format: "A4",
      printBackground: true,
      margin: { top: "0.8in", bottom: "0.8in", left: "0.7in", right: "0.7in" },
      displayHeaderFooter: true,
      headerTemplate: `<div style="font-size:8px;width:100%;text-align:center;color:#6b7280;font-family:Inter,sans-serif;">${title}</div>`,
      footerTemplate: `<div style="font-size:8px;width:100%;text-align:center;color:#6b7280;font-family:Inter,sans-serif;"><span class="pageNumber"></span> / <span class="totalPages"></span></div>`,
    });
    await page.close();
  } finally {
    if (fs.existsSync(tmpHtml)) fs.unlinkSync(tmpHtml);
  }
}

async function exportPDF(files: DocFile[]) {
  fs.mkdirSync(outDir, { recursive: true });

  // Book mode: single combined PDF
  if (BOOK) {
    const html = buildFullHTML(files);
    try {
      // @ts-ignore - optional dynamic import
      const puppeteer: any = await import("puppeteer");
      const chromePath = findChromePath();
      const browser = await puppeteer.launch({
        headless: true,
        args: ["--no-sandbox"],
        timeout: 120000,
        ...(chromePath ? { executablePath: chromePath } : {})
      });
      const outPath = path.join(outDir, `scripe-docs-${SCOPE}-${LANG}.pdf`);
      await renderPDF(browser, html, outPath, "SCRIPE Documentation");
      await browser.close();
      console.log(`✅ PDF book → ${outPath}`);
    } catch (err: any) {
      console.log(`⚠️  Puppeteer failed: ${err.message || err}. Falling back to md-to-pdf...`);
      try {
        const { mdToPdf } = await import("md-to-pdf");
        const ordered = orderFiles(files);
        let combinedMd = "";
        for (const f of ordered) combinedMd += f.content.replace(/^---[\s\S]*?---\n*/m, "") + "\n\n---\n\n";
        const result = await mdToPdf({ content: combinedMd }, { stylesheet: [], css: getCSS() });
        if (result?.content) {
          const outPath = path.join(outDir, `scripe-docs-${SCOPE}-${LANG}.pdf`);
          fs.writeFileSync(outPath, result.content);
          console.log(`✅ PDF book (fallback) → ${outPath}`);
        }
      } catch (e2: any) { console.error("❌ PDF export failed:", e2.message); }
    }
    return;
  }

  // Individual PDFs (flat or grouped)
  try {
    // @ts-ignore - optional dynamic import
      const puppeteer: any = await import("puppeteer");
    const chromePath = findChromePath();
    const browser = await puppeteer.launch({
      headless: true,
      args: ["--no-sandbox"],
      timeout: 120000,
      ...(chromePath ? { executablePath: chromePath } : {})
    });
    let totalFiles = 0;

    if (FLAT) {
      for (const f of files) {
        const slug = f.relPath.replace(/\//g, "-").replace(".md", "");
        const html = buildFullHTML([f]);
        await renderPDF(browser, html, path.join(outDir, `${slug}.pdf`), f.title);
        totalFiles++;
      }
      console.log(`✅ ${totalFiles} PDF files (flat) → ${outDir}/`);
    } else {
      // Grouped: mirror directory structure
      const grouped = groupByDirectory(files);
      for (const [dir, dirFiles] of grouped) {
        const outSubDir = path.join(outDir, dir);
        fs.mkdirSync(outSubDir, { recursive: true });
        for (const f of dirFiles) {
          const fileName = path.basename(f.relPath, ".md") + ".pdf";
          const html = buildFullHTML([f]);
          await renderPDF(browser, html, path.join(outSubDir, fileName), f.title);
          totalFiles++;
        }
      }
      console.log(`✅ ${totalFiles} PDF files in ${grouped.size} sections → ${outDir}/`);
    }
    await browser.close();
  } catch (err: any) {
    console.error("❌ PDF export requires Puppeteer for individual files:", err.message);
    console.log("   Install: npm install puppeteer");
    console.log("   Or use --book for a combined single PDF (supports md-to-pdf fallback).");
  }
}

// ── Export DOCX ──
async function exportDOCX(files: DocFile[]) {
  fs.mkdirSync(outDir, { recursive: true });
  const { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, HeadingLevel, BorderStyle, WidthType, AlignmentType, ShadingType, PageBreak } = await import("docx");

  const accentHex = ACCENT.replace("#", "");
  const primaryHex = PRIMARY.replace("#", "");

  /** Parse a single DocFile's markdown into DOCX paragraph children */
  function buildDocxChildren(f: DocFile): any[] {
    const result: any[] = [];
    const lines = f.content.replace(/^---[\s\S]*?---\n*/m, "").replace(/<!--[\s\S]*?-->/g, "").replace(/\[([a-zA-Z]+\.[a-zA-Z]+\.[a-zA-Z0-9_.]+)\]/g, "").split("\n");
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      const hMatch = line.match(/^(#{1,4})\s+(.+)/);
      if (hMatch) {
        const level = hMatch[1].length;
        const heading = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4][level - 1] || HeadingLevel.HEADING_4;
        result.push(new Paragraph({ heading, spacing: { before: 300, after: 100 }, children: [new TextRun({ text: hMatch[2], font: "Inter" })] }));
        i++; continue;
      }
      if (line.startsWith("```")) {
        i++;
        const codeLines: string[] = [];
        while (i < lines.length && !lines[i].startsWith("```")) { codeLines.push(lines[i]); i++; }
        i++;
        result.push(new Paragraph({
          spacing: { before: 120, after: 120 },
          shading: { type: ShadingType.SOLID, color: "F6F8FA" },
          border: { top: { style: BorderStyle.SINGLE, size: 1, color: "D1D5DB" }, bottom: { style: BorderStyle.SINGLE, size: 1, color: "D1D5DB" }, left: { style: BorderStyle.SINGLE, size: 1, color: "D1D5DB" }, right: { style: BorderStyle.SINGLE, size: 1, color: "D1D5DB" } },
          children: [new TextRun({ text: codeLines.join("\n"), font: "Fira Code", size: 18 })]
        }));
        continue;
      }
      if (line.startsWith("|") && line.endsWith("|")) {
        const tableLines: string[] = [];
        while (i < lines.length && lines[i].startsWith("|") && lines[i].endsWith("|")) { tableLines.push(lines[i]); i++; }
        const dataRows = tableLines.filter(l => !/^\|[\s\-:]+\|$/.test(l)).filter(l => l.split("|").filter(c => c.trim() !== "").some(c => c.trim().length > 0));
        if (dataRows.length > 0) {
          const rows = dataRows.map((row, ri) => {
            const cells = row.split("|").filter(c => c.trim() !== "").map(c => c.trim());
            return new TableRow({ children: cells.map(cell => new TableCell({ width: { size: Math.floor(9000 / cells.length), type: WidthType.DXA }, shading: ri === 0 ? { type: ShadingType.SOLID, color: primaryHex || "0F172A" } : undefined, children: [new Paragraph({ children: [new TextRun({ text: cell, bold: ri === 0, font: "Inter", size: 18, color: ri === 0 ? "FFFFFF" : undefined })] })] })) });
          });
          result.push(new Table({ rows, width: { size: 9000, type: WidthType.DXA } }));
        }
        continue;
      }
      if (line.trim() === "") { result.push(new Paragraph({ spacing: { before: 60 } })); i++; continue; }
      if (/^---+$/.test(line.trim())) { result.push(new Paragraph({ spacing: { before: 200, after: 200 }, children: [new TextRun({ text: "\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500", color: "D1D5DB", size: 16 })] })); i++; continue; }
      const bulletMatch = line.match(/^(\s*)[*\-]\s+(.+)/);
      if (bulletMatch) {
        const depth = Math.floor(bulletMatch[1].length / 2);
        const bulletText = bulletMatch[2];
        const bulletRuns: any[] = [];
        let bt = bulletText;
        bt = bt.replace(/\*\*(.+?)\*\*/g, (_: string, t: string) => { bulletRuns.push(new TextRun({ text: t, bold: true, font: "Inter", size: 21 })); return "\x00"; });
        bt = bt.replace(/`(.+?)`/g, (_: string, t: string) => { bulletRuns.push(new TextRun({ text: t, font: "Fira Code", size: 18, shading: { type: ShadingType.SOLID, color: "F6F8FA" } })); return "\x00"; });
        const bParts = bt.split("\x00");
        const bFinal: any[] = [];
        let bi = 0;
        for (const p of bParts) { if (p) bFinal.push(new TextRun({ text: p, font: "Inter", size: 21 })); if (bi < bulletRuns.length) bFinal.push(bulletRuns[bi++]); }
        while (bi < bulletRuns.length) bFinal.push(bulletRuns[bi++]);
        result.push(new Paragraph({ spacing: { before: 40, after: 40 }, indent: { left: 360 + depth * 360 }, children: [new TextRun({ text: "\u2022  ", font: "Inter", size: 21, color: accentHex }), ...(bFinal.length > 0 ? bFinal : [new TextRun({ text: bulletText, font: "Inter", size: 21 })])] }));
        i++; continue;
      }
      const numMatch = line.match(/^(\s*)\d+\.\s+(.+)/);
      if (numMatch) {
        const depth = Math.floor(numMatch[1].length / 2);
        const numText = numMatch[2];
        const numIdx = line.match(/^(\s*)(\d+)\./);
        const numLabel = numIdx ? numIdx[2] + "." : "1.";
        result.push(new Paragraph({ spacing: { before: 40, after: 40 }, indent: { left: 360 + depth * 360 }, children: [new TextRun({ text: `${numLabel}  `, font: "Inter", size: 21, bold: true, color: accentHex }), new TextRun({ text: numText, font: "Inter", size: 21 })] }));
        i++; continue;
      }
      const runs: any[] = [];
      let text = line;
      text = text.replace(/\*\*(.+?)\*\*/g, (_, t) => { runs.push(new TextRun({ text: t, bold: true, font: "Inter", size: 21 })); return "\x00"; });
      text = text.replace(/`(.+?)`/g, (_, t) => { runs.push(new TextRun({ text: t, font: "Fira Code", size: 18, shading: { type: ShadingType.SOLID, color: "F6F8FA" } })); return "\x00"; });
      const parts = text.split("\x00");
      const finalRuns: any[] = [];
      let ri = 0;
      for (const part of parts) { if (part) finalRuns.push(new TextRun({ text: part, font: "Inter", size: 21 })); if (ri < runs.length) finalRuns.push(runs[ri++]); }
      while (ri < runs.length) finalRuns.push(runs[ri++]);
      result.push(new Paragraph({ spacing: { before: 60, after: 60 }, children: finalRuns.length > 0 ? finalRuns : [new TextRun({ text: line, font: "Inter", size: 21 })] }));
      i++;
    }
    return result;
  }

  async function writeDOCX(children: any[], filePath: string) {
    const doc = new Document({ sections: [{ properties: {}, children }] });
    const buffer = await Packer.toBuffer(doc);
    fs.writeFileSync(filePath, buffer);
  }

  // Book mode
  if (BOOK) {
    const children: any[] = [];
    const ordered = orderFiles(files);
    if (COVER) {
      children.push(new Paragraph({ spacing: { before: 6000 } }));
      children.push(new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: "SCRIPE", bold: true, size: 72, color: primaryHex, font: "Inter" })] }));
      children.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 200 }, children: [new TextRun({ text: SCOPE === "tech" ? "Technical Documentation" : SCOPE === "comm" ? "Commercial Documentation" : "Complete Reference", size: 28, color: "64748B", font: "Inter" })] }));
      children.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 600 }, children: [new TextRun({ text: `${files.length} pages \u00b7 ${LANG.toUpperCase()} \u00b7 ${new Date().toLocaleDateString()}`, size: 20, color: "94A3B8", font: "Inter" })] }));
      children.push(new Paragraph({ children: [new PageBreak()] }));
    }
    const addPartDivider = (title: string) => {
      children.push(new Paragraph({ spacing: { before: 2000 } }));
      children.push(new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: "\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501", size: 24, color: accentHex })] }));
      children.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 200, after: 200 }, children: [new TextRun({ text: title, bold: true, size: 36, color: primaryHex, font: "Inter" })] }));
      children.push(new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: "\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501\u2501", size: 24, color: accentHex })] }));
      children.push(new Paragraph({ children: [new PageBreak()] }));
    };
    let prevComm: boolean | null = null;
    for (const f of ordered) {
      if (SCOPE === "both" && prevComm === null) addPartDivider("Part I \u2014 Technical Documentation");
      if (SCOPE === "both" && prevComm !== null && f.isCommercial && !prevComm) addPartDivider("Part II \u2014 Commercial Documentation");
      prevComm = f.isCommercial;
      children.push(...buildDocxChildren(f));
      children.push(new Paragraph({ children: [new PageBreak()] }));
    }
    const outPath = path.join(outDir, `scripe-docs-${SCOPE}-${LANG}.docx`);
    await writeDOCX(children, outPath);
    console.log(`\u2705 DOCX book \u2192 ${outPath}`);
    return;
  }

  // Individual DOCX files
  let totalFiles = 0;
  if (FLAT) {
    for (const f of files) {
      const slug = f.relPath.replace(/\//g, "-").replace(".md", "");
      await writeDOCX(buildDocxChildren(f), path.join(outDir, `${slug}.docx`));
      totalFiles++;
    }
    console.log(`\u2705 ${totalFiles} DOCX files (flat) \u2192 ${outDir}/`);
  } else {
    const grouped = groupByDirectory(files);
    for (const [dir, dirFiles] of grouped) {
      const outSubDir = path.join(outDir, dir);
      fs.mkdirSync(outSubDir, { recursive: true });
      for (const f of dirFiles) {
        const fileName = path.basename(f.relPath, ".md") + ".docx";
        await writeDOCX(buildDocxChildren(f), path.join(outSubDir, fileName));
        totalFiles++;
      }
    }
    console.log(`\u2705 ${totalFiles} DOCX files in ${grouped.size} sections \u2192 ${outDir}/`);
  }
}

// ── Main Entry ──────────────────────────────────────────────
async function main() {
 console.log(`\n SCRIPE Docs Export -- ${FORMAT.toUpperCase()} ${SCOPE} ${LANG}\n`);
  const files = collectFiles(LANG);
  if (files.length === 0) { console.log("⚠️  No files found."); process.exit(0); }
  console.log(`Found ${files.length} files (scope: ${SCOPE})`);

  switch (FORMAT) {
    case "html": exportHTML(files); break;
    case "md": exportMD(files); break;
    case "pdf": await exportPDF(files); break;
    case "docx": await exportDOCX(files); break;
    default: console.error(`Unknown format: ${FORMAT}`);
  }
}

main().catch(err => { console.error("❌ Export failed:", err); process.exit(1); });
