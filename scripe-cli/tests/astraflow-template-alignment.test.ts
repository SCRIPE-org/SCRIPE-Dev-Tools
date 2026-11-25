import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const cliRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const template = (path: string) =>
  readFileSync(join(cliRoot, "templates", "backend", path), "utf8");

describe("AstraFlow 2.4.7 backend scaffolding", () => {
  it("keeps generated domain events on the dependency-light contracts package", () => {
    const domainProject = template("module/Domain.csproj.hbs");
    expect(domainProject).toContain('<PackageReference Include="AstraFlow.Contracts" />');
    expect(domainProject).not.toMatch(/Version=/);
  });

  it("pins generated application mapping support through private generator assets", () => {
    const applicationProject = template("module/Application.csproj.hbs");
    expect(applicationProject).toContain('<PackageReference Include="AstraFlow.Mediator" />');
    expect(applicationProject).toContain('<PackageReference Include="AstraFlow.Mapper" />');
    expect(applicationProject).toContain('<PackageReference Include="AstraFlow.Mapper.Conventions" />');
    expect(applicationProject).toContain('Include="AstraFlow.Generators"');
    expect(applicationProject).toContain('OutputItemType="Analyzer"');
    expect(applicationProject).toContain('ReferenceOutputAssembly="false"');
    expect(applicationProject).toContain('PrivateAssets="all"');
    expect(applicationProject).not.toMatch(/Version=/);
  });

  it("generates backend tests with AstraFlow assertions and centrally managed packages", () => {
    const testProject = template("module/Tests.csproj.hbs");
    const globalUsings = template("module/TestsGlobalUsings.cs.hbs");
    const handlerTests = template("module/UpdateEntityCommandHandlerTests.cs.hbs");

    expect(testProject).toContain('<PackageReference Include="AstraFlow.Assertions" />');
    expect(testProject).toContain('<PackageReference Include="AstraFlow.Testing" />');
    expect(testProject).not.toContain("AwesomeAssertions");
    expect(testProject).not.toMatch(/Version=/);
    expect(globalUsings).toContain("global using AstraFlow.Assertions;");
    expect(handlerTests).toContain("using AstraFlow.Assertions;");
    expect(handlerTests).not.toContain("AwesomeAssertions");
  });

  it("keeps generated provider packages under backend central package management", () => {
    const infrastructureProject = template("module/Infrastructure.csproj.hbs");
    expect(infrastructureProject).not.toMatch(/Version=/);
  });
});
