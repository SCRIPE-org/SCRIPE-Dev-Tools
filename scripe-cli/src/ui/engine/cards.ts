import type { CliTheme } from "../types.js";
import { getTheme } from "../registry.js";
import { loadActiveThemeId } from "../config.js";
import { getTerminalWidth, stripAnsi, horizontalRule, cappedRule } from "./terminal.js";

export interface MetricItem {
  label: string;
  value: string;
}

/**
 * Render a framed card container with custom lines and an optional title.
 */
export function buildFramedCardString(
  title: string | undefined,
  bodyLines: string[],
  themeOverride?: CliTheme
): string {
  const theme = themeOverride || getTheme(loadActiveThemeId());
  const boxW = Math.min(getTerminalWidth(80, 60, 92), 92);
  const leftBorderLen = stripAnsi(theme.box.vertical).length;
  const rightBorderLen = stripAnsi(theme.box.vertical).length;
  const topLeftLen = stripAnsi(theme.box.topLeft).length;
  const topRightLen = stripAnsi(theme.box.topRight).length;
  const bottomLeftLen = stripAnsi(theme.box.bottomLeft).length;
  const bottomRightLen = stripAnsi(theme.box.bottomRight).length;
  const innerW = boxW - leftBorderLen - rightBorderLen - 2;

  const lines: string[] = [];
  let topBorder = "";

  if (title) {
    const formattedTitle = ` ${theme.colors.accent(title)} `;
    const titleLen = stripAnsi(formattedTitle).length;
    const remaining = Math.max(2, boxW - topLeftLen - topRightLen - titleLen - 2);
    topBorder =
      theme.colors.border(theme.box.topLeft + theme.box.horizontal.repeat(2)) +
      formattedTitle +
      theme.colors.border(theme.box.horizontal.repeat(remaining) + theme.box.topRight);
  } else {
    const topRepeat = Math.max(0, boxW - topLeftLen - topRightLen);
    topBorder = theme.colors.border(
      theme.box.topLeft + theme.box.horizontal.repeat(topRepeat) + theme.box.topRight
    );
  }

  const bottomRepeat = Math.max(0, boxW - bottomLeftLen - bottomRightLen);
  const bottomBorder = theme.colors.border(
    theme.box.bottomLeft + theme.box.horizontal.repeat(bottomRepeat) + theme.box.bottomRight
  );

  lines.push(`  ${topBorder}`);
  for (const bLine of bodyLines) {
    const wrappedLines = wrapLineToWidth(bLine, innerW);
    for (const line of wrappedLines) {
      const visLen = stripAnsi(line).length;
      const pad = Math.max(0, innerW - visLen);
      lines.push(
        `  ${theme.colors.border(theme.box.vertical)} ${line}${" ".repeat(pad)} ${theme.colors.border(theme.box.vertical)}`
      );
    }
  }
  lines.push(`  ${bottomBorder}`);

  return lines.join("\n");
}

function wrapLineToWidth(line: string, maxLen: number): string[] {
  const visLen = stripAnsi(line).length;
  if (visLen <= maxLen) return [line];

  const words = line.split(" ");
  const chunks: string[] = [];
  let current = "";

  for (const word of words) {
    if (!current) {
      if (stripAnsi(word).length > maxLen) {
        for (let i = 0; i < word.length; i += maxLen) {
          chunks.push(word.slice(i, i + maxLen));
        }
      } else {
        current = word;
      }
    } else {
      const candidate = current + " " + word;
      if (stripAnsi(candidate).length <= maxLen) {
        current = candidate;
      } else {
        chunks.push(current);
        current = word;
      }
    }
  }

  if (current) {
    chunks.push(current);
  }

  return chunks.length > 0 ? chunks : [line];
}

/**
 * Render a responsive session context metrics box (2 columns when fitting, 1 column otherwise).
 */
