#!/usr/bin/env tsx
// ─── Docs Export Entry Point ─────────────────────────────────────
import { parseConfig } from "./config.js";
import { collectFiles } from "./collector.js";
import { exportMD } from "./md-exporter.js";
import { exportPDF } from "./pdf-exporter.js";
import { exportDOCX } from "./docx-exporter.js";
import { exportHTML } from "./html-renderer.js";

import fs from "fs";

import * as path from "path";

async function processLanguage(cfg: any) {
  const scopeMap: Record<string, string> = {
    both: "both",
    tech: "technical",
    comm: "commercial"
  };
  const scopeName = scopeMap[cfg.scope] || "both";

  const resolvedOutDir = cfg.book
    ? path.join(cfg.outDir, scopeName, cfg.lang)
    : path.join(cfg.outDir, scopeName, cfg.lang, cfg.format);

  const bookFilename = cfg.book ? `book.${cfg.format}` : undefined;

  const activeCfg = {
    ...cfg,
    resolvedOutDir,
    bookFilename
  };

  console.log(`\n SCRIPE Docs Export -- ${activeCfg.format.toUpperCase()} ${activeCfg.scope} ${activeCfg.lang}\n`);
  const files = collectFiles(activeCfg);
  if (files.length === 0) { console.log(`⚠️  No files found for ${activeCfg.lang}.`); return false; }
  console.log(`Found ${files.length} files (scope: ${activeCfg.scope})`);
  switch (activeCfg.format) {
    case "html": exportHTML(files, activeCfg); break;
    case "md": exportMD(files, activeCfg); break;
    case "pdf": await exportPDF(files, activeCfg); break;
    case "docx": await exportDOCX(files, activeCfg); break;
    default: console.error(`Unknown format: ${activeCfg.format}`);
  }
  return true;
}

async function main() {
  const cfg = parseConfig(process.argv);
  
  if (cfg.lang === "all") {
    if (!fs.existsSync(cfg.docsRoot)) {
      console.log("⚠️  Docs root directory not found.");
      process.exit(3);
    }
    const SUPPORTED_LANGUAGES = new Set(['en', 'ar', 'de', 'es', 'fr', 'ru', 'zh']);
    const langs = fs.readdirSync(cfg.docsRoot, { withFileTypes: true })
      .filter(d => d.isDirectory() && SUPPORTED_LANGUAGES.has(d.name))
      .map(d => d.name);
    
    let anyFound = false;
    for (const l of langs) {
      const success = await processLanguage({ ...cfg, lang: l });
      if (success) anyFound = true;
    }
    if (!anyFound) process.exit(3);
  } else {
    const success = await processLanguage(cfg);
    if (!success) process.exit(3);
  }
}
main().catch(err => { console.error("❌ Export failed:", err); process.exit(1); });
