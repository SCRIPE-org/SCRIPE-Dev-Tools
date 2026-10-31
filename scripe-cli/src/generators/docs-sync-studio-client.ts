import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export function readStudioEngineToken(
  scripeRoot: string,
  environment: NodeJS.ProcessEnv = process.env,
): string | null {
  const configuredToken = environment.STUDIO_ENGINE_TOKEN?.trim();
  if (configuredToken) return configuredToken;

  try {
    const tokenPath = resolve(
      scripeRoot,
      "SCRIPE-Dev-Tools",
      "scripe-studio",
      "engine",
      ".studio",
      "token",
    );
    const token = readFileSync(tokenPath, "utf8").trim();
    return token || null;
  } catch {
    // Studio sync is optional when the local engine is not installed or running.
    return null;
  }
}
