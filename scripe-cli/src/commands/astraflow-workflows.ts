/**
 * scripe astraflow: workflows built on top of the AstraFlow CLI.
 *
 *   baseline [name] [path]   save a JSON report as a named baseline (.scripe/astraflow/baselines)
 *   baselines                list saved baselines
 *   compare [name] [path]    report now, then `astraflow diff` against the baseline
 *   export [path] --out dir  every output format + both graph formats + scan, in one go
 *   doctor                   verify tool, package family and project wiring
 *
 * Notes validated against the AstraFlow CLI 2.4.7 package:
 *  - report/inspect/scan/validate default to JSON; the default path is the current directory.
 *  - diff compares `<section>:<id>` sets, and item ids embed line numbers (`File.cs:42:request-handler`),
 *    so inserting a line above a handler shows up as removed+added. Treat large diffs accordingly.
 *  - validate exits 1 only when the target path is missing or a .json target is not valid JSON.
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "fs";
import { join, relative, resolve } from "path";
import { spawnSync } from "child_process";
import chalk from "chalk";
import { loadConfig } from "../config/scripe-config.js";
import * as print from "../utils/printer.js";

const TOOL_COMMAND = "astraflow";

// ─── Types ───────────────────────────────────────────────────────

export interface AstraFlowReportItem { id: string; type: string; source: string; detail?: string | null }
export interface AstraFlowReportSection { name: string; items: AstraFlowReportItem[] }
export interface AstraFlowReportFinding { code: string; severity: string; subject: string; message: string }
export interface AstraFlowReport {
  command: string; timestamp: string; path: string; status: string;
  sections: AstraFlowReportSection[]; findings: AstraFlowReportFinding[];
}

export type DoctorStatus = "ok" | "warn" | "fail";
export interface DoctorCheck { id: string; title: string; status: DoctorStatus; message: string; fix?: string }

// ─── Pure helpers (unit-tested) ──────────────────────────────────

const BASELINE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

export function validateBaselineName(name: string): string {
  if (!BASELINE_NAME.test(name)) {
    throw new Error(`Invalid baseline name "${name}". Use letters, digits, dot, dash or underscore (max 64).`);
  }
  return name;
}

/** Counts per section and findings per severity: used for CLI and Studio summaries. */
export function summarizeReport(report: AstraFlowReport): {
  sections: Record<string, number>; total: number; findings: Record<string, number>;
} {
  const sections: Record<string, number> = {};
  let total = 0;
  for (const s of report.sections ?? []) {
    sections[s.name] = s.items.length;
    total += s.items.length;
  }
  const findings: Record<string, number> = {};
  for (const f of report.findings ?? []) findings[f.severity] = (findings[f.severity] ?? 0) + 1;
  return { sections, total, findings };
}

/** The AstraFlow package family must move in lockstep: returns the distinct versions if it does not. */
export function checkPackageLockstep(packages: Record<string, string>): { ok: boolean; versions: string[] } {
  const versions = [...new Set(Object.values(packages))].sort();
  return { ok: versions.length <= 1, versions };
}

/** AstraFlow PackageReference entries that carry their own Version (breaks central package management). */
export function findHardcodedAstraFlowVersions(csproj: string): string[] {
  const out: string[] = [];
  const re = /<PackageReference\s+([^>]*?)\/?>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(csproj)) !== null) {
    const attrs = m[1];
    const include = /Include="(AstraFlow[^"]*)"/.exec(attrs);
    if (include && /\sVersion="/.test(` ${attrs}`)) out.push(include[1]);
  }
  return out;
}

/** True when AstraFlow.Generators is referenced without PrivateAssets="all" (causes CS0121 in dependents). */
export function generatorsMissingPrivateAssets(csproj: string): boolean {
  const block = /<PackageReference\s+[^>]*Include="AstraFlow\.Generators"[^>]*?(\/>|>[\s\S]*?<\/PackageReference>)/.exec(csproj);
  if (!block) return false;
  return !/PrivateAssets="all"|<PrivateAssets>\s*all\s*<\/PrivateAssets>/i.test(block[0]);
}

// ─── Process + filesystem helpers ────────────────────────────────

function capture(args: string[], cwd: string): { status: number; stdout: string; stderr: string } {
  const r = spawnSync(TOOL_COMMAND, args, { cwd, encoding: "utf8", shell: false, maxBuffer: 256 * 1024 * 1024 });
  if (r.error) return { status: 127, stdout: "", stderr: r.error.message };
  return { status: r.status ?? 1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

function baselinesDir(rootDir: string): string {
  return join(rootDir, ".scripe", "astraflow", "baselines");
}

function backendDir(rootDir: string): string {
  return join(rootDir, "SCRIPE-Backend");
}

function resolveTarget(rootDir: string, path?: string): string {
  return path ? resolve(rootDir, path) : backendDir(rootDir);
}

function walk(dir: string, ext: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    if (name === "bin" || name === "obj" || name === "node_modules" || name === ".git") continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, ext, out);
    else if (full.endsWith(ext)) out.push(full);
  }
  return out;
}

