/**
 * SCRIPE CLI — Theme Management Command
 *
 * Provides subcommands:
 *   scripe theme [select]        — Interactive selector
 *   scripe theme list            — List all 10 visual design directions with palette swatches
 *   scripe theme set <theme>     — Switch and persist active theme (Direction 1-10 or name)
 *   scripe theme preview [theme] — Live terminal mockup preview (banner, progress, steps, cards)
 *   scripe theme current         — Show current active theme
 */

import { Command } from "commander";
import chalk from "chalk";
import { selectPrompt } from "../utils/prompts.js";
import {
  listThemes,
  getActiveTheme,
  setActiveTheme,
  isValidTheme,
  renderThemePreview,
  renderHeroBanner,
  buildSessionMetricsString,
  getTheme,
  resolveThemeId,
} from "../ui/index.js";
import { padRight, horizontalRule, getTerminalWidth } from "../ui/engine/terminal.js";

export function registerThemeCommands(program: Command): void {
  const themeCmd = program
    .command("theme")
    .alias("themes")
    .description("Switch and preview world-class CLI visual themes (20 design directions)");

  // Default action: interactive selector or list
  themeCmd.action(async () => {
    if (process.stdout.isTTY && !process.env.CI) {
      await promptThemeSelection();
    } else {
      themeListCommand({});
    }
  });

  // scripe theme list
  themeCmd
    .command("list")
    .description("List all 20 visual design directions with palette previews and active status")
    .option("--json", "Output as JSON")
    .action((opts) => themeListCommand(opts));

  // scripe theme set <theme>
  themeCmd
    .command("set <theme>")
    .description("Set and persist the active CLI theme (1-20 or theme ID e.g. tri-material)")
    .action((themeArg) => themeSetCommand(themeArg));

  // scripe theme preview [theme]
  themeCmd
    .command("preview [theme]")
    .description("Preview live terminal mockup of a theme (or all 20 if omitted)")
    .option("--all", "Force preview of all 20 themes")
    .action((themeArg, opts) => themePreviewCommand(themeArg, opts));

  // scripe theme current
  themeCmd
    .command("current")
    .description("Display the active theme details and configuration")
    .option("--json", "Output as JSON")
    .action((opts) => themeCurrentCommand(opts));
}

/**
 * Handle: scripe theme list
 */
export function themeListCommand(opts: { json?: boolean }): void {
  const themes = listThemes();
  const current = getActiveTheme();

  if (opts.json) {
    const jsonOutput = themes.map((t) => ({
      direction: t.directionNumber,
      id: t.id,
      name: t.name,
      tagline: t.tagline,
      isActive: t.id === current.id,
      isDefault: t.id === "tri-material",
    }));
    console.log(JSON.stringify(jsonOutput, null, 2));
    return;
  }

  const termW = Math.min(getTerminalWidth(80, 60, 92), 92);

  console.log();
  console.log(
    current.colors.border(
      `◈ ${horizontalRule("━", termW - 4)} ◈`
    )
  );
  console.log(
    chalk.bold.white(
      "   SCRIPE CLI VISUAL DESIGN SUITE — 20 WORLD-CLASS DIRECTIONS"
    )
  );
  console.log(
    current.colors.border(
      `◈ ${horizontalRule("━", termW - 4)} ◈`
    )
  );
  console.log();

  for (const t of themes) {
    const isActive = t.id === current.id;
    const isDefault = t.id === "tri-material";

    const numBadge = chalk.bold(`[${String(t.directionNumber).padStart(2, " ")}]`);
    const statusBadge = isActive
      ? chalk.bgHex("#C6FF00").black.bold(" ◈ ACTIVE ")
      : isDefault
      ? chalk.bgHex("#C6FF00").black.bold(" FLAGSHIP ")
      : chalk.dim(" AVAILABLE ");

    // Swatch preview using actual theme color functions
    const swatch = [
      t.colors.primary("██"),
      t.colors.secondary("██"),
      t.colors.accent("██"),
      t.colors.border("██"),
    ].join("");

    console.log(`  ${numBadge} ${t.colors.primary(padRight(t.name, 38))} ${statusBadge}  ${swatch}`);
    console.log(`      ${chalk.dim("ID:")} ${chalk.white(t.id)}`);
    console.log(`      ${chalk.dim("Tagline:")} ${chalk.italic(t.tagline)}`);
    console.log(`      ${chalk.dim("Preview:")} ${chalk.cyan(`scripe theme preview ${t.directionNumber}`)}`);
    console.log();
  }

  console.log(
    chalk.dim(
      "  To switch theme:  " +
        chalk.white.bold("scripe theme set <1-20 | id>") +
        "  (e.g., " +
        chalk.hex("#C6FF00")("scripe theme set 8") +
        ")"
    )
  );
  console.log(
    chalk.dim(
      "  To preview all :  " +
        chalk.white.bold("scripe theme preview --all")
    )
  );
  console.log();
}

