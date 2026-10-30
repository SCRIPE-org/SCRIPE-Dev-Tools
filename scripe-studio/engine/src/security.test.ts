import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import test from "node:test";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import { createEngineAuthenticationMiddleware, ENGINE_HOST, isValidEngineSocketToken, mountEngineApiAuthentication, validateConfiguredEngineToken } from "./security.js";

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

test("only the exact health route is public", () => {
  const result = invokeMiddleware("/health/extra");

  assert.equal(result.statusCode, 401);
  assert.equal(result.continued, false);
});

test("every non-health API path requires a bearer token", () => {
  for (const path of ["/docs/ingest", "/docs/reconcile", "/commands/execute"]) {
    const result = invokeMiddleware(path);

    assert.equal(result.statusCode, 401, `${path} should reject a missing token`);
    assert.equal(result.continued, false, `${path} must not reach its route`);
  }
});

test("Socket.IO handshake accepts only the exact engine token", () => {
  assert.equal(isValidEngineSocketToken("test-engine-token", "test-engine-token"), true);
  assert.equal(isValidEngineSocketToken(undefined, "test-engine-token"), false);
  assert.equal(isValidEngineSocketToken("", "test-engine-token"), false);
  assert.equal(isValidEngineSocketToken("wrong-token", "test-engine-token"), false);
  assert.equal(isValidEngineSocketToken(123, "test-engine-token"), false);
});

test("mounted API authentication protects documentation routes and leaves health public", async (t) => {
  const app = express();
  mountEngineApiAuthentication(app, "integration-engine-token");
  app.post("/api/docs/ingest", (_request, response) => response.sendStatus(204));
  app.get("/api/health", (_request, response) => response.sendStatus(200));

  const server = createServer(app);
  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error) => reject(error);
    server.once("error", onError);
    server.listen(0, "127.0.0.1", () => {
      server.off("error", onError);
      resolve();
    });
  });
  t.after(() => new Promise<void>((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));

  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const baseUrl = `http://127.0.0.1:${address.port}`;

  const unauthorizedMutation = await fetch(`${baseUrl}/api/docs/ingest`, { method: "POST" });
  assert.equal(unauthorizedMutation.status, 401);

  const authorizedMutation = await fetch(`${baseUrl}/api/docs/ingest`, {
    method: "POST",
    headers: { Authorization: "Bearer integration-engine-token" },
  });
  assert.equal(authorizedMutation.status, 204);

  const health = await fetch(`${baseUrl}/api/health`);
  assert.equal(health.status, 200);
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

test("Studio UI dev and production servers bind to IPv4 loopback", () => {
  const uiPackage = JSON.parse(
    readFileSync(new URL("../../ui/package.json", import.meta.url), "utf8"),
  ) as { scripts: Record<string, string> };

  assert.match(uiPackage.scripts.dev, /(?:^|\s)-H\s+127\.0\.0\.1(?:\s|$)/);
  assert.match(uiPackage.scripts.start, /(?:^|\s)-H\s+127\.0\.0\.1(?:\s|$)/);
});
