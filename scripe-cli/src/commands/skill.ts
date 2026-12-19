/**
 * SCRIPE CLI — Skill & Capability Discovery Engine
 *
 * Implements:
 *   scripe skill find <query> [--json] [--limit <N>]
 *   scripe skill list [--domain <name>] [--json]
 *
 * Deterministic discovery across:
 *   - SCRIPE Skills (.agents/skills/)
 *   - CLI Commands (scripe_cli_manifest.json)
 *   - Scoped Domain Rules (.agents/rules/)
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import chalk from "chalk";
import { findProjectRoot } from "../config/scripe-config.js";
import * as print from "../utils/printer.js";

export interface SkillEntry {
  id: string;
  name: string;
  domain: string;
  description: string;
  path: string;
  triggers: string[];
  keyCommands: string[];
}

export interface RuleEntry {
  id: string;
  name: string;
  scope: string;
  description: string;
  trigger: string;
  path: string;
}

export interface CliOptionInfo {
  flags: string;
  description: string;
}

export interface CliMatch {
  name: string;
  fullName: string;
  description: string;
  syntax?: string;
  safetyTier: string;
  implementationStatus?: string;
  options?: CliOptionInfo[];
  score: number;
}

export interface SkillFindResult {
  query: string;
  recommendedSkills: Array<SkillEntry & { score: number; relevance: string }>;
  matchingCommands: CliMatch[];
  applicableRules: Array<RuleEntry & { score: number }>;
}

// Built-in registry of SCRIPE skills across the 6 architectural domains
export const SCRIPE_SKILLS_CATALOG: SkillEntry[] = [
  // Domain 1: Core Orchestration & Discovery
  {
    id: "scripe-hub",
    name: "SCRIPE Universal Hub & Intent Router",
    domain: "Core Orchestration & Discovery",
    description: "Universal entry point and lifecycle orchestrator. Analyzes user requests, classifies intents, and enforces CLI-First architecture.",
    path: ".agents/skills/scripe-hub/SKILL.md",
    triggers: ["always_on", "entry_point", "orchestration", "routing"],
    keyCommands: ["scripe list modules", "scripe list features", "scripe check"],
  },
  {
    id: "scripe-find-skills",
    name: "SCRIPE Skill & Capability Finder",
    domain: "Core Orchestration & Discovery",
    description: "Contextual search and capability routing engine. Maps complex requirements to exact SCRIPE skills, commands, rules, and parameters.",
    path: ".agents/skills/scripe-find-skills/SKILL.md",
    triggers: ["unknown_tool", "capability_search", "skill_discovery", "find_command"],
    keyCommands: ["scripe skill find", "scripe skill list"],
  },
  {
    id: "scripe-orchestrator",
    name: "SCRIPE Multi-Agent Orchestrator",
    domain: "Core Orchestration & Discovery",
    description: "Phased multi-agent pipeline for focused features: Blueprint -> Backend -> Frontend -> Mobile -> Verification.",
    path: ".agents/skills/scripe-orchestrator/SKILL.md",
    triggers: ["large_feature", "multi_agent", "phased_pipeline", "end_to_end"],
    keyCommands: ["scripe new-feature", "scripe arch-check"],
  },
  {
    id: "scripe-swarm",
    name: "SCRIPE Enterprise Multi-Agent Swarm Organization",
    domain: "Core Orchestration & Discovery",
    description: "Hierarchical, dependency-aware multi-agent engineering organization (11 departments, dynamic 25-40 specialist hive, Gemini-first model allocation, Jira-style execution board, independent review/security/UX/QA gates, and evidence-based DoD).",
    path: ".agents/skills/scripe-swarm/SKILL.md",
    triggers: ["swarm", "super_agents", "multi_agent", "hive", "enterprise", "organization", "departments", "parallel_execution", "independent_review"],
    keyCommands: ["scripe arch-check", "scripe check", "scripe test --all"],
  },
  {
    id: "scripe-superpowers",
    name: "SCRIPE Superpowers Activation & Anti-Rationalization Engine",
    domain: "Core Orchestration & Discovery",
    description: "Enforces the 1 percent skill-activation threshold rule, strict execution priority ordering, and anti-rationalization discipline before editing, committing, or updating trackers.",
    path: ".agents/skills/scripe-superpowers/SKILL.md",
    triggers: ["superpowers", "using_superpowers", "skill_discipline", "anti_rationalization", "skill_enforcement"],
    keyCommands: ["scripe skill find", "scripe skill list"],
  },

  // Domain 2: Architecture & Tactical DDD
  {
    id: "scripe-architecture-review",
    name: "SCRIPE Architecture Review & Decision Ledger",
    domain: "Architecture & Tactical DDD",
    description: "C4 container analysis, modular boundary audits, ADR ledger enforcement, and cross-module independence checks.",
    path: ".agents/skills/scripe-architecture-review/SKILL.md",
    triggers: ["architecture_review", "adr", "module_boundary", "c4", "decoupling"],
    keyCommands: ["scripe arch-check", "scripe list modules"],
  },
  {
    id: "scripe-scaffolding",
    name: "SCRIPE Scaffolding Engine",
    domain: "Architecture & Tactical DDD",
    description: "End-to-end full-stack feature and module generator across .NET 10 backend, React + Vite + TanStack Router frontend, and Flutter mobile.",
    path: ".agents/skills/scripe-scaffolding/SKILL.md",
    triggers: ["new_module", "new_feature", "scaffolding", "evolve_entity", "crud", "property", "entity"],
    keyCommands: ["scripe new-module", "scripe new-feature", "scripe evolve-entity"],
  },
  {
    id: "scripe-codegen",
    name: "SCRIPE Tactical DDD Codegen",
    domain: "Architecture & Tactical DDD",
    description: "Generates tactical DDD primitives: domain events, AstraFlow CQRS handlers, compile-time mappers, Ardalis specs, FluentValidators, DTOs, and state machines.",
    path: ".agents/skills/scripe-codegen/SKILL.md",
    triggers: ["cqrs", "astraflow", "command", "query", "domain_event", "specification", "validator", "dto", "state_machine", "mapper", "mapping"],
    keyCommands: ["scripe new-cqrs", "scripe new-event", "scripe new-spec", "scripe new-validator", "scripe new-mapper"],
  },
  {
    id: "scripe-contracts-integration",
    name: "SCRIPE Cross-Module Contracts & Outbox Integration",
    domain: "Architecture & Tactical DDD",
    description: "Inter-module synchronous contract interfaces, transactional Outbox/Inbox asynchronous events, and physical decoupling enforcement.",
    path: ".agents/skills/scripe-contracts-integration/SKILL.md",
    triggers: ["cross_module", "inter_module", "contract", "outbox_integration", "outbox", "inbox", "domain_events"],
    keyCommands: ["scripe new-contract", "scripe db outbox status", "scripe db outbox replay"],
  },
  {
    id: "scripe-egm-contracts",
    name: "SCRIPE Living Module Contracts & Drift Guard",
    domain: "Architecture & Tactical DDD",
    description: "Maintains code-grounded EGM.md contracts across backend modules, frontend sub-modules, and CLI tools with drift detection and 15-directory safety gates.",
    path: ".agents/skills/scripe-egm-contracts/SKILL.md",
    triggers: ["egm", "egm_bootstrap", "egm_contracts", "drift_report", "living_contracts", "peanuts_hay"],
    keyCommands: ["scripe arch-check", "scripe docs validate"],
  },

  // Domain 3: Backend & Database Operations
  {
    id: "scripe-backend",
    name: "SCRIPE .NET 10 Clean Architecture",
    domain: "Backend & Database Operations",
    description: "Implements .NET 10 modular monolith business logic, AstraFlow CQRS handlers, Result<T> pattern, and multi-DB EF Core persistence.",
    path: ".agents/skills/scripe-backend/SKILL.md",
    triggers: ["dotnet", "backend", "csharp", "astraflow", "efcore", "result_pattern", "handler"],
    keyCommands: ["scripe build backend", "scripe test backend"],
  },
  {
    id: "scripe-database",
    name: "SCRIPE Multi-DB Migrations & Seeders",
    domain: "Backend & Database Operations",
    description: "Multi-database migration lifecycle across SQL Server, Oracle, and PostgreSQL. Schema isolation, idempotent updates, and seeders.",
    path: ".agents/skills/scripe-database/SKILL.md",
    triggers: ["database", "migration", "migrations", "ef_migration", "seeder", "schema", "sqlserver", "postgresql", "oracle"],
    keyCommands: ["scripe db add-migration", "scripe db update", "scripe db status", "scripe db seed"],
  },
  {
    id: "scripe-security-crypto",
    name: "SCRIPE PBAC & Cryptographic Lifecycle",
    domain: "Backend & Database Operations",
    description: "5-layer defense, PBAC permissions, tenant isolation filters, AES-GCM envelope encryption, key rotation, and HMAC verification.",
    path: ".agents/skills/scripe-security-crypto/SKILL.md",
    triggers: ["security", "pbac", "crypto", "encryption", "tenant_isolation", "key_rotation", "permissions"],
    keyCommands: ["scripe crypto status", "scripe crypto rotate", "scripe crypto verify", "scripe list permissions"],
  },
  {
    id: "scripe-devops-infra",
    name: "SCRIPE DevOps, Docker & Environment Infrastructure",
    domain: "Backend & Database Operations",
    description: "Manages Docker Compose services, environment configurations, 256-bit secrets, vetted packages, and health probes.",
    path: ".agents/skills/scripe-devops-infra/SKILL.md",
    triggers: ["docker", "docker_compose", "devops", "infra", "secrets_generate", "health_probe", "release"],
    keyCommands: ["scripe docker up", "scripe env validate", "scripe secrets generate", "scripe health"],
  },

  // Domain 4: Frontend & Mobile Clients
  {
    id: "scripe-frontend",
    name: "SCRIPE React + Vite + TanStack Router MVVM & Design System",
    domain: "Frontend & Mobile Clients",
    description: "Strict sub-module MVVM presentation, 100% @core/ui/* library mandate, Nexus design tokens, flat card anatomy, and React 19 safety.",
    path: ".agents/skills/scripe-frontend/SKILL.md",
    triggers: ["frontend", "vite", "tanstack", "react", "mvvm", "viewmodel", "ui", "tailwind", "nexus", "component", "hook", "workflow"],
    keyCommands: ["scripe new-component", "scripe new-hook", "scripe build frontend"],
  },
  {
    id: "scripe-mobile-flutter",
    name: "SCRIPE Coach App (Flutter Mobile)",
    domain: "Frontend & Mobile Clients",
    description: "Flutter mobile client engineering: pitch-side coaching, offline-first SQLite sync, conflict recovery, and 2D tactical pitch board.",
    path: ".agents/skills/scripe-mobile-flutter/SKILL.md",
    triggers: ["flutter", "mobile", "coach_app", "dart", "offline_sync", "pitch", "screen"],
    keyCommands: ["scripe build mobile", "scripe new-screen", "scripe check"],
  },
  {
    id: "scripe-docs",
    name: "SCRIPE Documentation Portal Synchronization",
    domain: "Frontend & Mobile Clients",
    description: "Synchronizes TypeScript models, API contracts, and architecture guides to the decoupled documentation portal (:3002).",
    path: ".agents/skills/scripe-docs/SKILL.md",
    triggers: ["docs", "documentation", "api_docs", "portal", "docs_sync"],
    keyCommands: ["scripe docs sync", "scripe docs validate", "scripe build docs"],
  },

  // Domain 5: Quality, Reliability & Observability
  {
    id: "scripe-quality",
    name: "SCRIPE Quality Gates & Architectural Enforcement",
    domain: "Quality, Reliability & Observability",
    description: "Monorepo quality checks: Clean Architecture boundary and declaration syntax rules (arch-check), linting, formatting, package auditing, and Storybook.",
    path: ".agents/skills/scripe-quality/SKILL.md",
    triggers: ["quality", "lint", "format", "arch_check", "clean_architecture", "violation", "boundary", "audit"],
    keyCommands: ["scripe arch-check", "scripe check", "scripe lint", "scripe format"],
  },
  {
    id: "scripe-verification-loop",
    name: "SCRIPE Ironclad 5-Stage Verification Gate",
    domain: "Quality, Reliability & Observability",
    description: "Mandatory 5-stage verification gate: Backend build -> Frontend build -> arch-check -> Unit/E2E tests -> universal check.",
    path: ".agents/skills/scripe-verification-loop/SKILL.md",
    triggers: ["verification", "gate", "pre_merge", "test_all", "5_stage"],
    keyCommands: ["scripe check --quick", "scripe test --all"],
  },
  {
    id: "scripe-security-audit",
    name: "SCRIPE Security & Multi-Tenancy Audit",
    domain: "Quality, Reliability & Observability",
    description: "Audits tenant isolation query filters, field-level security (FLS), PBAC permission coverage, and cryptographic integrity.",
    path: ".agents/skills/scripe-security-audit/SKILL.md",
    triggers: ["security_audit", "tenant_leakage", "tenant_isolation", "query_filter", "fls", "pbac", "penetration_test"],
    keyCommands: ["scripe crypto verify", "scripe list permissions", "scripe audit"],
  },
  {
    id: "scripe-observability-performance",
    name: "SCRIPE Performance & Observability",
    domain: "Quality, Reliability & Observability",
    description: "Zero-allocation read queries (AsNoTracking), Redis cache partition tuning, OpenTelemetry metrics, and slow query profiling.",
    path: ".agents/skills/scripe-observability-performance/SKILL.md",
    triggers: ["performance", "caching", "redis", "observability", "metrics", "asnotracking"],
    keyCommands: ["scripe cache stats", "scripe cache clear", "scripe logs"],
  },
  {
    id: "scripe-root-cause",
    name: "SCRIPE Root-Cause Debugging & Sibling Sweep",
    domain: "Quality, Reliability & Observability",
    description: "Cross-layer full-stack debugging: reproduce first, trace across layers, prove root cause, sweep sibling modules/providers, add regression tests, and micro-commit.",
    path: ".agents/skills/scripe-root-cause/SKILL.md",
    triggers: ["root_cause", "debugging", "debug", "sibling_sweep", "reproduce", "regression_bug", "incident_debug"],
    keyCommands: ["scripe test --all", "scripe logs", "scripe arch-check"],
  },
  {
    id: "scripe-uat-evidence",
    name: "SCRIPE UAT Readiness & Evidence Pack Builder",
    domain: "Quality, Reliability & Observability",
    description: "Executable 11-point UAT verification: permissions/features/quotas/menus/seeders, real unmocked Playwright browser captures, Evidence Pack ZIPs, and zero-secret Founder Handoff.",
    path: ".agents/skills/scripe-uat-evidence/SKILL.md",
    triggers: ["uat", "evidence_pack", "founder_handoff", "browser_uat", "screenshots", "delivery_report", "seeding_readiness"],
    keyCommands: ["scripe db seed --verify-idempotent --dev", "scripe check --quick"],
  },

  // Domain 6: Continuous Evolution & Evaluation
  {
    id: "scripe-evals",
    name: "SCRIPE Agent Evaluation Framework",
    domain: "Continuous Evolution & Evaluation",
    description: "Automated regression testing for AI agents: evaluates tool discovery, parameter precision, buildability, and token efficiency.",
    path: ".agents/skills/scripe-evals/SKILL.md",
    triggers: ["agent_eval", "eval_agent", "benchmark", "regression_testing", "token_efficiency"],
    keyCommands: ["scripe eval-agent", "scripe test", "scripe doctor"],
  },

  // Domain 7: Delivery, Governance & Tracker Sync
  {
    id: "scripe-git-pr",
    name: "SCRIPE Git Branching, Micro-Commits & Gold-Standard PR",
    domain: "Delivery, Governance & Tracker Sync",
    description: "Domain+issue branch naming, commit-as-you-go compiling micro-slices, 12-part gold-standard PR blueprint, cross-repo merge order, and deterministic PR/branch validators.",
    path: ".agents/skills/scripe-git-pr/SKILL.md",
    triggers: ["pull_request", "pr", "git", "branch", "branching", "commit", "micro_commit", "commits", "sliced_commits", "merge_order", "rollback", "pr_description"],
    keyCommands: ["scripe pr", "scripe check --changed"],
  },
  {
    id: "scripe-issue-sync",
    name: "SCRIPE Discovery-First Issue Tracker Lifecycle Sync",
    domain: "Delivery, Governance & Tracker Sync",
    description: "Discovers live Jira/Linear/GitHub workflows, syncs Parent + Sub-task states in real time, links PR/branch/commit artifacts, and enforces a strict hard stop at Code Review before Done.",
    path: ".agents/skills/scripe-issue-sync/SKILL.md",
    triggers: ["jira", "linear", "issue_tracker", "subtask", "sub_task", "twg", "board", "sprint", "transition", "code_review_status", "tracker_sync"],
    keyCommands: ["twg jira workitem transitions query", "twg jira workitem link pr"],
  },
  {
    id: "scripe-coderabbit-triage",
    name: "SCRIPE Multi-Round CodeRabbit, CodeQL & CI Triage",
    domain: "Delivery, Governance & Tracker Sync",
    description: "Audits PR review threads, verifies bot findings in source code before editing, micro-commits fixes with regression tests, replies to 100 percent of threads, and discloses CI truthfully.",
    path: ".agents/skills/scripe-coderabbit-triage/SKILL.md",
    triggers: ["coderabbit", "pr_review", "review_threads", "ci_triage", "codeql", "inline_comments", "review_comments"],
    keyCommands: ["gh pr checks", "gh api graphql"],
  },
];

// Complete 19-Rule Scoped Rules Registry (matching .agents/rules/*.md)
export const SCRIPE_RULES_CATALOG: RuleEntry[] = [
  {
    id: "cli-tools",
    name: "CLI Tools & Safety Reference",
    scope: "Universal",
    description: "176-command reference, safety tiers, and property DSL syntax.",
    trigger: "always_on",
    path: ".agents/rules/cli-tools.md",
  },
  {
    id: "cli-feedback-and-evolution",
    name: "CLI Feedback & Evolution Protocol",
    scope: "Universal",
    description: "Mandatory incident reporting schema for CLI defects and parameter evolution.",
    trigger: "always_on",
    path: ".agents/rules/cli-feedback-and-evolution.md",
  },
  {
    id: "api-conventions",
    name: "API Conventions & Result<T> Contract",
    scope: "REST API / Controllers",
    description: "Result<T> pattern, endpoint structure, pagination, rate limiting, and CORS.",
    trigger: "model_decision",
    path: ".agents/rules/api-conventions.md",
  },
  {
    id: "backend-architecture",
    name: "Backend Clean Architecture & CQRS",
    scope: "SCRIPE-Backend/**",
    description: "3-project module boundary, AstraFlow handlers, Result<T>, UTC timestamps, schema isolation.",
    trigger: "glob: SCRIPE-Backend/**",
    path: ".agents/rules/backend-architecture.md",
  },
  {
    id: "domain-modeling-and-performance",
    name: "Domain Modeling & Query Optimization",
    scope: "Domain / Database",
    description: "AuditableEntity inheritance, specifications, domain events, UTC discipline, AsNoTracking.",
    trigger: "model_decision",
    path: ".agents/rules/domain-modeling-and-performance.md",
  },
  {
    id: "frontend-architecture",
    name: "Frontend Sub-Module Architecture",
    scope: "SCRIPE-Frontend/**",
    description: "Sub-module directory isolation, centralized di.ts, and strict MVVM data flow.",
    trigger: "glob: SCRIPE-Frontend/**",
    path: ".agents/rules/frontend-architecture.md",
  },
  {
    id: "frontend-patterns",
    name: "Frontend State, CRUD & React 19 Patterns",
    scope: "SCRIPE-Frontend/**",
    description: "Zustand, TanStack Query, useCrudViewModel, React 19 compiler discipline, and bilingual locales.",
    trigger: "glob: SCRIPE-Frontend/**",
    path: ".agents/rules/frontend-patterns.md",
  },
  {
    id: "ui-components",
    name: "Design System & UI Components Mandate",
    scope: "SCRIPE-Frontend/**, SCRIPE-Docs-Portal/**",
    description: "100% @core/ui/* library mandate, flat card anatomy, Nexus token palette.",
    trigger: "glob: SCRIPE-Frontend/**, SCRIPE-Docs-Portal/**",
    path: ".agents/rules/ui-components.md",
  },
  {
    id: "security-and-infrastructure",
    name: "Security, PBAC & Multi-Tenancy",
    scope: "Security / Multi-Tenancy",
    description: "5-layer defense, PBAC authorization, tenant data isolation, AES-GCM encryption, audit logging.",
    trigger: "model_decision",
    path: ".agents/rules/security-and-infrastructure.md",
  },
  {
    id: "deployment-and-environment",
    name: "Multi-DB Persistence & Deployment",
    scope: "Database / Docker / Environments",
    description: "Multi-DB persistence across SQL Server, Oracle, and PostgreSQL, Docker Compose, and environment secrets.",
    trigger: "model_decision",
    path: ".agents/rules/deployment-and-environment.md",
  },
  {
    id: "shared-foundations-generation",
    name: "Shared Foundations & Capability Classification",
    scope: "Scaffolding / Codegen",
    description: "Framework for capability classification (Automatic, Opt-in, Module-owned) and scaffolding decisions.",
    trigger: "model_decision",
    path: ".agents/rules/shared-foundations-generation.md",
  },
  {
    id: "code-documentation",
    name: "Code Documentation & Portal Sync Standards",
    scope: "Documentation / XML / TSDoc",
    description: "Mandatory XML comments for .NET, TSDoc for TypeScript, and SCRIPE-Docs-Portal syncing.",
    trigger: "model_decision",
    path: ".agents/rules/code-documentation.md",
  },
  {
    id: "archify-docs-portal-ssot",
    name: "Archify Proactive Explainer & Docs Portal SSOT",
    scope: "Universal / Architecture Explanations",
    description: "Proactively compiles validated Archify explainers and native diagrams into SCRIPE-Docs-Portal (/archify).",
    trigger: "always_on",
    path: ".agents/rules/archify-docs-portal-ssot.md",
  },
  {
    id: "crm-workflow-and-canvas-standards",
    name: "CRM Workflow Engine & Managed Canvas Standards",
    scope: "CRM / GenericCrudView / ReactFlow",
    description: "Managed graph canvas standards, Universal Workflow Engine precedence, and unified GenericCrudView mandate.",
    trigger: "glob: SCRIPE-Frontend/src/modules/crm/**",
    path: ".agents/rules/crm-workflow-and-canvas-standards.md",
  },
  {
    id: "git-branching-and-pr-workflow",
    name: "Git Branching, Micro-Commits & Gold-Standard PR Governance",
    scope: "Universal / Git & Pull Requests",
    description: "Hard rule mandating scripe-git-pr and scripe-coderabbit-triage for domain+issue branches, commit-as-you-go slices, and 12-part PRs.",
    trigger: "always_on",
    path: ".agents/rules/git-branching-and-pr-workflow.md",
  },
  {
    id: "issue-tracker-lifecycle-sync",
    name: "Issue-Tracker Lifecycle Sync (Jira / Linear / GitHub)",
    scope: "Universal / Jira, Linear & GitHub Issues",
    description: "Hard rule mandating scripe-issue-sync for discovery-first board sync, parent+subtask parity, PR linking, and hard stop before Done.",
    trigger: "always_on",
    path: ".agents/rules/issue-tracker-lifecycle-sync.md",
  },
  {
    id: "naming-conventions",
    name: "Domain-First Naming Governance",
    scope: "Universal / Files, Symbols & Tests",
    description: "Prohibits ephemeral Wave/Phase/Sprint/Task/Milestone names across files, symbols, branches, and tests.",
    trigger: "always_on",
    path: ".agents/rules/naming-conventions.md",
  },
  {
    id: "scripe-superpowers-enforcement",
    name: "SCRIPE Superpowers Skill-Activation Enforcement",
    scope: "Universal / Agent Discipline",
    description: "Hard rule mandating scripe-superpowers 1 percent skill-activation discipline, priority ordering, and anti-rationalization.",
    trigger: "always_on",
    path: ".agents/rules/scripe-superpowers-enforcement.md",
  },
  {
    id: "uat-readiness-and-seeding",
    name: "Permanent UAT Readiness & Seeding Protocol",
    scope: "Universal / Vertical Slice Delivery",
    description: "Mandatory seeding verification, real unmocked browser UAT, 11-point Definition of Done, and Evidence Pack generation.",
    trigger: "always_on",
    path: ".agents/rules/uat-readiness-and-seeding.md",
  },
];

const STOPWORDS = new Set([
  "a", "an", "the", "to", "in", "on", "at", "of", "for", "with", "by", "from",
  "into", "across", "between", "and", "or", "is", "are", "be", "as", "it", "its",
  "i", "we", "our", "you", "your", "this", "that", "these", "those", "using",
  "existing", "prepare", "need", "want", "should", "must", "how", "what", "when",
  "where", "can", "all", "any", "both",
]);

const GENERIC_ACTION_VERBS = new Set([
  "new", "add", "create", "generate", "implement", "build", "make", "run",
  "update", "get", "set", "use", "work", "support",
]);

const MORPHOLOGICAL_STEM_MAP: Record<string, string> = {
  migrations: "migration",
  entities: "entity",
  properties: "property",
  fields: "field",
  columns: "column",
  contracts: "contract",
  validators: "validator",
  validations: "validation",
  queries: "query",
  commands: "command",
  permissions: "permission",
  tenants: "tenant",
  hooks: "hook",
  components: "component",
  views: "view",
  screens: "screen",
  tests: "test",
  endpoints: "endpoint",
  controllers: "controller",
  models: "model",
  schemas: "schema",
  violations: "violation",
  boundaries: "boundary",
  events: "event",
  handlers: "handler",
  specifications: "specification",
  specs: "spec",
  stores: "store",
  keys: "key",
  backups: "backup",
  seeders: "seeder",
  locales: "locale",
  translations: "translation",
  rules: "rule",
  skills: "skill",
  modules: "module",
  features: "feature",
  workflows: "workflow",
  filters: "filter",
  policies: "policy",
  jobs: "job",
};

export function normalizeSearchToken(token: string): string {
  const cleaned = token.toLowerCase().trim();
  if (MORPHOLOGICAL_STEM_MAP[cleaned]) {
    return MORPHOLOGICAL_STEM_MAP[cleaned];
  }
  if (cleaned.length > 5 && cleaned.endsWith("ies")) {
    return `${cleaned.slice(0, -3)}y`;
  }
  if (cleaned.length > 4 && cleaned.endsWith("s") && !cleaned.endsWith("ss") && !cleaned.endsWith("us") && !cleaned.endsWith("is")) {
    const singular = cleaned.slice(0, -1);
    if (MORPHOLOGICAL_STEM_MAP[cleaned]) return MORPHOLOGICAL_STEM_MAP[cleaned];
    if (["migration", "entity", "property", "contract", "validator", "command", "permission", "tenant", "hook", "component", "view", "screen", "endpoint", "model", "schema", "violation", "event", "handler", "module", "feature", "job"].includes(singular)) {
      return singular;
    }
  }
  return cleaned;
}

function tokenizeText(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[\s,._\-/:()[\]"'+|]+/)
    .filter(Boolean)
    .map(normalizeSearchToken);
}

function hasTokenMatch(tokens: string[], term: string): boolean {
  const normTerm = normalizeSearchToken(term);
  for (const tok of tokens) {
    if (tok === normTerm) return true;
    if (normTerm.length >= 4 && (tok.startsWith(normTerm) || normTerm.startsWith(tok)) && tok.length >= 4) {
      return true;
    }
  }
  return false;
}

// Keyword synonym expansion table
const SYNONYM_MAP: Record<string, string[]> = {
  auth: ["security", "pbac", "jwt", "crypto", "permission"],
  pbac: ["permission", "security", "role", "fls"],
  permission: ["pbac", "security", "permissions"],
  tenant: ["tenant_isolation", "security", "query_filter", "fls"],
  db: ["database", "migration", "seeder", "efcore", "schema", "postgres", "sqlserver", "oracle"],
  migration: ["database", "db", "add-migration", "schema", "efcore"],
  property: ["evolve-entity", "evolve", "entity", "field"],
  field: ["property", "evolve-entity", "entity"],
  evolve: ["evolve-entity", "property", "migration"],
  astraflow: ["cqrs", "new-cqrs", "command", "query", "handler", "codegen"],
  cqrs: ["new-cqrs", "astraflow", "command", "query", "handler", "codegen"],
  command: ["cqrs", "new-cqrs", "astraflow", "handler"],
  query: ["cqrs", "new-cqrs", "astraflow", "handler"],
  validator: ["new-validator", "fluentvalidation", "codegen"],
  validation: ["validator", "new-validator", "codegen"],
  mobile: ["flutter", "dart", "screen", "new-screen", "coach", "offline"],
  flutter: ["mobile", "coach", "dart", "screen", "new-screen", "widget"],
  ui: ["frontend", "component", "new-component", "vite", "tanstack", "react", "view", "hook", "tailwind", "nexus"],
  frontend: ["vite", "tanstack", "react", "mvvm", "component", "new-component", "new-hook", "new-feature", "ui"],
  workflow: ["feature", "new-feature", "mvvm", "component", "hook"],
  api: ["controller", "endpoint", "cqrs", "handler", "request", "dto"],
  test: ["quality", "check", "arch-check", "vitest", "unit"],
  violation: ["arch-check", "quality", "boundary", "clean_architecture"],
  boundary: ["arch-check", "quality", "module_boundary", "architecture_review"],
  cache: ["redis", "performance", "observability"],
  outbox: ["event", "inbox", "integration", "contract", "new-contract", "replay"],
  contract: ["new-contract", "cross_module", "inter_module", "outbox"],
  docs: ["documentation", "portal", "docs-sync"],
  swarm: ["hive", "multi_agent", "super_agents", "enterprise", "organization", "departments"],
  hive: ["swarm", "multi_agent", "organization"],
  super: ["swarm", "multi_agent", "hive"],
  enterprise: ["swarm", "organization", "multi_agent"],
  organization: ["swarm", "departments", "hive"],
  multi: ["multi_agent", "swarm"],
};

interface IntentBoostRule {
  matches: (q: string, tokenSet: Set<string>) => boolean;
  skillBoosts: Record<string, number>;
  commandBoosts: Record<string, number>;
  ruleBoosts?: Record<string, number>;
}

const INTENT_BOOST_RULES: IntentBoostRule[] = [
  // 1. Evolve existing entity / add property + migration
  {
    matches: (q, t) =>
      (t.has("evolve") ||
        ((t.has("property") || t.has("field") || t.has("column")) &&
          (t.has("entity") || q.includes("existing entity") || q.includes("existing model")))),
    skillBoosts: {
      "scripe-scaffolding": 250,
      "scripe-database": 40,
      "scripe-backend": 55,
    },
    commandBoosts: {
      "scripe evolve-entity": 170,
      "scripe db add-migration": 115,
    },
    ruleBoosts: {
      "backend-architecture": 50,
      "domain-modeling-and-performance": 45,
    },
  },
  // 2. AstraFlow / CQRS command or query generation
  {
    matches: (q, t) =>
      t.has("cqrs") ||
      t.has("astraflow") ||
      ((t.has("command") || t.has("query")) &&
        (t.has("handler") || t.has("validation") || t.has("validator") || t.has("approve") || t.has("booking") || q.includes("return"))),
    skillBoosts: {
      "scripe-codegen": 140,
      "scripe-backend": 85,
    },
    commandBoosts: {
      "scripe new-cqrs": 165,
      "scripe new-validator": 90,
    },
    ruleBoosts: {
      "backend-architecture": 60,
      "api-conventions": 45,
    },
  },
  // 3. AstraFlow compile-time mapper generation
  {
    matches: (q, t) => t.has("mapper") || t.has("mapping") || q.includes("new-mapper"),
    skillBoosts: {
      "scripe-codegen": 180,
      "scripe-backend": 60,
    },
    commandBoosts: {
      "scripe new-mapper": 200,
    },
    ruleBoosts: {
      "backend-architecture": 50,
    },
  },
  // 4. Clean Architecture boundary verification / arch-check
  {
    matches: (q, t) =>
      q.includes("clean architecture") ||
      q.includes("arch-check") ||
      (t.has("boundary") && (t.has("violation") || t.has("check") || t.has("verify") || t.has("validate") || t.has("module"))) ||
      (t.has("architecture") && (t.has("violation") || t.has("boundary") || t.has("enforce") || t.has("rule"))),
    skillBoosts: {
      "scripe-quality": 225,
      "scripe-architecture-review": 105,
      "scripe-verification-loop": 80,
    },
    commandBoosts: {
      "scripe arch-check": 185,
      "scripe check": 100,
    },
    ruleBoosts: {
      "backend-architecture": 55,
      "frontend-architecture": 50,
    },
  },
  // 4. Documentation Portal sync / validation (:3002)
  {
    matches: (q, t) =>
      (t.has("docs") || t.has("documentation") || t.has("portal")) &&
      (t.has("sync") || t.has("synchronize") || t.has("validate") || t.has("model") || t.has("portal") || q.includes("3002")),
    skillBoosts: {
      "scripe-docs": 150,
    },
    commandBoosts: {
      "scripe docs sync": 160,
      "scripe docs validate": 115,
      "scripe build docs": 90,
    },
    ruleBoosts: {
      "code-documentation": 70,
    },
  },
  // 5. Frontend MVVM / UI / Nexus / Sub-module workflow
  {
    matches: (q, t) =>
      t.has("frontend") ||
      t.has("mvvm") ||
      t.has("viewmodel") ||
      t.has("nexus") ||
      q.includes("@core/ui") ||
      ((t.has("vite") || t.has("tanstack")) && (t.has("component") || t.has("hook") || t.has("view") || t.has("workflow"))),
    skillBoosts: {
      "scripe-frontend": 140,
      "scripe-scaffolding": 85,
    },
    commandBoosts: {
      "scripe new-feature": 165,
      "scripe new-component": 145,
      "scripe new-hook": 140,
      "scripe build frontend": 35,
    },
    ruleBoosts: {
      "frontend-architecture": 65,
      "frontend-patterns": 60,
      "ui-components": 60,
    },
  },
  // 6. Full-stack CRUD feature scaffolding
  {
    matches: (q, t) =>
      !t.has("evolve") &&
      !q.includes("existing entity") &&
      !t.has("frontend") &&
      ((t.has("crud") && (t.has("feature") || t.has("entity") || t.has("scaffold") || t.has("module"))) ||
        q.includes("new-feature") ||
        q.includes("new feature") ||
        (t.has("feature") && (t.has("module") || t.has("add") || t.has("create") || t.has("new") || t.has("scaffold"))) ||
        (t.has("scaffold") && t.has("feature"))),
    skillBoosts: {
      "scripe-scaffolding": 185,
      "scripe-backend": 75,
      "scripe-frontend": 75,
    },
    commandBoosts: {
      "scripe new-feature": 185,
      "scripe new-module": 85,
    },
    ruleBoosts: {
      "backend-architecture": 55,
      "frontend-architecture": 50,
      "shared-foundations-generation": 45,
    },
  },
  // 7. New Module scaffolding
  {
    matches: (q, t) =>
      q.includes("new-module") ||
      q.includes("new module") ||
      q.includes("3-project") ||
      (t.has("scaffold") && t.has("module") && !t.has("feature")),
    skillBoosts: {
      "scripe-scaffolding": 135,
      "scripe-architecture-review": 80,
    },
    commandBoosts: {
      "scripe new-module": 155,
    },
  },
  // 8. Database migrations across providers (SQL Server, Oracle, PostgreSQL)
  {
    matches: (q, t) =>
      (t.has("migration") || t.has("sqlserver") || t.has("postgresql") || t.has("oracle") || q.includes("multi-db")) &&
      !t.has("evolve") &&
      !q.includes("existing entity"),
    skillBoosts: {
      "scripe-database": 145,
      "scripe-backend": 70,
    },
    commandBoosts: {
      "scripe db add-migration": 165,
      "scripe db update": 105,
      "scripe db status": 100,
    },
    ruleBoosts: {
      "deployment-and-environment": 65,
    },
  },
  // 9. Cross-Module Contracts & Outbox Integration
  {
    matches: (q, t) =>
      !q.includes("clean architecture") &&
      !t.has("violation") &&
      (q.includes("cross-module") ||
        q.includes("inter-module") ||
        t.has("outbox") ||
        t.has("inbox") ||
        (t.has("contract") && (t.has("module") || t.has("interface") || t.has("synchronous") || t.has("read")))),
    skillBoosts: {
      "scripe-contracts-integration": 150,
      "scripe-codegen": 80,
    },
    commandBoosts: {
      "scripe new-contract": 165,
      "scripe db outbox status": 110,
      "scripe db outbox replay": 95,
    },
  },
  // 10. Flutter / Coach App mobile screen
  {
    matches: (_q, t) =>
      t.has("flutter") || t.has("mobile") || t.has("dart") || (t.has("coach") && t.has("screen")),
    skillBoosts: {
      "scripe-mobile-flutter": 155,
    },
    commandBoosts: {
      "scripe new-screen": 165,
      "scripe build mobile": 110,
    },
  },
  // 11. PBAC Permissions listing & authorization audit
  {
    matches: (q, t) =>
      (t.has("permission") || t.has("pbac")) && !q.includes("tenant"),
    skillBoosts: {
      "scripe-security-crypto": 270,
      "scripe-security-audit": 90,
    },
    commandBoosts: {
      "scripe list permissions": 195,
      "scripe list": 180,
      "scripe permissions audit": 150,
      "scripe crypto status": 95,
    },
    ruleBoosts: {
      "security-and-infrastructure": 75,
    },
  },
  // 12. Tenant Isolation & Provisioned Tenants verification
  {
    matches: (q, t) =>
      (q.includes("tenant") || q.includes("multi-tenant")) && !t.has("cache") && !t.has("redis"),
    skillBoosts: {
      "scripe-security-audit": 175,
      "scripe-security-crypto": 140,
    },
    commandBoosts: {
      "scripe tenant verify": 175,
      "scripe tenant list": 155,
      "scripe list permissions": 135,
    },
    ruleBoosts: {
      "security-and-infrastructure": 75,
    },
  },
  // 13. Redis Cache stats & observability
  {
    matches: (_q, t) =>
      t.has("redis") || t.has("cache"),
    skillBoosts: {
      "scripe-observability-performance": 155,
    },
    commandBoosts: {
      "scripe cache stats": 170,
      "scripe cache clear": 95,
    },
  },
  // 14. Database reset safety check
  {
    matches: (_q, t) =>
      t.has("reset") && (t.has("database") || t.has("db")),
    skillBoosts: {
      "scripe-database": 155,
    },
    commandBoosts: {
      "scripe db reset": 175,
    },
  },
  // 15. Enterprise Multi-Agent Swarm & Super-Agent Hive
  {
    matches: (q, t) =>
      t.has("swarm") ||
      t.has("hive") ||
      q.includes("super multi") ||
      q.includes("multi-agent") ||
      q.includes("multi agent") ||
      q.includes("engineering organization"),
    skillBoosts: {
      "scripe-swarm": 280,
      "scripe-orchestrator": 120,
    },
    commandBoosts: {
      "scripe arch-check": 90,
      "scripe check": 85,
    },
  },
  // 16. Git Branching, Micro-Commits & Gold-Standard Pull Requests
  {
    matches: (q, t) =>
      q.includes("pull request") ||
      q.includes("commit slice") ||
      q.includes("micro commit") ||
      q.includes("micro-commit") ||
      t.has("pr") ||
      t.has("branching") ||
      (t.has("commit") && (t.has("slice") || t.has("slices") || t.has("branch") || t.has("naming"))),
    skillBoosts: {
      "scripe-git-pr": 280,
      "scripe-issue-sync": 70,
    },
    commandBoosts: {
      "scripe pr": 160,
      "scripe check": 75,
    },
    ruleBoosts: {
      "git-branching-and-pr-workflow": 80,
      "naming-conventions": 45,
    },
  },
  // 17. Issue Tracker Lifecycle Sync (Jira / Linear / GitHub)
  {
    matches: (q, t) =>
      t.has("jira") ||
      t.has("linear") ||
      t.has("twg") ||
      t.has("subtask") ||
      q.includes("sub-task") ||
      q.includes("code review") ||
      q.includes("issue tracker"),
    skillBoosts: {
      "scripe-issue-sync": 285,
      "scripe-git-pr": 65,
    },
    commandBoosts: {},
    ruleBoosts: {
      "issue-tracker-lifecycle-sync": 85,
    },
  },
  // 18. CodeRabbit, CodeQL & CI Triage
  {
    matches: (q, t) =>
      t.has("coderabbit") ||
      t.has("codeql") ||
      q.includes("review thread") ||
      q.includes("inline comment") ||
      q.includes("ci triage"),
    skillBoosts: {
      "scripe-coderabbit-triage": 285,
      "scripe-git-pr": 75,
    },
    commandBoosts: {},
    ruleBoosts: {
      "git-branching-and-pr-workflow": 60,
    },
  },
  // 19. UAT Readiness & Evidence Pack
  {
    matches: (q, t) =>
      t.has("uat") ||
      q.includes("evidence pack") ||
      q.includes("founder handoff") ||
      q.includes("delivery report") ||
      (t.has("screenshot") || t.has("screenshots")),
    skillBoosts: {
      "scripe-uat-evidence": 280,
      "scripe-verification-loop": 80,
    },
    commandBoosts: {
      "scripe db seed": 110,
      "scripe check": 80,
    },
    ruleBoosts: {
      "uat-readiness-and-seeding": 85,
    },
  },
  // 20. EGM Living Module Contracts & Drift Report
  {
    matches: (q, t) =>
      t.has("egm") ||
      q.includes("drift report") ||
      q.includes("living contract") ||
      q.includes("egm.md"),
    skillBoosts: {
      "scripe-egm-contracts": 280,
      "scripe-architecture-review": 75,
    },
    commandBoosts: {
      "scripe arch-check": 90,
    },
  },
  // 21. Root-Cause Debugging & Sibling Sweep
  {
    matches: (q, t) =>
      q.includes("root cause") ||
      q.includes("root-cause") ||
      q.includes("sibling sweep") ||
      t.has("debugging") ||
      (t.has("debug") && t.has("regression")),
    skillBoosts: {
      "scripe-root-cause": 280,
      "scripe-quality": 60,
    },
    commandBoosts: {
      "scripe test": 100,
      "scripe logs": 95,
    },
  },
  // 22. SCRIPE Superpowers Enforcement
  {
    matches: (q, t) =>
      t.has("superpowers") ||
      q.includes("using superpowers") ||
      q.includes("anti rationalization") ||
      q.includes("anti-rationalization") ||
      q.includes("skill discipline"),
    skillBoosts: {
      "scripe-superpowers": 285,
      "scripe-hub": 80,
    },
    commandBoosts: {
      "scripe skill find": 120,
      "scripe skill list": 100,
    },
    ruleBoosts: {
      "scripe-superpowers-enforcement": 85,
    },
  },
];

let cachedManifestCommands: any[] | null = null;
function loadManifestCommands(): any[] {
  if (cachedManifestCommands) return cachedManifestCommands;
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const candidates: string[] = [
    path.resolve(currentDir, "../docs/scripe_cli_manifest.json"),
    path.resolve(currentDir, "../../docs/scripe_cli_manifest.json"),
    path.resolve(process.cwd(), "docs/scripe_cli_manifest.json"),
    path.resolve(process.cwd(), "SCRIPE-Dev-Tools/scripe-cli/docs/scripe_cli_manifest.json"),
  ];
  try {
    const { rootDir } = findProjectRoot();
    candidates.unshift(
      path.resolve(rootDir, "SCRIPE-Dev-Tools/scripe-cli/docs/scripe_cli_manifest.json"),
      path.resolve(rootDir, ".agents/skills/scripe-scaffolding/references/scripe_cli_manifest.json")
    );
  } catch {
    // Graceful fallback to candidate list
  }

  for (const c of candidates) {
    if (fs.existsSync(c)) {
      try {
        const manifest = JSON.parse(fs.readFileSync(c, "utf-8"));
        if (manifest.commands && manifest.commands.length > 0) {
          cachedManifestCommands = manifest.commands;
          return cachedManifestCommands!;
        }
      } catch {
        // continue
      }
    }
  }
  return [];
}

/**
 * Searches the SCRIPE engineering capability registry.
 */
