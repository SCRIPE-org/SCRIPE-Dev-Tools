/**
 * Regression test for a false-positive in the frontend architecture scanner.
 *
 * `discoverFrontendModules` pushes standalone modules (direct `mod/src`, e.g.
 * "shared/docs") through the same `"category/mod"` module-name shape as
 * category modules nested under `mod/core/src` (e.g. "identity/user-groups").
 * `scanFrontendFeature` used to infer how many directories separate `srcPath`
 * from the module root by splitting `moduleName` on "/" and counting segments
 * — but that count is identical for both shapes, so it silently assumed every
 * "category/mod" module was core-nested. For a standalone module actually one
 * directory shallower, this made it check for `di.ts` one directory too high
 * (at the *category* root, e.g. `shared/di.ts`, which never exists) instead of
 * the real module root (`shared/docs/di.ts`), producing a false FE-016
 * "critical" violation on a module that has a correctly-placed di.ts.
 *
 * It also missed `_template` when nested one level inside a category
 * (`modules/shared/_template`) because the exclusion only checked the
 * top-level category name, letting the scaffold's placeholder .gitkeep
 * directories be scanned as if they were real code.
 *
 * These tests run against the real SCRIPE-Frontend tree in this repo
 * (not a synthetic fixture) because the defect is specifically about the
 * mismatch between two real, differently-shaped module layouts that already
 * exist there: standalone `shared/docs` (direct src/) vs nested
 * `hrms/hrms` (core/src/).
 */
import { describe, it, expect } from "vitest";
import { fileURLToPath } from "url";
import { dirname, join, resolve } from "path";
import { existsSync } from "fs";
import { discoverFrontendModules, scanFrontendFeature } from "../src/commands/arch-check-scanner.js";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const frontendRoot = join(repoRoot, "SCRIPE-Frontend");

const hasFrontend = existsSync(join(frontendRoot, "src", "modules"));

describe.skipIf(!hasFrontend)("discoverFrontendModules / scanFrontendFeature — module-root resolution", () => {
  it("marks a standalone (direct-src) module as not core-nested", () => {
    const modules = discoverFrontendModules(frontendRoot);
    const docs = modules.find((m) => m.module === "shared/docs");
    expect(docs, "shared/docs should be discovered").toBeTruthy();
    expect(docs!.features[0].coreNested).toBe(false);
  });

  it("marks a core/src-nested module as core-nested", () => {
    const modules = discoverFrontendModules(frontendRoot);
    const hrms = modules.find((m) => m.module === "hrms/hrms");
    expect(hrms, "hrms/hrms should be discovered").toBeTruthy();
    expect(hrms!.features[0].coreNested).toBe(true);
  });

  it("does not report a missing di.ts for shared/docs, which has one one directory up from src/", () => {
    const modules = discoverFrontendModules(frontendRoot);
    const docs = modules.find((m) => m.module === "shared/docs")!;
    const feat = docs.features[0];
    expect(existsSync(join(frontendRoot, "src", "modules", "shared", "docs", "di.ts"))).toBe(true);

    const violations = scanFrontendFeature(feat.srcPath, feat.name, docs.module, "deep", feat.coreNested);
    const diViolation = violations.find((v) => v.rule.startsWith("FE-016"));
    expect(diViolation, JSON.stringify(diViolation)).toBeUndefined();
  });

  it("excludes _template even when nested one level inside a category (modules/shared/_template)", () => {
    const modules = discoverFrontendModules(frontendRoot);
    const template = modules.find((m) => m.module === "shared/_template" || m.module === "_template");
    expect(template, "shared/_template must be excluded from discovery").toBeUndefined();
  });
});
