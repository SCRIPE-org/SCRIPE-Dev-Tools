/**
 * SCRIPE CLI UI Theme Engine — Type Definitions
 *
 * Defines contracts for all 5 visual design directions, color tokens,
 * typography glyphs, responsive boxes, step trees, and diagnostic cards.
 */

export type ThemeId =
  | "titanium-cyber"
  | "hyper-neon"
  | "sovereign-emerald"
  | "nordic-minimal"
  | "apollo-gold"
  | "relay-hex"
  | "auth-nebula"
  | "tri-material"
  | "operational-zen"
  | "sentry-radar";

export type ThemeNumber = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;

export interface ColorTokens {
  /** Primary brand / logo accent */
  primary: (text: string) => string;
  /** Secondary brand accent */
  secondary: (text: string) => string;
  /** High-visibility highlight / active target */
  accent: (text: string) => string;
  /** Muted text, timestamps, secondary metadata */
  muted: (text: string) => string;
  /** Success status indicator */
  success: (text: string) => string;
  /** Warning status indicator */
  warning: (text: string) => string;
  /** Error / failure status indicator */
  error: (text: string) => string;
  /** Borders, dividers, frame rules */
  border: (text: string) => string;
  /** Standard body text */
  text: (text: string) => string;
  /** Maximum brightness text / focal points */
  highlight: (text: string) => string;
  /** Background badge / pill styling */
  badge: (text: string) => string;
}

export interface Glyphs {
  bullet: string;
  bulletSub: string;
  success: string;
  warning: string;
  error: string;
  info: string;
  pending: string;
  progressFill: string;
  progressEmpty: string;
  diamond: string;
  treeBranch: string;
  treeLast: string;
  treeVertical: string;
}

export interface BoxStyle {
  topLeft: string;
  topRight: string;
  bottomLeft: string;
  bottomRight: string;
  horizontal: string;
  vertical: string;
  ruleCappedLeft?: string;
  ruleCappedRight?: string;
}

export interface CliTheme {
  id: ThemeId;
  directionNumber: ThemeNumber;
  name: string;
  tagline: string;
  philosophy: string;
  colors: ColorTokens;
  glyphs: Glyphs;
  box: BoxStyle;
  asciiLogo: string[];
  compactLogo: string[];
  subtitles: string[];
}

export type StepStatus = "pending" | "running" | "success" | "warn" | "error";

export interface StepItem {
  id?: string;
  title: string;
  detail?: string;
  status: StepStatus;
  durationMs?: number;
  children?: StepItem[];
}

export interface DiagnosticOptions {
  title: string;
  location?: string;
  offense?: string;
  suggestion?: string;
  url?: string;
  codeSnippet?: string;
}

export interface CardOptions {
  title?: string;
  padding?: number;
  width?: number;
}
