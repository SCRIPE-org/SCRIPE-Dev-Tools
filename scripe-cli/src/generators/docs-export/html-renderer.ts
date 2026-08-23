// ─── HTML Renderer ────────────────────────────────────────────────
// CSS generation, cover, TOC, markdown→HTML, full document builder,
// index pages, and HTML export logic.

import * as fs from "fs";
import * as path from "path";
import { marked } from "marked";
// @ts-ignore
import hljs from "highlight.js";
import type { DocFile, ExportConfig } from "./types.js";
import { orderFiles, splitByScope, groupByDirectory, slugify, prettifyFolder } from "./collector.js";
// ── Heading slug helper ──────────────────────────────────────────
function headingSlug(text: string): string {
  return text.replace(/<[^>]+>/g, "").replace(/[^a-zA-Z0-9\s-]/g, "").trim().replace(/\s+/g, "-").toLowerCase();
}

function configureMarked(): void {
  const renderer = new marked.Renderer();
  renderer.heading = function (this: any, { tokens, depth }: { tokens: any[]; depth: number }) {
    const text = this.parser.parseInline(tokens);
    const id = headingSlug(text);
    return `<h${depth} id="${id}">${text}</h${depth}>\n`;
  };
  marked.setOptions({
    renderer,
    highlight(code: string, lang: string) {
      if (lang && hljs.getLanguage(lang)) return hljs.highlight(code, { language: lang }).value;
      return hljs.highlightAuto(code).value;
    },
  } as any);
}
configureMarked();

// ── Logo base64 ──────────────────────────────────────────────────
function getLogoBase64(root: string): string {
  const candidatePaths = [
    path.join(root, "SCRIPE-Frontend/public/brand/app-logo-1024.png"),
    path.join(root, "SCRIPE-Frontend/public/app-logo.png"),
    path.join(root, "SCRIPE-Dev-Tools/scripe-studio/ui/public/brand/app-logo-1024.png"),
    path.join(root, "SCRIPE-Dev-Tools/scripe-studio/ui/public/app-logo.png"),
  ];
  for (const p of candidatePaths) {
    if (fs.existsSync(p)) return fs.readFileSync(p).toString("base64");
  }
  return "";
}

