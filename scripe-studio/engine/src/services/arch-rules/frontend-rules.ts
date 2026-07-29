/**
 * SCRIPE Architecture Compliance Auditor — Frontend Rules
 * 
 * 19 rules checking clean architecture compliance:
 *   - Structure: folders exist (quick)
 *   - Imports: no forbidden cross-layer imports (standard)
 *   - Patterns: class shapes, DI usage, barrel exports (deep)
 *   - Locales: EN/AR files exist, parity, and no masked missing keys (quick/standard/deep)
 */

import { existsSync, readFileSync, readdirSync } from "fs";
import { join, relative } from "path";

// ── Types ─────────────────────────────────────────────

export interface Violation {
  id: string;
  severity: "critical" | "warning" | "info";
  module: string;
  feature?: string;
  rule: string;
  message: string;
  file?: string;
  line?: number;
  expected?: string;
  actual?: string;
  fix?: string;
}

export type Depth = "quick" | "standard" | "deep";

export interface FrontendFeatureContext {
  module: string;
  feature: string;
  featurePath: string;       // absolute path to feature root (has src/ inside)
  srcPath: string;           // absolute path to src/
  depth: Depth;
  scripeRoot: string;
}

export interface FrontendRule {
  id: string;
  name: string;
  severity: "critical" | "warning" | "info";
  depth: Depth;
  check(ctx: FrontendFeatureContext): Violation[];
}

// ── Helpers ───────────────────────────────────────────

function dirExists(base: string, ...segments: string[]): boolean {
  return existsSync(join(base, ...segments));
}

function listFiles(dir: string, exts: string[] = [".ts", ".tsx"]): string[] {
  if (!existsSync(dir)) return [];
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter(e => e.isFile() && exts.some(ext => e.name.endsWith(ext)))
      .map(e => e.name);
  } catch { return []; }
}

function readFileSafe(filePath: string): string | null {
  try { return readFileSync(filePath, "utf-8"); } catch { return null; }
}

function relPath(scripeRoot: string, absPath: string): string {
  return relative(scripeRoot, absPath).replace(/\\/g, "/");
}

function findLinesMatching(content: string, pattern: RegExp): { line: number; text: string }[] {
  const matches: { line: number; text: string }[] = [];
  const lines = content.split("\n");
  for (let i = 0; i < lines.length; i++) {
    if (pattern.test(lines[i])) {
      matches.push({ line: i + 1, text: lines[i].trim() });
    }
  }
  return matches;
}

function collectAllFiles(dir: string, exts: string[] = [".ts", ".tsx"]): { name: string; path: string }[] {
  if (!existsSync(dir)) return [];
  const results: { name: string; path: string }[] = [];
  try {
    const entries = readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const full = join(dir, entry.name);
      if (entry.isDirectory() && !entry.name.startsWith(".") && entry.name !== "node_modules") {
        results.push(...collectAllFiles(full, exts));
      } else if (entry.isFile() && exts.some(ext => entry.name.endsWith(ext))) {
        results.push({ name: entry.name, path: full });
      }
    }
  } catch {}
  return results;
}

// ── Depth gate ────────────────────────────────────────

const DEPTH_ORDER: Record<Depth, number> = { quick: 0, standard: 1, deep: 2 };

function shouldRun(ruleDepth: Depth, scanDepth: Depth): boolean {
  return DEPTH_ORDER[scanDepth] >= DEPTH_ORDER[ruleDepth];
}

// ── Utility module detection ──────────────────────
// Modules that only have presentation/ (no domain/ or data/) are "presentation-only"
// modules (e.g., auth/core, auth/signin). They don't need the full CRUD stack.

function isPresentationOnlyModule(srcPath: string): boolean {
  const hasDomain = dirExists(srcPath, "domain");
  const hasData = dirExists(srcPath, "data");
  // If it has NEITHER domain NOR data layers, it's presentation-only
  if (!hasDomain && !hasData) return true;
  return false;
}

// Some categories contain utility/page modules that don't follow CRUD patterns
const UTILITY_MODULE_CATEGORIES = ["auth", "docs"];

