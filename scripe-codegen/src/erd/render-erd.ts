/**
 * SCRIPE Codegen — Pure Mermaid ERD Renderer
 * Generates Mermaid erDiagram string from Blueprint v1.
 */

import type { BlueprintV1 } from "../types.js";

export function renderErd(bp: BlueprintV1): string {
  const lines: string[] = ["erDiagram"];
  const definedEntities = new Set(bp.entities.map((e) => e.name));
  const missingEntities = new Map<string, { isCross: boolean }>();
  const relationsOutput: string[] = [];

  for (const entity of bp.entities) {
    const safeEntityName = entity.name.replace(/[^a-zA-Z0-9_]/g, "_");
    lines.push(`    ${safeEntityName} {`);
    lines.push(`        guid Id PK`);

    const seenProps = new Set<string>(["id"]);

    // Scalar properties
    for (const prop of entity.properties) {
      const propLower = prop.name.toLowerCase();
      if (seenProps.has(propLower)) continue;
      seenProps.add(propLower);

      // Clean type string: Mermaid ERD types cannot contain spaces or special chars
      let typeStr = (prop.type === "enum" ? "string" : prop.type || "string")
        .replace(/[^a-zA-Z0-9_]/g, "_");
      if (typeStr.startsWith("guid_FK") || typeStr.startsWith("FK_") || typeStr === "FK") {
        typeStr = "guid";
      }
      const safePropName = prop.name.replace(/[^a-zA-Z0-9_]/g, "_");
      const isUnique = prop.unique ? "UK" : "";
      lines.push(`        ${typeStr} ${safePropName} ${isUnique}`.trimEnd());
    }

    // Derived Foreign Key columns
    if (entity.relations) {
      for (const rel of entity.relations) {
        if (rel.kind === "ManyToOne" || rel.kind === "OneToOne") {
          const isCross = !!(rel.target.module && rel.target.module !== bp.module.name);
          const colName = rel.name.endsWith("Id") ? rel.name : `${rel.name}Id`;
          const colLower = colName.toLowerCase();

          // Only add FK column if not already defined as a scalar property above
          if (!seenProps.has(colLower)) {
            seenProps.add(colLower);
            const safeColName = colName.replace(/[^a-zA-Z0-9_]/g, "_");
            // Mermaid ERD comment MUST be in double quotes!
            const keyAndComment = isCross ? 'FK "Guid only"' : "FK";
            lines.push(`        guid ${safeColName} ${keyAndComment}`);
          }
        }
      }
    }

    lines.push(`    }`);

    // Collect ERD relationship lines
    if (entity.relations) {
      for (const rel of entity.relations) {
        const isCross = !!(rel.target.module && rel.target.module !== bp.module.name);
        const rawTargetName = isCross
          ? `${rel.target.module}_${rel.target.entity}`
          : rel.target.entity;
        const targetName = rawTargetName.replace(/[^a-zA-Z0-9_]/g, "_");

        if (!definedEntities.has(rel.target.entity) && !definedEntities.has(targetName)) {
          missingEntities.set(targetName, { isCross });
        }

        // Mermaid cardinality syntax:
        // ||--o{ (one to zero-or-more)
        // ||--|| (one to one)
        // }o--o{ (many to many)
        let edge = "||--o{";
        if (rel.kind === "OneToOne") edge = "||--||";
        else if (rel.kind === "ManyToMany") edge = "}o--o{";
        else if (rel.kind === "OneToMany") edge = "}o--||";

        const label = (isCross ? `${rel.name} (Guid only)` : rel.name).replace(/"/g, "'");
        relationsOutput.push(`    ${targetName} ${edge} ${safeEntityName} : "${label}"`);
      }
    }
  }

  // Add stub reference/external entities if referenced by relations but not in bp.entities
  for (const [missing, meta] of missingEntities) {
    lines.push(`    ${missing} {`);
    lines.push(`        guid Id PK "${meta.isCross ? "External Entity" : "Module Entity"}"`);
    lines.push(`    }`);
  }

  // Append relation lines
  for (const relLine of relationsOutput) {
    lines.push(relLine);
  }

  return lines.join("\n") + "\n";
}

export const renderErdMermaid = renderErd;
