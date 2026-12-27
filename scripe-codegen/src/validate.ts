/**
 * SCRIPE Codegen — Blueprint Validation and Migration
 * Strict structural (Zod) and semantic validation for Blueprint v1.
 */

import { z } from "zod";
import {
  SUPPORTED_ROW_FILTERS,
  type BlueprintV1,
  type Diagnostic,
  type EntitySpec,
  type PropertySpec,
  type RelationSpec,
} from "./types.js";
import { getUnsupportedBlueprintDiagnostics } from "./capabilities.js";

const pascalCaseRegex = /^[A-Z][a-zA-Z0-9]*$/;

export const PropertyUiSpecSchema = z.object({
  list: z.boolean().optional(),
  form: z.boolean().optional(),
  detail: z.boolean().optional(),
  pin: z.enum(["left", "right", "none"]).optional(),
  colSpan: z.number().int().optional(),
  widget: z.string().optional(),
  sortable: z.boolean().optional(),
  filterable: z.boolean().optional(),
  searchable: z.boolean().optional(),
  readOnly: z.boolean().optional(),
}).optional();

export const PropertySpecSchema = z.object({
  name: z.string().regex(pascalCaseRegex, "Property name must be PascalCase"),
  type: z.enum(["string", "int", "decimal", "bool", "datetime", "guid", "enum", "json"]),
  required: z.boolean().optional(),
  isNullable: z.boolean().optional(),
  unique: z.boolean().optional(),
  indexed: z.boolean().optional(),
  maxLength: z.number().int().positive().optional(),
  minLength: z.number().int().nonnegative().optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  pattern: z.string().optional(),
  autoSequencePattern: z.string().optional(),
  precision: z.tuple([z.number().int(), z.number().int()]).optional(),
  scale: z.number().int().optional(),
  defaultValue: z.string().optional(),
  isPii: z.boolean().optional(),
  enumValues: z.array(z.string()).optional(),
  labels: z.object({
    en: z.string().optional(),
    ar: z.string().optional(),
  }).optional(),
  ui: PropertyUiSpecSchema,
});

export const RelationSpecSchema = z.object({
  id: z.string().optional(),
  name: z.string().regex(pascalCaseRegex, "Relation name must be PascalCase"),
  target: z.object({
    entity: z.string().regex(pascalCaseRegex, "Target entity must be PascalCase"),
    module: z.string().regex(pascalCaseRegex).optional(),
  }),
  kind: z.enum(["ManyToOne", "OneToMany", "OneToOne", "ManyToMany"]),
  scope: z.enum(["intra-module", "cross-module"]).optional(),
  required: z.boolean().optional(),
  onDelete: z.enum(["Restrict", "Cascade", "SetNull"]).optional(),
  displayField: z.string().optional(),
  inverse: z.string().optional(),
  sourceEntity: z.string().optional(),
  navigationProperty: z.string().optional(),
  inverseCollection: z.string().optional(),
});

export const CompositeIndexSpecSchema = z.object({
  name: z.string().optional(),
  columns: z.array(z.string()).min(2, "Composite index must contain at least 2 columns"),
  unique: z.boolean().optional(),
  filter: z.string().optional(),
});

export const StateMachineSpecSchema = z.object({
  field: z.string(),
  initial: z.string().optional(),
  transitions: z.array(z.object({
    action: z.string(),
    from: z.array(z.string()).min(1),
    to: z.string(),
  })),
}).optional();

export const CustomEndpointSpecSchema = z.object({
  name: z.string().regex(pascalCaseRegex, "Endpoint name must be PascalCase"),
  method: z.enum(["GET", "POST", "PUT", "DELETE", "PATCH"]),
  route: z.string(),
  summary: z.string().optional(),
  request: z.array(z.object({
    name: z.string(),
    type: z.string(),
    required: z.boolean().optional(),
  })).optional(),
  responseType: z.string().optional(),
  emitsEvent: z.string().optional(),
  permission: z.string().optional(),
  rateLimit: z.string().optional(),
  requestFields: z.union([z.array(z.string()), z.string()]).optional(),
});