function isUtilityModule(ctx: FrontendFeatureContext): boolean {
  // If the module category is a known utility category AND the feature has no domain layer, skip CRUD checks
  const category = ctx.module.split("/")[0] ?? ctx.module;
  if (UTILITY_MODULE_CATEGORIES.includes(category) && !dirExists(ctx.srcPath, "domain", "entities")) {
    return true;
  }
  return isPresentationOnlyModule(ctx.srcPath);
}

// ── Rule Definitions ──────────────────────────────────

const FE_001: FrontendRule = {
  id: "FE-001", name: "Entity class exists", severity: "warning", depth: "quick",
  check(ctx) {
    if (isUtilityModule(ctx)) return []; // Utility modules don't need entities
    const dir = join(ctx.srcPath, "domain", "entities");
    if (!dirExists(ctx.srcPath, "domain", "entities") || listFiles(dir).length === 0) {
      return [{ id: this.id, severity: this.severity, module: ctx.module, feature: ctx.feature,
        rule: this.name, message: "Missing domain/entities/ directory or no entity files found",
        expected: "At least one entity class in domain/entities/",
        fix: "Create an entity class with constructor(data), getters, and copyWith()" }];
    }
    return [];
  },
};

const FE_002: FrontendRule = {
  id: "FE-002", name: "IService interface exists", severity: "warning", depth: "quick",
  check(ctx) {
    if (isUtilityModule(ctx)) return [];
    const dir = join(ctx.srcPath, "domain", "interfaces");
    if (!dirExists(ctx.srcPath, "domain", "interfaces")) {
      return [{ id: this.id, severity: this.severity, module: ctx.module, feature: ctx.feature,
        rule: this.name, message: "Missing domain/interfaces/ directory",
        expected: "IService contract in domain/interfaces/",
        fix: "Create an IService interface defining the service contract" }];
    }
    const files = listFiles(dir);
    const hasService = files.some(f => /I\w*Service/i.test(f));
    if (!hasService) {
      return [{ id: this.id, severity: this.severity, module: ctx.module, feature: ctx.feature,
        rule: this.name, message: "No IService interface found in domain/interfaces/",
        expected: "At least one I*Service.ts file",
        fix: "Create an IService interface (e.g., IAdminService.ts)" }];
    }
    return [];
  },
};

const FE_003: FrontendRule = {
  id: "FE-003", name: "IRepository interface exists", severity: "warning", depth: "quick",
  check(ctx) {
    if (isUtilityModule(ctx)) return [];
    const dir = join(ctx.srcPath, "domain", "interfaces");
    if (!existsSync(dir)) return []; // Already caught by FE-002
    const files = listFiles(dir);
    const hasRepo = files.some(f => /I\w*Repository/i.test(f));
    if (!hasRepo) {
      return [{ id: this.id, severity: this.severity, module: ctx.module, feature: ctx.feature,
        rule: this.name, message: "No IRepository interface found in domain/interfaces/",
        expected: "At least one I*Repository.ts file",
        fix: "Create an IRepository interface (e.g., IAdminRepository.ts)" }];
    }
    return [];
  },
};

const FE_004: FrontendRule = {
  id: "FE-004", name: "Data models exist", severity: "warning", depth: "quick",
  check(ctx) {
    if (isUtilityModule(ctx)) return [];
    const dir = join(ctx.srcPath, "data", "models");
    if (!dirExists(ctx.srcPath, "data", "models") || listFiles(dir).length === 0) {
      return [{ id: this.id, severity: this.severity, module: ctx.module, feature: ctx.feature,
        rule: this.name, message: "Missing data/models/ directory or no model files",
        expected: "Raw DTO/model types in data/models/",
        fix: "Create model types matching backend response shapes" }];
    }
    return [];
  },
};

const FE_005: FrontendRule = {
  id: "FE-005", name: "Mapper exists", severity: "warning", depth: "quick",
  check(ctx) {
    if (isUtilityModule(ctx)) return [];
    const dir = join(ctx.srcPath, "data", "mappers");
    if (!dirExists(ctx.srcPath, "data", "mappers") || listFiles(dir).length === 0) {
      return [{ id: this.id, severity: this.severity, module: ctx.module, feature: ctx.feature,
        rule: this.name, message: "Missing data/mappers/ directory or no mapper files",
        expected: "Mapper class with static toEntity() method",
        fix: "Create a mapper that converts DTOs to domain entities" }];
    }
    return [];
  },
};

