/**
 * SCRIPE CLI — World-Class UI & Theme Engine
 *
 * Unified facade exporting theme tokens, responsive terminal centering,
 * hero banner rendering, step tree pipeline, progress meters, diagnostic error cards,
 * and live previews across all 5 design directions.
 */

import type { CliTheme, ThemeId } from "./types.js";
import { getTheme } from "./registry.js";
import { loadActiveThemeId, saveActiveThemeId, setRuntimeThemeId } from "./config.js";

export * from "./types.js";
export * from "./registry.js";
export * from "./config.js";
export * from "./engine/terminal.js";
export * from "./engine/banner.js";
export * from "./engine/step-manager.js";
export * from "./engine/progress-bar.js";
export * from "./engine/diagnostic-box.js";
export * from "./engine/cards.js";
export * from "./engine/preview.js";
export * from "./engine/interceptor.js";
export * from "./engine/error-extractor.js";
export * from "./engine/warning-box.js";
export * from "./engine/vulnerability-box.js";
export * from "./engine/scorecard.js";

/**
 * Get the currently active CLI theme.
 */
export function getActiveTheme(): CliTheme {
  const activeId = loadActiveThemeId();
  return getTheme(activeId);
}

/**
 * Switch and persist the active CLI theme.
 */
export function setActiveTheme(identifier: string | number): {
  theme: CliTheme;
  savedLocations: string[];
} {
  const { themeId, savedLocations } = saveActiveThemeId(identifier);
  const theme = getTheme(themeId);
  return { theme, savedLocations };
}

/**
 * Set the runtime theme in-memory (without persisting).
 */
export function setRuntimeTheme(identifier: string | number): CliTheme {
  const id = setRuntimeThemeId(identifier);
  return getTheme(id);
}
