// ─── AstraFlow Controller ────────────────────────────────────────
// Studio bridge to `scripe astraflow` (which wraps the AstraFlow.Cli dotnet tool).
// Read endpoints answer directly; actions stream through the shared command executor.

import type { Request, Response } from "express";
import { execFileSync, spawnSync } from "child_process";
import { existsSync, readFileSync } from "fs";
import { join } from "path";
import type { IController, ControllerContext } from "../interfaces/index.js";
import { executeCommand } from "../services/cli-executor.js";
import { sanitizeArg, validateTarget } from "../utils/sanitize.js";

const TOOL_PACKAGE = "AstraFlow.Cli";

/** Catalog of real AstraFlow CLI commands (mirrors `astraflow --help`); drives the Studio forms. */
export const ASTRAFLOW_COMMANDS = [
  {
    name: "inspect",
    summary: "Inspect handlers, notifications, mappings or projections",
    usage: "astraflow inspect [handlers|notifications|mappings|projections] [path] [--detail] [-o json|markdown|sarif|text]",
    kinds: ["handlers", "notifications", "mappings", "projections"],
    outputs: ["json", "markdown", "sarif", "text"],
    flags: ["detail"],
  },
  {
    name: "validate",
    summary: "Validate registrations and mapping plans",
    usage: "astraflow validate [path] [-o json|markdown|sarif|text]",
    kinds: [],
    outputs: ["json", "markdown", "sarif", "text"],
    flags: [],
  },
  {
    name: "report",
    summary: "Generate a full report",
    usage: "astraflow report [path] [-o json|markdown|sarif|text]",
    kinds: [],
    outputs: ["json", "markdown", "sarif", "text"],
    flags: [],
  },
  {
    name: "diff",
    summary: "Diff two JSON reports",
    usage: "astraflow diff <before.json> <after.json> [-o json|markdown|text]",
    kinds: [],
    outputs: ["json", "markdown", "text"],
    flags: [],
  },
  {
    name: "graph",
    summary: "Export the handler and mapping graph",
    usage: "astraflow graph [path] [--format mermaid|dot] [--direction TB|LR] [--cluster]",
    kinds: [],
    outputs: [],
    flags: ["cluster"],
    formats: ["mermaid", "dot"],
    directions: ["TB", "LR"],
  },
  {
    name: "scan",
    summary: "Scan for MediatR / AutoMapper usage that can migrate",
    usage: "astraflow scan [path] [-o json|markdown|text]",
    kinds: [],
    outputs: ["json", "markdown", "text"],
    flags: [],
  },
] as const;

