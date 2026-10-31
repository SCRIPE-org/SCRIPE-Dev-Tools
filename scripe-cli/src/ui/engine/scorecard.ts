/**
 * SCRIPE CLI — Executive Post-Execution Audit Scorecard
 *
 * Renders an executive multi-metric scorecard summarizing errors,
 * warnings, security vulnerabilities, execution duration, and environment state.
 */

import type { CliTheme, ExecutionScorecardOptions } from "../types.js";
import { getTheme } from "../registry.js";
import { loadActiveThemeId } from "../config.js";
import { getTerminalWidth, stripAnsi } from "./terminal.js";

export function buildScorecardString(
  options: ExecutionScorecardOptions,
  themeOverride?: CliTheme
): string {
  const theme = themeOverride || getTheme(loadActiveThemeId());
  const boxW = Math.min(getTerminalWidth(80, 60, 92), 92);
  const leftBorderLen = stripAnsi(theme.box.vertical).length;
  const rightBorderLen = stripAnsi(theme.box.vertical).length;
  const innerW = boxW - leftBorderLen - rightBorderLen - 2;

  const lines: string[] = [];
  const header = " COMMAND EXECUTION AUDIT SCORECARD ";
  const headerLen = stripAnsi(header).length;
  const remainingTop = Math.max(2, boxW - 2 - headerLen - 2);

  const topBorder =
    theme.colors.border(theme.box.topLeft + theme.box.horizontal.repeat(2)) +
    theme.colors.highlight(header) +
    theme.colors.border(theme.box.horizontal.repeat(remainingTop) + theme.box.topRight);

  const bottomBorder = theme.colors.border(
    theme.box.bottomLeft + theme.box.horizontal.repeat(boxW - 2) + theme.box.bottomRight
  );

  const formatRow = (content: string) => {
    const visibleLen = stripAnsi(content).length;
    const pad = Math.max(0, innerW - visibleLen);
    return `${theme.colors.border(theme.box.vertical)} ${content}${" ".repeat(pad)} ${theme.colors.border(theme.box.vertical)}`;
  };

  const emptyRow = () => formatRow("");

  lines.push("");
  lines.push(`  ${topBorder}`);
  lines.push(`  ${emptyRow()}`);

  // Command & Duration
  lines.push(`  ${formatRow(`${theme.colors.muted("Command :")} ${theme.colors.highlight(options.command)}`)}`);
  lines.push(`  ${formatRow(`${theme.colors.muted("Duration:")} ${theme.colors.highlight(`${(options.durationMs / 1000).toFixed(2)}s`)}`)}`);

  // Overall Status
  let statusText = "";
  if (options.status === "success") {
    statusText = theme.colors.success("100% HEALTHY • SUCCESS");
  } else if (options.status === "warn") {
    statusText = theme.colors.warning("COMPLETED WITH WARNINGS");
  } else {
    statusText = theme.colors.error("EXECUTION FAILED • ATTENTION REQUIRED");
  }
  lines.push(`  ${formatRow(`${theme.colors.muted("Status  :")} ${statusText}`)}`);

  // Metrics Section
  lines.push(`  ${emptyRow()}`);
  lines.push(`  ${formatRow(theme.colors.accent("Telemetry Health Metrics:"))}`);

  // Errors
  const errGlyph = options.errorsCount === 0 ? theme.colors.success(theme.glyphs.success) : theme.colors.error(theme.glyphs.error);
  const errDesc = options.errorsCount === 0 ? theme.colors.success("0 (Zero errors detected)") : theme.colors.error(`${options.errorsCount} error(s) require remediation`);
  lines.push(`  ${formatRow(`  ${errGlyph} ${theme.colors.muted("Errors         :")} ${errDesc}`)}`);

  // Warnings
  const warnGlyph = options.warningsCount === 0 ? theme.colors.success(theme.glyphs.success) : theme.colors.warning(theme.glyphs.warning);
  const warnDesc = options.warningsCount === 0 ? theme.colors.muted("0 (Clean output)") : theme.colors.warning(`${options.warningsCount} warning(s) flagged`);
  lines.push(`  ${formatRow(`  ${warnGlyph} ${theme.colors.muted("Warnings       :")} ${warnDesc}`)}`);

  // Vulnerabilities
  if (options.vulnerabilitiesCount !== undefined) {
    const vulnsCount = options.vulnerabilitiesCount;
    const vulnGlyph = vulnsCount === 0 ? theme.colors.success(theme.glyphs.success) : theme.colors.error("🛡");
    const vulnDesc = vulnsCount === 0 ? theme.colors.success("0 (Security baseline clean)") : theme.colors.error(`${vulnsCount} vulnerable package(s)`);
    lines.push(`  ${formatRow(`  ${vulnGlyph} ${theme.colors.muted("Vulnerabilities:")} ${vulnDesc}`)}`);
  }

  // Environment & Provider
  if (options.env || options.provider) {
    lines.push(`  ${emptyRow()}`);
    const envParts: string[] = [];
    if (options.env) envParts.push(`Env: ${options.env}`);
    if (options.provider) envParts.push(`Provider: ${options.provider}`);
    lines.push(`  ${formatRow(`${theme.colors.muted("Context :")} ${theme.colors.highlight(envParts.join(" • "))}`)}`);
  }

  // Active Theme
  lines.push(`  ${formatRow(`${theme.colors.muted("Theme   :")} ${theme.colors.primary(theme.name)} ${theme.colors.muted(`[Direction ${theme.directionNumber}/20]`)}`)}`);

  // Custom Notes
  if (options.notes && options.notes.length > 0) {
    lines.push(`  ${emptyRow()}`);
    for (const note of options.notes) {
      lines.push(`  ${formatRow(`  ${theme.colors.muted("•")} ${theme.colors.text(note)}`)}`);
    }
  }

  lines.push(`  ${emptyRow()}`);
  lines.push(`  ${bottomBorder}`);
  lines.push("");

  return lines.join("\n");
}

export function renderScorecard(
  options: ExecutionScorecardOptions,
  themeOverride?: CliTheme
): void {
  console.log(buildScorecardString(options, themeOverride));
}
