/**
 * Terminal Viewport and Formatting Engine
 *
 * Provides responsive column width detection, ANSI stripping,
 * mathematical text/block centering, and rule generation.
 */

export function stripAnsi(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/\x1b\[[0-9;]*m/g, "");
}

export function getTerminalWidth(fallback = 80, min = 60, max = 100): number {
  const cols = process.stdout.columns || fallback;
  return Math.min(Math.max(cols, min), max);
}

export function getRawTerminalWidth(fallback = 80): number {
  return process.stdout.columns || fallback;
}

export function padRight(str: string, width: number): string {
  const len = stripAnsi(str).length;
  return str + " ".repeat(Math.max(0, width - len));
}

export function padLeft(str: string, width: number): string {
  const len = stripAnsi(str).length;
  return " ".repeat(Math.max(0, width - len)) + str;
}

/**
 * Center a single line of text within the target width.
 */
export function centerText(text: string, width = getTerminalWidth()): string {
  const visibleLen = stripAnsi(text).length;
  if (visibleLen >= width) return text;
  const leftPad = Math.floor((width - visibleLen) / 2);
  return " ".repeat(leftPad) + text;
}

/**
 * Center a multi-line block of text as a unified column.
 * Calculates the maximum line width and offsets all lines equally.
 */
export function centerBlock(lines: string[], width = getTerminalWidth()): string[] {
  if (lines.length === 0) return [];
  const maxLen = Math.max(...lines.map((l) => stripAnsi(l).length));
  if (maxLen >= width) return lines;
  const leftPad = Math.max(0, Math.floor((width - maxLen) / 2));
  const padding = " ".repeat(leftPad);
  return lines.map((l) => padding + l);
}

/**
 * Generate a horizontal rule line of specified width.
 */
export function horizontalRule(char = "─", width = getTerminalWidth()): string {
  const safeWidth = Math.max(10, width);
  return char.repeat(safeWidth);
}

/**
 * Generate a horizontal rule with decorative caps on both ends.
 */
export function cappedRule(
  leftCap: string,
  char: string,
  rightCap: string,
  width = getTerminalWidth()
): string {
  const leftLen = stripAnsi(leftCap).length;
  const rightLen = stripAnsi(rightCap).length;
  const middleLen = Math.max(0, width - leftLen - rightLen);
  return `${leftCap}${char.repeat(middleLen)}${rightCap}`;
}
