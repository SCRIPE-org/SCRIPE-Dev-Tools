import { describe, it, expect, vi } from "vitest";
import * as ui from "../src/ui/index.js";
import { runTestsCommand } from "../src/commands/run-tests.js";

describe("CLI Command Parameter Normalization & Diagnostics Logging", () => {
  it("runTestsCommand gracefully handles undefined target defaulting to 'ALL' without throwing TypeError", async () => {
    // Mock executeWithTelemetry to succeed immediately without invoking child processes
    const execSpy = vi.spyOn(ui, "executeWithTelemetry").mockResolvedValue({
      ok: true,
      exitCode: 0,
      durationMs: 50,
      stdout: "",
      stderr: "",
      events: [],
      errors: [],
      warnings: [],
    });

    const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});

    try {
      // Calling with undefined target (as when user runs `scripe test`)
      await expect(runTestsCommand(undefined as any, {})).resolves.not.toThrow();
      expect(execSpy).toHaveBeenCalled();
    } finally {
      execSpy.mockRestore();
      consoleSpy.mockRestore();
    }
  });

  it("createStepTree render outputs formatted tree string", () => {
    const tree = ui.createStepTree("Test Step Tree");
    tree.addStep("Compile TypeScript", "success", "1.2s");
    tree.addStep("Verify Locales", "info", "300ms");
    const output = tree.render();

    expect(output).toContain("Test Step Tree");
    expect(output).toContain("Compile TypeScript");
    expect(output).toContain("Verify Locales");
  });
});
