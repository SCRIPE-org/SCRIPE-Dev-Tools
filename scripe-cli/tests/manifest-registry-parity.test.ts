import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { generateManifest, ManifestOutput } from "../scripts/export-manifest.js";

describe("SCRIPE CLI Manifest & Commander Registry Parity", () => {
  const EXPECTED_LEAF_COMMANDS = 198;
  const cliRootDir = resolve(__dirname, "..");
  const manifestPath = join(cliRootDir, "docs", "scripe_cli_manifest.json");
  const agentSkillManifestPath = resolve(
    cliRootDir,
    "../../.agents/skills/scripe-scaffolding/references/scripe_cli_manifest.json"
  );

  let liveManifest: ManifestOutput;
  let onDiskManifest: ManifestOutput;

  it("generates a complete manifest from the live Commander registry without errors", () => {
    liveManifest = generateManifest();
    expect(liveManifest).toBeDefined();
    expect(liveManifest.totalLeafCommands).toBe(EXPECTED_LEAF_COMMANDS);
    expect(liveManifest.commands.length).toBe(EXPECTED_LEAF_COMMANDS);
  });

  it("verifies docs/scripe_cli_manifest.json exists and is in 100% parity with live Commander registry", () => {
    expect(existsSync(manifestPath), "docs/scripe_cli_manifest.json must exist").toBe(true);
    const content = readFileSync(manifestPath, "utf-8");
    onDiskManifest = JSON.parse(content);

    expect(onDiskManifest.totalLeafCommands).toBe(EXPECTED_LEAF_COMMANDS);
    expect(onDiskManifest.commands.length).toBe(EXPECTED_LEAF_COMMANDS);

    const liveIds = new Set(liveManifest.commands.map((c) => c.id));
    const diskIds = new Set(onDiskManifest.commands.map((c) => c.id));

    // Check bidirectional inclusion
    for (const id of liveIds) {
      expect(diskIds.has(id), `Disk manifest missing live Commander command: ${id}`).toBe(true);
    }
    for (const id of diskIds) {
      expect(liveIds.has(id), `Disk manifest contains stale command not in Commander: ${id}`).toBe(true);
    }
  });

  it("verifies .agents skill reference manifest is in 100% parity with root CLI manifest", () => {
    if (!existsSync(agentSkillManifestPath)) {
      expect(existsSync(manifestPath), "docs/scripe_cli_manifest.json must exist in standalone Dev-Tools").toBe(true);
      const manifest = JSON.parse(readFileSync(manifestPath, "utf-8"));
      expect(manifest.totalLeafCommands).toBe(EXPECTED_LEAF_COMMANDS);
      expect(manifest.commands.length).toBe(EXPECTED_LEAF_COMMANDS);
      return;
    }

    expect(
      existsSync(agentSkillManifestPath),
      ".agents/skills/scripe-scaffolding/references/scripe_cli_manifest.json must exist"
    ).toBe(true);

    const agentSkillManifest: ManifestOutput = JSON.parse(
      readFileSync(agentSkillManifestPath, "utf-8")
    );

    expect(agentSkillManifest.totalLeafCommands).toBe(EXPECTED_LEAF_COMMANDS);
    expect(agentSkillManifest.commands.length).toBe(EXPECTED_LEAF_COMMANDS);

    const diskIds = new Set(onDiskManifest.commands.map((c) => c.id));
    const agentIds = new Set(agentSkillManifest.commands.map((c) => c.id));

    expect(agentIds.size).toBe(diskIds.size);
    for (const id of diskIds) {
      expect(
        agentIds.has(id),
        `.agents skill reference manifest missing command: ${id}`
      ).toBe(true);
    }
  });

  it("ensures every manifest entry has valid metadata, safety tier, and implementation status", () => {
    const validTiers = [
      "READ_ONLY",
      "GENERATIVE_MUTATING",
      "OPERATIONAL_MUTATING",
      "DESTRUCTIVE",
    ];

    const validStatuses = [
      "REGISTERED",
      "DOCUMENTED",
      "TESTED",
      "VERIFIED",
      "KNOWN_STUB",
      "KNOWN_DEFECT",
    ];

    const validCategories = [
      "Diagnostics & Introspection",
      "Code Generation",
      "Quality & Verification",
      "Enterprise & Environment",
      "Build & Dev",
      "Infrastructure & Operations",
      "Cryptographic Lifecycle",
      "Database",
      "Documentation",
      "Scaffolding",
      "Studio Visual UI",
    ];

    for (const cmd of liveManifest.commands) {
      expect(cmd.id, `Command ${cmd.fullName} must have non-empty ID`).toBeTruthy();
      expect(cmd.fullName.startsWith("scripe"), `Command ${cmd.fullName} must start with 'scripe'`).toBe(true);
      expect(cmd.description, `Command ${cmd.fullName} must have a description`).toBeTruthy();
      expect(validTiers, `Command ${cmd.fullName} has invalid safetyTier: ${cmd.safetyTier}`).toContain(cmd.safetyTier);
      expect(validStatuses, `Command ${cmd.fullName} has invalid implementationStatus: ${cmd.implementationStatus}`).toContain(cmd.implementationStatus);
      expect(validCategories, `Command ${cmd.fullName} has invalid category: ${cmd.registrarCategory}`).toContain(cmd.registrarCategory);
    }
  });
});
