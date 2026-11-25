/**
 * locale-deep-validator.ts
 * -
 * Deep locale audit engine for SCRIPE.
 *
 * Solves 3 fundamental problems the old validator couldn't handle:
 *
 * 1. STRUCTURAL KEY EXTRACTION -- Parses TS object literals recursively to
 *    build full dot-paths (e.g., "admin.role.assigned"), not just leaf names.
 *
 * 2. USAGE-VS-DEFINITION AUDIT -- Scans all source .ts/.tsx files for t("key")
 *    calls and cross-references them against every locale definition.
 *
 * 3. CROSS-MODULE AWARENESS -- Understands that the i18n registry merges all
 *    modules + core into a single flat namespace, so cross-module key usage
 *    is valid but worth flagging as an informational note.
 */

import { readFileSync, readdirSync, existsSync, type Dirent } from "fs";
import { join, relative } from "path";
import { traverseObject, walkForUsage, isLikelySharedKey } from "./locale-validator-helpers.js";
void relative; // used in locale-validator-helpers

// ── Public Types ──

export interface LocaleModuleRecord {
  /** Display name, e.g. "identity/admin" */
  name: string;
  enPath: string | null;
  arPath: string | null;
  /** Full dot-path keys extracted from EN file */
  enKeys: Set<string>;
  /** Full dot-path keys extracted from AR file */
  arKeys: Set<string>;
  /** Source directories (.ts/.tsx) belonging to this module */
  srcDirs: string[];
}

export interface UsageAuditResult {
  /** Key used in code that exists nowhere: not in this module, not in core or any other module */
  undefinedKeys: { key: string; file: string; line: number }[];
  /** Key used in this module's code but defined in a different module or core (cross-ref) */
  crossModuleRefs: { key: string; file: string; definedIn: string }[];
  /** Key defined in EN locale but never referenced in any source file */
  deadKeys: string[];
}

export interface ModuleAuditResult {
  name: string;
  /** EN keys missing from AR (dot-path accurate) */
  missingInAr: string[];
  /** AR keys not present in EN -- probably orphaned */
  extraInAr: string[];
  usage: UsageAuditResult;
}

export interface GlobalAuditResult {
  modules: ModuleAuditResult[];
  coreAudit: ModuleAuditResult | null;
  /** All keys across all modules (for resolving cross-module refs) */
  globalKeyMap: Map<string, string>; // key -> module name
}

// ── Key Extraction ──

/**
 * Parses a TypeScript locale file (exports `export const en = { ... }` or
 * `export const ar = { ... }`) and returns the full set of dot-path keys.
 *
 * Strategy: recursive descent over the object literal text, tracking brace
 * depth and accumulating the current key path prefix.
 *
 * Handles:
 * - Nested objects: `{ admin: { role: { assigned: "..." } } }` -> "admin.role.assigned"
 * - Quoted keys: `{ "message-templates": "..." }` -> "message-templates"
 * - Unquoted keys: `{ username: "..." }` -> "username"
 * - Mixed nesting depth
 *
 * Does NOT try to handle: computed keys, spread operators, template literals
 * as keys (not used in this codebase's locale files).
 */
export function extractDeepKeys(filePath: string): Set<string> {
  const keys = new Set<string>();
  if (!existsSync(filePath)) return keys;

  try {
    const content = readFileSync(filePath, "utf-8");
    // ── Find the exported object body  look for `export const en = {` or `export const ar = {` ──
    const startIdx = content.indexOf("= {");
    if (startIdx === -1) return keys;

    const objectBody = content.slice(startIdx + 2); // Start at `{`
    traverseObject(objectBody, "", keys);
  } catch {
    /* skip unreadable */
  }

  return keys;
}

/**
 * Recursively traverse an object literal string, building dot-path keys.
 *
 * @param text -- remaining string starting at `{`
 * @param prefix -- accumulated dot-path prefix (e.g., "admin.role")
 * @param out -- output set for collecting leaf keys
 * @returns -- number of characters consumed
 */
// All private traversal helpers are in ./locale-validator-helpers.ts


