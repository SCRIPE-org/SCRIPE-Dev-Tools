import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import {
  findProjectRoot,
  loadConfig,
  loadDiagnosticsConfig,
  getConfigValue,
  setConfigValue,
} from "../src/config/scripe-config.js";

function makePlatformConfig(overrides: Record<string, unknown> = {}) {
  return {
    backend: {
      root: "./SCRIPE-Backend",
      solutionFile: "SCRIPE-Backend.slnx",
      modulesDir: "src/Modules",
      hostDir: "src/Host/API",
      coreDir: "src/Core",
    },
    frontend: {
      root: "./SCRIPE-Frontend",
      modulesDir: "src/modules",
      appDir: "src/routes",
      coreDir: "src/core",
      localesDir: "src/core/locales",
    },
    docs: {
      root: "./SCRIPE-Docs-Portal",
      contentDir: "src/data/content",
      localesDir: "src/locales",
    },
    defaults: {
      targetFramework: "net10.0",
      languages: ["en", "ar"],
    },
    diagnostics: {
      showErrors: true,
      showWarnings: true,
      showInfo: true,
      showVulnerabilities: true,
      showSummary: true,
    },
    ...overrides,
  };
}

describe("Project Root & Platform Config Resolution", () => {
  let originalCwd: string;
  let workspaceRoot: string;

  beforeEach(() => {
    originalCwd = process.cwd();
    workspaceRoot = realpathSync(mkdtempSync(join(tmpdir(), "scripe-root-res-")));
    mkdirSync(join(workspaceRoot, "SCRIPE-Backend", "src", "Host", "API"), { recursive: true });
    mkdirSync(join(workspaceRoot, "SCRIPE-Frontend"), { recursive: true });
    mkdirSync(join(workspaceRoot, "SCRIPE-Dev-Tools", "scripe-cli"), { recursive: true });
  });

  afterEach(() => {
    process.chdir(originalCwd);
    rmSync(workspaceRoot, { recursive: true, force: true });
  });

  it("resolves root scripe.config.json from workspace root and nested subdirectories", () => {
    const rootConfig = join(workspaceRoot, "scripe.config.json");
    writeFileSync(rootConfig, JSON.stringify(makePlatformConfig(), null, 2));

    process.chdir(workspaceRoot);
    expect(findProjectRoot()).toEqual({
      rootDir: workspaceRoot,
      configName: "scripe.config.json",
      configPath: rootConfig,
    });

    process.chdir(join(workspaceRoot, "SCRIPE-Backend", "src", "Host", "API"));
    expect(findProjectRoot()).toEqual({
      rootDir: workspaceRoot,
      configName: "scripe.config.json",
      configPath: rootConfig,
    });

    const loaded = loadConfig();
    expect(loaded.rootDir).toBe(workspaceRoot);
    expect(loaded.configPath).toBe(rootConfig);
    expect(loaded.paths.backend.root).toBe(resolve(workspaceRoot, "SCRIPE-Backend"));
  });

  it("resolves SCRIPE-Dev-Tools/scripe.config.json to monorepo root when root config is absent", () => {
    const devToolsConfig = join(workspaceRoot, "SCRIPE-Dev-Tools", "scripe.config.json");
    writeFileSync(devToolsConfig, JSON.stringify(makePlatformConfig(), null, 2));
    writeFileSync(
      join(workspaceRoot, "SCRIPE-Frontend", "tsr.config.json"),
      JSON.stringify({ target: "react", routesDirectory: "./src/routes" }, null, 2),
    );

    const expected = {
      rootDir: workspaceRoot,
      configName: relative(workspaceRoot, devToolsConfig),
      configPath: devToolsConfig,
    };

    // From workspace root
    process.chdir(workspaceRoot);
    expect(findProjectRoot()).toEqual(expected);
    expect(loadConfig().paths.backend.root).toBe(resolve(workspaceRoot, "SCRIPE-Backend"));
    expect(loadConfig().paths.frontend.root).toBe(resolve(workspaceRoot, "SCRIPE-Frontend"));

    // From deeply nested backend directory
    process.chdir(join(workspaceRoot, "SCRIPE-Backend", "src", "Host", "API"));
    expect(findProjectRoot()).toEqual(expected);

    // From SCRIPE-Frontend containing unrelated tsr.config.json
    process.chdir(join(workspaceRoot, "SCRIPE-Frontend"));
    expect(findProjectRoot()).toEqual(expected);

    // From inside SCRIPE-Dev-Tools/scripe-cli
    process.chdir(join(workspaceRoot, "SCRIPE-Dev-Tools", "scripe-cli"));
    expect(findProjectRoot()).toEqual(expected);
    expect(loadConfig().paths.backend.root).toBe(resolve(workspaceRoot, "SCRIPE-Backend"));
  });

  it("prefers root scripe.config.json over SCRIPE-Dev-Tools/scripe.config.json even from inside Dev-Tools", () => {
    const rootConfig = join(workspaceRoot, "scripe.config.json");
    const devToolsConfig = join(workspaceRoot, "SCRIPE-Dev-Tools", "scripe.config.json");
    writeFileSync(rootConfig, JSON.stringify(makePlatformConfig({ theme: "root-theme" }), null, 2));
    writeFileSync(devToolsConfig, JSON.stringify(makePlatformConfig({ theme: "devtools-theme" }), null, 2));

    process.chdir(join(workspaceRoot, "SCRIPE-Dev-Tools", "scripe-cli"));
    const resolved = findProjectRoot();
    expect(resolved).toEqual({
      rootDir: workspaceRoot,
      configName: "scripe.config.json",
      configPath: rootConfig,
    });
    expect(loadConfig().theme).toBe("root-theme");
  });

  it("recognizes rebranded platform configs while ignoring unrelated *.config.json files", () => {
    const rebrandedConfig = join(workspaceRoot, "sofa.config.json");
    writeFileSync(rebrandedConfig, JSON.stringify(makePlatformConfig(), null, 2));
    writeFileSync(
      join(workspaceRoot, "SCRIPE-Frontend", "tsr.config.json"),
      JSON.stringify({ target: "react", routesDirectory: "./src/routes" }, null, 2),
    );

    process.chdir(join(workspaceRoot, "SCRIPE-Frontend"));
    expect(findProjectRoot()).toEqual({
      rootDir: workspaceRoot,
      configName: "sofa.config.json",
      configPath: rebrandedConfig,
    });
  });

  it("reads and writes diagnostics config in SCRIPE-Dev-Tools/scripe.config.json when root config is absent", () => {
    const devToolsConfig = join(workspaceRoot, "SCRIPE-Dev-Tools", "scripe.config.json");
    writeFileSync(devToolsConfig, JSON.stringify(makePlatformConfig(), null, 2));

    process.chdir(workspaceRoot);
    expect(getConfigValue("defaults.targetFramework")).toBe("net10.0");

    const result = setConfigValue("diagnostics.showWarnings", false);
    expect(result.configPath).toBe(devToolsConfig);
    expect(getConfigValue("diagnostics.showWarnings")).toBe(false);
    expect(loadDiagnosticsConfig().showWarnings).toBe(false);
  });
});
