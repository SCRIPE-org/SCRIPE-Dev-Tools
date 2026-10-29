/**
 * Mobile Command Registrar
 * Registers: mobile check, new-bloc, new-screen
 */

import type { Command } from "commander";
import { mobileCheckCommand, newBlocCommand, newScreenCommand } from "../commands/mobile.js";

export function registerMobileCommands(program: Command): void {
  const mobile = program.command("mobile").description("Flutter Coach App compilation & analysis");

  mobile
    .command("check")
    .description("Run static analysis (flutter analyze) and unit tests for SCRIPE-Coach-App")
    .option("--analyze-only", "Run only static analysis")
    .option("--tests-only", "Run only unit/widget tests")
    .action(async (opts) => {
      await mobileCheckCommand(opts);
    });

  program
    .command("new-bloc")
    .description("Generate a new BLoC triad in SCRIPE-Coach-App")
    .argument("<feature>", "Target feature domain")
    .argument("<blocName>", "Name of the BLoC")
    .option("--dry-run", "Preview files without writing to disk")
    .action(async (feature: string, blocName: string, opts) => {
      await newBlocCommand(feature, blocName, opts);
    });

  program
    .command("new-screen")
    .description("Generate a Flutter screen and body widget in SCRIPE-Coach-App")
    .argument("<feature>", "Target feature domain (e.g., Tactical, Trials, Attendance)")
    .argument("<screenName>", "Name of the screen (e.g., PitchEditor, SessionDetail)")
    .option("--dry-run", "Preview files without writing to disk")
    .action(async (feature: string, screenName: string, opts) => {
      await newScreenCommand(feature, screenName, opts);
    });
}
