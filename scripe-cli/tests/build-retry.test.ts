import { describe, it, expect, vi, beforeEach } from "vitest";
import { isMsBuildLockError, buildBackendWithRetry } from "../src/commands/build.js";
import type { TelemetryExecutionResult } from "../src/ui/engine/interceptor.js";

describe("CLI Toolchain Build Enhancement: MSB4018 Auto-Retry", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("isMsBuildLockError detection logic", () => {
    it("detects MSB4018 in verbatim MSBuild task failure string", () => {
      const errorText = `D:\\SCRIPE\\src\\Identity.Domain.csproj : error MSB4018: The "GenerateDepsFile" task failed unexpectedly.
System.IO.IOException: The process cannot access the file 'CRM.Domain.deps.json' because it is being used by another process.
   at System.IO.FileSystem.CopyFile(String sourceFullPath, String destFullPath, Boolean overwrite)`;

      expect(isMsBuildLockError(errorText)).toBe(true);
    });

    it("detects file lock message even if MSB4018 code prefix is separated", () => {
      const log = "Build failed: The process cannot access the file 'app.dll' because it is being used by another process.";
      expect(isMsBuildLockError(log)).toBe(true);
    });

    it("detects MSB4018 from structured TelemetryEvents", () => {
      const hasError = isMsBuildLockError({
        events: [
          { type: "phase", label: "Restoring" },
          { type: "error", code: "MSB4018", message: "GenerateDepsFile task failed unexpectedly" },
        ],
      });
      expect(hasError).toBe(true);
    });

    it("detects MSB4018 from DiagnosticOptions array", () => {
      const hasError = isMsBuildLockError({
        errors: [
          {
            title: "Compilation Error (MSB4018)",
            offense: "The process cannot access the file 'test.dll' because it is being used by another process.",
          },
        ],
      });
      expect(hasError).toBe(true);
    });

    it("returns false for clean output", () => {
      expect(isMsBuildLockError("Build succeeded. 0 Warning(s). 0 Error(s).")).toBe(false);
      expect(isMsBuildLockError({ stdout: "Identity.Domain -> Identity.Domain.dll", errors: [] })).toBe(false);
    });

    it("returns false for standard C# compilation errors (e.g. CS0103)", () => {
      const csError = "User.cs(42,15): error CS0103: The name 'foo' does not exist in the current context";
      expect(isMsBuildLockError(csError)).toBe(false);
      expect(isMsBuildLockError({
        errors: [{ title: "Compilation Error (CS0103)", offense: "The name 'foo' does not exist" }],
      })).toBe(false);
    });
  });

  describe("buildBackendWithRetry orchestration", () => {
    const successResult: TelemetryExecutionResult = {
      ok: true,
      exitCode: 0,
      durationMs: 1200,
      stdout: "Build succeeded.",
      stderr: "",
      events: [{ type: "project-compiled", target: "Identity.Domain" }],
      errors: [],
      warnings: [],
    };

    const msb4018FailureResult: TelemetryExecutionResult = {
      ok: false,
      exitCode: 1,
      durationMs: 800,
      stdout: "",
      stderr: "error MSB4018: The process cannot access the file 'CRM.Domain.deps.json' because it is being used by another process.",
      events: [{ type: "error", code: "MSB4018", message: "Task failed unexpectedly" }],
      errors: [{ title: "Build Failure (MSB4018)", offense: "File locked by another process" }],
      warnings: [],
    };

    const standardCompileFailureResult: TelemetryExecutionResult = {
      ok: false,
      exitCode: 1,
      durationMs: 800,
      stdout: "",
      stderr: "User.cs(10,5): error CS0103: The name 'UnknownVar' does not exist",
      events: [{ type: "error", code: "CS0103", message: "UnknownVar does not exist" }],
      errors: [{ title: "Compilation Error (CS0103)", offense: "UnknownVar does not exist" }],
      warnings: [],
    };

    it("completes on first attempt without shutdown when build succeeds", async () => {
      const runner = vi.fn().mockResolvedValue(successResult);
      const shutdown = vi.fn().mockReturnValue(true);

      const result = await buildBackendWithRetry({
        telemetryRunner: runner,
        shutdownServer: shutdown,
        retryDelayMs: 0,
      });

      expect(result.ok).toBe(true);
      expect(result.retried).toBe(false);
      expect(runner).toHaveBeenCalledTimes(1);
      expect(shutdown).not.toHaveBeenCalled();
    });

    it("does not retry on normal compilation errors (e.g. CS0103)", async () => {
      const runner = vi.fn().mockResolvedValue(standardCompileFailureResult);
      const shutdown = vi.fn().mockReturnValue(true);

      const result = await buildBackendWithRetry({
        telemetryRunner: runner,
        shutdownServer: shutdown,
        retryDelayMs: 0,
      });

      expect(result.ok).toBe(false);
      expect(result.retried).toBe(false);
      expect(runner).toHaveBeenCalledTimes(1);
      expect(shutdown).not.toHaveBeenCalled();
    });

    it("detects MSB4018, shuts down build servers, and succeeds on second attempt", async () => {
      const runner = vi.fn()
        .mockResolvedValueOnce(msb4018FailureResult)
        .mockResolvedValueOnce(successResult);
      const shutdown = vi.fn().mockReturnValue(true);
      const onRetry = vi.fn();

      const result = await buildBackendWithRetry({
        telemetryRunner: runner,
        shutdownServer: shutdown,
        onRetry,
        retryDelayMs: 0,
      });

      expect(result.ok).toBe(true);
      expect(result.retried).toBe(true);
      expect(result.retryReason).toContain("MSB4018");
      expect(runner).toHaveBeenCalledTimes(2);
      expect(shutdown).toHaveBeenCalledTimes(1);
      expect(onRetry).toHaveBeenCalledWith(1, expect.stringContaining("MSB4018"));
    });

    it("aborts after 1 retry attempt if second attempt also fails", async () => {
      const runner = vi.fn()
        .mockResolvedValueOnce(msb4018FailureResult)
        .mockResolvedValueOnce(msb4018FailureResult);
      const shutdown = vi.fn().mockReturnValue(true);

      const result = await buildBackendWithRetry({
        telemetryRunner: runner,
        shutdownServer: shutdown,
        maxRetries: 1,
        retryDelayMs: 0,
      });

      expect(result.ok).toBe(false);
      expect(result.retried).toBe(true);
      expect(runner).toHaveBeenCalledTimes(2);
      expect(shutdown).toHaveBeenCalledTimes(1);
    });

    it("correctly propagates command-line options (--release, --no-restore) into dotnet args", async () => {
      const runner = vi.fn().mockResolvedValue(successResult);

      await buildBackendWithRetry({
        release: true,
        restore: false,
        telemetryRunner: runner,
        retryDelayMs: 0,
      });

      expect(runner).toHaveBeenCalledWith(
        expect.objectContaining({
          command: "dotnet",
          args: expect.arrayContaining(["build", "--nologo", "-c", "Release", "--no-restore"]),
        })
      );
    });
  });
});
