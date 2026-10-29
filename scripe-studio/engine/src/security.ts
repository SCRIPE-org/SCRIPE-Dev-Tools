import type { RequestHandler } from "express";

/** Reject explicitly configured empty credentials before the server starts. */
export function validateConfiguredEngineToken(token: string | undefined): string | undefined {
  const normalizedToken = token?.trim();
  if (token !== undefined && normalizedToken?.length === 0) {
    throw new Error("STUDIO_ENGINE_TOKEN must not be empty or whitespace.");
  }

  return normalizedToken;
}

/** Require the per-startup Studio token for every API route except health. */
export function createEngineAuthenticationMiddleware(engineToken: string): RequestHandler {
  return (req, res, next) => {
    if (req.path === "/health") {
      next();
      return;
    }

    const authHeader = req.headers.authorization;
    const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : null;
    if (token !== engineToken) {
      res.status(401).json({ error: "Unauthorized — invalid or missing engine token" });
      return;
    }

    next();
  };
}

/** Keep the developer-local engine off external interfaces by default. */
export const ENGINE_HOST = "127.0.0.1";
