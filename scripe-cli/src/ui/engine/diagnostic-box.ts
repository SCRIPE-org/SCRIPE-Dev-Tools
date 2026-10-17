import type { CliTheme, DiagnosticOptions } from "../types.js";
import { getTheme } from "../registry.js";
import { loadActiveThemeId } from "../config.js";
import { getTerminalWidth, stripAnsi, wrapWords, cappedRule } from "./terminal.js";

/**
 * Build a Rust-grade diagnostic error callout box string.
 * Supports intelligent word-wrapping, location indicators, and code snippets.
 */
export function buildDiagnosticBoxString(
  options: DiagnosticOptions,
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
  const rawTitle = options.title || "Diagnostic Error";
  const safeTitle = stripAnsi(rawTitle).length > maxTitleLen
    ? rawTitle.slice(0, maxTitleLen - 3) + "..."
    : rawTitle;
  const errHeader = ` ${theme.glyphs.error} [ERROR] ${safeTitle} `;
  const errHeaderLen = stripAnsi(errHeader).length;
  const remainingTop = Math.max(0, boxW - topLeftLen - topRightLen - 2 - errHeaderLen);

  // Top border with title inline
  const topBorder =
    theme.colors.border(theme.box.topLeft + theme.box.horizontal.repeat(2)) +
    theme.colors.error(errHeader) +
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

  if (options.offense) {
    const offPrefix = theme.colors.muted("Offense : ");
    const offPrefixLen = stripAnsi(offPrefix).length;
    const available = Math.max(10, innerW - offPrefixLen);
    const rawOffense = options.offense;

    const wrapped = wrapWords(rawOffense, available);
    let isFirst = true;
    for (const w of wrapped) {
      if (isFirst) {
        lines.push(`  ${formatRow(`${offPrefix}${theme.colors.error(w)}`)}`);
        isFirst = false;
      } else {
        lines.push(`  ${formatRow(`${" ".repeat(offPrefixLen)}${theme.colors.error(w)}`)}`);
      }
    }
  }

  if (options.codeSnippet) {
    lines.push(`  ${emptyRow()}`);
    const title = "── Diagnostic Trace / Context ";
    const fillCount = Math.max(0, innerW - stripAnsi(title).length);
    lines.push(`  ${formatRow(theme.colors.muted(title + "─".repeat(fillCount)))}`);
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
    lines.push(`  ${formatRow(theme.colors.accent("Suggested Fix:"))}`);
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
