/**
 * SCRIPE CLI Configuration Loader
 *
 * Reads scripe.config.json from the project root and resolves all paths
 * to absolute paths for the generators.
 */

import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from "fs";
import { resolve, join, dirname, basename, relative } from "path";
import { fileURLToPath } from "url";

export type IsolatedChildTarget = "backend" | "frontend" | "docs" | "mobile";

let activeCwdOverride: string | null = null;

/** Set or clear the explicit `--cwd` root-resolution override (validates directory exists). */
export function setActiveCwdOverride(dir: string | null): void {
      if (dir === null) {
            activeCwdOverride = null;
            return;
      }
      const abs = resolve(dir);
      if (!existsSync(abs) || !statSync(abs).isDirectory()) {
            throw new Error(`Invalid --cwd path "${dir}": directory does not exist.`);
      }
      activeCwdOverride = abs;
}

/** Return the active working directory respecting `--cwd` override. */
export function getActiveCwd(): string {
      return resolve(activeCwdOverride || process.cwd());
}

export interface DiagnosticsConfig {
      showErrors?: boolean;
      showWarnings?: boolean;
      showInfo?: boolean;
      showVulnerabilities?: boolean;
      showSummary?: boolean;
}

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
      docs?: {
            root: string;
            contentDir: string;
            localesDir: string;
      };
      mobile?: {
            root: string;
            featuresDir?: string;
            coreDir?: string;
            pubspecFile?: string;
      };
      defaults: {
            targetFramework: string;
            languages: string[];
            provider?: string;
            env?: string;
            diagnostics?: DiagnosticsConfig;
      };
      diagnostics?: DiagnosticsConfig;
      theme?: string;
      ui?: {
            theme?: string;
      };
}