function pinnedPackages(backendRoot: string): Record<string, string> {
  const props = join(backendRoot, "Directory.Packages.props");
  if (!existsSync(props)) return {};
  const xml = readFileSync(props, "utf8");
  const out: Record<string, string> = {};
  const re = /<PackageVersion\s+Include="(AstraFlow[^"]*)"\s+Version="([^"]+)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) out[m[1]] = m[2];
  return out;
}

function installedCliVersion(): string | null {
  try {
    const out = execFileSync("dotnet", ["tool", "list", "--global"], { encoding: "utf8", timeout: 15000 });
    for (const line of out.split(/\r?\n/)) {
      const cols = line.trim().split(/\s+/);
      if (cols.length >= 2 && cols[0].toLowerCase() === TOOL_PACKAGE.toLowerCase()) return cols[1];
    }
  } catch {
    /* dotnet missing or timed out: treat as not installed */
  }
  return null;
}

export class AstraFlowController implements IController {
  readonly name = "AstraFlow";

  register({ router, io, scripeRoot, backendRoot }: ControllerContext): void {
    router.get("/astraflow/status", (_req: Request, res: Response) => {
      const packages = pinnedPackages(backendRoot);
      const installedVersion = installedCliVersion();
      const pinnedCliVersion = packages[TOOL_PACKAGE] ?? null;
      res.json({
        installed: installedVersion !== null,
        installedVersion,
        pinnedCliVersion,
        inSync: installedVersion && pinnedCliVersion ? installedVersion === pinnedCliVersion : null,
        packages,
      });
    });

    router.get("/astraflow/commands", (_req: Request, res: Response) => {
      res.json({ commands: ASTRAFLOW_COMMANDS });
    });

    for (const action of ["install", "update", "uninstall"] as const) {
      router.post(`/astraflow/${action}`, (req: Request, res: Response) => {
        try {
          const args = ["astraflow", action];
          if (action !== "uninstall" && req.body?.toolVersion) {
            const v = String(req.body.toolVersion);
            if (!/^\d+\.\d+\.\d+([-.][0-9A-Za-z.]+)?$/.test(v)) throw new Error(`Invalid version: "${v}"`);
            args.push("--tool-version", v);
          }
          const id = executeCommand("scripe", args, io, { cwd: scripeRoot });
          res.json({ id });
        } catch (err: any) { res.status(400).json({ error: err.message }); }
      });
    }

    router.post("/astraflow/run", (req: Request, res: Response) => {
      try {
        const id = executeCommand("scripe", buildRunArgs(req.body ?? {}), io, { cwd: scripeRoot });
        res.json({ id });
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });

    // Runs the real `astraflow` tool and returns its captured output, so the Studio can
    // render structured previews (tables, graphs) and offer downloads instead of only a terminal.
    router.post("/astraflow/preview", (req: Request, res: Response) => {
      try {
        const body = req.body ?? {};
        const scripeArgs = buildRunArgs(body);
        const astraflowArgs = scripeArgs.slice(1); // drop leading "astraflow"
        if (installedCliVersion() === null) {
          res.status(409).json({ error: "AstraFlow CLI is not installed. Install it first." });
          return;
        }
        const started = Date.now();
        try {
          const stdout = execFileSync("astraflow", astraflowArgs, {
            cwd: body.path ? scripeRoot : backendRoot,
            encoding: "utf8",
            timeout: 120_000,
            maxBuffer: 20 * 1024 * 1024,
          });
          res.json({ ok: true, command: `astraflow ${astraflowArgs.join(" ")}`, stdout, durationMs: Date.now() - started });
        } catch (e: any) {
          res.json({
            ok: false,
            command: `astraflow ${astraflowArgs.join(" ")}`,
            stdout: String(e.stdout ?? ""),
            stderr: String(e.stderr ?? e.message ?? ""),
            exitCode: e.status ?? 1,
            durationMs: Date.now() - started,
          });
        }
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });
    // ── Workflows (all delegate to `scripe astraflow <verb> --json` so CLI and Studio never diverge) ──
    router.get("/astraflow/doctor", (_req: Request, res: Response) => {
      try { res.json(runScripeJson(["astraflow", "doctor", "--json"], scripeRoot, 120_000)); }
      catch (err: any) { res.status(500).json({ error: err.message }); }
    });

    router.get("/astraflow/baselines", (_req: Request, res: Response) => {
      try { res.json({ baselines: runScripeJson(["astraflow", "baselines", "--json"], scripeRoot, 30_000) }); }
      catch (err: any) { res.status(500).json({ error: err.message }); }
    });

    router.post("/astraflow/baseline", (req: Request, res: Response) => {
      try {
        const args = ["astraflow", "baseline", validateBaselineName(String(req.body?.name ?? "baseline"))];
        if (req.body?.path) args.push(sanitizeArg(String(req.body.path), "path"));
        args.push("--json");
        res.json(runScripeJson(args, scripeRoot, 180_000));
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });

    router.post("/astraflow/compare", (req: Request, res: Response) => {
      try {
        const args = ["astraflow", "compare", validateBaselineName(String(req.body?.name ?? "baseline"))];
        if (req.body?.path) args.push(sanitizeArg(String(req.body.path), "path"));
        args.push("--json");
        res.json(runScripeJson(args, scripeRoot, 240_000));
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });

    // Returns the baseline JSON through the authenticated API; the UI turns it into a download.
    router.get("/astraflow/baselines/:name", (req: Request, res: Response) => {
      try {
        const name = validateBaselineName(String(req.params.name));
        const file = join(scripeRoot, ".scripe", "astraflow", "baselines", `${name}.json`);
        if (!existsSync(file)) { res.status(404).json({ error: `Baseline "${name}" not found` }); return; }
        res.type("json").send(readFileSync(file, "utf8"));
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });

    router.post("/astraflow/export", (req: Request, res: Response) => {
      try {
        const args = ["astraflow", "export"];
        if (req.body?.path) args.push(sanitizeArg(String(req.body.path), "path"));
        if (req.body?.out) args.push("--out", sanitizeArg(String(req.body.out), "out"));
        res.json({ id: executeCommand("scripe", args, io, { cwd: scripeRoot }) });
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });
  }
}

const BASELINE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

export function validateBaselineName(name: string): string {
  if (!BASELINE_NAME.test(name)) throw new Error(`Invalid baseline name "${name}"`);
  return name;
}

/** Runs a fixed, validated `scripe` command and parses the JSON object printed on stdout. */
function runScripeJson(args: string[], cwd: string, timeout: number): unknown {
  const r = spawnSync("scripe", args, {
    cwd,
    encoding: "utf8",
    shell: process.platform === "win32", // scripe is a .cmd shim on Windows; args are validated above
    timeout,
    maxBuffer: 64 * 1024 * 1024,
  });
  const text = String(r.stdout ?? "");
  const start = Math.min(...["{", "["].map((c) => { const i = text.indexOf(c); return i < 0 ? Infinity : i; }));
  const end = Math.max(text.lastIndexOf("}"), text.lastIndexOf("]"));
  if (!Number.isFinite(start) || end < start) {
    throw new Error(String(r.stderr || "").trim() || `scripe ${args.join(" ")} produced no JSON output`);
  }
  return JSON.parse(text.slice(start, end + 1));
}
/** Validate a run request and build `scripe astraflow ...` args (shared by /run and /preview). */
export function buildRunArgs(body: Record<string, unknown>): string[] {
  const spec = ASTRAFLOW_COMMANDS.find((c) => c.name === String(body.command));
  if (!spec) throw new Error(`Unknown AstraFlow command: "${body.command}"`);

  const args: string[] = ["astraflow", spec.name];

  if (spec.name === "inspect" && body.kind) {
    args.push(validateTarget(String(body.kind), [...spec.kinds], "inspect kind"));
  }
  if (spec.name === "diff") {
    if (!body.before || !body.after) throw new Error("diff requires both 'before' and 'after' report paths");
    args.push(sanitizeArg(String(body.before), "before"), sanitizeArg(String(body.after), "after"));
  } else if (body.path) {
    args.push(sanitizeArg(String(body.path), "path"));
  }
  if (body.output && spec.outputs.length > 0) {
    args.push("-o", validateTarget(String(body.output), [...spec.outputs], "output format"));
  }
  if (spec.name === "inspect" && body.detail) args.push("--detail");
  if (spec.name === "graph") {
    if (body.format) args.push("--format", validateTarget(String(body.format), ["mermaid", "dot"], "graph format"));
    if (body.direction) args.push("--direction", validateTarget(String(body.direction), ["TB", "LR"], "graph direction"));
    if (body.cluster) args.push("--cluster");
  }
  return args;
}
