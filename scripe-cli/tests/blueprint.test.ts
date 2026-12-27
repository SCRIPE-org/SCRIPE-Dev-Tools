import { describe, it, expect } from "vitest";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validateBlueprint, loadBlueprint, saveBlueprint } from "../src/utils/blueprint.js";

const valid = {
      version: 1,
      module: "billing",
      entities: [
            { name: "invoice", properties: "Title:string:required" },
            { name: "Payment", properties: "Amount:decimal" },
      ],
};

describe("blueprint", () => {
      it("keeps the User workspace and rejects unknown workspace types", () => {
            expect(validateBlueprint({ ...valid, workspaceType: "User" }).workspaceType).toBe("User");
            expect(() => validateBlueprint({ ...valid, workspaceType: "Unsupported" })).toThrow(/workspaceType/);
      });

      it("normalises names to PascalCase", () => {
            const b = validateBlueprint(valid);
            expect(b.module).toBe("Billing");
            expect(b.entities.map((e) => e.name)).toEqual(["Invoice", "Payment"]);
      });

      it("accepts zero entities (bare skeleton)", () => {
            expect(validateBlueprint({ ...valid, entities: [] }).entities).toHaveLength(0);
      });

      it.each([
            [null],
            [{ ...valid, version: 2 }],
            [{ ...valid, module: "" }],
            [{ ...valid, entities: "x" }],
            [{ ...valid, colorHue: 400 }],
            [{ ...valid, entities: [{ name: "A", properties: "" }] }],
            [{ ...valid, entities: [valid.entities[0], valid.entities[0]] }],
      ])("rejects invalid blueprint %#", (bad) => {
            expect(() => validateBlueprint(bad)).toThrow();
      });

      it("round-trips through disk, tolerating a BOM", () => {
            const dir = mkdtempSync(join(tmpdir(), "bp-"));
            const file = join(dir, "m.scripe-blueprint.json");
            saveBlueprint(file, validateBlueprint(valid));
            expect(loadBlueprint(file).entities).toHaveLength(2);
            writeFileSync(file, "\uFEFF" + readFileSync(file, "utf8"));
            expect(loadBlueprint(file).module).toBe("Billing");
      });

      it("reports unreadable and malformed files", () => {
            expect(() => loadBlueprint("/nope/missing.json")).toThrow(/Cannot read/);
            const f = join(mkdtempSync(join(tmpdir(), "bp-")), "bad.json");
            writeFileSync(f, "{oops");
            expect(() => loadBlueprint(f)).toThrow(/not valid JSON/);
      });
});