// ── Professional CSS ─────────────────────────────────────────────
export function getCSS(cfg: ExportConfig): string {
  const accent = cfg.accent;
  const primary = cfg.primary;
  const fontImport = cfg.selfContained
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
p{margin:.75em 0}
a{color:var(--accent);text-decoration:none;border-bottom:1px solid ${accent}40;transition:border-color .2s}
a:hover{border-bottom-color:var(--accent)}
code{background:var(--code-bg);padding:2px 7px;border-radius:5px;font-size:.85em;font-family:'Fira Code',monospace;border:1px solid var(--border)}
pre{background:var(--pre-bg);border:1px solid var(--border);border-radius:10px;padding:20px;overflow-x:auto;margin:1.2em 0;font-size:.85em;line-height:1.6;color:#e2e8f0;position:relative}
pre code{background:none;padding:0;border:none;font-size:1em;color:inherit}
.copy-btn{position:absolute;top:8px;right:8px;background:rgba(255,255,255,.1);border:1px solid rgba(255,255,255,.15);color:#94a3b8;border-radius:6px;padding:4px 10px;font-size:.72em;cursor:pointer;opacity:0;transition:opacity .2s,background .2s}
pre:hover .copy-btn{opacity:1}
.hljs-keyword,.hljs-selector-tag,.hljs-built_in{color:#c678dd}
.hljs-string,.hljs-attr{color:#98c379}
.hljs-number,.hljs-literal{color:#d19a66}
.hljs-comment{color:#5c6370;font-style:italic}
.hljs-function .hljs-title,.hljs-title.function_{color:#61afef}
.hljs-type,.hljs-class .hljs-title{color:#e5c07b}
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
#theme-toggle{position:fixed;bottom:32px;right:88px;width:44px;height:44px;border-radius:50%;background:var(--card-bg);color:var(--fg);border:1px solid var(--border);font-size:18px;cursor:pointer;z-index:999;box-shadow:0 4px 12px rgba(0,0,0,.1);display:flex;align-items:center;justify-content:center;transition:all .3s}
#theme-toggle:hover{background:var(--accent);color:#fff;border-color:var(--accent)}
@media(max-width:640px){.container{padding:20px 16px}h1{font-size:1.5em}.cover h1{font-size:2.4em}table{font-size:.8em}th,td{padding:6px 8px}#back-to-top,#theme-toggle{width:38px;height:38px;font-size:16px}}
@media print{body{font-size:11pt;background:#fff;color:#1e293b}.container{box-shadow:none;padding:0;background:#fff}@page{margin:.9in .8in}#progress-bar,#back-to-top,#theme-toggle{display:none!important}.cover{min-height:auto;padding-top:200px}th{background:#0f172a;color:#fff}tr:nth-child(even){background:#f8fafc}}
`;
}


// ── Cover Page HTML ──────────────────────────────────────────────
function buildCoverHTML(fileCount: number, cfg: ExportConfig): string {
  const logo64 = getLogoBase64(cfg.root);
  const logoTag = logo64 && !cfg.noLogo ? `<img class="logo" src="data:image/png;base64,${logo64}" alt="SCRIPE" />` : "";
  const scopeLabel = cfg.scope === "tech" ? "Technical Documentation" : cfg.scope === "comm" ? "Commercial Documentation" : "Complete Reference";
  const date = new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
 return `<div class="cover">${logoTag}<h1>SCRIPE</h1><p class="subtitle">${scopeLabel}</p><p class="meta">${fileCount} pages ${cfg.lang.toUpperCase()} Generated ${date}</p><span class="badge">v3.0</span></div>`;
}

// ── TOC Builder ──────────────────────────────────────────────────
function buildTocHTML(files: DocFile[], cfg: ExportConfig): string {
  let html = `<div class="toc"><h2>Table of Contents</h2><ul>`;
  if (cfg.scope === "both") {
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

// ── Resolve book-internal links ──────────────────────────────────
function resolveBookLinks(html: string, allFiles: DocFile[]): string {
  const fileMap = new Map<string, string>();
  const dirMap = new Map<string, string>();
  for (const f of allFiles) {
    const slug = slugify(f.relPath);
    fileMap.set(f.relPath, slug);
    fileMap.set(f.relPath.replace(/\.md$/i, ""), slug);
    fileMap.set(path.basename(f.relPath, ".md"), slug);
    const parts = f.relPath.replace(/\.md$/i, "").split(/[\/\\]/);
    if (parts.length >= 2) fileMap.set(parts.slice(-2).join("/"), slug);
    const dirPath = path.dirname(f.relPath).replace(/\\/g, "/");
    if (!dirMap.has(dirPath)) dirMap.set(dirPath, slug);
    const dirParts = dirPath.split("/");
    if (dirParts.length >= 2) { const short = dirParts.slice(-2).join("/"); if (!dirMap.has(short)) dirMap.set(short, slug); }
  }
  return html.replace(/href="([^"#]*?)"/g, (_m, href: string) => {
    if (href.startsWith("http") || href.startsWith("#") || href.startsWith("mailto:")) return _m;
    let clean = decodeURIComponent(href).replace(/^file:\/\/\//g, "").replace(/^(\.\.\/)+/g, "").replace(/^\.\//g, "");
    const withoutMd = clean.replace(/\.md$/i, "");
    for (const [key, slug] of fileMap) { if (clean === key || withoutMd === key || clean.endsWith(key) || withoutMd.endsWith(key) || key.endsWith(withoutMd)) return `href="#chapter-${slug}"`; }
    for (const [dir, slug] of dirMap) { if (withoutMd === dir || withoutMd.endsWith(dir) || dir.endsWith(withoutMd)) return `href="#chapter-${slug}"`; }
    return _m;
  });
}

// ── Convert markdown to styled HTML ─────────────────────────────
function mdToHtml(content: string, cfg: ExportConfig, allFiles?: DocFile[]): string {
  let md = content.replace(/^---[\s\S]*?---\n*/m, "").replace(/<!--[\s\S]*?-->/g, "");
  md = md.replace(/\[([a-zA-Z]+\.[a-zA-Z]+\.[a-zA-Z0-9_.]+)\]/g, "");
  md = md.replace(/```mermaid\n([\s\S]*?)```/g, (_m, code) => `<div class="mermaid">${code.trim()}</div>`);
  md = md.replace(/^>\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\n((?:>.*\n?)*)/gm, (_m, type, body) => {
    const text = body.replace(/^>\s?/gm, "").trim();
    return `<blockquote class="callout-${type.toLowerCase()}"><p><strong>${type}</strong></p><p>${text}</p></blockquote>\n`;
  });
  let html = marked.parse(md, { async: false }) as string;
  html = html.replace(/<script(?![^>]*src=)/gi, "&lt;script");
  html = html.replace(/<\/script>/gi, "&lt;/script&gt;");
  html = html.replace(/\[([a-zA-Z]+\.[a-zA-Z]+\.[a-zA-Z0-9_.]+)\]/g, "");
  html = html.replace(/<tr>\s*(<td[^>]*>\s*<\/td>\s*)+<\/tr>/gi, "");
  html = html.replace(/<table>\s*<thead>[\s\S]*?<\/thead>\s*<tbody>\s*<\/tbody>\s*<\/table>/gi, "");
  if (cfg.book && allFiles) html = resolveBookLinks(html, allFiles);
  return html;
}


// ── Build full HTML document ────────────────────────────────────
export function buildFullHTML(files: DocFile[], cfg: ExportConfig): string {
  const css = getCSS(cfg);
  const ordered = orderFiles(files, cfg.scope);
  let body = "";
  if (cfg.cover) body += buildCoverHTML(files.length, cfg);
  if (cfg.toc) body += buildTocHTML(ordered, cfg);
  let idx = 1;
  let prevComm: boolean | null = null;
  for (const f of ordered) {
 if (cfg.scope === "both" && prevComm === null) body += `<div class="chapter-sep"><div class="line"></div><h2>Part I -- Technical</h2><div class="line"></div></div>`;
 if (cfg.scope === "both" && prevComm !== null && f.isCommercial !== prevComm && f.isCommercial) body += `<div class="chapter-sep"><div class="line"></div><h2>Part II -- Commercial</h2><div class="line"></div></div>`;
    prevComm = f.isCommercial;
 if (!cfg.noHeader && cfg.book) body += `<div class="page-header"><span>SCRIPE ${f.category}</span><span>Ch ${idx}</span></div>`;
    body += `<div id="chapter-${slugify(f.relPath)}">${mdToHtml(f.content, cfg, ordered)}</div>`;
    if (cfg.book) body += `<hr />`;
    idx++;
  }
  const mermaidScript = cfg.selfContained ? `<!-- self-contained: mermaid CDN skipped -->` : `<script src="https://cdn.jsdelivr.net/npm/mermaid@10/dist/mermaid.min.js"><\/script>
<script>
document.addEventListener('DOMContentLoaded',function(){
  if(typeof mermaid!=='undefined'){
    var isDark=document.documentElement.getAttribute('data-theme')==='dark'||(!document.documentElement.getAttribute('data-theme')&&window.matchMedia('(prefers-color-scheme:dark)').matches);
    mermaid.initialize({startOnLoad:false,theme:isDark?'dark':'default',securityLevel:'loose'});
    mermaid.run({querySelector:'.mermaid'}).catch(function(){});
  }
});
<\/script>`;
  const interactiveJS = `<script>
document.addEventListener('DOMContentLoaded',function(){
  var pb=document.getElementById('progress-bar');var btn=document.getElementById('back-to-top');var toggle=document.getElementById('theme-toggle');
  if(pb&&btn){window.addEventListener('scroll',function(){var h=document.documentElement.scrollHeight-window.innerHeight;var p=h>0?(window.scrollY/h)*100:0;pb.style.width=p+'%';if(window.scrollY>400){btn.classList.add('visible')}else{btn.classList.remove('visible')}});btn.addEventListener('click',function(){window.scrollTo({top:0,behavior:'smooth'})});}
  if(toggle){var saved=localStorage.getItem('scripe-docs-theme');if(saved){document.documentElement.setAttribute('data-theme',saved);updateIcon(saved==='dark');}
  toggle.addEventListener('click',function(){var current=document.documentElement.getAttribute('data-theme');var isDark=current==='dark'||(current!=='light'&&window.matchMedia('(prefers-color-scheme:dark)').matches);var next=isDark?'light':'dark';document.documentElement.setAttribute('data-theme',next);localStorage.setItem('scripe-docs-theme',next);updateIcon(next==='dark');});}
  function updateIcon(dark){if(toggle)toggle.textContent=dark?'\u2600':'\u263D';}
  var initDark=document.documentElement.getAttribute('data-theme')==='dark'||(!document.documentElement.getAttribute('data-theme')&&window.matchMedia('(prefers-color-scheme:dark)').matches);updateIcon(initDark);
  document.querySelectorAll('pre').forEach(function(pre){var b=document.createElement('button');b.className='copy-btn';b.textContent='Copy';b.addEventListener('click',function(){var code=pre.querySelector('code');var text=(code?code.textContent:pre.textContent)||'';function onSuccess(){b.textContent='Copied!';b.classList.add('copied');setTimeout(function(){b.textContent='Copy';b.classList.remove('copied')},1500);}if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(text).then(onSuccess).catch(fb);}else{fb();}function fb(){var ta=document.createElement('textarea');ta.value=text;ta.style.cssText='position:fixed;left:-9999px';document.body.appendChild(ta);ta.select();try{document.execCommand('copy');onSuccess();}catch(e){}document.body.removeChild(ta);}});pre.appendChild(b);});
  document.querySelectorAll('h2[id],h3[id]').forEach(function(h){var a=document.createElement('a');a.className='anchor-link';a.href='#'+h.id;a.textContent='\u00A7';a.title='Link to this section';h.appendChild(a);});
});
<\/script>`;
  return `<!DOCTYPE html><html lang="${cfg.lang}"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SCRIPE Documentation</title><style>${css}</style></head><body><div id="progress-bar"></div><div class="container">${body}</div><button id="theme-toggle" title="Toggle dark/light mode">&#9789;</button><button id="back-to-top" title="Back to top">&#8593;</button>${mermaidScript}${interactiveJS}</body></html>`;
}


// ── Index page builder ──────────────────────────────────────────
function buildIndexPage(title: string, breadcrumbs: { label: string; href: string }[], sections: { label: string; href: string; count: number; description?: string }[], cfg: ExportConfig, isLeaf = false): string {
  const css = getCSS(cfg);
  const logo = getLogoBase64(cfg.root);
 const bc = breadcrumbs.map(b => `<a href="${b.href}" style="color:var(--accent);text-decoration:none">${b.label}</a>`).join(` <span style="color:var(--muted)"></span> `);
  const logoImg = logo ? `<img src="data:image/png;base64,${logo}" style="height:36px;margin-right:12px;vertical-align:middle" />` : "";
  const cards = sections.map(s => {
 const meta = isLeaf ? `Chapter ${s.count}` : `${s.count} page${s.count !== 1 ? "s" : ""}${s.description ? ` ${s.description}` : ""}`;
    return `<a href="${s.href}" class="index-card"><div class="card-title">${s.label}</div><div class="card-meta">${meta}</div></a>`;
  }).join("\n");
 return `<!DOCTYPE html><html lang="${cfg.lang}"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} -- SCRIPE</title>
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
</style></head><body>
<div class="index-header">${logoImg}<h1>${title}</h1><div class="subtitle">SCRIPE Documentation Export ${cfg.lang.toUpperCase()}</div></div>
${breadcrumbs.length > 0 ? `<div class="breadcrumb">${bc}</div>` : ""}
<div class="index-grid">${cards}</div>
<button id="theme-toggle" title="Toggle dark/light mode">&#9789;</button>
<script>
(function(){var t=document.getElementById('theme-toggle');var s=localStorage.getItem('scripe-docs-theme');if(s)document.documentElement.setAttribute('data-theme',s);function u(d){if(t)t.textContent=d?'\u2600':'\u263D';}u(s==='dark'||(!s&&window.matchMedia('(prefers-color-scheme:dark)').matches));if(t)t.addEventListener('click',function(){var c=document.documentElement.getAttribute('data-theme');var d=c==='dark'||(c!=='light'&&window.matchMedia('(prefers-color-scheme:dark)').matches);var n=d?'light':'dark';document.documentElement.setAttribute('data-theme',n);localStorage.setItem('scripe-docs-theme',n);u(n==='dark');});})();
<\/script>
</body></html>`;
}

// ── Export HTML ──────────────────────────────────────────────────
export function exportHTML(files: DocFile[], cfg: ExportConfig): void {
  fs.mkdirSync(cfg.resolvedOutDir, { recursive: true });
  if (cfg.book) {
    const outPath = path.join(cfg.resolvedOutDir, cfg.bookFilename!);
    fs.writeFileSync(outPath, buildFullHTML(files, cfg), "utf-8");
    console.log(`✅ HTML book → ${outPath}`);
    return;
  }
  if (cfg.flat) {
    for (const f of files) {
      const slug = f.relPath.replace(/\//g, "-").replace(".md", "");
      fs.writeFileSync(path.join(cfg.resolvedOutDir, `${slug}.html`), buildFullHTML([f], cfg), "utf-8");
    }
    console.log(`✅ ${files.length} HTML files (flat) → ${cfg.resolvedOutDir}/`);
    return;
  }
  // Grouped export
  const grouped = groupByDirectory(files);
  const scopeDirs = new Map<string, { label: string; count: number; badge: string }>();
  let totalFiles = 0;
  for (const [dir, dirFiles] of grouped) {
    const outSubDir = path.join(cfg.resolvedOutDir, dir);
    fs.mkdirSync(outSubDir, { recursive: true });
    for (const f of dirFiles) {
      const fileName = path.basename(f.relPath, ".md") + ".html";
      fs.writeFileSync(path.join(outSubDir, fileName), buildFullHTML([f], cfg), "utf-8");
      totalFiles++;
    }
    const parts = dir.split("/");
    const sectionTitle = prettifyFolder(parts[parts.length - 1]);
    const depth = parts.length;
    const breadcrumbs: { label: string; href: string }[] = [{ label: "Home", href: "../".repeat(depth) + "index.html" }];
    for (let i = 0; i < parts.length - 1; i++) breadcrumbs.push({ label: prettifyFolder(parts[i]), href: "../".repeat(depth - 1 - i) + "index.html" });
    const pageSections = dirFiles.map((f, i) => ({ label: f.title, href: path.basename(f.relPath, ".md") + ".html", count: i + 1 }));
    fs.writeFileSync(path.join(outSubDir, "index.html"), buildIndexPage(sectionTitle, breadcrumbs, pageSections, cfg, true), "utf-8");
    const scopeDir = parts[0];
    if (!scopeDirs.has(scopeDir)) {
      const isComm = scopeDir.includes("commercial");
      scopeDirs.set(scopeDir, { label: isComm ? "Commercial Documentation" : "Technical Documentation", count: 0, badge: isComm ? "comm" : "tech" });
    }
    scopeDirs.get(scopeDir)!.count += dirFiles.length;
  }
  for (const [scopeDir, info] of scopeDirs) {
    const scopeSubDirs = [...grouped.keys()].filter(d => d.startsWith(scopeDir + "/")).sort();
    const sections = scopeSubDirs.map(d => ({ label: d.split("/").slice(1).map(prettifyFolder).join(" "), href: d.replace(scopeDir + "/", "") + "/index.html", count: grouped.get(d)?.length || 0 }));
    fs.mkdirSync(path.join(cfg.resolvedOutDir, scopeDir), { recursive: true });
    fs.writeFileSync(path.join(cfg.resolvedOutDir, scopeDir, "index.html"), buildIndexPage(info.label, [{ label: "Home", href: "../index.html" }], sections, cfg), "utf-8");
  }
  const hubSections = [...scopeDirs.entries()].map(([dir, info]) => ({
    label: info.label, href: dir + "/index.html", count: info.count,
    description: info.badge === "tech" ? "Architecture, API, Security, Tutorials" : "Platform, Pricing, Modules, Support",
  }));
  fs.writeFileSync(path.join(cfg.resolvedOutDir, "index.html"), buildIndexPage("SCRIPE Documentation", [], hubSections, cfg), "utf-8");
  console.log(`✅ ${totalFiles} HTML files in ${grouped.size} sections → ${cfg.resolvedOutDir}/`);
  console.log(`   Hub: ${cfg.resolvedOutDir}/index.html`);
}



