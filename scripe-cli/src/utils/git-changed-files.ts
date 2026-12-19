/**
 * Git Changed-Files Resolver & Deterministic CLI Batching Utilities
 *
 * Powers `--changed` and `--base <ref>` flags on `scripe format` and `scripe check`
 * so PR and branch quality gates operate on modified/untracked files without
 * failing on unrelated untouched upstream files or overflowing Windows CLI limits.
 */

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { extname, join } from "node:path";

export const CSHARPIER_EXTENSIONS = [".cs", ".csx", ".csproj", ".props", ".targets"] as const;
export const OXLINT_EXTENSIONS = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"] as const;
export const DART_EXTENSIONS = [".dart"] as const;
export const BRANCH_BASE_REF_CANDIDATES = [
  "origin/development",
  "development",
  "origin/main",
  "main",
] as const;

export const DEFAULT_BASE_REF_CANDIDATES = [
  ...BRANCH_BASE_REF_CANDIDATES,
  "HEAD",
] as const;

export const DEFAULT_MAX_FILES_PER_BATCH = 60;
export const DEFAULT_MAX_CHARS_PER_BATCH = 6000;

const IGNORED_SEGMENT_RE = /(^|\/)(bin|obj|node_modules|\.next|dist|dist-integration|build-server|\.tanstack|coverage)\//i;
const SAFE_GIT_REF_RE = /^[A-Za-z0-9._/@~^{}-]+$/;

export type ScopedQualityRoot = "frontend" | "docs" | "backend" | "mobile";

/** Return the relevant formatter/linter file extensions for a monorepo root. */
export function extensionsForRoot(root: ScopedQualityRoot): readonly string[] {
  if (root === "backend") return CSHARPIER_EXTENSIONS;
  if (root === "mobile") return DART_EXTENSIONS;
  return OXLINT_EXTENSIONS;
}

/**
 * Validate a user-supplied git ref to block option injection (leading `-`),
 * traversal (`..`), whitespace, or shell metacharacters.
 */
export function assertSafeGitRef(ref: string): string {
  const trimmed = ref.trim();
  if (!trimmed) {
    throw new Error("Invalid git base ref: value cannot be empty.");
  }
  if (trimmed.length > 128) {
    throw new Error(`Invalid git base ref "${trimmed.slice(0, 32)}...": exceeds 128 characters.`);
  }
  if (trimmed.startsWith("-")) {
    throw new Error(`Invalid git base ref "${trimmed}": cannot start with '-'.`);
  }
  if (trimmed.includes("..")) {
    throw new Error(`Invalid git base ref "${trimmed}": '..' is not allowed.`);
  }
  if (/\s/.test(trimmed) || /[\x00-\x1f\x7f]/.test(trimmed)) {
    throw new Error(`Invalid git base ref "${trimmed}": whitespace and control characters are not allowed.`);
  }
  if (!SAFE_GIT_REF_RE.test(trimmed)) {
    throw new Error(`Invalid git base ref "${trimmed}": contains disallowed characters.`);
  }
  return trimmed;
}

/**
 * Deterministically split file paths into chunks bounded by file count and
 * total command-line character budget so Windows process invocation limits are never exceeded.
 */
export function chunkFileArgs(
  files: string[],
  opts?: { maxFiles?: number; maxChars?: number }
): string[][] {
  if (files.length === 0) return [];

  const maxFiles = Math.max(1, opts?.maxFiles ?? DEFAULT_MAX_FILES_PER_BATCH);
  const maxChars = Math.max(1, opts?.maxChars ?? DEFAULT_MAX_CHARS_PER_BATCH);

  const chunks: string[][] = [];
  let current: string[] = [];
  let currentChars = 0;

  for (const file of files) {
    const cost = file.length + 3; // Reserve space for separator and optional quotes
    if (current.length > 0 && (current.length >= maxFiles || currentChars + cost > maxChars)) {
      chunks.push(current);
      current = [file];
      currentChars = cost;
    } else {
      current.push(file);
      currentChars += cost;
    }
  }

  if (current.length > 0) {
    chunks.push(current);
  }

  return chunks;
}

function runGit(cwd: string, args: string[]): string {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf-8",
    stdio: "pipe",
    shell: false,
    maxBuffer: 16 * 1024 * 1024,
  });
}

function tryRevParseVerify(cwd: string, ref: string): boolean {
  try {
    runGit(cwd, ["rev-parse", "--verify", "--quiet", ref]);
    return true;
  } catch {
    return false;
  }
}

export type ResolvedBaseRef =
  | { kind: "unborn"; ref: "UNBORN" }
  | { kind: "resolved"; ref: string };

/**
 * Verify that `cwd` is a git work tree and resolve either the validated
 * `explicitBase` or the first available default base ref (`origin/development`, etc.).
 */
