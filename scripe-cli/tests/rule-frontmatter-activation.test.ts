import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";

describe("Antigravity Rule Frontmatter & Activation Invariants", () => {
  const rootDir = resolve(__dirname, "../../..");
  const rulesDir = join(rootDir, ".agents", "rules");

  it("ensures .agents/rules directory exists and contains all 12 platform rules", () => {
    expect(existsSync(rulesDir)).toBe(true);
    const ruleFiles = readdirSync(rulesDir).filter((f) => f.endsWith(".md"));
    expect(ruleFiles.length).toBeGreaterThanOrEqual(12);

    const expectedRules = [
      "api-conventions.md",
      "backend-architecture.md",
      "cli-feedback-and-evolution.md",
      "cli-tools.md",
      "code-documentation.md",
      "deployment-and-environment.md",
      "domain-modeling-and-performance.md",
      "frontend-architecture.md",
      "frontend-patterns.md",
      "security-and-infrastructure.md",
      "shared-foundations-generation.md",
      "ui-components.md",
    ];

    for (const rule of expectedRules) {
      expect(ruleFiles).toContain(rule);
    }
  });

  it("guarantees no rule file contains a UTF-8 BOM", () => {
    const ruleFiles = readdirSync(rulesDir).filter((f) => f.endsWith(".md"));
    for (const file of ruleFiles) {
      const content = readFileSync(join(rulesDir, file), "utf-8");
      expect(
        content.charCodeAt(0),
        `Rule ${file} must not start with UTF-8 BOM (0xFEFF)`
      ).not.toBe(0xfeff);
    }
  });

  it("verifies YAML frontmatter structure for every rule file", () => {
    const ruleFiles = readdirSync(rulesDir).filter((f) => f.endsWith(".md"));

    for (const file of ruleFiles) {
      const content = readFileSync(join(rulesDir, file), "utf-8");
      expect(
        content.startsWith("---"),
        `Rule ${file} must start with YAML frontmatter delimiter '---'`
      ).toBe(true);

      const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
      expect(match, `Rule ${file} must contain closing frontmatter delimiter '---'`).not.toBeNull();

      const frontmatter = match![1];

      // Parse trigger
      const triggerMatch = frontmatter.match(/trigger:\s*(\w+)/);
      expect(triggerMatch, `Rule ${file} must specify 'trigger' in frontmatter`).not.toBeNull();
      const trigger = triggerMatch![1];
      expect(["always_on", "glob", "model_decision"]).toContain(trigger);

      // Parse description
      const descMatch = frontmatter.match(/description:\s*["']?([^"'\r\n]+)["']?/);
      expect(descMatch, `Rule ${file} must specify non-empty 'description' in frontmatter`).not.toBeNull();

      // If trigger is glob, globs must be a scalar string (NOT a YAML sequence)
      if (trigger === "glob") {
        expect(
          frontmatter,
          `Rule ${file} must not use YAML sequence ('- ') for globs; Antigravity Go parser requires scalar string`
        ).not.toMatch(/globs:\s*\r?\n\s*-\s*/);

        const globMatch = frontmatter.match(/globs:\s*["']?([^"'\r\n]+)["']?/);
        expect(globMatch, `Rule ${file} with trigger 'glob' must specify a scalar 'globs' string`).not.toBeNull();
        expect(globMatch![1].trim().length).toBeGreaterThan(0);
      }
    }
  });

  it("validates glob routing behavior for backend and frontend files", () => {
    // Helper to test if a glob pattern list matches a relative path
    const matchesGlobList = (globsString: string, filePath: string): boolean => {
      const patterns = globsString.split(",").map((s) => s.trim().replace(/['"]/g, ""));
      return patterns.some((pattern) => {
        const regexStr = "^" + pattern
          .replace(/\*\*\//g, "___DSTAR_SLASH___")
          .replace(/\*\*/g, "___DSTAR___")
          .replace(/\*/g, "[^/]*")
          .replace(/___DSTAR_SLASH___/g, "(?:.*/)?")
          .replace(/___DSTAR___/g, ".*") + "$";
        return new RegExp(regexStr).test(filePath.replace(/\\/g, "/"));
      });
    };

    const backendRule = readFileSync(join(rulesDir, "backend-architecture.md"), "utf-8");
    const backendGlobs = backendRule.match(/globs:\s*["']?([^"'\r\n]+)["']?/)![1];

    const frontendRule = readFileSync(join(rulesDir, "frontend-architecture.md"), "utf-8");
    const frontendGlobs = frontendRule.match(/globs:\s*["']?([^"'\r\n]+)["']?/)![1];

    // Backend paths
    expect(matchesGlobList(backendGlobs, "SCRIPE-Backend/src/Modules/Venue/Entities/Court.cs")).toBe(true);
    expect(matchesGlobList(backendGlobs, "services/backend/api/Program.cs")).toBe(true);
    expect(matchesGlobList(backendGlobs, "SCRIPE-Frontend/src/modules/venue/courts/views/View.tsx")).toBe(false);

    // Frontend paths
    expect(matchesGlobList(frontendGlobs, "SCRIPE-Frontend/src/modules/venue/courts/views/View.tsx")).toBe(true);
    expect(matchesGlobList(frontendGlobs, "SCRIPE-Backend/src/Modules/Venue/Entities/Court.cs")).toBe(false);

    // Monorepo root files should match neither glob rule
    expect(matchesGlobList(backendGlobs, "AGENTS.md")).toBe(false);
    expect(matchesGlobList(frontendGlobs, "AGENTS.md")).toBe(false);
    expect(matchesGlobList(backendGlobs, "README.md")).toBe(false);
    expect(matchesGlobList(frontendGlobs, "README.md")).toBe(false);
  });
});
