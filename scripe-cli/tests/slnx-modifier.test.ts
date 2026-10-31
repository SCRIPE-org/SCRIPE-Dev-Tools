import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { writeFileSync, readFileSync, rmSync, mkdirSync, existsSync } from "fs";
import { join } from "path";
import { tmpdir } from "os";
import { addModuleToSln } from "../src/generators/backend/sln-modifier.js";
import { unwireSlnFile } from "../src/commands/remove-module-unwire.js";

const sampleSlnx = `<Solution>
  <Configurations>
    <Platform Name="Any CPU" />
  </Configurations>
  <Folder Name="/src/" />
  <Folder Name="/src/Core/">
    <Project Path="src/Core/Core.Domain/Core.Domain.csproj" />
  </Folder>
  <Folder Name="/src/Modules/" />
  <Folder Name="/src/Modules/Identity/">
    <Project Path="src/Modules/Identity/Identity.Application/Identity.Application.csproj" />
    <Project Path="src/Modules/Identity/Identity.Domain/Identity.Domain.csproj" />
    <Project Path="src/Modules/Identity/Identity.Infrastructure/Identity.Infrastructure.csproj" />
  </Folder>
  <Folder Name="/tests/">
    <Project Path="tests/Identity.Application.Tests/Identity.Application.Tests.csproj" />
  </Folder>
</Solution>
`;

describe("SLNX Solution Modifier and Unwiring", () => {
  let testDir: string;
  let testSlnxPath: string;

  beforeEach(() => {
    testDir = join(tmpdir(), `scripe-slnx-test-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`);
    mkdirSync(testDir, { recursive: true });
    testSlnxPath = join(testDir, "SCRIPE-Backend.slnx");
    writeFileSync(testSlnxPath, sampleSlnx, "utf-8");
  });

  afterEach(() => {
    if (existsSync(testDir)) {
      rmSync(testDir, { recursive: true, force: true });
    }
  });

  it("should add a new module and its test project to .slnx file", () => {
    addModuleToSln(testSlnxPath, "Inventory");

    const content = readFileSync(testSlnxPath, "utf-8");

    // 1. Module folder and 3 projects should be present
    expect(content).toContain('<Folder Name="/src/Modules/Inventory/">');
    expect(content).toContain('<Project Path="src/Modules/Inventory/Inventory.Application/Inventory.Application.csproj" />');
    expect(content).toContain('<Project Path="src/Modules/Inventory/Inventory.Domain/Inventory.Domain.csproj" />');
    expect(content).toContain('<Project Path="src/Modules/Inventory/Inventory.Infrastructure/Inventory.Infrastructure.csproj" />');

    // 2. Test project should be in /tests/ folder
    expect(content).toContain('<Project Path="tests/Inventory.Application.Tests/Inventory.Application.Tests.csproj" />');

    // 3. Module folder must appear before /tests/ folder
    const moduleIdx = content.indexOf('<Folder Name="/src/Modules/Inventory/">');
    const testsIdx = content.indexOf('<Folder Name="/tests/">');
    expect(moduleIdx).toBeLessThan(testsIdx);
  });

  it("should be idempotent when adding the same module twice", () => {
    addModuleToSln(testSlnxPath, "Inventory");
    addModuleToSln(testSlnxPath, "Inventory");

    const content = readFileSync(testSlnxPath, "utf-8");
    const occurrences = content.split('<Folder Name="/src/Modules/Inventory/">').length - 1;
    expect(occurrences).toBe(1);
  });

  it("should cleanly unwire a module from .slnx file", () => {
    addModuleToSln(testSlnxPath, "Billing");
    expect(readFileSync(testSlnxPath, "utf-8")).toContain("Billing");

    unwireSlnFile(testSlnxPath, "Billing");
    const content = readFileSync(testSlnxPath, "utf-8");

    expect(content).not.toContain('<Folder Name="/src/Modules/Billing/">');
    expect(content).not.toContain("Billing.Application");
    expect(content).not.toContain("Billing.Domain");
    expect(content).not.toContain("Billing.Infrastructure");
    expect(content).not.toContain("tests/Billing.Application.Tests");

    // Existing modules should remain intact
    expect(content).toContain('<Folder Name="/src/Modules/Identity/">');
    expect(content).toContain('<Folder Name="/tests/">');
    expect(content).toContain("</Solution>");
  });
});
