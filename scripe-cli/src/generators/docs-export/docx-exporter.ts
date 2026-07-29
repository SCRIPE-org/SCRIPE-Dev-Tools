// ─── DOCX Exporter ────────────────────────────────────────────────
// Converts DocFile markdown into DOCX paragraphs using the `docx` package.

import * as fs from "fs";
import * as path from "path";
import type { DocFile, ExportConfig } from "./types.js";
import { orderFiles, splitByScope, groupByDirectory } from "./collector.js";

/** Parse inline markdown formatting into TextRun children */
function parseInlineRuns(text: string, TextRun: any, ShadingType: any, accentHex: string): any[] {
  const runs: any[] = [];
  let t = text;
  t = t.replace(/\*\*(.+?)\*\*/g, (_: string, m: string) => { runs.push(new TextRun({ text: m, bold: true, font: "Inter", size: 21 })); return "\x00"; });
  t = t.replace(/`(.+?)`/g, (_: string, m: string) => { runs.push(new TextRun({ text: m, font: "Fira Code", size: 18, shading: { type: ShadingType.SOLID, color: "F6F8FA" } })); return "\x00"; });
  const parts = t.split("\x00");
  const result: any[] = [];
  let ri = 0;
  for (const p of parts) { if (p) result.push(new TextRun({ text: p, font: "Inter", size: 21 })); if (ri < runs.length) result.push(runs[ri++]); }
  while (ri < runs.length) result.push(runs[ri++]);
  return result;
}

/** Parse a DocFile's markdown into an array of DOCX paragraph children */
function buildDocxChildren(f: DocFile, docxLib: any, accentHex: string, primaryHex: string): any[] {
  const { Paragraph, TextRun, Table, TableRow, TableCell, HeadingLevel, BorderStyle, WidthType, ShadingType } = docxLib;
  const result: any[] = [];
  const lines = f.content.replace(/^---[\s\S]*?---\n*/m, "").replace(/<!--[\s\S]*?-->/g, "").replace(/\[([a-zA-Z]+\.[a-zA-Z]+\.[a-zA-Z0-9_.]+)\]/g, "").split("\n");
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    // Headings
    const hMatch = line.match(/^(#{1,4})\s+(.+)/);
    if (hMatch) {
      const level = hMatch[1].length;
      const heading = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4][level - 1] || HeadingLevel.HEADING_4;
      result.push(new Paragraph({ heading, spacing: { before: 300, after: 100 }, children: [new TextRun({ text: hMatch[2], font: "Inter" })] }));
      i++; continue;
    }
    // Code blocks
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
    // Tables
    if (line.startsWith("|") && line.endsWith("|")) {
      const tableLines: string[] = [];
      while (i < lines.length && lines[i].startsWith("|") && lines[i].endsWith("|")) { tableLines.push(lines[i]); i++; }
      const dataRows = tableLines.filter(l => !/^\|[\s\-:]+\|$/.test(l)).filter(l => l.split("|").filter(c => c.trim() !== "").some(c => c.trim().length > 0));
      if (dataRows.length > 0) {
        const rows = dataRows.map((row, ri) => {
          const cells = row.split("|").filter(c => c.trim() !== "").map(c => c.trim());
          return new TableRow({ children: cells.map((cell: string) => new TableCell({ width: { size: Math.floor(9000 / cells.length), type: WidthType.DXA }, shading: ri === 0 ? { type: ShadingType.SOLID, color: primaryHex || "0F172A" } : undefined, children: [new Paragraph({ children: [new TextRun({ text: cell, bold: ri === 0, font: "Inter", size: 18, color: ri === 0 ? "FFFFFF" : undefined })] })] })) });
        });
        result.push(new Table({ rows, width: { size: 9000, type: WidthType.DXA } }));
      }
      continue;
    }
    // Empty lines
    if (line.trim() === "") { result.push(new Paragraph({ spacing: { before: 60 } })); i++; continue; }
    // Horizontal rules
    if (/^---+$/.test(line.trim())) { result.push(new Paragraph({ spacing: { before: 200, after: 200 }, children: [new TextRun({ text: "\u2501".repeat(33), color: "D1D5DB", size: 16 })] })); i++; continue; }
    // Bullet lists
    const bulletMatch = line.match(/^(\s*)[*\-]\s+(.+)/);
    if (bulletMatch) {
      const depth = Math.floor(bulletMatch[1].length / 2);
      const runs = parseInlineRuns(bulletMatch[2], TextRun, ShadingType, accentHex);
      result.push(new Paragraph({ spacing: { before: 40, after: 40 }, indent: { left: 360 + depth * 360 }, children: [new TextRun({ text: "\u2022  ", font: "Inter", size: 21, color: accentHex }), ...(runs.length > 0 ? runs : [new TextRun({ text: bulletMatch[2], font: "Inter", size: 21 })])] }));
      i++; continue;
    }
    // Numbered lists
    const numMatch = line.match(/^(\s*)\d+\.\s+(.+)/);
    if (numMatch) {
      const depth = Math.floor(numMatch[1].length / 2);
      const numIdx = line.match(/^(\s*)(\d+)\./);
      const numLabel = numIdx ? numIdx[2] + "." : "1.";
      result.push(new Paragraph({ spacing: { before: 40, after: 40 }, indent: { left: 360 + depth * 360 }, children: [new TextRun({ text: `${numLabel}  `, font: "Inter", size: 21, bold: true, color: accentHex }), new TextRun({ text: numMatch[2], font: "Inter", size: 21 })] }));
      i++; continue;
    }
    // Regular paragraphs
    const finalRuns = parseInlineRuns(line, TextRun, ShadingType, accentHex);
    result.push(new Paragraph({ spacing: { before: 60, after: 60 }, children: finalRuns.length > 0 ? finalRuns : [new TextRun({ text: line, font: "Inter", size: 21 })] }));
    i++;
  }
  return result;
}

