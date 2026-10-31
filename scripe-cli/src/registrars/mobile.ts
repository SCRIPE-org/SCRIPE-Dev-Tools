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
    .argument("<feature>", "Target feature domain (or BLoC name if single argument)")
    .argument("[blocName]", "Name of the BLoC (inferred from <feature> if omitted)")
    .option("--dry-run", "Preview files without writing to disk")
    .action(async (feature: string, blocName: string | undefined, opts) => {
      const resolvedBloc = blocName || feature;
      const resolvedFeature = blocName ? feature : feature.replace(/(Bloc|Screen|View|Page)$/i, "") || feature;
      await newBlocCommand(resolvedFeature, resolvedBloc, opts);
    });

  program
    .command("new-screen")
    .description("Generate a Flutter screen and body widget in SCRIPE-Coach-App")
    .argument("<feature>", "Target feature domain (e.g., Tactical, Trials, Attendance) or screen name")
    .argument("[screenName]", "Name of the screen (e.g., PitchEditor, SessionDetail; inferred if omitted)")
    .option("--with-bloc", "Also generate a companion BLoC triad for this screen")
    .option("--with-repository", "Also generate a companion repository for this screen")
    .option("--dry-run", "Preview files without writing to disk")
    .action(async (feature: string, screenName: string | undefined, opts) => {
      const resolvedScreen = screenName || feature;
      const resolvedFeature = screenName ? feature : feature.replace(/(Screen|View|Page)$/i, "") || feature;
      await newScreenCommand(resolvedFeature, resolvedScreen, opts);
    });
}
