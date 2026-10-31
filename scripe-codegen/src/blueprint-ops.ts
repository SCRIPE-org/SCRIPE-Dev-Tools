/**
 * SCRIPE Codegen — Pure Blueprint Operations
 * Immutable functions used by Studio Zustand store, CLI, and tests.
 */

import type { BlueprintV1, EntitySpec, RelationSpec, DeleteBehavior } from "./types.js";

/** Add entity immutably */
export function addEntity(bp: BlueprintV1, entity: EntitySpec): BlueprintV1 {
  if (bp.entities.some(e => e.name === entity.name)) {
    throw new Error(`Entity '${entity.name}' already exists in blueprint.`);
  }
  return {
    ...bp,
    entities: [...bp.entities, entity],
  };
}

/** Update entity immutably */
export function updateEntity(
  bp: BlueprintV1,
  entityName: string,
  updates: Partial<EntitySpec>
): BlueprintV1 {
  return {
    ...bp,
    entities: bp.entities.map(e => (e.name === entityName ? { ...e, ...updates } : e)),
  };
}

/** Remove entity and all relations pointing to it */
export function removeEntity(bp: BlueprintV1, entityName: string): BlueprintV1 {
  return {
    ...bp,
    entities: bp.entities
      .filter(e => e.name !== entityName)
      .map(e => ({
        ...e,
        relations: e.relations?.filter(r => r.target.entity !== entityName),
      })),
  };
}

/** Add or update relation on an entity */
export function addOrUpdateRelation(
  bp: BlueprintV1,
  entityName: string,
  relation: RelationSpec
): BlueprintV1 {
  const isCross = !!(relation.target.module && relation.target.module !== bp.module.name);
  const cleanRelation: RelationSpec = {
    ...relation,
    scope: isCross ? "cross-module" : (relation.scope ?? "intra-module"),
    onDelete: isCross ? undefined : relation.onDelete,
  };

  return {
    ...bp,
    entities: bp.entities.map(entity => {
      if (entity.name !== entityName) return entity;
      const existingRels = entity.relations || [];
      const index = existingRels.findIndex(r => r.name === cleanRelation.name);
      const nextRels = index >= 0
        ? existingRels.map((r, i) => (i === index ? cleanRelation : r))
        : [...existingRels, cleanRelation];
      const fkColumn = `${cleanRelation.name}Id`;
      const nextProps = (entity.properties || []).filter(p => p.name !== fkColumn);
      return { ...entity, relations: nextRels, properties: nextProps };
    }),
  };
}

/** Remove relation by name */
export function removeRelation(
  bp: BlueprintV1,
  entityName: string,
  relationName: string
): BlueprintV1 {
  return {
    ...bp,
    entities: bp.entities.map(entity => {
      if (entity.name !== entityName) return entity;
      return {
        ...entity,
        relations: entity.relations?.filter(r => r.name !== relationName),
      };
    }),
  };
}

/**
 * Normalizes a ManyToMany relationship into an explicit Join Entity:
 * 1. Spawns `{Source}{Target}` entity with `kind: "join"`.
 * 2. Adds composite unique index on `[`${Source}Id`, `${Target}Id`]`.
 * 3. Adds two `ManyToOne` relations with `Cascade` delete on the join entity.
 * 4. Removes or normalizes the original ManyToMany edge.
 */
export function normalizeManyToMany(
  bp: BlueprintV1,
  sourceEntityName: string,
  targetEntityName: string,
  options?: {
    joinEntityName?: string;
    onDelete?: DeleteBehavior;
  }
): BlueprintV1 {
  const isSelf = sourceEntityName === targetEntityName;
  const joinName = options?.joinEntityName || (isSelf ? `${sourceEntityName}Hierarchy` : `${sourceEntityName}${targetEntityName}`);
  const onDelete = options?.onDelete || "Cascade";

  // Check if join entity already exists
  const existingJoin = bp.entities.find(e => e.name === joinName);
  let updatedEntities = [...bp.entities];

  const sourceRelName = isSelf ? `Source${sourceEntityName}` : sourceEntityName;
  const targetRelName = isSelf ? `Target${targetEntityName}` : targetEntityName;

  const joinEntity: EntitySpec = existingJoin ? {
    ...existingJoin,
    kind: "join",
    relations: [
      {
        name: sourceRelName,
        target: { entity: sourceEntityName },
        kind: "ManyToOne",
        scope: "intra-module",
        required: true,
        onDelete,
      },
      {
        name: targetRelName,
        target: { entity: targetEntityName },
        kind: "ManyToOne",
        scope: "intra-module",
        required: true,
        onDelete,
      },
    ],
    indexes: [
      {
        columns: [`${sourceRelName}Id`, `${targetRelName}Id`],
        unique: true,
      },
    ],
  } : {
    name: joinName,
    kind: "join",
    paradigm: "anemic",
    icon: "Link",
    properties: [],
    relations: [
      {
        name: sourceRelName,
        target: { entity: sourceEntityName },
        kind: "ManyToOne",
        scope: "intra-module",
        required: true,
        onDelete,
      },
      {
        name: targetRelName,
        target: { entity: targetEntityName },
        kind: "ManyToOne",
        scope: "intra-module",
        required: true,
        onDelete,
      },
    ],
    indexes: [
      {
        columns: [`${sourceRelName}Id`, `${targetRelName}Id`],
        unique: true,
      },
    ],
    enterprise: {
      multiTenant: true,
      softDelete: false,
      auditTrail: true,
      outbox: false,
    },
  };

  if (existingJoin) {
    updatedEntities = updatedEntities.map(e => (e.name === joinName ? joinEntity : e));
  } else {
    updatedEntities.push(joinEntity);
  }

  // Remove any raw ManyToMany relation from source pointing directly to target
  updatedEntities = updatedEntities.map(entity => {
    if (entity.name === sourceEntityName) {
      return {
        ...entity,
        relations: entity.relations?.filter(
          r => !(r.kind === "ManyToMany" && r.target.entity === targetEntityName)
        ),
      };
    }
    return entity;
  });

  return {
    ...bp,
    entities: updatedEntities,
  };
}

export const addRelation = addOrUpdateRelation;
