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
 *     "core" (e.g. hrms/hrms/staff-member, user/ecosystem/recycle-bin) was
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
 * Multi-feature layout cases run against the real SCRIPE-Frontend tree. The
 * standalone and nested utility edge cases use temporary fixtures because the
 * docs portal is now decoupled from SCRIPE-Frontend and no longer owns a
 * `shared/docs` module there.
 */
import { describe, it, expect } from "vitest";
import { fileURLToPath } from "url";
import { dirname, join, resolve } from "path";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { discoverFrontendModules, scanFrontendFeature } from "../src/commands/arch-check-scanner.js";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
// Isolated worktrees can point these read-only integration checks at a sibling checkout.
const frontendRoot = process.env.SCRIPE_FRONTEND_ROOT || join(repoRoot, "SCRIPE-Frontend");
const hasFrontend = existsSync(join(frontendRoot, "src", "modules"));
if (process.env.SCRIPE_FRONTEND_ROOT && !hasFrontend) {
  throw new Error("SCRIPE_FRONTEND_ROOT must contain src/modules");
}

function withFrontendFixture(assertions: (root: string) => void): void {
  const root = mkdtempSync(join(tmpdir(), "scripe-arch-check-"));
  try {
    assertions(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

it("discovers operational user identity features without a sibling frontend checkout", () => {
  withFrontendFixture((root) => {
    const moduleRoot = join(root, "src", "modules", "user", "identity");
    mkdirSync(join(moduleRoot, "tenants", "src"), { recursive: true });
    const identity = discoverFrontendModules(root).find((entry) => entry.module === "user/identity");
    expect(identity?.features).toEqual([
      expect.objectContaining({ name: "tenants", moduleRoot, srcPath: join(moduleRoot, "tenants", "src") }),
    ]);
  });
});

describe.skipIf(!hasFrontend)("discoverFrontendModules / scanFrontendFeature — module-root resolution", () => {
  it("marks a standalone direct-src module's moduleRoot as its own directory", () => {
    withFrontendFixture((root) => {
      const moduleRoot = join(root, "src", "modules", "docs");
      mkdirSync(join(moduleRoot, "src"), { recursive: true });

      const docs = discoverFrontendModules(root).find((module) => module.module === "docs");
      expect(docs, "standalone docs module should be discovered").toBeTruthy();
      expect(docs!.features[0].moduleRoot).toBe(moduleRoot);
    });
  });

  it("discovers every real feature subdirectory of a multi-feature module (hrms/hrms), not just literally-named ones", () => {
    const modules = discoverFrontendModules(frontendRoot);
    const hrms = modules.find((m) => m.module === "hrms/hrms");
    expect(hrms, "hrms/hrms should be discovered").toBeTruthy();

    const names = hrms!.features.map((f) => f.name).sort();
    expect(names).toEqual([
      "attendance",
      "certification",
      "employment-record",
      "jobs",
      "leaves",
      "overview",
      "payroll",
      "qualification",
      "recruitment",
      "schedules",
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

  it("does not report a missing di.ts for a nested utility module", () => {
    withFrontendFixture((root) => {
      const moduleRoot = join(root, "src", "modules", "shared", "docs");
      const srcPath = join(moduleRoot, "src");
      mkdirSync(srcPath, { recursive: true });
      writeFileSync(join(moduleRoot, "di.ts"), "export const di = {};\n");

      const docs = discoverFrontendModules(root).find((module) => module.module === "shared/docs");
      expect(docs, "nested docs utility should be discovered").toBeTruthy();
      const feature = docs!.features[0];
      expect(feature.moduleRoot).toBe(moduleRoot);

      const violations = scanFrontendFeature(feature.srcPath, feature.name, docs!.module, "deep", feature.moduleRoot);
      const diViolation = violations.find((violation) => violation.rule.startsWith("FE-016"));
      expect(diViolation, JSON.stringify(diViolation)).toBeUndefined();
    });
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
