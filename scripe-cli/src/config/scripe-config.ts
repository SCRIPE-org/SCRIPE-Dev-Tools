/**
 * SCRIPE CLI Configuration Loader
 *
 * Reads scripe.config.json from the project root and resolves all paths
 * to absolute paths for the generators.
 */

import { readFileSync, existsSync, readdirSync } from "fs";
import { resolve, join } from "path";

export interface ScripeConfig {
      backend: {
            root: string;
            solutionFile: string;
            modulesDir: string;
            hostDir: string;
            coreDir: string;
      };
      frontend: {
            root: string;
            modulesDir: string;
            appDir: string;
            coreDir: string;
            localesDir: string;
      };
      defaults: {
            targetFramework: string;
            languages: string[];
      };
}

export interface ResolvedConfig extends ScripeConfig {
      /** Absolute path to the SCRIPE root directory */
      rootDir: string;
      /** Resolved absolute paths */
      paths: {
            backend: {
                  root: string;
                  solutionFile: string;
                  modulesDir: string;
                  hostDir: string;
                  programCs: string;
                  moduleRegistrationCs: string;
                  apiCsproj: string;
                  coreDir: string;
            };
            frontend: {
                  root: string;
                  modulesDir: string;
                  appDir: string;
                  coreDir: string;
                  localesDir: string;
            };
            cli: {
                  templatesDir: string;
            };
      };
}

/**
 * Resolve dev tool directory supporting SCRIPE-Dev-Tools structure
 */
export function resolveDevToolDir(rootDir: string, subfolder: string): string {
      const candidates = [
            join(rootDir, "SCRIPE-Dev-Tools", subfolder),
            join(rootDir, subfolder),
      ];
      for (const cand of candidates) {
            if (existsSync(cand)) return cand;
      }
      return join(rootDir, "SCRIPE-Dev-Tools", subfolder);
}

/**
 * Find the project root by walking up from CWD looking for a platform config file.
 * Supports both the original scripe.config.json and any rebranded variant (e.g., sofa.config.json).
 */
export function findProjectRoot(): { rootDir: string; configName: string } {
      let dir = process.cwd();
      const root = resolve("/");

      while (dir !== root) {
            // Check for any *.config.json file that matches the platform pattern
            try {
                  const entries = readdirSync(dir);
                  const configFile = entries.find(
                        (e: string) => e.endsWith(".config.json") && !e.startsWith("tsconfig") && !e.startsWith(".")
                  );
                  if (configFile) {
                        return { rootDir: dir, configName: configFile };
                  }
            } catch {
                  // skip unreadable dirs
            }
            dir = resolve(dir, "..");
      }

      throw new Error(
            "Could not find a platform config file (*.config.json). Run this command from within the project."
      );
}

/**
 * Load and resolve the platform configuration
 */
export function loadConfig(): ResolvedConfig {
      const { rootDir, configName } = findProjectRoot();
      const configPath = join(rootDir, configName);
      const raw = readFileSync(configPath, "utf-8");
      const config: ScripeConfig = JSON.parse(raw);

      const backendRoot = resolve(rootDir, config.backend.root);
      const frontendRoot = resolve(rootDir, config.frontend.root);

      // Find the CLI tools dir dynamically
      let cliDir = resolveDevToolDir(rootDir, "scripe-cli");
      try {
            const devToolsDir = join(rootDir, "SCRIPE-Dev-Tools");
            if (existsSync(devToolsDir)) {
                  const toolEntries = readdirSync(devToolsDir);
                  const cliFolder = toolEntries.find((e: string) => e.endsWith("-cli"));
                  if (cliFolder) cliDir = join(devToolsDir, cliFolder);
            }
      } catch {
            // fallback to default
      }

      return {
            ...config,
            rootDir,
            paths: {
                  backend: {
                        root: backendRoot,
                        solutionFile: (() => {
                              const configured = join(backendRoot, config.backend.solutionFile);
                              if (existsSync(configured)) return configured;
                              const slnxCandidate = configured.replace(/\.sln$/, ".slnx");
                              if (existsSync(slnxCandidate)) return slnxCandidate;
                              const slnCandidate = configured.replace(/\.slnx$/, ".sln");
                              if (existsSync(slnCandidate)) return slnCandidate;
                              return configured;
                        })(),
                        modulesDir: join(backendRoot, config.backend.modulesDir),
                        hostDir: join(backendRoot, config.backend.hostDir),
                        programCs: join(backendRoot, config.backend.hostDir, "Program.cs"),
                        moduleRegistrationCs: join(backendRoot, config.backend.hostDir, "Extensions", "ModuleRegistration.cs"),
                        apiCsproj: join(backendRoot, config.backend.hostDir, "API.csproj"),
                        coreDir: join(backendRoot, config.backend.coreDir),
                  },
                  frontend: {
                        root: frontendRoot,
                        modulesDir: join(frontendRoot, config.frontend.modulesDir),
                        appDir: join(frontendRoot, config.frontend.appDir),
                        coreDir: join(frontendRoot, config.frontend.coreDir),
                        localesDir: join(frontendRoot, config.frontend.localesDir),
                  },
                  cli: {
                        templatesDir: join(cliDir, "templates"),
                  },
            },
      };
}
