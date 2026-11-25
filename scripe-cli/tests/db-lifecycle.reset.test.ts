import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("fs")>();
  return {
    ...actual,
    existsSync: (path: any) => {
      const str = String(path);
      if (str.includes(".Infrastructure") || str.includes("Modules") || str.includes("project.assets.json")) {
        return true;
      }
      return actual.existsSync(path);
    },
    readdirSync: (path: any, options: any) => {
      const str = String(path);
      if (str.endsWith("Modules") || str.endsWith("Modules\\") || str.endsWith("Modules/")) {
        if (options && options.withFileTypes) {
          return [
            { isDirectory: () => true, name: "Venue" },
            { isDirectory: () => true, name: "Identity" }
          ];
        }
        return ["Venue", "Identity"];
      }
      return actual.readdirSync(path, options);
    },
    statSync: (path: any, options: any) => {
      const str = String(path);
      if (str.includes("Modules") || str.includes(".Infrastructure")) {
        return { isDirectory: () => true } as any;
      }
      return actual.statSync(path, options);
    }
  };
});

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

  it("rolls back only the selected module and stops when rollback fails", async () => {
    const execute = vi.spyOn(ui, "executeWithTelemetry")
      .mockResolvedValueOnce(failure(23));

    await dbResetCommand({ module: "Venue", confirm: true, env: "development" });

    expect(execute).toHaveBeenCalledTimes(1);
    const rollbackCall = execute.mock.calls[0][0];
    expect(rollbackCall.args).toEqual(expect.arrayContaining(["ef", "database", "update", "0"]));
    expect(rollbackCall.args).not.toContain("drop");
    expect(process.exitCode).toBe(23);
  });

  it("does not seed or report success when applying migrations fails", async () => {
    const execute = vi.spyOn(ui, "executeWithTelemetry")
      .mockResolvedValueOnce(success)
      .mockResolvedValueOnce(failure(17));

    await dbResetCommand({ module: "Venue", confirm: true, env: "development" });

    expect(execute).toHaveBeenCalledTimes(2);
    expect(execute.mock.calls[0][0].args).toEqual(expect.arrayContaining(["ef", "database", "update", "0"]));
    expect(execute.mock.calls[1][0].args).toEqual(expect.arrayContaining(["ef", "database", "update"]));
    expect(execute.mock.calls.flatMap(([options]) => options.args)).not.toContain("drop");
    expect(process.exitCode).toBe(17);
  });

  it("rolls back and reapplies the module before running its reset seeder", async () => {
    const execute = vi.spyOn(ui, "executeWithTelemetry")
      .mockResolvedValueOnce(success)
      .mockResolvedValueOnce(success)
      .mockResolvedValueOnce(success);

    await dbResetCommand({ module: "Venue", confirm: true, env: "development" });

    expect(execute).toHaveBeenCalledTimes(3);
    expect(execute.mock.calls[0][0].args).toEqual(expect.arrayContaining(["ef", "database", "update", "0"]));
    expect(execute.mock.calls[1][0].args).toEqual(expect.arrayContaining(["ef", "database", "update"]));
    expect(execute.mock.calls[2][0].args).toContain("--seed");
    expect(execute.mock.calls[2][0].args).toContain("--seed-module=Venue");
    expect(execute.mock.calls[2][0].args).not.toContain("--seed-reset");
    expect(execute.mock.calls.flatMap(([options]) => options.args)).not.toContain("drop");
  });

  it("refuses a confirmed production reset without launching a command", async () => {
    const execute = vi.spyOn(ui, "executeWithTelemetry").mockResolvedValue(success);

    await dbResetCommand({ module: "Venue", confirm: true, env: "production" });

    expect(execute).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it("resets every selected module through migrations without dropping the shared database", async () => {
    const execute = vi.spyOn(ui, "executeWithTelemetry").mockResolvedValue(success);

    await dbResetCommand({ all: true, confirm: true, env: "development" });

    const calls = execute.mock.calls.map(([options]) => options.args);
    const rollbacks = calls.filter(args => args.includes("0"));
    const migrations = calls.filter(args =>
      args.includes("database") && args.includes("update") && !args.includes("0"));

    expect(rollbacks.length).toBeGreaterThan(1);
    expect(migrations).toHaveLength(rollbacks.length);
    expect(calls.flat()).not.toContain("drop");
    expect(calls.at(-1)).toContain("--seed");
    expect(calls.at(-1)).not.toContain("--seed-reset");
  });
});
