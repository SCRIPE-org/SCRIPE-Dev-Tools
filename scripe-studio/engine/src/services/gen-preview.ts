// ─── Generator preview bridge ─────────────────────────────────────
// Synchronous bridge to `scripe gen-preview` (catalog + exact-file capture preview) and to
// `--dry-run` listings for scaffolds that cannot be captured.

import { spawnSync } from "node:child_process";

const MARK = /<<<SCRIPE-GEN-PREVIEW([\s\S]*?)SCRIPE-GEN-PREVIEW>>>/;

export interface PreviewFile { path: string; content: string }

function runScripe(args: string[], cwd: string, timeoutMs = 60_000): { out: string; code: number | null } {
  const r = spawnSync("scripe", args, {
    cwd,
    shell: process.platform === "win32",
    encoding: "utf8",
    env: { ...process.env, FORCE_COLOR: "0", NO_COLOR: "1" },
    timeout: timeoutMs,
    maxBuffer: 20 * 1024 * 1024,
  });
  return { out: `${r.stdout ?? ""}${r.stderr ?? ""}`, code: r.status };
}

function extract<T>(out: string): T | null {
  const m = MARK.exec(out);
  if (!m) return null;
  try { return JSON.parse(m[1]) as T; } catch { return null; }
}

export function fetchCatalog(cwd: string): unknown[] {
  const { out } = runScripe(["gen-preview", "--catalog"], cwd);
  const parsed = extract<{ catalog: unknown[] }>(out);
  if (!parsed) throw new Error("scripe gen-preview --catalog returned no catalog (is the CLI built?)");
  return parsed.catalog;
}

export function previewFiles(id: string, args: Record<string, unknown>, cwd: string): { files: PreviewFile[]; error?: string } {
  const b64 = Buffer.from(JSON.stringify(args), "utf8").toString("base64");
  const { out } = runScripe(["gen-preview", id, "--args-b64", b64], cwd);
  const parsed = extract<{ files: PreviewFile[]; error?: string }>(out);
  if (!parsed) return { files: [], error: out.split("\n").filter((l) => /error/i.test(l)).slice(0, 3).join("\n") || "Preview failed" };
  return parsed;
}

/** Run a command with --dry-run and return the CLI's own listing. */
export function dryRunListing(cliArgs: string[], cwd: string): { output: string; ok: boolean } {
  const { out, code } = runScripe([...cliArgs, "--dry-run"], cwd, 120_000);
  return { output: out.replace(/\u001b\[[0-9;]*m/g, ""), ok: code === 0 };
}
