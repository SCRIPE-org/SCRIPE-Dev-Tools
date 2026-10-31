/** Phase 13 — undo journal: records fs mutations and restores them. */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyUndo, finishJournal, isJournaledCommand, listJournals, planUndo, startJournal } from "../src/utils/journal.js";

let root: string;
beforeEach(() => { root = fs.realpathSync(mkdtempSync(join(tmpdir(), "scripe-journal-"))); });
afterEach(() => { finishJournal(); rmSync(root, { recursive: true, force: true }); });

function run(fn: () => void) {
  startJournal("new-test", root);
  fn();
  return finishJournal();
}

describe("journal recording + undo", () => {
  it("records create / modify / delete / mkdir and restores the exact previous state", () => {
    fs.writeFileSync(join(root, "keep.txt"), "original");
    fs.writeFileSync(join(root, "gone.txt"), "will be deleted");

    const manifest = run(() => {
      fs.mkdirSync(join(root, "a", "b"), { recursive: true });
      fs.writeFileSync(join(root, "a", "b", "new.cs"), "new file");
      fs.writeFileSync(join(root, "keep.txt"), "modified");
      fs.writeFileSync(join(root, "keep.txt"), "modified twice"); // second write must not overwrite the backup
      fs.unlinkSync(join(root, "gone.txt"));
    })!;

    expect(manifest.entries.map((e) => e.op).sort()).toEqual(["create", "delete", "mkdir", "mkdir", "modify"]); // a/ and a/b/
    expect(fs.readFileSync(join(root, "keep.txt"), "utf8")).toBe("modified twice");

    const plan = planUndo(root, manifest);
    expect(plan.every((p) => p.action !== "skip")).toBe(true);
    const result = applyUndo(root, manifest, plan);

    expect(result.skipped).toBe(0);
    expect(fs.readFileSync(join(root, "keep.txt"), "utf8")).toBe("original");
    expect(fs.readFileSync(join(root, "gone.txt"), "utf8")).toBe("will be deleted");
    expect(fs.existsSync(join(root, "a"))).toBe(false); // created dirs removed (they became empty)
    expect(listJournals(root)[0].undone).toBe(true);
  });

  it("protects files edited after generation unless forced", () => {
    const manifest = run(() => fs.writeFileSync(join(root, "gen.cs"), "generated"))!;
    fs.writeFileSync(join(root, "gen.cs"), "hand edited");
    const safe = planUndo(root, manifest);
    expect(safe[0].action).toBe("skip");
    expect(safe[0].reason).toMatch(/--force/);
    expect(planUndo(root, manifest, true)[0].action).toBe("delete-file");
  });

  it("does not journal when nothing changed, and ignores node_modules/.git/.scripe", () => {
    expect(run(() => undefined)).toBeNull();
    const manifest = run(() => {
      fs.mkdirSync(join(root, "node_modules"), { recursive: true });
      fs.writeFileSync(join(root, "node_modules", "x.js"), "x");
      fs.writeFileSync(join(root, "real.ts"), "real");
    })!;
    expect(manifest.entries.filter((e) => e.op === "create").map((e) => e.path)).toEqual([join(root, "real.ts")]);
  });

  it("drops net-zero changes (file created then deleted in the same run)", () => {
    const manifest = run(() => {
      fs.writeFileSync(join(root, "tmp.txt"), "x");
      fs.rmSync(join(root, "tmp.txt"));
      fs.writeFileSync(join(root, "kept.txt"), "k");
    })!;
    expect(manifest.entries.map((e) => e.path)).toEqual([join(root, "kept.txt")]);
  });

  it("restores the real fs functions after finishing", () => {
    const before = fs.writeFileSync;
    run(() => fs.writeFileSync(join(root, "a.txt"), "a"));
    expect(fs.writeFileSync).toBe(before);
  });
});

describe("which commands are journaled", () => {
  it("journals mutating generators but never previews, dry runs or reads", () => {
    for (const n of ["new-module", "new-feature", "remove-feature", "evolve-entity", "sync-api", "add-bg-service", "rebrand"]) expect(isJournaledCommand(n)).toBe(true);
    for (const n of ["gen-preview", "undo", "lint", "info", "doctor", "list"]) expect(isJournaledCommand(n)).toBe(false);
    expect(isJournaledCommand("new-module", { dryRun: true })).toBe(false);
    expect(isJournaledCommand("sync-api", { check: true })).toBe(false);
  });
});
