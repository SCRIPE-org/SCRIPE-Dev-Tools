import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { ASTRAFLOW_TOOL_PACKAGE, readPinnedAstraFlowVersions } from "../src/commands/astraflow.js";

const rootDir = resolve(__dirname, "../../..");
const skillsDir = join(rootDir, ".agents", "skills");
const propsPath = join(rootDir, "SCRIPE-Backend", "Directory.Packages.props");

it.runIf(existsSync(propsPath))("keeps the local tool manifest aligned with the Backend AstraFlow family", () => {
  const pins = readPinnedAstraFlowVersions(rootDir);
  const manifest = JSON.parse(readFileSync(join(rootDir, ".config", "dotnet-tools.json"), "utf8"));
  const cliVersion = manifest.tools[ASTRAFLOW_TOOL_PACKAGE.toLowerCase()].version;
  expect(cliVersion).toBeTruthy();
  expect(pins[ASTRAFLOW_TOOL_PACKAGE]).toBe(cliVersion);
  for (const name of [
    "AstraFlow", "AstraFlow.Analyzers", "AstraFlow.AspNetCore", "AstraFlow.Assertions",
    "AstraFlow.Contracts", "AstraFlow.Diagnostics", "AstraFlow.FluentValidation", "AstraFlow.Generators",
    "AstraFlow.Mapper", "AstraFlow.Mapper.Conventions", "AstraFlow.Mapper.EntityFrameworkCore",
    "AstraFlow.Mediator", "AstraFlow.OpenTelemetry", "AstraFlow.Security", "AstraFlow.Testing",
  ]) {
    expect(pins[name], name).toBe(cliVersion);
  }
  expect(new Set(Object.values(pins))).toEqual(new Set([cliVersion]));
});

describe.runIf(existsSync(skillsDir))("Regression Eval: Skills AstraFlow, CPM & Compile-Time Mapping Invariants", () => {

  it("verifies scripe-backend/SKILL.md contains AstraFlow, CPM, Roslyn hygiene, and AFC004 defense", () => {
    const filePath = join(skillsDir, "scripe-backend", "SKILL.md");
    expect(existsSync(filePath), "scripe-backend/SKILL.md must exist").toBe(true);

    const content = readFileSync(filePath, "utf-8");

    // Frontmatter check
    expect(content).toMatch(/name:\s*scripe-backend/);
    expect(content).toContain("SCRIPE-Backend/Directory.Packages.props");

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
    expect(content).toContain("RequireExplicitSensitiveMemberAllow = true");
    expect(content).not.toContain("RequireExplicitSensitiveMemberAllow = false");

    // Domain Event Layer Purity
    expect(content).toContain("AstraFlow.Contracts");
    expect(content).toContain("AstraFlow.Mediator");

    // Compile-Time Source Generated Mappings
    expect(content).toContain("[AstraGenerateMapping]");
    expect(content).toContain("Runtime reflection mapping");
    expect(content).toContain("GetConstructors()");

    // Concurrency Safety
    expect(content).toContain("NotificationPublishStrategy.Sequential");
  });

  it("verifies scripe-codegen/SKILL.md contains new-mapper flags, and zero reflection", () => {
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
