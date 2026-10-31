import { readFileSync, writeFileSync, existsSync } from "fs";
import { join } from "path";
import { homedir } from "os";
import type { ThemeId } from "./types.js";
import { DEFAULT_THEME_ID, isValidTheme, resolveThemeId } from "./registry.js";
import { findProjectRoot } from "../config/scripe-config.js";

let inMemoryActiveThemeId: ThemeId | null = null;

/**
 * Load the active theme identifier from env vars, scripe.config.json, or .scriperc.
 * Defaults to "tri-material" (Direction 8).
 */
export function loadActiveThemeId(): ThemeId {
  if (inMemoryActiveThemeId) {
    return inMemoryActiveThemeId;
  }

  // 1. Environment variable override
  const envTheme = process.env.SCRIPE_CLI_THEME || process.env.SCRIPE_THEME;
  if (envTheme && isValidTheme(envTheme)) {
    inMemoryActiveThemeId = resolveThemeId(envTheme);
    return inMemoryActiveThemeId;
  }

  // 2. Project config file (scripe.config.json or *.config.json)
  try {
    const { rootDir, configName } = findProjectRoot();
    const configPath = join(rootDir, configName);
    if (existsSync(configPath)) {
      const raw = readFileSync(configPath, "utf-8");
      const parsed = JSON.parse(raw);
      const configuredTheme = parsed.ui?.theme || parsed.theme;
      if (configuredTheme && isValidTheme(configuredTheme)) {
        inMemoryActiveThemeId = resolveThemeId(configuredTheme);
        return inMemoryActiveThemeId;
      }
    }
  } catch {
    // Ignore if not inside a SCRIPE project root
  }

  // 3. User rc file (.scriperc) in CWD or home directory
  const rcCandidates = [
    join(process.cwd(), ".scriperc"),
    join(homedir(), ".scriperc"),
  ];

  for (const rcPath of rcCandidates) {
    try {
      if (existsSync(rcPath)) {
        const raw = readFileSync(rcPath, "utf-8");
        const parsed = JSON.parse(raw);
        const configuredTheme = parsed.theme || parsed.ui?.theme;
        if (configuredTheme && isValidTheme(configuredTheme)) {
          inMemoryActiveThemeId = resolveThemeId(configuredTheme);
          return inMemoryActiveThemeId;
        }
      }
    } catch {
      // Ignore invalid JSON in .scriperc
    }
  }

  // 4. Default to SCRIPE Tri-Material Relay Monolith (Direction 8)
  inMemoryActiveThemeId = DEFAULT_THEME_ID;
  return inMemoryActiveThemeId;
}

/**
 * Persist the selected theme into project config and/or .scriperc.
 */
export function saveActiveThemeId(themeIdentifier: string | number): {
  themeId: ThemeId;
  savedLocations: string[];
} {
  const themeId = resolveThemeId(themeIdentifier);
  inMemoryActiveThemeId = themeId;
  const savedLocations: string[] = [];

  // Update project config file if found
  try {
    const { rootDir, configName } = findProjectRoot();
    const configPath = join(rootDir, configName);
    if (existsSync(configPath)) {
      const raw = readFileSync(configPath, "utf-8");
      const parsed = JSON.parse(raw);
      parsed.theme = themeId;
      if (!parsed.ui) parsed.ui = {};
      parsed.ui.theme = themeId;
      writeFileSync(configPath, JSON.stringify(parsed, null, 6) + "\n", "utf-8");
      savedLocations.push(configPath);
    }
  } catch {
    // Project root not available; proceed to .scriperc
  }

  // Write to .scriperc in project root or homedir
  try {
    let rcDir = process.cwd();
    try {
      const { rootDir } = findProjectRoot();
      rcDir = rootDir;
    } catch {
      // fallback to cwd
    }

    const projectRc = join(rcDir, ".scriperc");
    let rcData: Record<string, unknown> = {};
    if (existsSync(projectRc)) {
      try {
        rcData = JSON.parse(readFileSync(projectRc, "utf-8"));
      } catch {
        rcData = {};
      }
    }
    rcData.theme = themeId;
    writeFileSync(projectRc, JSON.stringify(rcData, null, 2) + "\n", "utf-8");
    savedLocations.push(projectRc);
  } catch {
    // If writing in project dir failed, attempt home dir
    try {
      const homeRc = join(homedir(), ".scriperc");
      let homeData: Record<string, unknown> = {};
      if (existsSync(homeRc)) {
        try {
          homeData = JSON.parse(readFileSync(homeRc, "utf-8"));
        } catch {
          homeData = {};
        }
      }
      homeData.theme = themeId;
      writeFileSync(homeRc, JSON.stringify(homeData, null, 2) + "\n", "utf-8");
      savedLocations.push(homeRc);
    } catch {
      // Best effort persistence
    }
  }

  return { themeId, savedLocations };
}

/**
 * Set the in-memory active theme without persisting to disk.
 */
export function setRuntimeThemeId(themeIdentifier: string | number): ThemeId {
  const themeId = resolveThemeId(themeIdentifier);
  inMemoryActiveThemeId = themeId;
  return themeId;
}
