"use client";

// ─── Command Palette ──────────────────────────────────────────────
// Full-featured command palette with search, navigation, and action execution
// Triggered by Ctrl+K or clicking the search bar

import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useRouter } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import { toast } from "sonner";
import {
  Search, LayoutDashboard, Blocks, FolderTree, Play, Wand2, Terminal,
  Database, Container, KeyRound, Package, ShieldCheck, FlaskConical,
  Languages, Activity, Settings, ArrowRight, Zap, Undo2,
  Sparkles, BookOpen, Palette, Layers,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { engineApi, type ModuleInfo } from "@/lib/engine-client";

interface PaletteItem {
  id: string;
  label: string;
  description?: string;
  icon: React.ElementType;
  category: "navigation" | "modules" | "blueprints" | "generators" | "action" | "build" | "database" | "quality";
  action: () => void;
  keywords?: string[];
}

const GENERATOR_SHORTCUTS = [
  { id: "new-feature", label: "Generator: Full-Stack Feature", desc: "Scaffold Entity + CQRS + Controller + MVVM + Zod + Zustand", keywords: ["feature", "crud", "scaffold"] },
  { id: "full-scaffold", label: "Generator: Full Stack (All + Seeder + Tests)", desc: "Complete feature with seeder & unit/integration tests", keywords: ["full", "scaffold"] },
  { id: "evolve-entity", label: "Generator: Evolve Existing Entity", desc: "Add fields across Entity, DTOs, Commands, EF, Zod & Migration", keywords: ["evolve", "add field", "alter"] },
  { id: "new-event", label: "Generator: Domain Event", desc: "AstraFlow INotification + Outbox EventHandler", keywords: ["event", "domain"] },
  { id: "new-spec", label: "Generator: Ardalis Specification", desc: "Search/filter specification class", keywords: ["spec", "specification", "filter"] },
  { id: "new-validator", label: "Generator: FluentValidation Validator", desc: "Command/Query validator rules", keywords: ["validator", "fluentvalidation"] },
  { id: "new-enum", label: "Generator: Domain Enum", desc: "Backed integer enum with JSON string serialization", keywords: ["enum", "status"] },
  { id: "new-middleware", label: "Generator: ASP.NET Middleware", desc: "Pipeline middleware + optional MiddlewarePipeline.cs wiring", keywords: ["middleware", "http"] },
  { id: "dto", label: "Generator: CRUD DTOs", desc: "Response, ListResponse, CreateRequest, UpdateRequest", keywords: ["dto", "request", "response"] },
  { id: "mapper", label: "Generator: AstraFlow Mapper Profile", desc: "Entity to DTO mapper profile", keywords: ["mapper", "astraflow"] },
  { id: "repository", label: "Generator: Repository + Interface", desc: "IRepository<T> interface & EF Core implementation", keywords: ["repository", "ef"] },
  { id: "service", label: "Generator: Application Service", desc: "Application orchestrator service + interface", keywords: ["service", "application"] },
  { id: "controller", label: "Generator: REST API Controller", desc: "PBAC-secured controller with Result<T> & rate limiting", keywords: ["controller", "api", "endpoint"] },
  { id: "seeder", label: "Generator: Data Seeder", desc: "Domain-aware idempotent data seeder", keywords: ["seed", "seeder"] },
  { id: "add-bg-service", label: "Generator: Background Job (IAutoRegisteredJob)", desc: "Recurring worker + dual DI factory registration", keywords: ["job", "cron", "background", "worker"] },
  { id: "contract", label: "Generator: Cross-Module Contract", desc: "Synchronous cross-module Contracts interface + adapter", keywords: ["contract", "cross-module"] },
  { id: "state-machine", label: "Generator: Domain State Machine", desc: "Guard transitions, domain events & CQRS transition commands", keywords: ["state", "workflow", "transition"] },
  { id: "new-hook", label: "Generator: TanStack Query Hook", desc: "MVVM ViewModel query/mutation hook via DI", keywords: ["hook", "tanstack", "query"] },
  { id: "new-component", label: "Generator: UI Component (@core/ui)", desc: "Shared design-system view or component", keywords: ["component", "view", "ui"] },
  { id: "new-page", label: "Generator: Vite PBAC Route Page", desc: "TanStack Router page with manual PBAC registration", keywords: ["page", "route", "vite", "tanstack"] },
  { id: "zod-schema", label: "Generator: Zod v4 Validation Schema", desc: "Create/Update/Filter Zod schemas with inferred types", keywords: ["zod", "schema", "validation"] },
  { id: "zustand-store", label: "Generator: Zustand v5 UI Store", desc: "Typed selection, filter, viewMode & drawer store", keywords: ["zustand", "store", "state"] },
  { id: "storybook", label: "Generator: Storybook 10 CSF3 Story", desc: "Component stories with play() & a11y checks", keywords: ["storybook", "story", "csf3"] },
  { id: "test", label: "Generator: xUnit Handler Unit Tests", desc: "Happy-path, validation, not-found & concurrency tests", keywords: ["test", "xunit", "unit"] },
  { id: "integration-test", label: "Generator: WebApplicationFactory Integration Tests", desc: "Full HTTP pipeline integration tests", keywords: ["integration", "test", "api"] },
  { id: "e2e-spec", label: "Generator: Playwright E2E + RTL + Axe Suite", desc: "Page Object Model + CRUD + Arabic RTL + axe-core a11y", keywords: ["e2e", "playwright", "axe"] },
];

const BLUEPRINT_SHORTCUTS = [
  { id: "ecommerce", label: "Blueprint Preset: E-Commerce Catalog", desc: "Product, Category, InventoryItem multi-entity DDD blueprint" },
  { id: "billing", label: "Blueprint Preset: Billing & Invoicing", desc: "Invoice, Subscription, PaymentTransaction with state machine" },
  { id: "workflow", label: "Blueprint Preset: Workflow & Approvals", desc: "ApprovalRequest, ApprovalStep with state transitions" },
  { id: "analytics", label: "Blueprint Preset: Audit & Analytics", desc: "MetricSnapshot, AuditTrail high-throughput blueprint" },
];

function usePaletteItems(dynamicModules: ModuleInfo[]): PaletteItem[] {
  const router = useRouter();

  return useMemo(() => [
    // ─── Navigation ────────────────────────────────────────
    { id: "nav-dashboard", label: "Dashboard", description: "Overview & health score", icon: LayoutDashboard, category: "navigation" as const, action: () => router.push("/"), keywords: ["home", "overview"] },
    { id: "nav-modules", label: "Modules", description: "Backend & frontend modules studio", icon: Blocks, category: "navigation" as const, action: () => router.push("/modules"), keywords: ["module", "create"] },
    { id: "nav-architecture", label: "Architecture", description: "Dependency graph, Clean Architecture rules & auto-fix", icon: Layers, category: "navigation" as const, action: () => router.push("/architecture"), keywords: ["arch", "graph", "clean", "violations"] },
    { id: "nav-explorer", label: "Explorer", description: "API playground, PBAC matrix, crypto & jobs inspector", icon: FolderTree, category: "navigation" as const, action: () => router.push("/explorer"), keywords: ["browse", "search", "playground", "pbac"] },
    { id: "nav-devserver", label: "Dev Server", description: "Start/stop development servers", icon: Play, category: "navigation" as const, action: () => router.push("/devserver"), keywords: ["dev", "start", "server"] },
    { id: "nav-generators", label: "Generators (26 Tools)", description: "Split-screen live IDE code generators", icon: Wand2, category: "navigation" as const, action: () => router.push("/generators"), keywords: ["generate", "scaffold", "create"] },
    { id: "nav-terminal", label: "Terminal", description: "Embedded terminal", icon: Terminal, category: "navigation" as const, action: () => router.push("/terminal"), keywords: ["console", "shell", "cmd"] },
    { id: "nav-database", label: "Database", description: "Migrations, seeding, backups", icon: Database, category: "navigation" as const, action: () => router.push("/database"), keywords: ["migration", "seed", "backup"] },
    { id: "nav-docker", label: "Docker", description: "Container management", icon: Container, category: "navigation" as const, action: () => router.push("/docker"), keywords: ["container", "compose"] },
    { id: "nav-environment", label: "Environment", description: "Config & environment variables", icon: KeyRound, category: "navigation" as const, action: () => router.push("/environment"), keywords: ["env", "config", "settings"] },
    { id: "nav-crypto", label: "Cryptography", description: "Keyring, envelope encryption & rewrap", icon: ShieldCheck, category: "navigation" as const, action: () => router.push("/crypto"), keywords: ["crypto", "key", "encryption", "rewrap"] },
    { id: "nav-packages", label: "Packages", description: "npm & NuGet package management", icon: Package, category: "navigation" as const, action: () => router.push("/packages"), keywords: ["npm", "nuget", "dependency"] },
    { id: "nav-quality", label: "Quality", description: "oxlint, oxfmt, Roslynator, CSharpier & auto-fix", icon: ShieldCheck, category: "navigation" as const, action: () => router.push("/quality"), keywords: ["lint", "format", "build", "oxc"] },
    { id: "nav-testing", label: "Testing & Coverage", description: "Dynamic module coverage & 1-click test generator", icon: FlaskConical, category: "navigation" as const, action: () => router.push("/testing"), keywords: ["test", "e2e", "playwright", "coverage"] },
    { id: "nav-localization", label: "Localization", description: "i18n EN/AR key validation & sync", icon: Languages, category: "navigation" as const, action: () => router.push("/localization"), keywords: ["locale", "translate", "i18n"] },
    { id: "nav-documentation", label: "Documentation", description: "Browse, validate, sync & export platform docs", icon: BookOpen, category: "navigation" as const, action: () => router.push("/documentation"), keywords: ["docs", "markdown", "handbook"] },
    { id: "nav-monitoring", label: "Monitoring", description: "Health, logs, cache & observability", icon: Activity, category: "navigation" as const, action: () => router.push("/monitoring"), keywords: ["health", "logs", "observe"] },
    { id: "nav-themes", label: "Themes", description: "Customize Studio visual themes", icon: Palette, category: "navigation" as const, action: () => router.push("/themes"), keywords: ["theme", "dark", "light", "color"] },
    { id: "nav-settings", label: "Settings", description: "Shortcuts, diagnostics, utilities", icon: Settings, category: "navigation" as const, action: () => router.push("/settings"), keywords: ["shortcut", "utility", "diagnose"] },

    // ─── Dynamic Workspace Modules ─────────────────────────
    ...dynamicModules.map((mod) => ({
      id: `mod-${mod.name}`,
      label: `Module: ${mod.name}`,
      description: `${mod.entityCount} entities · ${mod.migrationCount} migrations (${mod.entities.slice(0, 4).join(", ") || "no entities"})`,
      icon: Blocks,
      category: "modules" as const,
      action: () => router.push(`/modules/${encodeURIComponent(mod.name)}`),
      keywords: ["module", mod.name.toLowerCase(), ...mod.entities.map((e) => e.toLowerCase())],
    })),

    // ─── Domain Blueprint Presets ──────────────────────────
    ...BLUEPRINT_SHORTCUTS.map((bp) => ({
      id: `bp-${bp.id}`,
      label: bp.label,
      description: bp.desc,
      icon: Sparkles,
      category: "blueprints" as const,
      action: () => router.push(`/modules?preset=${encodeURIComponent(bp.id)}`),
      keywords: ["blueprint", "preset", "template", bp.id],
    })),

    // ─── 26 Full-Option Generators ─────────────────────────
    ...GENERATOR_SHORTCUTS.map((gen) => ({
      id: `gen-${gen.id}`,
      label: gen.label,
      description: gen.desc,
      icon: Wand2,
      category: "generators" as const,
      action: () => router.push(`/generators?id=${encodeURIComponent(gen.id)}`),
      keywords: ["generator", "codegen", gen.id, ...gen.keywords],
    })),

    // ─── Build Actions ────────────────────────────────────
    { id: "act-build-all", label: "Build All", description: "Build backend + frontend", icon: Zap, category: "build" as const, action: () => { engineApi.buildAll().catch(() => {}); toast.success("Build All started"); router.push("/terminal"); }, keywords: ["compile"] },
    { id: "act-build-backend", label: "Build Backend", description: "dotnet build", icon: Zap, category: "build" as const, action: () => { engineApi.buildBackend().catch(() => {}); toast.success("Backend build started"); router.push("/terminal"); }, keywords: ["dotnet"] },
    { id: "act-build-frontend", label: "Build Frontend", description: "pnpm run build", icon: Zap, category: "build" as const, action: () => { engineApi.buildFrontend().catch(() => {}); toast.success("Frontend build started"); router.push("/terminal"); }, keywords: ["next", "pnpm"] },
    { id: "act-build-cli", label: "Build CLI", description: "Rebuild scripe-cli", icon: Zap, category: "build" as const, action: () => { engineApi.buildCli().catch(() => {}); toast.success("CLI build started"); router.push("/terminal"); }, keywords: ["cli"] },

    // ─── Dev Actions ──────────────────────────────────────
    { id: "act-dev-all", label: "Dev All", description: "Start both dev servers", icon: Play, category: "action" as const, action: () => { engineApi.devAll().catch(() => {}); toast.success("Dev servers starting"); router.push("/terminal"); }, keywords: ["start", "dev"] },
    { id: "act-dev-frontend", label: "Dev Frontend", description: "Start Vite dev server", icon: Play, category: "action" as const, action: () => { engineApi.devFrontend().catch(() => {}); toast.success("Frontend dev starting"); router.push("/terminal"); } },
    { id: "act-dev-backend", label: "Dev Backend", description: "Start .NET dev server", icon: Play, category: "action" as const, action: () => { engineApi.devBackend().catch(() => {}); toast.success("Backend dev starting"); router.push("/terminal"); } },

    // ─── Production Actions ──────────────────────────────
    { id: "act-start-all", label: "Start All (Production)", description: "Start both production servers", icon: Play, category: "action" as const, action: () => { engineApi.startAll().catch(() => {}); toast.success("Production servers starting"); router.push("/terminal"); }, keywords: ["production", "start"] },
    { id: "act-start-frontend", label: "Start Frontend (Prod)", description: "pnpm run start", icon: Play, category: "action" as const, action: () => { engineApi.startFrontend().catch(() => {}); toast.success("Production frontend starting"); router.push("/terminal"); }, keywords: ["production"] },
    { id: "act-start-backend", label: "Start Backend (Prod)", description: "dotnet run --Release", icon: Play, category: "action" as const, action: () => { engineApi.startBackend().catch(() => {}); toast.success("Production backend starting"); router.push("/terminal"); }, keywords: ["production"] },
    { id: "act-start-backend-published", label: "Start Backend (Published)", description: "From pre-built DLL", icon: Play, category: "action" as const, action: () => { engineApi.startBackend({ published: true }).catch(() => {}); toast.success("Backend starting from DLL"); router.push("/terminal"); }, keywords: ["production", "published"] },

    // ─── Quality Actions ──────────────────────────────────
    { id: "act-lint", label: "Lint", description: "oxlint + Roslynator", icon: ShieldCheck, category: "quality" as const, action: () => { engineApi.lint({}).catch(() => {}); toast.success("Lint started"); router.push("/terminal"); }, keywords: ["oxlint", "lint"] },
    { id: "act-lint-fix", label: "Lint + Fix", description: "Auto-fix with oxlint + Roslynator", icon: ShieldCheck, category: "quality" as const, action: () => { engineApi.lint({ fix: true }).catch(() => {}); toast.success("Lint + Fix started"); router.push("/terminal"); }, keywords: ["oxlint", "fix"] },
    { id: "act-format", label: "Format", description: "oxfmt + CSharpier", icon: ShieldCheck, category: "quality" as const, action: () => { engineApi.format().catch(() => {}); toast.success("Format started"); router.push("/terminal"); }, keywords: ["format", "csharpier"] },
    { id: "act-check", label: "Full Check", description: "oxlint + oxfmt + Roslynator + build + test", icon: ShieldCheck, category: "quality" as const, action: () => { engineApi.check().catch(() => {}); toast.success("Full check started"); router.push("/terminal"); }, keywords: ["verify", "validate", "oxc"] },
    { id: "act-doctor", label: "Doctor", description: "Prerequisite check", icon: ShieldCheck, category: "quality" as const, action: () => { engineApi.doctor().catch(() => {}); toast.success("Doctor started"); router.push("/terminal"); }, keywords: ["doctor", "health"] },
    { id: "act-doctor-fix", label: "Doctor + Auto-Heal", description: "Prerequisite check & auto-heal missing config", icon: ShieldCheck, category: "quality" as const, action: () => { engineApi.executeCommand("scripe", ["doctor", "--fix"]).catch(() => {}); toast.success("Doctor auto-heal started"); router.push("/terminal"); }, keywords: ["doctor", "heal", "fix", "env"] },
    { id: "act-arch-check-fix", label: "Architecture Check + Fix", description: "Architecture rules check with auto-remediation", icon: ShieldCheck, category: "quality" as const, action: () => { engineApi.executeCommand("scripe", ["arch-check", "--fix"]).catch(() => {}); toast.success("Architecture check + fix started"); router.push("/terminal"); }, keywords: ["architecture", "clean", "fix"] },
    { id: "act-undo", label: "Undo Last Scaffold", description: "Rollback last scripe operation from journal", icon: Undo2, category: "action" as const, action: () => { engineApi.executeCommand("scripe", ["undo", "--confirm"]).catch(() => {}); toast.success("Rolling back last scaffold"); router.push("/terminal"); }, keywords: ["undo", "rollback", "revert"] },

    // ─── Database Actions ─────────────────────────────────
    { id: "act-seed", label: "Seed Database", description: "Run production seeders", icon: Database, category: "database" as const, action: () => { engineApi.seed().catch(() => {}); toast.success("Seeding started"); router.push("/terminal"); }, keywords: ["data"] },
    { id: "act-migrate", label: "Update Database", description: "Apply pending migrations", icon: Database, category: "database" as const, action: () => { engineApi.updateDatabase(undefined, true).catch(() => {}); toast.success("Migrations started"); router.push("/terminal"); }, keywords: ["migration"] },

    // ─── Misc Actions ─────────────────────────────────────
    { id: "act-install", label: "Install Dependencies", description: "pnpm install + dotnet restore", icon: Package, category: "action" as const, action: () => { engineApi.install().catch(() => {}); toast.success("Installing dependencies"); router.push("/terminal"); }, keywords: ["npm", "restore"] },
    { id: "act-restore", label: "Restore Dependencies", description: "dotnet restore + pnpm install", icon: Package, category: "action" as const, action: () => { engineApi.restore().catch(() => {}); toast.success("Restoring dependencies"); router.push("/terminal"); }, keywords: ["restore", "nuget"] },
    { id: "act-clean", label: "Clean Project", description: "Remove bin/ obj/ dist/ build-server/", icon: Settings, category: "action" as const, action: () => { engineApi.clean({}).catch(() => {}); toast.success("Cleaning project"); router.push("/terminal"); }, keywords: ["clear", "reset"] },
    { id: "act-clean-deep", label: "Deep Clean", description: "Also remove node_modules", icon: Settings, category: "action" as const, action: () => { engineApi.clean({ deep: true }).catch(() => {}); toast.success("Deep clean started"); router.push("/terminal"); }, keywords: ["nuke", "purge"] },
    { id: "act-test", label: "Run Tests", description: "All test suites", icon: FlaskConical, category: "action" as const, action: () => { engineApi.runTests({}).catch(() => {}); toast.success("Tests started"); router.push("/terminal"); }, keywords: ["test", "jest"] },
    { id: "act-validate-locales", label: "Validate Locales", description: "Check EN↔AR key parity", icon: Languages, category: "action" as const, action: () => { engineApi.validateLocales({}).catch(() => {}); toast.success("Locale validation started"); router.push("/terminal"); }, keywords: ["i18n", "locale"] },
    { id: "act-audit", label: "Security Audit", description: "pnpm audit + dotnet vulnerable", icon: ShieldCheck, category: "quality" as const, action: () => { engineApi.audit({}).catch(() => {}); toast.success("Security audit started"); router.push("/terminal"); }, keywords: ["vulnerability", "scan"] },
    { id: "act-analyze", label: "Analyze Bundle", description: "Frontend bundle size analysis", icon: Zap, category: "quality" as const, action: () => { engineApi.analyze("frontend").catch(() => {}); toast.success("Bundle analysis started"); router.push("/terminal"); }, keywords: ["bundle", "size", "webpack"] },
    { id: "act-storybook", label: "Storybook", description: "Start component explorer", icon: Play, category: "action" as const, action: () => { engineApi.storybook({}).catch(() => {}); toast.success("Storybook starting"); router.push("/terminal"); }, keywords: ["component", "ui"] },
    { id: "act-docker-up", label: "Docker Up", description: "Start compose services", icon: Container, category: "action" as const, action: () => { engineApi.dockerAction("up").catch(() => {}); toast.success("Docker up"); router.push("/terminal"); }, keywords: ["container", "compose", "start"] },
    { id: "act-docker-down", label: "Docker Down", description: "Stop compose services", icon: Container, category: "action" as const, action: () => { engineApi.dockerAction("down").catch(() => {}); toast.success("Docker down"); router.push("/terminal"); }, keywords: ["container", "stop"] },
    { id: "act-docker-status", label: "Docker Status", description: "Container health table", icon: Container, category: "action" as const, action: () => { engineApi.dockerAction("status").catch(() => {}); toast.success("Fetching status"); router.push("/terminal"); }, keywords: ["container", "health"] },
    { id: "act-secrets", label: "Generate Secrets", description: "JWT + AES + Refresh keys", icon: KeyRound, category: "action" as const, action: () => { engineApi.generateSecrets({}).catch(() => {}); toast.success("Secrets generated"); router.push("/terminal"); }, keywords: ["jwt", "encryption"] },
    { id: "act-health", label: "Health Check", description: "Check /health endpoint", icon: Activity, category: "action" as const, action: () => { engineApi.healthCheck({}).catch(() => {}); toast.success("Health check started"); router.push("/terminal"); }, keywords: ["liveness", "readiness"] },
    { id: "act-logs", label: "View Logs", description: "Tail backend Serilog logs", icon: Activity, category: "action" as const, action: () => { engineApi.viewLogs({ target: "backend" }).catch(() => {}); toast.success("Fetching logs"); router.push("/terminal"); }, keywords: ["serilog", "tail"] },
    { id: "act-outdated", label: "Outdated Packages", description: "Check for updates", icon: Package, category: "action" as const, action: () => { engineApi.outdatedPackages().catch(() => {}); toast.success("Checking outdated"); router.push("/terminal"); }, keywords: ["upgrade", "update"] },
    { id: "act-info", label: "Platform Info", description: "scripe info dashboard", icon: Settings, category: "action" as const, action: () => { engineApi.getInfo().catch(() => {}); toast.success("Fetching info"); router.push("/terminal"); }, keywords: ["version", "platform"] },
    { id: "act-release", label: "Release Patch", description: "Bump patch version + changelog", icon: ArrowRight, category: "action" as const, action: () => { engineApi.release({ level: "patch" }).catch(() => {}); toast.success("Release started"); router.push("/terminal"); }, keywords: ["version", "bump", "changelog"] },
    { id: "act-rebrand", label: "Rebrand (Dry Run)", description: "Preview rebranding changes", icon: Wand2, category: "action" as const, action: () => { engineApi.rebrand("NewBrand", { dryRun: true }).catch(() => {}); toast.success("Rebrand preview started"); router.push("/terminal"); }, keywords: ["rename", "brand"] },

    // ═══════════════════════════════════════════════════════
    // NEW v3.5 Palette Commands
    // ═══════════════════════════════════════════════════════

    // ── Architecture Intelligence ──
    { id: "act-graph", label: "Dependency Graph", description: "Module dependency visualization", icon: Activity, category: "quality" as const, action: () => { engineApi.getGraph().catch(() => {}); toast.success("Generating graph"); router.push("/terminal"); }, keywords: ["dependency", "graph", "mermaid"] },
    { id: "act-stats", label: "Codebase Stats", description: "LOC, files, modules metrics", icon: Activity, category: "quality" as const, action: () => { engineApi.getStats().catch(() => {}); toast.success("Calculating stats"); router.push("/terminal"); }, keywords: ["metrics", "lines", "code"] },
    { id: "act-complexity", label: "Complexity Report", description: "Cyclomatic complexity analysis", icon: Activity, category: "quality" as const, action: () => { engineApi.getComplexity().catch(() => {}); toast.success("Analyzing complexity"); router.push("/terminal"); }, keywords: ["cyclomatic", "nesting"] },
    { id: "act-unused", label: "Dead Code Scan", description: "Find unused permissions/endpoints", icon: ShieldCheck, category: "quality" as const, action: () => { engineApi.scanUnused().catch(() => {}); toast.success("Scanning for unused code"); router.push("/terminal"); }, keywords: ["dead", "unused", "orphan"] },
    { id: "act-coverage-merge", label: "Merge Coverage", description: "Combine .NET + Jest coverage", icon: FlaskConical, category: "quality" as const, action: () => { engineApi.mergeCoverage().catch(() => {}); toast.success("Merging coverage"); router.push("/terminal"); }, keywords: ["coverage", "report"] },
    { id: "act-config-show", label: "Show Config", description: "Display resolved configuration", icon: Settings, category: "action" as const, action: () => { engineApi.showConfig().catch(() => {}); toast.success("Loading config"); router.push("/terminal"); }, keywords: ["config", "settings"] },

    // ── Extended Database ──
    { id: "act-db-snapshot", label: "DB Snapshot", description: "Create database backup snapshot", icon: Database, category: "database" as const, action: () => { engineApi.dbSnapshot().catch(() => {}); toast.success("Snapshot creating"); router.push("/terminal"); }, keywords: ["backup", "snapshot"] },
    { id: "act-db-history", label: "Migration History", description: "View applied migrations timeline", icon: Database, category: "database" as const, action: () => { engineApi.dbHistory().catch(() => {}); toast.success("Fetching history"); router.push("/terminal"); }, keywords: ["migration", "timeline"] },
    { id: "act-db-export", label: "DB Export", description: "Export database to SQL/JSON", icon: Database, category: "database" as const, action: () => { engineApi.dbExport().catch(() => {}); toast.success("Exporting database"); router.push("/terminal"); }, keywords: ["export", "dump"] },
    { id: "act-db-anonymize", label: "Anonymize PII", description: "Scrub sensitive data for dev", icon: Database, category: "database" as const, action: () => { engineApi.dbAnonymize().catch(() => {}); toast.success("Anonymizing data"); router.push("/terminal"); }, keywords: ["pii", "gdpr", "scrub"] },

    // ── Enterprise ──
    { id: "act-cache-flush", label: "Flush Cache", description: "Clear Redis cache", icon: Zap, category: "action" as const, action: () => { engineApi.flushCache({ all: true }).catch(() => {}); toast.success("Flushing cache"); router.push("/terminal"); }, keywords: ["redis", "cache", "clear"] },
    { id: "act-cache-stats", label: "Cache Statistics", description: "Redis memory and key stats", icon: Activity, category: "action" as const, action: () => { engineApi.getCacheStats().catch(() => {}); toast.success("Fetching cache stats"); router.push("/terminal"); }, keywords: ["redis", "memory"] },
    { id: "act-feature-list", label: "List Features", description: "Show all feature flags", icon: Settings, category: "action" as const, action: () => { engineApi.getFeatures().catch(() => {}); toast.success("Loading features"); router.push("/terminal"); }, keywords: ["feature", "flag", "toggle"] },

    // ── Security & Compliance ──
    { id: "act-license-check", label: "License Check", description: "Scan dependency licenses", icon: ShieldCheck, category: "quality" as const, action: () => { engineApi.licenseCheck().catch(() => {}); toast.success("Checking licenses"); router.push("/terminal"); }, keywords: ["license", "compliance", "legal"] },
    { id: "act-secret-scan", label: "Secret Scan", description: "Find leaked credentials in code", icon: KeyRound, category: "quality" as const, action: () => { engineApi.secretScan().catch(() => {}); toast.success("Scanning for secrets"); router.push("/terminal"); }, keywords: ["secret", "leak", "credential"] },
    { id: "act-cors-check", label: "CORS Validation", description: "Check CORS configuration", icon: ShieldCheck, category: "quality" as const, action: () => { engineApi.corsCheck().catch(() => {}); toast.success("Checking CORS"); router.push("/terminal"); }, keywords: ["cors", "origin", "security"] },
    { id: "act-perms-audit", label: "Permissions Audit", description: "Audit seeded vs used permissions", icon: ShieldCheck, category: "quality" as const, action: () => { engineApi.permissionsAudit().catch(() => {}); toast.success("Auditing permissions"); router.push("/terminal"); }, keywords: ["permission", "rbac"] },

    // ── DevOps ──
    { id: "act-changelog", label: "Generate Changelog", description: "Auto-generate from git history", icon: ArrowRight, category: "action" as const, action: () => { engineApi.generateChangelog().catch(() => {}); toast.success("Generating changelog"); router.push("/terminal"); }, keywords: ["changelog", "history", "release"] },
    { id: "act-ci-pipeline", label: "Generate CI Pipeline", description: "Scaffold GitHub/GitLab CI config", icon: Settings, category: "action" as const, action: () => { engineApi.generateCiPipeline("github").catch(() => {}); toast.success("Generating CI pipeline"); router.push("/terminal"); }, keywords: ["ci", "cd", "github", "pipeline"] },
    { id: "act-report", label: "Project Report", description: "Full platform health report", icon: Activity, category: "quality" as const, action: () => { engineApi.generateReport().catch(() => {}); toast.success("Generating report"); router.push("/terminal"); }, keywords: ["report", "summary", "dashboard"] },
    { id: "act-upgrade-cli", label: "Upgrade CLI", description: "Rebuild CLI from latest source", icon: ArrowRight, category: "action" as const, action: () => { engineApi.upgradeCli().catch(() => {}); toast.success("Upgrading CLI"); router.push("/terminal"); }, keywords: ["upgrade", "update", "self"] },
    { id: "act-init-contributor", label: "Init Contributor", description: "Setup project for new developer", icon: Settings, category: "action" as const, action: () => { engineApi.initContributor().catch(() => {}); toast.success("Initializing contributor env"); router.push("/terminal"); }, keywords: ["onboard", "setup", "contributor"] },
    { id: "act-benchmark", label: "Run Benchmark", description: "HTTP load testing with latency stats", icon: Activity, category: "quality" as const, action: () => { engineApi.benchmark().catch(() => {}); toast.success("Running benchmark"); router.push("/terminal"); }, keywords: ["benchmark", "load", "performance", "latency"] },
    { id: "act-trace", label: "OpenTelemetry Trace", description: "View real-time distributed traces", icon: Activity, category: "quality" as const, action: () => { engineApi.trace().catch(() => {}); toast.success("Starting trace viewer"); router.push("/terminal"); }, keywords: ["trace", "otel", "telemetry", "observability"] },
    { id: "act-docs-sync", label: "Docs Sync", description: "Auto-generate Markdown & Mermaid documentation handbooks", icon: BookOpen, category: "action" as const, action: () => { engineApi.docsSync({}).catch(() => {}); toast.success("Docs sync started"); router.push("/terminal"); }, keywords: ["docs", "sync", "markdown", "mermaid"] },
  ], [router, dynamicModules]);
}

export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [dynamicModules, setDynamicModules] = useState<ModuleInfo[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const items = usePaletteItems(dynamicModules);

  useEffect(() => {
    if (!open) return;
    engineApi.getModules().then(setDynamicModules).catch(() => {});
  }, [open]);

  // Filter items by query
  const filtered = useMemo(() => {
    if (!query.trim()) return items;
    const q = query.toLowerCase().trim();
    return items.filter((item) => {
      const searchable = [item.label, item.description, ...(item.keywords ?? [])].join(" ").toLowerCase();
      return searchable.includes(q);
    });
  }, [items, query]);

  // Group filtered items by category
  const grouped = useMemo(() => {
    const groups: Record<string, PaletteItem[]> = {};
    for (const item of filtered) {
      const cat = item.category;
      if (!groups[cat]) groups[cat] = [];
      groups[cat].push(item);
    }
    return groups;
  }, [filtered]);

  const categoryLabels: Record<string, string> = {
    navigation: "Navigation",
    modules: "Workspace Modules",
    blueprints: "Domain Blueprint Presets",
    generators: "26 Full-Option Generators",
    action: "Actions",
    build: "Build",
    database: "Database",
    quality: "Quality & Lint",
  };

  // Open/close handlers
  const openPalette = useCallback(() => {
    setOpen(true);
    setQuery("");
    setSelectedIndex(0);
    setTimeout(() => inputRef.current?.focus(), 50);
  }, []);

  const closePalette = useCallback(() => {
    setOpen(false);
    setQuery("");
    setSelectedIndex(0);
  }, []);

  // Global Ctrl+K listener
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "k") {
        e.preventDefault();
        if (open) closePalette();
        else openPalette();
      }
      if (e.key === "Escape" && open) {
        e.preventDefault();
        closePalette();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [open, openPalette, closePalette]);

  // Arrow key navigation
  const handleInputKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIndex((prev) => Math.min(prev + 1, filtered.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIndex((prev) => Math.max(prev - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (filtered[selectedIndex]) {
        filtered[selectedIndex].action();
        closePalette();
      }
    }
  }, [filtered, selectedIndex, closePalette]);

  // Scroll selected item into view
  useEffect(() => {
    const el = listRef.current?.querySelector(`[data-index="${selectedIndex}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [selectedIndex]);

  // Reset index when query changes
  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  // Expose openPalette globally for the header search button
  useEffect(() => {
    (window as any).__openCommandPalette = openPalette;
    return () => { delete (window as any).__openCommandPalette; };
  }, [openPalette]);

  if (!open) return null;

  let flatIndex = 0;

  return (
    <AnimatePresence>
      {/* Backdrop */}
      <motion.div
        key="palette-backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm"
        onClick={closePalette}
      />

      {/* Palette */}
      <motion.div
        key="palette-content"
        initial={{ opacity: 0, scale: 0.95, y: -20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: -20 }}
        transition={{ duration: 0.15 }}
        className="fixed left-1/2 top-[15%] -translate-x-1/2 z-50 w-full max-w-xl"
      >
        <div className="rounded-2xl border border-[rgb(var(--border-subtle))] bg-[rgb(var(--bg-surface))] shadow-2xl overflow-hidden">
          {/* Search Input */}
          <div className="flex items-center gap-3 px-4 py-3 border-b border-[rgb(var(--border-subtle))]">
            <Search className="w-4 h-4 text-[rgb(var(--text-muted))] shrink-0" />
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={handleInputKeyDown}
              placeholder="Type a command or search..."
              className="flex-1 bg-transparent text-sm text-[rgb(var(--text-primary))] placeholder:text-[rgb(var(--text-muted))] outline-none"
              data-search-input
            />
            <kbd className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-[rgb(var(--bg-surface-hover))] border border-[rgb(var(--border-subtle))] text-[rgb(var(--text-muted))]">
              ESC
            </kbd>
          </div>

          {/* Results */}
          <div ref={listRef} className="max-h-[400px] overflow-y-auto py-2">
            {filtered.length === 0 ? (
              <div className="px-4 py-8 text-center text-sm text-[rgb(var(--text-muted))]">
                No commands found for &ldquo;{query}&rdquo;
              </div>
            ) : (
              Object.entries(grouped).map(([category, categoryItems]) => (
                <div key={category}>
                  <div className="px-4 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-[rgb(var(--text-muted))]">
                    {categoryLabels[category] ?? category}
                  </div>
                  {categoryItems.map((item) => {
                    const currentIndex = flatIndex++;
                    const isSelected = currentIndex === selectedIndex;
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.id}
                        data-index={currentIndex}
                        onClick={() => { item.action(); closePalette(); }}
                        onMouseEnter={() => setSelectedIndex(currentIndex)}
                        className={cn(
                          "flex items-center gap-3 w-full px-4 py-2.5 text-left transition-colors",
                          isSelected
                            ? "bg-blue-500/10 text-blue-400"
                            : "text-[rgb(var(--text-secondary))] hover:bg-[rgb(var(--bg-surface-hover))]"
                        )}
                      >
                        <Icon className={cn("w-4 h-4 shrink-0", isSelected ? "text-blue-400" : "text-[rgb(var(--text-muted))]")} />
                        <div className="flex-1 min-w-0">
                          <div className="text-sm font-medium truncate">{item.label}</div>
                          {item.description && (
                            <div className="text-xs text-[rgb(var(--text-muted))] truncate">{item.description}</div>
                          )}
                        </div>
                        {isSelected && <ArrowRight className="w-3.5 h-3.5 text-blue-400 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </div>

          {/* Footer */}
          <div className="flex items-center justify-between px-4 py-2 border-t border-[rgb(var(--border-subtle))] text-[10px] text-[rgb(var(--text-muted))]">
            <div className="flex items-center gap-3">
              <span className="flex items-center gap-1">
                <kbd className="px-1 py-0.5 rounded bg-[rgb(var(--bg-surface-hover))] border border-[rgb(var(--border-subtle))] font-mono">↑↓</kbd>
                navigate
              </span>
              <span className="flex items-center gap-1">
                <kbd className="px-1 py-0.5 rounded bg-[rgb(var(--bg-surface-hover))] border border-[rgb(var(--border-subtle))] font-mono">↵</kbd>
                select
              </span>
              <span className="flex items-center gap-1">
                <kbd className="px-1 py-0.5 rounded bg-[rgb(var(--bg-surface-hover))] border border-[rgb(var(--border-subtle))] font-mono">esc</kbd>
                close
              </span>
            </div>
            <span>{filtered.length} commands</span>
          </div>
        </div>
      </motion.div>
    </AnimatePresence>
  );
}
