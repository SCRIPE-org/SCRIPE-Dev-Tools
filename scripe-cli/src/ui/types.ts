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
  | "sentry-radar"
  | "carbon-monolith"
  | "tactical-pitch"
  | "sovereign-ledger"
  | "glacial-aurora"
  | "solar-plasma"
  | "blueprint-architect"
  | "cyber-phosphor"
  | "velodrome-aero"
  | "ironclad-citadel"
  | "championship-laurels";

export type ThemeNumber = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20;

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

export type StepStatus = "pending" | "running" | "success" | "warn" | "error" | "info";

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

export interface WarningOptions {
  title: string;
  location?: string;
  warning: string;
  code?: string;
  suggestion?: string;
  codeSnippet?: string;
}

export type VulnerabilitySeverity = "critical" | "high" | "moderate" | "low" | "info";

export interface VulnerabilityOptions {
  package: string;
  severity: VulnerabilitySeverity;
  id?: string;
  installedVersion?: string;
  patchedVersion?: string;
  advisory?: string;
  fixCommand?: string;
}

export interface ExecutionScorecardOptions {
  command: string;
  durationMs: number;
  status: "success" | "warn" | "error";
  errorsCount: number;
  warningsCount: number;
  vulnerabilitiesCount?: number;
  env?: string;
  provider?: string;
  notes?: string[];
}

export interface CardOptions {
  title?: string;
  padding?: number;
  width?: number;
}
