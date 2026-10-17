/**
 * Regression tests for the frontend architecture scanner's module-root
 * resolution.
 *
 * `discoverFrontendModules` walks `src/modules/<category>/<mod>` and has to
 * cope with three real on-disk shapes for a module:
 *   1. flat           - catDir/mod/src                     (e.g. venue/facility)
 *   2. multi-feature  - catDir/mod/<feature>/src, one or more, with mod/
 *      holding only shared files (di.ts, index.ts, permission-constants.ts)
 *      (e.g. hrms/hrms/staff-member, shared/auth/signin)
 *   3. a degenerate case of (2) with exactly one subdirectory, which used to
 *      be hardcoded as literally named "core" (catDir/mod/core/src)
 *
 * `discoverFrontendModules` used to only recognize shapes (1) and the
 * literal "core" spelling of (3), via a `coreNested: boolean` flag that
 * `scanFrontendFeature` used to guess the module root by counting ".." hops
 * off srcPath (one hop if flat, two if coreNested). That had two failure
 * modes:
 *   - Any mod whose real feature subdirectories were NOT literally named
 *     "core" (e.g. hrms/hrms/staff-member, admin/ecosystem/recycle-bin) was
 *     never discovered at all - contributed zero features, zero violations,
 *     with no error or warning.
 *   - A mod that had BOTH a literal core/ subdirectory AND real sibling
 *     features (e.g. shared/auth: core/, signin/, signup/, account-setup/,
 *     password-reset/) matched the literal "core" fallback and reported only
 *     that one core feature, silently dropping the other real ones - looking
 *     like it was working while still missing most of the module.
 *
 * The fix replaces the boolean with an explicit `moduleRoot` computed by
 * discoverFrontendModules itself (it already knows the catDir/mod boundary),
 * and generalizes discovery to treat ANY subdirectory of mod/ that owns a
 * src/ as a real feature, not just one literally named "core".
 *
 * These tests run against the real SCRIPE-Frontend tree in this repo (not a
 * synthetic fixture) because the defect is specifically about mismatches
 * between real, differently-shaped module layouts that exist there.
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
  it("marks a standalone (direct-src) module's moduleRoot as its own directory", () => {
    const modules = discoverFrontendModules(frontendRoot);
    const docs = modules.find((m) => m.module === "shared/docs");
    expect(docs, "shared/docs should be discovered").toBeTruthy();
    expect(docs!.features[0].moduleRoot).toBe(join(frontendRoot, "src", "modules", "shared", "docs"));
  });

  it("discovers every real feature subdirectory of a multi-feature module (hrms/hrms), not just literally-named ones", () => {
    const modules = discoverFrontendModules(frontendRoot);
    const hrms = modules.find((m) => m.module === "hrms/hrms");
    expect(hrms, "hrms/hrms should be discovered").toBeTruthy();

    const names = hrms!.features.map((f) => f.name).sort();
    expect(names).toEqual([
      "certification",
      "employment-record",
      "qualification",
      "staff-assignment",
      "staff-availability",
      "staff-competency",
      "staff-member",
    ]);

    const moduleRoot = join(frontendRoot, "src", "modules", "hrms", "hrms");
    for (const feat of hrms!.features) {
      expect(feat.moduleRoot, `${feat.name} moduleRoot`).toBe(moduleRoot);
      expect(feat.srcPath).toBe(join(moduleRoot, feat.name, "src"));
    }
  });

  it("discovers all sibling features of a module that also happens to have a literal core/ subdirectory (shared/auth)", () => {
    const modules = discoverFrontendModules(frontendRoot);
    const auth = modules.find((m) => m.module === "shared/auth");
    expect(auth, "shared/auth should be discovered").toBeTruthy();

    const names = auth!.features.map((f) => f.name).sort();
    expect(names).toEqual(["account-setup", "core", "password-reset", "signin", "signup"]);
  });

  it("does not report a missing di.ts for shared/docs, which has one one directory up from src/", () => {
    const modules = discoverFrontendModules(frontendRoot);
    const docs = modules.find((m) => m.module === "shared/docs")!;
    const feat = docs.features[0];
    expect(existsSync(join(frontendRoot, "src", "modules", "shared", "docs", "di.ts"))).toBe(true);

    const violations = scanFrontendFeature(feat.srcPath, feat.name, docs.module, "deep", feat.moduleRoot);
    const diViolation = violations.find((v) => v.rule.startsWith("FE-016"));
    expect(diViolation, JSON.stringify(diViolation)).toBeUndefined();
  }, 30000);

  it("does not report a missing di.ts for a multi-feature module's real features (hrms/hrms/staff-member)", () => {
    const modules = discoverFrontendModules(frontendRoot);
    const hrms = modules.find((m) => m.module === "hrms/hrms")!;
    const staffMember = hrms.features.find((f) => f.name === "staff-member");
    expect(staffMember, "hrms/hrms/staff-member should be discovered").toBeTruthy();
    expect(existsSync(join(frontendRoot, "src", "modules", "hrms", "hrms", "di.ts"))).toBe(true);

    const violations = scanFrontendFeature(staffMember!.srcPath, staffMember!.name, hrms.module, "deep", staffMember!.moduleRoot);
    const diViolation = violations.find((v) => v.rule.startsWith("FE-016"));
    expect(diViolation, JSON.stringify(diViolation)).toBeUndefined();
  });

  it("excludes _template even when nested one level inside a category (modules/shared/_template)", () => {
    const modules = discoverFrontendModules(frontendRoot);
    const template = modules.find((m) => m.module === "shared/_template" || m.module === "_template");
    expect(template, "shared/_template must be excluded from discovery").toBeUndefined();
  });
});
