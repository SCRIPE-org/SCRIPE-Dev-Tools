// ─── SCRIPE Studio Engine — Solution Scanner ─────────────────────
// Scans the SCRIPE codebase to discover modules, entities, permissions, endpoints

import { readdirSync, existsSync, readFileSync, statSync, writeFileSync, mkdirSync } from "fs";
import { join, basename } from "path";
import http from "http";
import type { ModuleInfo, FrontendModuleDetail } from "../types/index.js";
import { scanConfig } from "./config-scanner.js";

// ─── Frontend Module Entry (for the picker) ──────────────────────
export interface FrontendModuleEntry {
  name: string;           // e.g. "identity", "entitlements", "docs"
  path: string;           // relative path from SCRIPE-Frontend/src/modules/
  subModuleCount: number; // number of subdirectories
  hasIndex: boolean;      // has index.ts barrel file
  hasDi: boolean;         // has di.ts DI container
}

/**
 * Discover ALL frontend module directories, regardless of backend mapping.
 * Used by the UI picker so the user can choose which one maps to a backend module.
 */
export function scanAllFrontendModules(scripeRoot: string): FrontendModuleEntry[] {
  const frontendModulesDir = join(scripeRoot, "SCRIPE-Frontend", "src", "modules");
  if (!existsSync(frontendModulesDir)) return [];

  const result: FrontendModuleEntry[] = [];
  try {
    const scanDir = (dir: string, relPathPrefix: string) => {
      const entries = readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory() || entry.name.startsWith("_") || entry.name === "node_modules") continue;
        const modDir = join(dir, entry.name);
        
        const isModule = existsSync(join(modDir, "di.ts")) || 
                         existsSync(join(modDir, "src")) || 
                         existsSync(join(modDir, "index.ts"));
                         
        if (isModule) {
          let subCount = 0;
          try {
            subCount = readdirSync(modDir, { withFileTypes: true }).filter(e => e.isDirectory() && !e.name.startsWith(".")).length;
          } catch {}

          result.push({
            name: entry.name,
            path: `${relPathPrefix}/${entry.name}`,
            subModuleCount: subCount,
            hasIndex: existsSync(join(modDir, "index.ts")),
            hasDi: existsSync(join(modDir, "di.ts")),
          });
        } else {
          // If first level is not a module, treat as workspace and scan subdirectories
          if (relPathPrefix === "src/modules") {
            scanDir(modDir, `src/modules/${entry.name}`);
          }
        }
      }
    };
    
    scanDir(frontendModulesDir, "src/modules");
  } catch {}
  return result.sort((a, b) => a.name.localeCompare(b.name));
}

// ─── Frontend Module Scanner ─────────────────────────────────────

function collectFiles(dir: string, exts: string[]): string[] {
  if (!existsSync(dir)) return [];
  const results: string[] = [];
  try {
    const entries = readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = join(dir, entry.name);
      if (entry.isDirectory()) {
        results.push(...collectFiles(fullPath, exts));
      } else if (exts.some(ext => entry.name.endsWith(ext))) {
        results.push(entry.name.replace(/\.(tsx?|jsx?)$/, ""));
      }
    }
  } catch {}
  return results;
}

/**
 * Scan a frontend module for pages, components, hooks, views, and services.
 * Handles both patterns:
 *   - Single-src: modules/{name}/src/presentation/...
 *   - Multi-submodule: modules/{name}/{sub}/src/presentation/...
 */
