import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  configShowCommand,
  configGetCommand,
  configSetCommand,
  configResetCommand,
} from "../src/commands/config.js";
import {
  getConfigValue,
  setConfigValue,
  loadDiagnosticsConfig,
} from "../src/config/scripe-config.js";

describe("Configuration Command Suite (scripe config)", () => {
  let originalWarningsVal: boolean | undefined;

  beforeEach(() => {
    originalWarningsVal = getConfigValue("diagnostics.showWarnings");
  });

  afterEach(() => {
    // Restore whatever value was there previously
    if (originalWarningsVal !== undefined) {
      setConfigValue("diagnostics.showWarnings", originalWarningsVal);
    }
  });

  it("retrieves dot-notated configuration value via configGetCommand", async () => {
    const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});

    await configGetCommand("defaults.targetFramework", { json: true });

    expect(consoleSpy).toHaveBeenCalled();
    const output = consoleSpy.mock.calls.map((c) => c[0]).join("\n");
    expect(output).toContain("defaults.targetFramework");
    expect(output).toContain("net10.0");

    consoleSpy.mockRestore();
  });

  it("persists configuration changes via configSetCommand", async () => {
    const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});

    await configSetCommand("diagnostics.showWarnings", "false");

    const updated = getConfigValue("diagnostics.showWarnings");
    expect(updated).toBe(false);

    const diag = loadDiagnosticsConfig();
    expect(diag.showWarnings).toBe(false);

    // Set it back to true
    await configSetCommand("diagnostics.showWarnings", "true");
    expect(getConfigValue("diagnostics.showWarnings")).toBe(true);

    consoleSpy.mockRestore();
  });

  it("resets diagnostics section to standard baseline via configResetCommand", async () => {
    // First disable a diagnostic setting
    setConfigValue("diagnostics.showWarnings", false);
    expect(getConfigValue("diagnostics.showWarnings")).toBe(false);

    // Now reset diagnostics
    await configResetCommand("diagnostics");

    const diag = loadDiagnosticsConfig();
    expect(diag.showErrors).toBe(true);
    expect(diag.showWarnings).toBe(true);
    expect(diag.showInfo).toBe(true);
    expect(diag.showVulnerabilities).toBe(true);
    expect(diag.showSummary).toBe(true);
  });

  it("renders configuration dashboard via configShowCommand without throwing", async () => {
    const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});

    await configShowCommand({ json: false, resolved: true });

    expect(consoleSpy).toHaveBeenCalled();
    const output = consoleSpy.mock.calls.map((c) => c[0]).join("\n");
    expect(output).toContain("Platform Defaults & Identity");
    expect(output).toContain("Runtime Diagnostics & Audit Policy");
    expect(output).toContain("Resolved Absolute Paths");

    consoleSpy.mockRestore();
  });
});
