import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import type { NextFunction, Request, Response } from "express";
import { createEngineAuthenticationMiddleware, ENGINE_HOST } from "./security.js";

function invokeMiddleware(path: string, authorization?: string, engineToken = "test-engine-token") {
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

  createEngineAuthenticationMiddleware(engineToken)(request, response, next);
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

test("docs mutation endpoints fail closed when the configured token is empty", () => {
  const result = invokeMiddleware("/docs/ingest", "Bearer ", "");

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

test("Studio UI dev and production servers bind only to IPv4 loopback", () => {
  const uiPackage = JSON.parse(
    readFileSync(new URL("../../ui/package.json", import.meta.url), "utf-8"),
  ) as { scripts: { dev: string; start: string } };

  assert.match(uiPackage.scripts.dev, /--hostname\s+127\.0\.0\.1(?:\s|$)/);
  assert.match(uiPackage.scripts.start, /--hostname\s+127\.0\.0\.1(?:\s|$)/);
});
