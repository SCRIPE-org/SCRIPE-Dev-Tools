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

export interface CliMatch {
  name: string;
  fullName: string;
  description: string;
  syntax?: string;
  safetyTier: string;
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
    triggers: ["always_on", "entry_point", "orchestration"],
    keyCommands: ["scripe list modules", "scripe list features", "scripe check"],
  },
  {
    id: "scripe-find-skills",
    name: "SCRIPE Skill & Capability Finder",
    domain: "Core Orchestration & Discovery",
    description: "Contextual search and capability routing engine. Maps complex requirements to exact SCRIPE skills, commands, rules, and parameters.",
    path: ".agents/skills/scripe-find-skills/SKILL.md",
    triggers: ["unknown_tool", "capability_search", "skill_discovery"],
    keyCommands: ["scripe skill find", "scripe skill list"],
  },
  {
    id: "scripe-orchestrator",
    name: "SCRIPE Multi-Agent Orchestrator",
    domain: "Core Orchestration & Discovery",
    description: "Phased multi-agent pipeline for large features: Blueprint -> Backend -> Frontend -> Mobile -> Verification.",
    path: ".agents/skills/scripe-orchestrator/SKILL.md",
    triggers: ["large_feature", "multi_agent", "phased_pipeline"],
    keyCommands: ["scripe new-feature", "scripe arch-check"],
  },

  // Domain 2: Architecture & Tactical DDD
  {
    id: "scripe-architecture-review",
    name: "SCRIPE Architecture Review & Decision Ledger",
    domain: "Architecture & Tactical DDD",
    description: "C4 container analysis, modular boundary audits, ADR ledger enforcement, and cross-module independence checks.",
    path: ".agents/skills/scripe-architecture-review/SKILL.md",
    triggers: ["architecture_review", "adr", "module_boundary", "c4"],
    keyCommands: ["scripe arch-check", "scripe list modules"],
  },
  {
    id: "scripe-scaffolding",
    name: "SCRIPE Scaffolding Engine",
    domain: "Architecture & Tactical DDD",
    description: "End-to-end full-stack feature and module generator across .NET 10 backend, Next.js 16 frontend, and Flutter mobile.",
    path: ".agents/skills/scripe-scaffolding/SKILL.md",
    triggers: ["new_module", "new_feature", "scaffolding", "evolve_entity"],
    keyCommands: ["scripe new-module", "scripe new-feature", "scripe evolve-entity"],
  },
  {
    id: "scripe-codegen",
    name: "SCRIPE Tactical DDD Codegen",
    domain: "Architecture & Tactical DDD",
    description: "Generates tactical DDD primitives: domain events, AstraFlow CQRS handlers, Ardalis specs, FluentValidators, DTOs, and state machines.",
    path: ".agents/skills/scripe-codegen/SKILL.md",
    triggers: ["cqrs", "domain_event", "specification", "validator", "dto"],
    keyCommands: ["scripe new-cqrs", "scripe new-event", "scripe new-spec", "scripe new-validator"],
  },
  {
    id: "scripe-contracts-integration",
    name: "SCRIPE Cross-Module Contracts & Outbox Integration",
    domain: "Architecture & Tactical DDD",
    description: "Inter-module synchronous contract interfaces, transactional Outbox/Inbox asynchronous events, and physical decoupling enforcement.",
    path: ".agents/skills/scripe-contracts-integration/SKILL.md",
    triggers: ["cross_module", "contract", "outbox_integration", "domain_events"],
    keyCommands: ["scripe new-contract", "scripe db outbox status", "scripe db outbox replay"],
  },

  // Domain 3: Backend & Database Operations
  {
    id: "scripe-backend",
    name: "SCRIPE .NET 10 Clean Architecture",
    domain: "Backend & Database Operations",
    description: "Implements .NET 10 modular monolith business logic, AstraFlow CQRS handlers, Result<T> pattern, and multi-DB EF Core persistence.",
    path: ".agents/skills/scripe-backend/SKILL.md",
    triggers: ["dotnet", "backend", "csharp", "astraflow", "efcore"],
    keyCommands: ["scripe build backend", "scripe test backend"],
  },
  {
    id: "scripe-database",
    name: "SCRIPE Multi-DB Migrations & Seeders",
    domain: "Backend & Database Operations",
    description: "Multi-database migration lifecycle across SQL Server, Oracle, and PostgreSQL. Schema isolation, idempotent updates, and seeders.",
    path: ".agents/skills/scripe-database/SKILL.md",
    triggers: ["database", "migration", "ef_migration", "seeder", "schema"],
    keyCommands: ["scripe db add-migration", "scripe db update", "scripe db status", "scripe db seed"],
  },
  {
    id: "scripe-security-crypto",
    name: "SCRIPE PBAC & Cryptographic Lifecycle",
    domain: "Backend & Database Operations",
    description: "5-layer defense, PBAC permissions, tenant isolation filters, AES-GCM envelope encryption, key rotation, and HMAC verification.",
    path: ".agents/skills/scripe-security-crypto/SKILL.md",
    triggers: ["security", "pbac", "crypto", "encryption", "tenant_isolation"],
    keyCommands: ["scripe crypto status", "scripe crypto rotate", "scripe crypto verify", "scripe list permissions"],
  },

  // Domain 4: Frontend & Mobile Clients
  {
    id: "scripe-frontend",
    name: "SCRIPE Next.js 16 MVVM & Design System",
    domain: "Frontend & Mobile Clients",
    description: "Strict sub-module MVVM presentation, 100% @core/ui/* library mandate, Nexus design tokens, flat card anatomy, and React 19 safety.",
    path: ".agents/skills/scripe-frontend/SKILL.md",
    triggers: ["frontend", "nextjs", "react", "mvvm", "ui", "tailwind"],
    keyCommands: ["scripe new-component", "scripe new-hook", "scripe build frontend"],
  },
  {
    id: "scripe-mobile-flutter",
    name: "SCRIPE Coach App (Flutter Mobile)",
    domain: "Frontend & Mobile Clients",
    description: "Flutter mobile client engineering: pitch-side coaching, offline-first SQLite sync, conflict recovery, and 2D tactical pitch board.",
    path: ".agents/skills/scripe-mobile-flutter/SKILL.md",
    triggers: ["flutter", "mobile", "coach_app", "dart", "offline_sync"],
    keyCommands: ["scripe build mobile", "scripe new-screen", "scripe check"],
  },
  {
    id: "scripe-docs",
    name: "SCRIPE Documentation Portal Synchronization",
    domain: "Frontend & Mobile Clients",
    description: "Synchronizes TypeScript models, API contracts, and architecture guides to the decoupled documentation portal (:3002).",
    path: ".agents/skills/scripe-docs/SKILL.md",
    triggers: ["docs", "documentation", "api_docs", "portal"],
    keyCommands: ["scripe docs sync", "scripe docs validate", "scripe build docs"],
  },

  // Domain 5: Quality, Reliability & Observability
  {
    id: "scripe-quality",
    name: "SCRIPE Quality Gates & Architectural Enforcement",
    domain: "Quality, Reliability & Observability",
    description: "Monorepo quality checks: Clean Architecture AST rules (arch-check), linting, formatting, package auditing, and Storybook.",
    path: ".agents/skills/scripe-quality/SKILL.md",
    triggers: ["quality", "lint", "format", "arch_check", "audit"],
    keyCommands: ["scripe arch-check", "scripe check", "scripe lint", "scripe format"],
  },
  {
    id: "scripe-verification-loop",
    name: "SCRIPE Ironclad 5-Stage Verification Gate",
    domain: "Quality, Reliability & Observability",
    description: "Mandatory 5-stage verification gate: Backend build -> Frontend build -> arch-check -> Unit/E2E tests -> universal check.",
    path: ".agents/skills/scripe-verification-loop/SKILL.md",
    triggers: ["verification", "gate", "pre_merge", "test_all"],
    keyCommands: ["scripe check --quick", "scripe test --all"],
  },
  {
    id: "scripe-security-audit",
    name: "SCRIPE Security & Multi-Tenancy Audit",
    domain: "Quality, Reliability & Observability",
    description: "Audits tenant isolation query filters, field-level security (FLS), PBAC permission coverage, and cryptographic integrity.",
    path: ".agents/skills/scripe-security-audit/SKILL.md",
    triggers: ["security_audit", "tenant_leakage", "fls", "penetration_test"],
    keyCommands: ["scripe crypto verify", "scripe list permissions", "scripe audit"],
  },
  {
    id: "scripe-observability-performance",
    name: "SCRIPE Performance & Observability",
    domain: "Quality, Reliability & Observability",
    description: "Zero-allocation read queries (AsNoTracking), Redis cache partition tuning, OpenTelemetry metrics, and slow query profiling.",
    path: ".agents/skills/scripe-observability-performance/SKILL.md",
    triggers: ["performance", "caching", "redis", "observability", "metrics"],
    keyCommands: ["scripe cache stats", "scripe cache clear", "scripe logs"],
  },

  // Domain 6: Continuous Evolution & Evaluation
  {
    id: "scripe-evals",
    name: "SCRIPE Agent Evaluation Framework",
    domain: "Continuous Evolution & Evaluation",
    description: "Automated regression testing for AI agents: evaluates tool discovery, parameter precision, buildability, and token efficiency.",
    path: ".agents/skills/scripe-evals/SKILL.md",
    triggers: ["agent_eval", "benchmark", "regression_testing", "token_efficiency"],
    keyCommands: ["scripe test", "scripe doctor"],
  },
];

