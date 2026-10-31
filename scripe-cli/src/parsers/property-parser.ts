/**
 * Property Parser
 *
 * Parses the SCRIPE property definition syntax into structured data
 * that can be used by both backend and frontend generators.
 *
 * Syntax: "Name:type:constraint1:constraint2, ..." (comma-separated or space-separated)
 *
 * Examples:
 *   Title:string:required:max(200)
 *   Amount:decimal:required:min(0)
 *   Status:enum(Draft|Sent|Paid|Overdue):required:default(Draft)
 *   ClientId:FK:Client:required
 *   Notes:string?:max(1000)
 *   Tags:string[]?
 */

import {
      splitPropertyParts, parseForeignKey, parseEnum,
      parseConstraints, extractDefault, applyZodConstraints, parseExtendedModifiers,
} from './property-parser-helpers.js';

export interface ParsedProperty {
      /** Property name as provided: "Title" */
      name: string;
      /** C# type: "string", "decimal", "DateTime", "Guid", "int", etc. */
      csharpType: string;
      /** Whether nullable in C#: "string?" */
      isNullable: boolean;
      /** Zod type string: "z.string()", "z.number()", etc. */
      zodType: string;
      /** TypeScript type: "string", "number", "Date", "boolean", etc. */
      tsType: string;
      /** Whether required (validation) */
      isRequired: boolean;
      /** Whether it's a foreign key */
      isForeignKey: boolean;
      /** FK target entity name (e.g., "Client") */
      fkEntity?: string;
      /** Whether it's an enum */
      isEnum: boolean;
      /** Enum values (e.g., ["Draft", "Sent", "Paid"]) */
      enumValues?: string[];
      /** Whether it's an array type */
      isArray: boolean;
      /** Validation constraints */
      constraints: PropertyConstraint[];
      /** Default value */
      defaultValue?: string;
      /** Form input type hint */
      formInputType: string;

      // ── PropertyBuilder 2.0 field options (all optional; undefined = generator default) ──
      isUnique?: boolean;
      isIndexed?: boolean;
      precision?: number;
      scale?: number;
      /** PII: excluded from list DTO/columns, flagged in entity docs */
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
      /** Optional generated sequence policy supplied by blueprint/property modifiers. */
      autoSequencePattern?: string;
      formula?: string;
      isComputed?: boolean;
      isFlags?: boolean;
      pattern?: string;
      minLength?: number;
      maxLength?: number;
      minValue?: number;
      maxValue?: number;
      /** Legacy frontend pin alias accepted while CLI and codegen schemas converge. */
      pinColumn?: "left" | "right" | "none";
      relationshipType?: "intra-module-fk" | "cross-module-guid" | "one-to-many-collection";
}

export interface PropertyConstraint {
      type: "max" | "min" | "maxLength" | "minLength" | "range" | "regex" | "email" | "url";
      value?: number;
      min?: number;
      max?: number;
      pattern?: string;
}

/** Base type mapping */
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
};

/**
 * Parse a full properties string into structured property definitions.
 * Supports both comma-separated and space-separated property definitions at top-level depth.
 *
 * @param input - The properties string, e.g.,
 *   "Title:string:required:max(200), Amount:decimal:required:min(0)"
 *   or "Title:string:required:max(200) Amount:decimal:required:min(0)"
 */
export function parseProperties(input: string): ParsedProperty[] {
      const cleaned = input
            .replace(/\n/g, "")
            .replace(/\s+/g, " ")
            .trim();

      if (!cleaned) return [];

      const tokens: string[] = [];
      let current = "";
      let depth = 0;
      for (let i = 0; i < cleaned.length; i++) {
            const ch = cleaned[i];
            if (ch === "(") {
                  depth++;
                  current += ch;
            } else if (ch === ")") {
                  depth = Math.max(0, depth - 1);
                  current += ch;
            } else if (ch === "," && depth === 0) {
                  if (current.trim()) tokens.push(current.trim());
                  current = "";
            } else if (
                  ch === " " &&
                  depth === 0 &&
                  current.trim().includes(":") &&
                  /^[A-Za-z_]\w*:/.test(cleaned.slice(i + 1).trimStart())
            ) {
                  if (current.trim()) tokens.push(current.trim());
                  current = "";
            } else {
                  current += ch;
            }
      }
      if (current.trim()) tokens.push(current.trim());

      return tokens.map(parseOneProperty);
}

/**
 * Parse a single property definition.
 *
 * Format: Name:type[:constraint1][:constraint2]...
 */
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

      // Detect nullable (trailing ? or explicit :optional / :nullable modifier)
      const hasExplicitOptional = modifiers.some((m) => m.toLowerCase() === "optional" || m.toLowerCase() === "nullable");
      const isNullable = rawType.endsWith("?") || hasExplicitOptional;
      const baseType = rawType.endsWith("?") ? rawType.slice(0, -1) : rawType;

      // Detect array (trailing [])
      const isArray = baseType.endsWith("[]");
      const elementType = isArray ? baseType.slice(0, -2) : baseType;

      // Detect FK
      if (elementType.toUpperCase() === "FK") {
            return parseForeignKey(name, parts, modifiers);
      }

      // Detect enum
      const enumMatch = elementType.match(/^enum\(([^)]+)\)$/i);
      if (enumMatch) {
            return parseEnum(name, enumMatch[1], modifiers, isNullable);
      }

      // Regular type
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

      // Add Zod constraints
      zodType = applyZodConstraints(zodType, constraints, typeLower);

      const minLengthConstraint = constraints.find((c) => c.type === "minLength" || (typeLower === "string" && c.type === "min"));
      const maxLengthConstraint = constraints.find((c) => c.type === "maxLength" || (typeLower === "string" && c.type === "max"));
      const minConstraint = constraints.find((c) => c.type === "min");
      const maxConstraint = constraints.find((c) => c.type === "max");
      const regexConstraint = constraints.find((c) => c.type === "regex");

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
            minLength: minLengthConstraint?.value,
            maxLength: maxLengthConstraint?.value,
            minValue: typeLower !== "string" ? minConstraint?.value : undefined,
            maxValue: typeLower !== "string" ? maxConstraint?.value : undefined,
            pattern: regexConstraint?.pattern,
            ...extended,
      };
}

// All private helpers are in ./property-parser-helpers.ts