export function findCapabilities(query: string, limit = 5): SkillFindResult {
  const normalizedQuery = query.toLowerCase().trim();
  const rawTokens = normalizedQuery
    .split(/[\s,._\-/:()[\]"'+|]+/)
    .filter((tok) => tok.length >= 2 && !STOPWORDS.has(tok));

  const normalizedTokens = rawTokens.map(normalizeSearchToken);
  const directTokenSet = new Set<string>([...rawTokens, ...normalizedTokens]);

  // Expand with synonyms (track direct vs synonym terms for weighted scoring)
  const synonymTerms = new Set<string>();
  for (const term of directTokenSet) {
    const syns = SYNONYM_MAP[term];
    if (syns) {
      for (const syn of syns) {
        const normSyn = normalizeSearchToken(syn);
        if (!directTokenSet.has(syn) && !directTokenSet.has(normSyn)) {
          synonymTerms.add(syn);
          synonymTerms.add(normSyn);
        }
      }
    }
  }

  // Evaluate high-precision intent rules
  const skillIntentBoost = new Map<string, number>();
  const cmdIntentBoost = new Map<string, number>();
  const ruleIntentBoost = new Map<string, number>();

  for (const rule of INTENT_BOOST_RULES) {
    if (rule.matches(normalizedQuery, directTokenSet)) {
      for (const [skillId, boost] of Object.entries(rule.skillBoosts)) {
        skillIntentBoost.set(skillId, (skillIntentBoost.get(skillId) || 0) + boost);
      }
      for (const [cmdFullName, boost] of Object.entries(rule.commandBoosts)) {
        cmdIntentBoost.set(cmdFullName, (cmdIntentBoost.get(cmdFullName) || 0) + boost);
      }
      if (rule.ruleBoosts) {
        for (const [ruleId, boost] of Object.entries(rule.ruleBoosts)) {
          ruleIntentBoost.set(ruleId, (ruleIntentBoost.get(ruleId) || 0) + boost);
        }
      }
    }
  }

  // 1. Score Skills
  const scoredSkills = SCRIPE_SKILLS_CATALOG.map((skill) => {
    let score = skillIntentBoost.get(skill.id) || 0;
    const idTokens = tokenizeText(skill.id);
    const nameTokens = tokenizeText(skill.name);
    const triggerTokens = tokenizeText(skill.triggers.join(" "));
    const domainTokens = tokenizeText(skill.domain);
    const descTokens = tokenizeText(skill.description);
    const cmdTokens = tokenizeText(skill.keyCommands.join(" "));

    if (skill.id === normalizedQuery || skill.name.toLowerCase() === normalizedQuery) {
      score += 120;
    }

    const scoreSkillTerm = (term: string, weightMultiplier: number) => {
      if (GENERIC_ACTION_VERBS.has(term)) {
        if (hasTokenMatch(cmdTokens, term)) score += Math.round(4 * weightMultiplier);
        return;
      }
      if (hasTokenMatch(idTokens, term)) score += Math.round(35 * weightMultiplier);
      if (hasTokenMatch(nameTokens, term)) score += Math.round(30 * weightMultiplier);
      if (hasTokenMatch(triggerTokens, term)) score += Math.round(28 * weightMultiplier);
      if (hasTokenMatch(domainTokens, term)) score += Math.round(18 * weightMultiplier);
      if (hasTokenMatch(descTokens, term)) score += Math.round(15 * weightMultiplier);
      if (hasTokenMatch(cmdTokens, term)) score += Math.round(22 * weightMultiplier);
    };

    for (const term of directTokenSet) {
      scoreSkillTerm(term, 1.0);
    }
    for (const term of synonymTerms) {
      scoreSkillTerm(term, 0.55);
    }

    let relevance = "Low";
    if (score >= 60) relevance = "High";
    else if (score >= 25) relevance = "Medium";

    return { ...skill, score, relevance };
  })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);

  // 2. Score CLI Commands from Manifest
  const LIST_SUBTYPES: Array<{ subType: string; token: string }> = [
    { subType: "permissions", token: "permission" },
    { subType: "modules", token: "module" },
    { subType: "features", token: "feature" },
    { subType: "routes", token: "route" },
    { subType: "endpoints", token: "endpoint" },
    { subType: "events", token: "event" },
    { subType: "seeders", token: "seeder" },
    { subType: "middleware", token: "middleware" },
    { subType: "bg-jobs", token: "job" },
  ];

  const leafCommands = loadManifestCommands();
  const matchingCommands: CliMatch[] = leafCommands
    .map((cmd) => {
      let fullName: string = cmd.fullName || `scripe ${cmd.name}`;
      let score = cmdIntentBoost.get(fullName) || 0;

      // Specialize 'scripe list <type>' when query targets a known list resource type
      let specializedListSubType: string | undefined;
      if (fullName === "scripe list") {
        for (const item of LIST_SUBTYPES) {
          const boostKey = `scripe list ${item.subType}`;
          const boosted = cmdIntentBoost.get(boostKey) || 0;
          if (boosted > 0 || (directTokenSet.has("list") && directTokenSet.has(item.token))) {
            specializedListSubType = item.subType;
            fullName = boostKey;
            score = Math.max(score, boosted) + (directTokenSet.has("list") ? 45 : 20);
            break;
          }
        }
      }

      const nameTokens = tokenizeText(cmd.name || "");
      const aliasTokens = tokenizeText(Array.isArray(cmd.aliases) ? cmd.aliases.join(" ") : "");
      const fullTokens = tokenizeText(fullName).filter((t) => t !== "scripe");
      const descTokens = tokenizeText(cmd.description || "");
      const argTokens = tokenizeText(
        Array.isArray(cmd.arguments)
          ? cmd.arguments.map((a: any) => `${a.name || ""} ${a.description || ""}`).join(" ")
          : ""
      );
      const catTokens = tokenizeText(cmd.registrarCategory || "");

      if (cmd.name === normalizedQuery || fullName === normalizedQuery || fullName === `scripe ${normalizedQuery}`) {
        score += 140;
      } else if (normalizedQuery.includes(cmd.name) && cmd.name.length >= 5) {
        score += 75;
      }

      const scoreCmdTerm = (term: string, weightMultiplier: number) => {
        if (GENERIC_ACTION_VERBS.has(term)) {
          if (hasTokenMatch(nameTokens, term)) score += Math.round(4 * weightMultiplier);
          return;
        }
        if (cmd.name === term) score += Math.round(50 * weightMultiplier);
        else if (hasTokenMatch(nameTokens, term) || hasTokenMatch(aliasTokens, term)) {
          score += Math.round(35 * weightMultiplier);
        }
        if (hasTokenMatch(fullTokens, term)) score += Math.round(30 * weightMultiplier);
        if (hasTokenMatch(descTokens, term)) score += Math.round(16 * weightMultiplier);
        if (hasTokenMatch(argTokens, term)) score += Math.round(14 * weightMultiplier);
        if (hasTokenMatch(catTokens, term)) score += Math.round(10 * weightMultiplier);
      };

      for (const term of directTokenSet) {
        scoreCmdTerm(term, 1.0);
      }
      for (const term of synonymTerms) {
        scoreCmdTerm(term, 0.55);
      }

      const argList = specializedListSubType
        ? specializedListSubType === "features"
          ? "<module>"
          : ""
        : Array.isArray(cmd.arguments)
          ? cmd.arguments.map((a: any) => (a.required ? `<${a.name}>` : `[${a.name}]`)).join(" ")
          : "";
      const computedSyntax = cmd.syntax || (argList ? `${fullName} ${argList}` : fullName);

      return {
        name: specializedListSubType ? `list ${specializedListSubType}` : cmd.name,
        fullName,
        description: cmd.description,
        syntax: computedSyntax,
        safetyTier: cmd.safetyTier,
        implementationStatus: cmd.implementationStatus,
        options: Array.isArray(cmd.options)
          ? cmd.options.map((o: any) => ({ flags: o.flags, description: o.description }))
          : undefined,
        score,
      };
    })
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);

  // 3. Score Rules
  const applicableRules = SCRIPE_RULES_CATALOG.map((rule) => {
    let score = ruleIntentBoost.get(rule.id) || 0;
    const idTokens = tokenizeText(rule.id);
    const nameTokens = tokenizeText(rule.name);
    const bodyTokens = tokenizeText(`${rule.scope} ${rule.description} ${rule.trigger}`);

    for (const term of directTokenSet) {
      if (GENERIC_ACTION_VERBS.has(term)) continue;
      if (hasTokenMatch(idTokens, term)) score += 30;
      if (hasTokenMatch(nameTokens, term)) score += 25;
      if (hasTokenMatch(bodyTokens, term)) score += 15;
    }
    for (const term of synonymTerms) {
      if (GENERIC_ACTION_VERBS.has(term)) continue;
      if (hasTokenMatch(idTokens, term)) score += 15;
      if (hasTokenMatch(nameTokens, term)) score += 12;
      if (hasTokenMatch(bodyTokens, term)) score += 8;
    }

    return { ...rule, score };
  })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  return {
    query,
    recommendedSkills: scoredSkills,
    matchingCommands,
    applicableRules,
  };
}

