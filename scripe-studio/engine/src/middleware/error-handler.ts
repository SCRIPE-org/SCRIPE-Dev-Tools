// ─── Error Handling Middleware ────────────────────────────────────
// Structured Express error handler. Catches unhandled exceptions
// from route handlers and returns a consistent JSON error response.
// NEVER leaks stack traces to the client.

import type { Request, Response, NextFunction } from "express";
import { logger } from "./logger.js";

/** Standard error response shape */
interface ErrorResponse {
  error: string;
  code?: string;
  requestId?: string;
}

/**
 * Typed application error with optional status code and error code.
 * Controllers can throw this for structured error responses.
 */
export class EngineError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number = 500,
    public readonly code?: string,
  ) {
    super(message);
    this.name = "EngineError";
  }
}

/**
 * Global error-handling middleware.
 * Must be registered AFTER all route handlers.
 *
 * - Known EngineErrors → returns status + message
 * - SyntaxError (bad JSON) → 400
 * - Unknown errors → 500 with generic message (stack logged, not sent)
 */
export function errorHandler(err: Error, req: Request, res: Response, _next: NextFunction): void {
  const requestId = req.headers["x-request-id"] as string | undefined;

  // ── Known application error ──
  if (err instanceof EngineError) {
    logger.warn("HTTP", `${err.statusCode} ${req.method} ${req.path} — ${err.message}`, {
      code: err.code,
      requestId,
    });

    const body: ErrorResponse = { error: err.message };
    if (err.code) body.code = err.code;
    if (requestId) body.requestId = requestId;
    res.status(err.statusCode).json(body);
    return;
  }

  // ── Bad JSON body ──
  if (err instanceof SyntaxError && "body" in err) {
    logger.warn("HTTP", `400 ${req.method} ${req.path} — Malformed JSON`, { requestId });
    res.status(400).json({ error: "Malformed JSON in request body" } satisfies ErrorResponse);
    return;
  }

  // ── Unexpected error — log full stack, return generic message ──
  logger.error("HTTP", `500 ${req.method} ${req.path} — ${err.message}`, {
    stack: err.stack?.split("\n").slice(0, 5).join(" | "),
    requestId,
  });

  const body: ErrorResponse = { error: "Internal server error" };
  if (requestId) body.requestId = requestId;
  res.status(500).json(body);
}

/**
 * Request logging middleware.
 * Logs every incoming request with method, path, status, and duration.
 */
export function requestLogger(req: Request, res: Response, next: NextFunction): void {
  const start = Date.now();

  res.on("finish", () => {
    const duration = Date.now() - start;
    const status = res.statusCode;

    // Skip noisy health checks
    if (req.path === "/health") return;

    const level = status >= 500 ? "error" : status >= 400 ? "warn" : "info";
    logger[level]("HTTP", `${req.method} ${req.path} → ${status} (${duration}ms)`);
  });

  next();
}