export function scanFrontendModule(frontendRoot: string, moduleName: string): FrontendModuleDetail | null {
  const lower = moduleName.toLowerCase();
  const modulesDir = join(frontendRoot, "src", "modules");
  let moduleRoot: string | null = null;
  
  const findModuleRoot = (dir: string): string | null => {
    if (!existsSync(dir)) return null;
    
    // Check direct
    const direct = join(dir, lower);
    if (existsSync(direct)) {
      const isModule = existsSync(join(direct, "di.ts")) || existsSync(join(direct, "src")) || existsSync(join(direct, "index.ts"));
      if (isModule) return direct;
    }
    
    // Scan one level down for workspace folders
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith("_")) continue;
      const sub = join(dir, entry.name, lower);
      if (existsSync(sub)) {
        const isModule = existsSync(join(sub, "di.ts")) || existsSync(join(sub, "src")) || existsSync(join(sub, "index.ts"));
        if (isModule) return sub;
      }
    }
    
    return null;
  };
  
  moduleRoot = findModuleRoot(modulesDir);
  if (!moduleRoot) return null;

  // Also scan TanStack route source pages
  const pages: string[] = [];
  const appDir = join(frontendRoot, "src", "app", "(modules)");
  if (existsSync(appDir)) {
    try {
      const scanAppRoutes = (dir: string) => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
          if (!entry.isDirectory()) continue;
          const fullPath = join(dir, entry.name);
          if (entry.name.startsWith("(") && entry.name.endsWith(")")) {
            scanAppRoutes(fullPath);
          } else if (entry.name.toLowerCase().includes(lower)) {
            pages.push(`/${entry.name}`);
          }
        }
      };
      scanAppRoutes(appDir);
    } catch {}
  }

  const tsExts = [".ts", ".tsx"];
  const allComponents: string[] = [];
  const allHooks: string[] = [];
  const allViews: string[] = [];
  const allServices: string[] = [];

  // Collect from a specific src dir
  function scanSrcDir(srcDir: string, prefix: string) {
    allComponents.push(...collectFiles(join(srcDir, "presentation", "components"), tsExts).map(f => prefix ? `${prefix}/${f}` : f));
    allHooks.push(...collectFiles(join(srcDir, "presentation", "viewmodels"), tsExts).map(f => prefix ? `${prefix}/${f}` : f));
    allViews.push(...collectFiles(join(srcDir, "presentation", "views"), tsExts).map(f => prefix ? `${prefix}/${f}` : f));
    allServices.push(...collectFiles(join(srcDir, "data", "services"), tsExts).map(f => prefix ? `${prefix}/${f}` : f));
  }

  // Pattern 1: Direct src/ under module root
  const directSrc = join(moduleRoot, "src");
  if (existsSync(directSrc)) {
    scanSrcDir(directSrc, "");
  }

  // Pattern 2: Submodules — each subdirectory with its own src/
  try {
    const subEntries = readdirSync(moduleRoot, { withFileTypes: true });
    for (const sub of subEntries) {
      if (!sub.isDirectory() || sub.name === "src" || sub.name === "locales" || sub.name === "node_modules" || sub.name.startsWith(".")) continue;
      const subSrc = join(moduleRoot, sub.name, "src");
      if (existsSync(subSrc)) {
        scanSrcDir(subSrc, sub.name);
      }
    }
  } catch {}

  return {
    pages,
    components: allComponents,
    hooks: allHooks,
    views: allViews,
    services: allServices,
  };
}

/**
 * Discover all SCRIPE backend modules by scanning the Modules directory.
 * @param frontendMappings - Optional map of backend module name → frontend module names[] (one-to-many)
 */
