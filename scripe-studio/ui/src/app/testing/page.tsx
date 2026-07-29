"use client";

import React, { useState, useEffect, useMemo } from "react";
import { engineApi } from "@/lib/engine-client";
import { useRunCommand } from "@/hooks/use-run-command";
import {
  FlaskConical, Play, Eye,
  FileCode, MonitorPlay, BarChart3,
  Search, CheckCircle2, XCircle, AlertTriangle,
  RefreshCw, Layers, Shield, Check, Info, ChevronRight
} from "lucide-react";
import { toast } from "sonner";

interface ParsedClass {
  name: string;
  covered: number;
  total: number;
  rate: number;
}

interface CoverageReport {
  percent: number;
  passed: boolean;
  totalLines: number;
  coveredLines: number;
  classes: ParsedClass[];
}

export default function TestingPage() {
  const { run } = useRunCommand();
  const [activeTab, setActiveTab] = useState<"coverage" | "run">("coverage");
  const [report, setReport] = useState<CoverageReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Search and filter states
  const [search, setSearch] = useState("");
  const [selectedModule, setSelectedModule] = useState<string>("all");
  const [selectedType, setSelectedType] = useState<"all" | "handler" | "entity">("all");
  const [selectedStatus, setSelectedStatus] = useState<"all" | "low" | "covered" | "uncovered">("all");

  const fetchReport = async () => {
    try {
      setLoading(true);
      const data = await engineApi.getCoverageReport();
      setReport(data);
      setError(null);
    } catch (err: any) {
      setError(err.message || "Failed to load coverage report.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchReport();
  }, []);

  // Determine the module from class name
  const getClassModule = (name: string): string => {
    if (name.startsWith("Core.")) return "Core";
    if (name.startsWith("Identity.")) return "Identity";
    if (name.startsWith("Entitlements.")) return "Entitlements";
    if (name.startsWith("Compliance.")) return "Compliance";
    if (name.startsWith("Marketplace.")) return "Marketplace";
    if (name.startsWith("Plugins.")) return "Plugins";
    return "Other";
  };

  // Determine the class type
  const getClassType = (name: string): "handler" | "entity" => {
    if (name.includes("CommandHandler") || name.includes("QueryHandler")) {
      return "handler";
    }
    return "entity";
  };

  // Compute breakdown per module
  const moduleBreakdown = useMemo(() => {
    if (!report || !report.classes) return [];
    
    const modules = ["Core", "Identity", "Entitlements", "Compliance", "Marketplace", "Plugins"];
    const statsMap = new Map<string, { covered: number; total: number; count: number }>();
    
    modules.forEach(m => statsMap.set(m, { covered: 0, total: 0, count: 0 }));

    report.classes.forEach(c => {
      const m = getClassModule(c.name);
      if (statsMap.has(m)) {
        const stats = statsMap.get(m)!;
        stats.covered += c.covered;
        stats.total += c.total;
        stats.count += 1;
      }
    });

    return modules.map(m => {
      const stats = statsMap.get(m)!;
      const rate = stats.total > 0 ? stats.covered / stats.total : 0;
      return {
        name: m,
        covered: stats.covered,
        total: stats.total,
        count: stats.count,
        percent: rate * 100
      };
    });
  }, [report]);

  // Filtered classes list
  const filteredClasses = useMemo(() => {
    if (!report || !report.classes) return [];

    return report.classes.filter(c => {
      const matchesSearch = c.name.toLowerCase().includes(search.toLowerCase());
      
      const m = getClassModule(c.name);
      const matchesModule = selectedModule === "all" || m === selectedModule;
      
      const t = getClassType(c.name);
      const matchesType = selectedType === "all" || t === selectedType;

      const percent = c.rate * 100;
      let matchesStatus = true;
      if (selectedStatus === "low") {
        matchesStatus = percent < 80;
      } else if (selectedStatus === "covered") {
        matchesStatus = percent === 100;
      } else if (selectedStatus === "uncovered") {
        matchesStatus = percent === 0;
      }

      return matchesSearch && matchesModule && matchesType && matchesStatus;
    });
  }, [report, search, selectedModule, selectedType, selectedStatus]);

  const testActions = [
    {
      id: "all",
      title: "Run All Tests",
      description: "Backend (.NET) + Frontend (Vitest) test suites",
      icon: Play,
      color: "from-blue-500 to-indigo-500",
      action: () => run(() => engineApi.runTests({}), "All Tests"),
    },
    {
      id: "backend-coverage",
      title: "Backend + Coverage Check",
      description: "Run backend tests with coverlet threshold analysis",
      icon: BarChart3,
      color: "from-cyan-500 to-blue-500",
      action: () => run(() => engineApi.runTests({ target: "backend", coverage: true }), "Backend Tests + Coverage"),
    },
    {
      id: "backend",
      title: "Backend Unit Tests",
      description: ".NET CQRS and Domain tests with xUnit",
      icon: FileCode,
      color: "from-violet-500 to-purple-500",
      action: () => run(() => engineApi.runTests({ target: "backend" }), "Backend Tests"),
    },
    {
      id: "frontend",
      title: "Frontend Tests",
      description: "React component and ViewModel tests with Vitest",
      icon: MonitorPlay,
      color: "from-emerald-500 to-teal-500",
      action: () => run(() => engineApi.runTests({ target: "frontend" }), "Frontend Tests"),
    },
    {
      id: "frontend-coverage",
      title: "Frontend + Coverage",
      description: "Run frontend tests with code coverage report",
      icon: BarChart3,
      color: "from-pink-500 to-rose-500",
      action: () => run(() => engineApi.runTests({ target: "frontend", coverage: true }), "Frontend Tests + Coverage"),
    },
    {
      id: "frontend-watch",
      title: "Frontend Watch Mode",
      description: "Re-run tests on file changes (interactive)",
      icon: Eye,
      color: "from-sky-500 to-blue-500",
      action: () => run(() => engineApi.runTests({ target: "frontend", watch: true }), "Frontend Watch"),
    },
  ];

  const e2eActions = [
    {
      id: "e2e",
      title: "Run E2E Tests",
      description: "Playwright end-to-end test suite (headless)",
      color: "from-pink-500 to-rose-500",
      action: () => run(() => engineApi.runE2e({}), "E2E Tests"),
    },
    {
      id: "e2e-headed",
      title: "E2E (Headed)",
      description: "Run E2E tests with visible browser",
      color: "from-fuchsia-500 to-pink-500",
      action: () => run(() => engineApi.runE2e({ headed: true }), "E2E (Headed)"),
    },
    {
      id: "e2e-ui",
      title: "Playwright UI",
      description: "Open Playwright interactive UI mode",
      color: "from-indigo-500 to-violet-500",
      action: () => run(() => engineApi.runE2e({ ui: true }), "Playwright UI"),
    },
  ];

  const studioTools = [
    { id: "storybook", title: "Start Storybook", description: "Launch interactive component explorer", color: "from-pink-500 to-rose-500", action: () => run(() => engineApi.storybook({}), "Storybook") },
    { id: "storybook-build", title: "Build Storybook", description: "Build static Storybook output", color: "from-fuchsia-500 to-pink-500", action: () => run(() => engineApi.storybook({ build: true }), "Storybook Build") },
    { id: "api-benchmark", title: "API Benchmark", description: "Load test your API endpoints", color: "from-orange-500 to-red-500", action: () => run(() => engineApi.benchmark(), "API Benchmark") },
  ];

  return (
    <div className="page-container page-container--lg space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-[rgb(var(--border-subtle))] pb-5">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-gradient-to-br from-emerald-500/20 to-teal-500/20 border border-emerald-500/20">
            <FlaskConical className="w-6 h-6 text-emerald-400" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-[rgb(var(--text-primary))]">Testing & Coverage</h1>
            <p className="text-sm text-[rgb(var(--text-muted))]">
              Quality gates, test runners, and code coverage dashboard
            </p>
          </div>
        </div>

        <div className="flex gap-2">
          <button
            onClick={() => setActiveTab("coverage")}
            className={`px-4 py-2 rounded-xl text-xs font-semibold border transition-all ${
              activeTab === "coverage"
                ? "bg-[rgb(var(--accent-primary))] text-white border-[rgb(var(--accent-primary))]"
                : "bg-[rgb(var(--bg-surface))] text-[rgb(var(--text-secondary))] border-[rgb(var(--border-subtle))] hover:bg-[rgb(var(--bg-surface-hover))]"
            }`}
          >
            Dashboard & Coverage
          </button>
          <button
            onClick={() => setActiveTab("run")}
            className={`px-4 py-2 rounded-xl text-xs font-semibold border transition-all ${
              activeTab === "run"
                ? "bg-[rgb(var(--accent-primary))] text-white border-[rgb(var(--accent-primary))]"
                : "bg-[rgb(var(--bg-surface))] text-[rgb(var(--text-secondary))] border-[rgb(var(--border-subtle))] hover:bg-[rgb(var(--bg-surface-hover))]"
            }`}
          >
            Run Suite Actions
          </button>
        </div>
      </div>

      {activeTab === "coverage" ? (
        <div className="space-y-6">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-20 space-y-4">
              <RefreshCw className="w-8 h-8 text-emerald-400 animate-spin" />
              <p className="text-sm text-[rgb(var(--text-muted))]">Analyzing latest test coverage reports...</p>
            </div>
          ) : error || !report || report.classes.length === 0 ? (
            <div className="flex flex-col items-center justify-center p-10 rounded-2xl border border-[rgb(var(--border-subtle))] bg-[rgb(var(--bg-surface))] text-center space-y-4 max-w-xl mx-auto">
              <div className="p-4 rounded-full bg-amber-500/15 border border-amber-500/20">
                <AlertTriangle className="w-10 h-10 text-amber-500" />
              </div>
              <h3 className="text-lg font-bold text-[rgb(var(--text-primary))]">No Coverage Data Found</h3>
              <p className="text-sm text-[rgb(var(--text-muted))]">
                No `coverage.cobertura.xml` files were found in backend test results. Ensure you run backend tests with coverage collection to generate the stats.
              </p>
              <div className="flex gap-3 pt-2">
                <button
                  onClick={() => run(() => engineApi.runTests({ target: "backend", coverage: true }), "Backend Tests + Coverage")}
                  className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-blue-500 to-indigo-500 hover:opacity-90 text-xs font-bold text-white transition-all shadow-md flex items-center gap-2"
                >
                  <Play className="w-4 h-4" /> Run Backend Tests & Collect Coverage
                </button>
                <button
                  onClick={fetchReport}
                  className="px-5 py-2.5 rounded-xl bg-[rgb(var(--bg-surface))] border border-[rgb(var(--border-subtle))] text-[rgb(var(--text-secondary))] hover:bg-[rgb(var(--bg-surface-hover))] text-xs font-bold transition-all flex items-center gap-2"
                >
                  <RefreshCw className="w-4 h-4" /> Retry Scan
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Summary Metrics Cards */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                {/* Global Radial Coverage Card */}
                <div className="flex flex-col items-center justify-center p-6 rounded-2xl border border-[rgb(var(--border-subtle))] bg-[rgb(var(--bg-surface))] relative overflow-hidden">
                  <div className="absolute top-4 right-4">
                    {report.passed ? (
                      <span className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 rounded-full flex items-center gap-1">
                        <Check className="w-3 h-3" /> Gate Passed
                      </span>
                    ) : (
                      <span className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider bg-red-500/10 text-red-400 border border-red-500/20 rounded-full flex items-center gap-1">
                        <XCircle className="w-3 h-3" /> Gate Failed
                      </span>
                    )}
                  </div>
                  
                  {/* Circular/Radial Indicator */}
                  <div className="relative w-36 h-36 flex items-center justify-center mt-3">
                    <svg className="w-full h-full transform -rotate-90">
                      <circle
                        cx="72"
                        cy="72"
                        r="60"
                        className="stroke-[rgb(var(--border-subtle))] fill-none"
                        strokeWidth="10"
                      />
                      <circle
                        cx="72"
                        cy="72"
                        r="60"
                        className={`fill-none transition-all duration-1000 ${
                          report.passed ? "stroke-emerald-500" : "stroke-red-500"
                        }`}
                        strokeWidth="10"
                        strokeDasharray={2 * Math.PI * 60}
                        strokeDashoffset={2 * Math.PI * 60 * (1 - report.percent / 100)}
                        strokeLinecap="round"
                      />
                    </svg>
                    <div className="absolute flex flex-col items-center justify-center">
                      <span className="text-3xl font-black text-[rgb(var(--text-primary))]">
                        {report.percent.toFixed(1)}%
                      </span>
                      <span className="text-[10px] text-[rgb(var(--text-muted))] uppercase tracking-wider font-semibold">
                        Global Line
                      </span>
                    </div>
                  </div>

                  <p className="text-xs text-[rgb(var(--text-muted))] mt-5 text-center">
                    Target threshold: <span className="font-bold text-[rgb(var(--text-secondary))]">80.0%</span> for all Command/Query Handlers & Domain Entities.
                  </p>
                </div>

                {/* Scoped Stats Card */}
                <div className="flex flex-col justify-between p-6 rounded-2xl border border-[rgb(var(--border-subtle))] bg-[rgb(var(--bg-surface))]">
                  <div className="flex justify-between items-center mb-4">
                    <h3 className="text-sm font-bold text-[rgb(var(--text-primary))]">Coverage Metrics</h3>
                    <Layers className="w-4 h-4 text-[rgb(var(--text-muted))]" />
                  </div>
                  
                  <div className="space-y-4">
                    <div className="flex justify-between items-center border-b border-[rgb(var(--border-subtle))] pb-2">
                      <span className="text-xs text-[rgb(var(--text-muted))]">Total Classes Tracked</span>
                      <span className="text-sm font-bold text-[rgb(var(--text-primary))]">{report.classes.length}</span>
                    </div>
                    <div className="flex justify-between items-center border-b border-[rgb(var(--border-subtle))] pb-2">
                      <span className="text-xs text-[rgb(var(--text-muted))]">Covered Lines</span>
                      <span className="text-sm font-bold text-emerald-400">{report.coveredLines} lines</span>
                    </div>
                    <div className="flex justify-between items-center border-b border-[rgb(var(--border-subtle))] pb-2">
                      <span className="text-xs text-[rgb(var(--text-muted))]">Total Executable Lines</span>
                      <span className="text-sm font-bold text-[rgb(var(--text-primary))]">{report.totalLines} lines</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-xs text-[rgb(var(--text-muted))]">Quality Gate Status</span>
                      <span className={`text-xs font-semibold px-2 py-0.5 rounded-md ${
                        report.passed ? "bg-emerald-500/10 text-emerald-400" : "bg-red-500/10 text-red-400"
                      }`}>
                        {report.passed ? "80% Passed" : "Below 80%"}
                      </span>
                    </div>
                  </div>

                  <div className="flex gap-2 mt-4">
                    <button
                      onClick={fetchReport}
                      className="w-full py-2 rounded-xl bg-[rgb(var(--bg-surface-hover))] border border-[rgb(var(--border-subtle))] text-[rgb(var(--text-secondary))] hover:text-[rgb(var(--text-primary))] text-xs font-semibold transition-all flex items-center justify-center gap-1.5"
                    >
                      <RefreshCw className="w-3.5 h-3.5" /> Sync Reports
                    </button>
                  </div>
                </div>

                {/* Module Breakdown Summary */}
                <div className="flex flex-col p-6 rounded-2xl border border-[rgb(var(--border-subtle))] bg-[rgb(var(--bg-surface))]">
                  <div className="flex justify-between items-center mb-4">
                    <h3 className="text-sm font-bold text-[rgb(var(--text-primary))]">Module Coverage</h3>
                    <Shield className="w-4 h-4 text-[rgb(var(--text-muted))]" />
                  </div>
                  
                  <div className="flex-1 space-y-3 overflow-y-auto max-h-[160px] pr-1">
                    {moduleBreakdown.map((m) => (
                      <div key={m.name} className="space-y-1">
                        <div className="flex justify-between text-xs font-semibold">
                          <span className="text-[rgb(var(--text-secondary))]">{m.name}</span>
                          <span className={m.percent >= 80 ? "text-emerald-400" : m.percent > 0 ? "text-amber-500" : "text-[rgb(var(--text-muted))]"}>
                            {m.total > 0 ? `${m.percent.toFixed(1)}%` : "N/A"}
                          </span>
                        </div>
                        {m.total > 0 ? (
                          <div className="w-full bg-[rgb(var(--bg-primary))] h-1.5 rounded-full overflow-hidden">
                            <div
                              className={`h-full transition-all duration-500 ${
                                m.percent >= 80 ? "bg-emerald-500" : m.percent >= 40 ? "bg-amber-500" : "bg-red-500"
                              }`}
                              style={{ width: `${m.percent}%` }}
                            />
                          </div>
                        ) : (
                          <div className="w-full bg-[rgb(var(--bg-primary))] h-1.5 rounded-full" />
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Class Coverage Details Grid */}
              <div className="border border-[rgb(var(--border-subtle))] rounded-2xl bg-[rgb(var(--bg-surface))] overflow-hidden flex flex-col">
                <div className="p-5 border-b border-[rgb(var(--border-subtle))] flex flex-col md:flex-row gap-4 justify-between items-stretch md:items-center bg-[rgb(var(--bg-surface))] z-10">
                  <div className="relative flex-1">
                    <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[rgb(var(--text-muted))]" />
                    <input
                      type="text"
                      placeholder="Search classes (e.g. CreateUserCommandHandler)"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      className="w-full pl-10 pr-4 py-2 text-sm bg-[rgb(var(--bg-primary))] border border-[rgb(var(--border-subtle))] rounded-xl text-[rgb(var(--text-primary))] focus:outline-none focus:border-[rgb(var(--border-default))]"
                    />
                  </div>

                  {/* Filters bar */}
                  <div className="flex flex-wrap gap-2">
                    {/* Module Filter */}
                    <select
                      value={selectedModule}
                      onChange={(e) => setSelectedModule(e.target.value)}
                      className="px-3 py-2 text-xs bg-[rgb(var(--bg-primary))] border border-[rgb(var(--border-subtle))] rounded-xl text-[rgb(var(--text-secondary))] focus:outline-none"
                    >
                      <option value="all">All Modules</option>
                      <option value="Core">Core</option>
                      <option value="Identity">Identity</option>
                      <option value="Entitlements">Entitlements</option>
                      <option value="Compliance">Compliance</option>
                      <option value="Marketplace">Marketplace</option>
                      <option value="Plugins">Plugins</option>
                    </select>

                    {/* Type Filter */}
                    <select
                      value={selectedType}
                      onChange={(e) => setSelectedType(e.target.value as any)}
                      className="px-3 py-2 text-xs bg-[rgb(var(--bg-primary))] border border-[rgb(var(--border-subtle))] rounded-xl text-[rgb(var(--text-secondary))] focus:outline-none"
                    >
                      <option value="all">All Types</option>
                      <option value="handler">CQRS Handlers</option>
                      <option value="entity">Domain Entities</option>
                    </select>

                    {/* Status Filter */}
                    <select
                      value={selectedStatus}
                      onChange={(e) => setSelectedStatus(e.target.value as any)}
                      className="px-3 py-2 text-xs bg-[rgb(var(--bg-primary))] border border-[rgb(var(--border-subtle))] rounded-xl text-[rgb(var(--text-secondary))] focus:outline-none"
                    >
                      <option value="all">All Coverage</option>
                      <option value="low">Under Threshold (&lt;80%)</option>
                      <option value="covered">Fully Covered (100%)</option>
                      <option value="uncovered">Uncovered (0%)</option>
                    </select>
                  </div>
                </div>

                {/* Table */}
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm border-collapse">
                    <thead>
                      <tr className="bg-[rgb(var(--bg-primary))] border-b border-[rgb(var(--border-subtle))]">
                        <th className="p-4 font-bold text-[rgb(var(--text-secondary))] text-xs uppercase tracking-wider">Class Name</th>
                        <th className="p-4 font-bold text-[rgb(var(--text-secondary))] text-xs uppercase tracking-wider">Module</th>
                        <th className="p-4 font-bold text-[rgb(var(--text-secondary))] text-xs uppercase tracking-wider">Type</th>
                        <th className="p-4 font-bold text-[rgb(var(--text-secondary))] text-xs uppercase tracking-wider">Coverage</th>
                        <th className="p-4 font-bold text-[rgb(var(--text-secondary))] text-xs uppercase tracking-wider text-right">Lines</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[rgb(var(--border-subtle))]">
                      {filteredClasses.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="p-10 text-center text-xs text-[rgb(var(--text-muted))]">
                            No classes matched the filter criteria.
                          </td>
                        </tr>
                      ) : (
                        filteredClasses.map((c) => {
                          const m = getClassModule(c.name);
                          const t = getClassType(c.name);
                          const ratePercent = c.rate * 100;
                          return (
                            <tr
                              key={c.name}
                              className={`hover:bg-[rgb(var(--bg-surface-hover))] transition-colors ${
                                ratePercent < 80 ? "bg-red-500/[0.02]" : ""
                              }`}
                            >
                              <td className="p-4 font-mono text-xs text-[rgb(var(--text-primary))] truncate max-w-md" title={c.name}>
                                {c.name.includes("/") ? (
                                  <span>
                                    {c.name.split("/")[0]}
                                    <span className="text-[rgb(var(--text-muted))]">/{c.name.split("/")[1]}</span>
                                  </span>
                                ) : c.name}
                              </td>
                              <td className="p-4">
                                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                  m === "Core" ? "bg-blue-500/10 text-blue-400" :
                                  m === "Identity" ? "bg-purple-500/10 text-purple-400" :
                                  m === "Entitlements" ? "bg-emerald-500/10 text-emerald-400" :
                                  "bg-zinc-500/10 text-zinc-400"
                                }`}>
                                  {m}
                                </span>
                              </td>
                              <td className="p-4 text-xs capitalize text-[rgb(var(--text-secondary))]">
                                {t}
                              </td>
                              <td className="p-4">
                                <div className="flex items-center gap-3 min-w-[120px]">
                                  <div className="w-20 bg-[rgb(var(--bg-primary))] h-1.5 rounded-full overflow-hidden">
                                    <div
                                      className={`h-full ${
                                        ratePercent >= 80 ? "bg-emerald-500" : ratePercent >= 40 ? "bg-amber-500" : "bg-red-500"
                                      }`}
                                      style={{ width: `${ratePercent}%` }}
                                    />
                                  </div>
                                  <span className={`text-xs font-bold ${
                                    ratePercent >= 80 ? "text-emerald-400" : "text-red-400"
                                  }`}>
                                    {ratePercent.toFixed(1)}%
                                  </span>
                                </div>
                              </td>
                              <td className="p-4 text-right text-xs text-[rgb(var(--text-muted))] font-mono">
                                {c.covered} / {c.total}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="p-4 border-t border-[rgb(var(--border-subtle))] bg-[rgb(var(--bg-primary))] text-xs text-[rgb(var(--text-muted))] flex justify-between items-center">
                  <span>Showing {filteredClasses.length} of {report.classes.length} classes</span>
                  <div className="flex gap-2">
                    <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-emerald-500"></span> Passed (&gt;=80%)</span>
                    <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-red-500"></span> Failed (&lt;80%)</span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-8">
          {/* Unit / Integration Tests */}
          <section className="space-y-4">
            <h2 className="text-sm font-semibold text-[rgb(var(--text-secondary))] uppercase tracking-wider">
              Unit & Integration Tests
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {testActions.map((action) => {
                const Icon = action.icon;
                return (
                  <button
                    key={action.id}
                    onClick={action.action}
                    className="group flex flex-col p-5 rounded-2xl border border-[rgb(var(--border-subtle))] bg-[rgb(var(--bg-surface))] hover:border-[rgb(var(--border-default))] hover:bg-[rgb(var(--bg-surface-hover))] transition-all text-left"
                  >
                    <div className={`p-2.5 rounded-xl bg-gradient-to-br ${action.color} w-fit mb-3 shadow-md`}>
                      <Icon className="w-5 h-5 text-white" />
                    </div>
                    <div className="text-sm font-semibold text-[rgb(var(--text-primary))] flex items-center justify-between w-full">
                      {action.title}
                      <ChevronRight className="w-4 h-4 text-[rgb(var(--text-muted))] group-hover:translate-x-0.5 transition-transform" />
                    </div>
                    <div className="text-xs text-[rgb(var(--text-muted))] mt-1">{action.description}</div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* E2E Tests */}
          <section className="space-y-4">
            <h2 className="text-sm font-semibold text-[rgb(var(--text-secondary))] uppercase tracking-wider">
              End-to-End Tests (Playwright)
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {e2eActions.map((action) => (
                <button
                  key={action.id}
                  onClick={action.action}
                  className="group flex flex-col p-5 rounded-2xl border border-[rgb(var(--border-subtle))] bg-[rgb(var(--bg-surface))] hover:border-[rgb(var(--border-default))] hover:bg-[rgb(var(--bg-surface-hover))] transition-all text-left"
                >
                  <div className={`p-2.5 rounded-xl bg-gradient-to-br ${action.color} w-fit mb-3 shadow-md`}>
                    <FlaskConical className="w-5 h-5 text-white" />
                  </div>
                  <div className="text-sm font-semibold text-[rgb(var(--text-primary))] flex items-center justify-between w-full">
                    {action.title}
                    <ChevronRight className="w-4 h-4 text-[rgb(var(--text-muted))] group-hover:translate-x-0.5 transition-transform" />
                  </div>
                  <div className="text-xs text-[rgb(var(--text-muted))] mt-1">{action.description}</div>
                </button>
              ))}
            </div>
          </section>

          {/* Storybook & Benchmark */}
          <section className="space-y-4">
            <h2 className="text-sm font-semibold text-[rgb(var(--text-secondary))] uppercase tracking-wider">
              Storybook & Benchmarking
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {studioTools.map((action) => (
                <button
                  key={action.id}
                  onClick={action.action}
                  className="group flex flex-col p-5 rounded-2xl border border-[rgb(var(--border-subtle))] bg-[rgb(var(--bg-surface))] hover:border-[rgb(var(--border-default))] hover:bg-[rgb(var(--bg-surface-hover))] transition-all text-left"
                >
                  <div className={`p-2.5 rounded-xl bg-gradient-to-br ${action.color} w-fit mb-3 shadow-md`}>
                    <Play className="w-5 h-5 text-white" />
                  </div>
                  <div className="text-sm font-semibold text-[rgb(var(--text-primary))] flex items-center justify-between w-full">
                    {action.title}
                    <ChevronRight className="w-4 h-4 text-[rgb(var(--text-muted))] group-hover:translate-x-0.5 transition-transform" />
                  </div>
                  <div className="text-xs text-[rgb(var(--text-muted))] mt-1">{action.description}</div>
                </button>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
