/**
 * Regression tests ensuring `scripe docs validate` and `scripe docs ci` are strictly
 * read-only by default (zero writes or deletes unless `--sync` is explicitly passed).
 */

import { existsSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const __dirname = dirname(fileURLToPath(import.meta.url));
const CLI_ROOT = resolve(__dirname, "..");
const SCRIPT = resolve(CLI_ROOT, "src/generators/docs-sync.ts");

const tempDirs: string[] = [];

function resolveTsxCli(): string {
  const req = createRequire(join(CLI_ROOT, "package.json"));
  const tsxPkgPath = req.resolve("tsx/package.json");
  const tsxPkg = req("tsx/package.json") as { bin: string };
  return join(dirname(tsxPkgPath), tsxPkg.bin);
}

function makeTempOut(): string {
  const dir = mkdtempSync(join(tmpdir(), "scripe-docs-ro-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("scripe docs validate/ci read-only safety", () => {
  it("never creates, modifies, or deletes files during --validate --json (even with --clean)", () => {
    const outDir = makeTempOut();
    const sentinelDir = join(outDir, "en");
    const sentinelFile = join(sentinelDir, "sentinel.md");
    mkdirSync(sentinelDir, { recursive: true });
    writeFileSync(sentinelFile, "# Keep me untouched\n", "utf-8");

    const run = spawnSync(
      process.execPath,
      [resolveTsxCli(), SCRIPT, "--validate", "--clean", "--json", "--out", outDir],
      { cwd: resolve(CLI_ROOT, "../.."), encoding: "utf-8" }
    );

    expect(run.status).toBe(0);
    const parsed = JSON.parse(run.stdout) as { stats: { totalPages: number }; orphaned: string[] };
    expect(parsed.stats.totalPages).toBeGreaterThan(0);
    expect(parsed.orphaned.some((f) => f.endsWith("sentinel.md"))).toBe(true);
    expect(readdirSync(sentinelDir)).toEqual(["sentinel.md"]);
    expect(readFileSync(sentinelFile, "utf-8")).toBe("# Keep me untouched\n");
  });

  it("writes zero files during --ci --json and exits 1 on drift", () => {
    const outDir = makeTempOut();
    const run = spawnSync(
      process.execPath,
      [resolveTsxCli(), SCRIPT, "--ci", "--json", "--out", outDir],
      { cwd: resolve(CLI_ROOT, "../.."), encoding: "utf-8" }
    );

    expect(run.status).toBe(1);
    expect(existsSync(join(outDir, "en"))).toBe(false);
    expect(readdirSync(outDir)).toEqual([]);
  });

  it("writes markdown files only when --sync is explicitly passed with --validate", () => {
    const outDir = makeTempOut();
    const run = spawnSync(
      process.execPath,
      [resolveTsxCli(), SCRIPT, "--validate", "--sync", "--no-readme", "--category", "architecture/overview", "--json", "--out", outDir],
      { cwd: resolve(CLI_ROOT, "../.."), encoding: "utf-8" }
    );

    expect(run.status).toBe(0);
    expect(existsSync(join(outDir, "en"))).toBe(true);
    const parsed = JSON.parse(run.stdout) as { created: Array<{ path: string }> };
    expect(parsed.created.length).toBeGreaterThan(0);
    expect(parsed.created.every((c) => existsSync(c.path))).toBe(true);
  });
});
