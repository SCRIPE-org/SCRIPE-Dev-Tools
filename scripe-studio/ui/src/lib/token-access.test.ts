import assert from "node:assert/strict";
import test from "node:test";
import { isAllowedStudioTokenRequest } from "./token-access.js";

test("Studio token access rejects missing and non-loopback hosts", () => {
  assert.equal(isAllowedStudioTokenRequest(null, null), false);
  assert.equal(isAllowedStudioTokenRequest("attacker.example", null), false);
  assert.equal(isAllowedStudioTokenRequest("localhost.evil.example:4200", null), false);
});

test("Studio token access accepts the loopback UI origin used by local Studio clients", () => {
  assert.equal(isAllowedStudioTokenRequest("127.0.0.1:4200", null), true);
  assert.equal(isAllowedStudioTokenRequest("localhost:4200", "http://localhost:4200"), true);
  assert.equal(isAllowedStudioTokenRequest("[::1]:4200", "http://[::1]:4200"), true);
});

test("Studio token access rejects cross-origin, secure-scheme, and mismatched-port requests", () => {
  assert.equal(isAllowedStudioTokenRequest("127.0.0.1:4200", "https://attacker.example"), false);
  assert.equal(isAllowedStudioTokenRequest("localhost:4200", "http://localhost:4201"), false);
  assert.equal(isAllowedStudioTokenRequest("127.0.0.1:4200", "https://127.0.0.1:4200"), false);
  assert.equal(isAllowedStudioTokenRequest("127.0.0.1:4200", "null"), false);
});

test("Studio token access rejects authority confusion in Host and Origin values", () => {
  assert.equal(isAllowedStudioTokenRequest("localhost:4200@attacker.example", null), false);
  assert.equal(isAllowedStudioTokenRequest("localhost:4200", "http://localhost:4200@attacker.example"), false);
});