export async function exportDOCX(files: DocFile[], cfg: ExportConfig): Promise<void> {
  fs.mkdirSync(cfg.resolvedOutDir, { recursive: true });
  const docxLib = await import("docx");
  const { Document, Packer, Paragraph, TextRun, PageBreak, AlignmentType } = docxLib;
  const accentHex = cfg.accent.replace("#", "");
  const primaryHex = cfg.primary.replace("#", "");

  async function writeDOCX(children: any[], filePath: string) {
    const doc = new Document({ sections: [{ properties: {}, children }] });
    const buffer = await Packer.toBuffer(doc);
    fs.writeFileSync(filePath, buffer);
  }

  if (cfg.book) {
    const children: any[] = [];
    const ordered = orderFiles(files, cfg.scope);
    if (cfg.cover) {
      children.push(new Paragraph({ spacing: { before: 6000 } }));
      children.push(new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: "SCRIPE", bold: true, size: 72, color: primaryHex, font: "Inter" })] }));
      children.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 200 }, children: [new TextRun({ text: cfg.scope === "tech" ? "Technical Documentation" : cfg.scope === "comm" ? "Commercial Documentation" : "Complete Reference", size: 28, color: "64748B", font: "Inter" })] }));
      children.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 600 }, children: [new TextRun({ text: `${files.length} pages \u00b7 ${cfg.lang.toUpperCase()} \u00b7 ${new Date().toLocaleDateString()}`, size: 20, color: "94A3B8", font: "Inter" })] }));
      children.push(new Paragraph({ children: [new PageBreak()] }));
    }
    const addPartDivider = (title: string) => {
      children.push(new Paragraph({ spacing: { before: 2000 } }));
      children.push(new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: "\u2501".repeat(10), size: 24, color: accentHex })] }));
      children.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 200, after: 200 }, children: [new TextRun({ text: title, bold: true, size: 36, color: primaryHex, font: "Inter" })] }));
      children.push(new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: "\u2501".repeat(10), size: 24, color: accentHex })] }));
      children.push(new Paragraph({ children: [new PageBreak()] }));
    };
    let prevComm: boolean | null = null;
    for (const f of ordered) {
      if (cfg.scope === "both" && prevComm === null) addPartDivider("Part I \u2014 Technical Documentation");
      if (cfg.scope === "both" && prevComm !== null && f.isCommercial && !prevComm) addPartDivider("Part II \u2014 Commercial Documentation");
      prevComm = f.isCommercial;
      children.push(...buildDocxChildren(f, docxLib, accentHex, primaryHex));
      children.push(new Paragraph({ children: [new PageBreak()] }));
    }
    const outPath = path.join(cfg.resolvedOutDir, cfg.bookFilename!);
    await writeDOCX(children, outPath);
    console.log(`\u2705 DOCX book \u2192 ${outPath}`);
    return;
  }

  // Individual DOCX files
  let totalFiles = 0;
  if (cfg.flat) {
    for (const f of files) {
      const slug = f.relPath.replace(/\//g, "-").replace(".md", "");
      await writeDOCX(buildDocxChildren(f, docxLib, accentHex, primaryHex), path.join(cfg.resolvedOutDir, `${slug}.docx`));
      totalFiles++;
    }
    console.log(`\u2705 ${totalFiles} DOCX files (flat) \u2192 ${cfg.resolvedOutDir}/`);
  } else {
    const grouped = groupByDirectory(files);
    for (const [dir, dirFiles] of grouped) {
      const outSubDir = path.join(cfg.resolvedOutDir, dir);
      fs.mkdirSync(outSubDir, { recursive: true });
      for (const f of dirFiles) {
        const fileName = path.basename(f.relPath, ".md") + ".docx";
        await writeDOCX(buildDocxChildren(f, docxLib, accentHex, primaryHex), path.join(outSubDir, fileName));
        totalFiles++;
      }
    }
    console.log(`\u2705 ${totalFiles} DOCX files in ${grouped.size} sections \u2192 ${cfg.resolvedOutDir}/`);
  }
}
