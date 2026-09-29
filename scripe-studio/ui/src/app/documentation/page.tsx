"use client";

import { useState, useEffect, useCallback } from "react";
import { motion } from "framer-motion";
import {
  BookOpen, RefreshCw, FileText, Globe, Heart,
  FolderTree, BarChart3, Languages, CheckCircle2, XCircle,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { engineApi } from "@/lib/engine-client";
import { useEngine } from "@/hooks/use-engine";
import { toast } from "sonner";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";
import { LangSelect, TreeView, HealthBadge } from "./components";
import { OverviewTab } from "./overview-tab";
import { HealthTab } from "./health-tab";

// ── Types ─────────────────────────────────────────────────────────
interface DocsStats {
  totalPages: number; totalWords: number; avgHealth: number;
  totalReadingTimeMin: number;
}
interface DocsHealthEntry { slug: string; score: number; grade: string; file: string; }
interface DocsLang { code: string; synced: boolean; pageCount: number; }
interface DocsTreeNode { name: string; path: string; type: "dir" | "file"; size?: number; modified?: string; children?: DocsTreeNode[]; }
interface SearchResult { file: string; line: number; context: string; }
interface StaleEntry { file: string; lastUpdated: string; daysSince: number; }

// ── Main Page ─────────────────────────────────────────────────────
export default function DocumentationPage() {
  const { connected } = useEngine();

  const [stats, setStats] = useState<DocsStats | null>(null);
  const [health, setHealth] = useState<DocsHealthEntry[]>([]);
  const [langs, setLangs] = useState<DocsLang[]>([]);
  const [tree, setTree] = useState<DocsTreeNode[]>([]);
  const [stale, setStale] = useState<StaleEntry[]>([]);
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [fileContent, setFileContent] = useState("");
  const [activeTab, setActiveTab] = useState<"overview" | "browse" | "health" | "languages">("overview");
  const [selectedLang, setSelectedLang] = useState("en");
  const [scope, setScope] = useState("both");

  // ── Data Loading ──────────────────────────────────────────────
  const loadData = useCallback(async () => {
    if (!connected) return;
    try {
      const lang = selectedLang === "all" ? "en" : selectedLang;
      // Reconcile SQLite with filesystem (removes stale entries for deleted files)
      await engineApi.reconcileDocs(lang).catch(() => {});
      const [s, h, l, t, st] = await Promise.all([
        engineApi.getDocsStats({ lang, scope }),
        engineApi.getDocsHealth({ lang, scope }),
        engineApi.getDocsLanguages(),
        engineApi.getDocsTree(lang),
        engineApi.getDocsStale({ lang }),
      ]);
      setStats(s);
      setHealth(h);
      setLangs(l);
      setTree(t);
      setStale(st);
    } catch { /* engine not ready */ }
  }, [connected, selectedLang, scope]);

  useEffect(() => {
    if (!connected) return;
    let ignore = false;
    const lang = selectedLang === "all" ? undefined : selectedLang;
    Promise.all([
      engineApi.getDocsStats({ lang, scope }),
      engineApi.getDocsHealth({ lang, scope }),
      engineApi.getDocsLanguages(),
      engineApi.getDocsTree(lang),
      engineApi.getDocsStale({ lang }),
    ])
      .then(([s, h, l, t, st]) => {
        if (ignore) return;
        setStats(s);
        setHealth(h);
        setLangs(l);
        setTree(t);
        setStale(st);
      })
      .catch(() => {});

    return () => {
      ignore = true;
    };
  }, [connected, selectedLang, scope]);

  // ── Search ──────────────────────────────────────────────────
  const handleSearch = async (query: string) => {
    if (!query.trim()) return;
    setSearching(true);
    try {
      const lang = selectedLang === "all" ? "en" : selectedLang;
      const res = await engineApi.searchDocs(query, { limit: 30, lang });
      setSearchResults(res);
    } catch { toast.error("Search failed"); }
    setSearching(false);
  };

  const handleFileClick = async (filePath: string) => {
    setSelectedFile(filePath);
    try {
      const lang = selectedLang === "all" ? "en" : selectedLang;
      const res = await engineApi.getDocsFile(filePath, lang);
      // Strip YAML frontmatter and HTML comments
      let content = res.content.replace(/^---[\s\S]*?---\n*/, "");
      content = content.replace(/<!--[\s\S]*?-->/g, "");
      setFileContent(content);
      if (activeTab !== "browse") setActiveTab("browse");
    } catch { toast.error("Failed to load file"); }
  };

  // ── Tabs ──────────────────────────────────────────────────────
  const tabs = [
    { key: "overview" as const, label: "Overview", icon: BarChart3 },
    { key: "browse" as const, label: "Browse", icon: FolderTree },
    { key: "health" as const, label: "Health", icon: Heart },
    { key: "languages" as const, label: "Languages", icon: Languages },
  ];

  return (
    <div className="page-container">
      {/* Header */}
      <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}
        className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-violet-500 to-purple-600 flex items-center justify-center">
            <BookOpen className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-[rgb(var(--text-primary))]">Documentation</h1>
            <p className="text-sm text-[rgb(var(--text-muted))]">Manage, browse & audit generated docs</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <LangSelect value={selectedLang} onChange={v => { setSelectedLang(v); }} />
          <button onClick={loadData}
            className="glass-card px-3 py-2 text-xs flex items-center gap-1.5 hover:border-[rgb(var(--accent-primary))] transition-all">
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>
      </motion.div>

      {/* Tab Bar */}
      <div className="flex gap-1 p-1 glass-card w-fit">
        {tabs.map(tab => (
          <button key={tab.key} onClick={() => setActiveTab(tab.key)}
            className={cn(
              "px-4 py-2 rounded-lg text-xs font-medium flex items-center gap-2 transition-all",
              activeTab === tab.key
                ? "bg-[rgb(var(--accent-primary))] text-white shadow-lg"
                : "text-[rgb(var(--text-muted))] hover:text-[rgb(var(--text-primary))]"
            )}>
            <tab.icon className="w-3.5 h-3.5" />
            {tab.label}
          </button>
        ))}
      </div>

      {/* ═══ OVERVIEW TAB ═══ */}
      {activeTab === "overview" && (
        <OverviewTab stats={stats} health={health} langs={langs} stale={stale}
          lang={selectedLang} setActiveTab={setActiveTab as any}
          onSearch={handleSearch} searchResults={searchResults}
          searching={searching} onFileClick={handleFileClick}
          scope={scope} setScope={setScope} />
      )}

      {/* ═══ BROWSE TAB ═══ */}
      {activeTab === "browse" && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="glass-card p-4 md:col-span-1 max-h-[600px] overflow-y-auto">
            <h3 className="text-sm font-semibold text-[rgb(var(--text-primary))] mb-3">
              File Tree ({selectedLang.toUpperCase()})
            </h3>
            {tree.length === 0 ? (
              <p className="text-xs text-[rgb(var(--text-muted))]">No docs generated yet. Run sync first.</p>
            ) : (
              <TreeView nodes={tree} onFileClick={handleFileClick} selectedFile={selectedFile} depth={0} />
            )}
          </div>
          <div className="glass-card p-4 md:col-span-2 max-h-[600px] overflow-y-auto">
            <h3 className="text-sm font-semibold text-[rgb(var(--text-primary))] mb-3">
              {selectedFile ? selectedFile : "Select a file to preview"}
            </h3>
            {selectedFile ? (
              <div className="prose prose-invert prose-sm max-w-none
                prose-headings:text-[rgb(var(--text-primary))]
                prose-p:text-[rgb(var(--text-secondary))]
                prose-a:text-violet-400
                prose-strong:text-[rgb(var(--text-primary))]
                prose-code:text-emerald-400 prose-code:bg-[rgb(var(--bg-inset))] prose-code:px-1.5 prose-code:py-0.5 prose-code:rounded
                prose-pre:bg-[rgb(var(--bg-inset))] prose-pre:border prose-pre:border-[rgb(var(--border-subtle))]
                prose-table:text-xs prose-th:text-[rgb(var(--text-primary))] prose-td:text-[rgb(var(--text-secondary))]
                prose-hr:border-[rgb(var(--border-subtle))]
                prose-li:text-[rgb(var(--text-secondary))]
                prose-blockquote:border-violet-500/50 prose-blockquote:text-[rgb(var(--text-muted))]">
                <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeHighlight]}>
                  {fileContent}
                </ReactMarkdown>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center py-16 text-[rgb(var(--text-muted))]">
                <BookOpen className="w-10 h-10 mb-3 opacity-30" />
                <p className="text-xs">Click a .md file in the tree to preview its rendered content.</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ═══ HEALTH TAB ═══ */}
      {activeTab === "health" && (
        <HealthTab health={health} lang={selectedLang} />
      )}

      {/* ═══ LANGUAGES TAB ═══ */}
      {activeTab === "languages" && (
        <div className="space-y-4">
          <h2 className="text-sm font-semibold text-[rgb(var(--text-primary))]">Language Coverage</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
            {langs.map((l, i) => (
              <motion.div key={l.code} initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }}
                transition={{ delay: i * 0.05 }}
                className="glass-card p-4 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <Globe className="w-5 h-5 text-violet-400" />
                  <div>
                    <span className="text-sm font-semibold text-[rgb(var(--text-primary))] uppercase">{l.code}</span>
                    <p className="text-[11px] text-[rgb(var(--text-muted))]">{l.pageCount} pages</p>
                  </div>
                </div>
                {l.synced ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                ) : (
                  <XCircle className="w-5 h-5 text-[rgb(var(--text-muted))]/30" />
                )}
              </motion.div>
            ))}
            {langs.length === 0 && (
              <p className="text-xs text-[rgb(var(--text-muted))] col-span-full text-center py-8">
                No language data. Run sync first.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
