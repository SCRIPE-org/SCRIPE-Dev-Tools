import { afterEach, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  CSHARPIER_EXTENSIONS,
  OXLINT_EXTENSIONS,
  assertSafeGitRef,
  chunkFileArgs,
  extensionsForRoot,
  resolveBaseRef,
  resolveChangedFiles,
} from "../src/utils/git-changed-files.js";

function runGit(cwd: string, args: string[]): string {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf-8",
    stdio: ["ignore", "pipe", "pipe"],
    shell: false,
  }).trim();
}

function writeRel(repoDir: string, relPath: string, content: string): void {
  const full = path.join(repoDir, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, "utf-8");
}

describe("git-changed-files utility", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  function createTempGitRepo(branch = "development"): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "scripe-git-changed-"));
    tempDirs.push(dir);
    runGit(dir, ["init", "-b", branch]);
    runGit(dir, ["config", "user.name", "SCRIPE Test"]);
    runGit(dir, ["config", "user.email", "test@scripe.local"]);
    return dir;
  }

  describe("assertSafeGitRef", () => {
    it("accepts standard branch, tag, remote, and relative git refs", () => {
      expect(assertSafeGitRef("origin/development")).toBe("origin/development");
      expect(assertSafeGitRef("main")).toBe("main");
      expect(assertSafeGitRef("HEAD~1")).toBe("HEAD~1");
      expect(assertSafeGitRef("release/v2.0_rc1")).toBe("release/v2.0_rc1");
      expect(assertSafeGitRef("refs/heads/feature/academy")).toBe("refs/heads/feature/academy");
    });

    it("rejects empty strings, leading dashes, traversal, whitespace, and shell metacharacters", () => {
      for (const bad of [
        "",
        "   ",
        "--exec=evil",
        "-n",
        "origin/development..HEAD",
        "a..b",
        "origin/dev elop",
        "main;rm -rf /",
        "main|cat",
        "main&whoami",
        "`id`",
        "$(id)",
        "ref\nline",
        "a".repeat(129),
      ]) {
        expect(() => assertSafeGitRef(bad), `Expected '${bad}' to be rejected`).toThrow();
      }
    });
  });

  describe("chunkFileArgs", () => {
    it("returns [] for empty file lists", () => {
      expect(chunkFileArgs([])).toEqual([]);
    });

    it("splits deterministically by maxFiles and maxChars", () => {
      const files = Array.from({ length: 10 }, (_, i) => `src/Module/File${i}.cs`);
      const byCount = chunkFileArgs(files, { maxFiles: 4, maxChars: 10_000 });
      expect(byCount).toHaveLength(3);
      expect(byCount.map((c) => c.length)).toEqual([4, 4, 2]);
      expect(byCount.flat()).toEqual(files);

      // Each path above is 22 chars (+3 = 25 budget). maxChars=55 fits 2 files per batch.
      const byChars = chunkFileArgs(files, { maxFiles: 100, maxChars: 55 });
      expect(byChars).toHaveLength(5);
      expect(byChars.every((c) => c.length === 2)).toBe(true);
      expect(byChars.flat()).toEqual(files);
    });

    it("always emits a batch for a single file longer than maxChars", () => {
      const longPath = "src/" + "a".repeat(120) + ".cs";
      expect(chunkFileArgs([longPath, "src/b.cs"], { maxFiles: 10, maxChars: 40 })).toEqual([
        [longPath],
        ["src/b.cs"],
      ]);
    });
  });

  describe("extensionsForRoot", () => {
    it("maps backend to CSharpier extensions and frontend/docs to oxlint extensions", () => {
      expect(extensionsForRoot("backend")).toEqual(CSHARPIER_EXTENSIONS);
      expect(extensionsForRoot("frontend")).toEqual(OXLINT_EXTENSIONS);
      expect(extensionsForRoot("docs")).toEqual(OXLINT_EXTENSIONS);
    });
  });

  describe("resolveBaseRef & resolveChangedFiles (real git repos)", () => {
    it("captures branch commits + staged + unstaged + untracked, while excluding untouched, deleted, ignored, and mismatched files", () => {
      const repo = createTempGitRepo("development");

      // Base commit on development
      writeRel(repo, "src/Untouched.cs", "class Untouched {}\n");
      writeRel(repo, "src/ToModify.cs", "class ToModify {}\n");
      writeRel(repo, "src/ToDeleteInBranch.cs", "class ToDelete {}\n");
      writeRel(repo, "src/DeletedAfterCommit.cs", "class Del2 {}\n");
      runGit(repo, ["add", "."]);
      runGit(repo, ["commit", "-m", "base commit"]);

      // Feature branch commits
      runGit(repo, ["checkout", "-b", "feature/academy"]);
      writeRel(repo, "src/AddedOnBranch.cs", "class AddedOnBranch {}\n");
      writeRel(repo, "src/Module.csproj", "<Project />\n");
      writeRel(repo, "src/ToModify.cs", "class ToModify { int X; }\n");
      writeRel(repo, "src/DeletedAfterCommit.cs", "class Del2 { int Y; }\n");
      writeRel(repo, "docs/README.md", "# Docs\n");
      writeRel(repo, "src/bin/Debug/Generated.cs", "class BinObj {}\n");
      writeRel(repo, "src/obj/Temp.cs", "class ObjTemp {}\n");
      runGit(repo, ["rm", "src/ToDeleteInBranch.cs"]);
      runGit(repo, ["add", "."]);
      runGit(repo, ["commit", "-m", "feature changes"]);

      // Working tree state: staged, unstaged, untracked, and deleted-on-disk
      writeRel(repo, "src/StagedNew.cs", "class StagedNew {}\n");
      runGit(repo, ["add", "src/StagedNew.cs"]);

      writeRel(repo, "src/UnstagedEdit.cs", "class UnstagedEdit {}\n");
      runGit(repo, ["add", "src/UnstagedEdit.cs"]);
      runGit(repo, ["commit", "-m", "add file for unstaged edit"]);
      writeRel(repo, "src/UnstagedEdit.cs", "class UnstagedEdit { int Z; }\n");

      writeRel(repo, "src/UntrackedBrandNew.props", "<Project />\n");
      fs.unlinkSync(path.join(repo, "src/DeletedAfterCommit.cs"));

      const autoResolved = resolveChangedFiles({
        cwd: repo,
        extensions: CSHARPIER_EXTENSIONS,
      });

      expect(autoResolved.baseRef).toBe("development");
      expect(autoResolved.files).toEqual([
        "src/AddedOnBranch.cs",
        "src/Module.csproj",
        "src/StagedNew.cs",
        "src/ToModify.cs",
        "src/UnstagedEdit.cs",
        "src/UntrackedBrandNew.props",
      ]);

      // Explicitly ensure excluded paths are absent
      expect(autoResolved.files).not.toContain("src/Untouched.cs");
      expect(autoResolved.files).not.toContain("src/ToDeleteInBranch.cs");
      expect(autoResolved.files).not.toContain("src/DeletedAfterCommit.cs");
      expect(autoResolved.files).not.toContain("docs/README.md");
      expect(autoResolved.files).not.toContain("src/bin/Debug/Generated.cs");
      expect(autoResolved.files).not.toContain("src/obj/Temp.cs");
    });

    it("falls back to UNBORN in a repo with zero commits and still returns staged/untracked files", () => {
      const repo = createTempGitRepo("development");
      writeRel(repo, "src/a.ts", "export const a = 1;\n");
      writeRel(repo, "src/b.tsx", "export const B = () => null;\n");
      writeRel(repo, "node_modules/pkg/index.ts", "export {};\n");
      runGit(repo, ["add", "src/a.ts"]);

      const resolved = resolveChangedFiles({
        cwd: repo,
        extensions: OXLINT_EXTENSIONS,
      });
      expect(resolved.baseRef).toBe("UNBORN");
      expect(resolved.isUnborn).toBe(true);
      expect(resolved.files).toEqual(["src/a.ts", "src/b.tsx"]);
      expect(resolveBaseRef(repo, undefined, { allowHeadFallback: false })).toEqual({
        kind: "unborn",
        ref: "UNBORN",
      });
    });

    it("throws clear diagnostics on missing explicit --base ref or non-git directory", () => {
      const repo = createTempGitRepo("main");
      writeRel(repo, "README.md", "init\n");
      runGit(repo, ["add", "."]);
      runGit(repo, ["commit", "-m", "init"]);

      expect(() => resolveBaseRef(repo, "does-not-exist")).toThrow(/was not found/);

      const nonGit = fs.mkdtempSync(path.join(os.tmpdir(), "scripe-nongit-"));
      tempDirs.push(nonGit);
      expect(() => resolveBaseRef(nonGit)).toThrow(/not a git repository/);

      const topicRepo = createTempGitRepo("topic-only");
      writeRel(topicRepo, "src/topic.ts", "export const topic = 1;\n");
      runGit(topicRepo, ["add", "."]);
      runGit(topicRepo, ["commit", "-m", "topic init"]);
      expect(resolveBaseRef(topicRepo)).toEqual({ kind: "resolved", ref: "HEAD" });
      expect(() => resolveBaseRef(topicRepo, undefined, { allowHeadFallback: false })).toThrow(
        /HEAD fallback is disabled/
      );
      expect(() => resolveChangedFiles({ cwd: topicRepo, allowHeadFallback: false })).toThrow(
        /HEAD fallback is disabled/
      );
      expect(resolveBaseRef(topicRepo, "HEAD", { allowHeadFallback: false })).toEqual({
        kind: "resolved",
        ref: "HEAD",
      });

      const unbornNamedBranchRepo = createTempGitRepo("UNBORN");
      writeRel(unbornNamedBranchRepo, "src/base.ts", "export const b = 1;\n");
      runGit(unbornNamedBranchRepo, ["add", "."]);
      runGit(unbornNamedBranchRepo, ["commit", "-m", "base on branch UNBORN"]);
      runGit(unbornNamedBranchRepo, ["checkout", "-b", "feat/work"]);
      writeRel(unbornNamedBranchRepo, "src/committed-on-feat.ts", "export const c = 1;\n");
      runGit(unbornNamedBranchRepo, ["add", "."]);
      runGit(unbornNamedBranchRepo, ["commit", "-m", "feat work"]);
      writeRel(unbornNamedBranchRepo, "src/unstaged.ts", "export const u = 1;\n");
      runGit(unbornNamedBranchRepo, ["add", "src/unstaged.ts"]);
      writeRel(unbornNamedBranchRepo, "src/unstaged.ts", "export const u = 2;\n");

      expect(resolveBaseRef(unbornNamedBranchRepo, "UNBORN", { allowHeadFallback: false })).toEqual({
        kind: "resolved",
        ref: "UNBORN",
      });
      const unbornBranchDiff = resolveChangedFiles({
        cwd: unbornNamedBranchRepo,
        base: "UNBORN",
        extensions: OXLINT_EXTENSIONS,
        allowHeadFallback: false,
      });
      expect(unbornBranchDiff.isUnborn).toBe(false);
      expect(unbornBranchDiff.baseRef).toBe("UNBORN");
      expect(unbornBranchDiff.files).toEqual(["src/committed-on-feat.ts", "src/unstaged.ts"]);
    });

    it("supports includeDeleted for boundary deletion checks and resolves nested scan roots under a shared parent git repo", () => {
      const monoRoot = createTempGitRepo("development");
      writeRel(monoRoot, "frontend/src/shell/Loading.tsx", "export default () => null;\n");
      writeRel(monoRoot, "backend/src/Base.cs", "class Base {}\n");
      runGit(monoRoot, ["add", "."]);
      runGit(monoRoot, ["commit", "-m", "base"]);

      runGit(monoRoot, ["checkout", "-b", "feat/nested"]);
      writeRel(monoRoot, "frontend/src/core/NewFrame.tsx", "<iframe />\n");
      runGit(monoRoot, ["rm", "frontend/src/shell/Loading.tsx"]);
      runGit(monoRoot, ["add", "."]);
      runGit(monoRoot, ["commit", "-m", "frontend nested commit"]);

      const feDir = path.join(monoRoot, "frontend");
      const beDir = path.join(monoRoot, "backend");

      // Committed files under nested scan root must NOT be prefixed with 'frontend/'
      const feStandard = resolveChangedFiles({ cwd: feDir, base: "development" });
      expect(feStandard.files).toEqual(["src/core/NewFrame.tsx"]);

      const feWithDeleted = resolveChangedFiles({
        cwd: feDir,
        base: "development",
        includeDeleted: true,
      });
      expect(feWithDeleted.files).toEqual(["src/core/NewFrame.tsx", "src/shell/Loading.tsx"]);

      const beScoped = resolveChangedFiles({ cwd: beDir, base: "development" });
      expect(beScoped.files).toEqual([]);
    });

    it("fails loudly when git diff cannot compare against base ref (e.g. orphan branch with no common history)", () => {
      const repo = createTempGitRepo("development");
      writeRel(repo, "a.ts", "export const a = 1;\n");
      runGit(repo, ["add", "."]);
      runGit(repo, ["commit", "-m", "dev base"]);

      runGit(repo, ["checkout", "--orphan", "orphan-branch"]);
      writeRel(repo, "b.ts", "export const b = 2;\n");
      runGit(repo, ["add", "."]);
      runGit(repo, ["commit", "-m", "orphan root"]);

      expect(() => resolveChangedFiles({ cwd: repo, base: "development" })).toThrow(
        /Git comparison failed/
      );
    });

    it("uses NUL-delimited literal paths (-z) and retains both sides of renames and T type-changes in includeDeleted mode", () => {
      const repo = createTempGitRepo("development");
      writeRel(repo, "src/shell/workspace-a/Loading.tsx", "export default () => null;\n");
      writeRel(repo, "src/keep.ts", "export const k = 1;\n");
      const targetBlob = execFileSync("git", ["hash-object", "-w", "--stdin"], {
        cwd: repo,
        input: "src/keep.ts",
        encoding: "utf-8",
      }).trim();
      runGit(repo, ["add", "."]);
      runGit(repo, ["update-index", "--add", "--cacheinfo", "120000", targetBlob, "src/type-changed.ts"]);
      runGit(repo, ["commit", "-m", "base"]);

      runGit(repo, ["checkout", "-b", "feat/round2-git"]);
      fs.mkdirSync(path.join(repo, "src/shell/workspace-b"), { recursive: true });
      runGit(repo, ["mv", "src/shell/workspace-a/Loading.tsx", "src/shell/workspace-b/Loading.tsx"]);
      // Simulate tracked symlink (120000) replaced by a regular source file (100644) -> git status 'T'
      writeRel(repo, "src/type-changed.ts", "export const realSource = true;\n");
      const regularBlob = runGit(repo, ["hash-object", "-w", "src/type-changed.ts"]);
      runGit(repo, ["update-index", "--cacheinfo", "100644", regularBlob, "src/type-changed.ts"]);
      runGit(repo, ["commit", "-m", "move loading boundary and write regular file"]);
      expect(
        runGit(repo, ["diff", "--name-status", "development..HEAD", "--", "src/type-changed.ts"])
      ).toMatch(/^T\t/);

      // Also verify non-ASCII untracked filename stays literal (not C-escaped quotes) even with core.quotePath=true
      writeRel(repo, "src/café-widget.tsx", "export const Cafe = () => null;\n");

      const standard = resolveChangedFiles({ cwd: repo, base: "development" });
      expect(standard.files).toEqual([
        "src/café-widget.tsx",
        "src/shell/workspace-b/Loading.tsx",
        "src/type-changed.ts",
      ]);

      const withDeleted = resolveChangedFiles({
        cwd: repo,
        base: "development",
        includeDeleted: true,
      });
      expect(withDeleted.files).toEqual([
        "src/café-widget.tsx",
        "src/shell/workspace-a/Loading.tsx",
        "src/shell/workspace-b/Loading.tsx",
        "src/type-changed.ts",
      ]);

      // Architecture callers pass excludeBuildDirs: false so tracked definitions under bin/dist are preserved
      writeRel(repo, "src/modules/bin/permissions.ts", "export const BIN_PERMS = { K: 'v' };\n");
      runGit(repo, ["add", "-f", "--", "src/modules/bin/permissions.ts"]);
      runGit(repo, ["commit", "-m", "add tracked bin module permissions"]);
      expect(
        resolveChangedFiles({ cwd: repo, base: "development", includeDeleted: true }).files
      ).not.toContain("src/modules/bin/permissions.ts");
      expect(
        resolveChangedFiles({
          cwd: repo,
          base: "development",
          includeDeleted: true,
          excludeBuildDirs: false,
        }).files
      ).toContain("src/modules/bin/permissions.ts");
    });
  });
});
