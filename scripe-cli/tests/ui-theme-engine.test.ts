import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  listThemes,
  getTheme,
  resolveThemeId,
  isValidTheme,
  DEFAULT_THEME_ID,
  setActiveTheme,
  getActiveTheme,
  setRuntimeTheme,
  buildHeroBannerString,
  renderProgressBar,
  createStepTree,
  buildDiagnosticBoxString,
  buildSessionMetricsString,
  buildCompletionRibbonString,
  buildThemePreviewString,
  stripAnsi,
  centerText,
  centerBlock,
  padRight,
  padLeft,
} from "../src/ui/index.js";
import {
  themeListCommand,
  themeCurrentCommand,
  themeSetCommand,
  themePreviewCommand,
} from "../src/commands/theme.js";
import { log } from "../src/utils/logger.js";
import { header as printHeader, table as printTable, statusLine as printStatusLine } from "../src/utils/printer.js";

describe("SCRIPE UI Theme Engine", () => {
  beforeEach(() => {
    // Reset to default theme before each test
    setRuntimeTheme("tri-material");
  });

  afterEach(() => {
    setRuntimeTheme("tri-material");
  });

  describe("Theme Registry & 20 Directions", () => {
    it("registers all 20 visual design directions", () => {
      const themes = listThemes();
      expect(themes).toHaveLength(20);
      const dirNumbers = themes.map((t) => t.directionNumber);
      expect(dirNumbers).toEqual([
        1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
        11, 12, 13, 14, 15, 16, 17, 18, 19, 20,
      ]);
    });

    it("has Direction 8 ('tri-material') as the default and flagship theme", () => {
      expect(DEFAULT_THEME_ID).toBe("tri-material");
      const defaultTheme = getTheme();
      expect(defaultTheme.id).toBe("tri-material");
      expect(defaultTheme.directionNumber).toBe(8);
      expect(defaultTheme.name).toBe("SCRIPE Tri-Material Relay Monolith");
    });

    it("correctly resolves each direction by number (1 to 20)", () => {
      expect(getTheme(1).id).toBe("titanium-cyber");
      expect(getTheme(2).id).toBe("hyper-neon");
      expect(getTheme(3).id).toBe("sovereign-emerald");
      expect(getTheme(4).id).toBe("nordic-minimal");
      expect(getTheme(5).id).toBe("apollo-gold");
      expect(getTheme(6).id).toBe("relay-hex");
      expect(getTheme(7).id).toBe("auth-nebula");
      expect(getTheme(8).id).toBe("tri-material");
      expect(getTheme(9).id).toBe("operational-zen");
      expect(getTheme(10).id).toBe("sentry-radar");
      expect(getTheme(11).id).toBe("carbon-monolith");
      expect(getTheme(12).id).toBe("tactical-pitch");
      expect(getTheme(13).id).toBe("sovereign-ledger");
      expect(getTheme(14).id).toBe("glacial-aurora");
      expect(getTheme(15).id).toBe("solar-plasma");
      expect(getTheme(16).id).toBe("blueprint-architect");
      expect(getTheme(17).id).toBe("cyber-phosphor");
      expect(getTheme(18).id).toBe("velodrome-aero");
      expect(getTheme(19).id).toBe("ironclad-citadel");
      expect(getTheme(20).id).toBe("championship-laurels");

      expect(resolveThemeId(1)).toBe("titanium-cyber");
      expect(resolveThemeId(2)).toBe("hyper-neon");
      expect(resolveThemeId(3)).toBe("sovereign-emerald");
      expect(resolveThemeId(4)).toBe("nordic-minimal");
      expect(resolveThemeId(5)).toBe("apollo-gold");
      expect(resolveThemeId(6)).toBe("relay-hex");
      expect(resolveThemeId(7)).toBe("auth-nebula");
      expect(resolveThemeId(8)).toBe("tri-material");
      expect(resolveThemeId(9)).toBe("operational-zen");
      expect(resolveThemeId(10)).toBe("sentry-radar");
      expect(resolveThemeId(11)).toBe("carbon-monolith");
      expect(resolveThemeId(12)).toBe("tactical-pitch");
      expect(resolveThemeId(13)).toBe("sovereign-ledger");
      expect(resolveThemeId(14)).toBe("glacial-aurora");
      expect(resolveThemeId(15)).toBe("solar-plasma");
      expect(resolveThemeId(16)).toBe("blueprint-architect");
      expect(resolveThemeId(17)).toBe("cyber-phosphor");
      expect(resolveThemeId(18)).toBe("velodrome-aero");
      expect(resolveThemeId(19)).toBe("ironclad-citadel");
      expect(resolveThemeId(20)).toBe("championship-laurels");
    });

    it("resolves friendly theme aliases", () => {
      expect(resolveThemeId("titanium")).toBe("titanium-cyber");
      expect(resolveThemeId("cyber")).toBe("titanium-cyber");
      expect(resolveThemeId("neon")).toBe("hyper-neon");
      expect(resolveThemeId("synth")).toBe("hyper-neon");
      expect(resolveThemeId("emerald")).toBe("sovereign-emerald");
      expect(resolveThemeId("sovereign")).toBe("sovereign-emerald");
      expect(resolveThemeId("nordic")).toBe("nordic-minimal");
      expect(resolveThemeId("minimal")).toBe("nordic-minimal");
      expect(resolveThemeId("apollo")).toBe("apollo-gold");
      expect(resolveThemeId("gold")).toBe("apollo-gold");
      expect(resolveThemeId("hex")).toBe("relay-hex");
      expect(resolveThemeId("quantum-hex")).toBe("relay-hex");
      expect(resolveThemeId("auth")).toBe("auth-nebula");
      expect(resolveThemeId("nebula")).toBe("auth-nebula");
      expect(resolveThemeId("tri-material")).toBe("tri-material");
      expect(resolveThemeId("relay-monolith")).toBe("tri-material");
      expect(resolveThemeId("default")).toBe("tri-material");
      expect(resolveThemeId("flagship")).toBe("tri-material");
      expect(resolveThemeId("zen")).toBe("operational-zen");
      expect(resolveThemeId("radar")).toBe("sentry-radar");
      expect(resolveThemeId("sentry")).toBe("sentry-radar");
      expect(resolveThemeId("carbon")).toBe("carbon-monolith");
      expect(resolveThemeId("stealth")).toBe("carbon-monolith");
      expect(resolveThemeId("pitch")).toBe("tactical-pitch");
      expect(resolveThemeId("tactical")).toBe("tactical-pitch");
      expect(resolveThemeId("ledger")).toBe("sovereign-ledger");
      expect(resolveThemeId("guilloche")).toBe("sovereign-ledger");
      expect(resolveThemeId("glacial")).toBe("glacial-aurora");
      expect(resolveThemeId("frost")).toBe("glacial-aurora");
      expect(resolveThemeId("plasma")).toBe("solar-plasma");
      expect(resolveThemeId("fusion")).toBe("solar-plasma");
      expect(resolveThemeId("blueprint")).toBe("blueprint-architect");
      expect(resolveThemeId("c4")).toBe("blueprint-architect");
      expect(resolveThemeId("phosphor")).toBe("cyber-phosphor");
      expect(resolveThemeId("vt100")).toBe("cyber-phosphor");
      expect(resolveThemeId("velodrome")).toBe("velodrome-aero");
      expect(resolveThemeId("aero")).toBe("velodrome-aero");
      expect(resolveThemeId("citadel")).toBe("ironclad-citadel");
      expect(resolveThemeId("pbac")).toBe("ironclad-citadel");
      expect(resolveThemeId("championship")).toBe("championship-laurels");
      expect(resolveThemeId("laurels")).toBe("championship-laurels");
    });

    it("validates theme identifiers with isValidTheme()", () => {
      expect(isValidTheme(1)).toBe(true);
      expect(isValidTheme(5)).toBe(true);
      expect(isValidTheme(8)).toBe(true);
      expect(isValidTheme(10)).toBe(true);
      expect(isValidTheme(11)).toBe(true);
      expect(isValidTheme(15)).toBe(true);
      expect(isValidTheme(20)).toBe(true);
      expect(isValidTheme("tri-material")).toBe(true);
      expect(isValidTheme("apollo-gold")).toBe(true);
      expect(isValidTheme("carbon-monolith")).toBe(true);
      expect(isValidTheme("tactical-pitch")).toBe(true);
      expect(isValidTheme("championship-laurels")).toBe(true);
      expect(isValidTheme(99)).toBe(false);
      expect(isValidTheme("nonexistent-theme")).toBe(false);
    });

    it("ensures all 20 themes have complete token, glyph, and box contracts", () => {
      const themes = listThemes();
      for (const t of themes) {
        expect(t.name).toBeTruthy();
        expect(t.tagline).toBeTruthy();
        expect(t.philosophy).toBeTruthy();
        expect(t.asciiLogo.length).toBeGreaterThan(0);
        expect(t.compactLogo.length).toBeGreaterThan(0);
        expect(t.subtitles.length).toBeGreaterThan(0);

        // Glyphs
        expect(t.glyphs.bullet).toBeTruthy();
        expect(t.glyphs.success).toBeTruthy();
        expect(t.glyphs.warning).toBeTruthy();
        expect(t.glyphs.error).toBeTruthy();
        expect(t.glyphs.progressFill).toBeTruthy();
        expect(t.glyphs.progressEmpty).toBeTruthy();
        expect(t.glyphs.treeBranch).toBeTruthy();
        expect(t.glyphs.treeLast).toBeTruthy();

        // Box
        expect(t.box.topLeft).toBeTruthy();
        expect(t.box.topRight).toBeTruthy();
        expect(t.box.bottomLeft).toBeTruthy();
        expect(t.box.bottomRight).toBeTruthy();
        expect(t.box.horizontal).toBeTruthy();
        expect(t.box.vertical).toBeTruthy();

        // Color functions
        expect(typeof t.colors.primary("test")).toBe("string");
        expect(typeof t.colors.accent("test")).toBe("string");
        expect(typeof t.colors.muted("test")).toBe("string");
        expect(typeof t.colors.success("test")).toBe("string");
        expect(typeof t.colors.warning("test")).toBe("string");
        expect(typeof t.colors.error("test")).toBe("string");
        expect(typeof t.colors.border("test")).toBe("string");
      }
    });
  });

  describe("Terminal Centering & Formatting Engine", () => {
    it("stripAnsi removes ANSI escape sequences cleanly", () => {
      const colored = "\x1b[31mRed Alert\x1b[0m";
      expect(stripAnsi(colored)).toBe("Red Alert");
    });

    it("centerText centers short text within target width", () => {
      const centered = centerText("SCRIPE", 20);
      const visible = stripAnsi(centered);
      expect(visible.trim()).toBe("SCRIPE");
      expect(visible.length).toBe(13); // 7 leading spaces + 6 chars
    });

    it("centerBlock centers multi-line ASCII blocks uniformly", () => {
      const block = ["AAA", "BBBBBB", "C"];
      const centered = centerBlock(block, 20);
      expect(centered).toHaveLength(3);
      // max len is 6, left pad is Math.floor((20 - 6)/2) = 7
      expect(centered[0].startsWith("       AAA")).toBe(true);
      expect(centered[1].startsWith("       BBBBBB")).toBe(true);
    });

    it("padRight and padLeft align text correctly", () => {
      expect(padRight("SCRIPE", 10)).toBe("SCRIPE    ");
      expect(padLeft("SCRIPE", 10)).toBe("    SCRIPE");
    });
  });

  describe("Hero Banner Engine", () => {
    it("builds hero banner for Apollo Obsidian & Molten Gold (Direction 5)", () => {
      const banner = buildHeroBannerString({
        theme: getTheme("apollo-gold"),
        width: 80,
      });
      const clean = stripAnsi(banner);
      expect(clean).toContain("S C R I P E   G L O B A L   S O F T W A R E");
      expect(clean).toContain("Enterprise Architecture • Autonomous Dev Engine");
      expect(clean).toContain("◈");
    });

    it("builds hero banner for SCRIPE Tri-Material Relay Monolith (Direction 8)", () => {
      const banner = buildHeroBannerString({
        theme: getTheme("tri-material"),
        width: 80,
      });
      const clean = stripAnsi(banner);
      expect(clean).toContain("S C R I P E   T R I - M A T E R I A L   R E L A Y");
      expect(clean).toContain("Signal Lime • Mineral Silver • Graphite Slate • Sovereign OS");
    });

    it("builds hero banner for all other 8 themes without crashing", () => {
      const otherThemes = [
        "titanium-cyber",
        "hyper-neon",
        "sovereign-emerald",
        "nordic-minimal",
        "relay-hex",
        "auth-nebula",
        "operational-zen",
        "sentry-radar",
      ];
      for (const id of otherThemes) {
        const banner = buildHeroBannerString({ theme: getTheme(id), width: 80 });
        expect(banner.length).toBeGreaterThan(50);
      }
    });

    it("gracefully falls back to compact logo on narrow viewports", () => {
      const compactBanner = buildHeroBannerString({
        theme: getTheme("tri-material"),
        width: 60,
        compact: true,
      });
      expect(compactBanner.length).toBeGreaterThan(0);
    });
  });

  describe("Progress Bar Engine", () => {
    it("renders progress bar with custom percentage and theme fill characters", () => {
      const theme5 = getTheme("apollo-gold");
      const bar5 = renderProgressBar(50, { theme: theme5, width: 20 });
      const clean5 = stripAnsi(bar5);
      expect(clean5).toContain("50%");
      expect(clean5).toContain("◆".repeat(10));
      expect(clean5).toContain("◇".repeat(10));

      const theme1 = getTheme("titanium-cyber");
      const bar1 = renderProgressBar(80, { theme: theme1, width: 20 });
      const clean1 = stripAnsi(bar1);
      expect(clean1).toContain("80%");
      expect(clean1).toContain("■".repeat(16));
      expect(clean1).toContain("░".repeat(4));

      const theme8 = getTheme("tri-material");
      const bar8 = renderProgressBar(60, { theme: theme8, width: 20 });
      const clean8 = stripAnsi(bar8);
      expect(clean8).toContain("60%");
    });
  });

  describe("Step Tree Pipeline Engine", () => {
    it("builds hierarchical step tree with duration timers and status badges", () => {
      const tree = createStepTree("TEST PIPELINE", getTheme("tri-material"));
      tree
        .addStep("Step 1", "success", "Clean", 120)
        .addStep("Step 2", "running", "Processing")
        .addStep("Step 3", "pending", "Queued");

      const rendered = tree.render();
      const clean = stripAnsi(rendered);
      expect(clean).toContain("TEST PIPELINE");
      expect(clean).toContain("Step 01 / 03 : Step 1");
      expect(clean).toContain("[✔ LIVE 120ms]");
      expect(clean).toContain("[▶ RUNNING]");
      expect(clean).toContain("[░ QUEUED]");
    });
  });

  describe("Diagnostic Box Error Engine", () => {
    it("builds Rust-grade diagnostic error card with offense, location and fix", () => {
      const diag = buildDiagnosticBoxString({
        title: "Rule Violation",
        location: "src/Host/API/Program.cs:12",
        offense: "Direct DbContext injection",
        suggestion: "Use repository pattern instead",
        url: "https://docs.scripe.org/rules",
      });
      const clean = stripAnsi(diag);
      expect(clean).toContain("[ERROR] Rule Violation");
      expect(clean).toContain("Location: src/Host/API/Program.cs:12");
      expect(clean).toContain("Offense : Direct DbContext injection");
      expect(clean).toContain("Suggested Fix:");
      expect(clean).toContain("Use repository pattern instead");
      expect(clean).toContain("Docs Reference: https://docs.scripe.org/rules");
    });
  });

  describe("Theme Live Preview Engine", () => {
    it("builds complete live preview mockup string for all 20 directions", () => {
      for (let dir = 1; dir <= 20; dir++) {
        const preview = buildThemePreviewString(dir);
        const clean = stripAnsi(preview);
        expect(clean).toContain(`DIRECTION ${dir} OF 20`);
        expect(clean).toContain("ACTIVE SESSION METRICS");
        expect(clean).toContain("ORCHESTRATION PIPELINE");
        expect(clean).toContain("ALL TASKS COMPLETED");
        // Verify no duplicate percentage label (e.g., "72% • 72%")
        expect(clean).not.toMatch(/(\b\d+%)\s*•\s*\1/);
      }
    });

    it("ensures framed hero banners have perfectly uniform line lengths for boxed themes", () => {
      for (const themeId of ["titanium-cyber", "sovereign-emerald", "tri-material"]) {
        const theme = getTheme(themeId);
        const banner = buildHeroBannerString({ theme, width: 80 });
        const lines = banner.split("\n").filter((l) => l.trim().length > 0);
        const lengths = lines.map((l) => stripAnsi(l).length);
        const expectedW = Math.min(80, 90);
        for (const len of lengths) {
          expect(len).toBe(expectedW);
        }
      }
    });

    it("ensures framed cards have rectangular alignment between borders and body rows across all 20 themes", () => {
      for (let dir = 1; dir <= 20; dir++) {
        const theme = getTheme(dir);
        const card = buildSessionMetricsString("TEST METRICS", [
          ["Key1", "Value1"],
          ["LongKey", "A very long descriptive value that tests wrapping and column balance"],
        ], theme);
        const lines = card.split("\n").filter((l) => l.trim().length > 0);
        const lengths = lines.map((l) => stripAnsi(l).length);
        const firstLen = lengths[0];
        for (const len of lengths) {
          expect(len).toBe(firstLen);
        }
      }
    });
  });

  describe("Theme Persistence & Switching", () => {
    let originalCwd: string;
    let fixtureRoot: string;

    beforeEach(() => {
      originalCwd = process.cwd();
      fixtureRoot = mkdtempSync(join(tmpdir(), "scripe-theme-persistence-"));
      writeFileSync(
        join(fixtureRoot, "scripe.config.json"),
        JSON.stringify({ ui: { theme: "tri-material" } }, null, 2),
      );
      process.chdir(fixtureRoot);
    });

    afterEach(() => {
      process.chdir(originalCwd);
      rmSync(fixtureRoot, { recursive: true, force: true });
    });

    it("switches runtime theme and updates getActiveTheme()", () => {
      const { theme } = setActiveTheme(1);
      expect(theme.id).toBe("titanium-cyber");
      expect(getActiveTheme().id).toBe("titanium-cyber");

      const { theme: theme8 } = setActiveTheme("tri-material");
      expect(theme8.id).toBe("tri-material");
      expect(getActiveTheme().id).toBe("tri-material");

      const { theme: theme20 } = setActiveTheme(20);
      expect(theme20.id).toBe("championship-laurels");
      expect(getActiveTheme().id).toBe("championship-laurels");
    });
  });

  describe("Theme Commands CLI Handlers", () => {
    let originalCwd: string;
    let fixtureRoot: string;

    beforeEach(() => {
      originalCwd = process.cwd();
      fixtureRoot = mkdtempSync(join(tmpdir(), "scripe-theme-cmds-"));
      writeFileSync(
        join(fixtureRoot, "scripe.config.json"),
        JSON.stringify({ ui: { theme: "tri-material" } }, null, 2),
      );
      process.chdir(fixtureRoot);
    });

    afterEach(() => {
      process.chdir(originalCwd);
      rmSync(fixtureRoot, { recursive: true, force: true });
    });

    it("themeListCommand outputs valid JSON when --json is provided", () => {
      const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
      themeListCommand({ json: true });
      expect(logSpy).toHaveBeenCalled();
      const output = logSpy.mock.calls[0][0];
      const parsed = JSON.parse(output);
      expect(Array.isArray(parsed)).toBe(true);
      expect(parsed).toHaveLength(20);
      expect(parsed.find((t: any) => t.id === "tri-material")?.isDefault).toBe(true);
      logSpy.mockRestore();
    });

    it("themeCurrentCommand outputs valid active theme JSON", () => {
      const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
      themeCurrentCommand({ json: true });
      expect(logSpy).toHaveBeenCalled();
      const output = logSpy.mock.calls[0][0];
      const parsed = JSON.parse(output);
      expect(parsed.id).toBe("tri-material");
      expect(parsed.direction).toBe(8);
      expect(parsed.isDefault).toBe(true);
      logSpy.mockRestore();
    });

    it("themeSetCommand sets and reports the activated theme", () => {
      const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
      themeSetCommand("8");
      expect(logSpy).toHaveBeenCalled();
      expect(getActiveTheme().id).toBe("tri-material");
      logSpy.mockRestore();
    });

    it("themePreviewCommand renders single theme or all 10 without throwing", () => {
      const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
      themePreviewCommand("tri-material", {});
      expect(logSpy).toHaveBeenCalled();
      logSpy.mockRestore();
    });
  });

  describe("Logger & Printer Integration with Active Theme", () => {
    it("log methods execute cleanly under active theme", () => {
      const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
      log.header("TEST SECTION");
      log.success("Operation successful");
      log.warn("Caution advised");
      log.error("Something went wrong");
      log.info("Informational notice");
      log.dryRun("Dry-run preview");
      log.progress(65, "Rendering");
      log.summary("Build Summary", [{ label: "Status", value: "OK" }]);
      expect(logSpy).toHaveBeenCalled();
      logSpy.mockRestore();
    });

    it("printer methods execute cleanly under active theme", () => {
      const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
      printHeader("PRINTER TEST");
      printStatusLine(true, "Database", "Ready");
      printTable(["Module", "Status"], [["Identity", "Active"], ["Billing", "Active"]]);
      expect(logSpy).toHaveBeenCalled();
      logSpy.mockRestore();
    });
  });

  describe("Handlebars Custom Helpers Regression Shield", () => {
    it("provides lower and upper helpers for templates such as DbContext.cs.hbs", async () => {
      const { Handlebars } = await import("../src/utils/template-engine.js");
      const lowerTemplate = Handlebars.compile("{{lower name}}");
      expect(lowerTemplate({ name: "WorkOrder" })).toBe("workorder");
      expect(lowerTemplate({ name: "" })).toBe("");
      expect(lowerTemplate({})).toBe("");

      const upperTemplate = Handlebars.compile("{{upper name}}");
      expect(upperTemplate({ name: "scripe" })).toBe("SCRIPE");
    });
  });
});