export interface ResolvedConfig extends ScripeConfig {
      /** Absolute path to the SCRIPE root directory (or active isolated child worktree) */
      rootDir: string;
      /** Absolute path to the resolved platform config file */
      configPath: string;
      /** True when invoked inside a standalone child Git worktree without an enclosing scripe.config.json */
      isIsolatedWorktree?: boolean;
      /** Matching child repository kind when `isIsolatedWorktree` is true */
      isolatedTarget?: IsolatedChildTarget;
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
            docs: {
                  root: string;
                  contentDir: string;
                  localesDir: string;
            };
            mobile: {
                  root: string;
                  featuresDir: string;
                  coreDir: string;
                  pubspecFile: string;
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

const PLATFORM_CONFIG_KEYS = ["backend", "frontend", "branding", "defaults", "diagnostics"] as const;

function isPlatformConfigFile(filePath: string, fileName: string): boolean {
      if (!fileName.endsWith(".config.json") || fileName.startsWith("tsconfig") || fileName.startsWith(".")) {
            return false;
      }
      if (fileName === "scripe.config.json") {
            return true;
      }
      try {
            const parsed = JSON.parse(readFileSync(filePath, "utf-8"));
            if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
                  return false;
            }
            if (PLATFORM_CONFIG_KEYS.some((k) => k in parsed)) {
                  return true;
            }
            return Boolean(parsed.ui && typeof parsed.ui === "object" && !Array.isArray(parsed.ui) && "theme" in parsed.ui);
      } catch {
            return false;
      }
}

function findPlatformConfigInDir(dir: string): string | null {
      try {
            const entries = readdirSync(dir);
            if (entries.includes("scripe.config.json")) {
                  return join(dir, "scripe.config.json");
            }
            const configFile = entries.find((entry: string) => isPlatformConfigFile(join(dir, entry), entry));
            return configFile ? join(dir, configFile) : null;
      } catch {
            return null;
      }
}

function findDevToolsConfigInWorkspace(workspaceDir: string): string | null {
      const defaultDevToolsDir = join(workspaceDir, "SCRIPE-Dev-Tools");
      if (existsSync(defaultDevToolsDir)) {
            const hit = findPlatformConfigInDir(defaultDevToolsDir);
            if (hit) return hit;
      }
      try {
            const entries = readdirSync(workspaceDir);
            for (const entry of entries) {
                  if (entry === "SCRIPE-Dev-Tools" || !entry.toLowerCase().endsWith("-dev-tools")) {
                        continue;
                  }
                  const hit = findPlatformConfigInDir(join(workspaceDir, entry));
                  if (hit) return hit;
            }
      } catch {
            // skip unreadable dirs
      }
      return null;
}

function resolveRootForConfigPath(configPath: string): { rootDir: string; configName: string; configPath: string } {
      const absConfigPath = resolve(configPath);
      const configDir = dirname(absConfigPath);
      const folderName = basename(configDir).toLowerCase();

      if (folderName.endsWith("-dev-tools") || folderName === "docs") {
            const parentDir = dirname(configDir);
            if (parentDir !== configDir) {
                  const parentConfig = findPlatformConfigInDir(parentDir);
                  if (parentConfig) {
                        return {
                              rootDir: parentDir,
                              configName: basename(parentConfig),
                              configPath: parentConfig,
                        };
                  }
                  try {
                        const parsed = JSON.parse(readFileSync(absConfigPath, "utf-8"));
                        const roots = [parsed?.backend?.root, parsed?.frontend?.root, parsed?.docs?.root].filter(
                              (r): r is string => typeof r === "string" && r.length > 0
                        );
                        if (
                              roots.length > 0 &&
                              !roots.some((r) => existsSync(resolve(configDir, r))) &&
                              roots.some((r) => existsSync(resolve(parentDir, r)))
                        ) {
                              return {
                                    rootDir: parentDir,
                                    configName: relative(parentDir, absConfigPath),
                                    configPath: absConfigPath,
                              };
                        }
                  } catch {
                        // fall through to default configDir
                  }
            }
      }

      return {
            rootDir: configDir,
            configName: basename(absConfigPath),
            configPath: absConfigPath,
      };
}

function detectIsolatedChildWorktree(
      dir: string
): { target: IsolatedChildTarget; worktreeRoot: string } | null {
      if (
            existsSync(join(dir, "SCRIPE-Backend.slnx")) ||
            existsSync(join(dir, "SCRIPE-Backend.sln")) ||
            existsSync(join(dir, "src", "Host", "API", "API.csproj"))
      ) {
            return { target: "backend", worktreeRoot: dir };
      }
      if (
            existsSync(join(dir, "package.json")) &&
            existsSync(join(dir, "src", "modules")) &&
            (existsSync(join(dir, "vite.config.ts")) ||
                  existsSync(join(dir, "vite.config.js")) ||
                  existsSync(join(dir, "vite.config.mts")))
      ) {
            return { target: "frontend", worktreeRoot: dir };
      }
      if (
            existsSync(join(dir, "package.json")) &&
            existsSync(join(dir, "src", "data")) &&
            (existsSync(join(dir, "next.config.ts")) ||
                  existsSync(join(dir, "next.config.mjs")) ||
                  existsSync(join(dir, "next.config.js")))
      ) {
            return { target: "docs", worktreeRoot: dir };
      }
      if (existsSync(join(dir, "pubspec.yaml")) && existsSync(join(dir, "lib"))) {
            return { target: "mobile", worktreeRoot: dir };
      }
      return null;
}

function findFallbackConfig(): { rootDir: string; configName: string; configPath: string } | null {
      const currentDir = dirname(fileURLToPath(import.meta.url));
      const fallbackCandidates = [
            process.env.SCRIPE_CONFIG_PATH,
            resolve(currentDir, "../../../../../scripe.config.json"),
            resolve(currentDir, "../../../../scripe.config.json"),
            resolve(currentDir, "../../../scripe.config.json"),
            resolve(currentDir, "../../scripe.config.json"),
            resolve(currentDir, "../scripe.config.json"),
            resolve(currentDir, "../docs/scripe.config.json"),
            resolve(currentDir, "../../docs/scripe.config.json"),
            resolve(getActiveCwd(), "docs/scripe.config.json"),
      ].filter(Boolean) as string[];

      for (const candidate of fallbackCandidates) {
            if (existsSync(candidate)) {
                  return resolveRootForConfigPath(candidate);
            }
      }
      return null;
}

export interface ProjectRootResolution {
      rootDir: string;
      configName: string;
      configPath: string;
      isIsolatedWorktree?: boolean;
      isolatedTarget?: IsolatedChildTarget;
      fallbackRootDir?: string;
}

/**
 * Find the project root with precedence:
 * 1. Explicit `cwdOverride` argument or global `--cwd`
 * 2. `process.env.SCRIPE_ROOT`
 * 3. Ancestor `scripe.config.json` (or `SCRIPE-Dev-Tools/*.config.json`)
 * 4. Isolated child Git worktree detection (Backend/Frontend/Docs/Mobile)
 * 5. Portable fallback config (CI / standalone Dev-Tools)
 */
export function findProjectRoot(cwdOverride?: string): ProjectRootResolution {
      const envRoot = process.env.SCRIPE_ROOT?.trim();
      let startDir: string;
      if (cwdOverride) {
            startDir = resolve(cwdOverride);
            if (!existsSync(startDir) || !statSync(startDir).isDirectory()) {
                  throw new Error(`Invalid --cwd path "${cwdOverride}": directory does not exist.`);
            }
      } else if (activeCwdOverride) {
            startDir = activeCwdOverride;
      } else if (envRoot) {
            startDir = resolve(envRoot);
            if (!existsSync(startDir) || !statSync(startDir).isDirectory()) {
                  throw new Error(`Invalid SCRIPE_ROOT "${envRoot}": directory does not exist.`);
            }
      } else {
            startDir = resolve(process.cwd());
      }

      let dir = startDir;
      let isolatedHit: { target: IsolatedChildTarget; worktreeRoot: string } | null = null;

      while (true) {
            const direct = findPlatformConfigInDir(dir);
            if (direct) {
                  return resolveRootForConfigPath(direct);
            }
            const devToolsConfig = findDevToolsConfigInWorkspace(dir);
            if (devToolsConfig) {
                  return {
                        rootDir: dir,
                        configName: relative(dir, devToolsConfig),
                        configPath: devToolsConfig,
                  };
            }
            if (!isolatedHit) {
                  isolatedHit = detectIsolatedChildWorktree(dir);
            }
            const parent = dirname(dir);
            if (parent === dir) break;
            dir = parent;
      }

      const fallback = findFallbackConfig();
      if (isolatedHit && fallback) {
            return {
                  rootDir: isolatedHit.worktreeRoot,
                  configName: fallback.configName,
                  configPath: fallback.configPath,
                  isIsolatedWorktree: true,
                  isolatedTarget: isolatedHit.target,
                  fallbackRootDir: fallback.rootDir,
            };
      }
      if (fallback) {
            return fallback;
      }

      throw new Error(
            "Could not find a platform config file (*.config.json). Run this command from within the project."
      );
}

/**
 * Load and resolve the platform configuration
 */
export function loadConfig(cwdOverride?: string): ResolvedConfig {
      const resolved = findProjectRoot(cwdOverride);
      const { rootDir, configPath, isIsolatedWorktree, isolatedTarget, fallbackRootDir } = resolved;
      const raw = readFileSync(configPath, "utf-8");
      const config: ScripeConfig = JSON.parse(raw);

      const baseRoot = isIsolatedWorktree && fallbackRootDir ? fallbackRootDir : rootDir;
      const backendRoot =
            isIsolatedWorktree && isolatedTarget === "backend"
                  ? rootDir
                  : resolve(baseRoot, config.backend.root);
      const frontendRoot =
            isIsolatedWorktree && isolatedTarget === "frontend"
                  ? rootDir
                  : resolve(baseRoot, config.frontend.root);
      const docsRoot =
            isIsolatedWorktree && isolatedTarget === "docs"
                  ? rootDir
                  : resolve(baseRoot, config.docs?.root || "./SCRIPE-Docs-Portal");
      const mobileRoot =
            isIsolatedWorktree && isolatedTarget === "mobile"
                  ? rootDir
                  : resolve(baseRoot, config.mobile?.root || "./SCRIPE-Coach-App");

      // Find the CLI tools dir dynamically
      let cliDir = resolveDevToolDir(baseRoot, "scripe-cli");
      try {
            const devToolsDir = join(baseRoot, "SCRIPE-Dev-Tools");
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
            configPath,
            ...(isIsolatedWorktree ? { isIsolatedWorktree, isolatedTarget } : {}),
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
                        appDir: join(frontendRoot, config.frontend.appDir === "src/app" ? "src/routes" : config.frontend.appDir),
                        coreDir: join(frontendRoot, config.frontend.coreDir),
                        localesDir: join(frontendRoot, config.frontend.localesDir),
                  },
                  docs: {
                        root: docsRoot,
                        contentDir: join(docsRoot, config.docs?.contentDir || "src/data/content"),
                        localesDir: join(docsRoot, config.docs?.localesDir || "src/locales"),
                  },
                  mobile: {
                        root: mobileRoot,
                        featuresDir: join(mobileRoot, config.mobile?.featuresDir || "lib/features"),
                        coreDir: join(mobileRoot, config.mobile?.coreDir || "lib/core"),
                        pubspecFile: join(mobileRoot, config.mobile?.pubspecFile || "pubspec.yaml"),
                  },
                  cli: {
                        templatesDir: join(cliDir, "templates"),
                  },
            },
      };
}

