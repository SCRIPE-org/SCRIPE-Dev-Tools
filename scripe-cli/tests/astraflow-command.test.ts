import { describe, it, expect } from "vitest";
import {
  parseToolListVersion,
  parsePinnedAstraFlowVersions,
  buildAstraFlowArgs,
  ASTRAFLOW_PASSTHROUGH,
} from "../src/commands/astraflow.js";

describe("scripe astraflow helpers", () => {
  it("parses the installed AstraFlow.Cli version from dotnet tool list", () => {
    const out = [
      "Package Id      Version      Commands",
      "-------------------------------------",
      "astraflow.cli   2.2.0        astraflow",
      "dotnet-ef       10.0.0       dotnet-ef",
    ].join("\n");
    expect(parseToolListVersion(out)).toBe("2.2.0");
  });

  it("returns null when AstraFlow.Cli is not installed", () => {
    expect(parseToolListVersion("dotnet-ef 10.0.0 dotnet-ef")).toBeNull();
  });

  it("reads pinned AstraFlow versions from Directory.Packages.props", () => {
    const xml = `<Project><ItemGroup>
      <PackageVersion Include="AstraFlow.Cli" Version="2.2.0" />
      <PackageVersion Include="AstraFlow.Mediator" Version="2.2.0" />
      <PackageVersion Include="Other.Package" Version="1.0.0" />
    </ItemGroup></Project>`;
    expect(parsePinnedAstraFlowVersions(xml)).toEqual({
      "AstraFlow.Cli": "2.2.0",
      "AstraFlow.Mediator": "2.2.0",
    });
  });

  it("exposes exactly the six real AstraFlow CLI commands", () => {
    expect([...ASTRAFLOW_PASSTHROUGH]).toEqual(["inspect", "validate", "report", "diff", "graph", "scan"]);
  });

  it("builds inspect args with kind, path, detail and output", () => {
    expect(buildAstraFlowArgs("inspect", ["handlers", "src"], { detail: true, output: "json" })).toEqual([
      "inspect", "handlers", "src", "-o", "json", "--detail",
    ]);
  });

  it("builds graph args with format, direction and cluster", () => {
    expect(buildAstraFlowArgs("graph", ["src"], { format: "mermaid", direction: "LR", cluster: true })).toEqual([
      "graph", "src", "--format", "mermaid", "--direction", "LR", "--cluster",
    ]);
  });

  it("rejects an output format the command does not support", () => {
    expect(() => buildAstraFlowArgs("diff", ["a.json", "b.json"], { output: "sarif" })).toThrow(/does not support/);
    expect(() => buildAstraFlowArgs("graph", ["src"], { output: "json" })).toThrow(/does not support/);
  });

  it("rejects invalid graph options and bad diff arity", () => {
    expect(() => buildAstraFlowArgs("graph", [], { format: "svg" })).toThrow(/mermaid or dot/);
    expect(() => buildAstraFlowArgs("graph", [], { direction: "UP" })).toThrow(/TB or LR/);
    expect(() => buildAstraFlowArgs("diff", ["only-one.json"], {})).toThrow(/exactly two files/);
  });

  it("never splits or interprets shell metacharacters in user input", () => {
    const args = buildAstraFlowArgs("scan", ["a b; rm -rf /"], {});
    expect(args).toEqual(["scan", "a b; rm -rf /"]);
  });
});
