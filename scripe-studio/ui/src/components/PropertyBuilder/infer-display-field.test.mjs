import { test } from "node:test";
import assert from "node:assert/strict";
import { inferDisplayField } from "./infer-display-field.mjs";

const blueprint = [{ name: "User", properties: [{ name: "LocalLabel", type: "string" }] }];

test("local target uses its blueprint display field", () => {
  assert.equal(inferDisplayField("User", "intra-module-fk", blueprint), "LocalLabel");
});

test("cross-module target ignores a same-named local entity", () => {
  assert.equal(inferDisplayField("User", "cross-module-guid", blueprint), "Email");
  assert.equal(inferDisplayField("Order", "cross-module-guid", [{ name: "Order", properties: [{ name: "Title" }] }]), "Number");
});

test("local inference preserves preferred fields and fallback", () => {
  assert.equal(inferDisplayField("User", "intra-module-fk", [{ name: "User", properties: [{ name: "label" }, { name: "fullName" }] }]), "fullName");
  assert.equal(inferDisplayField("Team", "intra-module-fk", []), "Name");
});
