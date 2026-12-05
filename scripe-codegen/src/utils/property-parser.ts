/**
 * Property Parser & Blueprint Property Converter
 * Parses SCRIPE DSL and converts between BlueprintV1 PropertySpec and template ParsedProperty.
 */

import type { PropertySpec } from "../types.js";
import {
  splitPropertyParts, parseForeignKey, parseEnum,
  parseConstraints, extractDefault, applyZodConstraints, parseExtendedModifiers,
} from "./property-parser-helpers.js";

export interface ParsedProperty {
  name: string;
  csharpType: string;
  isNullable: boolean;
  zodType: string;
  tsType: string;
  isRequired: boolean;
  isForeignKey: boolean;
  fkEntity?: string;
  isEnum: boolean;
  enumValues?: string[];
  isArray: boolean;
  constraints: PropertyConstraint[];
  defaultValue?: string;
  formInputType: string;

  isUnique?: boolean;
  isIndexed?: boolean;
  precision?: number;
  scale?: number;
  isPii?: boolean;
  isSearchable?: boolean;
  isFilterable?: boolean;
  isSortable?: boolean;
  format?: string;
  uiWidget?: string;
  showInList?: boolean;
  showInForm?: boolean;
  showInDetail?: boolean;
  isReadOnly?: boolean;
  autoSequencePattern?: string;
  formula?: string;
  isComputed?: boolean;
  isFlags?: boolean;
  pattern?: string;
  minLength?: number;
  maxLength?: number;
  minValue?: number;
  maxValue?: number;
  ui?: {
    pin?: "left" | "right" | "none";
  };
  relationshipType?: "intra-module-fk" | "cross-module-guid" | "one-to-many-collection";
}

export interface PropertyConstraint {
  type: "max" | "min" | "maxLength" | "minLength" | "range" | "regex" | "email" | "url";
  value?: number;
  min?: number;
  max?: number;
  pattern?: string;
}

interface TypeMapping {
  csharpType: string;
  tsType: string;
  zodType: string;
  formInputType: string;
}

const TYPE_MAP: Record<string, TypeMapping> = {
  string: {
    csharpType: "string",
    tsType: "string",
    zodType: "z.string()",
    formInputType: "text",
  },
  int: {
    csharpType: "int",
    tsType: "number",
    zodType: "z.number().int()",
    formInputType: "number",
  },
  long: {
    csharpType: "long",
    tsType: "number",
    zodType: "z.number().int()",
    formInputType: "number",
  },
  decimal: {
    csharpType: "decimal",
    tsType: "number",
    zodType: "z.number()",
    formInputType: "number",
  },
  double: {
    csharpType: "double",
    tsType: "number",
    zodType: "z.number()",
    formInputType: "number",
  },
  float: {
    csharpType: "float",
    tsType: "number",
    zodType: "z.number()",
    formInputType: "number",
  },
  bool: {
    csharpType: "bool",
    tsType: "boolean",
    zodType: "z.boolean()",
    formInputType: "switch",
  },
  boolean: {
    csharpType: "bool",
    tsType: "boolean",
    zodType: "z.boolean()",
    formInputType: "switch",
  },
  datetime: {
    csharpType: "DateTime",
    tsType: "Date",
    zodType: "z.coerce.date()",
    formInputType: "date",
  },
  guid: {
    csharpType: "Guid",
    tsType: "string",
    zodType: "z.string().uuid()",
    formInputType: "text",
  },
  json: {
    csharpType: "string",
    tsType: "Record<string, unknown>",
    zodType: "z.record(z.string(), z.unknown())",
    formInputType: "textarea",
  },
};

