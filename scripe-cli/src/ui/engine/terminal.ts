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

/**
 * Break an unbreakable word/token (like a long file path, URL, or JSON payload)
 * into chunks that fit strictly within maxLen visible characters.
 * Prefers breaking after path/structural separators (\\, /, :, -, ., ,).
 */
export function breakLongWord(word: string, maxLen: number): string[] {
  const safeMax = Math.max(10, maxLen);
  if (stripAnsi(word).length <= safeMax) return [word];
  const chunks: string[] = [];
  let remaining = word;

  while (stripAnsi(remaining).length > safeMax) {
    const visibleSlice = stripAnsi(remaining.slice(0, safeMax));
    const lastSep = Math.max(
      visibleSlice.lastIndexOf("\\"),
      visibleSlice.lastIndexOf("/"),
      visibleSlice.lastIndexOf(":"),
      visibleSlice.lastIndexOf("-"),
      visibleSlice.lastIndexOf("."),
      visibleSlice.lastIndexOf(",")
    );

    let breakIdx = -1;
    if (lastSep > Math.floor(safeMax * 0.35)) {
      breakIdx = lastSep + 1;
    } else {
      breakIdx = safeMax;
    }

    chunks.push(remaining.slice(0, breakIdx));
    remaining = remaining.slice(breakIdx);
  }

  if (remaining.length > 0) {
    chunks.push(remaining);
  }

  return chunks;
}

/**
 * Intelligent word wrapping engine:
 * 1. Wraps words across spaces up to maxLen visible characters.
 * 2. If a single word/path exceeds maxLen, cleanly breaks it at path separators or safe chunks.
 * 3. Guarantees that EVERY returned line has visible length <= maxLen.
 */
export function wrapWords(text: string, maxLen: number): string[] {
  const safeMax = Math.max(10, maxLen);
  if (!text) return [""];

  // Normalize Windows line endings and split
  const lines = text.split(/\r?\n/);
  const result: string[] = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trimEnd();
    if (!trimmed) {
      result.push("");
      continue;
    }

    const words = trimmed.split(" ");
    let current = "";

    for (const rawWord of words) {
      if (!rawWord) continue;
      const subWords = breakLongWord(rawWord, safeMax);

      for (const word of subWords) {
        if (!current) {
          current = word;
        } else if (stripAnsi(current + " " + word).length <= safeMax) {
          current += " " + word;
        } else {
          result.push(current);
          current = word;
        }
      }
    }

    if (current) {
      result.push(current);
    }
  }

  return result.length > 0 ? result : [text];
}