const FE_006: FrontendRule = {
  id: "FE-006", name: "Service implementation exists", severity: "warning", depth: "quick",
  check(ctx) {
    if (isUtilityModule(ctx)) return [];
    const dir = join(ctx.srcPath, "data", "services");
    if (!dirExists(ctx.srcPath, "data", "services") || listFiles(dir).length === 0) {
      return [{ id: this.id, severity: this.severity, module: ctx.module, feature: ctx.feature,
        rule: this.name, message: "Missing data/services/ directory or no service files",
        expected: "Service class implementing IService",
        fix: "Create a service class that makes HTTP calls via IApiService" }];
    }
    return [];
  },
};

const FE_007: FrontendRule = {
  id: "FE-007", name: "Repository implementation exists", severity: "warning", depth: "quick",
  check(ctx) {
    if (isUtilityModule(ctx)) return [];
    const dir = join(ctx.srcPath, "data", "repositories");
    if (!dirExists(ctx.srcPath, "data", "repositories") || listFiles(dir).length === 0) {
      return [{ id: this.id, severity: this.severity, module: ctx.module, feature: ctx.feature,
        rule: this.name, message: "Missing data/repositories/ directory or no repository files",
        expected: "Repository class implementing IRepository",
        fix: "Create a repository that wraps service + mapper" }];
    }
    return [];
  },
};

const FE_008: FrontendRule = {
  id: "FE-008", name: "ViewModel hook exists", severity: "warning", depth: "quick",
  check(ctx) {
    if (isUtilityModule(ctx)) return []; // Utility modules may have viewmodels but don't require them
    const dir = join(ctx.srcPath, "presentation", "viewmodels");
    if (!dirExists(ctx.srcPath, "presentation", "viewmodels") || listFiles(dir).length === 0) {
      return [{ id: this.id, severity: this.severity, module: ctx.module, feature: ctx.feature,
        rule: this.name, message: "Missing presentation/viewmodels/ or no viewmodel hooks",
        expected: "At least one use*ViewModel.ts hook",
        fix: "Create a viewmodel hook that uses the repository via DI container" }];
    }
    return [];
  },
};

const FE_009: FrontendRule = {
  id: "FE-009", name: "View component exists", severity: "warning", depth: "quick",
  check(ctx) {
    if (isUtilityModule(ctx)) return [];
    const dir = join(ctx.srcPath, "presentation", "views");
    if (!dirExists(ctx.srcPath, "presentation", "views") || listFiles(dir).length === 0) {
      return [{ id: this.id, severity: this.severity, module: ctx.module, feature: ctx.feature,
        rule: this.name, message: "Missing presentation/views/ or no view components",
        expected: "At least one *View.tsx component",
        fix: "Create a view component that uses the viewmodel hook" }];
    }
    return [];
  },
};

const FE_010: FrontendRule = {
  id: "FE-010", name: "Entity has constructor + copyWith", severity: "warning", depth: "deep",
  check(ctx) {
    if (!shouldRun(this.depth, ctx.depth)) return [];
    const dir = join(ctx.srcPath, "domain", "entities");
    const files = collectAllFiles(dir);
    const violations: Violation[] = [];
    for (const file of files) {
      // Skip barrel exports, request DTOs, and non-entity files
      if (file.name === "index.ts" || /Requests?\.ts$/i.test(file.name)) continue;
      const content = readFileSafe(file.path);
      if (!content) continue;
      // Skip files that are just type/interface exports (no class)
      if (!content.includes("class ")) continue;
      if (!content.includes("constructor(") && !content.includes("constructor (")) {
        violations.push({ id: this.id, severity: this.severity, module: ctx.module, feature: ctx.feature,
          rule: this.name, message: `Entity "${file.name}" missing constructor(data) pattern`,
          file: relPath(ctx.scripeRoot, file.path),
          fix: "Add constructor(private readonly data: EntityData) with getters" });
      }
      if (!content.includes("copyWith")) {
        violations.push({ id: this.id, severity: this.severity, module: ctx.module, feature: ctx.feature,
          rule: this.name, message: `Entity "${file.name}" missing copyWith() method`,
          file: relPath(ctx.scripeRoot, file.path),
          fix: "Add copyWith(updates: Partial<EntityData>): Entity method" });
      }
    }
    return violations;
  },
};

