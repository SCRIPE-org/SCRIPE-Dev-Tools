/**
 * scripe astraflow: manage and call the AstraFlow CLI (`AstraFlow.Cli`, tool command `astraflow`).
 *
 * Lifecycle:  install | update | uninstall | status | versions
 * Passthrough (maps 1:1 to the real AstraFlow CLI): inspect | validate | report | diff | graph | scan
 * Escape hatch: run -- <raw astraflow args>
 *
 * Project commands require matching central and local tool pins.
 * Standalone global installs and updates require an explicit stable version.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { dirname, join, resolve } from "path";
import { spawnSync } from "child_process";
import chalk from "chalk";
import { loadConfig } from "../config/scripe-config.js";
import * as print from "../utils/printer.js";

export const ASTRAFLOW_TOOL_PACKAGE = "AstraFlow.Cli";
export const ASTRAFLOW_TOOL_COMMAND = "astraflow";

/** Subcommands that map 1:1 onto the real AstraFlow CLI. */
export const ASTRAFLOW_PASSTHROUGH = ["inspect", "validate", "report", "diff", "graph", "scan"] as const;
export type AstraFlowPassthrough = (typeof ASTRAFLOW_PASSTHROUGH)[number];

export type AstraFlowOutput = "json" | "markdown" | "sarif" | "text";

export interface AstraFlowCallOptions {
  detail?: boolean;
  output?: string;
  format?: string;
  f?: string;
  direction?: string;
  cluster?: boolean;
  dryRun?: boolean;
  json?: boolean;
  /** Write the tool's stdout to this file instead of the terminal. */
  out?: string;
  style?: "relational" | "pipeline" | "events" | string;
  groupBy?: "module" | "feature" | string;
  "group-by"?: "module" | "feature" | string;
  outputFile?: string;
  "output-file"?: string;
  o?: string;
}

// ─── Pure helpers (unit-tested) ──────────────────────────────────

/** Parse `dotnet tool list` output and return the installed AstraFlow.Cli version, if any. */
export function parseToolListVersion(output: string): string | null {
  for (const line of output.split(/\r?\n/)) {
    const cols = line.trim().split(/\s+/);
    if (cols.length >= 2 && cols[0].toLowerCase() === ASTRAFLOW_TOOL_PACKAGE.toLowerCase()) {
      return cols[1];
    }
  }
  return null;
}

