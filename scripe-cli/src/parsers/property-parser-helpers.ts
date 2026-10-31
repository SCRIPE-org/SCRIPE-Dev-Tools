/**
 * property-parser-helpers.ts
 *
 * Private parsing utilities extracted from property-parser.ts.
 * Covers: FK parsing, enum parsing, colon splitting, constraint
 * parsing, default extraction, and Zod constraint application.
 */

import type { ParsedProperty, PropertyConstraint } from "./property-parser.js";

// ─── Foreign Key ──────────────────────────────────────────────────────────────

export function parseForeignKey(name: string, parts: string[], _modifiers: string[]): ParsedProperty {
  const fkEntity = parts[2];
  if (!fkEntity) {
    throw new Error(`FK property "${name}" requires target entity. Format: ${name}:FK:EntityName`);
  }
  const remainingModifiers = parts.slice(3);
  const isRequired = remainingModifiers.some(m => m.toLowerCase() === "required");
  return {
    name,
    csharpType: isRequired ? "Guid" : "Guid?",
    isNullable: !isRequired,
    zodType: isRequired ? "z.string().min(1)" : "z.string().optional()",
    tsType: "string",
    isRequired,
    isForeignKey: true,
    fkEntity,
    isEnum: false,
    isArray: false,
    constraints: parseConstraints(remainingModifiers),
    formInputType: "select",
    ...parseExtendedModifiers(remainingModifiers),
  };
}

// ─── Enum ─────────────────────────────────────────────────────────────────────

export function parseEnum(name: string, valuesStr: string, modifiers: string[], isNullable: boolean): ParsedProperty {
  const enumValues = valuesStr.split(/[|,]/).map(v => v.trim()).filter(Boolean);
  const isRequired = modifiers.some(m => m.toLowerCase() === "required");
  const isFlags = modifiers.some(m => m.toLowerCase() === "flags");
  const defaultValue = extractDefault(modifiers);
  let zodType = `z.enum([${enumValues.map(v => `"${v}"`).join(", ")}])`;
  if (isNullable || !isRequired) zodType += ".optional()";
  return {
    name,
    csharpType: name,
    isNullable,
    zodType,
    tsType: enumValues.map(v => `"${v}"`).join(" | "),
    isRequired,
    isForeignKey: false,
    isEnum: true,
    enumValues,
    isFlags: isFlags || undefined,
    isArray: false,
    constraints: parseConstraints(modifiers),
    defaultValue: defaultValue ?? enumValues[0],
    formInputType: "select",
    ...parseExtendedModifiers(modifiers),
  };
}

// ─── Colon Splitter ───────────────────────────────────────────────────────────