// Scoped Rules Registry
export const SCRIPE_RULES_CATALOG: RuleEntry[] = [
  {
    id: "cli-tools",
    name: "CLI Tools & Safety Reference",
    scope: "Universal",
    description: "167-command reference, safety tiers, and property DSL syntax.",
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
    id: "backend-architecture",
    name: "Backend Clean Architecture & CQRS",
    scope: "SCRIPE-Backend/**",
    description: "3-project module boundary, AstraFlow handlers, Result<T>, UTC timestamps, schema isolation.",
    trigger: "glob: SCRIPE-Backend/**",
    path: ".agents/rules/backend-architecture.md",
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
    id: "frontend-architecture",
    name: "Frontend Sub-Module Architecture",
    scope: "SCRIPE-Frontend/**",
    description: "Sub-module directory isolation, centralized di.ts, and strict MVVM data flow.",
    trigger: "glob: SCRIPE-Frontend/**",
    path: ".agents/rules/frontend-architecture.md",
  },
  {
    id: "ui-components",
    name: "Design System & UI Components Mandate",
    scope: "SCRIPE-Frontend/**",
    description: "100% @core/ui/* library mandate, flat card anatomy, Nexus token palette.",
    trigger: "glob: SCRIPE-Frontend/**",
    path: ".agents/rules/ui-components.md",
  },
  {
    id: "domain-modeling-and-performance",
    name: "Domain Modeling & Query Optimization",
    scope: "Domain / Database",
    description: "AuditableEntity inheritance, specifications, domain events, AsNoTracking.",
    trigger: "model_decision",
    path: ".agents/rules/domain-modeling-and-performance.md",
  },
  {
    id: "security-and-infrastructure",
    name: "Security, PBAC & Multi-Tenancy",
    scope: "Security / Multi-Tenancy",
    description: "5-layer defense, PBAC authorization, tenant data isolation, AES-GCM.",
    trigger: "model_decision",
    path: ".agents/rules/security-and-infrastructure.md",
  },
];

