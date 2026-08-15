// ─── Secure Token Route ──────────────────────────────────────────
// Server-side only — reads the engine auth token from .studio/token
// This replaces the old unauthenticated /api/token endpoint on the engine

import { readFileSync, existsSync } from "fs";
import { join, resolve } from "path";
import { NextResponse } from "next/server";

function findToken(): string {
  // The engine writes .studio/token relative to its OWN cwd (engine/ dir).
  // We try multiple paths because the cwd varies by launch method.
  const candidates = [
    // 1. Engine dir (the engine runs from tools/scripe-studio/engine/)
    resolve(process.cwd(), "..", "engine", ".studio", "token"),
    // 2. If cwd is ui/ → sibling engine/
    resolve(process.cwd(), "..", "engine", ".studio", "token"),
    // 3. If SCRIPE_ROOT is set
    ...(process.env.SCRIPE_ROOT
      ? [join(process.env.SCRIPE_ROOT, "SCRIPE-Dev-Tools", "scripe-studio", "engine", ".studio", "token")]
      : []),
    // 4. Fallback: scripe-studio/.studio/token (legacy)
    resolve(process.cwd(), "..", ".studio", "token"),
    // 5. Current dir .studio/token
    resolve(process.cwd(), ".studio", "token"),
  ];

  for (const p of candidates) {
    if (existsSync(p)) {
      return readFileSync(p, "utf-8").trim();
    }
  }
  throw new Error("Token file not found in any expected location");
}

export async function GET() {
  try {
    const token = findToken();
    return NextResponse.json({ token });
  } catch {
    return NextResponse.json({ token: "" }, { status: 500 });
  }
}
