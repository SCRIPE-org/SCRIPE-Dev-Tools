/**
 * Undo journal — records every filesystem mutation a mutating `scripe` command performs
 * (created / modified / deleted files, created directories) together with backups of the
 * original content, so `scripe undo` can restore the previous state.
 *
 * Mechanism: the sync `fs` mutators are wrapped for the lifetime of one command
 * (`module.syncBuiltinESMExports()` refreshes already-imported ESM named bindings).
 * Limitation: changes made by child processes (dotnet, pnpm, git) are NOT tracked.
 */

import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { createHash, randomBytes } from "node:crypto";
import { dirname, join, resolve, sep } from "node:path";

export type JournalOp = "create" | "modify" | "delete" | "mkdir";
export interface JournalEntry {
      op: JournalOp;
      path: string;
      /** Backup blob (relative to the entry directory) for modify/delete */
      backup?: string;
      /** sha256 of the final content (create/modify) — used to detect later manual edits */
      hash?: string;
}
export interface JournalManifest {
      id: string;
      command: string;
      cwd: string;
      startedAt: string;
      finishedAt: string;
      entries: JournalEntry[];
      undone?: boolean;
}

const MUTATING_PREFIXES = ["new-", "remove-", "evolve-", "add-bg-service", "sync-api", "rebrand", "scaffold"];

/** Which commands get journaled. Preview/dry-run/read-only commands never do. */
export function isJournaledCommand(name: string, opts: Record<string, unknown> = {}): boolean {
      if (opts.dryRun || opts.check || opts.list) return false;
      if (name === "gen-preview" || name === "undo") return false;
      return MUTATING_PREFIXES.some((p) => name === p || name.startsWith(p));
}

export const SAFE_JOURNAL_ID_PATTERN = /^[A-Za-z0-9_-]+$/;

export function assertSafeJournalId(id: string): string {
      if (typeof id !== "string" || !SAFE_JOURNAL_ID_PATTERN.test(id)) {
            throw new Error(`Invalid journal id "${id}": only letters, digits, hyphens, and underscores are allowed.`);
      }
      return id;
}

export function journalDir(rootDir: string): string {
      return join(rootDir, ".scripe", "undo");
}

// ─── Recorder ─────────────────────────────────────────────────

type AnyFn = (...args: any[]) => any;
const PATCHED = ["writeFileSync", "appendFileSync", "copyFileSync", "renameSync", "unlinkSync", "rmSync", "mkdirSync"] as const;

interface Active {
      id: string;
      command: string;
      rootDir: string;
      dir: string;
      startedAt: string;
      entries: JournalEntry[];
      seen: Set<string>;
      originals: Record<string, AnyFn>;
      blobCount: number;
}
let active: Active | null = null;

function tracked(a: Active, abs: string): boolean {
      if (!abs.startsWith(a.rootDir + sep)) return false;
      if (abs.startsWith(a.dir + sep) || abs.startsWith(join(a.rootDir, ".scripe") + sep)) return false;
      return !abs.includes(`${sep}node_modules${sep}`) && !abs.includes(`${sep}.git${sep}`);
}

function backupFile(a: Active, abs: string): string {
      const name = `blob-${a.blobCount++}`;
      const blobDir = join(a.dir, "blobs");
      a.originals.mkdirSync(blobDir, { recursive: true });
      a.originals.copyFileSync(abs, join(blobDir, name));
      return join("blobs", name);
}

function recordTouch(a: Active, p: unknown): void {
      if (typeof p !== "string" && !(p instanceof URL)) return;
      const abs = resolve(p instanceof URL ? p.pathname : p);
      if (!tracked(a, abs) || a.seen.has(abs)) return;
      a.seen.add(abs);
      const exists = fs.existsSync(abs);
      if (!exists) { a.entries.push({ op: "create", path: abs }); return; }
      if (!fs.statSync(abs).isFile()) return;
      a.entries.push({ op: "modify", path: abs, backup: backupFile(a, abs) });
}

