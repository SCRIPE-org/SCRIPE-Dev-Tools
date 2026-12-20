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
const COMMAND_FILE = resolve(CLI_ROOT, "src/commands/docs-sync.ts");
const STUDIO_DOCS_CONTROLLER = resolve(CLI_ROOT, "../scripe-studio/engine/src/controllers/docs.controller.ts");
const HAS_DOCS_PORTAL = existsSync(
  resolve(CLI_ROOT, "../../SCRIPE-Docs-Portal/src/data/content/registry.ts")
);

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

describe("scripe docs validate/ci read-only contract (standalone)", () => {
  it("keeps --validate and --ci read-only by default and gates writes on --sync", () => {
    const genSource = readFileSync(SCRIPT, "utf-8");
    expect(genSource).toContain("(OPT_VALIDATE && !OPT_SYNC)");
    expect(genSource).toContain("OPT_CI");
    expect(genSource).toContain("OPT_FAIL_ON_DRIFT    = OPT_CI && !hasFlag('--no-fail-on-drift')");
    expect(genSource).toContain("if (!IS_READ_ONLY && !OPT_OUT)");
    const cmdSource = readFileSync(COMMAND_FILE, "utf-8");
    expect(cmdSource).toContain("'--sync'");
    expect(cmdSource).toContain("'--no-fail-on-drift'");
    expect(cmdSource).toContain("'--out <dir>'");
    if (existsSync(STUDIO_DOCS_CONTROLLER)) {
      const studioSource = readFileSync(STUDIO_DOCS_CONTROLLER, "utf-8");
      expect(studioSource).toContain('if (b.failOnDrift === false) a.push("--no-fail-on-drift")');
    }
  });
});

describe.skipIf(!HAS_DOCS_PORTAL)("scripe docs validate/ci read-only safety", () => {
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
    const parsed = JSON.parse(run.stdout) as { created: unknown[]; changed: unknown[] };
    expect(parsed.created.length + parsed.changed.length).toBeGreaterThan(0);
    expect(existsSync(join(outDir, "en"))).toBe(false);
    expect(readdirSync(outDir)).toEqual([]);
  });

  it("writes markdown files only when --sync is explicitly passed with --validate", () => {
    const outDir = makeTempOut();
    const run = spawnSync(
      process.execPath,
      [resolveTsxCli(), SCRIPT, "--validate", "--sync", "--no-readme", "--category", "architecture/overview", "--json", "--out", outDir],
      {
        cwd: resolve(CLI_ROOT, "../.."),
        env: { ...process.env, STUDIO_ENGINE_PORT: "0" },
        encoding: "utf-8",
      }
    );

    expect(run.status).toBe(0);
    expect(existsSync(join(outDir, "en"))).toBe(true);
    const parsed = JSON.parse(run.stdout) as { created: Array<{ path: string }> };
    expect(parsed.created.length).toBeGreaterThan(0);
    expect(parsed.created.every((c) => existsSync(c.path))).toBe(true);
  });

  it("ignores out-of-scope commercial files on --ci --scope tech --fail-on-orphans and detects category README drift read-only", () => {
    const outDir = makeTempOut();
    const commFile = join(outDir, "en", "commercial-docs", "01-overview", "01-pitch.md");
    const techOrphan = join(outDir, "en", "technical-docs", "01-architecture", "99-commercial-integration.md");
    mkdirSync(dirname(commFile), { recursive: true });
    mkdirSync(dirname(techOrphan), { recursive: true });
    writeFileSync(commFile, "# Commercial page\n", "utf-8");
    writeFileSync(techOrphan, "# Orphaned tech page\n", "utf-8");

    const run = spawnSync(
      process.execPath,
      [resolveTsxCli(), SCRIPT, "--ci", "--scope", "tech", "--no-fail-on-drift", "--fail-on-orphans", "--json", "--out", outDir],
      { cwd: resolve(CLI_ROOT, "../.."), env: { ...process.env, STUDIO_ENGINE_PORT: "0" }, encoding: "utf-8" }
    );

    expect(run.status).toBe(1);
    const parsed = JSON.parse(run.stdout) as { orphaned: string[]; created: Array<{ path: string }> };
    expect(parsed.orphaned.some((f) => f.replace(/\\/g, "/").endsWith("commercial-docs/01-overview/01-pitch.md"))).toBe(false);
    expect(parsed.orphaned.some((f) => f.replace(/\\/g, "/").endsWith("technical-docs/01-architecture/99-commercial-integration.md"))).toBe(true);
    expect(parsed.created.some((c) => c.path.replace(/\\/g, "/").endsWith("/README.md"))).toBe(true);
    expect(existsSync(join(outDir, "en", "README.md"))).toBe(false);
  });
});