export function parseProperties(input: string): ParsedProperty[] {
  const cleaned = input
    .replace(/\n/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) return [];

  const tokens: string[] = [];
  let current = "";
  let depth = 0;
  for (const ch of cleaned) {
    if (ch === "(") {
      depth++;
      current += ch;
    } else if (ch === ")") {
      depth = Math.max(0, depth - 1);
      current += ch;
    } else if (ch === "," && depth === 0) {
      if (current.trim()) tokens.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  if (current.trim()) tokens.push(current.trim());

  return tokens.map(parseOneProperty);
}

function parseOneProperty(definition: string): ParsedProperty {
  const parts = splitPropertyParts(definition);

  if (parts.length < 2) {
    throw new Error(
      `Invalid property definition: "${definition}". Expected at least Name:Type.`
    );
  }

  const name = parts[0];
  const rawType = parts[1];
  const modifiers = parts.slice(2);

  const isNullable = rawType.endsWith("?");
  const baseType = isNullable ? rawType.slice(0, -1) : rawType;

  const isArray = baseType.endsWith("[]");
  const elementType = isArray ? baseType.slice(0, -2) : baseType;

  if (elementType.toUpperCase() === "FK") {
    return parseForeignKey(name, parts, modifiers);
  }

  const enumMatch = elementType.match(/^enum\(([^)]+)\)$/i);
  if (enumMatch) {
    return parseEnum(name, enumMatch[1], modifiers, isNullable);
  }

  const typeLower = elementType.toLowerCase();
  const mapping = TYPE_MAP[typeLower];
  if (!mapping) {
    throw new Error(
      `Unknown type "${elementType}" in property "${name}". ` +
      `Supported: ${Object.keys(TYPE_MAP).join(", ")}, enum(...), FK:Entity`
    );
  }

  const extended = parseExtendedModifiers(modifiers);
  const constraints = parseConstraints(modifiers);
  if (extended.format === "email" && !constraints.some((c) => c.type === "email")) constraints.push({ type: "email" });
  if (extended.format === "url" && !constraints.some((c) => c.type === "url")) constraints.push({ type: "url" });
  const isRequired = modifiers.some((m) => m.toLowerCase() === "required");
  const defaultValue = extractDefault(modifiers);

  let csharpType = mapping.csharpType;
  let zodType = mapping.zodType;
  let tsType = mapping.tsType;

  if (isArray) {
    csharpType = `List<${csharpType}>`;
    zodType = `z.array(${zodType})`;
    tsType = `${tsType}[]`;
  }

  if (isNullable) {
    csharpType += "?";
    zodType += ".optional().nullable()";
  } else if (!isRequired) {
    zodType += ".optional()";
  }

  zodType = applyZodConstraints(zodType, constraints, typeLower);

  return {
    name,
    csharpType,
    isNullable,
    zodType,
    tsType,
    isRequired,
    isForeignKey: false,
    isEnum: false,
    isArray,
    constraints,
    defaultValue,
    formInputType: isArray ? "tags" : mapping.formInputType,
    ...extended,
  };
}

/** Convert a canonical PropertySpec to ParsedProperty for templates */
export function propertySpecToParsedProperty(spec: PropertySpec, entityName?: string): ParsedProperty {
  const isNullable = spec.isNullable ?? false;
  const isRequired = spec.required ?? true;

  if (spec.type === "enum") {
    const enumValues = spec.enumValues || [];
    const enumType = entityName ? `${entityName}${spec.name}` : spec.name;
    let zodType = `z.enum([${enumValues.map(v => `"${v}"`).join(", ")}])`;
    if (isNullable || !isRequired) zodType += ".optional()";
    return {
      name: spec.name,
      csharpType: enumType + (isNullable ? "?" : ""),
      isNullable,
      zodType,
      tsType: enumValues.length > 0 ? enumValues.map(v => `"${v}"`).join(" | ") : "string",
      isRequired,
      isForeignKey: false,
      isEnum: true,
      enumValues,
      isFlags: spec.isFlags,
      isArray: false,
      constraints: [],
      defaultValue: spec.defaultValue ?? enumValues[0],
      formInputType: "select",
      isUnique: spec.unique,
      isIndexed: spec.indexed,
      isPii: spec.isPii,
      isSearchable: spec.ui?.searchable,
      isFilterable: spec.ui?.filterable,
      isSortable: spec.ui?.sortable,
      showInList: spec.ui?.list,
      showInForm: spec.ui?.form,
      showInDetail: spec.ui?.detail,
      isReadOnly: spec.ui?.readOnly,
      uiWidget: spec.ui?.widget,
      ui: spec.ui?.pin ? { pin: spec.ui.pin } : undefined,
    };
  }

  const mapping = TYPE_MAP[spec.type.toLowerCase()] || TYPE_MAP.string;
  let csharpType = mapping.csharpType + (isNullable ? "?" : "");
  let zodType = mapping.zodType;
  if (isNullable) {
    zodType += ".optional().nullable()";
  } else if (!isRequired) {
    zodType += ".optional()";
  }

  const constraints: PropertyConstraint[] = [];
  if (spec.maxLength !== undefined) constraints.push({ type: "maxLength", value: spec.maxLength });
  if (spec.minLength !== undefined) constraints.push({ type: "minLength", value: spec.minLength });
  if (spec.max !== undefined) constraints.push({ type: "max", value: spec.max });
  if (spec.min !== undefined) constraints.push({ type: "min", value: spec.min });
  if (spec.pattern !== undefined) constraints.push({ type: "regex", pattern: spec.pattern });
  if (spec.format === "email") constraints.push({ type: "email" });

  zodType = applyZodConstraints(zodType, constraints, spec.type.toLowerCase());

  return {
    name: spec.name,
    csharpType,
    isNullable,
    zodType,
    tsType: mapping.tsType,
    isRequired,
    isForeignKey: false,
    isEnum: false,
    isArray: false,
    constraints,
    defaultValue: spec.defaultValue,
    formInputType: spec.ui?.widget || mapping.formInputType,
    isUnique: spec.unique,
    isIndexed: spec.indexed,
    precision: spec.precision ? spec.precision[0] : undefined,
    scale: spec.precision ? spec.precision[1] : spec.scale,
    isPii: spec.isPii,
    format: spec.format,
    isSearchable: spec.ui?.searchable,
    isFilterable: spec.ui?.filterable,
    isSortable: spec.ui?.sortable,
    showInList: spec.ui?.list,
    showInForm: spec.ui?.form,
    showInDetail: spec.ui?.detail,
    isReadOnly: spec.ui?.readOnly || Boolean(spec.autoSequencePattern) || Boolean(spec.formula),
    autoSequencePattern: spec.autoSequencePattern,
    formula: spec.formula,
    isComputed: Boolean(spec.formula),
    pattern: spec.pattern,
    minLength: spec.minLength,
    maxLength: spec.maxLength,
    minValue: spec.min,
    maxValue: spec.max,
    uiWidget: spec.ui?.widget,
    ui: spec.ui?.pin ? { pin: spec.ui.pin } : undefined,
  };
}
