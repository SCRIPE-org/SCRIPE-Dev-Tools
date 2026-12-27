import { strict as assert } from "node:assert";
import { test } from "node:test";
import { renderModule } from "@scripe/codegen";
import { assertWorkspacePolicies, securityMatrixRoles, fromBlueprintJson, fromModuleBlueprint, makeEntity, toModuleBlueprint } from "./blueprint.ts";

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

test("unknown security options fail closed in drafts and canonical blueprints", () => {
  const entity = { name: "Invoice", properties: [] };
  const draft = { version: 1, module: "Billing" };
  const canonical = { version: 1, module: { name: "Billing" } };
  for (const policy of [{ obsoleteOnly: true }, { operationalUserOnly: "true" }]) {
    assert.throws(() => fromBlueprintJson({ ...draft, entities: [{ ...entity, securityPolicy: policy }] }));
    assert.throws(() => fromModuleBlueprint({ ...canonical, entities: [{ ...entity, security: policy }] }));
  }
});

test("Host imports preserve mandatory access and reject a contradictory guard", () => {
  const module = { name: "Billing", workspaceType: "Host" };
  const entity = { name: "Invoice", properties: [] };
  const imported = fromModuleBlueprint({ module, entities: [entity] });
  assert.equal(imported.entities[0].securityPolicy.operationalUserOnly, true);
  const security = { operationalUserOnly: false };
  assert.throws(() => fromModuleBlueprint({ module, entities: [{ ...entity, security }] }), /Host/);
  assert.throws(() => fromBlueprintJson({
    version: 1, module: "Billing", workspaceType: "User", entities: [{ ...entity, securityPolicy: security }],
  }), /Host/);
});

test("the system role receives no grants until selected explicitly", () => {
  const invoice = makeEntity("Invoice", []);
  const draft = { module: "Billing", workspaceType: "Module", contextScope: "TenantOnly", entities: [invoice] };
  const grants = () => toModuleBlueprint(draft).entities[0].security.defaultRoleGrants;
  const provider = () => renderModule(toModuleBlueprint(draft)).files.find(
    file => file.path.endsWith("BillingPermissionProvider.cs")
  ).content;
  assert.deepEqual(invoice.securityPolicy.rbacMatrix.SYSTEM_SUPER_USER, []);
  assert.doesNotMatch(provider(), /SYSTEM_SUPER_USER/);
  assert.equal(Object.values(grants()).flat().includes("SYSTEM_SUPER_USER"), false);
  invoice.securityPolicy.rbacMatrix.SYSTEM_SUPER_USER = ["View"];
  assert.equal(grants().View.includes("SYSTEM_SUPER_USER"), true);
  assert.equal(grants().Create.includes("SYSTEM_SUPER_USER"), false);
  assert.equal(provider().match(/"SYSTEM_SUPER_USER"/g)?.length, 1);
});

test("rejects a conflicting switch before modifying an imported module", () => {
  const invoice = makeEntity("Invoice", []);
  const draft = fromModuleBlueprint(toModuleBlueprint({
    module: "Billing", workspaceType: "Module", contextScope: "TenantOnly", entities: [invoice],
  }));
  assert.doesNotThrow(() => assertWorkspacePolicies(draft.entities, "Module"));
  assert.throws(() => assertWorkspacePolicies(draft.entities, "User"), /Host/);
  assert.equal(draft.entities[0].securityPolicy.operationalUserOnly, false);
  assert.equal(draft.workspaceType, "Module");
});

test("lists imported custom roles alongside defaults without granting permissions", () => {
  const matrix = { RegionalReviewer: ["View"], Manager: [] };
  const roles = securityMatrixRoles(matrix);
  assert.equal(roles.filter((role) => role === "Manager").length, 1);
  assert.ok(roles.includes("RegionalReviewer"));
  assert.ok(roles.includes("SYSTEM_SUPER_USER"));
  assert.deepEqual(matrix, { RegionalReviewer: ["View"], Manager: [] });
});
