/**
 * SCRIPE CLI — World-Class Shared Printer Utility
 *
 * Rich formatted output (tables, trees, status badges, sections)
 * powered by the SCRIPE UI Theme Engine.
 */

import chalk from "chalk";
import { getActiveTheme } from "../ui/index.js";
import { stripAnsi, padRight, getTerminalWidth, cappedRule } from "../ui/engine/terminal.js";

/**
 * Print a section header
 */
export function header(title: string, emoji?: string): void {
  const theme = getActiveTheme();
  const icon = emoji || theme.glyphs.diamond;
  const boxW = Math.min(getTerminalWidth(80, 60, 92), 92);
  const rule = theme.colors.border(
    cappedRule(
      theme.box.ruleCappedLeft || "◈ ",
      theme.box.horizontal,
      theme.box.ruleCappedRight || " ◈",
      boxW
    )
  );
  console.log();
  console.log(`  ${rule}`);
  console.log(`  ${theme.colors.primary(icon)} ${theme.colors.highlight(title)}`);
  console.log(`  ${rule}`);
  console.log();
}

/**
 * Print a sub-section title with a themed divider line
 */
export function section(title: string): void {
  const theme = getActiveTheme();
  console.log(`  ${theme.colors.accent(title)}`);
  console.log(`  ${theme.colors.border(theme.box.horizontal.repeat(45))}`);
}

/**
 * Print a status badge line
 */
export function statusLine(
  ok: boolean | "warn",
  label: string,
  value?: string,
  detail?: string
): void {
  const theme = getActiveTheme();
  const icon =
    ok === true
      ? theme.colors.success(theme.glyphs.success)
      : ok === "warn"
      ? theme.colors.warning(theme.glyphs.warning)
      : theme.colors.error(theme.glyphs.error);

  const val = value ? " " + theme.colors.highlight(value) : "";
  const det = detail ? theme.colors.muted(` -- ${detail}`) : "";
  console.log(`  ${icon} ${theme.colors.text(label)}${val}${det}`);
}

/**
 * Print a key-value pair
 */
export function kv(key: string, value: string, indent = 2): void {
  const theme = getActiveTheme();
  const pad = " ".repeat(indent);
  console.log(`${pad}${theme.colors.muted(key + ":")} ${theme.colors.text(value)}`);
}

/**
 * Print a bulleted list
 */
export function bulletList(items: string[], indent = 4): void {
  const theme = getActiveTheme();
  for (const item of items) {
    console.log(`${" ".repeat(indent)}${theme.colors.primary(theme.glyphs.bulletSub)} ${theme.colors.text(item)}`);
  }
}

/**
 * Print a formatted table
 */
export function table(
  headers: string[],
  rows: string[][],
  opts?: { indent?: number }
): void {
  const theme = getActiveTheme();
  const indent = opts?.indent ?? 2;
  const pad = " ".repeat(indent);

  // Calculate column widths
  const widths = headers.map((h, i) => {
    const maxData = Math.max(...rows.map((r) => stripAnsi(r[i] ?? "").length), 0);
    return Math.max(stripAnsi(h).length, maxData);
  });

  // Header line
  const headerLine = headers
    .map((h, i) => theme.colors.primary(padRight(h, widths[i])))
    .join("  ");
  console.log(`${pad}${headerLine}`);
  console.log(
    `${pad}${widths.map((w) => theme.colors.border(theme.box.horizontal.repeat(w))).join("  ")}`
  );

  // Rows
  for (const row of rows) {
    const line = row.map((cell, i) => padRight(cell, widths[i])).join("  ");
    console.log(`${pad}${theme.colors.text(line)}`);
  }
}

/**
 * Format bytes to human readable string
 */
export function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${(bytes / Math.pow(k, i)).toFixed(1)} ${sizes[i]}`;
}

/**
 * Print a success message
 */
export function success(msg: string): void {
  const theme = getActiveTheme();
  console.log(`\n  ${theme.colors.success(theme.glyphs.success)} ${theme.colors.success(msg)}`);
}

/**
 * Print an error message
 */
export function error(msg: string): void {
  const theme = getActiveTheme();
  console.log(`\n  ${theme.colors.error(theme.glyphs.error)} ${theme.colors.error(msg)}`);
}

/**
 * Print a warning message
 */
export function warn(msg: string): void {
  const theme = getActiveTheme();
  console.log(`  ${theme.colors.warning(theme.glyphs.warning)} ${theme.colors.warning(msg)}`);
}

/**
 * Print an informational message
 */
export function info(msg: string): void {
  const theme = getActiveTheme();
  console.log(`  ${theme.colors.primary(theme.glyphs.info)} ${theme.colors.text(msg)}`);
}

/**
 * Print a dry-run banner
 */
export function dryRunBanner(): void {
  const theme = getActiveTheme();
  console.log();
  console.log(
    theme.colors.badge(" DRY RUN ") +
      " " +
      theme.colors.muted("-- no filesystem modifications will be made")
  );
  console.log();
}

/**
 * Print a file action line (for dry-run output)
 */
export function fileAction(
  action: "CREATE" | "DELETE" | "MODIFY",
  filePath: string,
  detail?: string
): void {
  const theme = getActiveTheme();
  const colorMap = {
    CREATE: theme.colors.success,
    DELETE: theme.colors.error,
    MODIFY: theme.colors.warning,
  };
  const det = detail ? theme.colors.muted(` (${detail})`) : "";
  console.log(`  ${colorMap[action](action.padEnd(7))} ${chalk.dim(filePath)}${det}`);
}

/**
 * Print completion summary
 */
export function done(message: string, timeMs?: number): void {
  const theme = getActiveTheme();
  const time = timeMs ? theme.colors.muted(` (${(timeMs / 1000).toFixed(2)}s)`) : "";
  console.log(`\n  ${theme.colors.success(theme.glyphs.success)} ${theme.colors.highlight(message)}${time}`);
}