/** Split "Name:type:constraint" by colons while respecting parentheses depth. */
export function splitPropertyParts(definition: string): string[] {
  const parts: string[] = [];
  let current = "";
  let depth = 0;
  for (const char of definition) {
    if (char === "(") depth++;
    if (char === ")") depth--;
    if (char === ":" && depth === 0) {
      parts.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

// ─── Constraints ──────────────────────────────────────────────────────────────

export function parseConstraints(modifiers: string[]): PropertyConstraint[] {
  const constraints: PropertyConstraint[] = [];
  for (const mod of modifiers) {
    const lower = mod.toLowerCase();
    const maxMatch = lower.match(/^max\((-?\d+(?:\.\d+)?)\)$/);
    if (maxMatch) { constraints.push({ type: "max", value: parseFloat(maxMatch[1]) }); continue; }
    const minMatch = lower.match(/^min\((-?\d+(?:\.\d+)?)\)$/);
    if (minMatch) { constraints.push({ type: "min", value: parseFloat(minMatch[1]) }); continue; }
    const maxLenMatch = lower.match(/^maxlength\((\d+)\)$/);
    if (maxLenMatch) { constraints.push({ type: "maxLength", value: parseInt(maxLenMatch[1], 10) }); continue; }
    const minLenMatch = lower.match(/^minlength\((\d+)\)$/);
    if (minLenMatch) { constraints.push({ type: "minLength", value: parseInt(minLenMatch[1], 10) }); continue; }
    const regMatch = mod.match(/^(?:regex|pattern)\(([^)]+)\)$/i);
    if (regMatch) { constraints.push({ type: "regex", pattern: regMatch[1] }); continue; }
    if (lower === "email") { constraints.push({ type: "email" }); continue; }
    if (lower === "url") { constraints.push({ type: "url" }); continue; }
  }
  return constraints;
}

// ─── Default Extractor ────────────────────────────────────────────────────────

export function extractDefault(modifiers: string[]): string | undefined {
  for (const mod of modifiers) {
    const match = mod.match(/^default\(([^)]+)\)$/i);
    if (match) return match[1];
  }
  return undefined;
}

// ─── PropertyBuilder 2.0 modifiers ────────────────────────────────────────────

const SMART_FORMATS = ["none", "email", "url", "phone", "slug", "money", "address", "dateRange", "percentage", "json", "richtext", "color"];

/**
 * Parse the 2.0 field options:
 *   unique, index, pii, searchable, filterable, sortable, readonly, flags,
 *   hidelist, hideform, hidedetail, precision(N), scale(N), seq(pattern),
 *   format(email|url|phone|slug|money|…), widget(Name), rel(cross|intra|collection)
 */
export function parseExtendedModifiers(modifiers: string[]): Partial<ParsedProperty> {
  const out: Partial<ParsedProperty> = {};
  for (const mod of modifiers) {
    const lower = mod.toLowerCase();
    switch (lower) {
      case "unique": out.isUnique = true; out.isIndexed = true; continue;
      case "index": case "indexed": out.isIndexed = true; continue;
      case "pii": out.isPii = true; continue;
      case "searchable": out.isSearchable = true; continue;
      case "filterable": out.isFilterable = true; continue;
      case "sortable": out.isSortable = true; continue;
      case "readonly": out.isReadOnly = true; continue;
      case "flags": out.isFlags = true; continue;
      case "hidelist": out.showInList = false; continue;
      case "hideform": out.showInForm = false; continue;
      case "hidedetail": out.showInDetail = false; continue;
    }
    let m = mod.match(/^precision\((\d+)\)$/i);
    if (m) { out.precision = parseInt(m[1], 10); continue; }
    m = mod.match(/^scale\((\d+)\)$/i);
    if (m) { out.scale = parseInt(m[1], 10); continue; }
    m = mod.match(/^(?:seq|sequence)\(([^)]+)\)$/i);
    if (m) { out.autoSequencePattern = m[1]; out.isReadOnly = true; continue; }
    m = mod.match(/^(?:regex|pattern)\(([^)]+)\)$/i);
    if (m) { out.pattern = m[1]; continue; }
    m = mod.match(/^formula\(([^)]+)\)$/i);
    if (m) { out.formula = m[1]; out.isComputed = true; out.isReadOnly = true; continue; }
    m = mod.match(/^format\((\w+)\)$/i);
    if (m) {
      const fmt = SMART_FORMATS.find((f) => f.toLowerCase() === m![1].toLowerCase());
      if (!fmt) throw new Error(`Unknown format "${m[1]}". Supported: ${SMART_FORMATS.join(", ")}`);
      out.format = fmt;
      continue;
    }
    m = mod.match(/^widget\((\w+)\)$/i);
    if (m) { out.uiWidget = m[1]; continue; }
    m = mod.match(/^rel\((\w+)\)$/i);
    if (m) {
      const r = m[1].toLowerCase();
      if (r === "cross") out.relationshipType = "cross-module-guid";
      else if (r === "intra") out.relationshipType = "intra-module-fk";
      else if (r === "collection") out.relationshipType = "one-to-many-collection";
      else throw new Error(`Unknown rel "${m[1]}". Use rel(cross|intra|collection)`);
      continue;
    }
  }
  return out;
}

// ─── Zod Constraint Application ───────────────────────────────────────────────

export function applyZodConstraints(zodType: string, constraints: PropertyConstraint[], baseType: string): string {
  const isString = baseType === "string";
  const isNumber = ["int", "long", "decimal", "double", "float", "number"].includes(baseType.toLowerCase());

  // Extract any trailing modifier suffixes so constraints are placed immediately on the base schema
  let suffix = "";
  if (zodType.endsWith(".optional().nullable()")) {
    suffix = ".optional().nullable()";
    zodType = zodType.slice(0, -".optional().nullable()".length);
  } else if (zodType.endsWith(".optional()")) {
    suffix = ".optional()";
    zodType = zodType.slice(0, -".optional()".length);
  } else if (zodType.endsWith(".nullable()")) {
    suffix = ".nullable()";
    zodType = zodType.slice(0, -".nullable()".length);
  }

  const methods: string[] = [];
  let minAdded = false;
  let maxAdded = false;

  for (const c of constraints) {
    switch (c.type) {
      case "min":
      case "minLength":
        if ((isString || isNumber) && c.value !== undefined && !minAdded) {
          methods.push(`.min(${c.value})`);
          minAdded = true;
        }
        break;
      case "max":
      case "maxLength":
        if ((isString || isNumber) && c.value !== undefined && !maxAdded) {
          methods.push(`.max(${c.value})`);
          maxAdded = true;
        }
        break;
      case "regex":
        if (isString && c.pattern) {
          methods.push(`.regex(/${c.pattern}/)`);
        }
        break;
      case "email":
        if (isString && !methods.includes(".email()")) {
          methods.push(".email()");
        }
        break;
      case "url":
        if (isString && !methods.includes(".url()")) {
          methods.push(".url()");
        }
        break;
    }
  }

  return zodType + methods.join("") + suffix;
}
