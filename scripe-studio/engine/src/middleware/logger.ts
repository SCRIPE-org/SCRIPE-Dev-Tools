// ─── Structured Logger ───────────────────────────────────────────
// Centralized logging with levels, timestamps, and structured context.
// Replaces ad-hoc console.log scattered throughout the engine.

import chalk from "chalk";

export enum LogLevel {
  DEBUG = 0,
  INFO = 1,
  WARN = 2,
  ERROR = 3,
}

const LEVEL_LABELS: Record<LogLevel, string> = {
  [LogLevel.DEBUG]: chalk.gray("DBG"),
  [LogLevel.INFO]: chalk.cyan("INF"),
  [LogLevel.WARN]: chalk.yellow("WRN"),
  [LogLevel.ERROR]: chalk.red("ERR"),
};

let _minLevel = LogLevel.INFO;

/**
 * Set the minimum log level. Messages below this level are suppressed.
 */
export function setLogLevel(level: LogLevel): void {
  _minLevel = level;
}

function formatTimestamp(): string {
  return chalk.gray(new Date().toISOString().slice(11, 23)); // HH:mm:ss.SSS
}

function log(level: LogLevel, category: string, message: string, context?: Record<string, unknown>): void {
  if (level < _minLevel) return;

  const ts = formatTimestamp();
  const lvl = LEVEL_LABELS[level];
  const cat = chalk.magenta(`[${category}]`);
  const ctx = context ? chalk.gray(` ${JSON.stringify(context)}`) : "";

  console.log(`  ${ts} ${lvl} ${cat} ${message}${ctx}`);
}

export const logger = {
  debug: (category: string, message: string, context?: Record<string, unknown>) =>
    log(LogLevel.DEBUG, category, message, context),

  info: (category: string, message: string, context?: Record<string, unknown>) =>
    log(LogLevel.INFO, category, message, context),

  warn: (category: string, message: string, context?: Record<string, unknown>) =>
    log(LogLevel.WARN, category, message, context),

  error: (category: string, message: string, context?: Record<string, unknown>) =>
    log(LogLevel.ERROR, category, message, context),
};
