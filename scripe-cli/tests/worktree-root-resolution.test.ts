import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  findProjectRoot,
  loadConfig,
  setActiveCwdOverride,
} from "../src/config/scripe-config.js";
import { formatPlan } from "../src/utils/quality-plan.js";

const tempDirs: string[] = [];
const originalCwd = process.cwd();
const originalScripeRoot = process.env.SCRIPE_ROOT;

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function writeMinimalConfig(root: string): void {
  writeFileSync(
    join(root, "scripe.config.json"),
    JSON.stringify({
      backend: {
        root: "./SCRIPE-Backend",
        solutionFile: "SCRIPE-Backend.slnx",
        modulesDir: "src/Modules",
        hostDir: "src/Host/API",
        coreDir: "src/Core",
      },
      frontend: {
        root: "./SCRIPE-Frontend",
        modulesDir: "src/modules",
        appDir: "src/routes",
        coreDir: "src/core",
        localesDir: "src/locales",
      },
      docs: {
        root: "./SCRIPE-Docs-Portal",
        contentDir: "src/data/content",
        localesDir: "src/locales",
      },
      defaults: { targetFramework: "net10.0", languages: ["en", "ar"] },
    }),
    "utf-8"
  );
}

afterEach(() => {
  setActiveCwdOverride(null);
  process.chdir(originalCwd);
  if (originalScripeRoot === undefined) delete process.env.SCRIPE_ROOT;
  else process.env.SCRIPE_ROOT = originalScripeRoot;
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("worktree-aware root resolution", () => {
  it("resolves normal monorepo root with scripe.config.json", () => {
    const root = makeTempDir("scripe-monorepo-");
    writeMinimalConfig(root);
    mkdirSync(join(root, "SCRIPE-Frontend", "src", "modules"), { recursive: true });
    writeFileSync(join(root, "SCRIPE-Frontend", "package.json"), "{}");
    writeFileSync(join(root, "SCRIPE-Frontend", "vite.config.ts"), "");
    process.chdir(join(root, "SCRIPE-Frontend"));

    const config = loadConfig();
    expect(config.rootDir).toBe(resolve(root));
    expect(config.isIsolatedWorktree).toBeUndefined();
    expect(config.paths.frontend.root).toBe(resolve(root, "SCRIPE-Frontend"));
  });

  it("supports explicit SCRIPE_ROOT and --cwd overrides and fails closed on missing directory", () => {
    const root = makeTempDir("scripe-override-");
    writeMinimalConfig(root);
    process.env.SCRIPE_ROOT = root;
    expect(findProjectRoot().rootDir).toBe(resolve(root));

    const other = makeTempDir("scripe-cwd-");
    writeMinimalConfig(other);
    setActiveCwdOverride(other);
    expect(findProjectRoot().rootDir).toBe(resolve(other));

    expect(() => setActiveCwdOverride(join(other, "does-not-exist"))).toThrow(/does not exist/i);
    expect(() => findProjectRoot(join(other, "missing-dir"))).toThrow(/does not exist/i);
  });

  it("detects isolated SCRIPE-Frontend worktree without enclosing scripe.config.json", () => {
    const fe = makeTempDir("scripe-fe-wt-");
    mkdirSync(join(fe, "src", "modules"), { recursive: true });
    writeFileSync(join(fe, "package.json"), "{}");
    writeFileSync(join(fe, "vite.config.ts"), "");
    delete process.env.SCRIPE_ROOT;
    process.chdir(join(fe, "src", "modules"));

    const config = loadConfig();
    expect(config.isIsolatedWorktree).toBe(true);
    expect(config.isolatedTarget).toBe("frontend");
    expect(config.rootDir).toBe(resolve(fe));
    expect(config.paths.frontend.root).toBe(resolve(fe));
    expect(config.paths.frontend.modulesDir).toBe(resolve(fe, "src", "modules"));
  });

  it("detects isolated SCRIPE-Backend worktree and overrides solutionFile", () => {
    const be = makeTempDir("scripe-be-wt-");
    mkdirSync(join(be, "src", "Host", "API"), { recursive: true });
    writeFileSync(join(be, "SCRIPE-Backend.slnx"), "<Solution />");
    delete process.env.SCRIPE_ROOT;
    process.chdir(join(be, "src", "Host", "API"));

    const config = loadConfig();
    expect(config.isIsolatedWorktree).toBe(true);
    expect(config.isolatedTarget).toBe("backend");
    expect(config.paths.backend.root).toBe(resolve(be));
    expect(config.paths.backend.solutionFile).toBe(resolve(be, "SCRIPE-Backend.slnx"));
  });

  it("detects isolated SCRIPE-Docs-Portal worktree", () => {
    const docs = makeTempDir("scripe-docs-wt-");
    mkdirSync(join(docs, "src", "data"), { recursive: true });
    writeFileSync(join(docs, "package.json"), "{}");
    writeFileSync(join(docs, "next.config.ts"), "");
    delete process.env.SCRIPE_ROOT;
    process.chdir(docs);

    const config = loadConfig();
    expect(config.isIsolatedWorktree).toBe(true);
    expect(config.isolatedTarget).toBe("docs");
    expect(config.paths.docs.root).toBe(resolve(docs));
  });

  it("supports custom global or local-tool csharpier invocation in formatPlan", () => {
    const steps = formatPlan("backend", {
      check: true,
      csharpierCmd: { command: "csharpier", argsPrefix: [] },
    });
    expect(steps).toHaveLength(1);
    expect(steps[0].command).toBe("csharpier");
    expect(steps[0].args).toEqual(["check", "."]);

    const localSteps = formatPlan("backend", {
      check: false,
      csharpierCmd: { command: "dotnet", argsPrefix: ["tool", "run", "csharpier"] },
    });
    expect(localSteps[0].command).toBe("dotnet");
    expect(localSteps[0].args).toEqual(["tool", "run", "csharpier", "format", "."]);
  });
});
