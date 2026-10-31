import assert from "node:assert/strict";
import test from "node:test";
import { GET } from "./route.js";
import { createEngineTokenHandler } from "../../../lib/engine-token-route.js";

test("token route rejects an external request before accessing the token file", async () => {
  const response = await GET(new Request("http://attacker.example/api/token", {
    headers: {
      host: "attacker.example",
      origin: "https://attacker.example",
    },
  }));

  assert.equal(response.status, 403);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal(response.headers.get("vary"), "Host, Origin");
  assert.deepEqual(await response.json(), { token: "" });
});

test("token handler never reads the token for a rejected request", async () => {
  let readCount = 0;
  const handler = createEngineTokenHandler(() => {
    readCount++;
    return "test-engine-token";
  });

  const response = await handler(new Request("http://attacker.example/api/token", {
    headers: { host: "attacker.example", origin: "https://attacker.example" },
  }));

  assert.equal(response.status, 403);
  assert.equal(readCount, 0);
});

test("token handler returns the token only to an allowed local request without caching", async () => {
  let readCount = 0;
  const handler = createEngineTokenHandler(() => {
    readCount++;
    return "test-engine-token";
  });

  const response = await handler(new Request("http://127.0.0.1:4200/api/token", {
    headers: { host: "127.0.0.1:4200" },
  }));

  assert.equal(response.status, 200);
  assert.equal(readCount, 1);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await response.json(), { token: "test-engine-token" });
});
