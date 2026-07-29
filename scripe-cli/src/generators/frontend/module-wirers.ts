/**
 * Frontend Module & Feature Auto-Wirers
 * Shared between frontend/module-generator.ts and frontend/feature-generator.ts.
 *
 * - wireDIContainer     → wires Service + Repository into module's di.ts
 * - wirePermissionsTs   → adds permissions to permissions.ts (module-level)
 * - wireEntityPermissions → adds permissions to permissions.ts (feature-level)
 * - wireModuleRegistry  → registers module locale imports in module-registry.ts
 */

import { writeFileSync, readFileSync, existsSync } from "fs";
import { join } from "path";
import { readFile } from "../../utils/file-ops.js";
import type { NamingContext } from "../../utils/naming.js";

// ─── DI Container (di.ts) ─────────────────────────────────────────────────────

/**
 * Wire the new entity Service + Repository into the module's DI container (di.ts).
 */
export function wireDIContainer(moduleDir: string, module: NamingContext, entity: NamingContext): void {
  const diPath = join(moduleDir, "di.ts");
  let content = readFile(diPath);

  const repoName = `${entity.camelName}Repository`;
  const serviceName = `${entity.camelName}Service`;
  if (content.includes(repoName)) return;

  const serviceImport = `import { ${entity.name}Service } from "./${entity.kebabName}/src/data/services/${entity.name}Service";`;
  const repoImport = `import { ${entity.name}Repository } from "./${entity.kebabName}/src/data/repositories/${entity.name}Repository";`;
  const iServiceImport = `import type { I${entity.name}Service } from "./${entity.kebabName}/src/domain/interfaces/I${entity.name}Service";`;
  const iRepoImport = `import type { I${entity.name}Repository } from "./${entity.kebabName}/src/domain/interfaces/I${entity.name}Repository";`;

  const lastImport = content.lastIndexOf("import ");
  const endOfImportLine = content.indexOf("\n", lastImport);
  if (endOfImportLine !== -1) {
    content =
      content.slice(0, endOfImportLine + 1) +
      "\n// " + entity.name + "\n" +
      serviceImport + "\n" +
      repoImport + "\n" +
      iServiceImport + "\n" +
      iRepoImport + "\n" +
      content.slice(endOfImportLine + 1);
  }

  const containerInterface = content.indexOf("Container {");
  if (containerInterface !== -1) {
    const closingBrace = content.indexOf("}", containerInterface);
    if (closingBrace !== -1) {
      content =
        content.slice(0, closingBrace) +
        `  // ${entity.name}\n` +
        `  ${serviceName}: I${entity.name}Service;\n` +
        `  ${repoName}: I${entity.name}Repository;\n` +
        content.slice(closingBrace);
    }
  }

  const containerCreation = content.indexOf("_container = {");
  if (containerCreation !== -1) {
    const containerLine = content.lastIndexOf("\n", containerCreation);
    const serviceCreation = `      const ${serviceName} = new ${entity.name}Service(apiService);\n`;
    content = content.slice(0, containerLine + 1) + serviceCreation + content.slice(containerLine + 1);

    const updatedContainerCreation = content.indexOf("_container = {");
    if (updatedContainerCreation !== -1) {
      const closingObj = content.indexOf("};", updatedContainerCreation);
      if (closingObj !== -1) {
        content =
          content.slice(0, closingObj) +
          `      // ${entity.name}\n` +
          `      ${serviceName},\n` +
          `      ${repoName}: new ${entity.name}Repository(${serviceName}),\n    ` +
          content.slice(closingObj);
      }
    }
  }

  const lastGetter = content.lastIndexOf("get ");
  if (lastGetter !== -1) {
    const endOfGetter = content.indexOf("},", lastGetter);
    if (endOfGetter !== -1) {
      const accessorBlock = [
        ``,
        `  // ${entity.name}`,
        `  get ${repoName}() {`,
        `    return get${module.name}Container().${repoName};`,
        `  },`,
      ].join("\n");
      content = content.slice(0, endOfGetter + 2) + accessorBlock + content.slice(endOfGetter + 2);
    }
  }

  writeFileSync(diPath, content, "utf-8");
}

// ─── permissions.ts (module-level) ───────────────────────────────────────────

/**
 * Append module permission constants and route mapping to permissions.ts.
 * Used by the module generator.
 */