export function scanModules(backendRoot: string, frontendMappings?: Record<string, string[]>): ModuleInfo[] {
  const modulesDir = join(backendRoot, "src", "Modules");
  if (!existsSync(modulesDir)) return [];

  const modules: ModuleInfo[] = [];
  const frontendRoot = join(backendRoot, "..", "SCRIPE-Frontend");

  const entries = readdirSync(modulesDir, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;

    const moduleName = entry.name;
    const moduleDir = join(modulesDir, moduleName);

    // Check for domain entities
    const domainEntitiesDir = join(moduleDir, `${moduleName}.Domain`, "Entities");
    const entities: string[] = [];
    if (existsSync(domainEntitiesDir)) {
      const entityFiles = readdirSync(domainEntitiesDir).filter((f) => f.endsWith(".cs"));
      entities.push(...entityFiles.map((f) => basename(f, ".cs")));
    }

    // Check for migrations
    const infraDir = join(moduleDir, `${moduleName}.Infrastructure`);
    let migrationCount = 0;
    const migrationDirs = ["Migrations/SqlServer", "Migrations/Oracle", "Migrations/PostgreSql"];
    for (const mDir of migrationDirs) {
      const fullPath = join(infraDir, mDir);
      if (existsSync(fullPath)) {
        const migFiles = readdirSync(fullPath).filter(
          (f) => f.endsWith(".cs") && !f.includes("Snapshot") && !f.includes("Designer")
        );
        migrationCount = Math.max(migrationCount, migFiles.length);
      }
    }

    // Check layer existence
    const hasBackend =
      existsSync(join(moduleDir, `${moduleName}.Domain`)) ||
      existsSync(join(moduleDir, `${moduleName}.Application`)) ||
      existsSync(join(moduleDir, `${moduleName}.Infrastructure`));

    // Determine which frontend modules to scan:
    // 1. If explicit mappings exist, use those (one-to-many)
    // 2. Otherwise, fall back to name-based matching (single)
    const mappedFrontends = frontendMappings?.[moduleName];

    let hasFrontend = false;
    let mergedFrontend: FrontendModuleDetail | undefined;
    const frontendModuleNames: string[] = [];
    const frontendDetailsMap: Record<string, FrontendModuleDetail> = {};

    if (mappedFrontends && mappedFrontends.length > 0) {
      // Explicit mapping — scan all mapped frontend modules and merge results
      for (const feName of mappedFrontends) {
        const scanned = scanFrontendModule(frontendRoot, feName);
        if (scanned) {
          hasFrontend = true;
          frontendModuleNames.push(feName);
          frontendDetailsMap[feName] = scanned;
          if (!mergedFrontend) {
            mergedFrontend = { ...scanned };
          } else {
            mergedFrontend.pages.push(...scanned.pages);
            mergedFrontend.components.push(...scanned.components);
            mergedFrontend.hooks.push(...scanned.hooks);
            mergedFrontend.views.push(...scanned.views);
            mergedFrontend.services.push(...scanned.services);
          }
        }
      }
    } else {
      // Fallback: name-based matching
      const scanned = scanFrontendModule(frontendRoot, moduleName);
      if (scanned) {
        hasFrontend = true;
        mergedFrontend = scanned;
      }
    }

    modules.push({
      name: moduleName,
      hasBackend,
      hasFrontend,
      entityCount: entities.length,
      entities,
      migrationCount,
      pendingMigrations: 0,
      frontend: mergedFrontend,
      frontendModuleNames: frontendModuleNames.length > 0 ? frontendModuleNames : undefined,
      frontendDetailsMap: Object.keys(frontendDetailsMap).length > 0 ? frontendDetailsMap : undefined,
    });
  }

  return modules;
}

/**
 * Scan for permissions defined dynamically across all *PermissionProvider(*.cs) files
 */
export interface PermissionDef {
  resource: string;
  action: string;
  key: string;
  category?: string;
  nameEn?: string;
}

export interface FeatureDef {
  key: string;
  nameEn: string;
  nameAr: string;
  descriptionEn?: string;
  descriptionAr?: string;
  valueType: string;
  defaultValue: string;
  category?: string;
  sortOrder: number;
}

export interface EndpointInfo {
  method: string;
  route: string;
  controller: string;
  permission?: string;
  summary?: string;
  parameters?: Array<{
    name: string;
    in: "query" | "header" | "path" | "body";
    required: boolean;
    type: string;
    description?: string;
  }>;
  requestBodySchema?: any;
  responseSchema?: any;
  responses?: Array<{
    status: string;
    description?: string;
    schema?: any;
  }>;
}

function findFilesRecursive(dir: string, filter: (filename: string) => boolean): string[] {
  if (!existsSync(dir)) return [];
  const results: string[] = [];
  try {
    const list = readdirSync(dir);
    for (const file of list) {
      const fullPath = join(dir, file);
      const stat = statSync(fullPath);
      if (stat.isDirectory()) {
        results.push(...findFilesRecursive(fullPath, filter));
      } else if (filter(file)) {
        results.push(fullPath);
      }
    }
  } catch {}
  return results;
}

function isInsideQuotes(str: string, index: number): boolean {
  let inQuotes = false;
  for (let i = 0; i < index; i++) {
    if (str[i] === '"' && str[i - 1] !== '\\') {
      inQuotes = !inQuotes;
    }
  }
  return inQuotes;
}

