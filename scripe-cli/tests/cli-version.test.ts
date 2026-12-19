import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { generateManifest } from "../scripts/export-manifest.js";
import { titaniumCyberTheme } from "../src/ui/themes/titanium-cyber.js";
import { nordicMinimalTheme } from "../src/ui/themes/nordic-minimal.js";
import { CLI_VERSION } from "../src/version.js";

const readJson = (file: string) => JSON.parse(readFileSync(new URL(file, import.meta.url), "utf8"));
const version = readJson("../package.json").version;

describe("CLI version parity", () => {
  it("uses the package version in both lockfile entries", () => {
    const lock = readJson("../package-lock.json");
    expect(lock.version).toBe(version);
    expect(lock.packages[""].version).toBe(version);
    expect(CLI_VERSION).toBe(version);
  });

  it("keeps both manifests aligned with the installed package", () => {
    expect(readJson("../docs/scripe_cli_manifest.json").version).toBe(version);
    expect(generateManifest().version).toBe(version);
  });

  it("shows the package version in both theme banners", () => {
    for (const theme of [titaniumCyberTheme, nordicMinimalTheme]) {
      expect(theme.subtitles.join(" ")).toContain(`v${version}`);
    }
    expect(titaniumCyberTheme.subtitles.join(" ")).toContain("REACT 19 • VITE 8");
  });
});