/**
 * Create a fully sandboxed ResolvedConfig rooted inside a temporary directory.
 * Guarantees that all backend, frontend, docs, and mobile paths resolve strictly
 * inside `scratchRoot` while preserving real Handlebars templates in `paths.cli.templatesDir`.
 */
export function createIsolatedConfig(scratchRoot: string, templatesDirOverride?: string): ResolvedConfig {
      const base = loadConfig();
      const backendRoot = join(scratchRoot, "SCRIPE-Backend");
      const frontendRoot = join(scratchRoot, "SCRIPE-Frontend");
      const docsRoot = join(scratchRoot, "SCRIPE-Docs-Portal");
      const mobileRoot = join(scratchRoot, "SCRIPE-Coach-App");
      const hostDir = join(backendRoot, "src", "Host", "API");

      return {
            ...base,
            rootDir: scratchRoot,
            configPath: join(scratchRoot, "scripe.config.json"),
            paths: {
                  backend: {
                        root: backendRoot,
                        solutionFile: join(backendRoot, "SCRIPE-Backend.slnx"),
                        modulesDir: join(backendRoot, "src", "Modules"),
                        hostDir,
                        programCs: join(hostDir, "Program.cs"),
                        moduleRegistrationCs: join(hostDir, "Extensions", "ModuleRegistration.cs"),
                        apiCsproj: join(hostDir, "API.csproj"),
                        coreDir: join(backendRoot, "src", "Core"),
                  },
                  frontend: {
                        root: frontendRoot,
                        modulesDir: join(frontendRoot, "src", "modules"),
                        appDir: join(frontendRoot, "src", "routes"),
                        coreDir: join(frontendRoot, "src", "core"),
                        localesDir: join(frontendRoot, "src", "locales"),
                  },
                  docs: {
                        root: docsRoot,
                        contentDir: join(docsRoot, "src", "data", "content"),
                        localesDir: join(docsRoot, "src", "locales"),
                  },
                  mobile: {
                        root: mobileRoot,
                        featuresDir: join(mobileRoot, "lib", "features"),
                        coreDir: join(mobileRoot, "lib", "core"),
                        pubspecFile: join(mobileRoot, "pubspec.yaml"),
                  },
                  cli: {
                        templatesDir: templatesDirOverride || base.paths.cli.templatesDir,
                  },
            },
      };
}


