import type { CliTheme, DiagnosticOptions } from "../types.js";
import { getTheme } from "../registry.js";
import { loadActiveThemeId } from "../config.js";
import { getTerminalWidth, stripAnsi } from "./terminal.js";

/**
 * Wrap a string into lines that do not exceed maxLen visible characters.
 */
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

/**
 * Build a Rust-grade diagnostic error callout box string.
 * Supports intelligent word-wrapping, location indicators, and code snippets.
 */
export function buildDiagnosticBoxString(
  options: DiagnosticOptions,
  themeOverride?: CliTheme
): string {
  const theme = themeOverride || getTheme(loadActiveThemeId());
  const boxW = Math.min(getTerminalWidth(80, 60, 92), 92);
  const leftBorderLen = stripAnsi(theme.box.vertical).length;
  const rightBorderLen = stripAnsi(theme.box.vertical).length;
  const innerW = boxW - leftBorderLen - rightBorderLen - 2;

  const lines: string[] = [];
  const errHeader = ` ${theme.glyphs.error} [ERROR] ${options.title} `;
  const errHeaderLen = stripAnsi(errHeader).length;
  const remainingTop = Math.max(2, boxW - 2 - errHeaderLen - 2);

  // Top border with title inline
  const topBorder =
    theme.colors.border(theme.box.topLeft + theme.box.horizontal.repeat(2)) +
    theme.colors.error(errHeader) +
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

  if (options.offense) {
    const offPrefix = theme.colors.muted("Offense : ");
    const offPrefixLen = stripAnsi(offPrefix).length;
    const available = innerW - offPrefixLen;
    const rawOffense = options.offense;

    // Handle multiline or long single-line offenses
    const inputLines = rawOffense.split("\n");
    let isFirst = true;
    for (const iLine of inputLines) {
      const wrapped = wrapWords(iLine, available);
      for (const w of wrapped) {
        if (isFirst) {
          lines.push(`  ${formatRow(`${offPrefix}${theme.colors.error(w)}`)}`);
          isFirst = false;
        } else {
          lines.push(`  ${formatRow(`${" ".repeat(offPrefixLen)}${theme.colors.error(w)}`)}`);
        }
      }
    }
  }

  if (options.codeSnippet) {
    lines.push(`  ${emptyRow()}`);
    lines.push(`  ${formatRow(theme.colors.muted("── Diagnostic Trace / Context ───────────────────"))}`);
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
    lines.push(`  ${formatRow(theme.colors.accent("Suggested Fix:"))}`);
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

  if (options.url) {
    lines.push(`  ${emptyRow()}`);
    lines.push(
      `  ${formatRow(`${theme.colors.muted("Docs Reference:")} ${theme.colors.accent(options.url)}`)}`
    );
  }

  lines.push(`  ${emptyRow()}`);
  lines.push(`  ${bottomBorder}`);
  lines.push("");

  return lines.join("\n");
}

/**
 * Render diagnostic box to stdout.
 */
export function renderDiagnosticBox(
  options: DiagnosticOptions,
  themeOverride?: CliTheme
): void {
  console.log(buildDiagnosticBoxString(options, themeOverride));
}