function recordDelete(a: Active, p: unknown): void {
      if (typeof p !== "string") return;
      const abs = resolve(p);
      if (!tracked(a, abs) || !fs.existsSync(abs)) return;
      const stat = fs.statSync(abs);
      if (stat.isDirectory()) {
            for (const child of fs.readdirSync(abs)) recordDelete(a, join(abs, child));
            return;
      }
      if (a.seen.has(abs)) {
            // created earlier in this same run → net effect is nothing; drop the create entry
            const idx = a.entries.findIndex((e) => e.path === abs && e.op === "create");
            if (idx >= 0) { a.entries.splice(idx, 1); a.seen.delete(abs); return; }
            return;
      }
      a.seen.add(abs);
      a.entries.push({ op: "delete", path: abs, backup: backupFile(a, abs) });
}

export function startJournal(command: string, rootDir: string): void {
      if (active) return;
      const id = `${new Date().toISOString().replace(/[:.]/g, "-")}-${randomBytes(2).toString("hex")}`;
      const a: Active = {
            id, command, rootDir: resolve(rootDir), dir: join(journalDir(resolve(rootDir)), id),
            startedAt: new Date().toISOString(), entries: [], seen: new Set(), originals: {}, blobCount: 0,
      };
      for (const name of PATCHED) a.originals[name] = (fs as any)[name]; // raw reference: restored verbatim on finish
      active = a;

      const patch = (name: (typeof PATCHED)[number], before: (args: any[]) => void) => {
            const orig = a.originals[name];
            (fs as any)[name] = (...args: any[]) => {
                  if (active === a) { try { before(args); } catch { /* journaling must never break the command */ } }
                  return orig(...args);
            };
      };
      patch("writeFileSync", (args) => recordTouch(a, args[0]));
      patch("appendFileSync", (args) => recordTouch(a, args[0]));
      patch("copyFileSync", (args) => recordTouch(a, args[1]));
      patch("unlinkSync", (args) => recordDelete(a, args[0]));
      patch("rmSync", (args) => recordDelete(a, args[0]));
      patch("renameSync", (args) => { recordDelete(a, args[0]); recordTouch(a, args[1]); });
      const origMkdir = a.originals.mkdirSync;
      (fs as any).mkdirSync = (p: any, options?: any) => {
            if (active !== a || typeof p !== "string") return origMkdir(p, options);
            const abs = resolve(p);
            // find the first missing ancestor so created directories can be removed on undo
            const missing: string[] = [];
            for (let cur = abs; !fs.existsSync(cur) && cur.startsWith(a.rootDir + sep); cur = dirname(cur)) missing.unshift(cur);
            const result = origMkdir(p, options);
            // outer → inner, so undoing in reverse removes the innermost directory first
            for (const dir of missing) {
                  if (tracked(a, dir) && !a.entries.some((e) => e.op === "mkdir" && e.path === dir)) a.entries.push({ op: "mkdir", path: dir });
            }
            return result;
      };
      syncBuiltinESMExports();

      process.once("exit", () => { finishJournal(); });
}

function sha(path: string): string {
      return createHash("sha256").update(fs.readFileSync(path)).digest("hex");
}

/** Stop recording; persist the manifest if anything changed. Returns the manifest (or null). */
export function finishJournal(): JournalManifest | null {
      const a = active;
      if (!a) return null;
      active = null;
      for (const name of PATCHED) (fs as any)[name] = a.originals[name];
      syncBuiltinESMExports();

      const entries = a.entries.filter((e) => e.op === "delete" || e.op === "mkdir" || fs.existsSync(e.path));
      for (const e of entries) {
            if ((e.op === "create" || e.op === "modify") && fs.statSync(e.path).isFile()) e.hash = sha(e.path);
      }
      if (entries.length === 0) {
            fs.rmSync(a.dir, { recursive: true, force: true });
            return null;
      }
      const manifest: JournalManifest = {
            id: a.id, command: a.command, cwd: process.cwd(), startedAt: a.startedAt, finishedAt: new Date().toISOString(), entries,
      };
      fs.mkdirSync(a.dir, { recursive: true });
      fs.writeFileSync(join(a.dir, "manifest.json"), JSON.stringify(manifest, null, 2), "utf-8");
      return manifest;
}