const FE_011: FrontendRule = {
  id: "FE-011", name: "ViewModel never imports IApiService", severity: "critical", depth: "standard",
  check(ctx) {
    if (!shouldRun(this.depth, ctx.depth)) return [];
    // Auth modules are allowed to import api-factory for core auth flows (SSO, tenant resolution)
    const category = ctx.module.split("/")[0] ?? ctx.module;
    if (UTILITY_MODULE_CATEGORIES.includes(category)) return [];
    const dir = join(ctx.srcPath, "presentation", "viewmodels");
    const files = collectAllFiles(dir);
    const violations: Violation[] = [];
    const forbidden = [/IApiService/i, /getModuleApiService/i, /api-factory/i, /api\.interface/i];
    for (const file of files) {
      const content = readFileSafe(file.path);
      if (!content) continue;
      for (const pattern of forbidden) {
        const matches = findLinesMatching(content, pattern);
        for (const match of matches) {
          violations.push({ id: this.id, severity: this.severity, module: ctx.module, feature: ctx.feature,
            rule: this.name, message: `ViewModel imports forbidden: ${match.text}`,
            file: relPath(ctx.scripeRoot, file.path), line: match.line,
            expected: "Import from DI container or repository only",
            actual: match.text,
            fix: "Use the DI container to get the repository instead of importing API services directly" });
        }
      }
    }
    return violations;
  },
};