export function resolveBaseRef(
  cwd: string,
  explicitBase?: string,
  opts?: { allowHeadFallback?: boolean }
): ResolvedBaseRef {
  try {
    const inside = runGit(cwd, ["rev-parse", "--is-inside-work-tree"]).trim();
    if (inside !== "true") {
      throw new Error("not inside work tree");
    }
  } catch {
    throw new Error(`Cannot resolve --changed files: "${cwd}" is not a git repository.`);
  }

  if (explicitBase !== undefined) {
    const safeRef = assertSafeGitRef(explicitBase);
    if (!tryRevParseVerify(cwd, safeRef)) {
      throw new Error(
        `Base ref "${safeRef}" was not found in "${cwd}". Fetch it or pass --base <valid-ref>.`
      );
    }
    return { kind: "resolved", ref: safeRef };
  }

  for (const candidate of BRANCH_BASE_REF_CANDIDATES) {
    if (tryRevParseVerify(cwd, candidate)) {
      return { kind: "resolved", ref: candidate };
    }
  }

  if (!tryRevParseVerify(cwd, "HEAD")) {
    return { kind: "unborn", ref: "UNBORN" };
  }

  if (opts?.allowHeadFallback === false) {
    throw new Error(
      `Cannot resolve a default base branch in "${cwd}" (none of ${BRANCH_BASE_REF_CANDIDATES.join(", ")} exist, and silent HEAD fallback is disabled for architecture scoping). Pass --base <ref> (e.g. --base main or --base HEAD for uncommitted-only checks).`
    );
  }

  return { kind: "resolved", ref: "HEAD" };
}

function collectGitNulPaths(cwd: string, args: string[]): string[] {
  try {
    const raw = runGit(cwd, ["-c", "core.quotepath=false", ...args, "-z"]);
    return raw.split("\0").filter((entry) => entry.length > 0);
  } catch (err: unknown) {
    const stderr =
      err && typeof err === "object" && "stderr" in err && (err as { stderr?: unknown }).stderr
        ? String((err as { stderr?: unknown }).stderr).trim()
        : "";
    const detail = stderr || (err instanceof Error ? err.message : String(err));
    throw new Error(
      `Git comparison failed in "${cwd}" for 'git ${args.join(" ")}': ${detail}. Ensure commit history for the base ref is available (e.g. fetch unshallow history).`
    );
  }
}

/**
 * Resolve all added, copied, modified, renamed, type-changed, or untracked files under `cwd`
 * relative to `base` (auto-detected if omitted), scoped strictly to `cwd` even inside
 * a shared parent git worktree. When `includeDeleted` is set (for architecture checks),
 * keeps deleted files and emits both sides of renames (`--no-renames`).
 */
export function resolveChangedFiles(opts: {
  cwd: string;
  base?: string;
  extensions?: readonly string[];
  includeDeleted?: boolean;
  allowHeadFallback?: boolean;
  excludeBuildDirs?: boolean;
}): { baseRef: string; isUnborn: boolean; files: string[] } {
  const baseResolution = resolveBaseRef(opts.cwd, opts.base, {
    allowHeadFallback: opts.allowHeadFallback,
  });
  const baseRef = baseResolution.ref;
  const isUnborn = baseResolution.kind === "unborn";
  const candidates = new Set<string>();
  const diffFilter = opts.includeDeleted ? "--diff-filter=ACMRDT" : "--diff-filter=ACMRT";
  const renameFlags = opts.includeDeleted ? ["--no-renames"] : [];

  if (!isUnborn && baseRef !== "HEAD") {
    for (const f of collectGitNulPaths(opts.cwd, [
      "diff",
      "--relative",
      "--name-only",
      ...renameFlags,
      diffFilter,
      `${baseRef}...HEAD`,
    ])) {
      candidates.add(f);
    }
  }

  if (!isUnborn) {
    for (const f of collectGitNulPaths(opts.cwd, [
      "diff",
      "--cached",
      "--relative",
      "--name-only",
      ...renameFlags,
      diffFilter,
    ])) {
      candidates.add(f);
    }
    for (const f of collectGitNulPaths(opts.cwd, [
      "diff",
      "--relative",
      "--name-only",
      ...renameFlags,
      diffFilter,
    ])) {
      candidates.add(f);
    }
  } else {
    for (const f of collectGitNulPaths(opts.cwd, [
      "diff",
      "--cached",
      "--relative",
      "--name-only",
      ...renameFlags,
      diffFilter,
    ])) {
      candidates.add(f);
    }
  }

  for (const f of collectGitNulPaths(opts.cwd, ["ls-files", "--others", "--exclude-standard"])) {
    candidates.add(f);
  }

  const extSet = opts.extensions
    ? new Set(opts.extensions.map((ext) => ext.toLowerCase()))
    : null;

  const excludeBuildDirs = opts.excludeBuildDirs ?? true;
  const filtered: string[] = [];
  for (const relPath of candidates) {
    if (/(^|\/)\.git\//i.test(relPath)) continue;
    if (excludeBuildDirs && IGNORED_SEGMENT_RE.test(relPath)) continue;
    if (extSet && !extSet.has(extname(relPath).toLowerCase())) continue;
    if (!opts.includeDeleted && !existsSync(join(opts.cwd, relPath))) continue;
    filtered.push(relPath);
  }

  filtered.sort();
  return { baseRef, isUnborn, files: filtered };
}