/**
 * Command Handler for `scripe skill find <query>`
 */
export async function skillFindCommand(query: string, opts?: { json?: boolean; limit?: string }): Promise<void> {
  const limit = opts?.limit ? Number.parseInt(opts.limit, 10) : 5;
  const result = findCapabilities(query, limit);

  if (opts?.json) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  print.header(`SCRIPE Capability Search: "${query}"`, "🔍");

  if (result.recommendedSkills.length === 0 && result.matchingCommands.length === 0) {
    console.log(chalk.yellow(`\n  No direct capability match found for "${query}".`));
    console.log(chalk.dim("  Try broader keywords like 'backend', 'frontend', 'migration', 'security', or 'mobile'.\n"));
    return;
  }

  // 1. Recommended Skills
  if (result.recommendedSkills.length > 0) {
    print.section("Recommended SCRIPE Skills");
    for (const skill of result.recommendedSkills) {
      const badge =
        skill.relevance === "High"
          ? chalk.bgGreen.black(" HIGH MATCH ")
          : chalk.bgCyan.black(" MATCH ");
      console.log(`\n  ${badge} ${chalk.bold.cyan(skill.name)} (${chalk.dim(skill.domain)})`);
      console.log(`     ${chalk.white(skill.description)}`);
      console.log(`     ${chalk.dim("Skill Path:")} ${chalk.yellow(skill.path)}`);
      console.log(`     ${chalk.dim("Key Commands:")} ${skill.keyCommands.map((c) => chalk.green(c)).join(", ")}`);
    }
  }

  // 2. Matching CLI Commands
  if (result.matchingCommands.length > 0) {
    console.log();
    print.section("Matching SCRIPE CLI Commands");
    for (const cmd of result.matchingCommands) {
      const tierBadge =
        cmd.safetyTier === "READ_ONLY"
          ? chalk.green(`[${cmd.safetyTier}]`)
          : cmd.safetyTier === "DESTRUCTIVE"
          ? chalk.red.bold(`[${cmd.safetyTier}]`)
          : chalk.yellow(`[${cmd.safetyTier}]`);

      console.log(`\n  ${tierBadge} ${chalk.bold.green(cmd.fullName)}${cmd.syntax ? chalk.dim(`  (${cmd.syntax})`) : ""}`);
      console.log(`     ${chalk.white(cmd.description)}`);
      if (cmd.options && cmd.options.length > 0) {
        const keyFlags = cmd.options
          .slice(0, 6)
          .map((o) => chalk.cyan(o.flags))
          .join(", ");
        console.log(`     ${chalk.dim("Options:")} ${keyFlags}`);
      }
    }
  }

  // 3. Applicable Rules
  if (result.applicableRules.length > 0) {
    console.log();
    print.section("Applicable Architecture Rules");
    for (const rule of result.applicableRules) {
      console.log(`  ◈ ${chalk.bold(rule.name)} (${chalk.dim(rule.trigger)})`);
      console.log(`    ${chalk.dim("File:")} ${chalk.cyan(rule.path)}`);
    }
  }

  console.log();
}