/** Extract every pinned AstraFlow* PackageVersion from a Directory.Packages.props document. */
export function parsePinnedAstraFlowVersions(xml: string): Record<string, string> {
  const result: Record<string, string> = {};
  // Read literal central package entries, independent of attribute order.
  const active = xml.replace(/<!--[\s\S]*?-->/g, "");
  for (const [tag] of active.matchAll(/<PackageVersion\s+[^>]*>/g)) {
    const name = /\sInclude\s*=\s*["'](AstraFlow(?:\.[\w.-]+)?)["']/.exec(tag)?.[1];
    const version = /\sVersion\s*=\s*["']([^"']+)["']/.exec(tag)?.[1];
    if (name && version) result[name] = version;
  }
  return result;
}

/** Output formats accepted by each AstraFlow command (from the AstraFlow CLI help text). */
const OUTPUT_FORMATS: Record<AstraFlowPassthrough, readonly string[]> = {
  inspect: ["json", "markdown", "sarif", "text"],
  validate: ["json", "markdown", "sarif", "text"],
  report: ["json", "markdown", "sarif", "text"],
  diff: ["json", "markdown", "text"],
  graph: ["mermaid", "dot", "canvas-json"],
  scan: ["json", "markdown", "text"],
};

/**
 * Build the argument vector for an AstraFlow passthrough command.
 * Returns an array (never a shell string) so user input can never be shell-interpreted.
 * Throws an Error with a user-readable message on invalid input.
 */
export function buildAstraFlowArgs(
  sub: AstraFlowPassthrough,
  positional: string[],
  opts: AstraFlowCallOptions,
): string[] {
  const args: string[] = [sub];
  if (sub === "inspect" && positional.length > 0 && ["handlers", "notifications", "mappings", "projections"].includes(positional[0])) {
    args.push(positional[0]);
    positional = positional.slice(1);
  }
  if (sub === "diff" && positional.length !== 2) {
    throw new Error("astraflow diff requires exactly two files: <before.json> <after.json>");
  }
  args.push(...positional);

  if (opts.output) {
    if (!OUTPUT_FORMATS[sub].includes(opts.output)) {
      throw new Error(`astraflow ${sub} does not support --output ${opts.output}. Allowed: ${OUTPUT_FORMATS[sub].join(", ") || "none"}`);
    }
    if (sub !== "graph") {
      args.push("-o", opts.output);
    }
  }
  if (sub === "inspect" && opts.detail) args.push("--detail");
  if (sub === "graph") {
    const format = opts.format ?? opts.f ?? (opts.output && OUTPUT_FORMATS.graph.includes(opts.output) ? opts.output : undefined);
    if (format) {
      if (!["mermaid", "dot", "canvas-json"].includes(format)) throw new Error("astraflow graph --format must be mermaid or dot or canvas-json");
      args.push("--format", format);
    }
    if (opts.direction) {
      if (!["TB", "LR"].includes(opts.direction)) throw new Error("astraflow graph --direction must be TB or LR");
      args.push("--direction", opts.direction);
    }
    if (opts.cluster) args.push("--cluster");

    const style = opts.style;
    if (style) {
      if (!["relational", "pipeline", "events"].includes(style)) {
        throw new Error("astraflow graph --style must be relational, pipeline or events");
      }
      args.push("--style", style);
    }

    const groupBy = opts.groupBy ?? opts["group-by"];
    if (groupBy) {
      if (!["module", "feature"].includes(groupBy)) {
        throw new Error("astraflow graph --group-by must be module or feature");
      }
      args.push("--group-by", groupBy);
    }

    const outputFile = opts.outputFile ?? opts["output-file"] ?? opts.o;
    if (outputFile) {
      args.push("-o", outputFile);
    }
  }
  return args;
}

// ─── Environment access ──────────────────────────────────────────

function backendDir(rootDir: string): string {
  return join(rootDir, "SCRIPE-Backend");
}

export function readPinnedAstraFlowVersions(rootDir: string): Record<string, string> {
  const props = join(backendDir(rootDir), "Directory.Packages.props");
  if (!existsSync(props)) return {};
  return parsePinnedAstraFlowVersions(readFileSync(props, "utf8"));
}

function dotnet(args: string[], cwd: string, inherit: boolean): { ok: boolean; output: string } {
  const r = spawnSync("dotnet", args, {
    cwd,
    encoding: "utf8",
    stdio: inherit ? "inherit" : "pipe",
    shell: false,
  });
  const output = `${r.stdout ?? ""}${r.stderr ?? ""}`;
  return { ok: r.status === 0, output };
}

const STABLE_VERSION = /^\d+\.\d+\.\d+$/;

function toolManifest(rootDir: string): string {
  return join(rootDir, ".config", "dotnet-tools.json");
}

function toolPolicy(rootDir: string, packages: Record<string, string>) {
  const path = toolManifest(rootDir);
  const local = existsSync(path) || existsSync(join(backendDir(rootDir), "Directory.Packages.props"));
  const pinned = packages[ASTRAFLOW_TOOL_PACKAGE] ?? null;
  if (!local) return { local, pinned, problem: null };
  const problem = "Align the stable AstraFlow family and CLI pins in SCRIPE-Backend/Directory.Packages.props and .config/dotnet-tools.json.";
  try {
    const manifest = JSON.parse(readFileSync(path, "utf8"));
    const entry = manifest?.tools?.[ASTRAFLOW_TOOL_PACKAGE.toLowerCase()];
    if (manifest?.isRoot === true && pinned && STABLE_VERSION.test(pinned) && packages.AstraFlow === pinned &&
        Object.values(packages).every(version => version === pinned) &&
        entry?.version === pinned && Array.isArray(entry.commands) && entry.commands.includes(ASTRAFLOW_TOOL_COMMAND)) {
      return { local, pinned, problem: null };
    }
  } catch {
    // A missing or invalid project manifest must never redirect a command to a global tool.
  }
  return { local, pinned, problem };
}

export function astraFlowInvocation(local: boolean, args: string[]) {
  return local
    ? { command: "dotnet", args: ["tool", "run", ASTRAFLOW_TOOL_COMMAND, "--", ...args] }
    : { command: ASTRAFLOW_TOOL_COMMAND, args };
}

function installedVersion(rootDir: string, policy: ReturnType<typeof toolPolicy>): string | null {
  if (policy.problem) return null;
  if (policy.local) {
    // A manifest entry alone does not prove that the local tool was restored.
    return dotnet(astraFlowInvocation(true, ["--help"]).args, rootDir, false).ok ? policy.pinned : null;
  }
  const r = dotnet(["tool", "list", "--global"], rootDir, false);
  return r.ok ? parseToolListVersion(r.output) : null;
}

// ─── Lifecycle commands ──────────────────────────────────────────

export interface AstraFlowStatus {
  local: boolean;
  problem: string | null;
  installed: boolean;
  installedVersion: string | null;
  pinnedCliVersion: string | null;
  inSync: boolean | null;
  packages: Record<string, string>;
}

export function getAstraFlowStatus(rootDir: string): AstraFlowStatus {
  const packages = readPinnedAstraFlowVersions(rootDir);
  const policy = toolPolicy(rootDir, packages);
  const version = installedVersion(rootDir, policy);
  return {
    local: policy.local,
    problem: policy.problem,
    installed: version !== null,
    installedVersion: version,
    pinnedCliVersion: policy.pinned,
    inSync: policy.problem ? false : version && policy.pinned ? version === policy.pinned : null,
    packages,
  };
}

export async function astraflowStatusCommand(opts: { json?: boolean }): Promise<void> {
  const { rootDir } = loadConfig();
  const status = getAstraFlowStatus(rootDir);
  if (opts.json) {
    console.log(JSON.stringify(status, null, 2));
    return;
  }
  print.header("AstraFlow Status", "");
  print.kv("CLI tool", status.installed ? chalk.green(`installed (${status.installedVersion})`) : chalk.yellow("not installed"));
  print.kv("Pinned version", status.pinnedCliVersion ?? chalk.dim("not pinned in Directory.Packages.props"));
  if (status.problem) {
    print.warn(status.problem);
  } else if (!status.installed) {
    print.info(status.local ? "Run: scripe astraflow install" : "Run: scripe astraflow install --tool-version <stable-version>");
  } else if (!status.pinnedCliVersion) {
    print.warn("Cannot verify CLI alignment without an AstraFlow.Cli pin in Directory.Packages.props");
  } else {
    print.success("AstraFlow CLI matches the pinned package version");
  }
}

export async function astraflowVersionsCommand(opts: { json?: boolean }): Promise<void> {
  const { rootDir } = loadConfig();
  const packages = readPinnedAstraFlowVersions(rootDir);
  if (opts.json) {
    console.log(JSON.stringify(packages, null, 2));
    return;
  }
  print.header("AstraFlow Package Family (pinned)", "");
  for (const [name, version] of Object.entries(packages)) print.kv(name, version);
}

async function lifecycle(
  verb: "install" | "update" | "uninstall",
  opts: { toolVersion?: string; dryRun?: boolean },
): Promise<void> {
  const { rootDir } = loadConfig();
  const policy = toolPolicy(rootDir, readPinnedAstraFlowVersions(rootDir));
  const reject = (message: string) => {
    print.error(message);
    process.exitCode = 1;
  };
  if (policy.problem) return reject(policy.problem);
  let args: string[];
  if (policy.local) {
    if (verb === "uninstall") return reject("Remove a project tool only through a reviewed manifest change.");
    if (opts.toolVersion !== undefined && opts.toolVersion !== policy.pinned) {
      return reject("The requested version differs from the project pins. Update both manifests first.");
    }
    args = ["tool", "restore", "--tool-manifest", toolManifest(rootDir)];
  } else {
    args = ["tool", verb, "--global", ASTRAFLOW_TOOL_PACKAGE];
    if (verb !== "uninstall") {
      const version = opts.toolVersion;
      if (!version || !STABLE_VERSION.test(version)) return reject("Standalone installs require --tool-version X.Y.Z.");
      const current = dotnet(["tool", "list", "--global"], rootDir, false);
      if (!current.ok) return reject("Cannot verify the installed global AstraFlow version.");
      const installed = parseToolListVersion(current.output);
      if (installed && (!STABLE_VERSION.test(installed) || installed.localeCompare(version, "en", { numeric: true }) > 0)) {
        return reject("Refusing to downgrade or replace an unrecognized global AstraFlow version.");
      }
      args.push("--version", version);
    }
  }
  if (opts.dryRun) {
    print.dryRunBanner();
    console.log(`  Would run: ${chalk.dim(`dotnet ${args.join(" ")}`)}`);
    return;
  }
  print.header(policy.local ? "Restore local tools from .config/dotnet-tools.json" : `AstraFlow CLI: ${verb}`, "");
  const r = dotnet(args, rootDir, true);
  if (!r.ok) {
    print.error(`dotnet tool ${args[1]} failed. Check the output above.`);
    process.exitCode = 1;
    return;
  }
  print.done(`AstraFlow CLI ${verb} complete`);
}

export const astraflowInstallCommand = (opts: { toolVersion?: string; dryRun?: boolean }) => lifecycle("install", opts);
export const astraflowUpdateCommand = (opts: { toolVersion?: string; dryRun?: boolean }) => lifecycle("update", opts);
export const astraflowUninstallCommand = (opts: { dryRun?: boolean }) => lifecycle("uninstall", opts);

// ─── Passthrough ─────────────────────────────────────────────────

function runAstraFlow(args: string[], cwd: string, dryRun?: boolean, out?: string): void {
  const status = dryRun
    ? toolPolicy(cwd, readPinnedAstraFlowVersions(cwd))
    : getAstraFlowStatus(cwd);
  if (status.problem || ("installed" in status && !status.installed)) {
    print.error(status.problem ?? "AstraFlow CLI is unavailable. Check scripe astraflow status.");
    process.exitCode = 1;
    return;
  }
  const invocation = astraFlowInvocation(status.local, args);
  if (dryRun) {
    print.dryRunBanner();
    console.log(`  Would run: ${chalk.dim([invocation.command, ...invocation.args].join(" "))}${out ? chalk.dim(` > ${out}`) : ""}`);
    return;
  }
  if (out) {
    const r = spawnSync(invocation.command, invocation.args, { cwd, encoding: "utf8", shell: false, maxBuffer: 256 * 1024 * 1024 });
    const target = resolve(cwd, out);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, r.stdout ?? "", "utf8");
    if (r.stderr) process.stderr.write(r.stderr);
    print.success(`Saved ${Buffer.byteLength(r.stdout ?? "")} bytes to ${target}`);
    if (r.status !== 0) process.exitCode = r.status ?? 1;
    return;
  }
  const r = spawnSync(invocation.command, invocation.args, { cwd, stdio: "inherit", shell: false });
  if (r.status !== 0) process.exitCode = r.status ?? 1;
}

export async function astraflowPassthroughCommand(
  sub: AstraFlowPassthrough,
  positional: string[],
  opts: AstraFlowCallOptions,
): Promise<void> {
  const { rootDir } = loadConfig();
  let args: string[];
  try {
    const needsDefaultPath = sub !== "diff" && !positional.some((p) => !["handlers", "notifications", "mappings", "projections"].includes(p));
    const withPath = needsDefaultPath ? [...positional, backendDir(rootDir)] : positional;
    args = buildAstraFlowArgs(sub, withPath, opts);
  } catch (e) {
    print.error((e as Error).message);
    process.exitCode = 1;
    return;
  }
  runAstraFlow(args, rootDir, opts.dryRun, opts.out);
}

export async function astraflowRawCommand(args: string[], opts: { dryRun?: boolean }): Promise<void> {
  const { rootDir } = loadConfig();
  runAstraFlow(args, rootDir, opts.dryRun);
}