export function scanUsedKeys(
  dirs: string[]
): Map<string, { file: string; line: number }[]> {
  const usageMap = new Map<string, { file: string; line: number }[]>();

  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    walkForUsage(dir, usageMap, dir);
  }

  return usageMap;
}

// ── walkForUsage, extractUsageFromFile  locale-validator-helpers.ts ──

export function discoverModuleLocales(
  modulesDir: string,
  filterModule?: string
): LocaleModuleRecord[] {
  const results: LocaleModuleRecord[] = [];
  if (!existsSync(modulesDir)) return results;

  const walk = (dir: string, namePrefix: string) => {
    let entries: Dirent<string>[];
    try {
      entries = readdirSync(dir, { withFileTypes: true, encoding: "utf-8" });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const modPath = join(dir, entry.name);
      const modName = namePrefix ? `${namePrefix}/${entry.name}` : entry.name;

      if (filterModule && !modName.toLowerCase().includes(filterModule.toLowerCase())) {
        // Still recurse in case it's a parent category (e.g., "identity")
        walk(modPath, modName);
        continue;
      }

      // Look for locale files in `locales/` or `src/locales/`
      for (const locDir of [join(modPath, "locales"), join(modPath, "src", "locales")]) {
        if (!existsSync(locDir)) continue;

        let files: string[];
        try {
          files = readdirSync(locDir).filter((f) => f.endsWith(".ts") && !f.endsWith("index.ts"));
        } catch {
          continue;
        }

        const enFile = files.find((f) => f.endsWith(".en.ts"));
        const arFile = files.find((f) => f.endsWith(".ar.ts"));

        if (!enFile && !arFile) continue;

        const enPath = enFile ? join(locDir, enFile) : null;
        const arPath = arFile ? join(locDir, arFile) : null;

        // Determine source directories for this module
        const srcDirs: string[] = [];
        const srcDir = join(modPath, "src");
        if (existsSync(srcDir)) srcDirs.push(srcDir);
        // Also include the module root for any top-level .ts files
        srcDirs.push(modPath);

        results.push({
          name: modName,
          enPath,
          arPath,
          enKeys: enPath ? extractDeepKeys(enPath) : new Set(),
          arKeys: arPath ? extractDeepKeys(arPath) : new Set(),
          srcDirs,
        });
      }

      // Recurse into submodules
      walk(modPath, modName);
    }
  };

  walk(modulesDir, "");
  return results;
}

// ── Full Module Audit ──

/**
 * Audit a single module's locale parity + usage vs definition.
 *
 * @param mod -- the module locale record
 * @param globalKeyMap -- flat map of all defined keys -> module name (for resolving cross-refs)
 * @param allSourceDirs -- additional dirs to include in usage scan (e.g., core/ui for core audit)
 */

export function auditModule(
  mod: LocaleModuleRecord,
  globalKeyMap: Map<string, string>,
  allSourceDirs: string[] = []
): ModuleAuditResult {
  // ── Parity Check ──
  const missingInAr = [...mod.enKeys].filter((k) => !mod.arKeys.has(k));
  const extraInAr = [...mod.arKeys].filter((k) => !mod.enKeys.has(k));

  // ── Usage Scan ──
  const dirsToScan = [...mod.srcDirs, ...allSourceDirs];
  const usageMap = scanUsedKeys(dirsToScan);

  const undefinedKeys: { key: string; file: string; line: number }[] = [];
  const crossModuleRefs: { key: string; file: string; definedIn: string }[] = [];
  const usedKeysSet = new Set<string>();

  for (const [key, locations] of usageMap) {
    usedKeysSet.add(key);

    if (mod.enKeys.has(key) || mod.arKeys.has(key)) {
      // ── Defined in this module  fine ──
      continue;
    }

    const definedIn = globalKeyMap.get(key);

    if (definedIn) {
      // ── Defined in another module or core  cross-module reference ──
      for (const loc of locations) {
        crossModuleRefs.push({ key, file: loc.file, definedIn });
      }
    } else {
      // ── Not defined anywhere  truly missing ──
      for (const loc of locations) {
        undefinedKeys.push({ key, file: loc.file, line: loc.line });
      }
    }
  }

  // Dead keys: defined in EN but never referenced in any source file
  const deadKeys = [...mod.enKeys].filter(
    (k) => !usedKeysSet.has(k) && !isLikelySharedKey(k)
  );

  return {
    name: mod.name,
    missingInAr,
    extraInAr,
    usage: { undefinedKeys, crossModuleRefs, deadKeys },
  };
}

