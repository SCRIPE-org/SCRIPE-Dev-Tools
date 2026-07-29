// ─── Markdown Exporter ────────────────────────────────────────────
// Handles MD book, flat, and grouped export modes.

import * as fs from "fs";
import * as path from "path";
import type { DocFile, ExportConfig } from "./types.js";
import { orderFiles, splitByScope, groupByDirectory, prettifyFolder } from "./collector.js";

function stripFrontmatterAndLocaleKeys(content: string): string {
  return content
    .replace(/^---[\s\S]*?---\n*/m, "")
    .replace(/\[([a-zA-Z]+\.[a-zA-Z]+\.[a-zA-Z0-9_.]+)\]/g, "");
}

export function exportMD(files: DocFile[], cfg: ExportConfig): void {
  fs.mkdirSync(cfg.resolvedOutDir, { recursive: true });

  if (cfg.book) {
    const ordered = orderFiles(files, cfg.scope);
    let md = `# SCRIPE Documentation\n\n---\n\n`;
    if (cfg.scope === "both") {
      const { tech, comm } = splitByScope(files);
      md += `## Part I -- Technical\n\n---\n\n`;
      for (const f of tech) md += stripFrontmatterAndLocaleKeys(f.content) + "\n\n---\n\n";
      md += `## Part II -- Commercial\n\n---\n\n`;
      for (const f of comm) md += stripFrontmatterAndLocaleKeys(f.content) + "\n\n---\n\n";
    } else {
      for (const f of ordered) md += stripFrontmatterAndLocaleKeys(f.content) + "\n\n---\n\n";
    }
    const outPath = path.join(cfg.resolvedOutDir, cfg.bookFilename!);
    fs.writeFileSync(outPath, md, "utf-8");
    console.log(`✅ MD book → ${outPath}`);
    return;
  }

  if (cfg.flat) {
    for (const f of files) {
      const slug = f.relPath.replace(/\//g, "-").replace(".md", "");
      fs.writeFileSync(path.join(cfg.resolvedOutDir, `${slug}.md`), f.content, "utf-8");
    }
    console.log(`✅ ${files.length} MD files (flat) → ${cfg.resolvedOutDir}/`);
    return;
  }

  // Grouped export
  const grouped = groupByDirectory(files);
  let totalFiles = 0;
  for (const [dir, dirFiles] of grouped) {
    const outSubDir = path.join(cfg.resolvedOutDir, dir);
    fs.mkdirSync(outSubDir, { recursive: true });
    let readme = `# ${prettifyFolder(dir.split("/").pop()!)}\n\n`;
    for (const f of dirFiles) {
      const fileName = path.basename(f.relPath);
      fs.writeFileSync(path.join(outSubDir, fileName), f.content, "utf-8");
      readme += `- [${f.title}](./${fileName})\n`;
      totalFiles++;
    }
    fs.writeFileSync(path.join(outSubDir, "README.md"), readme, "utf-8");
  }
  let rootReadme = `# SCRIPE Documentation\n\n`;
  for (const dir of [...grouped.keys()].sort()) {
    const parts = dir.split("/");
    const indent = "  ".repeat(parts.length - 1);
    rootReadme += `${indent}- [${prettifyFolder(parts[parts.length - 1])}](./${dir}/README.md) (${grouped.get(dir)!.length} pages)\n`;
  }
  fs.writeFileSync(path.join(cfg.resolvedOutDir, "README.md"), rootReadme, "utf-8");
  console.log(`✅ ${totalFiles} MD files in ${grouped.size} sections → ${cfg.resolvedOutDir}/`);
}
