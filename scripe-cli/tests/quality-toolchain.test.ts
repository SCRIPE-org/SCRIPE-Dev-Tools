/** Phase 12 — the quality toolchain is oxlint + Roslynator + CSharpier only. */
import { afterAll, describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describeStep, formatPlan, gatePlan, lintPlan } from "../src/utils/quality-plan.js";

const SLN = "C:/My Repo/SCRIPE-Backend.slnx";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const distBin = join(root, "dist", "bin", "scripe.js");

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

  it("emits 0 steps for changed targets with 0 files instead of falling back to '.'", () => {
    const formatSteps = formatPlan(undefined, {
      check: true,
      changedFiles: { frontend: [], docs: [], backend: [] },
    });
    expect(formatSteps).toEqual([]);

    const gate = gatePlan({
      solutionFile: SLN,
      changedFiles: { frontend: [], docs: [], backend: [] },
    });
    expect(gate.lint).toHaveLength(1); // Roslynator solution check only
    expect(gate.lint[0].kind).toBe("roslynator");
    expect(gate.format).toEqual([]);
  });

  it("scopes CSharpier and oxlint to explicit changed files and batches large PR diffs cleanly", () => {
    const single = formatPlan("backend", {
      check: true,
      changedFiles: { backend: ["src/A.cs", "src/B.csproj"] },
    });
    expect(single).toHaveLength(1);
    expect(describeStep(single[0])).toBe("dotnet csharpier check src/A.cs src/B.csproj");

    const manyCsFiles = Array.from({ length: 130 }, (_, i) => `src/Modules/Academy/File${i}.cs`);
    const batched = formatPlan("backend", {
      check: false,
      changedFiles: { backend: manyCsFiles },
      maxFilesPerBatch: 50,
    });
    expect(batched).toHaveLength(3);
    expect(batched.map((s) => s.id)).toEqual([
      "backend-csharpier-1",
      "backend-csharpier-2",
      "backend-csharpier-3",
    ]);
    expect(batched.flatMap((s) => s.args.slice(2))).toEqual(manyCsFiles);

    const scopedGate = gatePlan({
      solutionFile: SLN,
      changedFiles: {
        frontend: ["src/routes/index.tsx"],
        docs: [],
        backend: ["src/A.cs"],
      },
    });
    expect(scopedGate.lint.map((s) => describeStep(s))).toEqual([
      "pnpm exec oxlint --quiet src/routes/index.tsx",
      `dotnet roslynator analyze "${SLN}" --severity-level error`,
    ]);
    expect(describeStep(scopedGate.format[0])).toBe("dotnet csharpier check src/A.cs");
  });

  it("treats 'all' as all targets and rejects invalid target names", () => {
    const allLint = lintPlan("all", { solutionFile: SLN });
    expect(allLint.map((s) => s.kind)).toEqual(["oxlint", "oxlint", "roslynator"]);

    const allFmt = formatPlan("all", { check: true });
    expect(allFmt.map((s) => s.kind)).toEqual(["oxlint", "oxlint", "csharpier"]);

    expect(() => formatPlan("invalid-target" as any, {})).toThrow(/Invalid target/);
    expect(() => lintPlan("invalid-target" as any, { solutionFile: SLN })).toThrow(/Invalid target/);
  });

  it("emits oxfmt steps when oxfmtTargets is enabled for frontend or docs", () => {
    const checkSteps = formatPlan("frontend", {
      check: true,
      oxfmtTargets: { frontend: true },
    });
    expect(checkSteps.map((s) => describeStep(s))).toEqual(["pnpm exec oxfmt --check ."]);

    const writeSteps = formatPlan("frontend", {
      check: false,
      oxfmtTargets: { frontend: true },
      changedFiles: { frontend: ["src/routes/index.tsx"] },
    });
    expect(writeSteps.map((s) => describeStep(s))).toEqual([
      "pnpm exec oxlint --fix --quiet src/routes/index.tsx",
      "pnpm exec oxfmt src/routes/index.tsx",
    ]);

    const gate = gatePlan({ solutionFile: SLN, oxfmtTargets: { frontend: true, docs: true } });
    expect(gate.format.map((s) => describeStep(s))).toEqual([
      "pnpm exec oxfmt --check .",
      "pnpm exec oxfmt --check .",
      "dotnet csharpier check .",
    ]);
  });

  it("supports explicit mobile Dart formatting and analysis", () => {
    expect(describeStep(formatPlan("mobile", {})[0])).toBe("dart format lib test");
    expect(describeStep(formatPlan("mobile", { check: true })[0])).toBe("dart format --output=none --set-exit-if-changed lib test");
    expect(describeStep(lintPlan("mobile", { solutionFile: SLN })[0])).toBe("dart analyze --no-fatal-warnings");
  });
});