// Keyword synonym expansion table
const SYNONYM_MAP: Record<string, string[]> = {
  auth: ["security", "pbac", "jwt", "crypto", "permission"],
  db: ["database", "migration", "seeder", "efcore", "schema", "postgres", "sqlserver", "oracle"],
  mobile: ["flutter", "dart", "screen", "coach", "offline"],
  flutter: ["mobile", "coach", "dart", "screen", "widget"],
  ui: ["frontend", "component", "nextjs", "react", "view", "hook", "tailwind"],
  api: ["controller", "endpoint", "cqrs", "handler", "request", "dto"],
  test: ["quality", "check", "arch-check", "vitest", "unit"],
  cache: ["redis", "performance", "observability"],
  outbox: ["event", "inbox", "integration", "contract", "replay"],
};

/**
 * Searches the SCRIPE engineering capability registry.
 */
export function findCapabilities(query: string, limit = 5): SkillFindResult {
  const normalizedQuery = query.toLowerCase().trim();
  const rawTerms = normalizedQuery.split(/[\s,._-]+/).filter(Boolean);

  // Expand with synonyms
  const expandedTerms = new Set<string>(rawTerms);
  for (const term of rawTerms) {
    if (SYNONYM_MAP[term]) {
      for (const syn of SYNONYM_MAP[term]) {
        expandedTerms.add(syn);
      }
    }
  }

  // 1. Score Skills
  const scoredSkills = SCRIPE_SKILLS_CATALOG.map((skill) => {
    let score = 0;
    const textToMatch = `${skill.id} ${skill.name} ${skill.domain} ${skill.description} ${skill.triggers.join(" ")} ${skill.keyCommands.join(" ")}`.toLowerCase();

    // Exact name/id match
    if (skill.id === normalizedQuery || skill.name.toLowerCase().includes(normalizedQuery)) {
      score += 100;
    }

    for (const term of expandedTerms) {
      if (skill.id.includes(term)) score += 35;
      if (skill.name.toLowerCase().includes(term)) score += 30;
      if (skill.triggers.some((t) => t.includes(term))) score += 25;
      if (skill.domain.toLowerCase().includes(term)) score += 20;
      if (skill.description.toLowerCase().includes(term)) score += 15;
      if (skill.keyCommands.some((c) => c.includes(term))) score += 20;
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
  let matchingCommands: CliMatch[] = [];
  try {
    const { rootDir } = findProjectRoot();
    const manifestPath = path.resolve(rootDir, "SCRIPE-Dev-Tools/scripe-cli/docs/scripe_cli_manifest.json");
    if (fs.existsSync(manifestPath)) {
      const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf-8"));
      const leafCommands: any[] = manifest.commands || [];

      matchingCommands = leafCommands
        .map((cmd) => {
          let score = 0;
          const cmdText = `${cmd.name} ${cmd.fullName} ${cmd.description} ${cmd.registrarCategory || ""}`.toLowerCase();

          if (cmd.name === normalizedQuery || cmd.fullName === normalizedQuery) {
            score += 100;
          }

          for (const term of expandedTerms) {
            if (cmd.name === term) score += 40;
            else if (cmd.name.includes(term)) score += 25;
            if (cmd.fullName && cmd.fullName.includes(term)) score += 30;
            if (cmd.description && cmd.description.toLowerCase().includes(term)) score += 15;
            if (cmd.registrarCategory && cmd.registrarCategory.toLowerCase().includes(term)) score += 10;
          }

          return {
            name: cmd.name,
            fullName: cmd.fullName || `scripe ${cmd.name}`,
            description: cmd.description,
            syntax: cmd.syntax,
            safetyTier: cmd.safetyTier,
            score,
          };
        })
        .filter((c) => c.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, limit);
    }
  } catch {
    // Graceful fallback if manifest cannot be loaded
  }

  // 3. Score Rules
  const applicableRules = SCRIPE_RULES_CATALOG.map((rule) => {
    let score = 0;
    const ruleText = `${rule.id} ${rule.name} ${rule.scope} ${rule.description} ${rule.trigger}`.toLowerCase();

    for (const term of expandedTerms) {
      if (rule.id.includes(term)) score += 30;
      if (rule.name.toLowerCase().includes(term)) score += 25;
      if (ruleText.includes(term)) score += 15;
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

      console.log(`\n  ${tierBadge} ${chalk.bold.green(cmd.fullName)}`);
      console.log(`     ${chalk.white(cmd.description)}`);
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

  print.header("SCRIPE Skills Catalog (18 Skills)", "🧠");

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
