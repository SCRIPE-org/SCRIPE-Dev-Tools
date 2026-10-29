import assert from "node:assert/strict";
import test from "node:test";
import type { NextFunction, Request, Response } from "express";
import { createEngineAuthenticationMiddleware, ENGINE_HOST, validateConfiguredEngineToken } from "./security.js";

function invokeMiddleware(path: string, authorization?: string) {
  let statusCode: number | undefined;
  let responseBody: unknown;
  let continued = false;

  const request = {
    path,
    headers: authorization ? { authorization } : {},
  } as Request;
  const response = {
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(body: unknown) {
      responseBody = body;
      return this;
    },
  } as unknown as Response;
  const next: NextFunction = () => {
    continued = true;
  };

  createEngineAuthenticationMiddleware("test-engine-token")(request, response, next);
  return { statusCode, responseBody, continued };
}

test("docs mutation endpoints reject a request without the engine token", () => {
  const result = invokeMiddleware("/docs/ingest");

  assert.equal(result.statusCode, 401);
  assert.equal(result.continued, false);
});

test("docs mutation endpoints reject an incorrect engine token", () => {
  const result = invokeMiddleware("/docs/reconcile", "Bearer wrong-token");

  assert.equal(result.statusCode, 401);
  assert.equal(result.continued, false);
});

test("docs mutation endpoints accept the engine token used by Studio and CLI clients", () => {
  const result = invokeMiddleware("/docs/ingest", "Bearer test-engine-token");

  assert.equal(result.continued, true);
  assert.equal(result.statusCode, undefined);
});

test("health stays available without the engine token", () => {
  const result = invokeMiddleware("/health");

  assert.equal(result.continued, true);
});

test("Studio Engine defaults to an IPv4 loopback listener", () => {
  assert.equal(ENGINE_HOST, "127.0.0.1");
});

test("an explicitly configured empty or whitespace-only engine token is rejected", () => {
  assert.throws(() => validateConfiguredEngineToken(""), /STUDIO_ENGINE_TOKEN must not be empty or whitespace/);
  assert.throws(() => validateConfiguredEngineToken(" \t\r\n"), /STUDIO_ENGINE_TOKEN must not be empty or whitespace/);
});

test("a valid configured engine token is preserved and an unset token uses the generated fallback", () => {
  assert.equal(validateConfiguredEngineToken("existing-cli-compatible-token"), "existing-cli-compatible-token");
  assert.equal(validateConfiguredEngineToken(undefined), undefined);
});

test("configured token whitespace is normalized for Studio and CLI clients", () => {
  assert.equal(validateConfiguredEngineToken("  existing-cli-compatible-token \t"), "existing-cli-compatible-token");
});