/**
 * Load diagnostics defaults from scripe.config.json.
 * Defaults all categories to true (always on by default).
 */
export function loadDiagnosticsConfig(): Required<DiagnosticsConfig> {
      try {
            const { configPath } = findProjectRoot();
            if (!existsSync(configPath)) {
                  return {
                        showErrors: true,
                        showWarnings: true,
                        showInfo: true,
                        showVulnerabilities: true,
                        showSummary: true,
                  };
            }
            const raw = readFileSync(configPath, "utf-8");
            const json = JSON.parse(raw);
            const diag = json.diagnostics || json.defaults?.diagnostics || {};
            return {
                  showErrors: diag.showErrors ?? true,
                  showWarnings: diag.showWarnings ?? true,
                  showInfo: diag.showInfo ?? true,
                  showVulnerabilities: diag.showVulnerabilities ?? true,
                  showSummary: diag.showSummary ?? true,
            };
      } catch {
            return {
                  showErrors: true,
                  showWarnings: true,
                  showInfo: true,
                  showVulnerabilities: true,
                  showSummary: true,
            };
      }
}

/**
 * Resolve runtime diagnostic flags by merging:
 * 1. CLI explicit flags (--warnings, --no-warnings, --show-errors, -q/--quiet, etc.)
 * 2. Configuration file defaults (scripe.config.json)
 * 3. System defaults (all true)
 */