function stripQuotes(str: string): string {
  let cleaned = str.trim();
  if (cleaned.startsWith('"') && cleaned.endsWith('"')) {
    cleaned = cleaned.slice(1, -1);
  }
  return cleaned.replace(/\\"/g, '"').trim();
}

function parseCSharpArguments(argString: string): string[] {
  const args: string[] = [];
  let current = "";
  let inQuotes = false;
  let parenDepth = 0;
  let bracketDepth = 0;

  for (let i = 0; i < argString.length; i++) {
    const char = argString[i];
    if (char === '"' && argString[i - 1] !== '\\') {
      inQuotes = !inQuotes;
      current += char;
    } else if (!inQuotes && char === '(') {
      parenDepth++;
      current += char;
    } else if (!inQuotes && char === ')') {
      parenDepth--;
      current += char;
    } else if (!inQuotes && char === '[') {
      bracketDepth++;
      current += char;
    } else if (!inQuotes && char === ']') {
      bracketDepth--;
      current += char;
    } else if (!inQuotes && char === ',' && parenDepth === 0 && bracketDepth === 0) {
      args.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }
  if (current.trim()) {
    args.push(current.trim());
  }
  return args;
}

function extractConstructorArguments(content: string, typeName: string): string[] {
  const results: string[] = [];
  const regex = new RegExp(`new\\s*(?:${typeName})?\\s*\\(`, "g");
  let match;
  while ((match = regex.exec(content)) !== null) {
    const startIdx = regex.lastIndex - 1;
    if (content[startIdx] !== '(') continue;

    let parenDepth = 1;
    let inQuotes = false;
    let endIdx = startIdx + 1;

    while (endIdx < content.length && parenDepth > 0) {
      const char = content[endIdx];
      if (char === '"' && content[endIdx - 1] !== '\\') {
        inQuotes = !inQuotes;
      } else if (!inQuotes) {
        if (char === '(') {
          parenDepth++;
        } else if (char === ')') {
          parenDepth--;
        }
      }
      endIdx++;
    }

    if (parenDepth === 0) {
      const argString = content.slice(startIdx + 1, endIdx - 1);
      results.push(argString);
    }
  }
  return results;
}

export function scanPermissions(backendRoot: string): PermissionDef[] {
  const modulesDir = join(backendRoot, "src", "Modules");
  const providerFiles = findFilesRecursive(modulesDir, (name) =>
    /PermissionProvider(?:\.\w+)*\.cs$/.test(name)
  );
  const permissions: PermissionDef[] = [];
  const seen = new Set<string>();

  for (const file of providerFiles) {
    try {
      const content = readFileSync(file, "utf-8");
      const argStrings = extractConstructorArguments(content, "PermissionDefinition");
      for (const argString of argStrings) {
        const parsedArgs = parseCSharpArguments(argString);
        if (parsedArgs.length < 2) continue;

        let resource = "";
        let action = "";
        let nameEn = "";
        let category = "Other";

        const argMap: Record<string, string> = {};
        const positional: string[] = [];

        for (const arg of parsedArgs) {
          const colonIdx = arg.indexOf(":");
          if (colonIdx !== -1 && !isInsideQuotes(arg, colonIdx)) {
            const key = arg.slice(0, colonIdx).trim().toLowerCase();
            const val = stripQuotes(arg.slice(colonIdx + 1).trim());
            argMap[key] = val;
          } else {
            positional.push(stripQuotes(arg));
          }
        }

        resource = argMap["resource"] !== undefined ? argMap["resource"] : positional[0] ?? "";
        action = argMap["action"] !== undefined ? argMap["action"] : positional[1] ?? "";
        nameEn = argMap["nameen"] !== undefined ? argMap["nameen"] : positional[4] ?? "";
        category = argMap["category"] !== undefined ? argMap["category"] : positional[6] ?? "Other";

        if (!resource || !action) continue;

        const key = `${resource}.${action}`;
        if (!seen.has(key)) {
          seen.add(key);
          permissions.push({
            resource,
            action,
            key,
            category: category === "null" || !category ? "Other" : category,
            nameEn: nameEn === "null" || !nameEn ? "" : nameEn
          });
        }
      }
    } catch (e) {
      console.error(`Error scanning permissions in ${file}:`, e);
    }
  }

  return permissions.sort((a, b) => a.key.localeCompare(b.key));
}

export function scanFeatures(backendRoot: string): FeatureDef[] {
  const modulesDir = join(backendRoot, "src", "Modules");
  const providerFiles = findFilesRecursive(modulesDir, (name) =>
    /FeatureProvider(?:\.\w+)*\.cs$/.test(name) || name === "PlatformCoreFeatureProvider.cs"
  );
  const features: FeatureDef[] = [];
  const seen = new Set<string>();

  for (const file of providerFiles) {
    try {
      const content = readFileSync(file, "utf-8");
      const argStrings = extractConstructorArguments(content, "FeatureDefinition");
      for (const argString of argStrings) {
        const parsedArgs = parseCSharpArguments(argString);
        if (parsedArgs.length < 3) continue;

        const argMap: Record<string, string> = {};
        const positional: string[] = [];

        for (const arg of parsedArgs) {
          const colonIdx = arg.indexOf(":");
          if (colonIdx !== -1 && !isInsideQuotes(arg, colonIdx)) {
            const key = arg.slice(0, colonIdx).trim().toLowerCase();
            const val = stripQuotes(arg.slice(colonIdx + 1).trim());
            argMap[key] = val;
          } else {
            positional.push(stripQuotes(arg));
          }
        }

        const key = argMap["key"] !== undefined ? argMap["key"] : positional[0] ?? "";
        const nameEn = argMap["nameen"] !== undefined ? argMap["nameen"] : positional[1] ?? "";
        const nameAr = argMap["namear"] !== undefined ? argMap["namear"] : positional[2] ?? "";
        const descriptionEn = argMap["descriptionen"] !== undefined ? argMap["descriptionen"] : positional[3] ?? "";
        const descriptionAr = argMap["descriptionar"] !== undefined ? argMap["descriptionar"] : positional[4] ?? "";
        const valueType = argMap["valuetype"] !== undefined ? argMap["valuetype"] : positional[5] ?? "Boolean";
        const defaultValue = argMap["defaultvalue"] !== undefined ? argMap["defaultvalue"] : positional[6] ?? "false";
        const category = argMap["category"] !== undefined ? argMap["category"] : positional[7] ?? "Other";
        const sortOrderStr = argMap["sortorder"] !== undefined ? argMap["sortorder"] : positional[8] ?? "0";
        const sortOrder = parseInt(sortOrderStr, 10) || 0;

        if (!key || !nameEn) continue;

        if (!seen.has(key)) {
          seen.add(key);
          features.push({
            key,
            nameEn: nameEn === "null" || !nameEn ? "" : nameEn,
            nameAr: nameAr === "null" || !nameAr ? "" : nameAr,
            descriptionEn: descriptionEn === "null" || !descriptionEn ? undefined : descriptionEn,
            descriptionAr: descriptionAr === "null" || !descriptionAr ? undefined : descriptionAr,
            valueType: valueType === "null" || !valueType ? "Boolean" : valueType,
            defaultValue: defaultValue === "null" || !defaultValue ? "false" : defaultValue,
            category: category === "null" || !category ? "Other" : category,
            sortOrder
          });
        }
      }
    } catch (e) {
      console.error(`Error scanning features in ${file}:`, e);
    }
  }

  return features.sort((a, b) => a.key.localeCompare(b.key));
}

export function scanEndpoints(backendRoot: string): EndpointInfo[] {
  const controllersDir = join(backendRoot, "src", "Host", "API", "Controllers");
  if (!existsSync(controllersDir)) return [];

  const endpoints: EndpointInfo[] = [];

  function scanDir(dir: string) {
    if (!existsSync(dir)) return;
    const entries = readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory()) {
        scanDir(join(dir, entry.name));
      } else if (entry.name.endsWith("Controller.cs")) {
        const content = readFileSync(join(dir, entry.name), "utf-8");
        const controllerName = basename(entry.name, ".cs");

        const routeMatch = content.match(/\[Route\("([^"]+)"\)\]/);
        const routePrefix = routeMatch?.[1]?.replace("[controller]", controllerName.replace("Controller", "").toLowerCase()) ?? "";

        const httpMethods = [
          { pattern: /\[HttpGet(?:\("([^"]*)"\))?\]/g, method: "GET" },
          { pattern: /\[HttpPost(?:\("([^"]*)"\))?\]/g, method: "POST" },
          { pattern: /\[HttpPut(?:\("([^"]*)"\))?\]/g, method: "PUT" },
          { pattern: /\[HttpDelete(?:\("([^"]*)"\))?\]/g, method: "DELETE" },
          { pattern: /\[HttpPatch(?:\("([^"]*)"\))?\]/g, method: "PATCH" },
        ];

        for (const { pattern, method } of httpMethods) {
          const matches = content.matchAll(pattern);
          for (const match of matches) {
            const subRoute = match[1] ?? "";
            const fullRoute = `/${routePrefix}${subRoute ? "/" + subRoute : ""}`.replace(/\/+/g, "/");
            
            // Extract permission attribute preceding this HTTP verb
            const index = match.index ?? 0;
            const textBefore = content.substring(Math.max(0, index - 250), index);
            const permMatch = textBefore.match(/\[PermissionRequired\("([^"]+)"\)\]/);
            const permission = permMatch ? permMatch[1] : undefined;

            endpoints.push({ method, route: fullRoute, controller: controllerName, permission });
          }
        }
      }
    }
  }

  scanDir(controllersDir);
  return endpoints;
}

function fetchJson(url: string): Promise<any> {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { timeout: 10000 }, (res) => {
      if (res.statusCode !== 200) {
        reject(new Error(`Status code: ${res.statusCode}`));
        return;
      }
      let data = "";
      res.on("data", (chunk) => data += chunk);
      res.on("end", () => {
        try {
          resolve(JSON.parse(data));
        } catch (e) {
          reject(e);
        }
      });
    });
    req.on("error", reject);
    req.on("timeout", () => {
      req.destroy();
      reject(new Error("Timeout"));
    });
  });
}

function normalizeRoute(route: string): string {
  return route.toLowerCase()
    .replace(/\/+/g, "/")
    .replace(/\/v(?:[0-9]+|version|apiversion|\{version[^}]*\}|\{apiversion[^}]*\})(?=\/|$)/gi, "/v{version}")
    .replace(/\{[^}]+\}/g, "{}")
    .replace(/\/$/, "");
}

export async function scanRichEndpoints(scripeRoot: string, backendRoot: string, forceResync = false): Promise<EndpointInfo[]> {
  const staticEndpoints = scanEndpoints(backendRoot);
  const config = scanConfig(scripeRoot);
  const port = config.backendPort || 5035;

  const studioDir = join(process.cwd(), ".studio");
  if (!existsSync(studioDir)) {
    mkdirSync(studioDir, { recursive: true });
  }
  const cachePath = join(studioDir, "swagger-cache.json");

  let swaggerDoc: any = null;

  if (forceResync) {
    try {
      try {
        swaggerDoc = await fetchJson(`http://localhost:${port}/swagger/v1/swagger.json`);
      } catch (e) {
        swaggerDoc = await fetchJson(`http://localhost:${port}/swagger/All/swagger.json`);
      }
      writeFileSync(cachePath, JSON.stringify(swaggerDoc, null, 2), "utf-8");
    } catch (err: any) {
      throw new Error(`Failed to contact OpenAPI document on localhost:${port}. (Original: ${err.message})`);
    }
  } else {
    // Try live fetch
    try {
      try {
        swaggerDoc = await fetchJson(`http://localhost:${port}/swagger/v1/swagger.json`);
      } catch (e) {
        swaggerDoc = await fetchJson(`http://localhost:${port}/swagger/All/swagger.json`);
      }
      // Cache it
      writeFileSync(cachePath, JSON.stringify(swaggerDoc, null, 2), "utf-8");
    } catch (err) {
      // Try from cache
      if (existsSync(cachePath)) {
        try {
          swaggerDoc = JSON.parse(readFileSync(cachePath, "utf-8"));
        } catch {}
      }
    }
  }

  if (!swaggerDoc) {
    return staticEndpoints;
  }

  // Parse Swagger document and merge
  const swaggerRoutesMap: Record<string, any> = {};
  if (swaggerDoc.paths) {
    for (const [pathKey, pathObj] of Object.entries(swaggerDoc.paths)) {
      const normalizedPath = normalizeRoute(pathKey);
      for (const [methodKey, operationObj] of Object.entries(pathObj as any)) {
        const key = `${methodKey.toUpperCase()}:${normalizedPath}`;
        swaggerRoutesMap[key] = {
          summary: (operationObj as any).summary || (operationObj as any).description,
          parameters: (operationObj as any).parameters,
          requestBody: (operationObj as any).requestBody,
          responses: (operationObj as any).responses,
        };
      }
    }
  }

  return staticEndpoints.map((ep) => {
    const key = `${ep.method}:${normalizeRoute(ep.route)}`;
    const sw = swaggerRoutesMap[key];
    if (!sw) return ep;

    // Resolve parameters
    const parameters: any[] = [];
    if (sw.parameters) {
      for (const p of sw.parameters) {
        parameters.push({
          name: p.name,
          in: p.in,
          required: !!p.required,
          type: p.schema?.type || "string",
          description: p.description,
        });
      }
    }

    // Resolve request body (try application/json, fallback to first available content type)
    let requestBodySchema: any = null;
    if (sw.requestBody && sw.requestBody.content) {
      const content = sw.requestBody.content["application/json"] || Object.values(sw.requestBody.content)[0];
      if (content && (content as any).schema) {
        requestBodySchema = resolveSwaggerSchema((content as any).schema, swaggerDoc);
      }
    }

    // Resolve responses map
    const responsesList: any[] = [];
    let responseSchema: any = null;
    if (sw.responses) {
      for (const [status, respObj] of Object.entries(sw.responses)) {
        const res = respObj as any;
        let schema: any = null;
        if (res.content) {
          const content = res.content["application/json"] || Object.values(res.content)[0];
          if (content && (content as any).schema) {
            schema = resolveSwaggerSchema((content as any).schema, swaggerDoc);
          }
        }
        responsesList.push({
          status,
          description: res.description,
          schema,
        });

        // Set the primary responseSchema (for backward compatibility)
        if (status === "200" || status === "201" || status === "204") {
          responseSchema = schema;
        }
      }
    }

    return {
      ...ep,
      summary: sw.summary,
      parameters: parameters.length > 0 ? parameters : undefined,
      requestBodySchema,
      responseSchema,
      responses: responsesList.length > 0 ? responsesList : undefined,
    };
  });
}

function resolveSwaggerSchema(schema: any, doc: any, seenRefs = new Set<string>()): any {
  if (!schema) return null;
  if (schema.$ref) {
    const refPath = schema.$ref.replace("#/components/schemas/", "");
    if (seenRefs.has(refPath)) {
      return { type: "object", className: refPath, circular: true, description: "[Circular Reference]" };
    }
    const refSchema = doc.components?.schemas?.[refPath];
    if (refSchema) {
      const nextSeen = new Set(seenRefs);
      nextSeen.add(refPath);
      return resolveSwaggerSchema(refSchema, doc, nextSeen);
    }
    return { type: "object", className: refPath };
  }

  if (schema.allOf && Array.isArray(schema.allOf)) {
    const mergedProps: Record<string, any> = {};
    const mergedRequired: string[] = [];
    for (const sub of schema.allOf) {
      const detailed = resolveSwaggerSchema(sub, doc, seenRefs);
      if (detailed) {
        if (detailed.properties) {
          Object.assign(mergedProps, detailed.properties);
        }
        if (detailed.required) {
          mergedRequired.push(...detailed.required);
        }
      }
    }
    return {
      type: "object",
      properties: mergedProps,
      description: schema.description || "",
      required: mergedRequired.length ? mergedRequired : undefined
    };
  }

  if (schema.type === "array") {
    return {
      type: "array",
      items: resolveSwaggerSchema(schema.items, doc, seenRefs),
      description: schema.description || "",
      nullable: !!schema.nullable
    };
  }

  if (schema.type === "object" || schema.properties) {
    const properties: Record<string, any> = {};
    if (schema.properties) {
      for (const [propName, propObj] of Object.entries(schema.properties)) {
        properties[propName] = resolveSwaggerSchema(propObj, doc, seenRefs);
      }
    }
    return {
      type: "object",
      properties,
      description: schema.description || "",
      nullable: !!schema.nullable,
      required: schema.required || undefined,
      additionalProperties: schema.additionalProperties ? resolveSwaggerSchema(schema.additionalProperties === true ? { type: "string" } : schema.additionalProperties, doc, seenRefs) : undefined
    };
  }

  return {
    type: schema.type || "string",
    format: schema.format || "",
    nullable: !!schema.nullable,
    description: schema.description || "",
    enum: schema.enum || undefined,
    default: schema.default !== undefined ? schema.default : undefined,
    minLength: schema.minLength,
    maxLength: schema.maxLength,
    minimum: schema.minimum,
    maximum: schema.maximum,
    pattern: schema.pattern
  };
}
