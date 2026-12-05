import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { generateManifest } from "../scripts/export-manifest.js";

describe("Regression Eval: SCRIPE CLI 5.1.3 Versioning Parity", () => {
  const cliRootDir = resolve(__dirname, "..");
  const packageJsonPath = join(cliRootDir, "package.json");
  const manifestPath = join(cliRootDir, "docs", "scripe_cli_manifest.json");
  const scripeTsPath = join(cliRootDir, "bin", "scripe.ts");
  const cyberThemePath = join(cliRootDir, "src", "ui", "themes", "titanium-cyber.ts");
  const nordicThemePath = join(cliRootDir, "src", "ui", "themes", "nordic-minimal.ts");

  it("declares version 5.1.3 in package.json", () => {
    const pkg = JSON.parse(readFileSync(packageJsonPath, "utf-8"));
    expect(pkg.version).toBe("5.1.3");
  });

  it("declares version 5.1.3 in docs/scripe_cli_manifest.json", () => {
    const manifest = JSON.parse(readFileSync(manifestPath, "utf-8"));
    expect(manifest.version).toBe("5.1.3");
  });

  it("generates live manifest with version 5.1.3", () => {
    const live = generateManifest();
    expect(live.version).toBe("5.1.3");
  });

  it("configures Commander program with version 5.1.3 in bin/scripe.ts", () => {
    const content = readFileSync(scripeTsPath, "utf-8");
    expect(content).toContain('.version("5.1.3")');
    expect(content).toContain("SCRIPE CLI v5.1");
  });

  it("surfaces v5.1 in theme hero banners", () => {
    const cyberContent = readFileSync(cyberThemePath, "utf-8");
    expect(cyberContent).toContain("v5.1.3 • CORE RUNTIME: .NET 10 / NEXT 15 • NODE 22");

    const nordicContent = readFileSync(nordicThemePath, "utf-8");
    expect(nordicContent).toContain("[ SOFTWARE PLATFORM ENGINE • CORE SYSTEM v5.1 ]");
  });
});
