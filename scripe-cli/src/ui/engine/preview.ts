import chalk from "chalk";
import type { CliTheme, ThemeId } from "../types.js";
import { getTheme, listThemes } from "../registry.js";
import { buildHeroBannerString } from "./banner.js";
import { renderProgressBar, renderMultiLaneProgress } from "./progress-bar.js";
import { createStepTree } from "./step-manager.js";
import { buildDiagnosticBoxString } from "./diagnostic-box.js";
import { buildSessionMetricsString, buildCompletionRibbonString } from "./cards.js";
import { horizontalRule, getTerminalWidth } from "./terminal.js";

/**
 * Render a complete live terminal preview mockup for a specific theme.
 */
export function buildThemePreviewString(themeIdentifier: string | number | CliTheme): string {
  const theme: CliTheme =
    typeof themeIdentifier === "object" && "id" in themeIdentifier
      ? themeIdentifier
      : getTheme(themeIdentifier);

  const termW = Math.min(getTerminalWidth(80, 60, 92), 92);
  const out: string[] = [];

  // Theme Header Badge
  const isDefault = theme.id === "tri-material";
  const defBadge = isDefault ? chalk.bgHex("#C6FF00").black.bold(" ★ ACTIVE FLAGSHIP DEFAULT ") : "";
  const dirBadge = chalk.bgHex("#334155").white.bold(` DIRECTION ${theme.directionNumber} OF 20 `);

  out.push("");
  out.push(`${dirBadge} ${defBadge}`);
  out.push(theme.colors.primary(`▶ ${theme.name}`));
  out.push(theme.colors.muted(`  Tagline   : `) + theme.colors.text(theme.tagline));
  out.push(theme.colors.muted(`  Philosophy: `) + theme.colors.text(theme.philosophy));
  out.push("");

  // 1. Hero Banner
  out.push(buildHeroBannerString({ theme, width: termW }));

  // 2. Active Session Context Card
  const metrics: [string, string][] = [
    ["Organization", "SCRIPE Global Enterprise"],
    ["Region", "global-accelerator"],
    ["Environment", "production-ready"],
    ["Security", "5-Layer PBAC Guarded"],
    ["Database Mode", "Multi-DB (SqlServer • Oracle • PostgreSql)"],
    ["Active Theme", `${theme.name} [Dir ${theme.directionNumber}]`],
  ];
  out.push(buildSessionMetricsString("ACTIVE SESSION METRICS", metrics, theme));
  out.push("");

  // 3. Step Tree Pipeline
  const tree = createStepTree("ORCHESTRATION PIPELINE [RELEASE:WAVE-2]", theme);
  tree
    .addStep("Validating Clean Architecture Invariants", "success", "All clean", 140)
    .addStep("Executing Multi-Provider SQL Migrations", "success", "Synced", 290)
    .addStep("Synthesizing React 19 Frontend Sub-Modules", "running", "Compiling...")
    .addStep("Universal Integrity Verification Gate", "pending", "Queued");
  out.push(tree.render());
  out.push("");

  // 4. Progress Bars
  if (
    theme.id === "hyper-neon" ||
    theme.id === "sentry-radar" ||
    theme.id === "carbon-monolith" ||
    theme.id === "solar-plasma" ||
    theme.id === "velodrome-aero"
  ) {
    // Multi-lane progress
    const lanes = [
      { tag: "CORE:BACKEND", percent: 100, statusText: "32/32 Modules OK (0.8s)" },
      { tag: "CORE:FRONTEND", percent: 72, statusText: "Rendering @core/ui components" },
      { tag: "CORE:COACH-APP", percent: 88, statusText: "Flutter Tree Shaking" },
      { tag: "CORE:DATABASE", percent: 100, statusText: "3 Providers Synced" },
    ];
    out.push(`  ${theme.colors.accent("⚡ PARALLEL PIPELINE THROUGHPUT:")}`);
    out.push(...renderMultiLaneProgress(lanes, { theme, width: 26 }));
  } else {
    out.push(`  ${theme.colors.primary(theme.glyphs.bullet)} ${theme.colors.text("Pipeline Progress:")}`);
    out.push(
      `    ${renderProgressBar(72, {
        theme,
        width: 32,
        label: "Rendering @core/ui components",
      })}`
    );
  }
  out.push("");

  // 5. Rust-Grade Diagnostic Box Callout
  out.push(
    buildDiagnosticBoxString(
      {
        title: "Clean Architecture Invariant Warning",
        location: "src/Modules/Billing/Application/Commands/CreateInvoiceCommand.cs:42",
        offense: "Direct DbContext reference detected in Application CQRS handler",
        suggestion:
          "Inject IRepository<Invoice> instead of direct DbContext.\nSee SCRIPE Clean Architecture Constitution section 3.1.",
        url: "https://docs.scripe.org/backend-architecture#result-pattern",
      },
      theme
    )
  );

  // 6. Completion Ribbon
  out.push(
    buildCompletionRibbonString(
      "ALL TASKS COMPLETED IN 1.84s",
      "ZERO WARNINGS • REPO HEALTH 100%",
      theme
    )
  );

  return out.join("\n");
}

/**
 * Print live preview of one or all themes to stdout.
 */
export function renderThemePreview(themeIdentifier?: string | number): void {
  if (themeIdentifier) {
    console.log(buildThemePreviewString(themeIdentifier));
    return;
  }

  // If no identifier provided, preview all 10 themes sequentially!
  const allThemes = listThemes();
  const termW = Math.min(getTerminalWidth(80, 60, 92), 92);
  const sep = chalk.dim(horizontalRule("━", termW));

  console.log();
  console.log(chalk.bold.hex("#C6FF00")("◈ ══════════════════════════════════════════════════════════════════════════ ◈"));
  console.log(chalk.bold.white("       SCRIPE CLI WORLD-CLASS DESIGN SUITE — ALL 10 THEME PREVIEWS"));
  console.log(chalk.bold.hex("#C6FF00")("◈ ══════════════════════════════════════════════════════════════════════════ ◈"));
  console.log();

  for (let i = 0; i < allThemes.length; i++) {
    const t = allThemes[i];
    console.log(buildThemePreviewString(t));
    if (i < allThemes.length - 1) {
      console.log();
      console.log(sep);
      console.log();
    }
  }
}