// ─── Reading / undoing ────────────────────────────────────────

export function listJournals(rootDir: string): JournalManifest[] {
      const dir = journalDir(rootDir);
      if (!fs.existsSync(dir)) return [];
      return fs.readdirSync(dir)
            .filter((id) => SAFE_JOURNAL_ID_PATTERN.test(id))
            .map((id) => join(dir, id, "manifest.json"))
            .filter((p) => fs.existsSync(p))
            .map((p) => JSON.parse(fs.readFileSync(p, "utf-8")) as JournalManifest)
            .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
}

export interface UndoPlanItem { entry: JournalEntry; action: "delete-file" | "restore-file" | "remove-dir" | "skip"; reason?: string }

export function planUndo(rootDir: string, manifest: JournalManifest, force = false): UndoPlanItem[] {
      const items: UndoPlanItem[] = [];
      for (const entry of [...manifest.entries].reverse()) {
            if (entry.op === "create") {
                  if (!fs.existsSync(entry.path)) { items.push({ entry, action: "skip", reason: "already gone" }); continue; }
                  if (!force && entry.hash && sha(entry.path) !== entry.hash) { items.push({ entry, action: "skip", reason: "edited since generation (use --force)" }); continue; }
                  items.push({ entry, action: "delete-file" });
            } else if (entry.op === "modify") {
                  if (!force && entry.hash && fs.existsSync(entry.path) && sha(entry.path) !== entry.hash) {
                        items.push({ entry, action: "skip", reason: "edited since generation (use --force)" }); continue;
                  }
                  items.push({ entry, action: "restore-file" });
            } else if (entry.op === "delete") {
                  items.push({ entry, action: "restore-file" });
            } else {
                  items.push({ entry, action: "remove-dir" });
            }
      }
      return items;
}

export function applyUndo(rootDir: string, manifest: JournalManifest, plan: UndoPlanItem[]): { restored: number; deleted: number; skipped: number } {
      const safeId = assertSafeJournalId(manifest.id);
      const resolvedRoot = resolve(rootDir);
      const rootPrefix = resolvedRoot.endsWith(sep) ? resolvedRoot : resolvedRoot + sep;
      const base = resolve(journalDir(resolvedRoot), safeId);
      const basePrefix = base.endsWith(sep) ? base : base + sep;

      let restored = 0, deleted = 0, skipped = 0;
      for (const item of plan) {
            if (item.action === "skip") { skipped++; continue; }
            const p = resolve(item.entry.path);
            if (!p.startsWith(rootPrefix)) {
                  throw new Error(`Refusing undo path outside project root: "${item.entry.path}"`);
            }
            if (item.action === "delete-file") { fs.rmSync(p, { force: true }); deleted++; continue; }
            if (item.action === "restore-file") {
                  if (!item.entry.backup) { skipped++; continue; }
                  const backupPath = resolve(base, item.entry.backup);
                  if (!backupPath.startsWith(basePrefix)) {
                        throw new Error(`Refusing undo backup path outside journal directory: "${item.entry.backup}"`);
                  }
                  fs.mkdirSync(dirname(p), { recursive: true });
                  fs.copyFileSync(backupPath, p);
                  restored++;
                  continue;
            }
            // remove-dir: only when empty
            try { if (fs.existsSync(p) && fs.readdirSync(p).length === 0) { fs.rmdirSync(p); deleted++; } } catch { skipped++; }
      }
      const manifestPath = join(base, "manifest.json");
      fs.writeFileSync(manifestPath, JSON.stringify({ ...manifest, undone: true }, null, 2), "utf-8");
      return { restored, deleted, skipped };
}