export const SecuritySpecSchema = z.object({
  rbac: z.record(z.string(), z.array(z.string())).optional(),
  defaultRoleGrants: z.record(z.string(), z.array(z.string())).optional(),
  rateLimitPolicy: z.enum([
    "per-user", "read-api", "mutation-api", "export-heavy", "PerIp", "Global", "Login", "webhook"
  ]).optional(),
  distributedLock: z.boolean().optional(),
  idempotent: z.boolean().optional(),
  operationalUserOnly: z.boolean().optional(),
  rowFilter: z.enum(SUPPORTED_ROW_FILTERS).optional(),
}).strict().optional();

/** A Host workspace always requires an operational principal, regardless of the caller. */
export function resolveOperationalUserGuard(
  workspaceType: BlueprintV1["module"]["workspaceType"],
  explicit: boolean | undefined,
): boolean {
  if (explicit !== undefined && typeof explicit !== "boolean") {
    throw new Error("security.operationalUserOnly must be a boolean.");
  }
  if (workspaceType === "Host" && explicit === false) {
    throw new Error("Host workspaces require security.operationalUserOnly and cannot disable it.");
  }
  return workspaceType === "Host" || explicit === true;
}

export const LookupSpecSchema = z.union([
  z.boolean(),
  z.object({
    enabled: z.boolean().optional(),
    displayField: z.string().optional(),
    searchFields: z.array(z.string()).optional(),
    modulePrefix: z.string().optional(),
  }),
]);

export const DataExchangeSpecSchema = z.union([
  z.boolean(),
  z.object({
    enabled: z.boolean().optional(),
    quotaFeatureKey: z.string().optional(),
  }).strict(),
]);

export const EnterpriseSpecSchema = z.object({
  multiTenant: z.boolean().optional(),
  softDelete: z.boolean().optional(),
  auditTrail: z.boolean().optional(),
  customFields: z.boolean().optional(),
  outbox: z.boolean().optional(),
  webhooks: z.boolean().optional(),
  cache: z.boolean().optional(),
  optimisticConcurrency: z.boolean().optional(),
  gdprRetention: z.union([
    z.boolean(),
    z.object({
      days: z.number().int().positive(),
      anonymizePii: z.boolean().optional(),
    }),
  ]).optional(),
  lookupProvider: LookupSpecSchema.optional(),
  dataExchange: DataExchangeSpecSchema.optional(),
}).strict().optional();

export const UiSpecSchema = z.object({
  viewModes: z.array(z.enum(["Table", "Kanban", "CardGrid", "Calendar", "SplitPane"])).optional(),
  defaultView: z.enum(["Table", "Kanban", "CardGrid", "Calendar", "SplitPane"]).optional(),
  kanbanGroupField: z.string().optional(),
  calendarDateField: z.string().optional(),
  formSurface: z.enum(["Modal", "FullPage", "SlideOverDrawer", "Wizard"]).optional(),
  listColumns: z.array(z.string()).optional(),
  searchableFields: z.array(z.string()).optional(),
  bulk: z.object({
    bulkDelete: z.boolean().optional(),
    csvExport: z.boolean().optional(),
    csvImport: z.boolean().optional(),
    pdfPrint: z.boolean().optional(),
  }).optional(),
}).optional();

export const EntitySpecSchema = z.object({
  name: z.string().regex(pascalCaseRegex, "Entity name must be PascalCase"),
  pluralName: z.string().regex(pascalCaseRegex).optional(),
  icon: z.string().optional(),
  paradigm: z.enum(["ddd", "anemic"]).optional(),
  kind: z.enum(["entity", "join", "lookup", "aggregate-root"]).optional(),
  properties: z.array(PropertySpecSchema),
  relations: z.array(RelationSpecSchema).optional(),
  indexes: z.array(CompositeIndexSpecSchema).optional(),
  stateMachine: StateMachineSpecSchema,
  endpoints: z.array(CustomEndpointSpecSchema).optional(),
  security: SecuritySpecSchema,
  enterprise: EnterpriseSpecSchema,
  lookup: LookupSpecSchema.optional(),
  ui: UiSpecSchema,
  locales: z.object({
    en: z.object({
      singular: z.string().optional(),
      plural: z.string().optional(),
      fields: z.record(z.string(), z.string()).optional(),
    }).optional(),
    ar: z.object({
      singular: z.string().optional(),
      plural: z.string().optional(),
      fields: z.record(z.string(), z.string()).optional(),
    }).optional(),
  }).optional(),
  generation: z.object({
    seedRows: z.number().int().nonnegative().optional(),
    tests: z.object({
      unit: z.boolean().optional(),
      integration: z.boolean().optional(),
      e2e: z.boolean().optional(),
      storybook: z.boolean().optional(),
    }).optional(),
  }).optional(),
});

