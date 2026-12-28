import childProcess from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import { join, resolve } from "node:path";
import { AstraFlowController } from "./controllers/astraflow.controller.js";
import type { ControllerContext } from "./interfaces/index.js";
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

test("Studio uses the project CLI for status and only previews aligned local tools", (t) => {
  const scripeRoot = join("work tree", "SCRIPE");
  const backendRoot = join(scripeRoot, "SCRIPE-Backend");
  const local = { local: true, installed: true, inSync: true, installedVersion: "2.6.0", pinnedCliVersion: "2.6.0" };
  let status = local;
  const calls: unknown[][] = [];
  t.mock.method(childProcess, "execFileSync", (exe: string, args: string[], options: { cwd: string }) => {
    calls.push([exe, args, options.cwd]);
    return exe === process.execPath ? JSON.stringify(status) : "preview body";
  });
  syncBuiltinESMExports();
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); });

  type Handler = (req: { body: object }, res: typeof response) => void;
  let payload: unknown;
  let code = 200;
  const response = {
    json(data: unknown) { payload = data; },
    status(value: number) { code = value; return this; },
  };
  const routes = new Map<string, Handler>();
  const register = (path: string, handler: Handler) => routes.set(path, handler);
  new AstraFlowController().register({
    router: { get: register, post: register }, scripeRoot, backendRoot,
  } as unknown as ControllerContext);

  routes.get("/astraflow/status")!({ body: {} }, response);
  assert.deepEqual(payload, local);
  assert.deepEqual(calls[0], [process.execPath,
    [join(scripeRoot, "SCRIPE-Dev-Tools", "scripe-cli", "dist", "bin", "scripe.js"), "astraflow", "status", "--json"], scripeRoot]);
  const preview = routes.get("/astraflow/preview")!;
  preview({ body: { command: "report", output: "json" } }, response);
  assert.equal(code, 200);
  assert.deepEqual(calls.at(-1), ["dotnet", ["tool", "run", "astraflow", "--", "report", backendRoot, "-o", "json"], scripeRoot]);
  preview({ body: { command: "scan", path: "src with spaces" } }, response);
  assert.deepEqual(calls.at(-1), ["dotnet", ["tool", "run", "astraflow", "--", "scan", "src with spaces"], scripeRoot]);
  preview({ body: { command: "inspect", kind: "handlers", detail: true } }, response);
  assert.deepEqual(calls.at(-1)?.[1], ["tool", "run", "astraflow", "--", "inspect", "handlers", backendRoot, "--detail"]);
  preview({ body: { command: "diff", before: "a.json", after: "b.json" } }, response);
  assert.deepEqual(calls.at(-1)?.[1], ["tool", "run", "astraflow", "--", "diff", resolve(backendRoot, "a.json"), resolve(backendRoot, "b.json")]);
  for (status of [{ ...local, inSync: false }, { ...local, local: false }, { ...local, installed: false }]) {
    const count = calls.length;
    code = 200;
    preview({ body: { command: "report" } }, response);
    assert.equal(code, 409);
    assert.equal(calls.length, count + 1);
    assert.equal(calls.at(-1)?.[0], process.execPath);
  }
});
