// ─── Docs Export Config ──────────────────────────────────────────
// Parses CLI arguments and builds a frozen ExportConfig.

import * as path from "path";
import type { ExportConfig } from "./types.js";

export function parseConfig(argv: string[]): ExportConfig {
  const args = argv.slice(2);
  function getArg(name: string, def = ""): string {
    const i = args.indexOf(`--${name}`);
    return i >= 0 && i + 1 < args.length ? args[i + 1] : def;
  }
  function hasFlag(name: string): boolean { return args.includes(`--${name}`); }

  const format = getArg("format", "html") as ExportConfig["format"];
  const scope = getArg("scope", "both") as ExportConfig["scope"];
  const lang = getArg("lang", "en");
  const book = hasFlag("book");
  const root = process.cwd();
  const outDir = getArg("out", "") || path.join(root, "docs-export");

  const scopeMap: Record<string, string> = {
    both: "both",
    tech: "technical",
    comm: "commercial"
  };
  const scopeName = scopeMap[scope] || "both";

  let resolvedOutDir: string;
  let bookFilename: string | undefined;

  if (book) {
    resolvedOutDir = path.join(outDir, scopeName, lang);
    bookFilename = `book.${format}`;
  } else {
    resolvedOutDir = path.join(outDir, scopeName, lang, format);
  }

  return Object.freeze({
    format,
    scope,
    lang,
    book,
    toc: hasFlag("toc") || book,
    cover: hasFlag("cover") || book,
    page: getArg("page"),
    theme: getArg("theme", "light"),
    outDir,
    noLogo: hasFlag("no-logo"),
    noHeader: hasFlag("no-header"),
    selfContained: hasFlag("self-contained"),
    flat: hasFlag("flat"),
    primary: getArg("primary", "#0f172a"),
    accent: getArg("accent", "#0ea5e9"),
    root,
    docsRoot: path.join(root, "docs"),
    resolvedOutDir,
    bookFilename,
  });
}
