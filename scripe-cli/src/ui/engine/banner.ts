import type { CliTheme } from "../types.js";
import { getTheme } from "../registry.js";
import { loadActiveThemeId } from "../config.js";
import {
  getTerminalWidth,
  centerText,
  centerBlock,
  cappedRule,
  horizontalRule,
  stripAnsi,
} from "./terminal.js";

export interface BannerOptions {
  theme?: CliTheme;
  command?: string;
  width?: number;
  compact?: boolean;
}

/**
 * Build the full styled hero banner string for a theme.
 */
export function buildHeroBannerString(options: BannerOptions = {}): string {
  const theme = options.theme || getTheme(loadActiveThemeId());
  const termWidth = options.width || getTerminalWidth(80, 60, 92);
  const isNarrow = options.compact ?? termWidth < 75;
  const lines: string[] = [];

  // Theme-specific border decoration
  switch (theme.id) {
    case "apollo-gold": {
      const topRule = theme.colors.border(
        cappedRule(
          theme.box.ruleCappedLeft || "◈ ",
          theme.box.horizontal,
          theme.box.ruleCappedRight || " ◈",
          termWidth
        )
      );
      lines.push("");
      lines.push(topRule);
      lines.push("");

      const logoLines = isNarrow ? theme.compactLogo : theme.asciiLogo;
      const centeredLogo = centerBlock(logoLines, termWidth);
      for (const line of centeredLogo) {
        lines.push(theme.colors.primary(line));
      }

      lines.push("");
      for (let i = 0; i < theme.subtitles.length; i++) {
        const sub = theme.subtitles[i];
        const coloredSub =
          i === 0
            ? theme.colors.accent(sub)
            : theme.colors.text(sub);
        lines.push(centerText(coloredSub, termWidth));
      }
      lines.push("");
      lines.push(topRule);
      lines.push("");
      break;
    }

    case "titanium-cyber": {
      const boxW = Math.min(termWidth, 90);
      const totalInner = boxW - 2;
      const topBorder = theme.colors.border(
        `${theme.box.topLeft}${theme.box.horizontal.repeat(totalInner)}${theme.box.topRight}`
      );
      const bottomBorder = theme.colors.border(
        `${theme.box.bottomLeft}${theme.box.horizontal.repeat(totalInner)}${theme.box.bottomRight}`
      );
      const emptyRow = theme.colors.border(
        `${theme.box.vertical}${" ".repeat(totalInner)}${theme.box.vertical}`
      );

      lines.push("");
      lines.push(topBorder);
      lines.push(emptyRow);

      const logoLines = isNarrow ? theme.compactLogo : theme.asciiLogo;
      const centeredLogo = centerBlock(logoLines, totalInner);
      for (const line of centeredLogo) {
        const visLen = stripAnsi(line).length;
        const rightPad = Math.max(0, totalInner - visLen);
        lines.push(
          `${theme.colors.border(theme.box.vertical)}${theme.colors.accent(line)}${" ".repeat(rightPad)}${theme.colors.border(theme.box.vertical)}`
        );
      }

      lines.push(emptyRow);
      for (let i = 0; i < theme.subtitles.length; i++) {
        const sub = theme.subtitles[i];
        const colored =
          i === 0
            ? theme.colors.primary(sub)
            : theme.colors.muted(sub);
        const visLen = stripAnsi(colored).length;
        const leftPad = Math.max(0, Math.floor((totalInner - visLen) / 2));
        const rightPad = Math.max(0, totalInner - visLen - leftPad);
        lines.push(
          `${theme.colors.border(theme.box.vertical)}${" ".repeat(leftPad)}${colored}${" ".repeat(rightPad)}${theme.colors.border(theme.box.vertical)}`
        );
      }
      lines.push(emptyRow);
      lines.push(bottomBorder);
      lines.push("");
      break;
    }

    case "hyper-neon": {
      const bar = theme.colors.border(horizontalRule("▄", termWidth));
      const bottomBar = theme.colors.border(horizontalRule("▀", termWidth));

      lines.push("");
      lines.push(bar);
      lines.push("");

      const logoLines = isNarrow ? theme.compactLogo : theme.asciiLogo;
      const centeredLogo = centerBlock(logoLines, termWidth);
      for (let i = 0; i < centeredLogo.length; i++) {
        const line = centeredLogo[i];
        // Gradient effect across lines: magenta to cyan
        const coloredLine =
          i % 2 === 0
            ? theme.colors.primary(line)
            : theme.colors.accent(line);
        lines.push(coloredLine);
      }

      lines.push("");
      for (let i = 0; i < theme.subtitles.length; i++) {
        const sub = theme.subtitles[i];
        const colored =
          i === 0
            ? theme.colors.highlight(sub)
            : theme.colors.warning(sub);
        lines.push(centerText(colored, termWidth));
      }
      lines.push("");
      lines.push(bottomBar);
      lines.push("");
      break;
    }

    case "sovereign-emerald": {
      const boxW = Math.min(termWidth, 90);
      const totalInner = boxW - 2;
      const topBorder = theme.colors.border(
        `${theme.box.topLeft}${theme.box.horizontal.repeat(totalInner)}${theme.box.topRight}`
      );
      const bottomBorder = theme.colors.border(
        `${theme.box.bottomLeft}${theme.box.horizontal.repeat(totalInner)}${theme.box.bottomRight}`
      );
      const emptyRow = theme.colors.border(
        `${theme.box.vertical}${" ".repeat(totalInner)}${theme.box.vertical}`
      );

      lines.push("");
      lines.push(topBorder);
      lines.push(emptyRow);

      const logoLines = isNarrow ? theme.compactLogo : theme.asciiLogo;
      const centeredLogo = centerBlock(logoLines, totalInner);
      for (const line of centeredLogo) {
        const visLen = stripAnsi(line).length;
        const rightPad = Math.max(0, totalInner - visLen);
        lines.push(
          `${theme.colors.border(theme.box.vertical)}${theme.colors.primary(line)}${" ".repeat(rightPad)}${theme.colors.border(theme.box.vertical)}`
        );
      }

      lines.push(emptyRow);
      for (let i = 0; i < theme.subtitles.length; i++) {
        const sub = theme.subtitles[i];
        const colored =
          i === 0
            ? theme.colors.highlight(sub)
            : theme.colors.muted(sub);
        const visLen = stripAnsi(colored).length;
        const leftPad = Math.max(0, Math.floor((totalInner - visLen) / 2));
        const rightPad = Math.max(0, totalInner - visLen - leftPad);
        lines.push(
          `${theme.colors.border(theme.box.vertical)}${" ".repeat(leftPad)}${colored}${" ".repeat(rightPad)}${theme.colors.border(theme.box.vertical)}`
        );
      }
      lines.push(emptyRow);
      lines.push(bottomBorder);
      lines.push("");
      break;
    }

    case "nordic-minimal": {
      const ruleLine = theme.colors.border(horizontalRule("━", termWidth));
      lines.push("");
      lines.push(ruleLine);
      lines.push("");

      const logoLines = isNarrow ? theme.compactLogo : theme.asciiLogo;
      for (const line of logoLines) {
        lines.push(centerText(theme.colors.primary(line), termWidth));
      }

      lines.push("");
      for (const sub of theme.subtitles) {
        lines.push(centerText(theme.colors.muted(sub), termWidth));
      }
      lines.push("");
      lines.push(ruleLine);
      lines.push("");
      break;
    }

    case "relay-hex": {
      const topRule = theme.colors.border(
        cappedRule(
          theme.box.ruleCappedLeft || "⬡ ",
          theme.box.horizontal,
          theme.box.ruleCappedRight || " ⬡",
          termWidth
        )
      );
      lines.push("");
      lines.push(topRule);
      lines.push("");

      const logoLines = isNarrow ? theme.compactLogo : theme.asciiLogo;
      const centeredLogo = centerBlock(logoLines, termWidth);
      for (let i = 0; i < centeredLogo.length; i++) {
        const line = centeredLogo[i];
        lines.push(i % 2 === 0 ? theme.colors.primary(line) : theme.colors.secondary(line));
      }

      lines.push("");
      for (let i = 0; i < theme.subtitles.length; i++) {
        const sub = theme.subtitles[i];
        const colored = i === 0 ? theme.colors.highlight(sub) : theme.colors.text(sub);
        lines.push(centerText(colored, termWidth));
      }
      lines.push("");
      lines.push(topRule);
      lines.push("");
      break;
    }

    case "auth-nebula": {
      const topRule = theme.colors.border(
        cappedRule("✦ ", "─", " ✦", termWidth)
      );
      const bottomRule = theme.colors.border(
        cappedRule("✧ ", "─", " ✧", termWidth)
      );
      lines.push("");
      lines.push(topRule);
      lines.push("");

      const logoLines = isNarrow ? theme.compactLogo : theme.asciiLogo;
      const centeredLogo = centerBlock(logoLines, termWidth);
      for (let i = 0; i < centeredLogo.length; i++) {
        const line = centeredLogo[i];
        lines.push(i % 2 === 0 ? theme.colors.primary(line) : theme.colors.accent(line));
      }

      lines.push("");
      for (let i = 0; i < theme.subtitles.length; i++) {
        const sub = theme.subtitles[i];
        const colored = i === 0 ? theme.colors.primary(sub) : theme.colors.secondary(sub);
        lines.push(centerText(colored, termWidth));
      }
      lines.push("");
      lines.push(bottomRule);
      lines.push("");
      break;
    }

    case "tri-material": {
      const boxW = Math.min(termWidth, 90);
      const totalInner = boxW - 2;
      const topBorder = theme.colors.border(
        `${theme.box.topLeft}${theme.box.horizontal.repeat(totalInner)}${theme.box.topRight}`
      );
      const bottomBorder = theme.colors.border(
        `${theme.box.bottomLeft}${theme.box.horizontal.repeat(totalInner)}${theme.box.bottomRight}`
      );
      const emptyRow = theme.colors.border(
        `${theme.box.vertical}${" ".repeat(totalInner)}${theme.box.vertical}`
      );

      lines.push("");
      lines.push(topBorder);
      lines.push(emptyRow);

      const logoLines = isNarrow ? theme.compactLogo : theme.asciiLogo;
      const centeredLogo = centerBlock(logoLines, totalInner);
      for (const line of centeredLogo) {
        const visLen = stripAnsi(line).length;
        const rightPad = Math.max(0, totalInner - visLen);
        lines.push(
          `${theme.colors.border(theme.box.vertical)}${theme.colors.primary(line)}${" ".repeat(rightPad)}${theme.colors.border(theme.box.vertical)}`
        );
      }

      lines.push(emptyRow);
      for (let i = 0; i < theme.subtitles.length; i++) {
        const sub = theme.subtitles[i];
        const colored =
          i === 0
            ? theme.colors.primary(sub)
            : theme.colors.secondary(sub);
        const visLen = stripAnsi(colored).length;
        const leftPad = Math.max(0, Math.floor((totalInner - visLen) / 2));
        const rightPad = Math.max(0, totalInner - visLen - leftPad);
        lines.push(
          `${theme.colors.border(theme.box.vertical)}${" ".repeat(leftPad)}${colored}${" ".repeat(rightPad)}${theme.colors.border(theme.box.vertical)}`
        );
      }
      lines.push(emptyRow);
      lines.push(bottomBorder);
      lines.push("");
      break;
    }

    case "operational-zen": {
      const topRule = theme.colors.border(
        cappedRule(
          theme.box.ruleCappedLeft || "⛩ ",
          theme.box.horizontal,
          theme.box.ruleCappedRight || " ⛩",
          termWidth
        )
      );
      const bottomRule = theme.colors.border(
        cappedRule("〚 ", "─", " 〛", termWidth)
      );
      lines.push("");
      lines.push(topRule);
      lines.push("");

      const logoLines = isNarrow ? theme.compactLogo : theme.asciiLogo;
      const centeredLogo = centerBlock(logoLines, termWidth);
      for (const line of centeredLogo) {
        lines.push(theme.colors.primary(line));
      }

      lines.push("");
      for (let i = 0; i < theme.subtitles.length; i++) {
        const sub = theme.subtitles[i];
        const colored = i === 0 ? theme.colors.primary(sub) : theme.colors.muted(sub);
        lines.push(centerText(colored, termWidth));
      }
      lines.push("");
      lines.push(bottomRule);
      lines.push("");
      break;
    }

    case "sentry-radar": {
      const topRule = theme.colors.border(
        cappedRule(
          theme.box.ruleCappedLeft || "╔═ ",
          theme.box.horizontal,
          theme.box.ruleCappedRight || " ═╗",
          termWidth
        )
      );
      const bottomRule = theme.colors.border(
        cappedRule("╚═ ", "═", " ═╝", termWidth)
      );
      lines.push("");
      lines.push(topRule);
      lines.push("");

      const logoLines = isNarrow ? theme.compactLogo : theme.asciiLogo;
      const centeredLogo = centerBlock(logoLines, termWidth);
      for (let i = 0; i < centeredLogo.length; i++) {
        const line = centeredLogo[i];
        lines.push(i % 2 === 0 ? theme.colors.primary(line) : theme.colors.secondary(line));
      }

      lines.push("");
      for (let i = 0; i < theme.subtitles.length; i++) {
        const sub = theme.subtitles[i];
        const colored = i === 0 ? theme.colors.primary(sub) : theme.colors.accent(sub);
        lines.push(centerText(colored, termWidth));
      }
      lines.push("");
      lines.push(bottomRule);
      lines.push("");
      break;
    }

    default: {
      const ruleLine = theme.colors.border(horizontalRule("─", termWidth));
      lines.push("");
      lines.push(ruleLine);
      lines.push("");

      const logoLines = isNarrow ? theme.compactLogo : theme.asciiLogo;
      for (const line of logoLines) {
        lines.push(centerText(theme.colors.primary(line), termWidth));
      }

      lines.push("");
      for (const sub of theme.subtitles) {
        lines.push(centerText(theme.colors.muted(sub), termWidth));
      }
      lines.push("");
      lines.push(ruleLine);
      lines.push("");
      break;
    }
  }

  return lines.join("\n");
}

/**
 * Render the hero banner directly to console.
 */
export function renderHeroBanner(options: BannerOptions = {}): void {
  console.log(buildHeroBannerString(options));
}
