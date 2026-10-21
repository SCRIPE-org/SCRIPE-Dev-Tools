import { describe, it, expect } from "vitest";
import { validateBlueprint } from "../src/validate.js";
import { normalizeManyToMany } from "../src/blueprint-ops.js";
import type { BlueprintV1 } from "../src/types.js";

describe("validateBlueprint", () => {
  it("passes validation for a valid minimal blueprint", () => {
    const bp: BlueprintV1 = {
      version: 1,
      module: {
        name: "Catalog",
        stack: "full",
      },
      entities: [
        {
          name: "Category",
          paradigm: "ddd",
          properties: [
            { name: "Name", type: "string", required: true, maxLength: 100 },
            { name: "Code", type: "string", required: true, unique: true },
          ],
        },
      ],
    };

    const diagnostics = validateBlueprint(bp);
    const errors = diagnostics.filter((d) => d.severity === "error");
    expect(errors).toHaveLength(0);
  });

  it("fails validation for an invalid entity name (not PascalCase)", () => {
    const bp: BlueprintV1 = {
      version: 1,
      module: { name: "Catalog" },
      entities: [
        {
          name: "invalid_entity",
          properties: [{ name: "Title", type: "string" }],
        },
      ],
    };

    const diagnostics = validateBlueprint(bp);
    const errors = diagnostics.filter((d) => d.severity === "error");
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.some((d) => d.path?.includes("name"))).toBe(true);
  });

  it("fails validation when entity has no properties", () => {
    const bp: BlueprintV1 = {
      version: 1,
      module: { name: "Catalog" },
      entities: [
        {
          name: "EmptyEntity",
          properties: [],
        },
      ],
    };

    const diagnostics = validateBlueprint(bp);
    const errors = diagnostics.filter((d) => d.severity === "error");
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.some((d) => d.message.toLowerCase().includes("at least one property"))).toBe(true);
  });

  it("fails validation when relation targets a non-existent intra-module entity", () => {
    const bp: BlueprintV1 = {
      version: 1,
      module: { name: "Catalog" },
      entities: [
        {
          name: "Product",
          properties: [{ name: "Name", type: "string" }],
          relations: [
            {
              name: "Category",
              target: { entity: "NonExistentCategory" },
              kind: "ManyToOne",
              onDelete: "Cascade",
            },
          ],
        },
      ],
    };

    const diagnostics = validateBlueprint(bp);
    const errors = diagnostics.filter((d) => d.severity === "error");
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.some((d) => d.message.includes("NonExistentCategory"))).toBe(true);
  });

  it("flags cross-module relation with Cascade delete as error", () => {
    const bp: BlueprintV1 = {
      version: 1,
      module: { name: "Billing" },
      entities: [
        {
          name: "Invoice",
          properties: [{ name: "Amount", type: "decimal" }],
          relations: [
            {
              name: "Customer",
              target: { module: "Identity", entity: "User" },
              kind: "ManyToOne",
              onDelete: "Cascade", // Forbidden by SCRIPE architecture
            },
          ],
        },
      ],
    };

    const diagnostics = validateBlueprint(bp);
    const errors = diagnostics.filter((d) => d.severity === "error");
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.some((d) => d.message.includes("Cross-module") || d.message.includes("Cascade"))).toBe(true);
  });

  it("rejects cross-module relation with onDelete clause", () => {
    const bp: BlueprintV1 = {
      version: 1,
      module: { name: "Billing" },
      entities: [
        {
          name: "Invoice",
          properties: [{ name: "Amount", type: "decimal" }],
          relations: [
            {
              name: "Customer",
              target: { module: "Identity", entity: "User" },
              kind: "ManyToOne",
              onDelete: "Restrict",
            },
          ],
        },
      ],
    };

    const diagnostics = validateBlueprint(bp);
    const errors = diagnostics.filter((d) => d.severity === "error");
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.some((d) => d.code === "CROSS_MODULE_CASCADE_FORBIDDEN" || d.code === "CROSS_MODULE_NO_ON_DELETE")).toBe(true);
  });

  it("allows valid cross-module relation without physical onDelete", () => {
    const bp: BlueprintV1 = {
      version: 1,
      module: { name: "Billing" },
      entities: [
        {
          name: "Invoice",
          properties: [{ name: "Amount", type: "decimal" }],
          relations: [
            {
              name: "Customer",
              target: { module: "Identity", entity: "User" },
              kind: "ManyToOne",
            },
          ],
        },
      ],
    };

    const diagnostics = validateBlueprint(bp);
    const errors = diagnostics.filter((d) => d.severity === "error");
    expect(errors).toHaveLength(0);
  });

  it("correctly normalizes self-referential many-to-many relations without duplicate names", () => {
    const bp: BlueprintV1 = {
      version: 1,
      module: { name: "Organization" },
      entities: [
        {
          name: "Employee",
          properties: [{ name: "Name", type: "string" }],
        },
      ],
    };

    const normalized = normalizeManyToMany(bp, "Employee", "Employee");
    const joinEntity = normalized.entities.find((e) => e.name === "EmployeeHierarchy");
    expect(joinEntity).toBeDefined();
    expect(joinEntity?.relations.map((r) => r.name)).toEqual(["SourceEmployee", "TargetEmployee"]);

    const diagnostics = validateBlueprint(normalized);
    const errors = diagnostics.filter((d) => d.severity === "error");
    expect(errors).toHaveLength(0);
  });
});
