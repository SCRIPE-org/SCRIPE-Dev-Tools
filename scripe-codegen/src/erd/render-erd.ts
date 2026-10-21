/**
 * SCRIPE Codegen — Pure Mermaid ERD Renderer
 * Generates Mermaid erDiagram string from Blueprint v1.
 */

import type { BlueprintV1 } from "../types.js";

export function renderErd(bp: BlueprintV1): string {
  const lines: string[] = ["erDiagram"];
  const externalEntities = new Set<string>();
  const relationsOutput: string[] = [];

  for (const entity of bp.entities) {
    lines.push(`    ${entity.name} {`);
    lines.push(`        guid Id PK`);

    // Scalar properties
    for (const prop of entity.properties) {
      const typeStr = prop.type === "enum" ? "string" : prop.type;
      const isUnique = prop.unique ? "UK" : "";
      lines.push(`        ${typeStr} ${prop.name} ${isUnique}`.trimEnd());
    }

    // Derived Foreign Key columns
    if (entity.relations) {
      for (const rel of entity.relations) {
        if (rel.kind === "ManyToOne" || rel.kind === "OneToOne") {
          const isCross = !!(rel.target.module && rel.target.module !== bp.module.name);
          const comment = isCross ? "FK_Guid" : "FK";
          lines.push(`        guid ${rel.name}Id ${comment}`);
        }
      }
    }

    lines.push(`    }`);

    // Collect ERD relationship lines
    if (entity.relations) {
      for (const rel of entity.relations) {
        const isCross = !!(rel.target.module && rel.target.module !== bp.module.name);
        const targetName = isCross
          ? `${rel.target.module}_${rel.target.entity}`
          : rel.target.entity;

        if (isCross) {
          externalEntities.add(targetName);
        }

        // Mermaid cardinality syntax:
        // ||--o{ (one to zero-or-more)
        // ||--|| (one to one)
        // }o--o{ (many to many)
        let edge = "||--o{";
        if (rel.kind === "OneToOne") edge = "||--||";
        else if (rel.kind === "ManyToMany") edge = "}o--o{";
        else if (rel.kind === "OneToMany") edge = "}o--||";

        const label = isCross ? `${rel.name} (Guid only)` : rel.name;
        relationsOutput.push(`    ${targetName} ${edge} ${entity.name} : "${label}"`);
      }
    }
  }

  // Add stub external entities if referenced
  for (const ext of externalEntities) {
    lines.push(`    ${ext} {`);
    lines.push(`        guid Id PK "External Entity"`);
    lines.push(`    }`);
  }

  // Append relation lines
  for (const relLine of relationsOutput) {
    lines.push(relLine);
  }

  return lines.join("\n") + "\n";
}

export const renderErdMermaid = renderErd;
