/** Phase 12 — the quality toolchain is oxlint + Roslynator + CSharpier only. */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describeStep, formatPlan, gatePlan, lintPlan } from "../src/utils/quality-plan.js";

const SLN = "C:/My Repo/SCRIPE-Backend.slnx";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");

describe("quality plan", () => {
  it("lints TS with oxlint and C# with Roslynator", () => {
    const steps = lintPlan(undefined, { solutionFile: SLN });
    expect(steps.map((s) => s.kind)).toEqual(["oxlint", "oxlint", "roslynator"]);
    expect(describeStep(steps[0])).toBe("pnpm exec oxlint --quiet");
    expect(describeStep(steps[2])).toBe('dotnet roslynator analyze "C:/My Repo/SCRIPE-Backend.slnx" --severity-level warning');
  });

  it("--fix uses oxlint --fix and roslynator fix", () => {
    const steps = lintPlan(undefined, { fix: true, solutionFile: SLN });
    expect(describeStep(steps[0])).toBe("pnpm exec oxlint --fix --quiet");
    expect(steps[2].args.slice(0, 2)).toEqual(["roslynator", "fix"]);
  });

  it("formats C# with CSharpier (check vs write) and never invokes prettier/dotnet format", () => {
    expect(describeStep(formatPlan("backend", { check: true })[0])).toBe("dotnet csharpier check .");
    expect(describeStep(formatPlan("backend", {})[0])).toBe("dotnet csharpier format .");
    const all = [
      ...lintPlan(undefined, { solutionFile: SLN }), ...lintPlan(undefined, { fix: true, solutionFile: SLN }),
      ...formatPlan(undefined, {}), ...formatPlan(undefined, { check: true }),
      ...gatePlan({ solutionFile: SLN }).lint, ...gatePlan({ solutionFile: SLN }).format,
    ].map(describeStep).join("\n");
    expect(all).not.toMatch(/prettier|eslint|dotnet format/);
  });

  it("scopes to a single target", () => {
    expect(lintPlan("docs", { solutionFile: SLN })).toHaveLength(1);
    expect(lintPlan("docs", { solutionFile: SLN })[0].root).toBe("docs");
  });

  it("gate is strict: error severity, CSharpier check unless fix", () => {
    const g = gatePlan({ solutionFile: SLN });
    expect(g.lint[2].args).toContain("error");
    expect(g.format).toHaveLength(1);
    expect(g.format[0].args[1]).toBe("check");
    expect(gatePlan({ solutionFile: SLN, fix: true }).format[0].args[1]).toBe("format");
  });
});

describe("dependency hygiene", () => {
  function walk(dir: string, out: string[] = []): string[] {
    for (const e of readdirSync(dir)) {
      const p = join(dir, e);
      if (statSync(p).isDirectory()) walk(p, out);
      else if (p.endsWith(".ts")) out.push(p);
    }
    return out;
  }
  it("CLI sources do not import inquirer, ora, prettier or eslint", () => {
    const offenders = walk(join(root, "src"))
      .filter((f) => /(from|import\()\s*["'](inquirer|ora|prettier|eslint)["'/]/.test(readFileSync(f, "utf8")))
      .map((f) => f.replace(root, ""));
    expect(offenders).toEqual([]);
  });
  it("CLI package.json has no inquirer/ora/prettier/eslint", () => {
    const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
    const all = { ...pkg.dependencies, ...pkg.devDependencies };
    for (const dep of ["inquirer", "ora", "prettier", "eslint"]) expect(all[dep]).toBeUndefined();
    expect(all["@clack/prompts"]).toBeDefined();
  });
});