/**
 * Handle: scripe theme set <theme>
 */
export function themeSetCommand(themeArg: string): void {
  if (!isValidTheme(themeArg)) {
    console.log();
    console.log(chalk.red("  ✗ Invalid theme identifier: ") + chalk.bold(themeArg));
    console.log();
    console.log(chalk.dim("  Valid themes:"));
    console.log(chalk.yellow("     1 | titanium-cyber       ") + chalk.dim("— Titanium Cyber-Enterprise"));
    console.log(chalk.yellow("     2 | hyper-neon           ") + chalk.dim("— Hyper-Monolith Neon Synth"));
    console.log(chalk.yellow("     3 | sovereign-emerald    ") + chalk.dim("— Sovereign Glass & Emerald"));
    console.log(chalk.yellow("     4 | nordic-minimal       ") + chalk.dim("— Nordic Minimalist Brutalism"));
    console.log(chalk.yellow("     5 | apollo-gold          ") + chalk.dim("— Apollo Obsidian & Molten Gold"));
    console.log(chalk.hex("#C6FF00")("     6 | relay-hex            ") + chalk.dim("— Quantum Hex & Relay Mesh"));
    console.log(chalk.hex("#8B5CF6")("     7 | auth-nebula          ") + chalk.dim("— Auth Nebula & Celestial Vault"));
    console.log(chalk.hex("#C6FF00")("     8 | tri-material         ") + chalk.bold.hex("#C6FF00")("— SCRIPE Tri-Material Relay Monolith (Flagship Default)"));
    console.log(chalk.hex("#61D49A")("     9 | operational-zen      ") + chalk.dim("— Operational Zen & Enso Harmony"));
    console.log(chalk.hex("#FF6B6B")("    10 | sentry-radar         ") + chalk.dim("— Sentry Radar & Tactical Horizon"));
    console.log(chalk.hex("#C6FF00")("    11 | carbon-monolith      ") + chalk.dim("— Carbon Monolith (Stealth F1)"));
    console.log(chalk.hex("#16A34A")("    12 | tactical-pitch       ") + chalk.dim("— Tactical Pitch & Spatial Radar"));
    console.log(chalk.hex("#D97706")("    13 | sovereign-ledger     ") + chalk.dim("— Sovereign Ledger & Guilloche"));
    console.log(chalk.hex("#38BDF8")("    14 | glacial-aurora       ") + chalk.dim("— Glacial Aurora (Polar Frost)"));
    console.log(chalk.hex("#F97316")("    15 | solar-plasma         ") + chalk.dim("— Thermonuclear Plasma Core"));
    console.log(chalk.hex("#60A5FA")("    16 | blueprint-architect  ") + chalk.dim("— C4 Architectural Blueprint"));
    console.log(chalk.hex("#22C55E")("    17 | cyber-phosphor       ") + chalk.dim("— 1999 VT100 CRT & Digital Rain"));
    console.log(chalk.hex("#00F0FF")("    18 | velodrome-aero       ") + chalk.dim("— Velodrome Kinetic Slipstream"));
    console.log(chalk.hex("#94A3B8")("    19 | ironclad-citadel     ") + chalk.dim("— Cryptographic PBAC Citadel"));
    console.log(chalk.hex("#EAB308")("    20 | championship-laurels ") + chalk.dim("— Championship Laurels & Olympic Gold"));
    console.log();
    process.exitCode = 1;
    return;
  }

  const { theme, savedLocations } = setActiveTheme(themeArg);

  console.log();
  renderHeroBanner({ theme });

  console.log(
    theme.colors.border(
      `◈ ${horizontalRule("━", 76)} ◈`
    )
  );
  console.log(
    `  ${theme.colors.primary(theme.glyphs.diamond)} ${theme.colors.success(`THEME ACTIVATED: ${theme.name}`)}`
  );
  console.log(`    ${theme.colors.muted("Direction:")} ${theme.colors.highlight(`Direction ${theme.directionNumber} of 20`)}`);
  console.log(`    ${theme.colors.muted("Theme ID :")} ${theme.colors.accent(theme.id)}`);
  console.log(`    ${theme.colors.muted("Tagline  :")} ${theme.colors.text(theme.tagline)}`);
  if (savedLocations.length > 0) {
    console.log(`    ${theme.colors.muted("Persisted:")} ${theme.colors.text(savedLocations.join(", "))}`);
  }
  console.log(
    theme.colors.border(
      `◈ ${horizontalRule("━", 76)} ◈`
    )
  );
  console.log();
}

