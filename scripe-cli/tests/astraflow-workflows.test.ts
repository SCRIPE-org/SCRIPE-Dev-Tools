import { describe, it, expect } from "vitest";
import {
  validateBaselineName,
  summarizeReport,
  checkPackageLockstep,
  findHardcodedAstraFlowVersions,
  generatorsMissingPrivateAssets,
  type AstraFlowReport,
} from "../src/commands/astraflow-workflows.js";

const report: AstraFlowReport = {
  command: "report",
  timestamp: "2026-11-09T00:00:00.0000000Z",
  path: "x",
  status: "ok",
  sections: [
    { name: "handlers", items: [{ id: "A.cs:1:request-handler", type: "request-handler", source: "A.cs" }, { id: "B.cs:2:request-handler", type: "request-handler", source: "B.cs" }] },
    { name: "mappings", items: [{ id: "M.cs:3:mapping-rule", type: "mapping-rule", source: "M.cs" }] },
  ],
  findings: [
    { code: "AFCLI0001", severity: "info", subject: "x", message: "m" },
    { code: "AFCLI1001", severity: "error", subject: "x", message: "m" },
    { code: "AFCLI1002", severity: "error", subject: "x", message: "m" },
  ],
};

describe("astraflow workflows", () => {
  it("accepts safe baseline names and rejects unsafe ones", () => {
    expect(validateBaselineName("release-2.3.0")).toBe("release-2.3.0");
    for (const bad of ["", "../evil", "a/b", "a b", "-lead", "x".repeat(65), "a;b"]) {
      expect(() => validateBaselineName(bad)).toThrow(/Invalid baseline name/);
    }
  });

  it("summarizes sections and findings", () => {
    expect(summarizeReport(report)).toEqual({
      sections: { handlers: 2, mappings: 1 },
      total: 3,
      findings: { info: 1, error: 2 },
    });
  });

  it("detects package family drift", () => {
    expect(checkPackageLockstep({ A: "2.3.0", B: "2.3.0" })).toEqual({ ok: true, versions: ["2.3.0"] });
    expect(checkPackageLockstep({ A: "2.3.0", B: "1.13.0" })).toEqual({ ok: false, versions: ["1.13.0", "2.3.0"] });
  });

  it("finds AstraFlow references that pin their own version", () => {
    const csproj = `<Project><ItemGroup>
      <PackageReference Include="AstraFlow.Mediator" Version="1.13.0" />
      <PackageReference Include="AstraFlow.Mapper" />
      <PackageReference Include="Other" Version="1.0.0" />
    </ItemGroup></Project>`;
    expect(findHardcodedAstraFlowVersions(csproj)).toEqual(["AstraFlow.Mediator"]);
  });

  it("flags generators without PrivateAssets=all", () => {
    const bad = `<PackageReference Include="AstraFlow.Generators" OutputItemType="Analyzer" ReferenceOutputAssembly="false" />`;
    const good = `<PackageReference Include="AstraFlow.Generators" OutputItemType="Analyzer" ReferenceOutputAssembly="false" PrivateAssets="all" />`;
    const elementForm = `<PackageReference Include="AstraFlow.Generators"><PrivateAssets>all</PrivateAssets></PackageReference>`;
    expect(generatorsMissingPrivateAssets(bad)).toBe(true);
    expect(generatorsMissingPrivateAssets(good)).toBe(false);
    expect(generatorsMissingPrivateAssets(elementForm)).toBe(false);
    expect(generatorsMissingPrivateAssets(`<PackageReference Include="Other" />`)).toBe(false);
  });
});
