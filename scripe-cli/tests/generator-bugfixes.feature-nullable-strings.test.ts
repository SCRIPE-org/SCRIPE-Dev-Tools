/**
 * Coverage for a CS8618 warning found while verifying the six pre-existing
 * bugs in generator-bugfixes.pre-existing.test.ts: a real `dotnet build` after
 * `scripe new-feature <Module> <Entity> -p "Label:string"` (a non-required,
 * non-nullable string property — no `:required` modifier) warns "Non-nullable
 * property 'Label' must contain a non-null value when exiting constructor" on
 * three Feature templates: FeatureEntity.cs.hbs, FeatureCreateRequest.cs.hbs,
 * FeatureUpdateRequest.cs.hbs.
 *
 * Root cause: each template only appended `= null!;` when the property was
 * BOTH a string AND marked `:required`, but `isRequired` (had the `:required`
 * modifier) and "is this C# type non-nullable" are different axes — a plain
 * "Label:string" property is non-nullable (`csharpType` is exactly "string",
 * not "string?") without being `:required`. The condition needed to be keyed
 * on non-nullability (`csharpType === "string"`, since a nullable string
 * property already renders as "string?" and so never matches that equality),
 * not on the `:required` modifier.
 */
import { describe, it, expect } from "vitest";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { renderTemplate as renderTemplateRaw } from "../src/utils/template-engine.js";

const renderTemplate: typeof renderTemplateRaw = (...args) =>
  renderTemplateRaw(...args).replace(/\r\n/g, "\n");
import { createNamingContext } from "../src/utils/naming.js";

const templatesDir = join(dirname(fileURLToPath(import.meta.url)), "..", "templates");
const module_ = createNamingContext("WorkOrder");
const entity = createNamingContext("SecondThing");

// The exact non-required, non-nullable string shape that triggered the warning.
const nonRequiredString = {
  name: "Label",
  csharpType: "string",
  csharpResponseType: "string",
  isRequired: false,
  isNullable: false,
  isForeignKey: false,
  constraints: [],
};

// A genuinely nullable string ("Label:string?") must NOT get `= null!;` — the
// property is already allowed to be null, and forcing null! there would be
// pointless not a regression case exactly, but pins the `csharpType === "string"`
// (not "string?") equality is doing the right narrowing.
const nullableString = {
  ...nonRequiredString,
  csharpType: "string?",
};

// A non-string, non-required property (e.g. plain `int`) must never get the
// reference-type-only `= null!;` treatment.
const nonRequiredInt = {
  name: "Quantity",
  csharpType: "int",
  csharpResponseType: "int",
  isRequired: false,
  isNullable: false,
  isForeignKey: false,
  constraints: [],
};

describe("Fix: Feature templates null-forgive every non-nullable string property, not just :required ones", () => {
  it("FeatureEntity.cs.hbs adds `= null!;` to a non-required non-nullable string property", () => {
    const rendered = renderTemplate(templatesDir, "backend/feature/FeatureEntity.cs.hbs", {
      module: module_,
      entity,
      properties: [nonRequiredString],
    });
    expect(rendered).toContain("public string Label { get; set; } =\n      null!;");
  });

  it("FeatureCreateRequest.cs.hbs / FeatureUpdateRequest.cs.hbs add `= null!;` to a non-required non-nullable string property", () => {
    for (const tpl of ["FeatureCreateRequest.cs.hbs", "FeatureUpdateRequest.cs.hbs"]) {
      const rendered = renderTemplate(templatesDir, `backend/feature/${tpl}`, {
        module: module_,
        entity,
        properties: [nonRequiredString],
      });
      expect(rendered).toContain('public string Label { get; set; } = null!;');
      // Not [Required] since isRequired is false — only the nullable-warning fix, not validation, was in scope.
      expect(rendered).not.toContain("[Required]");
    }
  });

  it("does not null-forgive an explicitly nullable string property (csharpType 'string?')", () => {
    const rendered = renderTemplate(templatesDir, "backend/feature/FeatureEntity.cs.hbs", {
      module: module_,
      entity,
      properties: [nullableString],
    });
    expect(rendered).toContain("public string? Label { get; set; }");
    expect(rendered).not.toContain("null!");
  });

  it("does not null-forgive a non-string value-type property", () => {
    const rendered = renderTemplate(templatesDir, "backend/feature/FeatureEntity.cs.hbs", {
      module: module_,
      entity,
      properties: [nonRequiredInt],
    });
    expect(rendered).toContain("public int Quantity { get; set; }");
    expect(rendered).not.toContain("null!");
  });

  it("still null-forgives a :required string property (the case that already worked)", () => {
    const requiredString = { ...nonRequiredString, isRequired: true };
    const rendered = renderTemplate(templatesDir, "backend/feature/FeatureEntity.cs.hbs", {
      module: module_,
      entity,
      properties: [requiredString],
    });
    expect(rendered).toContain("public string Label { get; set; } =\n      null!;");
  });
});