/**
 * Handle: scripe theme preview [theme]
 */
export function themePreviewCommand(
  themeArg: string | undefined,
  opts: { all?: boolean }
): void {
  if (opts.all || !themeArg) {
    renderThemePreview();
  } else {
    if (!isValidTheme(themeArg)) {
      console.log(chalk.red(`\n  ✗ Unknown theme to preview: ${themeArg}\n`));
      process.exitCode = 1;
      return;
    }
    renderThemePreview(themeArg);
  }
}

/**
 * Handle: scripe theme current
 */
export function themeCurrentCommand(opts: { json?: boolean }): void {
  const current = getActiveTheme();

  if (opts.json) {
    console.log(
      JSON.stringify(
        {
          direction: current.directionNumber,
          id: current.id,
          name: current.name,
          tagline: current.tagline,
          philosophy: current.philosophy,
          isDefault: current.id === "tri-material",
        },
        null,
        2
      )
    );
    return;
  }

  console.log();
  console.log(
    `  ${current.colors.primary(current.glyphs.diamond)} ${current.colors.highlight("CURRENT ACTIVE THEME:")} ${current.name}`
  );
  console.log(`    ${current.colors.muted("Direction:")} Direction ${current.directionNumber} of 20`);
  console.log(`    ${current.colors.muted("ID       :")} ${current.id}`);
  console.log(`    ${current.colors.muted("Tagline  :")} ${current.tagline}`);
  console.log(`    ${current.colors.muted("Default  :")} ${current.id === "tri-material" ? "Yes (Flagship Default)" : "No"}`);
  console.log();
}

/**
 * Interactive theme prompt using Inquirer
 */
async function promptThemeSelection(): Promise<void> {
  const current = getActiveTheme();
  const themes = listThemes();

  const choices: { name: string; value: string }[] = themes.map((t) => ({
    name: `${String(t.directionNumber).padStart(2, " ")}. ${t.name}${t.id === current.id ? " (Currently Active)" : t.id === "tri-material" ? " (Flagship Default)" : ""}`,
    value: t.id,
  }));

  choices.push({
    name: "▶ Preview all 20 visual directions in terminal",
    value: "PREVIEW_ALL",
  });

  const selected = await selectPrompt(
    "Select visual design theme for SCRIPE CLI:",
    choices.map((c) => ({ value: c.value, label: c.name })),
    current.id
  );
  if (!selected) return;

  if (selected === "PREVIEW_ALL") {
    renderThemePreview();
  } else {
    themeSetCommand(selected);
  }
}