export const BlueprintV1Schema = z.object({
  $schema: z.string().optional(),
  version: z.literal(1),
  source: z.enum(["studio", "cli", "ai", "imported"]).optional(),
  module: z.object({
    name: z.string().regex(pascalCaseRegex, "Module name must be PascalCase"),
    stack: z.enum(["full", "backend", "frontend"]).optional(),
    workspaceType: z.enum(["Module", "Core", "Host"]).optional(),
    contextScope: z.enum(["TenantOnly", "Global", "CrossTenant"]).optional(),
    icon: z.string().optional(),
    featureFlag: z.string().nullable().optional(),
    colorHue: z.number().nullable().optional(),
    homeRoute: z.string().nullable().optional(),
    platformHomeRoute: z.string().nullable().optional(),
    requiredPermission: z.string().nullable().optional(),
  }),
  entities: z.array(EntitySpecSchema),
});

export interface WorkspaceContext {
  existingEntities?: string[];
  existingModules?: string[];
  knownModules?: string[];
}

/**
 * Validates a blueprint structurally and semantically.
 * Returns an array of Diagnostic problems.
 */
export function validateBlueprint(
  bp: unknown,
  workspaceContext?: WorkspaceContext
): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];

  // 1. Structural schema validation
  const parseResult = BlueprintV1Schema.safeParse(bp);
  if (!parseResult.success) {
    for (const issue of parseResult.error.issues) {
      diagnostics.push({
        code: "SCHEMA_VALIDATION_ERROR",
        message: issue.message,
        severity: "error",
        path: issue.path.join("."),
      });
    }
    return diagnostics;
  }

  const blueprint = parseResult.data as BlueprintV1;

  if (blueprint.entities.length === 0) {
    diagnostics.push({
      code: "EMPTY_MODULE_ENTITIES",
      message: `Module "${blueprint.module.name}" has no entities defined (bare module skeleton).`,
      severity: "warning",
      path: "entities",
    });
  }

  // 2. Capabilities check
  diagnostics.push(...getUnsupportedBlueprintDiagnostics(blueprint));

  // 3. Entity-level semantic rules
  const entityNames = new Set<string>();
  const knownModulesList = workspaceContext?.existingModules ?? workspaceContext?.knownModules;
  const knownModulesSet = knownModulesList && knownModulesList.length > 0 ? new Set(knownModulesList) : null;
  const existingEntitiesSet = new Set(workspaceContext?.existingEntities ?? []);

  for (const entity of blueprint.entities) {
    if (blueprint.module.workspaceType === "Host" && entity.security?.operationalUserOnly === false) {
      diagnostics.push({
        code: "HOST_GUARD_REQUIRED",
        message: "Host workspaces require security.operationalUserOnly and cannot disable it.",
        severity: "error",
        entity: entity.name,
        path: "security.operationalUserOnly",
      });
    }
    // Unique entity name
    if (entityNames.has(entity.name)) {
      diagnostics.push({
        code: "DUPLICATE_ENTITY_NAME",
        message: `Entity name '${entity.name}' is defined multiple times in module '${blueprint.module.name}'.`,
        severity: "error",
        entity: entity.name,
        path: `entities[${entity.name}]`,
      });
    }
    entityNames.add(entity.name);

    // Entity must have properties (unless join entity)
    if (entity.kind !== "join" && (!entity.properties || entity.properties.length === 0)) {
      diagnostics.push({
        code: "EMPTY_ENTITY_PROPERTIES",
        message: `Entity '${entity.name}' must declare at least one property.`,
        severity: "error",
        entity: entity.name,
        path: `entities[${entity.name}].properties`,
      });
    }

    // Property duplicate, PII safety, and relation collision check
    const propNames = new Set<string>();
    const listColumnsSet = new Set(entity.ui?.listColumns ?? []);
    const searchableFieldsSet = new Set(entity.ui?.searchableFields ?? []);

    for (const prop of entity.properties) {
      if (propNames.has(prop.name)) {
        diagnostics.push({
          code: "DUPLICATE_PROPERTY_NAME",
          message: `Property '${prop.name}' is defined multiple times on entity '${entity.name}'.`,
          severity: "error",
          entity: entity.name,
          property: prop.name,
          path: `entities[${entity.name}].properties[${prop.name}]`,
        });
      }
      propNames.add(prop.name);

      if (prop.type === "enum" && (!prop.enumValues || prop.enumValues.length === 0)) {
        diagnostics.push({
          code: "ENUM_MISSING_VALUES",
          message: `Enum property '${prop.name}' on entity '${entity.name}' must have at least one enum value in enumValues.`,
          severity: "error",
          entity: entity.name,
          property: prop.name,
          path: `entities[${entity.name}].properties[${prop.name}].enumValues`,
        });
      }

      if (prop.isPii === true) {
        if (prop.ui?.list === true || listColumnsSet.has(prop.name)) {
          diagnostics.push({
            code: "PII_LIST_EXPOSURE_FORBIDDEN",
            message: `PII property '${prop.name}' on entity '${entity.name}' cannot be exposed in list views (ui.list=true or ui.listColumns).`,
            severity: "error",
            entity: entity.name,
            property: prop.name,
            path: `entities[${entity.name}].properties[${prop.name}].ui.list`,
          });
        }
        if (prop.ui?.searchable === true || searchableFieldsSet.has(prop.name)) {
          diagnostics.push({
            code: "PII_SEARCHABLE_FORBIDDEN",
            message: `PII property '${prop.name}' on entity '${entity.name}' cannot be marked searchable (ui.searchable=true or ui.searchableFields).`,
            severity: "error",
            entity: entity.name,
            property: prop.name,
            path: `entities[${entity.name}].properties[${prop.name}].ui.searchable`,
          });
        }
      }
    }

    // Relations validation
    if (entity.relations) {
      const relNames = new Set<string>();
      for (const rel of entity.relations) {
        if (relNames.has(rel.name)) {
          diagnostics.push({
            code: "DUPLICATE_RELATION_NAME",
            message: `Relation '${rel.name}' is defined multiple times on entity '${entity.name}'.`,
            severity: "error",
            entity: entity.name,
            path: `entities[${entity.name}].relations[${rel.name}]`,
          });
        }
        relNames.add(rel.name);

        const foreignKeyColumn = `${rel.name}Id`;
        if (propNames.has(foreignKeyColumn)) {
          diagnostics.push({
            code: "RELATION_PROPERTY_COLLISION",
            message: `Relation '${rel.name}' generates foreign key column '${foreignKeyColumn}', which collides with explicit property on entity '${entity.name}'.`,
            severity: "error",
            entity: entity.name,
            property: foreignKeyColumn,
            path: `entities[${entity.name}].properties[${foreignKeyColumn}]`,
          });
        }

        const isCrossModule = !!(rel.target.module && rel.target.module !== blueprint.module.name);

        // Rule: Cross-module relations cannot specify onDelete (no physical FK exists)
        if (isCrossModule && rel.onDelete) {
          diagnostics.push({
            code: "CROSS_MODULE_CASCADE_FORBIDDEN",
            message: `Cross-module relation '${rel.name}' cannot specify 'onDelete'; SCRIPE strictly forbids cross-module physical foreign keys and cascade operations.`,
            severity: "error",
            entity: entity.name,
            path: `entities[${entity.name}].relations[${rel.name}].onDelete`,
          });
        }

        // Rule: ManyToMany only intra-module
        if (rel.kind === "ManyToMany" && isCrossModule) {
          diagnostics.push({
            code: "CROSS_MODULE_MANY_TO_MANY_FORBIDDEN",
            message: `ManyToMany relation '${rel.name}' across modules is forbidden. Cross-module relations must be logical Guid references.`,
            severity: "error",
            entity: entity.name,
            path: `entities[${entity.name}].relations[${rel.name}].kind`,
          });
        }

        // Rule: Cross-module target module must exist when knownModules/existingModules is provided
        if (isCrossModule && knownModulesSet && rel.target.module && !knownModulesSet.has(rel.target.module)) {
          diagnostics.push({
            code: "RELATION_TARGET_MODULE_NOT_FOUND",
            message: `Target module '${rel.target.module}' for cross-module relation '${rel.name}' does not exist in workspace.`,
            severity: "warning",
            entity: entity.name,
            path: `entities[${entity.name}].relations[${rel.name}].target.module`,
          });
        }

        // Rule: Intra-module relation target must exist in blueprint or existingEntities
        if (
          !isCrossModule &&
          !blueprint.entities.some(e => e.name === rel.target.entity) &&
          !existingEntitiesSet.has(rel.target.entity)
        ) {
          diagnostics.push({
            code: "RELATION_TARGET_NOT_FOUND",
            message: `Target entity '${rel.target.entity}' for relation '${rel.name}' does not exist in blueprint.`,
            severity: "error",
            entity: entity.name,
            path: `entities[${entity.name}].relations[${rel.name}].target.entity`,
          });
        }
      }
    }

    // Data Exchange safety & tenant scope invariants
    const dxConfig = entity.enterprise?.dataExchange;
    const dataExchangeEnabled =
      dxConfig === true ||
      (typeof dxConfig === "object" && dxConfig !== null && dxConfig.enabled !== false);
    if (dataExchangeEnabled) {
      const entityLower = entity.name.toLowerCase();
      const moduleLower = blueprint.module.name.toLowerCase();
      if (entityLower === "tenant" || entityLower === "tenants" || moduleLower === "tenants") {
        diagnostics.push({
          code: "DATA_EXCHANGE_FORBIDDEN_ENTITY",
          message: `Entity '${entity.name}' in module '${blueprint.module.name}' cannot enable enterprise.dataExchange (Tenant & credential stores are strictly excluded).`,
          severity: "error",
          entity: entity.name,
          path: `entities[${entity.name}].enterprise.dataExchange`,
        });
      }
      if (entity.enterprise?.multiTenant === false || blueprint.module.contextScope === "Global") {
        diagnostics.push({
          code: "DATA_EXCHANGE_REQUIRES_TENANT_SCOPE",
          message: `Enterprise Data Exchange on entity '${entity.name}' requires tenant-scoped multi-tenancy (multiTenant !== false and contextScope !== "Global").`,
          severity: "error",
          entity: entity.name,
          path: `entities[${entity.name}].enterprise.dataExchange`,
        });
      }
    }

    // State machine check
    if (entity.stateMachine) {
      const stateProp = entity.properties.find(p => p.name === entity.stateMachine?.field);
      if (!stateProp) {
        diagnostics.push({
          code: "STATE_MACHINE_FIELD_NOT_FOUND",
          message: `State machine references field '${entity.stateMachine.field}', which does not exist on entity '${entity.name}'.`,
          severity: "error",
          entity: entity.name,
          path: `entities[${entity.name}].stateMachine.field`,
        });
      } else if (stateProp.type !== "enum") {
        diagnostics.push({
          code: "STATE_MACHINE_FIELD_NOT_ENUM",
          message: `State machine field '${stateProp.name}' on entity '${entity.name}' must be of type 'enum'.`,
          severity: "error",
          entity: entity.name,
          property: stateProp.name,
          path: `entities[${entity.name}].stateMachine.field`,
        });
      } else {
        const allowedValues = new Set(stateProp.enumValues || []);
        for (const t of entity.stateMachine.transitions) {
          for (const fromState of t.from) {
            if (!allowedValues.has(fromState)) {
              diagnostics.push({
                code: "STATE_MACHINE_INVALID_STATE",
                message: `Transition '${t.action}' references 'from' state '${fromState}' not defined in enum '${stateProp.name}'.`,
                severity: "error",
                entity: entity.name,
                path: `entities[${entity.name}].stateMachine.transitions[${t.action}].from`,
              });
            }
          }
          if (!allowedValues.has(t.to)) {
            diagnostics.push({
              code: "STATE_MACHINE_INVALID_STATE",
              message: `Transition '${t.action}' references 'to' state '${t.to}' not defined in enum '${stateProp.name}'.`,
              severity: "error",
              entity: entity.name,
              path: `entities[${entity.name}].stateMachine.transitions[${t.action}].to`,
            });
          }
        }
      }
    }

    // Composite indexes validation
    if (entity.indexes) {
      for (const idx of entity.indexes) {
        for (const col of idx.columns) {
          const exists = propNames.has(col) ||
            col === "Id" ||
            entity.relations?.some(r => `${r.name}Id` === col);
          if (!exists) {
            diagnostics.push({
              code: "INDEX_COLUMN_NOT_FOUND",
              message: `Composite index references column '${col}' which does not exist on entity '${entity.name}'.`,
              severity: "error",
              entity: entity.name,
              path: `entities[${entity.name}].indexes`,
            });
          }
        }
      }
    }

    // Custom endpoints collision check
    if (entity.endpoints) {
      const crudNames = new Set(["Create", "Update", "Delete", "GetById", "GetAll", "List"]);
      const crudRoutes = new Set([
        "GET:",
        "GET:{id}",
        "POST:",
        "PUT:{id}",
        "DELETE:{id}",
      ]);
      const endpointNames = new Set<string>();
      const endpointRoutes = new Set<string>();

      for (const ep of entity.endpoints) {
        if (endpointNames.has(ep.name)) {
          diagnostics.push({
            code: "DUPLICATE_ENDPOINT_NAME",
            message: `Endpoint '${ep.name}' is defined multiple times on entity '${entity.name}'.`,
            severity: "error",
            entity: entity.name,
            path: `entities[${entity.name}].endpoints[${ep.name}]`,
          });
        }
        endpointNames.add(ep.name);

        if (crudNames.has(ep.name)) {
          diagnostics.push({
            code: "ENDPOINT_CRUD_COLLISION",
            message: `Endpoint name '${ep.name}' collides with built-in CRUD operations on entity '${entity.name}'.`,
            severity: "error",
            entity: entity.name,
            path: `entities[${entity.name}].endpoints[${ep.name}]`,
          });
        }

        const normMethod = (ep.method || (ep as any).httpMethod || "POST").toUpperCase();
        const normRoute = (ep.route || "").trim().replace(/^\/+|\/+$/g, "").toLowerCase();
        const routeKey = `${normMethod}:${normRoute}`;

        if (crudRoutes.has(routeKey) || endpointRoutes.has(routeKey)) {
          diagnostics.push({
            code: "DUPLICATE_ROUTE_ENDPOINT",
            message: `Endpoint '${ep.name}' route '${normMethod} ${ep.route}' collides with an existing CRUD or custom endpoint route on entity '${entity.name}'.`,
            severity: "error",
            entity: entity.name,
            path: `entities[${entity.name}].endpoints[${ep.name}].route`,
          });
        }
        endpointRoutes.add(routeKey);
      }
    }

    // Lookup provider validation (LookupValidation)
    const rawLookup = entity.lookup ?? entity.enterprise?.lookupProvider;
    const isLookupEnabled =
      rawLookup === true || (typeof rawLookup === "object" && rawLookup !== null && rawLookup.enabled !== false);
    if (isLookupEnabled) {
      const lookupSpec = typeof rawLookup === "object" && rawLookup !== null ? rawLookup : {};
      const rowFilter = entity.security?.rowFilter;
      if (rowFilter && ["OwnerOnly", "Department", "DepartmentScoped", "TenantAndOwner"].includes(rowFilter)) {
        diagnostics.push({
          code: "LOOKUP_ROW_FILTER_INCOMPATIBLE",
          message: `Lookup provider on entity '${entity.name}' requires tenant scope and is incompatible with security.rowFilter '${rowFilter}'.`,
          severity: "error",
          entity: entity.name,
          path: `entities[${entity.name}].security.rowFilter`,
        });
      }

      if (!lookupSpec.displayField?.trim()) {
        diagnostics.push({
          code: "LOOKUP_DISPLAY_FIELD_REQUIRED",
          message: `Lookup provider on entity '${entity.name}' requires an explicit displayField decision.`,
          severity: "error",
          entity: entity.name,
          path: `entities[${entity.name}].lookup.displayField`,
        });
      }

      if (!Array.isArray(lookupSpec.searchFields) || lookupSpec.searchFields.length === 0 ||
          lookupSpec.searchFields.some((field) => !field.trim())) {
        diagnostics.push({
          code: "LOOKUP_SEARCH_FIELDS_REQUIRED",
          message: `Lookup provider on entity '${entity.name}' requires an explicit non-empty searchFields allowlist.`,
          severity: "error",
          entity: entity.name,
          path: `entities[${entity.name}].lookup.searchFields`,
        });
      }

      if (lookupSpec.displayField) {
        const displayProp = entity.properties.find(
          (p) => p.name.toLowerCase() === lookupSpec.displayField!.toLowerCase()
        );
        if (!displayProp) {
          diagnostics.push({
            code: "LOOKUP_DISPLAY_FIELD_NOT_FOUND",
            message: `Lookup displayField '${lookupSpec.displayField}' does not exist on entity '${entity.name}'.`,
            severity: "error",
            entity: entity.name,
            property: lookupSpec.displayField,
            path: `entities[${entity.name}].lookup.displayField`,
          });
        } else {
          if (displayProp.type !== "string") {
            diagnostics.push({
              code: "LOOKUP_DISPLAY_FIELD_INVALID",
              message: `Lookup displayField '${displayProp.name}' on entity '${entity.name}' must be of type 'string'.`,
              severity: "error",
              entity: entity.name,
              property: displayProp.name,
              path: `entities[${entity.name}].lookup.displayField`,
            });
          }
          if (displayProp.isPii === true) {
            diagnostics.push({
              code: "LOOKUP_DISPLAY_FIELD_PII_FORBIDDEN",
              message: `Lookup displayField '${displayProp.name}' on entity '${entity.name}' is marked as PII and cannot be exposed in lookup results.`,
              severity: "error",
              entity: entity.name,
              property: displayProp.name,
              path: `entities[${entity.name}].lookup.displayField`,
            });
          }
        }
      }

      if (Array.isArray(lookupSpec.searchFields)) {
        for (const sf of lookupSpec.searchFields) {
          const searchProp = entity.properties.find(
            (p) => p.name.toLowerCase() === sf.toLowerCase()
          );
          if (!searchProp) {
            diagnostics.push({
              code: "LOOKUP_SEARCH_FIELD_NOT_FOUND",
              message: `Lookup searchField '${sf}' does not exist on entity '${entity.name}'.`,
              severity: "error",
              entity: entity.name,
              property: sf,
              path: `entities[${entity.name}].lookup.searchFields`,
            });
          } else {
            if (searchProp.type !== "string") {
              diagnostics.push({
                code: "LOOKUP_SEARCH_FIELD_INVALID",
                message: `Lookup searchField '${searchProp.name}' on entity '${entity.name}' must be of type 'string'.`,
                severity: "error",
                entity: entity.name,
                property: searchProp.name,
                path: `entities[${entity.name}].lookup.searchFields`,
              });
            }
            if (searchProp.isPii === true) {
              diagnostics.push({
                code: "LOOKUP_SEARCH_FIELD_PII_FORBIDDEN",
                message: `Lookup searchField '${searchProp.name}' on entity '${entity.name}' is marked as PII and cannot be queried in lookup search.`,
                severity: "error",
                entity: entity.name,
                property: searchProp.name,
                path: `entities[${entity.name}].lookup.searchFields`,
              });
            }
          }
        }
      }
    }
  }

  return diagnostics;
}