describe("compiled CLI --changed & --base behavior", () => {
  const fixtureRoot = mkdtempSync(join(tmpdir(), "scripe-qt-fixture-"));
  const backendFixture = join(fixtureRoot, "SCRIPE-Backend");
  const frontendFixture = join(fixtureRoot, "SCRIPE-Frontend");

  mkdirSync(join(backendFixture, "src", "Core"), { recursive: true });
  mkdirSync(join(frontendFixture, "src"), { recursive: true });
  writeFileSync(
    join(fixtureRoot, "scripe.config.json"),
    JSON.stringify({
      backend: {
        root: "SCRIPE-Backend",
        solutionFile: "SCRIPE-Backend.slnx",
        modulesDir: "src/Modules",
        hostDir: "src/Host/API",
        coreDir: "src/Core",
      },
      frontend: {
        root: "SCRIPE-Frontend",
        modulesDir: "src/modules",
        appDir: "src/routes",
        coreDir: "src/core",
        localesDir: "src/locales",
      },
      defaults: { targetFramework: "net10.0", languages: ["en", "ar"] },
    }),
  );
  writeFileSync(join(backendFixture, "src", "Core", "Marker.cs"), "namespace Core;\n");
  writeFileSync(join(frontendFixture, "src", "index.ts"), "export {};\n");
  for (const dir of [frontendFixture, backendFixture]) {
    execFileSync("git", ["init"], { cwd: dir, stdio: "ignore" });
    execFileSync("git", ["config", "user.email", "test@scripe.local"], { cwd: dir, stdio: "ignore" });
    execFileSync("git", ["config", "user.name", "Test"], { cwd: dir, stdio: "ignore" });
    execFileSync("git", ["add", "-A"], { cwd: dir, stdio: "ignore" });
    execFileSync("git", ["commit", "-m", "init"], { cwd: dir, stdio: "ignore" });
  }

  afterAll(() => {
    rmSync(fixtureRoot, { recursive: true, force: true });
  });

  function runCli(args: string[]): { status: number; stdout: string; stderr: string } {
    try {
      const stdout = execFileSync(process.execPath, [distBin, ...args], {
        cwd: fixtureRoot,
        encoding: "utf-8",
        stdio: ["ignore", "pipe", "pipe"],
      });
      return { status: 0, stdout, stderr: "" };
    } catch (err: any) {
      return {
        status: err.status ?? 1,
        stdout: err.stdout?.toString?.() ?? "",
        stderr: err.stderr?.toString?.() ?? "",
      };
    }
  }

  it("previews PR-scoped backend CSharpier batches in --dry-run mode", () => {
    const res = runCli([
      "format",
      "backend",
      "--check",
      "--changed",
      "--base",
      "HEAD",
      "--dry-run",
    ]);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain("FORMAT CODE QUALITY DRY-RUN PREVIEW");
    expect(res.stdout).toContain("backend (HEAD)");
  });

  it("rejects unsafe --base refs with non-zero exit code", () => {
    const res = runCli([
      "format",
      "backend",
      "--check",
      "--changed",
      "--base",
      "--exec=evil",
      "--dry-run",
    ]);
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain("cannot start with '-'");

    const checkRes = runCli([
      "check",
      "--quick",
      "--changed",
      "--base",
      "nonexistent/branch-xyz",
      "--json",
    ]);
    expect(checkRes.status).not.toBe(0);
    const parsed = JSON.parse(checkRes.stdout);
    expect(parsed.passed).toBe(false);
    expect(parsed.error).toContain("was not found");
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
