import { strict as assert } from "node:assert";
import { test } from "node:test";
import { fromBlueprintJson, fromModuleBlueprint, makeEntity, toModuleBlueprint } from "./blueprint.ts";

test("the User workspace maps to Host and requires the operational guard", () => {
  const draft = {
    module: "Billing",
    workspaceType: "User",
    contextScope: "TenantOnly",
    entities: [makeEntity("Invoice", [])],
  };
  const blueprint = toModuleBlueprint(draft);
  assert.equal(blueprint.module.workspaceType, "Host");
  assert.equal(blueprint.entities[0].security.operationalUserOnly, true);
  assert.equal(fromModuleBlueprint(blueprint).workspaceType, "User");
  const ordinary = toModuleBlueprint({ ...draft, workspaceType: "Module" });
  assert.equal(ordinary.entities[0].security.operationalUserOnly, false);
});

test("editing an entity in a module preserves an explicit operational guard", () => {
  const draft = fromModuleBlueprint({
    version: 1,
    module: { name: "Billing", workspaceType: "Module" },
    entities: [{ name: "Invoice", properties: [], security: { operationalUserOnly: true } }],
  });
  assert.equal(toModuleBlueprint(draft).entities[0].security.operationalUserOnly, true);
});

test("an unknown workspace cannot silently become a Module", () => {
  const draft = { version: 1, module: "Billing", workspaceType: "Unknown", entities: [] };
  assert.throws(() => fromBlueprintJson(draft), /workspaceType/);
});