/**
 * Heuristic: some keys are used in shared components or consumed indirectly.
 * Skip flagging as "dead" if the top-level namespace looks like it belongs
 * to a shared/core concern (like `common`, `errors`, `table`, etc.).
 * This prevents false positives for core locale keys.
 */
// ── isLikelySharedKey  locale-validator-helpers.ts ──

export function buildGlobalKeyMap(
  modules: LocaleModuleRecord[],
  coreEnPath: string | null,
  coreArPath: string | null
): Map<string, string> {
  const globalMap = new Map<string, string>();

  // Register core keys first
  if (coreEnPath) {
    for (const key of extractDeepKeys(coreEnPath)) {
      globalMap.set(key, "core");
    }
  }
  if (coreArPath) {
    for (const key of extractDeepKeys(coreArPath)) {
      if (!globalMap.has(key)) globalMap.set(key, "core");
    }
  }

  // Register module keys
  for (const mod of modules) {
    for (const key of mod.enKeys) {
      if (!globalMap.has(key)) globalMap.set(key, mod.name);
    }
    for (const key of mod.arKeys) {
      if (!globalMap.has(key)) globalMap.set(key, mod.name);
    }
  }

  return globalMap;
}

// ── Docs Locale Validation ──

export interface DocsLocaleDiff {
  module: string;
  lang: string;
  missingKeys: string[];
}

/**
 * Validate docs module locale files (7-language support).
 * Supports both subdirectories ({section}/{lang}.ts) and flat files ({section}.{lang}.ts).
 */
export function validateDocsLocales(localesDir: string, langs: string[] = ["ar"]): DocsLocaleDiff[] {
  const diffs: DocsLocaleDiff[] = [];

  for (const subdir of ["pages", "comm-pages"]) {
    const pagesDir = join(localesDir, subdir);
    if (!existsSync(pagesDir)) continue;

    let entries: Dirent[];
    try {
      entries = readdirSync(pagesDir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (entry.isDirectory()) {
        const section = entry.name;
        const enPath = join(pagesDir, section, "en.ts");
        if (!existsSync(enPath)) continue;

        const enKeys = extractDeepKeys(enPath);

        for (const lang of langs) {
          const langPath = join(pagesDir, section, `${lang}.ts`);
          if (!existsSync(langPath)) {
            diffs.push({
              module: `docs/${subdir}/${section}`,
              lang,
              missingKeys: [...enKeys],
            });
          } else {
            const langKeys = extractDeepKeys(langPath);
            const missing = [...enKeys].filter((k) => !langKeys.has(k));
            if (missing.length > 0) {
              diffs.push({
                module: `docs/${subdir}/${section}`,
                lang,
                missingKeys: missing,
              });
            }
          }
        }
      } else if (entry.name.endsWith(".en.ts")) {
        const section = entry.name.replace(".en.ts", "");
        const enKeys = extractDeepKeys(join(pagesDir, entry.name));

        for (const lang of langs) {
          const langPath = join(pagesDir, `${section}.${lang}.ts`);
          if (!existsSync(langPath)) {
            diffs.push({
              module: `docs/${subdir}/${section}`,
              lang,
              missingKeys: [...enKeys],
            });
          } else {
            const langKeys = extractDeepKeys(langPath);
            const missing = [...enKeys].filter((k) => !langKeys.has(k));
            if (missing.length > 0) {
              diffs.push({
                module: `docs/${subdir}/${section}`,
                lang,
                missingKeys: missing,
              });
            }
          }
        }
      }
    }
  }

  return diffs;
}
