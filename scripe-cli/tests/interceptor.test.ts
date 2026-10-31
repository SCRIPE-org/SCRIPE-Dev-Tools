import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  parseDotnetBuildLine,
  parseDotnetRunLine,
  parsePackageLine,
  parseDotnetTestLine,
  parseDotnetEfLine,
  parseNextBuildLine,
  stripCompilerNoise,
  filterTelemetryLine,
  getInitialTelemetryStatus,
  formatLiveTelemetryLine,
  type TelemetryEvent,
} from "../src/ui/engine/interceptor.js";
import { setRuntimeTheme, getActiveTheme } from "../src/ui/index.js";
import { stripAnsi } from "../src/ui/engine/terminal.js";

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

    it("parses detailed static page generation counters", () => {
      const line = "Generating static pages (42/150)";
      const event = parseNextBuildLine(line);
      expect(event).not.toBeNull();
      expect(event?.type).toBe("phase");
      expect(event?.label).toBe("Generating static pages (42/150)");
    });

    it("parses route compilation line without checkmark", () => {
      const line = "Compiled /dashboard in 210ms";
      const event = parseNextBuildLine(line);
      expect(event).not.toBeNull();
      expect(event?.type).toBe("route-compiled");
      expect(event?.route).toBe("/dashboard");
      expect(event?.duration).toBe("210ms");
    });

    it("parses route tree summary rows with various markers", () => {
      const line1 = "├ ○ /admin/venues/new";
      const event1 = parseNextBuildLine(line1);
      expect(event1).not.toBeNull();
      expect(event1?.type).toBe("route-compiled");
      expect(event1?.route).toBe("/admin/venues/new");

      const line2 = "│ ƒ /api/health";
      const event2 = parseNextBuildLine(line2);
      expect(event2).not.toBeNull();
      expect(event2?.type).toBe("route-compiled");
      expect(event2?.route).toBe("/api/health");

      const line3 = "┌ ● /checkout";
      const event3 = parseNextBuildLine(line3);
      expect(event3).not.toBeNull();
      expect(event3?.type).toBe("route-compiled");
      expect(event3?.route).toBe("/checkout");
    });

    it("parses Next.js build errors and warnings", () => {
      const errEvent = parseNextBuildLine("Type error: Property 'id' does not exist on type 'User'.");
      expect(errEvent).not.toBeNull();
      expect(errEvent?.type).toBe("error");
      expect(errEvent?.message).toContain("Type error:");

      const warnEvent = parseNextBuildLine("warn - Image with src '/logo.png' was detected as slow.");
      expect(warnEvent).not.toBeNull();
      expect(warnEvent?.type).toBe("warning");
      expect(warnEvent?.message).toContain("slow");
    });
  });

  describe("Live Progress Telemetry Engine & Responsive Ticker", () => {
    it("returns appropriate initial status for each telemetry mode", () => {
      expect(getInitialTelemetryStatus("pnpm-build", "Build Frontend")).toContain("Compiling Next.js modules");
      expect(getInitialTelemetryStatus("dotnet-build", "Build Backend")).toContain("Compiling .NET solution");
      expect(getInitialTelemetryStatus("dotnet-test", "Run Tests")).toContain("Executing test suites");
      expect(getInitialTelemetryStatus("dotnet-ef", "Migrate DB")).toContain("Applying database schema");
      expect(getInitialTelemetryStatus("dotnet-run", "Seed DB")).toContain("Executing runtime pipeline");
      expect(getInitialTelemetryStatus("package-manager", "Restore")).toContain("Resolving dependencies");
      expect(getInitialTelemetryStatus("generic", "Custom Task")).toBe("Custom Task");
    });

    it("formats live telemetry line with progress bar, elapsed timer, and heartbeat pulse", () => {
      const theme = getActiveTheme();
      const line = formatLiveTelemetryLine(
        "[██████████          ]  45%",
        "[00:45 elapsed]",
        "●",
        "Compiling Next.js modules",
        "45s elapsed",
        theme,
        100
      );

      const stripped = stripAnsi(line);
      expect(stripped).toContain("[██████████          ]  45%");
      expect(stripped).toContain("[00:45 elapsed]");
      expect(stripped).toContain("[●]");
      expect(stripped).toContain("Compiling Next.js modules");
      expect(stripped).toContain("45s elapsed");
      expect(stripped.length).toBeLessThanOrEqual(100);
    });

    it("safely adapts to narrower terminal widths without wrapping", () => {
      const theme = getActiveTheme();
      const line80 = formatLiveTelemetryLine(
        "[██████████          ]  45%",
        "[00:45 elapsed]",
        "●",
        "Compiling Next.js modules and optimizing Turbopack packages",
        "45s elapsed",
        theme,
        80
      );

      const stripped80 = stripAnsi(line80);
      expect(stripped80.length).toBeLessThanOrEqual(80);
      expect(stripped80).toContain("[00:45 elapsed]");
      expect(stripped80).toContain("[●]");
      // Status is cleanly truncated with ellipsis and line strictly stays within 80 chars
      expect(stripped80).toContain("...");
    });
  });

  describe("Noise Stripping & Terminal Hygiene", () => {
    it("identifies noise lines to be suppressed", () => {
      expect(stripCompilerNoise("Microsoft (R) Build Engine version 17.10.0")).toBe(true);
      expect(stripCompilerNoise("Copyright (C) Microsoft Corporation. All rights reserved.")).toBe(true);
      expect(stripCompilerNoise("MSBuild version 17.10.0+18e563243 for .NET")).toBe(true);
      expect(stripCompilerNoise("Application is shutting down...")).toBe(true);
      expect(stripCompilerNoise("Content root path: D:\\01_PROJECTS\\SCRIPE")).toBe(true);
      expect(stripCompilerNoise("Hosting environment: Development")).toBe(true);
      expect(stripCompilerNoise("")).toBe(true);
      expect(stripCompilerNoise("   ")).toBe(true);
    });

    it("preserves actionable informative lines", () => {
      expect(stripCompilerNoise("Identity.Domain -> Identity.Domain.dll")).toBe(false);
      expect(stripCompilerNoise("error CS0103: The name 'x' does not exist")).toBe(false);
    });
  });

  describe("Dotnet Run / Database Seeding Telemetry Parsing", () => {
    it("parses starting database seeding phase", () => {
      const line = "[16:42:00 INF] Starting database seeding...";
      const event = parseDotnetRunLine(line);
      expect(event).not.toBeNull();
      expect(event?.type).toBe("phase");
      expect(event?.label).toContain("Initializing database seeding pipeline");
    });

    it("parses active module seeding phase", () => {
      const line = "[16:42:01 INF] Seeding module: Identity...";
      const event = parseDotnetRunLine(line);
      expect(event).not.toBeNull();
      expect(event?.type).toBe("phase");
      expect(event?.label).toContain("Seeding module: Identity");
    });

    it("parses seeded module completion as a project-compiled step", () => {
      const line = "[16:42:02 INF] Seeded Identity successfully";
      const event = parseDotnetRunLine(line);
      expect(event).not.toBeNull();
      expect(event?.type).toBe("project-compiled");
      expect(event?.target).toBe("Identity (Seeded)");
    });

    it("parses database seeding completed phase", () => {
      const line = "Database seeding completed successfully";
      const event = parseDotnetRunLine(line);
      expect(event).not.toBeNull();
      expect(event?.type).toBe("phase");
      expect(event?.label).toContain("completed successfully");
    });

    it("parses EF database drop output", () => {
      const line = "Successfully dropped database 'SCRIPE_DEVELOPMENT'.";
      const event = parseDotnetRunLine(line);
      expect(event).not.toBeNull();
      expect(event?.type).toBe("phase");
      expect(event?.label).toContain("Successfully dropped database");
    });

    it("routes dotnet-run mode in filterTelemetryLine", () => {
      const event = filterTelemetryLine("[16:42:01 INF] Seeding module: Venue", "dotnet-run");
      expect(event).not.toBeNull();
      expect(event?.type).toBe("phase");
      expect(event?.label).toContain("Seeding module: Venue");
    });
  });

  describe("Package Manager Telemetry Parsing", () => {
    it("parses pnpm packages count phase", () => {
      const line = "Packages: +3";
      const event = parsePackageLine(line);
      expect(event).not.toBeNull();
      expect(event?.type).toBe("phase");
      expect(event?.label).toBe("Packages: +3");
    });

    it("parses dotnet add package reference added", () => {
      const line = "info : Reference 'FluentValidation' added to project 'Identity.Application'.";
      const event = parsePackageLine(line);
      expect(event).not.toBeNull();
      expect(event?.type).toBe("project-compiled");
      expect(event?.target).toBe("FluentValidation (Added)");
    });

    it("routes package-manager mode in filterTelemetryLine", () => {
      const event = filterTelemetryLine("Packages: +5", "package-manager");
      expect(event).not.toBeNull();
      expect(event?.type).toBe("phase");
      expect(event?.label).toBe("Packages: +5");
    });
  });

  describe("Actionable Diagnostic Error Extractor", () => {
    it("extracts PostgreSQL table conflict with actionable suggestions", async () => {
      const { extractActionableError } = await import("../src/ui/engine/error-extractor.js");
      const stderr = "Npgsql.PostgresException (0x80004005): 42P07: relation \"organization_core.branches\" already exists\n   at Npgsql.Internal.NpgsqlConnector.ReadMessage()";
      const diag = extractActionableError(stderr, "", { module: "OrganizationCore", provider: "PostgreSql" });

      expect(diag.title).toContain("PostgreSQL Object Conflict");
      expect(diag.title).toContain("OrganizationCore");
      expect(diag.offense).toContain("already exists");
      expect(diag.suggestion).toContain("scripe db status -m OrganizationCore");
      expect(diag.rawSnippet).toContain("Npgsql.PostgresException");
    });

    it("extracts PostgreSQL connection refused with docker fix", async () => {
      const { extractActionableError } = await import("../src/ui/engine/error-extractor.js");
      const stderr = "System.Net.Sockets.SocketException (10061): No connection could be made because the target machine actively refused it 127.0.0.1:5432\nNpgsql.NpgsqlException: Failed to connect to 127.0.0.1:5432";
      const diag = extractActionableError(stderr, "", { module: "Venue" });

      expect(diag.title).toContain("PostgreSQL Connection Refused");
      expect(diag.suggestion).toContain("scripe docker status");
    });

    it("extracts EF Core pending model changes", async () => {
      const { extractActionableError } = await import("../src/ui/engine/error-extractor.js");
      const stdout = "System.InvalidOperationException: The model for context 'PostgreSqlVenueDbContext' has pending model changes.";
      const diag = extractActionableError("", stdout, { module: "Venue" });

      expect(diag.title).toContain("Pending Model Changes");
      expect(diag.suggestion).toContain("scripe db add-migration");
    });

    it("extracts C# compilation error with line number location", async () => {
      const { extractActionableError } = await import("../src/ui/engine/error-extractor.js");
      const stderr = "src/Modules/Hrms/Hrms.Domain/Employee.cs(24,12): error CS0103: The name 'Salary' does not exist in the current context";
      const diag = extractActionableError(stderr, "");

      expect(diag.title).toContain("CS0103");
      expect(diag.location).toBe("src/Modules/Hrms/Hrms.Domain/Employee.cs:24,12");
      expect(diag.offense).toContain("Salary");
    });
  });

  describe("Diagnostic Box Visual Formatter", () => {
    it("renders wrapped diagnostic box without breaking borders", async () => {
      const { buildDiagnosticBoxString } = await import("../src/ui/engine/diagnostic-box.js");
      const box = buildDiagnosticBoxString({
        title: "Test Error",
        location: "D:\\01_PROJECTS\\SCRIPE\\SCRIPE-Backend\\src\\Modules\\Venue\\Infrastructure\\VenueDbContext.cs:42",
        offense: "This is a very long error message describing a PostgreSQL relation conflict that exceeds typical terminal widths and must be wrapped cleanly across multiple lines so borders are maintained.",
        suggestion: "1. Run scripe db status to check applied migrations\n2. Run scripe db update -m Venue --show-errors",
        codeSnippet: "Npgsql.PostgresException: table already exists\n  at VenueDbContext.OnModelCreating()",
      });

      expect(box).toContain("[ERROR] Test Error");
      expect(box).toContain("Location:");
      expect(box).toContain("Offense :");
      expect(box).toContain("Suggested Fix:");
      expect(box).toContain("Diagnostic Trace / Context");
    });
  });

  describe("Warning & Vulnerability Box Visual Formatters", () => {
    it("renders warning box with warning offense and suggested fix", async () => {
      const { buildWarningBoxString } = await import("../src/ui/engine/warning-box.js");
      const box = buildWarningBoxString({
        title: "Nullable Reference Type (CS8618)",
        location: "src/Modules/Identity/User.cs:18",
        warning: "Non-nullable property 'Email' must contain a non-null value when exiting constructor.",
        suggestion: "Initialize property with '= string.Empty;' or mark as nullable 'string?'.",
      });

      expect(box).toContain("[WARNING] Nullable Reference Type (CS8618)");
      expect(box).toContain("Location:");
      expect(box).toContain("Warning :");
      expect(box).toContain("Suggested Cleanliness Fix:");
    });

    it("renders vulnerability shield box with CVE ID and remediation command", async () => {
      const { buildVulnerabilityBoxString } = await import("../src/ui/engine/vulnerability-box.js");
      const box = buildVulnerabilityBoxString({
        package: "qs",
        installedVersion: "6.5.2",
        patchedVersion: ">= 6.5.3",
        severity: "high",
        id: "CVE-2022-24999",
        advisory: "Prototype Pollution vulnerability in qs query string parser.",
        fixCommand: "pnpm update qs",
      });

      expect(box).toContain("VULNERABILITY • HIGH");
      expect(box).toContain("Package :");
      expect(box).toContain("qs");
      expect(box).toContain("Advisory: CVE-2022-24999");
      expect(box).toContain("Patch Command:");
      expect(box).toContain("pnpm update qs");
    });

    it("guarantees strictly uniform line widths and zero border overflow for 120+ character unbroken paths", async () => {
      const { buildWarningBoxString } = await import("../src/ui/engine/warning-box.js");
      const { buildDiagnosticBoxString } = await import("../src/ui/engine/diagnostic-box.js");
      const { stripAnsi } = await import("../src/ui/engine/terminal.js");
      const longPath = "D:\\01_PROJECTS\\SCRIPE\\SCRIPE-Backend\\src\\Modules\\Identity\\Infrastructure\\Persistence\\Seeders\\GuardianTriggerSeeder.cs:410:32";

      const warnBox = buildWarningBoxString({
        title: "CS8618 Non-nullable field must contain a non-null value",
        location: longPath,
        warning: "Field '_roleManager' must contain a non-null value when exiting constructor. Consider declaring the field as nullable.",
        suggestion: "Initialize '_roleManager = default!;' or inject it via constructor.",
      });

      const warnLines = warnBox.split("\n").filter(l => l.trim().length > 0);
      const expectedWarnWidth = stripAnsi(warnLines[0]).length;
      for (const line of warnLines) {
        expect(stripAnsi(line).length).toBe(expectedWarnWidth);
      }

      const diagBox = buildDiagnosticBoxString({
        title: "CS0103 The name does not exist in the current context",
        location: longPath,
        offense: "The name 'GuardianConfigOptionMatrix' does not exist in the current context (CS0103).",
        suggestion: "Ensure using directive 'using Scripe.Module.Identity.Domain.Entities;' is present.",
      });

      const diagLines = diagBox.split("\n").filter(l => l.trim().length > 0);
      const expectedDiagWidth = stripAnsi(diagLines[0]).length;
      for (const line of diagLines) {
        expect(stripAnsi(line).length).toBe(expectedDiagWidth);
      }
    });
  });

  describe("Executive Audit Scorecard Formatter", () => {
    it("renders command scorecard with metrics and health status", async () => {
      const { buildScorecardString } = await import("../src/ui/engine/scorecard.js");
      const card = buildScorecardString({
        command: "scripe db update --all",
        durationMs: 4250,
        status: "success",
        errorsCount: 0,
        warningsCount: 1,
        vulnerabilitiesCount: 0,
        env: "Development",
        provider: "PostgreSql",
      });

      expect(card).toContain("COMMAND EXECUTION AUDIT SCORECARD");
      expect(card).toContain("Command :");
      expect(card).toContain("Duration: 4.25s");
      expect(card).toContain("Telemetry Health Metrics:");
      expect(card).toContain("Zero errors detected");
      expect(card).toContain("1 warning(s) flagged");
      expect(card).toContain("Context : Env: Development • Provider: PostgreSql");
    });
  });

  describe("Diagnostic Flag Resolver & Policy Precedence", () => {
    it("resolves all flags to true by default", async () => {
      const { resolveDiagnosticFlags } = await import("../src/config/scripe-config.js");
      const flags = resolveDiagnosticFlags({});

      expect(flags.showErrors).toBe(true);
      expect(flags.showWarnings).toBe(true);
      expect(flags.showInfo).toBe(true);
      expect(flags.showVulnerabilities).toBe(true);
      expect(flags.showSummary).toBe(true);
      expect(flags.quiet).toBe(false);
    });

    it("respects explicit --no-warnings opt-out", async () => {
      const { resolveDiagnosticFlags } = await import("../src/config/scripe-config.js");
      const flags = resolveDiagnosticFlags({ warnings: false });

      expect(flags.showWarnings).toBe(false);
      expect(flags.showErrors).toBe(true);
      expect(flags.showSummary).toBe(true);
    });

    it("respects explicit quiet mode (-q / --quiet)", async () => {
      const { resolveDiagnosticFlags } = await import("../src/config/scripe-config.js");
      const flags = resolveDiagnosticFlags({ quiet: true });

      expect(flags.quiet).toBe(true);
      expect(flags.showWarnings).toBe(false);
      expect(flags.showInfo).toBe(false);
      expect(flags.showSummary).toBe(false);
      expect(flags.showErrors).toBe(true);
    });
  });
});
