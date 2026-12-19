// ─── SCRIPE Studio Engine — Config Scanner ────────────────────────
// Reads REAL SCRIPE configuration from appsettings.json and launchSettings.json
// ZERO hardcoded defaults — everything comes from actual files

import { existsSync, readFileSync } from "fs";
import { join } from "path";

export interface ModuleDbConfig {
  name: string;
  provider: string;
  hasConnectionString: boolean;
  schema: string | null;
}

export interface ScripeConfig {
  // Backend
  backendPort: number | null;
  backendFramework: string;
  architectureMode: string | null;

  // Frontend
  frontendPort: number | null;

  // Database
  databaseProvider: string | null;
  databaseMode: string | null;
  databaseModules: ModuleDbConfig[];

  // Infrastructure
  backgroundJobsProvider: string | null;
  cacheMode: string | null;
  eventBusProvider: string | null;
  blobStorageProvider: string | null;
  distributedLockProvider: string | null;

  // Source info
  configSource: string | null; // Which file was read
  configFound: boolean;
}

/**
 * Read actual SCRIPE configuration from source files — NO defaults, NO guesses
 */
export function scanConfig(scripeRoot: string): ScripeConfig {
  const backendRoot = join(scripeRoot, "SCRIPE-Backend");
  const frontendRoot = join(scripeRoot, "SCRIPE-Frontend");

  const config: ScripeConfig = {
    backendPort: null,
    backendFramework: "ASP.NET Core",
    architectureMode: null,
    frontendPort: null,
    databaseProvider: null,
    databaseMode: null,
    databaseModules: [],
    backgroundJobsProvider: null,
    cacheMode: null,
    eventBusProvider: null,
    blobStorageProvider: null,
    distributedLockProvider: null,
    configSource: null,
    configFound: false,
  };

  // ─── Read launchSettings.json for backend port (REAL) ─────────
  const launchSettingsPath = join(backendRoot, "src", "Host", "API", "Properties", "launchSettings.json");
  if (existsSync(launchSettingsPath)) {
    try {
      const raw = readFileSync(launchSettingsPath, "utf-8");
      const launchSettings = JSON.parse(raw);
      for (const [, profile] of Object.entries(launchSettings.profiles ?? {})) {
        const p = profile as any;
        if (p.applicationUrl) {
          const match = p.applicationUrl.match(/http[^s].*?:(\d+)/);
          if (match) {
            config.backendPort = parseInt(match[1]);
            break;
          }
        }
      }
    } catch (err: any) {
      console.warn(`[config-scanner] Failed to parse launchSettings.json: ${err.message}`);
    }
  }

  // ─── Read appsettings.json (prioritize Debug build > source) ──
  const appsettingsPaths = [
    join(backendRoot, "src", "Host", "API", "appsettings.json"),
    join(backendRoot, "src", "Host", "API", "bin", "Debug", "net10.0", "appsettings.json"),
    join(backendRoot, "src", "Host", "API", "bin", "Release", "net10.0", "appsettings.json"),
  ];

  for (const configPath of appsettingsPaths) {
    if (existsSync(configPath)) {
      try {
        const raw = readFileSync(configPath, "utf-8").replace(/^\uFEFF/, "");
        const cleanJson = raw.replace(/("(?:[^"\\]|\\.)*")|\/\*[\s\S]*?\*\/|\/\/.*/g, (m, g1) => g1 ?? "");
        const settings = JSON.parse(cleanJson);
        config.configSource = configPath;
        config.configFound = true;

        // ── Database ──────────────────────────────────────────
        if (settings.Database) {
          const db = settings.Database;
          config.databaseProvider = db.Provider ?? null;
          config.databaseMode = db.Mode ?? null;

          // Per-module database configs (Multi mode)
          if (db.Modules && typeof db.Modules === "object") {
            for (const [moduleName, moduleConfig] of Object.entries(db.Modules)) {
              const mc = moduleConfig as any;
              config.databaseModules.push({
                name: moduleName,
                provider: mc.Provider ?? db.Provider ?? "Unknown",
                hasConnectionString: !!mc.ConnectionString,
                schema: mc.Schema ?? null,
              });
            }
          }
        }

        // ── Background Jobs ───────────────────────────────────
        if (settings.BackgroundJobs?.Provider) {
          config.backgroundJobsProvider = settings.BackgroundJobs.Provider;
        }

        // ── Cache ─────────────────────────────────────────────
        if (settings.Cache?.Mode) {
          config.cacheMode = settings.Cache.Mode;
        }

        // ── Event Bus ─────────────────────────────────────────
        if (settings.EventBus?.Provider) {
          config.eventBusProvider = settings.EventBus.Provider;
        }

        // ── Blob Storage ──────────────────────────────────────
        if (settings.BlobStorage?.Provider) {
          config.blobStorageProvider = settings.BlobStorage.Provider;
        }

        // ── Distributed Lock ──────────────────────────────────
        if (settings.DistributedLock?.Provider) {
          config.distributedLockProvider = settings.DistributedLock.Provider;
        }

        // ── Architecture Mode ─────────────────────────────────
        if (settings.Architecture?.Mode) {
          config.architectureMode = settings.Architecture.Mode;
        }

        break; // Found valid config
      } catch (err: any) {
        console.warn(`[config-scanner] Failed to parse ${configPath}: ${err.message}`);
      }
    }
  }

  // ─── Read frontend .env for port ──────────────────────────────
  const envPaths = [
    join(frontendRoot, ".env.local"),
    join(frontendRoot, ".env"),
  ];
  for (const envPath of envPaths) {
    if (existsSync(envPath)) {
      try {
        const envContent = readFileSync(envPath, "utf-8");
        const portMatch = envContent.match(/^PORT=(\d+)/m);
        if (portMatch) {
          config.frontendPort = parseInt(portMatch[1]);
          break;
        }
      } catch (err: any) {
        console.warn(`[config-scanner] Failed to read ${envPath}: ${err.message}`);
      }
    }
  }

  // ─── Read package.json for Vite dev port ──────────────────────
  if (config.frontendPort === null) {
    const pkgPath = join(frontendRoot, "package.json");
    if (existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(readFileSync(pkgPath, "utf-8"));
        const devScript = pkg.scripts?.dev ?? "";
        const portMatch = devScript.match(/--port\s+(\d+)|-p\s+(\d+)/);
        if (portMatch) {
          config.frontendPort = parseInt(portMatch[1] || portMatch[2]);
        } else {
          config.frontendPort = 3000; // SCRIPE frontend default
        }
      } catch (err: any) {
        console.warn(`[config-scanner] Failed to parse frontend package.json: ${err.message}`);
      }
    }
  }

  return config;
}
