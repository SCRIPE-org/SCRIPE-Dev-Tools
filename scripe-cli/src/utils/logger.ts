/**
 * SCRIPE CLI — World-Class Logger Utility
 *
 * Styled terminal output powered by the SCRIPE UI Theme Engine.
 * Dynamically adapts to the active design direction (Apollo Gold, Titanium, etc.)
 */

import chalk from "chalk";
import ora, { type Ora } from "ora";
import {
  getActiveTheme,
  renderHeroBanner,
  createStepTree,
  renderProgressBar,
  renderDiagnosticBox,
  renderWarningBox,
  renderVulnerabilityBox,
  renderScorecard,
  buildFramedCardString,
  getTerminalWidth,
  cappedRule,
  type BannerOptions,
  type DiagnosticOptions,
  type WarningOptions,
  type VulnerabilityOptions,
  type ExecutionScorecardOptions,
  type StepTree,
} from "../ui/index.js";

export const log = {
  /** Print centered SCRIPE hero branding banner */
  banner(options?: BannerOptions): void {
    renderHeroBanner(options);
  },

  /** Section header with active theme decoration */
  header(text: string): void {
    const theme = getActiveTheme();
    const termWidth = Math.min(getTerminalWidth(80, 60, 92), 92);
    const rule = theme.colors.border(
      cappedRule(
        theme.box.ruleCappedLeft || "◈ ",
        theme.box.horizontal,
        theme.box.ruleCappedRight || " ◈",
        termWidth
      )
    );
    console.log();
    console.log(`  ${rule}`);
    console.log(`  ${theme.colors.primary(theme.glyphs.diamond)} ${theme.colors.highlight(text)}`);
    console.log(`  ${rule}`);
    console.log();
  },

  /** Success message with theme glyph */
  success(text: string): void {
    const theme = getActiveTheme();
    console.log(`  ${theme.colors.success(theme.glyphs.success)} ${theme.colors.text(text)}`);
  },

  /** Created file */
  created(filePath: string): void {
    const theme = getActiveTheme();
    console.log(`  ${theme.colors.success("+")} ${chalk.dim(filePath)}`);
  },

  /** Modified existing file */
  modified(filePath: string): void {
    const theme = getActiveTheme();
    console.log(`  ${theme.colors.warning("↻")} ${chalk.dim(filePath)}`);
  },

  /** Skipped (already exists) */
  skipped(filePath: string): void {
    console.log(`  ${chalk.gray("○")} ${chalk.dim(`${filePath} (already exists)`)}`);
  },

  /** Warning */
  warn(text: string): void {
    const theme = getActiveTheme();
    console.log(`  ${theme.colors.warning(theme.glyphs.warning)} ${theme.colors.warning(text)}`);
  },

  /** Error */
  error(text: string): void {
    const theme = getActiveTheme();
    console.log(`  ${theme.colors.error(theme.glyphs.error)} ${theme.colors.error(text)}`);
  },

  /** Info */
  info(text: string): void {
    const theme = getActiveTheme();
    console.log(`  ${theme.colors.primary(theme.glyphs.info)} ${theme.colors.text(text)}`);
  },

  /** Dry run indicator */
  dryRun(text: string): void {
    const theme = getActiveTheme();
    console.log(`  ${theme.colors.muted(theme.glyphs.bulletSub)} ${chalk.dim(text)}`);
  },

  /** Start a theme-styled spinner */
  spinner(text: string): Ora {
    const theme = getActiveTheme();
    const spinnerColor =
      theme.id === "apollo-gold"
        ? "yellow"
      : theme.id === "hyper-neon" || theme.id === "auth-nebula"
        ? "magenta"
      : theme.id === "sovereign-emerald" || theme.id === "operational-zen"
        ? "green"
      : theme.id === "sentry-radar"
        ? "red"
      : theme.id === "tri-material"
        ? "yellow"
      : "cyan";
    return ora({ text, color: spinnerColor }).start();
  },

  /** Render a progress bar meter */
  progress(percent: number, label?: string): void {
    console.log(`  ${renderProgressBar(percent, { label })}`);
  },

  /** Create and return a hierarchical step tree */
  stepTree(title: string): StepTree {
    return createStepTree(title);
  },

  /** Render a Rust/Vite-grade diagnostic error card */
  diagnostic(options: DiagnosticOptions): void {
    renderDiagnosticBox(options);
  },

  /** Render a warning diagnostic callout box */
  warningBox(options: WarningOptions): void {
    renderWarningBox(options);
  },

  /** Render a security vulnerability shield callout box */
  vulnerabilityBox(options: VulnerabilityOptions): void {
    renderVulnerabilityBox(options);
  },

  /** Render an executive post-execution audit scorecard */
  scorecard(options: ExecutionScorecardOptions): void {
    renderScorecard(options);
  },

  /** Final framed summary */
  summary(title: string, items: { label: string; value: string | number }[]): void {
    const theme = getActiveTheme();
    console.log();
    const rows = items.map(
      (item) =>
        `${theme.colors.muted(item.label + ":")} ${theme.colors.highlight(String(item.value))}`
    );
    console.log(buildFramedCardString(title, rows, theme));
    console.log();
  },

  /** Blank line */
  blank(): void {
    console.log();
  },
};