/**
 * Upgrades legacy blueprint JSON (which had FK: properties or DSL strings)
 * into canonical Blueprint v1 with separated properties[] and relations[].
 */
export function upgradeBlueprint(raw: any): BlueprintV1 {
  if (!raw || typeof raw !== "object") {
    throw new Error("Invalid blueprint payload: must be an object");
  }

  // Already canonical v1
  if (raw.version === 1 && raw.entities && Array.isArray(raw.entities)) {
    return raw as BlueprintV1;
  }

  const moduleName = raw.module?.name || raw.moduleName || "App";
  const rawEntities: any[] = Array.isArray(raw.entities)
    ? raw.entities
    : (raw.entityName ? [{
        name: raw.entityName,
        properties: raw.properties || [],
        relations: raw.relations || [],
      }] : []);

  const entities: EntitySpec[] = rawEntities.map(rawEnt => {
    const props: PropertySpec[] = [];
    const rels: RelationSpec[] = Array.isArray(rawEnt.relations) ? [...rawEnt.relations] : [];

    if (Array.isArray(rawEnt.properties)) {
      for (const p of rawEnt.properties) {
        // If legacy FK property: e.g. ClientId:FK:Client
        if (p.isForeignKey || p.type === "FK" || (typeof p.type === "string" && p.type.startsWith("FK"))) {
          let targetEntity = p.fkEntity || p.targetEntity || p.name.replace(/Id$/, "");
          let targetModule: string | undefined;
          if (targetEntity.includes(".")) {
            const parts = targetEntity.split(".");
            targetModule = parts[0];
            targetEntity = parts[1];
          }
          const isCross = !!targetModule && targetModule !== moduleName;
          const relBaseName = p.name.replace(/Id$/, "");
          const relationName = relBaseName.charAt(0).toUpperCase() + relBaseName.slice(1);
          rels.push({
            name: relationName,
            target: { entity: targetEntity, module: targetModule },
            kind: "ManyToOne",
            scope: isCross ? "cross-module" : "intra-module",
            required: p.isRequired ?? p.required ?? true,
            onDelete: isCross ? undefined : "Restrict",
          });
        } else {
          const rawName = p.name || "Field";
          const pascalName = rawName.charAt(0).toUpperCase() + rawName.slice(1);
          props.push({
            name: pascalName,
            type: p.type || "string",
            required: p.isRequired ?? p.required ?? true,
            isNullable: p.isNullable ?? false,
            unique: p.isUnique ?? p.unique ?? false,
            indexed: p.isIndexed ?? p.indexed ?? false,
            maxLength: p.maxLength,
            minLength: p.minLength,
            min: p.min,
            max: p.max,
            precision: p.precision && p.scale ? [p.precision, p.scale] : undefined,
            defaultValue: p.defaultValue,
            isPii: p.isPii,
            enumValues: p.enumValues,
            labels: p.labels,
            ui: p.ui,
          });
        }
      }
    }

    return {
      name: rawEnt.name,
      pluralName: rawEnt.pluralName,
      icon: rawEnt.icon || "FileText",
      paradigm: rawEnt.paradigm || "anemic",
      kind: rawEnt.kind || "entity",
      properties: props,
      relations: rels,
      indexes: rawEnt.indexes || [],
      stateMachine: rawEnt.stateMachine,
      endpoints: rawEnt.endpoints || [],
      security: rawEnt.security,
      enterprise: rawEnt.enterprise || {
        multiTenant: true,
        softDelete: true,
        auditTrail: true,
        customFields: true,
        outbox: true,
      },
      ui: rawEnt.ui || {
        viewModes: ["Table"],
        formSurface: "Modal",
        bulk: { bulkDelete: true },
      },
      locales: rawEnt.locales,
    };
  });

  return {
    version: 1,
    source: raw.source || "studio",
    module: {
      name: moduleName,
      stack: raw.module?.stack || "full",
      workspaceType: raw.module?.workspaceType || "Module",
      contextScope: raw.module?.contextScope || "TenantOnly",
      icon: raw.module?.icon || "Folder",
    },
    entities: entities.length > 0 ? entities : [{
      name: "DefaultItem",
      properties: [{ name: "Name", type: "string", required: true, maxLength: 100 }],
    }],
  };
}
