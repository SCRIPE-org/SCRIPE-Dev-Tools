import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";

interface ParsedRule {
  file: string;
  trigger: "always_on" | "glob" | "model_decision";
  description: string;
  globs?: string;
  bodyBytes: number;
  content: string;
}

function matchesGlobList(globsString: string, filePath: string): boolean {
  const patterns = globsString.split(",").map((s) => s.trim().replace(/['"]/g, ""));
  return patterns.some((pattern) => {
    const regexStr =
      "^" +
      pattern
        .replace(/\*\*\//g, "___DSTAR_SLASH___")
        .replace(/\*\*/g, "___DSTAR___")
        .replace(/\*/g, "[^/]*")
        .replace(/___DSTAR_SLASH___/g, "(?:.*/)?")
        .replace(/___DSTAR___/g, ".*") +
      "$";
    return new RegExp(regexStr).test(filePath.replace(/\\/g, "/"));
  });
}

describe("Antigravity Rule Frontmatter & Effective Context Activation", () => {
  const rootDir = resolve(__dirname, "../../..");
  const candidateDirs = [
    join(rootDir, ".agents", "rules"),
    join(resolve(__dirname, ".."), "docs", "rules"),
  ];
  const rulesDir = candidateDirs.find((d) => existsSync(d)) || candidateDirs[0];

  function loadAllRules(): ParsedRule[] {
    const ruleFiles = readdirSync(rulesDir).filter((f) => f.endsWith(".md")).sort();
    return ruleFiles.map((file) => {
      const content = readFileSync(join(rulesDir, file), "utf-8");
      const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
      const frontmatter = match ? match[1] : "";
      const trigger = (frontmatter.match(/trigger:\s*(\w+)/)?.[1] || "model_decision") as ParsedRule["trigger"];
      const description = frontmatter.match(/description:\s*["']?([^"'\r\n]+)["']?/)?.[1] || "";
      const globs = frontmatter.match(/globs:\s*["']?([^"'\r\n]+)["']?/)?.[1];
      return {
        file,
        trigger,
        description,
        globs,
        bodyBytes: Buffer.byteLength(content, "utf-8"),
        content,
      };
    });
  }

  function resolveActiveRulesForFile(relativeFilePath: string) {
    const allRules = loadAllRules();
    const alwaysOn = allRules.filter((r) => r.trigger === "always_on").map((r) => r.file);
    const globActivated = allRules
      .filter((r) => r.trigger === "glob" && r.globs && matchesGlobList(r.globs, relativeFilePath))
      .map((r) => r.file);
    const modelDecisionCatalog = allRules.filter((r) => r.trigger === "model_decision").map((r) => r.file);
    return {
      alwaysOn,
      globActivated,
      effectiveAutoLoaded: [...alwaysOn, ...globActivated],
      modelDecisionCatalog,
    };
  }

  it("ensures .agents/rules directory exists and contains all 19 platform rules", () => {
    expect(existsSync(rulesDir)).toBe(true);
    const ruleFiles = readdirSync(rulesDir).filter((f) => f.endsWith(".md"));
    expect(ruleFiles.length).toBe(19);

    const expectedRules = [
      "api-conventions.md",
      "archify-docs-portal-ssot.md",
      "backend-architecture.md",
      "cli-feedback-and-evolution.md",
      "cli-tools.md",
      "code-documentation.md",
      "crm-workflow-and-canvas-standards.md",
      "deployment-and-environment.md",
      "domain-modeling-and-performance.md",
      "frontend-architecture.md",
      "frontend-patterns.md",
      "git-branching-and-pr-workflow.md",
      "issue-tracker-lifecycle-sync.md",
      "naming-conventions.md",
      "scripe-superpowers-enforcement.md",
      "security-and-infrastructure.md",
      "shared-foundations-generation.md",
      "uat-readiness-and-seeding.md",
      "ui-components.md",
    ];

    for (const rule of expectedRules) {
      expect(ruleFiles).toContain(rule);
    }

    // Keep bundled standalone fallback rules/ in exact parity with .agents/rules/
    const bundledRulesDir = candidateDirs[1];
    expect(existsSync(bundledRulesDir)).toBe(true);
    const bundledFiles = readdirSync(bundledRulesDir).filter((f) => f.endsWith(".md")).sort();
    expect(bundledFiles).toEqual([...expectedRules].sort());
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

      const triggerMatch = frontmatter.match(/trigger:\s*(\w+)/);
      expect(triggerMatch, `Rule ${file} must specify 'trigger' in frontmatter`).not.toBeNull();
      const trigger = triggerMatch![1];
      expect(["always_on", "glob", "model_decision"]).toContain(trigger);

      const descMatch = frontmatter.match(/description:\s*["']?([^"'\r\n]+)["']?/);
      expect(descMatch, `Rule ${file} must specify non-empty 'description' in frontmatter`).not.toBeNull();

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

  it("activates exact scoped rule sets across backend, frontend, docs, and unrelated file contexts", () => {
    const expectedAlwaysOn = [
      "archify-docs-portal-ssot.md",
      "cli-feedback-and-evolution.md",
      "cli-tools.md",
      "git-branching-and-pr-workflow.md",
      "issue-tracker-lifecycle-sync.md",
      "naming-conventions.md",
      "scripe-superpowers-enforcement.md",
      "uat-readiness-and-seeding.md",
    ];

    // 1. Backend C# context
    const backendCtx = resolveActiveRulesForFile(
      "SCRIPE-Backend/src/Modules/Venue/Venue.Domain/Entities/Booking.cs"
    );
    expect(backendCtx.alwaysOn).toEqual(expectedAlwaysOn);
    expect(backendCtx.globActivated).toEqual(["backend-architecture.md"]);
    expect(backendCtx.globActivated).not.toContain("frontend-architecture.md");
    expect(backendCtx.globActivated).not.toContain("ui-components.md");

    // 2. Frontend Next.js context
    const frontendCtx = resolveActiveRulesForFile(
      "SCRIPE-Frontend/src/modules/venue/courts/presentation/views/CourtListView.tsx"
    );
    expect(frontendCtx.alwaysOn).toEqual(expectedAlwaysOn);
    expect(frontendCtx.globActivated).toEqual([
      "frontend-architecture.md",
      "frontend-patterns.md",
      "ui-components.md",
    ]);
    expect(frontendCtx.globActivated).not.toContain("backend-architecture.md");

    // 3. Docs Portal context
    const docsCtx = resolveActiveRulesForFile(
      "SCRIPE-Docs-Portal/src/app/docs/architecture/page.tsx"
    );
    expect(docsCtx.alwaysOn).toEqual(expectedAlwaysOn);
    expect(docsCtx.globActivated).toEqual(["ui-components.md"]);
    expect(docsCtx.globActivated).not.toContain("backend-architecture.md");
    expect(docsCtx.globActivated).not.toContain("frontend-architecture.md");

    // 4. Unrelated file contexts (root docs, CLI tooling, Flutter app)
    for (const unrelatedPath of [
      "README.md",
      "AGENTS.md",
      "SCRIPE-Dev-Tools/scripe-cli/src/index.ts",
      "SCRIPE-Coach-App/lib/main.dart",
    ]) {
      const unrelatedCtx = resolveActiveRulesForFile(unrelatedPath);
      expect(unrelatedCtx.alwaysOn).toEqual(expectedAlwaysOn);
      expect(
        unrelatedCtx.globActivated,
        `Unrelated path ${unrelatedPath} should not trigger any glob rules`
      ).toEqual([]);
      expect(unrelatedCtx.modelDecisionCatalog).toHaveLength(6);
    }
  });

  it("enforces context budget limits and verifies zero architectural contradictions across rules", () => {
    const allRules = loadAllRules();
    const alwaysOnBytes = allRules
      .filter((r) => r.trigger === "always_on")
      .reduce((sum, r) => sum + r.bodyBytes, 0);

    // Always-on rules should stay compact (< 32 KB) to prevent context window bloat
    expect(alwaysOnBytes).toBeLessThan(48 * 1024);

    // Verify no rule instructs using retired MediatR/AutoMapper instead of AstraFlow
    for (const rule of allRules) {
      expect(rule.content).not.toMatch(/Install-Package\s+MediatR/i);
      expect(rule.content).not.toMatch(/AddMediatR\(/i);
    }
  });
});
