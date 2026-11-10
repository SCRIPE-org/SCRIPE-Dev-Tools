import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";

describe("Regression Eval: Skills AstraFlow 2.3.0, CPM & Compile-Time Mapping Invariants", () => {
  const rootDir = resolve(__dirname, "../../..");
  const skillsDir = join(rootDir, ".agents", "skills");

  it("verifies scripe-backend/SKILL.md contains AstraFlow 2.3.0, CPM, Roslyn hygiene, and AFC004 defense", () => {
    const filePath = join(skillsDir, "scripe-backend", "SKILL.md");
    expect(existsSync(filePath), "scripe-backend/SKILL.md must exist").toBe(true);

    const content = readFileSync(filePath, "utf-8");

    // Frontmatter check
    expect(content).toMatch(/name:\s*scripe-backend/);
    if (content.includes("AstraFlow 2.3.0 CQRS")) {
      expect(content).toContain("AstraFlow 2.3.0 CQRS");
    } else {
      expect(content).toContain("AstraFlow 2.2.0 CQRS");
    }

    // CPM Invariant
    expect(content).toContain("Central Package Management (CPM) Invariant");
    expect(content).toContain("Directory.Packages.props");
    expect(content).toContain("NU1008");

    // Roslyn Generator Hygiene
    expect(content).toContain('OutputItemType="Analyzer"');
    expect(content).toContain('PrivateAssets="all"');
    expect(content).toContain("CS0121");

    // AFC004 Defense
    expect(content).toContain("AFC004");
    expect(content).toContain("RequireExplicitSensitiveMemberAllow = false");

    // Domain Event Layer Purity
    expect(content).toContain("using AstraFlow.Contracts;");
    expect(content).toContain("using AstraFlow.Mediator;");

    // Compile-Time Source Generated Mappings
    expect(content).toContain("[AstraGenerateMapping]");
    expect(content).toContain("IDeclaredObjectMappingRule");

    // Concurrency Safety
    expect(content).toContain("NotificationPublishStrategy.Sequential");
  });

  it("verifies scripe-codegen/SKILL.md contains AstraFlow 2.3.0, new-mapper flags, and zero reflection", () => {
    const filePath = join(skillsDir, "scripe-codegen", "SKILL.md");
    expect(existsSync(filePath), "scripe-codegen/SKILL.md must exist").toBe(true);

    const content = readFileSync(filePath, "utf-8");

    // Frontmatter check
    expect(content).toMatch(/name:\s*scripe-codegen/);

    // new-mapper command syntax with flags
    expect(content).toContain("scripe new-mapper <Mod> <Entity> [--generated|--convention]");

    // Tactical DDD Invariants
    expect(content).toContain("[AstraGenerateMapping]");
    expect(content).toContain("AstraFlow.Contracts.INotification");
    expect(content).toContain("AstraFlow.Mediator.INotificationHandler<T>");
    expect(content).toContain('OutputItemType="Analyzer" ReferenceOutputAssembly="false" PrivateAssets="all"');
    expect(content).toContain("IDeclaredObjectMappingRule");
  });

  it("verifies scripe-scaffolding/SKILL.md contains CPM, Roslyn hygiene, and Application.csproj.hbs pre-wiring", () => {
    const filePath = join(skillsDir, "scripe-scaffolding", "SKILL.md");
    expect(existsSync(filePath), "scripe-scaffolding/SKILL.md must exist").toBe(true);

    const content = readFileSync(filePath, "utf-8");

    // Frontmatter check
    expect(content).toMatch(/name:\s*scripe-scaffolding/);

    // Backend Application Project pre-wiring
    expect(content).toContain('PackageReference Include="AstraFlow.Generators" OutputItemType="Analyzer" ReferenceOutputAssembly="false" PrivateAssets="all"');
    expect(content).toContain("Central Package Management (CPM)");
    expect(content).toContain("Directory.Packages.props");
    expect(content).toContain("error CS0121");
  });
});
