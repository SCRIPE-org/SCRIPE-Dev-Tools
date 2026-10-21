/**
 * Blueprint Command (validate, init)
 *
 * scripe blueprint validate [file|--all]
 * scripe blueprint init -m <Module>
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { join, basename } from "node:path";
import { validateBlueprint, upgradeBlueprint, type BlueprintV1, type EntitySpec, type PropertySpec } from "@scripe/codegen";
import { loadConfig } from "../config/scripe-config.js";
import { toPascalCase, toCamelCase } from "../utils/naming.js";
import { log } from "../utils/logger.js";

export async function blueprintValidateCommand(file?: string, options: { all?: boolean } = {}): Promise<void> {
  const config = loadConfig();
  const blueprintDir = join(config.rootDir, ".scripe", "blueprints");

  let filesToValidate: string[] = [];

  if (file) {
    if (!existsSync(file)) {
      log.error(`File not found: ${file}`);
      process.exit(1);
    }
    filesToValidate.push(file);
  } else if (options.all || existsSync(blueprintDir)) {
    if (existsSync(blueprintDir)) {
      const entries = readdirSync(blueprintDir).filter(f => f.endsWith(".blueprint.json") || f.endsWith(".json"));
      filesToValidate = entries.map(e => join(blueprintDir, e));
    }
  }

  if (filesToValidate.length === 0) {
    log.warn("No blueprint files found to validate.");
    return;
  }

  let hasErrors = false;

  for (const f of filesToValidate) {
    log.info(`Validating blueprint: ${basename(f)}`);
    try {
      const content = readFileSync(f, "utf-8").replace(/^\uFEFF/, "");
      const raw = JSON.parse(content);
      const bp = upgradeBlueprint(raw);
      const diagnostics = validateBlueprint(bp);

      const errors = diagnostics.filter(d => d.severity === "error");
      const warnings = diagnostics.filter(d => d.severity === "warning");

      if (errors.length > 0) {
        hasErrors = true;
        log.error(`  ${errors.length} error(s) in ${basename(f)}:`);
        for (const e of errors) {
          log.error(`    - [${e.code}] ${e.message}`);
        }
      }

      if (warnings.length > 0) {
        log.warn(`  ${warnings.length} warning(s) in ${basename(f)}:`);
        for (const w of warnings) {
          log.warn(`    - [${w.code}] ${w.message}`);
        }
      }

      if (errors.length === 0) {
        log.success(`  ✓ ${basename(f)} is valid (Module: ${bp.module.name}, Entities: ${bp.entities.length})`);
      }
    } catch (err) {
      hasErrors = true;
      log.error(`  Failed to parse/validate ${basename(f)}: ${(err as Error).message}`);
    }
  }

  if (hasErrors) {
    process.exit(1);
  }
}

export async function blueprintInitCommand(moduleName: string): Promise<void> {
  if (!moduleName) {
    log.error("Module name is required (-m, --module <Name>)");
    process.exit(1);
  }

  const config = loadConfig();
  const pascalMod = toPascalCase(moduleName);
  const modDir = join(config.paths.backend.modulesDir, pascalMod);

  if (!existsSync(modDir)) {
    log.error(`Module directory not found: ${modDir}`);
    process.exit(1);
  }

  const entitiesDir = join(modDir, `${pascalMod}.Domain`, "Entities");
  const entities: EntitySpec[] = [];

  if (existsSync(entitiesDir)) {
    const files = readdirSync(entitiesDir).filter(f => f.endsWith(".cs") && !f.includes("Enum"));
    for (const file of files) {
      const entName = basename(file, ".cs");
      const content = readFileSync(join(entitiesDir, file), "utf-8");

      // Extract properties
      const propMatches = [...content.matchAll(/public\s+([\w<>?,\[\]]+)\s+(\w+)\s*\{\s*get;/g)];
      const properties: PropertySpec[] = [];

      for (const m of propMatches) {
        const typeStr = m[1];
        const propName = m[2];
        if (propName === "Id" || propName === "CreatedAt" || propName === "UpdatedAt" || propName === "CreatedBy" || propName === "UpdatedBy" || propName === "IsDeleted" || propName === "DeletedAt" || propName === "DeletedBy" || propName === "RowVersion") {
          continue;
        }

        const isNullable = typeStr.endsWith("?");
        const cleanType = typeStr.replace("?", "");
        let type: PropertySpec["type"] = "string";
        if (cleanType === "int" || cleanType === "long") type = "int";
        else if (cleanType === "decimal" || cleanType === "double" || cleanType === "float") type = "decimal";
        else if (cleanType === "bool") type = "bool";
        else if (cleanType === "DateTime" || cleanType === "DateTimeOffset") type = "datetime";
        else if (cleanType === "Guid") type = "guid";

        properties.push({
          name: toPascalCase(propName),
          type,
          required: !isNullable,
        });
      }

      entities.push({
        name: entName,
        paradigm: content.includes("AggregateRoot") ? "ddd" : "anemic",
        properties,
        relations: [],
      });
    }
  }

  const blueprint: BlueprintV1 = {
    version: 1,
    module: {
      name: pascalMod,
      stack: "full",
    },
    entities,
  };

  const blueprintDir = join(config.rootDir, ".scripe", "blueprints");
  mkdirSync(blueprintDir, { recursive: true });
  const outFile = join(blueprintDir, `${pascalMod}.blueprint.json`);
  writeFileSync(outFile, JSON.stringify(blueprint, null, 2) + "\n", "utf-8");

  log.success(`Initialized blueprint for ${pascalMod} at: ${outFile}`);
  log.info(`Found ${entities.length} entities: ${entities.map(e => e.name).join(", ")}`);
}
