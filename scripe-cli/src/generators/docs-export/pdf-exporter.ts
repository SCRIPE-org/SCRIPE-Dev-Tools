// ─── PDF Exporter ─────────────────────────────────────────────────
// Puppeteer-based PDF generation with md-to-pdf fallback.

import * as fs from "fs";
import * as path from "path";
import * as os from "os";
import type { DocFile, ExportConfig } from "./types.js";
import { orderFiles, groupByDirectory } from "./collector.js";
import { buildFullHTML, getCSS } from "./html-renderer.js";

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

async function renderPDF(browser: any, htmlContent: string, pdfPath: string, title: string, outDir: string): Promise<void> {
  const tmpHtml = path.join(outDir, `_tmp_${Date.now()}.html`);
  fs.writeFileSync(tmpHtml, htmlContent, "utf-8");
  try {
    const page = await browser.newPage();
    await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "light" }]);
    // Use networkidle2 instead of networkidle0 to prevent hanging on slow/offline CDN font/script connections
    await page.goto(`file://${tmpHtml.replace(/\\/g, "/")}`, { waitUntil: "networkidle2", timeout: 60000 });
    await page.evaluate(() => document.documentElement.setAttribute("data-theme", "light"));
    await new Promise(r => setTimeout(r, 1000));
    await page.pdf({
      path: pdfPath, format: "A4", printBackground: true,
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

export async function exportPDF(files: DocFile[], cfg: ExportConfig): Promise<void> {
  fs.mkdirSync(cfg.resolvedOutDir, { recursive: true });
  const chromePath = findChromePath();

  if (cfg.book) {
    const html = buildFullHTML(files, cfg);
    try {
      // @ts-ignore - optional dynamic import
      const puppeteer: any = await import("puppeteer");
      const browser = await puppeteer.launch({
        headless: true,
        args: ["--no-sandbox"],
        timeout: 120000,
        ...(chromePath ? { executablePath: chromePath } : {})
      });
      const outPath = path.join(cfg.resolvedOutDir, cfg.bookFilename!);
      await renderPDF(browser, html, outPath, "SCRIPE Documentation", cfg.resolvedOutDir);
      await browser.close();
      console.log(`✅ PDF book → ${outPath}`);
    } catch (err: any) {
      console.log(`⚠️  Puppeteer failed: ${err.message || err}. Falling back to md-to-pdf...`);
      try {
        const { mdToPdf } = await import("md-to-pdf");
        const ordered = orderFiles(files, cfg.scope);
        let combinedMd = "";
        for (const f of ordered) combinedMd += f.content.replace(/^---[\s\S]*?---\n*/m, "") + "\n\n---\n\n";
        const result = await mdToPdf(
          { content: combinedMd },
          {
            stylesheet: [],
            css: getCSS(cfg),
            launch_options: chromePath ? { executablePath: chromePath, args: ["--no-sandbox"] } : { args: ["--no-sandbox"] }
          }
        );
        if (result?.content) {
          const outPath = path.join(cfg.resolvedOutDir, cfg.bookFilename!);
          fs.writeFileSync(outPath, result.content);
          console.log(`✅ PDF book (fallback) → ${outPath}`);
        }
      } catch (e2: any) { console.error("❌ PDF export failed:", e2.message); }
    }
    return;
  }

  // Individual PDFs
  try {
    // @ts-ignore - optional dynamic import
      const puppeteer: any = await import("puppeteer");
    const browser = await puppeteer.launch({
      headless: true,
      args: ["--no-sandbox"],
      timeout: 120000,
      ...(chromePath ? { executablePath: chromePath } : {})
    });
    let totalFiles = 0;
    if (cfg.flat) {
      for (const f of files) {
        const slug = f.relPath.replace(/\//g, "-").replace(".md", "");
        const html = buildFullHTML([f], cfg);
        await renderPDF(browser, html, path.join(cfg.resolvedOutDir, `${slug}.pdf`), f.title, cfg.resolvedOutDir);
        totalFiles++;
      }
      console.log(`✅ ${totalFiles} PDF files (flat) → ${cfg.resolvedOutDir}/`);
    } else {
      const grouped = groupByDirectory(files);
      for (const [dir, dirFiles] of grouped) {
        const outSubDir = path.join(cfg.resolvedOutDir, dir);
        fs.mkdirSync(outSubDir, { recursive: true });
        for (const f of dirFiles) {
          const fileName = path.basename(f.relPath, ".md") + ".pdf";
          const html = buildFullHTML([f], cfg);
          await renderPDF(browser, html, path.join(outSubDir, fileName), f.title, cfg.resolvedOutDir);
          totalFiles++;
        }
      }
      console.log(`✅ ${totalFiles} PDF files in ${grouped.size} sections → ${cfg.resolvedOutDir}/`);
    }
    await browser.close();
  } catch (err: any) {
    console.error("❌ PDF export requires Puppeteer:", err.message);
    console.log("   Install: npm install puppeteer");
    console.log("   Or use --book for a combined single PDF (supports md-to-pdf fallback).");
  }
}
