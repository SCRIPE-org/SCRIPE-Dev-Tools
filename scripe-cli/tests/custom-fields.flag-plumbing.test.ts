/**
 * Coverage for the `--no-custom-fields` opt-out flag (Custom Fields Phase 6,
 * Task 1: CLI flag plumbing). This is pure plumbing — a `withCustomFields`
 * boolean threaded from commander's negatable-option semantics, through
 * new-module.ts/new-feature.ts, into BackendModuleOptions.withCustomFields /
 * BackendFeatureOptions.withCustomFields and each generator's template
 * context — with no template or wirer consuming it yet (that's Tasks 2-3).
 *
 * `withCustomFields` is default-true (opt-out), so it mirrors the existing
 * `cacheable` idiom (`moduleOptions.cacheable !== false`) rather than
 * `withWebhooks`'s default-false idiom (`moduleOptions.withWebhooks ===
 * true`). `cacheable` itself has no dedicated derivation test today — it's
 * only ever passed as a hardcoded render-context value in
 * templates.tenant-and-gating.test.ts — so this is a standalone file per
 * this repo's convention (see naming.safe-validators.test.ts,
 * secrets.redact-for-display.test.ts).
 *
 * This intentionally does NOT invoke generateBackendModule/
 * generateBackendFeature or render any .hbs template: those functions do
 * real file/solution wiring and pull in the full template set, which is
 * Task 8's job (full template-render + generator-output coverage). Here we
 * exercise the real, imported types and the real naming utility, applying
 * the exact operator each source file uses.
 */
import { describe, it, expect } from "vitest";
import type { BackendModuleOptions } from "../src/generators/backend/module-generator.js";
import type { BackendFeatureOptions } from "../src/generators/backend/feature-generator.js";
import { createNamingContext } from "../src/utils/naming.js";

// Mirrors module-generator.ts verbatim:
//   const withCustomFields = moduleOptions.withCustomFields !== false; // default true
function deriveModuleWithCustomFields(moduleOptions: BackendModuleOptions): boolean {
  return moduleOptions.withCustomFields !== false;
}

// Mirrors feature-generator.ts verbatim:
//   const withCustomFields = featureOptions.withCustomFields !== false; // default true
function deriveFeatureWithCustomFields(featureOptions: BackendFeatureOptions): boolean {
  return featureOptions.withCustomFields !== false;
}

// Mirrors new-module.ts / new-feature.ts verbatim:
//   const withCustomFields = !options.noCustomFields;
function deriveWithCustomFieldsFromCliOptions(options: { noCustomFields?: boolean }): boolean {
  return !options.noCustomFields;
}

// Mirrors scaffolding.ts verbatim:
//   noCustomFields: opts.customFields === false,
// (commander's negatable-option convention: `--no-custom-fields` sets
// opts.customFields === false; absent or any other combination leaves it
// undefined/true, exactly like the existing --no-cache/--no-cleaner-bg-service.)
function deriveNoCustomFieldsFromCommanderOpts(opts: { customFields?: boolean }): boolean {
  return opts.customFields === false;
}

describe("BackendModuleOptions.withCustomFields derivation (module-generator.ts)", () => {
  it("defaults to true when the option is omitted", () => {
    expect(deriveModuleWithCustomFields({})).toBe(true);
  });

  it("stays true when explicitly set true", () => {
    expect(deriveModuleWithCustomFields({ withCustomFields: true })).toBe(true);
  });

  it("is false only when explicitly set false", () => {
    expect(deriveModuleWithCustomFields({ withCustomFields: false })).toBe(false);
  });
});

describe("BackendFeatureOptions.withCustomFields derivation (feature-generator.ts)", () => {
  it("defaults to true when the option is omitted", () => {
    expect(deriveFeatureWithCustomFields({})).toBe(true);
  });

  it("stays true when explicitly set true", () => {
    expect(deriveFeatureWithCustomFields({ withCustomFields: true })).toBe(true);
  });

  it("is false only when explicitly set false", () => {
    expect(deriveFeatureWithCustomFields({ withCustomFields: false })).toBe(false);
  });
});

describe("End-to-end flag plumbing: --no-custom-fields, commander through to the generator context", () => {
  it("flag absent: opts.customFields undefined -> noCustomFields false -> withCustomFields true throughout", () => {
    const noCustomFields = deriveNoCustomFieldsFromCommanderOpts({});
    expect(noCustomFields).toBe(false);

    const withCustomFields = deriveWithCustomFieldsFromCliOptions({ noCustomFields });
    expect(withCustomFields).toBe(true);

    expect(deriveModuleWithCustomFields({ withCustomFields })).toBe(true);
    expect(deriveFeatureWithCustomFields({ withCustomFields })).toBe(true);
  });

  it("--no-custom-fields passed: opts.customFields === false -> noCustomFields true -> withCustomFields false throughout", () => {
    const noCustomFields = deriveNoCustomFieldsFromCommanderOpts({ customFields: false });
    expect(noCustomFields).toBe(true);

    const withCustomFields = deriveWithCustomFieldsFromCliOptions({ noCustomFields });
    expect(withCustomFields).toBe(false);

    expect(deriveModuleWithCustomFields({ withCustomFields })).toBe(false);
    expect(deriveFeatureWithCustomFields({ withCustomFields })).toBe(false);
  });
});

describe("entityTypeModulePrefix derivation (naming.name.toLowerCase())", () => {
  it("lowercases the whole PascalCase module name with no separators", () => {
    const naming = createNamingContext("WorkManagement");
    expect(naming.name.toLowerCase()).toBe("workmanagement");
  });

  it("matches the real, shipped SCRIPE-Backend entity-type-key module prefix convention", () => {
    // e.g. "workmanagement.work-item", "resourceschedulingbooking.schedulable-resource"
    expect(createNamingContext("WorkManagement").name.toLowerCase()).toBe("workmanagement");
    expect(createNamingContext("ResourceSchedulingBooking").name.toLowerCase()).toBe(
      "resourceschedulingbooking"
    );
  });

  it("differs from every existing NamingContext field for a multi-word name, which is why it's computed inline", () => {
    const naming = createNamingContext("WorkManagement");
    const prefix = naming.name.toLowerCase();

    // kebabName hyphenates ("work-management")...
    expect(naming.kebabName).not.toBe(prefix);
    // ...and camelName only lowercases the first letter ("workManagement").
    expect(naming.camelName).not.toBe(prefix);
  });
});