function parseReport(json: string): AstraFlowReport {
  return JSON.parse(json) as AstraFlowReport;
}

function requireTool(): boolean {
  const probe = spawnSync(TOOL_COMMAND, ["--help"], { encoding: "utf8", shell: false });
  if (probe.error || probe.status !== 0) {
    print.error("AstraFlow CLI is not installed. Run: scripe astraflow install");
    process.exitCode = 1;
    return false;
  }
  return true;
}

// ─── baseline / baselines ────────────────────────────────────────

export interface BaselineInfo { name: string; file: string; createdAt: string; items: number; sections: Record<string, number> }

export function listBaselines(rootDir: string): BaselineInfo[] {
  const dir = baselinesDir(rootDir);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => {
      const file = join(dir, f);
      try {
        const report = parseReport(readFileSync(file, "utf8"));
        const s = summarizeReport(report);
        return { name: f.replace(/\.json$/, ""), file, createdAt: report.timestamp, items: s.total, sections: s.sections };
      } catch {
        return { name: f.replace(/\.json$/, ""), file, createdAt: "", items: 0, sections: {} };
      }
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function astraflowBaselineCommand(
  name: string | undefined, path: string | undefined, opts: { json?: boolean },
): Promise<void> {
  if (!requireTool()) return;
  const { rootDir } = loadConfig();
  let baseline: string;
  try { baseline = validateBaselineName(name ?? "baseline"); } catch (e) { print.error((e as Error).message); process.exitCode = 1; return; }

  const target = resolveTarget(rootDir, path);
  const r = capture(["report", target, "-o", "json"], rootDir);
  if (r.status !== 0) { print.error(r.stderr || "astraflow report failed"); process.exitCode = r.status; return; }

  const dir = baselinesDir(rootDir);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${baseline}.json`);
  writeFileSync(file, r.stdout, "utf8");
  const s = summarizeReport(parseReport(r.stdout));

  if (opts.json) { console.log(JSON.stringify({ name: baseline, file, ...s }, null, 2)); return; }
  print.header("AstraFlow Baseline Saved", "");
  print.kv("Name", baseline);
  print.kv("File", relative(rootDir, file));
  for (const [section, count] of Object.entries(s.sections)) print.kv(section, String(count));
  print.done(`${s.total} items recorded`);
}

export async function astraflowBaselinesCommand(opts: { json?: boolean }): Promise<void> {
  const { rootDir } = loadConfig();
  const list = listBaselines(rootDir);
  if (opts.json) { console.log(JSON.stringify(list, null, 2)); return; }
  print.header("AstraFlow Baselines", "");
  if (list.length === 0) { print.info("No baselines yet. Run: scripe astraflow baseline"); return; }
  for (const b of list) print.kv(b.name, `${b.items} items, ${b.createdAt || "unknown date"}`);
}

// ─── compare ─────────────────────────────────────────────────────

export interface CompareResult { status: string; added: string[]; removed: string[]; baseline: string }

export async function astraflowCompareCommand(
  name: string | undefined, path: string | undefined,
  opts: { output?: string; failOnChange?: boolean; json?: boolean },
): Promise<void> {
  if (!requireTool()) return;
  const { rootDir } = loadConfig();
  let baseline: string;
  try { baseline = validateBaselineName(name ?? "baseline"); } catch (e) { print.error((e as Error).message); process.exitCode = 1; return; }

  const baselineFile = join(baselinesDir(rootDir), `${baseline}.json`);
  if (!existsSync(baselineFile)) { print.error(`Baseline "${baseline}" not found. Run: scripe astraflow baseline ${baseline}`); process.exitCode = 1; return; }

  const now = capture(["report", resolveTarget(rootDir, path), "-o", "json"], rootDir);
  if (now.status !== 0) { print.error(now.stderr || "astraflow report failed"); process.exitCode = now.status; return; }

  const tmpDir = join(rootDir, ".scripe", "astraflow", "tmp");
  mkdirSync(tmpDir, { recursive: true });
  const currentFile = join(tmpDir, "current.json");
  writeFileSync(currentFile, now.stdout, "utf8");

  const asJson = capture(["diff", baselineFile, currentFile, "-o", "json"], rootDir);
  if (asJson.status !== 0) { print.error(asJson.stderr || "astraflow diff failed"); process.exitCode = asJson.status; return; }
  const diff = parseReport(asJson.stdout);
  const added = diff.sections.find((s) => s.name === "added")?.items.map((i) => i.id) ?? [];
  const removed = diff.sections.find((s) => s.name === "removed")?.items.map((i) => i.id) ?? [];
  const result: CompareResult = { status: diff.status, added, removed, baseline };

  if (opts.json) {
    console.log(JSON.stringify(result, null, 2));
  } else if (opts.output && opts.output !== "json") {
    const formatted = capture(["diff", baselineFile, currentFile, "-o", opts.output], rootDir);
    console.log(formatted.stdout);
  } else {
    print.header(`AstraFlow Compare vs "${baseline}"`, "");
    print.kv("Status", result.status === "ok" ? chalk.green("no changes") : chalk.yellow("changed"));
    print.kv("Added", String(added.length));
    print.kv("Removed", String(removed.length));
    if (added.length) print.bulletList(added.slice(0, 15));
    if (removed.length) print.bulletList(removed.slice(0, 15).map((r) => chalk.dim(`- ${r}`)));
    print.info("Item ids contain line numbers, so edits above a handler appear as removed + added.");
  }
  if (opts.failOnChange && result.status !== "ok") process.exitCode = 1;
}

// ─── export ──────────────────────────────────────────────────────

export interface ExportEntry { file: string; command: string; ok: boolean; bytes: number }

export async function astraflowExportCommand(
  path: string | undefined, opts: { out?: string; json?: boolean },
): Promise<void> {
  if (!requireTool()) return;
  const { rootDir } = loadConfig();
  const target = resolveTarget(rootDir, path);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const outDir = resolve(rootDir, opts.out ?? join("reports", "astraflow", stamp));
  mkdirSync(outDir, { recursive: true });

  const jobs: { file: string; args: string[] }[] = [
    { file: "report.json", args: ["report", target, "-o", "json"] },
    { file: "report.md", args: ["report", target, "-o", "markdown"] },
    { file: "report.sarif", args: ["report", target, "-o", "sarif"] },
    { file: "report.txt", args: ["report", target, "-o", "text"] },
    { file: "graph.mmd", args: ["graph", target, "--format", "mermaid", "--direction", "TB", "--cluster"] },
    { file: "graph.dot", args: ["graph", target, "--format", "dot", "--cluster"] },
    { file: "graph.canvas.json", args: ["graph", target, "--format", "canvas-json"] },
    { file: "scan.json", args: ["scan", target, "-o", "json"] },
    { file: "validate.json", args: ["validate", target, "-o", "json"] },
  ];

  const entries: ExportEntry[] = [];
  for (const job of jobs) {
    const r = capture(job.args, rootDir);
    const ok = r.status === 0;
    writeFileSync(join(outDir, job.file), ok || r.stdout ? r.stdout : r.stderr, "utf8");
    entries.push({ file: job.file, command: `astraflow ${job.args.join(" ")}`, ok, bytes: Buffer.byteLength(r.stdout) });
  }

  if (opts.json) { console.log(JSON.stringify({ outDir, entries }, null, 2)); }
  else {
    print.header("AstraFlow Export", "");
    print.kv("Folder", relative(rootDir, outDir));
    for (const e of entries) print.kv(e.file, `${e.ok ? chalk.green("ok") : chalk.red("failed")}  ${print.formatBytes(e.bytes)}`);
  }
  if (entries.some((e) => !e.ok)) process.exitCode = 1;
}

// ─── doctor ──────────────────────────────────────────────────────

function installedVersion(rootDir: string): string | null {
  const r = spawnSync("dotnet", ["tool", "list", "--global"], { cwd: rootDir, encoding: "utf8", shell: false });
  if (r.status !== 0) return null;
  for (const line of (r.stdout ?? "").split(/\r?\n/)) {
    const cols = line.trim().split(/\s+/);
    if (cols.length >= 2 && cols[0].toLowerCase() === "astraflow.cli") return cols[1];
  }
  return null;
}

export function runDoctor(rootDir: string, pinned: Record<string, string>): DoctorCheck[] {
  const checks: DoctorCheck[] = [];

  const sdk = spawnSync("dotnet", ["--version"], { encoding: "utf8", shell: false });
  checks.push(sdk.status === 0
    ? { id: "dotnet-sdk", title: ".NET SDK", status: "ok", message: `dotnet ${String(sdk.stdout).trim()}` }
    : { id: "dotnet-sdk", title: ".NET SDK", status: "fail", message: "dotnet was not found on PATH", fix: "Install the .NET 10 SDK" });

  const cli = installedVersion(rootDir);
  const pinnedCli = pinned["AstraFlow.Cli"] ?? null;
  if (!cli) {
    checks.push({ id: "cli-installed", title: "AstraFlow CLI", status: "fail", message: "Not installed", fix: "scripe astraflow install" });
  } else if (pinnedCli && cli !== pinnedCli) {
    checks.push({ id: "cli-installed", title: "AstraFlow CLI", status: "warn", message: `Installed ${cli}, pinned ${pinnedCli}`, fix: "scripe astraflow update" });
  } else {
    checks.push({ id: "cli-installed", title: "AstraFlow CLI", status: "ok", message: `Installed ${cli}${pinnedCli ? " (matches pin)" : ""}` });
  }

  const lock = checkPackageLockstep(pinned);
  checks.push(Object.keys(pinned).length === 0
    ? { id: "package-pins", title: "Central package versions", status: "fail", message: "No AstraFlow versions in SCRIPE-Backend/Directory.Packages.props", fix: "Add AstraFlow PackageVersion entries" }
    : lock.ok
      ? { id: "package-pins", title: "Package family lockstep", status: "ok", message: `${Object.keys(pinned).length} packages, all ${lock.versions[0]}` }
      : { id: "package-pins", title: "Package family lockstep", status: "fail", message: `Mixed versions: ${lock.versions.join(", ")}`, fix: "Align every AstraFlow PackageVersion to one version" });

  const csprojs = walk(backendDir(rootDir), ".csproj");
  const hardcoded: string[] = [];
  const unscopedGenerators: string[] = [];
  for (const file of csprojs) {
    const text = readFileSync(file, "utf8");
    const bad = findHardcodedAstraFlowVersions(text);
    if (bad.length) hardcoded.push(`${relative(rootDir, file)} (${bad.join(", ")})`);
    if (generatorsMissingPrivateAssets(text)) unscopedGenerators.push(relative(rootDir, file));
  }
  checks.push(hardcoded.length === 0
    ? { id: "cpm", title: "Central package management", status: "ok", message: `${csprojs.length} projects, no hardcoded AstraFlow versions` }
    : { id: "cpm", title: "Central package management", status: "fail", message: `${hardcoded.length} project(s) pin their own version: ${hardcoded.slice(0, 3).join("; ")}`, fix: "Remove Version= from the PackageReference and keep it in Directory.Packages.props" });
  checks.push(unscopedGenerators.length === 0
    ? { id: "generators", title: "Generator isolation", status: "ok", message: "AstraFlow.Generators is scoped with PrivateAssets=all everywhere it is used" }
    : { id: "generators", title: "Generator isolation", status: "fail", message: `Missing PrivateAssets="all" in ${unscopedGenerators.join(", ")}`, fix: 'Add OutputItemType="Analyzer" ReferenceOutputAssembly="false" PrivateAssets="all"' });

  if (cli) {
    const scan = capture(["scan", backendDir(rootDir), "-o", "json"], rootDir);
    if (scan.status === 0) {
      const found = summarizeReport(parseReport(scan.stdout)).total;
      checks.push(found === 0
        ? { id: "legacy", title: "Legacy MediatR / AutoMapper usage", status: "ok", message: "None found" }
        : { id: "legacy", title: "Legacy MediatR / AutoMapper usage", status: "warn", message: `${found} file(s) still reference MediatR or AutoMapper`, fix: "scripe astraflow scan -o markdown" });
    }
  }
  return checks;
}

export async function astraflowDoctorCommand(opts: { json?: boolean }): Promise<void> {
  const { rootDir } = loadConfig();
  const propsFile = join(backendDir(rootDir), "Directory.Packages.props");
  const pinned: Record<string, string> = {};
  if (existsSync(propsFile)) {
    const re = /<PackageVersion\s+Include="(AstraFlow[^"]*)"\s+Version="([^"]+)"/g;
    const xml = readFileSync(propsFile, "utf8");
    let m: RegExpExecArray | null;
    while ((m = re.exec(xml)) !== null) pinned[m[1]] = m[2];
  }
  const checks = runDoctor(rootDir, pinned);
  if (opts.json) { console.log(JSON.stringify({ checks }, null, 2)); }
  else {
    print.header("AstraFlow Doctor", "");
    for (const c of checks) {
      const icon = c.status === "ok" ? chalk.green("PASS") : c.status === "warn" ? chalk.yellow("WARN") : chalk.red("FAIL");
      console.log(`  ${icon}  ${c.title}: ${c.message}`);
      if (c.fix && c.status !== "ok") console.log(chalk.dim(`        fix: ${c.fix}`));
    }
  }
  if (checks.some((c) => c.status === "fail")) process.exitCode = 1;
}