/**
 * Command Handler for `scripe skill list`
 */
export async function skillListCommand(opts?: { domain?: string; json?: boolean }): Promise<void> {
  let list = SCRIPE_SKILLS_CATALOG;
  if (opts?.domain) {
    const filter = opts.domain.toLowerCase();
    list = list.filter((s) => s.domain.toLowerCase().includes(filter));
  }

  if (opts?.json) {
    console.log(JSON.stringify(list, null, 2));
    return;
  }

  print.header(`SCRIPE Skills Catalog (${SCRIPE_SKILLS_CATALOG.length} Skills)`, "🧠");

  // Group by Domain
  const grouped = new Map<string, SkillEntry[]>();
  for (const skill of list) {
    const current = grouped.get(skill.domain) || [];
    current.push(skill);
    grouped.set(skill.domain, current);
  }

  for (const [domain, skills] of grouped.entries()) {
    print.section(domain);
    for (const s of skills) {
      console.log(`  ◈ ${chalk.bold.cyan(s.id.padEnd(32))} ${chalk.white(s.name)}`);
      console.log(`    ${chalk.dim(s.description)}`);
      console.log(`    ${chalk.dim("Commands:")} ${s.keyCommands.map((c) => chalk.green(c)).join(", ")}`);
    }
    console.log();
  }

  console.log(`  ${chalk.dim(`Total Skills: ${list.length}`)}\n`);
}
