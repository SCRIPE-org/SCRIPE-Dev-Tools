import { existsSync, readFileSync } from "fs";
import { join } from "path";
import { execFileSync } from "child_process";
import { stripJsonComments } from "./file-ops.js";
import { loadConfig } from "../config/scripe-config.js";

export interface EnvironmentInfo {
  aspnetEnv?: string;
  appsettingsFile: string;
  overlayFile?: string;
  envVars: Record<string, string>;
  label: string;
}

/**
 * Maps CLI --env flag or current environment to ASP.NET Core environment settings.
 */
export function resolveEnvironment(envFlag?: string): EnvironmentInfo {
  if (envFlag) {
    const normalized = envFlag.toLowerCase();
    if (normalized === "production" || normalized === "prod") {
      return {
        aspnetEnv: "Production",
        appsettingsFile: "appsettings.json",
        overlayFile: "appsettings.Production.json",
        envVars: { ASPNETCORE_ENVIRONMENT: "Production", DOTNET_ENVIRONMENT: "Production" },
        label: "Production",
      };
    } else if (normalized === "development" || normalized === "dev") {
      return {
        aspnetEnv: "Development",
        appsettingsFile: "appsettings.json",
        overlayFile: "appsettings.Development.json",
        envVars: { ASPNETCORE_ENVIRONMENT: "Development", DOTNET_ENVIRONMENT: "Development" },
        label: "Development",
      };
    } else if (normalized === "local") {
      return {
        aspnetEnv: "Development", // Run standard dev stuff in dotnet, but use local config overrides
        appsettingsFile: "appsettings.json",
        overlayFile: "appsettings.local.json",
        envVars: { ASPNETCORE_ENVIRONMENT: "Development", DOTNET_ENVIRONMENT: "Development" },
        label: "Local",
      };
    } else if (normalized === "uat") {
      return {
        aspnetEnv: "UAT",
        appsettingsFile: "appsettings.json",
        overlayFile: "appsettings.UAT.json",
        envVars: { ASPNETCORE_ENVIRONMENT: "UAT", DOTNET_ENVIRONMENT: "UAT" },
        label: "UAT",
      };
    } else {
      throw new Error(`Invalid environment: "${envFlag}". Allowed values: production, development, local, uat`);
    }
  }

  // Fallback to process.env or Development default
  const currentEnv = process.env.ASPNETCORE_ENVIRONMENT || "Development";
  const normalizedEnv = currentEnv.toLowerCase();
  let overlayFile: string | undefined = undefined;

  if (normalizedEnv === "production") {
    overlayFile = "appsettings.Production.json";
  } else if (normalizedEnv === "development") {
    overlayFile = "appsettings.Development.json";
  } else if (normalizedEnv === "local") {
    overlayFile = "appsettings.local.json";
  } else {
    overlayFile = `appsettings.${currentEnv}.json`;
  }

  return {
    aspnetEnv: currentEnv,
    appsettingsFile: "appsettings.json",
    overlayFile: overlayFile,
    envVars: { ASPNETCORE_ENVIRONMENT: currentEnv, DOTNET_ENVIRONMENT: currentEnv },
    label: `${currentEnv} (default)`,
  };
}

/**
 * Merges target and source objects recursively.
 */
function deepMerge(target: any, source: any): any {
  if (!source) return target;
  if (typeof target !== "object" || target === null || typeof source !== "object" || source === null) {
    return source;
  }

  const output = { ...target };
  for (const key of Object.keys(source)) {
    if (typeof source[key] === "object" && source[key] !== null) {
      if (target[key] === undefined) {
        output[key] = source[key];
      } else {
        output[key] = deepMerge(target[key], source[key]);
      }
    } else {
      output[key] = source[key];
    }
  }
  return output;
}

/**
 * Reads and merges base appsettings.json and the overlay file corresponding to the environment.
 */
export function readMergedConfig(hostDir: string, envFlag?: string, optionalOverlay = false): any {
  const envInfo = resolveEnvironment(envFlag);
  const basePath = join(hostDir, envInfo.appsettingsFile);

  if (!existsSync(basePath)) {
    return {
      Database: {
        Provider: "PostgreSQL",
        ConnectionString: "Host=localhost;Database=scripe;Username=postgres;Password=postgres;"
      }
    };
  }

  let config: any;
  try {
    const baseContent = readFileSync(basePath, "utf-8").replace(/^\uFEFF/, "");
    config = JSON.parse(stripJsonComments(baseContent));
  } catch (err) {
    throw new Error(`Failed to parse base configuration file ${envInfo.appsettingsFile}: ${(err as Error).message}`);
  }

  if (envInfo.overlayFile) {
    const overlayPath = join(hostDir, envInfo.overlayFile);
    if (existsSync(overlayPath)) {
      try {
        const overlayContent = readFileSync(overlayPath, "utf-8").replace(/^\uFEFF/, "");
        const overlayConfig = JSON.parse(stripJsonComments(overlayContent));
        config = deepMerge(config, overlayConfig);
      } catch (err) {
        throw new Error(`Failed to parse overlay configuration file ${envInfo.overlayFile}: ${(err as Error).message}`);
      }
    } else if (!optionalOverlay && envFlag && envInfo.aspnetEnv !== "UAT") {
      // If environment was explicitly requested via flag, but the overlay file is missing, throw an error
      throw new Error(`Requested environment configuration file not found: ${overlayPath}`);
    }
  }

  return config;
}

/**
 * Detects the database provider configured for the resolved environment.
 */
export function detectDatabaseProviderForEnv(hostDir: string, envFlag?: string): string {
  try {
    const config = readMergedConfig(hostDir, envFlag);
    const provider = config.Database?.Provider;
    if (provider && typeof provider === "string") {
      return provider;
    }
  } catch {
    // Fallback to default
  }
  return "SqlServer";
}

/**
 * Automatically restores NuGet packages if project.assets.json is missing in the Host/API project.
 */
export function ensureRestore(): void {
  const config = loadConfig();
  const apiProjectDir = config.paths.backend.hostDir;
  const assetsFile = join(apiProjectDir, "obj", "project.assets.json");
  if (!existsSync(assetsFile)) {
    console.log("\n  [Restore] Missing project assets. Automatically running dotnet restore on the backend solution...");
    try {
      // Argument-array invocation (no shell): the solution path is a config
      // value, not a hardcoded literal, so it can't be interpreted as extra
      // shell commands this way.
      console.log(`    > dotnet restore "${config.paths.backend.solutionFile}"`);
      execFileSync("dotnet", ["restore", config.paths.backend.solutionFile], { cwd: config.paths.backend.root, stdio: "inherit" });
      console.log("  [Restore] NuGet packages restored successfully.\n");
    } catch (err) {
      console.error(`  [Restore] Failed to automatically restore NuGet packages: ${(err as Error).message}\n`);
    }
  }
}
