import assert from "node:assert/strict";
import test from "node:test";
import { ASTRAFLOW_COMMANDS, buildRunArgs, validateBaselineName } from "./controllers/astraflow.controller.js";

test("catalog mirrors the six real AstraFlow CLI commands", () => {
  assert.deepEqual(ASTRAFLOW_COMMANDS.map((c) => c.name), ["inspect", "validate", "report", "diff", "graph", "scan"]);
});

test("builds inspect args with kind, path, output and detail", () => {
  assert.deepEqual(
    buildRunArgs({ command: "inspect", kind: "handlers", path: "SCRIPE-Backend/src", output: "json", detail: true }),
    ["astraflow", "inspect", "handlers", "SCRIPE-Backend/src", "-o", "json", "--detail"],
  );
});

test("builds graph args and ignores -o for graph", () => {
  assert.deepEqual(
    buildRunArgs({ command: "graph", format: "dot", direction: "LR", cluster: true, output: "json" }),
    ["astraflow", "graph", "--format", "dot", "--direction", "LR", "--cluster"],
  );
});

test("diff needs both reports", () => {
  assert.throws(() => buildRunArgs({ command: "diff", before: "a.json" }), /requires both/);
  assert.deepEqual(
    buildRunArgs({ command: "diff", before: "a.json", after: "b.json", output: "markdown" }),
    ["astraflow", "diff", "a.json", "b.json", "-o", "markdown"],
  );
});

test("rejects unknown commands and bad enums", () => {
  assert.throws(() => buildRunArgs({ command: "rm" }), /Unknown AstraFlow command/);
  assert.throws(() => buildRunArgs({ command: "inspect", kind: "everything" }), /Invalid inspect kind/);
  assert.throws(() => buildRunArgs({ command: "scan", output: "sarif" }), /Invalid output format/);
  assert.throws(() => buildRunArgs({ command: "graph", format: "svg" }), /Invalid graph format/);
  assert.throws(() => buildRunArgs({ command: "graph", direction: "UP" }), /Invalid graph direction/);
});

test("rejects shell metacharacters and path traversal in paths", () => {
  for (const bad of ["a; rm -rf /", "a && b", "a | b", "`id`", "$(id)", "a > b", "..", "../secret", "a\\b", "x\ny"]) {
    assert.throws(() => buildRunArgs({ command: "report", path: bad }), /Invalid characters|Path traversal/, `should reject ${JSON.stringify(bad)}`);
  }
});

test("baseline names are restricted to safe characters", () => {
  assert.equal(validateBaselineName("release-2.2.0"), "release-2.2.0");
  for (const bad of ["", "../x", "a/b", "a b", "-x", "x".repeat(65), "a;b", "a&b"]) {
    assert.throws(() => validateBaselineName(bad), /Invalid baseline name/, `should reject ${JSON.stringify(bad)}`);
  }
});
