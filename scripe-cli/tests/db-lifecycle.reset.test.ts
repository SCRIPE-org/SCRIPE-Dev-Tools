import { afterEach, describe, expect, it, vi } from "vitest";
import * as ui from "../src/ui/index.js";
import { dbResetCommand } from "../src/commands/db-lifecycle.js";

const success = {
  ok: true,
  exitCode: 0,
  durationMs: 1,
  stdout: "",
  stderr: "",
  events: [],
  errors: [],
  warnings: [],
};

const failure = (exitCode: number) => ({
  ...success,
  ok: false,
  exitCode,
});

describe("scripe db reset failure propagation", () => {
  const previousExitCode = process.exitCode;

  afterEach(() => {
    vi.restoreAllMocks();
    process.exitCode = previousExitCode;
  });

  it("does not migrate or seed when dropping the database fails", async () => {
    const execute = vi.spyOn(ui, "executeWithTelemetry")
      .mockResolvedValueOnce(failure(23));

    await dbResetCommand({ module: "Venue", confirm: true, env: "development" });

    expect(execute).toHaveBeenCalledTimes(1);
    expect(process.exitCode).toBe(23);
  });

  it("does not seed or report success when applying migrations fails", async () => {
    const execute = vi.spyOn(ui, "executeWithTelemetry")
      .mockResolvedValueOnce(success)
      .mockResolvedValueOnce(failure(17));

    await dbResetCommand({ module: "Venue", confirm: true, env: "development" });

    expect(execute).toHaveBeenCalledTimes(2);
    expect(process.exitCode).toBe(17);
  });
});
