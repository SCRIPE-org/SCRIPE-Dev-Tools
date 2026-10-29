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

  it("should list all 18 SCRIPE skills across 6 domains", () => {
    expect(SCRIPE_SKILLS_CATALOG.length).toBe(18);
    const domains = new Set(SCRIPE_SKILLS_CATALOG.map(s => s.domain));
    expect(domains.size).toBe(6);
    expect(domains.has("Core Orchestration & Discovery")).toBe(true);
    expect(domains.has("Architecture & Tactical DDD")).toBe(true);
    expect(domains.has("Backend & Database Operations")).toBe(true);
    expect(domains.has("Frontend & Mobile Clients")).toBe(true);
    expect(domains.has("Quality, Reliability & Observability")).toBe(true);
    expect(domains.has("Continuous Evolution & Evaluation")).toBe(true);
  });

  it("should index core architecture rules", () => {
    expect(SCRIPE_RULES_CATALOG.length).toBeGreaterThanOrEqual(7);
    expect(SCRIPE_RULES_CATALOG.some(r => r.id === "cli-tools")).toBe(true);
    expect(SCRIPE_RULES_CATALOG.some(r => r.id === "backend-architecture")).toBe(true);
    expect(SCRIPE_RULES_CATALOG.some(r => r.id === "ui-components")).toBe(true);
  });
});
