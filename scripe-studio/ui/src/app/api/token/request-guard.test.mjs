import assert from "node:assert/strict";
import test from "node:test";
import { isTrustedLocalStudioRequest } from "./request-guard.mjs";

test("allows the local Studio origin and same-origin requests without Origin", () => {
  assert.equal(isTrustedLocalStudioRequest("localhost:4200", "http://localhost:4200"), true);
  assert.equal(isTrustedLocalStudioRequest("127.0.0.1:4200", "http://127.0.0.1:4200"), true);
  assert.equal(isTrustedLocalStudioRequest("[::1]:4200", "http://[::1]:4200"), true);
  assert.equal(isTrustedLocalStudioRequest("localhost:4200", null), true);
});

test("rejects non-loopback, malformed, and DNS-rebinding Host headers", () => {
  for (const host of [null, "192.168.1.20:4200", "evil.example:4200", "localhost.evil:4200", "localhost:bad"]) {
    assert.equal(isTrustedLocalStudioRequest(host, null), false, String(host));
  }
});

test("rejects cross-origin and opaque origins even when Host is loopback", () => {
  assert.equal(isTrustedLocalStudioRequest("localhost:4200", "https://attacker.example"), false);
  assert.equal(isTrustedLocalStudioRequest("localhost:4200", "https://localhost:4200"), false);
  assert.equal(isTrustedLocalStudioRequest("localhost:4200", "http://localhost:4200/path"), false);
  assert.equal(isTrustedLocalStudioRequest("localhost:4200", "null"), false);
  assert.equal(isTrustedLocalStudioRequest("localhost:4200", "http://localhost:4300"), false);
});
