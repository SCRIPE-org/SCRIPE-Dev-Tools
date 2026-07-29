// ─── Docs Export Types ───────────────────────────────────────────

export interface DocFile {
  relPath: string;
  absPath: string;
  content: string;
  title: string;
  category: string;
  isCommercial: boolean;
}

export interface ExportConfig {
  format: "md" | "html" | "pdf" | "docx";
  scope: "tech" | "comm" | "both";
  lang: string;
  book: boolean;
  toc: boolean;
  cover: boolean;
  page: string;
  theme: string;
  outDir: string;
  noLogo: boolean;
  noHeader: boolean;
  selfContained: boolean;
  flat: boolean;
  primary: string;
  accent: string;
  root: string;
  docsRoot: string;
  resolvedOutDir: string;
  bookFilename?: string;
}
