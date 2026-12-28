import { describe, it, expect } from "vitest";
import { Command } from "commander";
import {
  parseToolListVersion,
  parsePinnedAstraFlowVersions,
  buildAstraFlowArgs,
  ASTRAFLOW_PASSTHROUGH,
} from "../src/commands/astraflow.js";
import { registerInfraCommands } from "../src/registrars/infrastructure.js";

describe("scripe astraflow helpers", () => {
  it("parses the installed AstraFlow.Cli version from dotnet tool list", () => {
    const out = [
      "Package Id      Version      Commands",
      "-------------------------------------",
      "astraflow.cli   2.6.0        astraflow",
      "dotnet-ef       10.0.0       dotnet-ef",
    ].join("\n");
    expect(parseToolListVersion(out)).toBe("2.6.0");
  });

  it("returns null when AstraFlow.Cli is not installed", () => {
    expect(parseToolListVersion("dotnet-ef 10.0.0 dotnet-ef")).toBeNull();
  });

  it("reads pinned AstraFlow versions from Directory.Packages.props", () => {
    const xml = `<Project><ItemGroup>
      <PackageVersion Include="AstraFlow.Cli" Version="2.6.0" />
      <PackageVersion Include="AstraFlow.Mediator" Version="2.6.0" />
      <PackageVersion Include="Other.Package" Version="1.0.0" />
    </ItemGroup></Project>`;
    expect(parsePinnedAstraFlowVersions(xml)).toEqual({
      "AstraFlow.Cli": "2.6.0",
      "AstraFlow.Mediator": "2.6.0",
    });
  });

  it("ignores retired or unrelated pins and accepts reordered central attributes", () => {
    const xml = `<Project><ItemGroup>
      <PackageVersion Version="2.6.0" Include="AstraFlow.Cli" />
      <PackageVersion Include="AstraFlow" Version="2.6.0" />
      <PackageVersion Include="AstraFlowTools" Version="1.0.0" />
      <!-- <PackageVersion Include="AstraFlow.Cli" Version="2.5.0" /> -->
    </ItemGroup></Project>`;
    expect(parsePinnedAstraFlowVersions(xml)).toEqual({
      "AstraFlow.Cli": "2.6.0",
      AstraFlow: "2.6.0",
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

  it("builds graph args with AstraFlow 2.6.0 options (canvas-json, style, group-by, output-file)", () => {
    expect(
      buildAstraFlowArgs("graph", ["src"], {
        format: "canvas-json",
        style: "pipeline",
        groupBy: "module",
        outputFile: "graph.json",
      }),
    ).toEqual([
      "graph",
      "src",
      "--format",
      "canvas-json",
      "--style",
      "pipeline",
      "--group-by",
      "module",
      "-o",
      "graph.json",
    ]);

    // Test short aliases -f, -o and kebab-case group-by
    expect(
      buildAstraFlowArgs("graph", ["src"], {
        f: "dot",
        style: "events",
        "group-by": "feature",
        o: "out.dot",
      }),
    ).toEqual([
      "graph",
      "src",
      "--format",
      "dot",
      "--style",
      "events",
      "--group-by",
      "feature",
      "-o",
      "out.dot",
    ]);
  });

  it("rejects an output format the command does not support", () => {
    expect(() => buildAstraFlowArgs("diff", ["a.json", "b.json"], { output: "sarif" })).toThrow(/does not support/);
    expect(() => buildAstraFlowArgs("graph", ["src"], { output: "json" })).toThrow(/does not support/);
  });

  it("rejects invalid graph options and bad diff arity", () => {
    expect(() => buildAstraFlowArgs("graph", [], { format: "svg" })).toThrow(/mermaid or dot/);
    expect(() => buildAstraFlowArgs("graph", [], { direction: "UP" })).toThrow(/TB or LR/);
    expect(() => buildAstraFlowArgs("graph", [], { style: "invalid" as any })).toThrow(/relational, pipeline or events/);
    expect(() => buildAstraFlowArgs("graph", [], { groupBy: "invalid" as any })).toThrow(/module or feature/);
    expect(() => buildAstraFlowArgs("diff", ["only-one.json"], {})).toThrow(/exactly two files/);
  });

  it("never splits or interprets shell metacharacters in user input", () => {
    const args = buildAstraFlowArgs("scan", ["a b; rm -rf /"], {});
    expect(args).toEqual(["scan", "a b; rm -rf /"]);
  });

  it("registers graph command options on Commander (-f/--format, --style, --group-by, -o/--output-file)", () => {
    const program = new Command();
    registerInfraCommands(program);

    const astraflowCmd = program.commands.find((c) => c.name() === "astraflow");
    expect(astraflowCmd).toBeDefined();

    const graphCmd = astraflowCmd?.commands.find((c) => c.name() === "graph");
    expect(graphCmd).toBeDefined();

    const formatOpt = graphCmd?.options.find((o) => o.short === "-f" || o.long === "--format");
    expect(formatOpt).toBeDefined();
    expect(formatOpt?.short).toBe("-f");
    expect(formatOpt?.long).toBe("--format");
    expect(formatOpt?.description).toContain("canvas-json");

    const styleOpt = graphCmd?.options.find((o) => o.long === "--style");
    expect(styleOpt).toBeDefined();
    expect(styleOpt?.description).toContain("relational");

    const groupByOpt = graphCmd?.options.find((o) => o.long === "--group-by");
    expect(groupByOpt).toBeDefined();
    expect(groupByOpt?.description).toContain("module");

    const outputFileOpt = graphCmd?.options.find((o) => o.short === "-o" || o.long === "--output-file");
    expect(outputFileOpt).toBeDefined();
    expect(outputFileOpt?.short).toBe("-o");
    expect(outputFileOpt?.long).toBe("--output-file");
  });
});
