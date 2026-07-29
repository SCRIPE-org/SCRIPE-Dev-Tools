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
  };
}

// ─── Enum ─────────────────────────────────────────────────────────────────────

export function parseEnum(name: string, valuesStr: string, modifiers: string[], isNullable: boolean): ParsedProperty {
  const enumValues = valuesStr.split("|").map(v => v.trim());
  const isRequired = modifiers.some(m => m.toLowerCase() === "required");
  const defaultValue = extractDefault(modifiers);
  let zodType = `z.enum([${enumValues.map(v => `"${v}"`).join(", ")}])`;
  if (isNullable || !isRequired) zodType += ".optional()";
  return {
    name,
    csharpType: `${name}Status`,
    isNullable,
    zodType,
    tsType: enumValues.map(v => `"${v}"`).join(" | "),
    isRequired,
    isForeignKey: false,
    isEnum: true,
    enumValues,
    isArray: false,
    constraints: parseConstraints(modifiers),
    defaultValue: defaultValue ?? enumValues[0],
    formInputType: "select",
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
    const maxMatch = lower.match(/^max\((\d+)\)$/);
    if (maxMatch) { constraints.push({ type: "max", value: parseInt(maxMatch[1]) }); continue; }
    const minMatch = lower.match(/^min\((\d+)\)$/);
    if (minMatch) { constraints.push({ type: "min", value: parseInt(minMatch[1]) }); continue; }
    const maxLenMatch = lower.match(/^maxlength\((\d+)\)$/);
    if (maxLenMatch) { constraints.push({ type: "maxLength", value: parseInt(maxLenMatch[1]) }); continue; }
    const minLenMatch = lower.match(/^minlength\((\d+)\)$/);
    if (minLenMatch) { constraints.push({ type: "minLength", value: parseInt(minLenMatch[1]) }); continue; }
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

// ─── Zod Constraint Application ───────────────────────────────────────────────

export function applyZodConstraints(zodType: string, constraints: PropertyConstraint[], baseType: string): string {
  for (const c of constraints) {
    switch (c.type) {
      case "max":
        zodType = baseType === "string"
          ? zodType.replace("z.string()", `z.string().max(${c.value})`)
          : zodType.replace(/z\.number\(\)/, `z.number().max(${c.value})`);
        break;
      case "min":
        zodType = baseType === "string"
          ? zodType.replace("z.string()", `z.string().min(${c.value})`)
          : zodType.replace(/z\.number\(\)/, `z.number().min(${c.value})`);
        break;
      case "email":
        zodType = zodType.replace("z.string()", "z.string().email()");
        break;
      case "url":
        zodType = zodType.replace("z.string()", "z.string().url()");
        break;
    }
  }
  return zodType;
}