export function resolveDiagnosticFlags(opts?: Record<string, any> | any): Required<DiagnosticsConfig> & { quiet: boolean } {
      const config = loadDiagnosticsConfig();
      const argv = process.argv;

      const quiet = Boolean(opts?.quiet || argv.includes("-q") || argv.includes("--quiet"));

      let showErrors = config.showErrors;
      if (opts?.errors === false || opts?.noErrors === true || argv.includes("--no-errors") || argv.includes("--no-diagnostics")) {
            showErrors = false;
      } else if (opts?.showErrors === true || opts?.errors === true || argv.includes("--show-errors") || argv.includes("--errors")) {
            showErrors = true;
      }

      let showWarnings = config.showWarnings;
      if (quiet || opts?.warnings === false || opts?.noWarnings === true || argv.includes("--no-warnings") || argv.includes("--hide-warnings")) {
            showWarnings = false;
      } else if (opts?.warnings === true || argv.includes("--warnings")) {
            showWarnings = true;
      }

      let showInfo = config.showInfo;
      if (quiet || opts?.info === false || opts?.noInfo === true || argv.includes("--no-info")) {
            showInfo = false;
      } else if (opts?.info === true || argv.includes("--info")) {
            showInfo = true;
      }

      let showVulnerabilities = config.showVulnerabilities;
      if (opts?.vulnerabilities === false || opts?.noVulnerabilities === true || argv.includes("--no-vulnerabilities")) {
            showVulnerabilities = false;
      } else if (opts?.vulnerabilities === true || argv.includes("--vulnerabilities")) {
            showVulnerabilities = true;
      }

      let showSummary = config.showSummary;
      if (quiet || opts?.summary === false || opts?.noSummary === true || argv.includes("--no-summary")) {
            showSummary = false;
      } else if (opts?.summary === true || argv.includes("--summary")) {
            showSummary = true;
      }

      return {
            showErrors,
            showWarnings,
            showInfo,
            showVulnerabilities,
            showSummary,
            quiet,
      };
}

/**
 * Get a dot-separated configuration value from scripe.config.json.
 */
export function getConfigValue(keyPath: string): any {
      const { configPath } = findProjectRoot();
      const raw = readFileSync(configPath, "utf-8");
      const config = JSON.parse(raw);

      const parts = keyPath.split(".");
      let cur: any = config;
      for (const p of parts) {
            if (cur === undefined || cur === null) return undefined;
            cur = cur[p];
      }
      return cur;
}

/**
 * Set a dot-separated configuration value in scripe.config.json.
 */
export function setConfigValue(keyPath: string, rawVal: any): { keyPath: string; value: any; configPath: string } {
      const { configPath } = findProjectRoot();
      const raw = readFileSync(configPath, "utf-8");
      const config = JSON.parse(raw);

      // Parse string representations of booleans/numbers
      let value = rawVal;
      if (typeof rawVal === "string") {
            const trimmed = rawVal.trim().toLowerCase();
            if (trimmed === "true") value = true;
            else if (trimmed === "false") value = false;
            else if (!isNaN(Number(rawVal)) && rawVal.trim() !== "") value = Number(rawVal);
      }

      const parts = keyPath.split(".");
      let cur: any = config;
      for (let i = 0; i < parts.length - 1; i++) {
            const p = parts[i];
            if (!cur[p] || typeof cur[p] !== "object") {
                  cur[p] = {};
            }
            cur = cur[p];
      }
      cur[parts[parts.length - 1]] = value;

      writeFileSync(configPath, JSON.stringify(config, null, 6) + "\n", "utf-8");
      return { keyPath, value, configPath };
}
