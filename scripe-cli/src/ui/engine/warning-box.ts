/**
 * SCRIPE CLI — Warning Diagnostic Callout Box
 *
 * Renders high-visibility Amber / Gold warning callout boxes
 * with location, warning offense description, and targeted fix advice.
 */

import type { CliTheme, WarningOptions } from "../types.js";
import { getTheme } from "../registry.js";
import { loadActiveThemeId } from "../config.js";
import { getTerminalWidth, stripAnsi, wrapWords, cappedRule } from "./terminal.js";

export function buildWarningBoxString(
  options: WarningOptions,
  themeOverride?: CliTheme
): string {
  const theme = themeOverride || getTheme(loadActiveThemeId());
  const termWidth = getTerminalWidth(80, 60, 100);
  const boxW = Math.min(termWidth, 92);

  const leftBorderLen = stripAnsi(theme.box.vertical).length;
  const rightBorderLen = stripAnsi(theme.box.vertical).length;
  const topLeftLen = stripAnsi(theme.box.topLeft).length;
  const topRightLen = stripAnsi(theme.box.topRight).length;
  const bottomLeftLen = stripAnsi(theme.box.bottomLeft).length;
  const bottomRightLen = stripAnsi(theme.box.bottomRight).length;
  const innerW = boxW - leftBorderLen - rightBorderLen - 2;

  const lines: string[] = [];

  // Header title calculation with safe truncation if needed
  const maxTitleLen = Math.max(10, boxW - topLeftLen - topRightLen - 16);
  const rawTitle = options.title || "Diagnostic Warning";
  const safeTitle = stripAnsi(rawTitle).length > maxTitleLen
    ? rawTitle.slice(0, maxTitleLen - 3) + "..."
    : rawTitle;
  const warnHeader = ` ${theme.glyphs.warning} [WARNING] ${safeTitle} `;
  const warnHeaderLen = stripAnsi(warnHeader).length;
  const remainingTop = Math.max(0, boxW - topLeftLen - topRightLen - 2 - warnHeaderLen);

  const topBorder =
    theme.colors.border(theme.box.topLeft + theme.box.horizontal.repeat(2)) +
    theme.colors.warning(warnHeader) +
    theme.colors.border(theme.box.horizontal.repeat(remainingTop) + theme.box.topRight);

  const bottomRepeat = Math.max(0, boxW - bottomLeftLen - bottomRightLen);
  const bottomBorder = theme.colors.border(
    theme.box.bottomLeft + theme.box.horizontal.repeat(bottomRepeat) + theme.box.bottomRight
  );

  const formatRow = (content: string) => {
    let safeContent = content;
    let visibleLen = stripAnsi(safeContent).length;
    if (visibleLen > innerW) {
      safeContent = safeContent.slice(0, innerW - 3) + "...";
      visibleLen = stripAnsi(safeContent).length;
    }
    const pad = Math.max(0, innerW - visibleLen);
    return `${theme.colors.border(theme.box.vertical)} ${safeContent}${" ".repeat(pad)} ${theme.colors.border(theme.box.vertical)}`;
  };

  const emptyRow = () => formatRow("");

  lines.push("");
  lines.push(`  ${topBorder}`);
  lines.push(`  ${emptyRow()}`);

  if (options.location) {
    const locPrefix = theme.colors.muted("Location: ");
    const locPrefixLen = stripAnsi(locPrefix).length;
    const available = Math.max(10, innerW - locPrefixLen);
    const locText = options.location;

    const wrapped = wrapWords(locText, available);
    lines.push(`  ${formatRow(`${locPrefix}${theme.colors.highlight(wrapped[0])}`)}`);
    for (let i = 1; i < wrapped.length; i++) {
      lines.push(`  ${formatRow(`${" ".repeat(locPrefixLen)}${theme.colors.highlight(wrapped[i])}`)}`);
    }
  }

  if (options.warning) {
    const warnPrefix = theme.colors.muted("Warning : ");
    const warnPrefixLen = stripAnsi(warnPrefix).length;
    const available = Math.max(10, innerW - warnPrefixLen);
    const wrapped = wrapWords(options.warning, available);
    let isFirst = true;

    for (const w of wrapped) {
      if (isFirst) {
        lines.push(`  ${formatRow(`${warnPrefix}${theme.colors.warning(w)}`)}`);
        isFirst = false;
      } else {
        lines.push(`  ${formatRow(`${" ".repeat(warnPrefixLen)}${theme.colors.warning(w)}`)}`);
      }
    }
  }

  if (options.codeSnippet) {
    lines.push(`  ${emptyRow()}`);
    lines.push(`  ${formatRow(theme.colors.muted("── Code Context ───────────────────────────────"))}`);
    const snippetLines = options.codeSnippet.split(/\r?\n/);
    for (const sLine of snippetLines) {
      const trimmed = sLine.trimEnd();
      const visible = stripAnsi(trimmed);
      const safeSnippet = visible.length > innerW - 4 ? visible.slice(0, innerW - 7) + "..." : trimmed;
      lines.push(`  ${formatRow(`  ${theme.colors.border("│")} ${theme.colors.text(safeSnippet)}`)}`);
    }
  }

  if (options.suggestion) {
    lines.push(`  ${emptyRow()}`);
    lines.push(`  ${formatRow(theme.colors.accent("Suggested Cleanliness Fix:"))}`);
    const prefix = `  ${theme.colors.primary(theme.glyphs.bulletSub)} `;
    const prefixLen = stripAnsi(prefix).length;
    const available = Math.max(10, innerW - prefixLen);
    const wrapped = wrapWords(options.suggestion, available);
    let isFirst = true;
    for (const s of wrapped) {
      if (isFirst) {
        lines.push(`  ${formatRow(`${prefix}${theme.colors.text(s)}`)}`);
        isFirst = false;
      } else {
        lines.push(`  ${formatRow(`${" ".repeat(prefixLen)}${theme.colors.text(s)}`)}`);
      }
    }
  }

  lines.push(`  ${emptyRow()}`);
  lines.push(`  ${bottomBorder}`);
  lines.push("");

  return lines.join("\n");
}

export function renderWarningBox(
  options: WarningOptions,
  themeOverride?: CliTheme
): void {
  console.log(buildWarningBoxString(options, themeOverride));
}
