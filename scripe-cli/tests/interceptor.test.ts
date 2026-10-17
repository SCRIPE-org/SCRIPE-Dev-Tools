import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  parseDotnetBuildLine,
  parseDotnetTestLine,
  parseDotnetEfLine,
  parseNextBuildLine,
  stripCompilerNoise,
  filterTelemetryLine,
  type TelemetryEvent,
} from "../src/ui/engine/interceptor.js";
import { setRuntimeTheme } from "../src/ui/index.js";

describe("Universal Telemetry Stream Interceptor (UTSI)", () => {
  beforeEach(() => {
    setRuntimeTheme("tri-material");
  });

  afterEach(() => {
    setRuntimeTheme("tri-material");
  });

  describe("Dotnet Build Telemetry Parsing", () => {
    it("parses project compilation start line", () => {
      const line = "  Identity.Domain -> D:\\01_PROJECTS\\SCRIPE\\SCRIPE-Backend\\src\\Modules\\Identity\\Identity.Domain\\bin\\Debug\\net10.0\\Scripe.Module.Identity.Domain.dll";
      const event = parseDotnetBuildLine(line);
      expect(event).not.toBeNull();
      expect(event?.type).toBe("project-compiled");
      expect(event?.target).toBe("Identity.Domain");
    });

    it("parses project restore status", () => {
      const line = "  Determining projects to restore...";
      const event = parseDotnetBuildLine(line);
      expect(event).not.toBeNull();
      expect(event?.type).toBe("phase");
      expect(event?.label).toContain("Restoring");
    });

    it("parses MSBuild error line with file and line number", () => {
      const line = "D:\\01_PROJECTS\\SCRIPE\\src\\User.cs(42,15): error CS0103: The name 'foo' does not exist in the current context";
      const event = parseDotnetBuildLine(line);
      expect(event).not.toBeNull();
      expect(event?.type).toBe("error");
      expect(event?.file).toContain("User.cs");
      expect(event?.lineNumber).toBe(42);
      expect(event?.columnNumber).toBe(15);
      expect(event?.code).toBe("CS0103");
      expect(event?.message).toContain("The name 'foo' does not exist");
    });

    it("parses MSBuild warning line", () => {
      const line = "D:\\01_PROJECTS\\SCRIPE\\src\\Repo.cs(12,8): warning CS8618: Non-nullable property 'Name' must contain a non-null value";
      const event = parseDotnetBuildLine(line);
      expect(event).not.toBeNull();
      expect(event?.type).toBe("warning");
      expect(event?.code).toBe("CS8618");
    });

    it("parses compilation total elapsed time", () => {
      const line = "Time Elapsed 00:00:03.42";
      const event = parseDotnetBuildLine(line);
      expect(event).not.toBeNull();
      expect(event?.type).toBe("summary");
      expect(event?.elapsed).toBe("3.42s");
    });
  });

  describe("Dotnet Test Telemetry Parsing", () => {
    it("parses passed test suite summary line", () => {
      const line = "Passed!  - Failed:     0, Passed:    42, Skipped:     0, Total:    42, Duration: 1 s - Scripe.Module.Identity.Tests.dll (net10.0)";
      const event = parseDotnetTestLine(line);
      expect(event).not.toBeNull();
      expect(event?.type).toBe("test-suite");
      expect(event?.passed).toBe(42);
      expect(event?.failed).toBe(0);
      expect(event?.total).toBe(42);
      expect(event?.suiteName).toContain("Scripe.Module.Identity.Tests");
    });

    it("parses failed test suite line", () => {
      const line = "Failed!  - Failed:     2, Passed:    40, Skipped:     0, Total:    42, Duration: 2 s - Scripe.Module.Venue.Tests.dll (net10.0)";
      const event = parseDotnetTestLine(line);
      expect(event).not.toBeNull();
      expect(event?.type).toBe("test-suite");
      expect(event?.passed).toBe(40);
      expect(event?.failed).toBe(2);
      expect(event?.suiteName).toContain("Scripe.Module.Venue.Tests");
    });
  });

  describe("Dotnet EF Core Migration Telemetry Parsing", () => {
    it("parses migration application start line", () => {
      const line = "Applying migration '20261017_AddVenueBookingConstraints'.";
      const event = parseDotnetEfLine(line);
      expect(event).not.toBeNull();
      expect(event?.type).toBe("migration-applying");
      expect(event?.migrationName).toBe("20261017_AddVenueBookingConstraints");
    });

    it("parses already up-to-date migration line", () => {
      const line = "No migrations were applied. The database is already up to date.";
      const event = parseDotnetEfLine(line);
      expect(event).not.toBeNull();
      expect(event?.type).toBe("already-up-to-date");
    });
  });

  describe("Next.js & Frontend Build Telemetry Parsing", () => {
    it("parses typecheck and linting phase", () => {
      const line = "▲ Next.js 15.1.0\nChecking validity of types ...";
      const event = parseNextBuildLine(line);
      expect(event).not.toBeNull();
      expect(event?.type).toBe("phase");
      expect(event?.label).toContain("Checking validity of types");
    });

    it("parses optimized production build phase", () => {
      const line = "Creating an optimized production build ...";
      const event = parseNextBuildLine(line);
      expect(event).not.toBeNull();
      expect(event?.type).toBe("phase");
      expect(event?.label).toContain("Optimizing production build");
    });

    it("parses route compilation line", () => {
      const line = "✓ Compiled /admin/venues in 420ms (1240 modules)";
      const event = parseNextBuildLine(line);
      expect(event).not.toBeNull();
      expect(event?.type).toBe("route-compiled");
      expect(event?.route).toBe("/admin/venues");
      expect(event?.duration).toBe("420ms");
    });
  });

  describe("Noise Stripping & Terminal Hygiene", () => {
    it("identifies noise lines to be suppressed", () => {
      expect(stripCompilerNoise("Microsoft (R) Build Engine version 17.10.0")).toBe(true);
      expect(stripCompilerNoise("Copyright (C) Microsoft Corporation. All rights reserved.")).toBe(true);
      expect(stripCompilerNoise("MSBuild version 17.10.0+18e563243 for .NET")).toBe(true);
      expect(stripCompilerNoise("")).toBe(true);
      expect(stripCompilerNoise("   ")).toBe(true);
    });

    it("preserves actionable informative lines", () => {
      expect(stripCompilerNoise("Identity.Domain -> Identity.Domain.dll")).toBe(false);
      expect(stripCompilerNoise("error CS0103: The name 'x' does not exist")).toBe(false);
    });
  });
});