export function wirePermissionsTs(permissionsPath: string, module: NamingContext, entity: NamingContext): void {
  let content = readFileSync(permissionsPath, "utf-8");
  const moduleUpper = module.upperSnakeName;
  const entityUpper = entity.upperSnakeName;

  if (content.includes(`${moduleUpper}_PERMISSIONS`)) return;

  // 1. Add import statement
  const reExportMarker = "// ── Re-export";
  const reExportIdx = content.indexOf(reExportMarker);
  if (reExportIdx !== -1) {
    const importStr = `import { ${moduleUpper}_PERMISSIONS } from "@modules/${module.kebabName}/permission-constants";\n`;
    content = content.slice(0, reExportIdx) + importStr + content.slice(reExportIdx);
  }

  // 2. Add to Re-export list
  const exportOpen = content.indexOf("export {");
  if (exportOpen !== -1) {
    const exportClose = content.indexOf("};", exportOpen);
    if (exportClose !== -1) {
      content = content.slice(0, exportClose) + `  ${moduleUpper}_PERMISSIONS,\n` + content.slice(exportClose);
    }
  }

  // 3. Add to SYSTEM_PERMISSIONS spread
  const systemPermsIdx = content.indexOf("SYSTEM_PERMISSIONS = {");
  if (systemPermsIdx !== -1) {
    const systemPermsClose = content.indexOf("} as const;", systemPermsIdx);
    if (systemPermsClose !== -1) {
      content = content.slice(0, systemPermsClose) + `  ...${moduleUpper}_PERMISSIONS,\n` + content.slice(systemPermsClose);
    }
  }

  // 4. Add route mapping to PAGE_PERMISSIONS
  const routeLine = `  "/${module.kebabName}": [SYSTEM_PERMISSIONS.${entityUpper}_VIEW],`;
  const pagePermEnd = content.lastIndexOf("};");
  if (pagePermEnd !== -1) {
    const lastNewline = content.lastIndexOf("\n", pagePermEnd);
    if (lastNewline !== -1) {
      content =
        content.slice(0, lastNewline) +
        `\n\n  // ${module.name} Module\n${routeLine}` +
        content.slice(lastNewline);
    }
  }

  writeFileSync(permissionsPath, content, "utf-8");
}

function appendEntityToModulePermissions(modulePermissionsPath: string, entity: NamingContext): void {
  if (!existsSync(modulePermissionsPath)) return;
  let content = readFileSync(modulePermissionsPath, "utf-8");

  const upper = entity.upperSnakeName;
  if (content.includes(`${upper}_VIEW`)) return;

  const block = [
    `  // ── ${entity.name} ─────────────────────────────────────────────`,
    `  ${upper}_VIEW: "${entity.camelName}.view",`,
    `  ${upper}_CREATE: "${entity.camelName}.create",`,
    `  ${upper}_UPDATE: "${entity.camelName}.update",`,
    `  ${upper}_DELETE: "${entity.camelName}.delete",`,
    ``
  ].join("\n");

  const closingPattern = "} as const;";
  const idx = content.lastIndexOf(closingPattern);
  if (idx !== -1) {
    content = content.slice(0, idx) + block + content.slice(idx);
    writeFileSync(modulePermissionsPath, content, "utf-8");
  }
}

// ─── permissions.ts (feature-level) ─────────────────────────────────────────

/**
 * Append entity permission constants and route mapping to permissions.ts.
 * Used by the feature generator.
 */
export function wireEntityPermissions(permissionsPath: string, module: NamingContext, entity: NamingContext): void {
  // 1. Update module-level permission-constants.ts
  const modulePermissionsPath = join(
    permissionsPath,
    "..", "..", "..",
    "modules",
    module.kebabName,
    "permission-constants.ts"
  );
  appendEntityToModulePermissions(modulePermissionsPath, entity);

  // 2. Add route mapping to central permissions.ts
  let content = readFileSync(permissionsPath, "utf-8");
  const upperPlural = entity.upperSnakeName;

  if (content.includes(`"/${module.kebabName}/${entity.kebabNamePlural}":`)) return;

  const routeLine = `  "/${module.kebabName}/${entity.kebabNamePlural}": [SYSTEM_PERMISSIONS.${upperPlural}_VIEW],`;
  const pagePermEnd = content.lastIndexOf("};");
  if (pagePermEnd !== -1) {
    const lastNewline = content.lastIndexOf("\n", pagePermEnd);
    if (lastNewline !== -1) {
      content =
        content.slice(0, lastNewline) +
        `\n\n  // ${entity.name} Feature\n${routeLine}` +
        content.slice(lastNewline);
      writeFileSync(permissionsPath, content, "utf-8");
    }
  }
}

// ─── module-registry.ts ───────────────────────────────────────────────────────

/**
 * Append module locale imports to the eager-loading module-registry.ts.
 */
export function wireModuleRegistry(registryPath: string, naming: NamingContext): void {
  let content = readFileSync(registryPath, "utf-8");
  const alias = naming.kebabName.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
  const importAlias = `${alias}En`;
  if (content.includes(importAlias)) return;

  const mergedMarker = "// ─── Merged Dictionaries";
  const importLine = `import { en as ${alias}En, ar as ${alias}Ar } from "@modules/${naming.kebabName}/core/locales";\n`;
  const markerIdx = content.indexOf(mergedMarker);
  if (markerIdx === -1) return;
  content = content.slice(0, markerIdx) + importLine + "\n" + content.slice(markerIdx);

  const enClosing = content.indexOf("\n);", content.indexOf("allModulesEn"));
  if (enClosing !== -1) content = content.slice(0, enClosing) + `\n  ${alias}En,` + content.slice(enClosing);

  const arClosing = content.indexOf("\n);", content.indexOf("allModulesAr"));
  if (arClosing !== -1) content = content.slice(0, arClosing) + `\n  ${alias}Ar,` + content.slice(arClosing);

  writeFileSync(registryPath, content, "utf-8");
}
