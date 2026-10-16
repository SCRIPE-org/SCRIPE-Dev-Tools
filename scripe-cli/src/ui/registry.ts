import type { CliTheme, ThemeId, ThemeNumber } from "./types.js";
import {
  titaniumCyberTheme,
  hyperNeonTheme,
  sovereignEmeraldTheme,
  nordicMinimalTheme,
  apolloGoldTheme,
  relayHexTheme,
  authNebulaTheme,
  triMaterialTheme,
  operationalZenTheme,
  sentryRadarTheme,
} from "./themes/index.js";

export const DEFAULT_THEME_ID: ThemeId = "tri-material";

export const THEMES: Record<ThemeId, CliTheme> = {
  "titanium-cyber": titaniumCyberTheme,
  "hyper-neon": hyperNeonTheme,
  "sovereign-emerald": sovereignEmeraldTheme,
  "nordic-minimal": nordicMinimalTheme,
  "apollo-gold": apolloGoldTheme,
  "relay-hex": relayHexTheme,
  "auth-nebula": authNebulaTheme,
  "tri-material": triMaterialTheme,
  "operational-zen": operationalZenTheme,
  "sentry-radar": sentryRadarTheme,
};

const THEME_ALIASES: Record<string, ThemeId> = {
  // Direction 1
  "1": "titanium-cyber",
  titanium: "titanium-cyber",
  cyber: "titanium-cyber",
  "titanium-cyber": "titanium-cyber",
  // Direction 2
  "2": "hyper-neon",
  neon: "hyper-neon",
  synth: "hyper-neon",
  hyper: "hyper-neon",
  "hyper-neon": "hyper-neon",
  // Direction 3
  "3": "sovereign-emerald",
  emerald: "sovereign-emerald",
  sovereign: "sovereign-emerald",
  glass: "sovereign-emerald",
  "sovereign-emerald": "sovereign-emerald",
  // Direction 4
  "4": "nordic-minimal",
  nordic: "nordic-minimal",
  minimal: "nordic-minimal",
  brutalist: "nordic-minimal",
  "nordic-minimal": "nordic-minimal",
  // Direction 5
  "5": "apollo-gold",
  apollo: "apollo-gold",
  gold: "apollo-gold",
  "apollo-gold": "apollo-gold",
  // Direction 6
  "6": "relay-hex",
  "relay-hex": "relay-hex",
  hex: "relay-hex",
  "quantum-hex": "relay-hex",
  quantum: "relay-hex",
  relay: "relay-hex",
  // Direction 7
  "7": "auth-nebula",
  "auth-nebula": "auth-nebula",
  auth: "auth-nebula",
  nebula: "auth-nebula",
  vault: "auth-nebula",
  iris: "auth-nebula",
  // Direction 8 (Flagship Brand Default)
  "8": "tri-material",
  "tri-material": "tri-material",
  trimaterial: "tri-material",
  "relay-monolith": "tri-material",
  monolith: "tri-material",
  brand: "tri-material",
  flagship: "tri-material",
  default: "tri-material",
  fav: "tri-material",
  favorite: "tri-material",
  canonical: "tri-material",
  // Direction 9
  "9": "operational-zen",
  "operational-zen": "operational-zen",
  zen: "operational-zen",
  operational: "operational-zen",
  enso: "operational-zen",
  venue: "operational-zen",
  // Direction 10
  "10": "sentry-radar",
  "sentry-radar": "sentry-radar",
  sentry: "sentry-radar",
  radar: "sentry-radar",
  crt: "sentry-radar",
  telemetry: "sentry-radar",
};

/**
 * Return all registered themes sorted by direction number (1..10).
 */
export function listThemes(): CliTheme[] {
  return Object.values(THEMES).sort((a, b) => a.directionNumber - b.directionNumber);
}

/**
 * Check if the given identifier or number corresponds to a known theme.
 */
export function isValidTheme(identifier: string | number): boolean {
  if (typeof identifier === "number") {
    return identifier >= 1 && identifier <= 10;
  }
  const normalized = String(identifier).trim().toLowerCase();
  return Boolean(THEME_ALIASES[normalized]);
}

/**
 * Resolve a theme by ID, direction number, or alias.
 * Gracefully defaults to SCRIPE Tri-Material Relay Monolith (Direction 8).
 */
export function getTheme(identifier?: string | number): CliTheme {
  if (!identifier) {
    return THEMES[DEFAULT_THEME_ID];
  }

  const normalized = String(identifier).trim().toLowerCase();
  const themeId = THEME_ALIASES[normalized];

  if (themeId && THEMES[themeId]) {
    return THEMES[themeId];
  }

  return THEMES[DEFAULT_THEME_ID];
}

/**
 * Resolve canonical ThemeId from an identifier or alias.
 */
export function resolveThemeId(identifier?: string | number): ThemeId {
  if (!identifier) return DEFAULT_THEME_ID;
  const normalized = String(identifier).trim().toLowerCase();
  return THEME_ALIASES[normalized] || DEFAULT_THEME_ID;
}
