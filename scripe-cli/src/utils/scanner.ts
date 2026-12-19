/**
 * Shared CLI Scanner Utility
 * Directory/file scanning helpers for module discovery and resource listing.
 */

import { readdirSync, existsSync, readFileSync, statSync } from "fs";
import { join } from "path";
import type { ResolvedConfig } from "../config/scripe-config.js";

export interface ModuleInfo {
      name: string;
      hasBackend: boolean;
      hasFrontend: boolean;
      entities: string[];
      backendPath?: string;
      frontendPath?: string;
}

/**
 * Discover all modules (backend + frontend)
 */
export function discoverModules(config: ResolvedConfig): ModuleInfo[] {
      const modules = new Map<string, ModuleInfo>();

      // Scan backend modules
      if (existsSync(config.paths.backend.modulesDir)) {
            for (const dir of readdirSync(config.paths.backend.modulesDir, { withFileTypes: true })) {
                  if (!dir.isDirectory()) continue;
                  const name = dir.name;
                  const modPath = join(config.paths.backend.modulesDir, name);
                  const entities = scanEntities(modPath);
                  modules.set(name.toLowerCase(), {
                        name,
                        hasBackend: true,
                        hasFrontend: false,
                        entities,
                        backendPath: modPath,
                  });
            }
      }

      // Scan frontend modules
      if (existsSync(config.paths.frontend.modulesDir)) {
            const findFrontendModules = (baseDir: string): { name: string; path: string }[] => {
                  const results: { name: string; path: string }[] = [];
                  for (const first of readdirSync(baseDir, { withFileTypes: true })) {
                        if (!first.isDirectory() || first.name.startsWith("_")) continue;
                        const firstPath = join(baseDir, first.name);

                        // Check if this directory is a module (has di.ts or contains src or index.ts)
                        const isModule = existsSync(join(firstPath, "di.ts")) ||
                                         existsSync(join(firstPath, "src")) ||
                                         existsSync(join(firstPath, "index.ts"));

                        if (isModule) {
                              results.push({ name: first.name, path: firstPath });
                        } else {
                              // If not a module, treat as workspace directory and scan one level down
                              for (const second of readdirSync(firstPath, { withFileTypes: true })) {
                                    if (!second.isDirectory() || second.name.startsWith("_")) continue;
                                    const secondPath = join(firstPath, second.name);
                                    const isSubModule = existsSync(join(secondPath, "di.ts")) ||
                                                        existsSync(join(secondPath, "src")) ||
                                                        existsSync(join(secondPath, "index.ts"));
                                    if (isSubModule) {
                                          results.push({ name: second.name, path: secondPath });
                                    }
                              }
                        }
                  }
                  return results;
            };

            for (const mod of findFrontendModules(config.paths.frontend.modulesDir)) {
                  const name = mod.name;
                  const key = name.toLowerCase();
                  const existing = modules.get(key);
                  if (existing) {
                        existing.hasFrontend = true;
                        existing.frontendPath = mod.path;
                  } else {
                        modules.set(key, {
                              name,
                              hasBackend: false,
                              hasFrontend: true,
                              entities: [],
                              frontendPath: mod.path,
                        });
                  }
            }
      }

      return Array.from(modules.values()).sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Scan entities in a backend module
 */
function scanEntities(modulePath: string): string[] {
      const domainEntities = join(modulePath, `${getLastSegment(modulePath)}.Domain`, "Entities");
      if (!existsSync(domainEntities)) return [];
      return readdirSync(domainEntities)
            .filter((f) => f.endsWith(".cs") && !f.startsWith("I"))
            .map((f) => f.replace(".cs", ""));
}

/**
 * Scan TanStack route source pages
 */
export function scanRoutes(appDir: string, prefix = ""): string[] {
      const routes: string[] = [];
      if (!existsSync(appDir)) return routes;

      for (const entry of readdirSync(appDir, { withFileTypes: true })) {
            if (entry.isDirectory()) {
                  const segment = entry.name.startsWith("(") ? "" : entry.name;
                  const newPrefix = segment ? `${prefix}/${segment}` : prefix;
                  routes.push(...scanRoutes(join(appDir, entry.name), newPrefix));
            } else if (entry.name === "page.tsx" || entry.name === "page.ts") {
                  routes.push(prefix || "/");
            }
      }

      return routes;
}

/**
 * Scan permissions from frontend permissions.ts and backend *PermissionProvider.cs / *Permissions.cs
 */
export function scanPermissions(coreDir: string, backendModulesDir?: string): string[] {
      const discovered = new Set<string>();
      const permFile = join(coreDir, "common", "types", "permissions.ts");
      if (existsSync(permFile)) {
            const content = readFileSync(permFile, "utf-8");
            const matches = content.match(/"[a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_]+)+"/g);
            if (matches) {
                  for (const m of matches) discovered.add(m.replace(/"/g, ""));
            }
      }

      if (backendModulesDir && existsSync(backendModulesDir)) {
            const walkBackend = (dir: string) => {
                  for (const entry of readdirSync(dir, { withFileTypes: true })) {
                        const fullPath = join(dir, entry.name);
                        if (entry.isDirectory()) {
                              if (entry.name !== "bin" && entry.name !== "obj" && entry.name !== "Migrations") {
                                    walkBackend(fullPath);
                              }
                        } else if (entry.name.endsWith("PermissionProvider.cs") || entry.name.endsWith("Permissions.cs")) {
                              const content = readFileSync(fullPath, "utf-8");
                              const matches = content.match(/"[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)+"/g);
                              if (matches) {
                                    for (const m of matches) {
                                          const token = m.replace(/"/g, "");
                                          if (!token.startsWith("Microsoft.") && !token.startsWith("System.") && !token.includes("/")) {
                                                discovered.add(token);
                                          }
                                    }
                              }
                        }
                  }
            };
            walkBackend(backendModulesDir);
      }

      return Array.from(discovered).sort((a, b) => a.localeCompare(b));
}

/**
 * Scan controllers for API endpoints
 */
export function scanEndpoints(hostDir: string): { method: string; path: string; controller: string }[] {
      const endpoints: { method: string; path: string; controller: string }[] = [];
      const controllersDir = join(hostDir, "Controllers");
      if (!existsSync(controllersDir)) return endpoints;

      const walk = (dir: string) => {
            for (const entry of readdirSync(dir, { withFileTypes: true })) {
                  if (entry.isDirectory()) {
                        walk(join(dir, entry.name));
                  } else if (entry.name.endsWith("Controller.cs")) {
                        const content = readFileSync(join(dir, entry.name), "utf-8");
                        const controllerName = entry.name.replace(".cs", "");
                        const routeMatch = content.match(/\[Route\("([^"]+)"\)\]/);
                        const baseRoute = routeMatch ? routeMatch[1] : "api/[controller]";

                        const httpMethods = content.matchAll(/\[(Http(Get|Post|Put|Delete|Patch))(?:\("([^"]*)")?\)]/g);
                        for (const match of httpMethods) {
                              const method = match[2].toUpperCase();
                              const sub = match[3] || "";
                              const fullPath = sub ? `${baseRoute}/${sub}` : baseRoute;
                              endpoints.push({ method, path: fullPath, controller: controllerName });
                        }
                  }
            }
      };

      walk(controllersDir);
      return endpoints;
}

/**
 * Scan middleware files
 */
export function scanMiddleware(hostDir: string): string[] {
      const middlewareDir = join(hostDir, "Middleware");
      if (!existsSync(middlewareDir)) return [];
      return readdirSync(middlewareDir)
            .filter((f) => f.endsWith(".cs"))
            .map((f) => f.replace(".cs", ""));
}

/**
 * Scan background jobs
 */
export function scanBackgroundJobs(modulesDir: string): { module: string; job: string }[] {
      const jobs: { module: string; job: string }[] = [];
      if (!existsSync(modulesDir)) return jobs;

      for (const dir of readdirSync(modulesDir, { withFileTypes: true })) {
            if (!dir.isDirectory()) continue;
            const bgDir = join(modulesDir, dir.name, `${dir.name}.Infrastructure`, "BackgroundJobs");
            if (existsSync(bgDir)) {
                  for (const f of readdirSync(bgDir).filter((f) => f.endsWith(".cs"))) {
                        jobs.push({ module: dir.name, job: f.replace(".cs", "") });
                  }
            }
      }
      return jobs;
}

/**
 * Scan domain events
 */
export function scanDomainEvents(modulesDir: string): { module: string; event: string }[] {
      const events: { module: string; event: string }[] = [];
      if (!existsSync(modulesDir)) return events;

      for (const dir of readdirSync(modulesDir, { withFileTypes: true })) {
            if (!dir.isDirectory()) continue;
            const eventsDir = join(modulesDir, dir.name, `${dir.name}.Domain`, "Events");
            if (existsSync(eventsDir)) {
                  for (const f of readdirSync(eventsDir).filter((f) => f.endsWith(".cs"))) {
                        events.push({ module: dir.name, event: f.replace(".cs", "") });
                  }
            }
      }
      return events;
}

/**
 * Scan seeders
 */
export function scanSeeders(modulesDir: string, hostDir: string): { location: string; name: string }[] {
      const seeders: { location: string; name: string }[] = [];

      // Host-level seeders
      const hostSeedDir = join(hostDir, "Persistence");
      if (existsSync(hostSeedDir)) {
            for (const f of readdirSync(hostSeedDir).filter((f) => f.endsWith("Seeder.cs"))) {
                  seeders.push({ location: "Host", name: f.replace(".cs", "") });
            }
      }

      // Module-level seeders
      if (existsSync(modulesDir)) {
            for (const dir of readdirSync(modulesDir, { withFileTypes: true })) {
                  if (!dir.isDirectory()) continue;
                  const infraDir = join(modulesDir, dir.name, `${dir.name}.Infrastructure`);
                  if (existsSync(infraDir)) {
                        for (const f of readdirSync(infraDir).filter((f) => f.endsWith("Seeder.cs"))) {
                              seeders.push({ location: dir.name, name: f.replace(".cs", "") });
                        }
                  }
                  const persistenceDir = join(infraDir, "Persistence");
                  if (existsSync(persistenceDir)) {
                        for (const f of readdirSync(persistenceDir).filter((f) => f.endsWith("Seeder.cs"))) {
                              seeders.push({ location: dir.name, name: f.replace(".cs", "") });
                        }
                  }
                  const seedDir = join(persistenceDir, "Seeding");
                  if (existsSync(seedDir)) {
                        for (const f of readdirSync(seedDir).filter((f) => f.endsWith("Seeder.cs"))) {
                              seeders.push({ location: dir.name, name: f.replace(".cs", "") });
                        }
                  }
            }
      }
      return seeders;
}

/**
 * Calculate directory size recursively
 */
export function dirSize(dirPath: string): number {
      if (!existsSync(dirPath)) return 0;
      let total = 0;
      try {
            for (const entry of readdirSync(dirPath, { withFileTypes: true })) {
                  const full = join(dirPath, entry.name);
                  if (entry.isDirectory()) {
                        total += dirSize(full);
                  } else {
                        try { total += statSync(full).size; } catch { /* skip */ }
                  }
            }
      } catch { /* skip unreadable */ }
      return total;
}

/**
 * Count files recursively matching a pattern
 */
export function countFiles(dirPath: string, ext: string): number {
      if (!existsSync(dirPath)) return 0;
      let count = 0;
      try {
            for (const entry of readdirSync(dirPath, { withFileTypes: true })) {
                  if (entry.isDirectory()) {
                        count += countFiles(join(dirPath, entry.name), ext);
                  } else if (entry.name.endsWith(ext)) {
                        count++;
                  }
            }
      } catch { /* skip */ }
      return count;
}

function getLastSegment(p: string): string {
      return p.split(/[/\\]/).filter(Boolean).pop() ?? "";
}

/**
 * Get frontend module submodules (e.g., system's 20 submodules)
 */
export function scanSubmodules(modulePath: string): string[] {
      if (!existsSync(modulePath)) return [];
      return readdirSync(modulePath, { withFileTypes: true })
            .filter((e) => e.isDirectory() && !e.name.startsWith("_") && !e.name.startsWith("."))
            .map((e) => e.name);
}

function normalizeKebabPath(moduleSpec: string): string[] {
      return moduleSpec
            .replace(/\\/g, "/")
            .split("/")
            .filter(Boolean)
            .map((seg) => seg.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase());
}

/**
 * Dynamically resolve the absolute path of a frontend module, supporting both grouped and ungrouped layouts.
 */
export function resolveFrontendModulePath(modulesDir: string, moduleKebab: string): string {
      const segments = normalizeKebabPath(moduleKebab);
      const rootMod = segments[0] || moduleKebab.toLowerCase();
      const subParts = segments.slice(1);

      const directPath = join(modulesDir, rootMod, ...subParts);
      if (existsSync(directPath)) {
            return directPath;
      }

      if (existsSync(modulesDir)) {
            for (const first of readdirSync(modulesDir, { withFileTypes: true })) {
                  if (!first.isDirectory() || first.name.startsWith("_")) continue;
                  const nestedPath = join(modulesDir, first.name, rootMod, ...subParts);
                  if (existsSync(nestedPath)) {
                        return nestedPath;
                  }
            }
      }
      return join(modulesDir, ...segments);
}

/**
 * Resolve the target sub-module directory for frontend component/hook generation (`ARCH-FE-001` safe).
 * If a module root uses sub-module isolation (e.g. `src/modules/venue/core/` without a root `src/`),
 * automatically targets the `core/` sub-module unless an explicit sub-module path (`venue/bookings`) was provided.
 */
export function resolveFrontendSubmoduleTarget(modulesDir: string, moduleSpec: string): string {
      const resolved = resolveFrontendModulePath(modulesDir, moduleSpec);
      if (existsSync(join(resolved, "src"))) {
            return resolved;
      }
      if (existsSync(join(resolved, "core", "src")) || existsSync(join(resolved, "core"))) {
            return join(resolved, "core");
      }
      // If module hasn't been created yet and no sub-module was specified, default to `<module>/core`
      const segments = normalizeKebabPath(moduleSpec);
      if (segments.length === 1) {
            return join(resolved, "core");
      }
      return resolved;
}