const FE_012: FrontendRule = {
  id: "FE-012", name: "View never imports data layer", severity: "critical", depth: "standard",
  check(ctx) {
    if (!shouldRun(this.depth, ctx.depth)) return [];
    const viewsDir = join(ctx.srcPath, "presentation", "views");
    const componentsDir = join(ctx.srcPath, "presentation", "components");
    const files = [...collectAllFiles(viewsDir), ...collectAllFiles(componentsDir)];
    const violations: Violation[] = [];
    const forbidden = [/from\s+["'].*data\/models/i, /from\s+["'].*data\/services/i];
    for (const file of files) {
      const content = readFileSafe(file.path);
      if (!content) continue;
      for (const pattern of forbidden) {
        const matches = findLinesMatching(content, pattern);
        for (const match of matches) {
          violations.push({ id: this.id, severity: this.severity, module: ctx.module, feature: ctx.feature,
            rule: this.name, message: `View/Component imports data layer directly: ${match.text}`,
            file: relPath(ctx.scripeRoot, file.path), line: match.line,
            expected: "Use domain entities only in presentation layer",
            actual: match.text,
            fix: "Import entity types from domain/entities/ instead of data models" });
        }
      }
    }
    return violations;
  },
};

const FE_013: FrontendRule = {
  id: "FE-013", name: "Service takes IApiService in constructor", severity: "warning", depth: "deep",
  check(ctx) {
    if (!shouldRun(this.depth, ctx.depth)) return [];
    const dir = join(ctx.srcPath, "data", "services");
    const files = collectAllFiles(dir);
    const violations: Violation[] = [];
    for (const file of files) {
      if (file.name === "index.ts") continue;
      const content = readFileSafe(file.path);
      if (!content) continue;
      // Check for constructor that takes IApiService
      if (content.includes("class") && !content.includes("IApiService")) {
        violations.push({ id: this.id, severity: this.severity, module: ctx.module, feature: ctx.feature,
          rule: this.name, message: `Service "${file.name}" doesn't take IApiService in constructor`,
          file: relPath(ctx.scripeRoot, file.path),
          expected: "constructor(private readonly api: IApiService)",
          fix: "Inject IApiService via constructor for all HTTP calls" });
      }
      // Check for direct axios/fetch usage
      const directHttp = [/import.*from\s+["']axios["']/i, /\bfetch\s*\(/];
      for (const pattern of directHttp) {
        const matches = findLinesMatching(content, pattern);
        for (const match of matches) {
          violations.push({ id: this.id, severity: this.severity, module: ctx.module, feature: ctx.feature,
            rule: this.name, message: `Service uses raw HTTP client instead of IApiService`,
            file: relPath(ctx.scripeRoot, file.path), line: match.line,
            actual: match.text,
            fix: "Use this.api.get/post/put/delete instead of direct axios/fetch" });
        }
      }
    }
    return violations;
  },
};

const FE_014: FrontendRule = {
  id: "FE-014", name: "Feature registered in DI container", severity: "warning", depth: "deep",
  check(ctx) {
    if (!shouldRun(this.depth, ctx.depth)) return [];
    // Find the parent module's di.ts
    const featureRoot = ctx.featurePath;
    // Walk up to find di.ts (could be one or two levels up)
    const parentDir = join(featureRoot, "..");
    const grandparentDir = join(featureRoot, "..", "..");
    let diPath: string | null = null;
    if (existsSync(join(parentDir, "di.ts"))) diPath = join(parentDir, "di.ts");
    else if (existsSync(join(grandparentDir, "di.ts"))) diPath = join(grandparentDir, "di.ts");

    if (!diPath) return []; // No DI file found at module level — skip

    const content = readFileSafe(diPath);
    if (!content) return [];

    // Check if the feature name is mentioned in the DI container
    const featureName = ctx.feature.toLowerCase();
    if (!content.toLowerCase().includes(featureName)) {
      return [{ id: this.id, severity: this.severity, module: ctx.module, feature: ctx.feature,
        rule: this.name, message: `Feature "${ctx.feature}" not found in DI container`,
        file: relPath(ctx.scripeRoot, diPath),
        fix: `Register ${ctx.feature} service + repository in the DI container` }];
    }
    return [];
  },
};

const FE_015: FrontendRule = {
  id: "FE-015", name: "Barrel export exists", severity: "info", depth: "standard",
  check(ctx) {
    if (!shouldRun(this.depth, ctx.depth)) return [];
    const indexPath = join(ctx.featurePath, "index.ts");
    if (!existsSync(indexPath)) {
      return [{ id: this.id, severity: this.severity, module: ctx.module, feature: ctx.feature,
        rule: this.name, message: `No barrel export (index.ts) at feature root`,
        expected: "index.ts with public API exports",
        fix: "Create index.ts exporting entities, interfaces, and presentation components" }];
    }
    return [];
  },
};

const FE_016: FrontendRule = {
  id: "FE-016", name: "Mapper has toEntity with null-coalescing", severity: "info", depth: "deep",
  check(ctx) {
    if (!shouldRun(this.depth, ctx.depth)) return [];
    const dir = join(ctx.srcPath, "data", "mappers");
    const files = collectAllFiles(dir);
    const violations: Violation[] = [];
    for (const file of files) {
      if (file.name === "index.ts") continue;
      const content = readFileSafe(file.path);
      if (!content) continue;
      if (!content.includes("toEntity")) {
        violations.push({ id: this.id, severity: this.severity, module: ctx.module, feature: ctx.feature,
          rule: this.name, message: `Mapper "${file.name}" missing static toEntity() method`,
          file: relPath(ctx.scripeRoot, file.path),
          fix: "Add static toEntity(dto: Model): Entity method" });
      }
      if (content.includes("toEntity") && !content.includes("??") && !content.includes("|| ")) {
        violations.push({ id: this.id, severity: this.severity, module: ctx.module, feature: ctx.feature,
          rule: this.name, message: `Mapper "${file.name}" toEntity() lacks null-coalescing`,
          file: relPath(ctx.scripeRoot, file.path),
          fix: "Use ?? or || to provide defaults for nullable DTO fields" });
      }
    }
    return violations;
  },
};

const FE_017: FrontendRule = {
  id: "FE-017", name: "Module locale files exist", severity: "warning", depth: "quick",
  check(ctx) {
    // Check that both EN and AR locale files exist for feature modules
    if (isUtilityModule(ctx)) return [];

    // Look for locale files under the feature or module path
    const localeDirs = [
      join(ctx.featurePath, "locales"),
      join(ctx.featurePath, "src", "locales"),
      join(ctx.featurePath, "..", "locales"),
    ];

    let enFile: string | null = null;
    let arFile: string | null = null;

    for (const dir of localeDirs) {
      if (!existsSync(dir)) continue;
      try {
        const files = readdirSync(dir).filter(f => f.endsWith(".ts") && !f.endsWith("index.ts"));
        const en = files.find(f => f.endsWith(".en.ts"));
        const ar = files.find(f => f.endsWith(".ar.ts"));
        if (en) enFile = join(dir, en);
        if (ar) arFile = join(dir, ar);
      } catch { continue; }
    }

    // Only flag if the feature has presentation/views (actual UI code) but no locale
    const hasViews = dirExists(ctx.srcPath, "presentation", "views");
    if (!hasViews) return [];

    const violations: Violation[] = [];
    if (!enFile) {
      violations.push({
        id: this.id, severity: this.severity, module: ctx.module, feature: ctx.feature,
        rule: this.name,
        message: "No EN locale file found — translations will fall back to raw key strings",
        expected: "locales/{feature}.en.ts",
        fix: "Create a locale file with all UI text keys"
      });
    }
    if (!arFile) {
      violations.push({
        id: this.id, severity: this.severity, module: ctx.module, feature: ctx.feature,
        rule: this.name,
        message: "No AR locale file found — Arabic users will see raw key strings",
        expected: "locales/{feature}.ar.ts",
        fix: "Create the AR locale file with translations for all EN keys"
      });
    }
    return violations;
  },
};

const FE_018: FrontendRule = {
  id: "FE-018", name: "EN↔AR locale parity", severity: "warning", depth: "standard",
  check(ctx) {
    if (!shouldRun(this.depth, ctx.depth)) return [];

    // Find locale files
    const localeDirs = [
      join(ctx.featurePath, "locales"),
      join(ctx.featurePath, "src", "locales"),
    ];

    let enPath: string | null = null;
    let arPath: string | null = null;

    for (const dir of localeDirs) {
      if (!existsSync(dir)) continue;
      try {
        const files = readdirSync(dir).filter(f => f.endsWith(".ts") && !f.endsWith("index.ts"));
        const en = files.find(f => f.endsWith(".en.ts"));
        const ar = files.find(f => f.endsWith(".ar.ts"));
        if (en) enPath = join(dir, en);
        if (ar) arPath = join(dir, ar);
      } catch { continue; }
    }

    if (!enPath || !arPath) return []; // Already caught by FE-017

    // Use recursive key counting instead of flat regex
    function countNestedKeys(content: string): number {
      // Count quoted string values (actual leaf values)
      const leafMatches = content.match(/:\s*["'`][^"'`]*["'`]/g);
      return leafMatches ? leafMatches.length : 0;
    }

    const enContent = readFileSafe(enPath) ?? "";
    const arContent = readFileSafe(arPath) ?? "";
    const enCount = countNestedKeys(enContent);
    const arCount = countNestedKeys(arContent);

    if (enCount === 0) return []; // Empty file — no keys to compare

    const diff = Math.abs(enCount - arCount);
    const diffPercent = (diff / enCount) * 100;

    if (diffPercent > 5) {
      return [{
        id: this.id, severity: this.severity, module: ctx.module, feature: ctx.feature,
        rule: this.name,
        message: `AR locale has ~${diff} fewer string values than EN (${arCount} vs ${enCount})`,
        file: relPath(ctx.scripeRoot, arPath),
        expected: `~${enCount} string values`,
        actual: `${arCount} string values`,
        fix: "Run: scripe validate-locales --fix to auto-add missing AR keys with [MISSING] placeholders"
      }];
    }
    return [];
  },
};

const FE_019: FrontendRule = {
  id: "FE-019", name: "No t() fallback masking missing keys", severity: "info", depth: "deep",
  check(ctx) {
    if (!shouldRun(this.depth, ctx.depth)) return [];

    // Detect `t("key") || "hardcoded fallback"` pattern which silently masks missing locale keys
    const presentationDir = join(ctx.srcPath, "presentation");
    if (!existsSync(presentationDir)) return [];

    const files = collectAllFiles(presentationDir);
    const violations: Violation[] = [];

    for (const file of files) {
      const content = readFileSafe(file.path);
      if (!content) continue;

      // Pattern: t("key") || "string" or t("key") || `string`
      const maskingPattern = /t\(\s*["'`][^"'`]+["'`]\s*\)\s*\|\|\s*["'`]/g;
      const matches = findLinesMatching(content, maskingPattern);

      if (matches.length > 3) {
        // Only flag if there are multiple occurrences (one or two is acceptable for critical UI)
        violations.push({
          id: this.id, severity: this.severity, module: ctx.module, feature: ctx.feature,
          rule: this.name,
          message: `${matches.length} t() calls use fallback strings — missing locale keys are silently masked`,
          file: relPath(ctx.scripeRoot, file.path),
          expected: "t() calls without || fallback (all keys should be defined in locale files)",
          fix: "Run: scripe validate-locales --missing to find all undefined keys, then add them to locale files"
        });
      }
    }
    return violations;
  },
};

// ── Export All Rules ──────────────────────────────────

export const FRONTEND_RULES: FrontendRule[] = [
  FE_001, FE_002, FE_003, FE_004, FE_005, FE_006, FE_007, FE_008, FE_009,
  FE_010, FE_011, FE_012, FE_013, FE_014, FE_015, FE_016,
  FE_017, FE_018, FE_019,
];

// ── Feature Discovery ─────────────────────────────────

export interface DiscoveredFeature {
  module: string;
  feature: string;
  featurePath: string;
  srcPath: string;
}

/**
 * Auto-discover all frontend features by scanning SCRIPE-Frontend/src/modules/
 * Handles both patterns:
 *   - Direct: modules/{mod}/src/ (single feature = module itself)
 *   - Multi-submodule: modules/{mod}/{sub}/src/
 */
export function discoverFrontendFeatures(scripeRoot: string, opts?: {
  modules?: string[];
  exclude?: string[];
  features?: string[];
}): DiscoveredFeature[] {
  const modulesDir = join(scripeRoot, "SCRIPE-Frontend", "src", "modules");
  if (!existsSync(modulesDir)) return [];

  const results: DiscoveredFeature[] = [];
  const defaultExclude = ["_template"];

  try {
    const scanDir = (dir: string, isTopLevel: boolean) => {
      const entries = readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory() || entry.name.startsWith(".") || entry.name === "node_modules") continue;
        const entryPath = join(dir, entry.name);
        
        const isModule = existsSync(join(entryPath, "di.ts")) || 
                         existsSync(join(entryPath, "src")) || 
                         existsSync(join(entryPath, "index.ts"));
                         
        if (isModule) {
          const modName = entry.name;
          // Apply exclusions
          if ((opts?.exclude ?? defaultExclude).includes(modName)) continue;
          if (opts?.modules && !opts.modules.includes(modName)) continue;

          // Check for direct src/ pattern (module is itself a feature)
          const directSrc = join(entryPath, "src");
          if (existsSync(directSrc) && (existsSync(join(directSrc, "domain")) || existsSync(join(directSrc, "data")) || existsSync(join(directSrc, "presentation")))) {
            if (!opts?.features || opts.features.includes(`${modName}/${modName}`) || opts.features.includes(modName)) {
              results.push({ module: modName, feature: modName, featurePath: entryPath, srcPath: directSrc });
            }
          }

          // Check for multi-submodule pattern
          try {
            const subEntries = readdirSync(entryPath, { withFileTypes: true });
            for (const sub of subEntries) {
              if (!sub.isDirectory() || sub.name === "src" || sub.name === "locales" || sub.name === "node_modules" || sub.name.startsWith(".")) continue;
              const subSrc = join(entryPath, sub.name, "src");
              if (existsSync(subSrc)) {
                if (!opts?.features || opts.features.includes(`${modName}/${sub.name}`) || opts.features.includes(sub.name)) {
                  results.push({ module: modName, feature: sub.name, featurePath: join(entryPath, sub.name), srcPath: subSrc });
                }
              }
            }
          } catch {}
        } else {
          // Recurse once if at top level (workspace directory)
          if (isTopLevel) {
            scanDir(entryPath, false);
          }
        }
      }
    };
    
    scanDir(modulesDir, true);
  } catch {}

  return results;
}

/** Run all applicable frontend rules against a single feature */
export function auditFrontendFeature(
  feature: DiscoveredFeature,
  depth: Depth,
  scripeRoot: string,
  ruleFilter?: string[],
): Violation[] {
  const ctx: FrontendFeatureContext = {
    module: feature.module,
    feature: feature.feature,
    featurePath: feature.featurePath,
    srcPath: feature.srcPath,
    depth,
    scripeRoot,
  };

  const violations: Violation[] = [];
  for (const rule of FRONTEND_RULES) {
    if (ruleFilter && !ruleFilter.includes(rule.id)) continue;
    if (!shouldRun(rule.depth, depth)) continue;
    violations.push(...rule.check(ctx));
  }
  return violations;
}
