import type { CliTheme, DiagnosticOptions } from "../types.js";
import { getTheme } from "../registry.js";
import { loadActiveThemeId } from "../config.js";
import { getTerminalWidth, stripAnsi } from "./terminal.js";

/**
 * Build a Rust-grade diagnostic error callout box string.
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
    lines.push(
      `  ${formatRow(`${theme.colors.muted("Location:")} ${theme.colors.highlight(options.location)}`)}`
    );
  }

  if (options.offense) {
    lines.push(
      `  ${formatRow(`${theme.colors.muted("Offense :")} ${theme.colors.error(options.offense)}`)}`
    );
  }

  if (options.codeSnippet) {
    lines.push(`  ${emptyRow()}`);
    const snippetLines = options.codeSnippet.split("\n");
    for (const sLine of snippetLines) {
      lines.push(`  ${formatRow(`  ${theme.colors.muted("│")} ${theme.colors.text(sLine)}`)}`);
    }
  }

  if (options.suggestion) {
    lines.push(`  ${emptyRow()}`);
    lines.push(`  ${formatRow(theme.colors.accent("Suggested Fix:"))}`);
    const suggLines = options.suggestion.split("\n");
    for (const sLine of suggLines) {
      lines.push(`  ${formatRow(`  ${theme.colors.primary(theme.glyphs.bulletSub)} ${theme.colors.text(sLine)}`)}`);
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