export function buildSessionMetricsString(
  title: string,
  metrics: [string, string][],
  themeOverride?: CliTheme
): string {
  const theme = themeOverride || getTheme(loadActiveThemeId());
  const boxW = Math.min(getTerminalWidth(80, 60, 92), 92);
  const leftBorderLen = stripAnsi(theme.box.vertical).length;
  const rightBorderLen = stripAnsi(theme.box.vertical).length;
  const innerW = boxW - leftBorderLen - rightBorderLen - 2;
  const rows: string[] = [];

  let i = 0;
  while (i < metrics.length) {
    const first = metrics[i];
    const second = metrics[i + 1];

    if (second) {
      const col1KeyStr = first[0].padEnd(14, " ") + ":";
      const col2KeyStr = second[0].padEnd(12, " ") + ":";
      const candidateCol1Val = first[1].padEnd(24, " ");
      const combinedLen =
        col1KeyStr.length + 1 + candidateCol1Val.length + 2 + col2KeyStr.length + 1 + second[1].length;

      if (combinedLen <= innerW) {
        const col1Key = theme.colors.muted(col1KeyStr);
        const col1Val = theme.colors.text(candidateCol1Val);
        const col2Key = theme.colors.muted(col2KeyStr);
        const col2Val = theme.colors.text(second[1]);
        rows.push(`${col1Key} ${col1Val}  ${col2Key} ${col2Val}`);
        i += 2;
        continue;
      }
    }

    // Single item row
    const colKey = theme.colors.muted(first[0].padEnd(14, " ") + ":");
    const colVal = theme.colors.text(first[1]);
    rows.push(`${colKey} ${colVal}`);
    i += 1;
  }

  return buildFramedCardString(title, rows, theme);
}

/**
 * Render a completion summary ribbon or card.
 */
