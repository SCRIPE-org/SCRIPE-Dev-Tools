import type { CliTheme } from "../types.js";
import { getTheme } from "../registry.js";
import { loadActiveThemeId } from "../config.js";

export interface ProgressBarOptions {
  theme?: CliTheme;
  width?: number;
  fillChar?: string;
  emptyChar?: string;
  showPercent?: boolean;
  label?: string;
}

export interface MultiLaneTask {
  tag: string;
  percent: number;
  statusText?: string;
}

/**
 * Render a single formatted progress bar string.
 */
export function renderProgressBar(
  percent: number,
  options: ProgressBarOptions = {}
): string {
  const theme = options.theme || getTheme(loadActiveThemeId());
  const barWidth = options.width || 30;
  const clamped = Math.min(100, Math.max(0, Math.round(percent)));

  const fillChar = options.fillChar || theme.glyphs.progressFill;
  const emptyChar = options.emptyChar || theme.glyphs.progressEmpty;

  const filledCount = Math.round((clamped / 100) * barWidth);
  const emptyCount = Math.max(0, barWidth - filledCount);

  const filledStr = theme.colors.primary(fillChar.repeat(filledCount));
  const emptyStr = theme.colors.muted(emptyChar.repeat(emptyCount));

  const percentLabel =
    options.showPercent !== false
      ? theme.colors.highlight(` ${String(clamped).padStart(3, " ")}%`)
      : "";
  const detailLabel = options.label ? ` • ${options.label}` : "";

  return `[${filledStr}${emptyStr}]${percentLabel}${detailLabel}`;
}

/**
 * Render multi-lane parallel task progress bars (e.g. for Hyper Neon or parallel builds).
 */
export function renderMultiLaneProgress(
  tasks: MultiLaneTask[],
  options: ProgressBarOptions = {}
): string[] {
  const theme = options.theme || getTheme(loadActiveThemeId());
  const maxTagLen = Math.max(...tasks.map((t) => t.tag.length), 10);
  const barWidth = options.width || 28;

  return tasks.map((task) => {
    const paddedTag = theme.colors.accent(
      `[${task.tag}]`.padEnd(maxTagLen + 2, " ")
    );
    const bar = renderProgressBar(task.percent, {
      ...options,
      theme,
      width: barWidth,
      label: task.statusText,
    });
    return `  ${paddedTag} ${bar}`;
  });
}
