/**
 * SCRIPE CLI — Warning Diagnostic Callout Box
 *
 * Renders high-visibility Amber / Gold warning callout boxes
 * with location, warning offense description, and targeted fix advice.
 */

import type { CliTheme, WarningOptions } from "../types.js";
import { getTheme } from "../registry.js";
import { loadActiveThemeId } from "../config.js";
import { getTerminalWidth, stripAnsi } from "./terminal.js";

function wrapWords(text: string, maxLen: number): string[] {
  if (!text) return [""];
  const words = text.split(" ");
  const result: string[] = [];
  let current = "";

  for (const word of words) {
    if (!current) {
      current = word;
    } else if (stripAnsi(current + " " + word).length <= maxLen) {
      current += " " + word;
    } else {
      result.push(current);
      current = word;
    }
  }
  if (current) result.push(current);
  return result.length > 0 ? result : [text];
}

export function buildWarningBoxString(
  options: WarningOptions,
  themeOverride?: CliTheme
): string {
  const theme = themeOverride || getTheme(loadActiveThemeId());
  const boxW = Math.min(getTerminalWidth(80, 60, 92), 92);
  const leftBorderLen = stripAnsi(theme.box.vertical).length;
  const rightBorderLen = stripAnsi(theme.box.vertical).length;
  const innerW = boxW - leftBorderLen - rightBorderLen - 2;

  const lines: string[] = [];
  const warnHeader = ` ${theme.glyphs.warning} [WARNING] ${options.title} `;
  const warnHeaderLen = stripAnsi(warnHeader).length;
  const remainingTop = Math.max(2, boxW - 2 - warnHeaderLen - 2);

  const topBorder =
    theme.colors.border(theme.box.topLeft + theme.box.horizontal.repeat(2)) +
    theme.colors.warning(warnHeader) +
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

  if (options.location) {
    const locPrefix = theme.colors.muted("Location: ");
    const locPrefixLen = stripAnsi(locPrefix).length;
    const available = innerW - locPrefixLen;
    const locText = options.location;

    if (stripAnsi(locText).length > available) {
      const wrapped = wrapWords(locText, available);
      lines.push(`  ${formatRow(`${locPrefix}${theme.colors.highlight(wrapped[0])}`)}`);
      for (let i = 1; i < wrapped.length; i++) {
        lines.push(`  ${formatRow(`${" ".repeat(locPrefixLen)}${theme.colors.highlight(wrapped[i])}`)}`);
      }
    } else {
      lines.push(`  ${formatRow(`${locPrefix}${theme.colors.highlight(locText)}`)}`);
    }
  }

  if (options.warning) {
    const warnPrefix = theme.colors.muted("Warning : ");
    const warnPrefixLen = stripAnsi(warnPrefix).length;
    const available = innerW - warnPrefixLen;
    const inputLines = options.warning.split("\n");
    let isFirst = true;

    for (const iLine of inputLines) {
      const wrapped = wrapWords(iLine, available);
      for (const w of wrapped) {
        if (isFirst) {
          lines.push(`  ${formatRow(`${warnPrefix}${theme.colors.warning(w)}`)}`);
          isFirst = false;
        } else {
          lines.push(`  ${formatRow(`${" ".repeat(warnPrefixLen)}${theme.colors.warning(w)}`)}`);
        }
      }
    }
  }

  if (options.codeSnippet) {
    lines.push(`  ${emptyRow()}`);
    lines.push(`  ${formatRow(theme.colors.muted("── Code Context ───────────────────────────────"))}`);
    const snippetLines = options.codeSnippet.split("\n");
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
    const suggLines = options.suggestion.split("\n");
    for (const sLine of suggLines) {
      const prefix = `  ${theme.colors.primary(theme.glyphs.bulletSub)} `;
      const prefixLen = stripAnsi(prefix).length;
      const wrapped = wrapWords(sLine, innerW - prefixLen);
      lines.push(`  ${formatRow(`${prefix}${theme.colors.text(wrapped[0])}`)}`);
      for (let i = 1; i < wrapped.length; i++) {
        lines.push(`  ${formatRow(`${" ".repeat(prefixLen)}${theme.colors.text(wrapped[i])}`)}`);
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
