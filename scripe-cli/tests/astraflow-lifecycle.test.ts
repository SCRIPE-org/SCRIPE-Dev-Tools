import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { astraflowInstallCommand, astraflowRawCommand, astraflowUpdateCommand, getAstraFlowStatus } from "../src/commands/astraflow.js";
import { astraflowBaselineCommand, astraflowDoctorCommand } from "../src/commands/astraflow-workflows.js";

const { config, spawn } = vi.hoisted(() => ({ config: { rootDir: "" }, spawn: vi.fn() }));
vi.mock("../src/config/scripe-config.js", () => ({ loadConfig: () => config }));
vi.mock("child_process", () => ({ spawnSync: spawn }));

function pins(backend: string, cli: string) {
  const base = join(config.rootDir, "SCRIPE-Backend");
  const dotConfig = join(config.rootDir, ".config");
  mkdirSync(base, { recursive: true });
  mkdirSync(dotConfig, { recursive: true });
  writeFileSync(join(base, "Directory.Packages.props"), '<Project><ItemGroup>' +
    '<PackageVersion Include="AstraFlow" Version="' + backend + '" />' +
    '<PackageVersion Include="AstraFlow.Cli" Version="' + backend + '" /></ItemGroup></Project>');
  writeFileSync(join(dotConfig, "dotnet-tools.json"), JSON.stringify({
    version: 1, isRoot: true, tools: { "astraflow.cli": { version: cli, commands: ["astraflow"] } },
  }));
}

describe("AstraFlow tool ownership", () => {
  const previousExitCode = process.exitCode;
  beforeEach(() => {
    config.rootDir = mkdtempSync(join(tmpdir(), "scripe-astraflow-"));
    spawn.mockReset().mockReturnValue({ status: 0, stdout: '{"sections":[],"findings":[]}', stderr: "" });
    process.exitCode = 0;
  });
  afterEach(() => {
    process.exitCode = previousExitCode;
    rmSync(config.rootDir, { recursive: true, force: true });
  });

  it("reports and invokes the restored local tool without a global installation", async () => {
    pins("2.6.0", "2.6.0");
    expect(getAstraFlowStatus(config.rootDir)).toMatchObject({ installedVersion: "2.6.0", inSync: true });
    await astraflowRawCommand(["inspect", "path with spaces"], {});
    await astraflowBaselineCommand("current", undefined, { json: true });
    await astraflowDoctorCommand({ json: true });
    const calls = spawn.mock.calls.map(([exe, args]) => [exe, ...args]);
    expect(calls).toContainEqual(["dotnet", "tool", "run", "astraflow", "--", "inspect", "path with spaces"]);
    expect(calls).toContainEqual(["dotnet", "tool", "run", "astraflow", "--", "report", expect.any(String), "-o", "json"]);
    expect(calls).toContainEqual(["dotnet", "tool", "run", "astraflow", "--", "scan", expect.any(String), "-o", "json"]);
    expect(calls.flat()).not.toContain("--global");
  });

  it("restores the reviewed local manifest without editing the global tool", async () => {
    pins("2.6.0", "2.6.0");
    await astraflowUpdateCommand({});
    expect(spawn).toHaveBeenCalledWith("dotnet", [
      "tool", "restore", "--tool-manifest", join(config.rootDir, ".config", "dotnet-tools.json"),
    ], expect.objectContaining({ shell: false }));
  });

  it("never runs a tool for a local dry run or when the project manifest is invalid", async () => {
    pins("2.6.0", "2.6.0");
    await astraflowRawCommand(["inspect"], { dryRun: true });
    await astraflowUpdateCommand({ dryRun: true });
    expect(process.exitCode).toBe(0);
    writeFileSync(join(config.rootDir, ".config", "dotnet-tools.json"), "{");
    await astraflowInstallCommand({ toolVersion: "2.6.0" });
    expect(process.exitCode).toBe(1);
    expect(spawn).not.toHaveBeenCalled();
  });

  it("refuses mismatched pins before either restoring or dispatching", async () => {
    pins("2.5.0", "2.6.0");
    await astraflowUpdateCommand({});
    await astraflowRawCommand(["inspect"], {});
    expect(process.exitCode).toBe(1);
    expect(spawn).not.toHaveBeenCalled();
  });

  it("does not silently fall back to global when a local tool is not restored", async () => {
    pins("2.6.0", "2.6.0");
    spawn.mockReturnValue({ status: 1, stdout: "", stderr: "restore required" });
    expect(getAstraFlowStatus(config.rootDir).installed).toBe(false);
    await astraflowRawCommand(["inspect"], {});
    expect(process.exitCode).toBe(1);
    expect(spawn.mock.calls.every(([exe, args]) => exe === "dotnet" && args[1] === "run")).toBe(true);
  });

  it("rejects missing pins and explicit versions that disagree with a local pin", async () => {
    await astraflowInstallCommand({});
    expect(process.exitCode).toBe(1);
    process.exitCode = 0;
    pins("2.6.0", "2.6.0");
    await astraflowUpdateCommand({ toolVersion: "2.5.0" });
    expect(process.exitCode).toBe(1);
    expect(spawn).not.toHaveBeenCalled();
  });

  it("permits an explicit standalone install but never a downgrade", async () => {
    spawn.mockReturnValue({ status: 0, stdout: "", stderr: "" });
    await astraflowInstallCommand({ toolVersion: "2.6.0" });
    expect(spawn).toHaveBeenCalledWith("dotnet", [
      "tool", "install", "--global", "AstraFlow.Cli", "--version", "2.6.0",
    ], expect.objectContaining({ shell: false }));
    spawn.mockClear().mockReturnValue({ status: 0, stdout: "astraflow.cli 2.10.0 astraflow", stderr: "" });
    await astraflowUpdateCommand({ toolVersion: "2.6.0" });
    expect(process.exitCode).toBe(1);
    expect(spawn.mock.calls.map(([, args]) => args)).toEqual([["tool", "list", "--global"]]);
  });
});
