import { describe, it, expect, vi } from "vitest";
import { validatePortNumber } from "../src/utils/runner.js";
import { Command } from "commander";
import { registerBuildDevCommands } from "../src/registrars/build-dev.js";

describe("Port Option Configuration & Validation Suite", () => {
  describe("validatePortNumber", () => {
    it("accepts valid port strings within 1-65535", () => {
      expect(validatePortNumber("80")).toBe("80");
      expect(validatePortNumber("3000")).toBe("3000");
      expect(validatePortNumber("5000")).toBe("5000");
      expect(validatePortNumber("5050")).toBe("5050");
      expect(validatePortNumber("65535")).toBe("65535");
    });

    it("rejects non-numeric, 0, or out-of-range port strings", () => {
      const exitSpy = vi.spyOn(process, "exit").mockImplementation((() => {
        throw new Error("process.exit called");
      }) as any);
      const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

      try {
        expect(() => validatePortNumber("0")).toThrow("process.exit called");
        expect(() => validatePortNumber("70000")).toThrow("process.exit called");
        expect(() => validatePortNumber("not-a-port")).toThrow("process.exit called");
        expect(() => validatePortNumber("-5")).toThrow("process.exit called");
        expect(() => validatePortNumber("5050a")).toThrow("process.exit called");
      } finally {
        exitSpy.mockRestore();
        consoleSpy.mockRestore();
      }
    });
  });

  describe("registerBuildDevCommands options", () => {
    it("registers -p/--port and --no-browser options on dev backend", () => {
      const program = new Command();
      registerBuildDevCommands(program);

      const devCmd = program.commands.find((c) => c.name() === "dev");
      expect(devCmd).toBeDefined();

      const backendCmd = devCmd?.commands.find((c) => c.name() === "backend");
      expect(backendCmd).toBeDefined();

      const portOpt = backendCmd?.options.find((o) => o.short === "-p" || o.long === "--port");
      expect(portOpt).toBeDefined();
      expect(portOpt?.long).toBe("--port");
      expect(portOpt?.short).toBe("-p");

      const noBrowserOpt = backendCmd?.options.find((o) => o.long === "--no-browser");
      expect(noBrowserOpt).toBeDefined();
    });

    it("registers -p/--port option on dev frontend and dev docs", () => {
      const program = new Command();
      registerBuildDevCommands(program);

      const devCmd = program.commands.find((c) => c.name() === "dev");
      const feCmd = devCmd?.commands.find((c) => c.name() === "frontend");
      const docsCmd = devCmd?.commands.find((c) => c.name() === "docs");

      const fePortOpt = feCmd?.options.find((o) => o.short === "-p" || o.long === "--port");
      expect(fePortOpt).toBeDefined();

      const docsPortOpt = docsCmd?.options.find((o) => o.short === "-p" || o.long === "--port");
      expect(docsPortOpt).toBeDefined();
    });

    it("registers port options on dev all and start commands", () => {
      const program = new Command();
      registerBuildDevCommands(program);

      const devCmd = program.commands.find((c) => c.name() === "dev");
      const allCmd = devCmd?.commands.find((c) => c.name() === "all");
      expect(allCmd?.options.some((o) => o.long === "--backend-port")).toBe(true);
      expect(allCmd?.options.some((o) => o.long === "--docs-port")).toBe(true);
      expect(allCmd?.options.some((o) => o.short === "-p")).toBe(true);

      const startCmd = program.commands.find((c) => c.name() === "start");
      expect(startCmd?.options.some((o) => o.short === "-p")).toBe(true);
      expect(startCmd?.options.some((o) => o.long === "--backend-port")).toBe(true);
    });
  });
});
