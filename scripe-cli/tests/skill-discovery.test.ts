import { describe, it, expect } from "vitest";
import { findCapabilities, SCRIPE_SKILLS_CATALOG, SCRIPE_RULES_CATALOG } from "../src/commands/skill.js";

describe("SCRIPE Skill Discovery Engine (scripe skill find)", () => {
  it("should match Flutter mobile skill when querying 'flutter offline'", () => {
    const result = findCapabilities("flutter offline");
    expect(result.recommendedSkills.length).toBeGreaterThan(0);
    expect(result.recommendedSkills[0].id).toBe("scripe-mobile-flutter");
    expect(result.matchingCommands.some(c => c.name === "mobile" || c.name === "new-screen")).toBe(true);
  });

  it("should match database migrations and rules when querying 'oracle migration schema'", () => {
    const result = findCapabilities("oracle migration schema");
    expect(result.recommendedSkills.some(s => s.id === "scripe-database")).toBe(true);
    expect(result.matchingCommands.some(c => c.name === "add-migration")).toBe(true);
    expect(result.applicableRules.some(r => r.id === "backend-architecture" || r.id === "deployment-and-environment")).toBe(true);
  });

  it("should match cross-module contracts when querying 'outbox event sync'", () => {
    const result = findCapabilities("outbox event sync");
    expect(result.recommendedSkills.some(s => s.id === "scripe-contracts-integration" || s.id === "scripe-codegen")).toBe(true);
    expect(result.matchingCommands.some(c => c.name === "new-event" || c.name.includes("outbox"))).toBe(true);
  });

  it("ranks specific domain CLI commands as top-1 for natural-language prompts with generic verbs", () => {
    // 1. Evolve entity + migrations (plural 'migrations', generic 'Add', 'new')
    const evolveRes = findCapabilities("Add a new property to an existing entity and prepare its migrations");
    expect(evolveRes.recommendedSkills[0].id).toBe("scripe-scaffolding");
    expect(evolveRes.matchingCommands[0].fullName).toBe("scripe evolve-entity");

    // 2. AstraFlow CQRS command (generic 'Create', 'command', 'query')
    const cqrsRes = findCapabilities("Create an AstraFlow command and query with validation for Venue Court booking");
    expect(cqrsRes.recommendedSkills[0].id).toBe("scripe-codegen");
    expect(cqrsRes.matchingCommands[0].fullName).toBe("scripe new-cqrs");

    // 3. Frontend MVVM workflow
    const feRes = findCapabilities("Implement a frontend workflow using our existing architecture");
    expect(feRes.recommendedSkills[0].id).toBe("scripe-frontend");
    expect(["scripe new-feature", "scripe new-hook", "scripe new-component"]).toContain(
      feRes.matchingCommands[0].fullName
    );

    // 4. Clean Architecture boundary check
    const archRes = findCapabilities("Validate Clean Architecture rules and check for cross-module boundary violations");
    expect(archRes.recommendedSkills[0].id).toBe("scripe-quality");
    expect(archRes.matchingCommands[0].fullName).toBe("scripe arch-check");

    // 5. Generic "Add a new feature to the existing SCRIPE architecture." (must route to scripe new-feature, not scripe arch-check)
    const featRes = findCapabilities("Add a new feature to the existing SCRIPE architecture.");
    expect(featRes.recommendedSkills[0].id).toBe("scripe-scaffolding");
    expect(featRes.matchingCommands[0].fullName).toBe("scripe new-feature");

    // 6. PBAC permissions listing (sub-argument specialization for 'scripe list <type>')
    const pbacRes = findCapabilities("List all PBAC permission constants and audit role-based authorization gates");
    expect(pbacRes.recommendedSkills[0].id).toBe("scripe-security-crypto");
    expect(pbacRes.matchingCommands[0].fullName).toBe("scripe list permissions");
  });

  it("surfaces command options and syntax in matchingCommands", () => {
    const res = findCapabilities("Generate an AstraFlow CQRS command");
    const cqrsCmd = res.matchingCommands.find(c => c.fullName === "scripe new-cqrs");
    expect(cqrsCmd).toBeDefined();
    expect(Array.isArray(cqrsCmd?.options)).toBe(true);
    expect(cqrsCmd?.syntax).toContain("scripe new-cqrs");
  });

  it("should list all 27 SCRIPE skills across 7 domains", () => {
    expect(SCRIPE_SKILLS_CATALOG.length).toBe(27);
    expect(SCRIPE_SKILLS_CATALOG.some(s => s.id === "scripe-swarm")).toBe(true);
    expect(SCRIPE_SKILLS_CATALOG.some(s => s.id === "scripe-git-pr")).toBe(true);
    expect(SCRIPE_SKILLS_CATALOG.some(s => s.id === "scripe-issue-sync")).toBe(true);
    expect(SCRIPE_SKILLS_CATALOG.some(s => s.id === "scripe-coderabbit-triage")).toBe(true);
    expect(SCRIPE_SKILLS_CATALOG.some(s => s.id === "scripe-superpowers")).toBe(true);
    expect(SCRIPE_SKILLS_CATALOG.some(s => s.id === "scripe-uat-evidence")).toBe(true);
    expect(SCRIPE_SKILLS_CATALOG.some(s => s.id === "scripe-egm-contracts")).toBe(true);
    expect(SCRIPE_SKILLS_CATALOG.some(s => s.id === "scripe-root-cause")).toBe(true);
    expect(SCRIPE_SKILLS_CATALOG.some(s => s.id === "scripe-devops-infra")).toBe(true);
    const domains = new Set(SCRIPE_SKILLS_CATALOG.map(s => s.domain));
    expect(domains.size).toBe(7);
    expect(domains.has("Core Orchestration & Discovery")).toBe(true);
    expect(domains.has("Architecture & Tactical DDD")).toBe(true);
    expect(domains.has("Backend & Database Operations")).toBe(true);
    expect(domains.has("Frontend & Mobile Clients")).toBe(true);
    expect(domains.has("Quality, Reliability & Observability")).toBe(true);
    expect(domains.has("Continuous Evolution & Evaluation")).toBe(true);
    expect(domains.has("Delivery, Governance & Tracker Sync")).toBe(true);
  });

  it("should rank scripe-swarm #1 for super multi-agent and swarm setup queries", () => {
    const result = findCapabilities("super multi agents swarm setup for enterprise full-stack task");
    expect(result.recommendedSkills.length).toBeGreaterThan(0);
    expect(result.recommendedSkills[0].id).toBe("scripe-swarm");
  });

  it("should rank all 7 new super skills #1 for their target domain queries", () => {
    expect(findCapabilities("pull request description commit slices branch naming").recommendedSkills[0].id).toBe("scripe-git-pr");
    expect(findCapabilities("jira linear subtask transition code review twg").recommendedSkills[0].id).toBe("scripe-issue-sync");
    expect(findCapabilities("coderabbit review threads codeql ci triage").recommendedSkills[0].id).toBe("scripe-coderabbit-triage");
    expect(findCapabilities("uat evidence pack founder handoff screenshots").recommendedSkills[0].id).toBe("scripe-uat-evidence");
    expect(findCapabilities("egm bootstrap living contracts drift report").recommendedSkills[0].id).toBe("scripe-egm-contracts");
    expect(findCapabilities("root cause debugging sibling sweep regression").recommendedSkills[0].id).toBe("scripe-root-cause");
    expect(findCapabilities("using superpowers anti rationalization skill discipline").recommendedSkills[0].id).toBe("scripe-superpowers");
  });

  it("should index all 19 architecture rules from .agents/rules", () => {
    expect(SCRIPE_RULES_CATALOG.length).toBe(19);
    expect(SCRIPE_RULES_CATALOG.some(r => r.id === "cli-tools")).toBe(true);
    expect(SCRIPE_RULES_CATALOG.some(r => r.id === "cli-feedback-and-evolution")).toBe(true);
    expect(SCRIPE_RULES_CATALOG.some(r => r.id === "backend-architecture")).toBe(true);
    expect(SCRIPE_RULES_CATALOG.some(r => r.id === "frontend-architecture")).toBe(true);
    expect(SCRIPE_RULES_CATALOG.some(r => r.id === "frontend-patterns")).toBe(true);
    expect(SCRIPE_RULES_CATALOG.some(r => r.id === "ui-components")).toBe(true);
    expect(SCRIPE_RULES_CATALOG.some(r => r.id === "api-conventions")).toBe(true);
    expect(SCRIPE_RULES_CATALOG.some(r => r.id === "domain-modeling-and-performance")).toBe(true);
    expect(SCRIPE_RULES_CATALOG.some(r => r.id === "security-and-infrastructure")).toBe(true);
    expect(SCRIPE_RULES_CATALOG.some(r => r.id === "deployment-and-environment")).toBe(true);
    expect(SCRIPE_RULES_CATALOG.some(r => r.id === "shared-foundations-generation")).toBe(true);
    expect(SCRIPE_RULES_CATALOG.some(r => r.id === "code-documentation")).toBe(true);
    expect(SCRIPE_RULES_CATALOG.some(r => r.id === "git-branching-and-pr-workflow")).toBe(true);
    expect(SCRIPE_RULES_CATALOG.some(r => r.id === "issue-tracker-lifecycle-sync")).toBe(true);
    expect(SCRIPE_RULES_CATALOG.some(r => r.id === "scripe-superpowers-enforcement")).toBe(true);
    expect(SCRIPE_RULES_CATALOG.some(r => r.id === "naming-conventions")).toBe(true);
    expect(SCRIPE_RULES_CATALOG.some(r => r.id === "uat-readiness-and-seeding")).toBe(true);
  });
});