export function buildCompletionRibbonString(
  message: string,
  stats?: string,
  themeOverride?: CliTheme
): string {
  const theme = themeOverride || getTheme(loadActiveThemeId());
  const termWidth = Math.min(getTerminalWidth(80, 60, 92), 92);
  const lines: string[] = [];

  const fullMsg = stats ? `${message} • ${stats}` : message;

  switch (theme.id) {
    case "apollo-gold": {
      const ruleLine = theme.colors.border(
        cappedRule(
          theme.box.ruleCappedLeft || "◈ ",
          theme.box.horizontal,
          theme.box.ruleCappedRight || " ◈",
          termWidth
        )
      );
      lines.push("");
      lines.push(`  ${ruleLine}`);
      lines.push(`  ${theme.colors.primary(theme.glyphs.diamond)} ${theme.colors.success(fullMsg)}`);
      lines.push(`  ${ruleLine}`);
      lines.push("");
      break;
    }
    case "hyper-neon": {
      const ruleLine = theme.colors.border(horizontalRule("▄", termWidth));
      lines.push("");
      lines.push(`  ${ruleLine}`);
      lines.push(`  ${theme.colors.accent("⚡")} ${theme.colors.highlight(fullMsg)}`);
      lines.push(`  ${theme.colors.border(horizontalRule("▀", termWidth))}`);
      lines.push("");
      break;
    }
    case "sovereign-emerald": {
      lines.push("");
      lines.push(
        buildFramedCardString(
          undefined,
          [`${theme.colors.success(theme.glyphs.success)} ${theme.colors.highlight(fullMsg)}`],
          theme
        )
      );
      lines.push("");
      break;
    }
    case "nordic-minimal": {
      const ruleLine = theme.colors.border(horizontalRule("━", termWidth));
      lines.push("");
      lines.push(`  ${ruleLine}`);
      lines.push(`  ${theme.colors.accent("STATUS")}     ${theme.colors.highlight(fullMsg)}`);
      lines.push(`  ${ruleLine}`);
      lines.push("");
      break;
    }
    case "relay-hex": {
      const ruleLine = theme.colors.border(
        cappedRule(
          theme.box.ruleCappedLeft || "⬡ ",
          theme.box.horizontal,
          theme.box.ruleCappedRight || " ⬡",
          termWidth
        )
      );
      lines.push("");
      lines.push(`  ${ruleLine}`);
      lines.push(`  ${theme.colors.primary("⬢")} ${theme.colors.success(fullMsg)}`);
      lines.push(`  ${ruleLine}`);
      lines.push("");
      break;
    }
    case "auth-nebula": {
      const ruleLine = theme.colors.border(cappedRule("✦ ", "─", " ✦", termWidth));
      lines.push("");
      lines.push(`  ${ruleLine}`);
      lines.push(`  ${theme.colors.primary("✦")} ${theme.colors.accent(fullMsg)}`);
      lines.push(`  ${theme.colors.border(cappedRule("✧ ", "─", " ✧", termWidth))}`);
      lines.push("");
      break;
    }
    case "tri-material": {
      const ruleLine = theme.colors.border(
        cappedRule(
          theme.box.ruleCappedLeft || "▛▀ ",
          theme.box.horizontal,
          theme.box.ruleCappedRight || " ▀▜",
          termWidth
        )
      );
      lines.push("");
      lines.push(`  ${ruleLine}`);
      lines.push(`  ${theme.colors.primary("■")} ${theme.colors.success(fullMsg)}`);
      lines.push(`  ${ruleLine}`);
      lines.push("");
      break;
    }
    case "operational-zen": {
      const ruleLine = theme.colors.border(
        cappedRule("⛩ ", "─", " ⛩", termWidth)
      );
      lines.push("");
      lines.push(`  ${ruleLine}`);
      lines.push(`  ${theme.colors.primary("〇")} ${theme.colors.success(fullMsg)}`);
      lines.push(`  ${theme.colors.border(cappedRule("〚 ", "─", " 〛", termWidth))}`);
      lines.push("");
      break;
    }
    case "sentry-radar": {
      const ruleLine = theme.colors.border(
        cappedRule("╔═ ", "═", " ═╗", termWidth)
      );
      lines.push("");
      lines.push(`  ${ruleLine}`);
      lines.push(`  ${theme.colors.primary("▲")} ${theme.colors.highlight(fullMsg)}`);
      lines.push(`  ${theme.colors.border(cappedRule("╚═ ", "═", " ═╝", termWidth))}`);
      lines.push("");
      break;
    }
    case "titanium-cyber":
    default: {
      const ruleLine = theme.colors.border(horizontalRule("─", termWidth));
      lines.push("");
      lines.push(`  ${ruleLine}`);
      lines.push(`  ${theme.colors.success(theme.glyphs.success)} ${theme.colors.accent(fullMsg)}`);
      lines.push(`  ${ruleLine}`);
      lines.push("");
      break;
    }
  }

  return lines.join("\n");
}

/**
 * Render a command execution context card.
 */
export function buildExecutionCardString(
  command: string,
  details: [string, string][],
  themeOverride?: CliTheme
): string {
  const theme = themeOverride || getTheme(loadActiveThemeId());
  const boxW = Math.min(getTerminalWidth(80, 60, 92), 92);
  const leftBorderLen = stripAnsi(theme.box.vertical).length;
  const rightBorderLen = stripAnsi(theme.box.vertical).length;
  const innerW = boxW - leftBorderLen - rightBorderLen - 2;

  const rows: string[] = [
    `${theme.colors.muted("Command       :")} ${theme.colors.highlight(command)}`,
  ];
  for (const [key, val] of details) {
    const padKey = key.padEnd(14, " ") + ": ";
    const keyLen = padKey.length;
    const availValW = Math.max(20, innerW - keyLen);

    const wrappedVal = wrapLineToWidth(val, availValW);
    for (let idx = 0; idx < wrappedVal.length; idx++) {
      if (idx === 0) {
        rows.push(`${theme.colors.muted(padKey)}${theme.colors.text(wrappedVal[idx])}`);
      } else {
        rows.push(`${" ".repeat(keyLen)}${theme.colors.text(wrappedVal[idx])}`);
      }
    }
  }
  return buildFramedCardString("COMMAND EXECUTION PIPELINE", rows, theme);
}
