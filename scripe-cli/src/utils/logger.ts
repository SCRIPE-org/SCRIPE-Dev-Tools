/**
 * Logger
 *
 * Styled terminal output using Chalk + Ora.
 * Provides consistent formatting for all CLI commands.
 */

import chalk from "chalk";
import ora, { type Ora } from "ora";

export const log = {
      /** Section header */
      header(text: string): void {
            console.log();
            console.log(chalk.bold.cyan(`━━━ ${text} ━━━`));
            console.log();
      },

      /** Success message with green checkmark */
      success(text: string): void {
            console.log(chalk.green("  ✓ ") + text);
      },

      /** Created file */
      created(filePath: string): void {
            console.log(chalk.green("  + ") + chalk.dim(filePath));
      },

      /** Modified existing file */
      modified(filePath: string): void {
            console.log(chalk.yellow("  ↻ ") + chalk.dim(filePath));
      },

      /** Skipped (already exists) */
      skipped(filePath: string): void {
            console.log(chalk.gray("  ○ ") + chalk.dim(`${filePath} (already exists)`));
      },

      /** Warning */
      warn(text: string): void {
            console.log(chalk.yellow("  ⚠ ") + text);
      },

      /** Error */
      error(text: string): void {
            console.log(chalk.red("  ✗ ") + text);
      },

      /** Info */
      info(text: string): void {
            console.log(chalk.blue("  ℹ ") + text);
      },

      /** Dry run indicator */
      dryRun(text: string): void {
            console.log(chalk.magenta("  ◇ ") + chalk.dim(text));
      },

      /** Start a spinner */
      spinner(text: string): Ora {
            return ora({ text, color: "cyan" }).start();
      },

      /** Final summary */
      summary(title: string, items: { label: string; value: string | number }[]): void {
            console.log();
            console.log(chalk.bold.green(`🎉 ${title}`));
            console.log();
            for (const item of items) {
                  console.log(
                        chalk.dim("   ") + chalk.white(item.label + ": ") + chalk.bold.cyan(String(item.value))
                  );
            }
            console.log();
      },

      /** Blank line */
      blank(): void {
            console.log();
      },
};
