/**
 * Pure Feature Renderer for SCRIPE
 * Zero Node I/O: produces rendered files and wiring intents completely in memory.
 */

import {
  SUPPORTED_ROW_FILTERS,
  type BlueprintV1,
  type RepoLayout,
  type RenderOutput,
  type RenderedFile,
  type EntitySpec,
} from "../types.js";
import { resolveOperationalUserGuard } from "../validate.js";
import { DEFAULT_LAYOUT } from "../types.js";
import type { WiringIntent } from "../wiring-intents.js";
import { createNamingContext, toCamelCase } from "../utils/naming.js";
import { propertySpecToParsedProperty, type ParsedProperty } from "../utils/property-parser.js";
import { renderStateMachineCsharp } from "../utils/state-machine.js";
import { renderBundledTemplate } from "../template-engine.js";

import {
  buildDataExchangeTemplateMetadata,
  isDataExchangeForbiddenTarget,
} from "../utils/data-exchange.js";

const supportedEnterpriseOptions = new Set([
  "multiTenant",
  "softDelete",
  "auditTrail",
  "customFields",
  "outbox",
  "webhooks",
  "cache",
  "optimisticConcurrency",
  "gdprRetention",
  "lookupProvider",
  "dataExchange",
]);

const supportedSecurityOptions = new Set([
  "rbac",
  "defaultRoleGrants",
  "rateLimitPolicy",
  "distributedLock",
  "idempotent",
  "operationalUserOnly",
  "rowFilter",
]);

function rejectUnknownCapabilityOptions(entitySpec: EntitySpec, entityName: string): void {
  const unsupportedEnterpriseOptions = Object.keys(entitySpec.enterprise ?? {})
    .filter((key) => !supportedEnterpriseOptions.has(key));
  if (unsupportedEnterpriseOptions.length > 0) {
    throw new Error(
      `Entity "${entityName}" requests unsupported enterprise option(s): ${unsupportedEnterpriseOptions.join(", ")}. ` +
      "The current template schema does not generate these capabilities; generation is refused instead of silently dropping the selection."
    );
  }

  const unsupportedSecurityOptions = Object.keys(entitySpec.security ?? {})
    .filter((key) => !supportedSecurityOptions.has(key));
  if (unsupportedSecurityOptions.length > 0) {
    throw new Error(
      `Entity "${entityName}" requests unsupported security option(s): ${unsupportedSecurityOptions.join(", ")}. ` +
      "The current template schema does not generate these capabilities; generation is refused instead of silently dropping the selection."
    );
  }

  const rawRowFilter = entitySpec.security?.rowFilter;
  if (rawRowFilter !== undefined && !(SUPPORTED_ROW_FILTERS as readonly string[]).includes(rawRowFilter)) {
    throw new Error(
      `Entity "${entityName}" requests unsupported security.rowFilter "${String(rawRowFilter)}". ` +
      `Supported rowFilter values: ${SUPPORTED_ROW_FILTERS.join(", ")}.`
    );
  }
}

export function renderFeature(
  bp: BlueprintV1,
  entityName: string,
  layout: RepoLayout = DEFAULT_LAYOUT
): RenderOutput {
  const entitySpec = bp.entities.find(e => e.name === entityName);
  if (!entitySpec) {
    throw new Error(`Entity "${entityName}" not found in blueprint "${bp.module.name}".`);
  }
  rejectUnknownCapabilityOptions(entitySpec, entityName);

  const moduleNaming = createNamingContext(bp.module.name);
  const entityNaming = createNamingContext(entitySpec.name);

  const files: RenderedFile[] = [];
  const wiring: WiringIntent[] = [];

  const isDdd = entitySpec.paradigm !== "anemic";
  const cacheable = entitySpec.enterprise?.cache !== false;
  const withWebhooks = entitySpec.enterprise?.webhooks === true;
  const withCustomFields = entitySpec.enterprise?.customFields !== false;
  const cleanerBgService = entitySpec.enterprise?.softDelete !== false;
  const stack = bp.module.stack || "full";

  // Parse properties and map them
  const rawProps: ParsedProperty[] = entitySpec.properties.map(p => propertySpecToParsedProperty(p, entitySpec.name));

  const enrichedProperties = rawProps.map(p => {
    const bpProp = entitySpec.properties.find(bp => bp.name === p.name);
    const enumCsharpType = p.isEnum ? `${entityNaming.name}${p.name}` : p.csharpType;

    const rawDefault = bpProp?.defaultValue ?? p.defaultValue;
    let csharpDefaultValue: string | undefined;
    let efDefaultValue: string | undefined;

    if (rawDefault !== undefined && rawDefault !== null && rawDefault !== "") {
      if (p.isEnum) {
        csharpDefaultValue = `${enumCsharpType}.${rawDefault}`;
        efDefaultValue = `${enumCsharpType}.${rawDefault}`;
      } else if (p.csharpType.startsWith("string")) {
        csharpDefaultValue = JSON.stringify(String(rawDefault));
        efDefaultValue = JSON.stringify(String(rawDefault));
      } else if (p.csharpType.startsWith("bool")) {
        const b = String(rawDefault).toLowerCase() === "true" || rawDefault === "1";
        csharpDefaultValue = b ? "true" : "false";
        efDefaultValue = b ? "true" : "false";
      } else if (p.csharpType.startsWith("decimal")) {
        const clean = String(rawDefault).replace(/m$/i, "");
        csharpDefaultValue = `${clean}m`;
        efDefaultValue = `${clean}m`;
      } else if (p.csharpType.startsWith("int")) {
        const num = parseInt(String(rawDefault), 10);
        csharpDefaultValue = isNaN(num) ? "0" : `${num}`;
        efDefaultValue = csharpDefaultValue;
      } else if (p.csharpType.startsWith("long")) {
        const clean = String(rawDefault).replace(/L$/i, "");
        csharpDefaultValue = `${clean}L`;
        efDefaultValue = `${clean}L`;
      } else if (p.csharpType.startsWith("double")) {
        const clean = String(rawDefault).replace(/d$/i, "");
        csharpDefaultValue = `${clean}d`;
        efDefaultValue = `${clean}d`;
      } else if (p.csharpType.startsWith("float")) {
        const clean = String(rawDefault).replace(/f$/i, "");
        csharpDefaultValue = `${clean}f`;
        efDefaultValue = `${clean}f`;
      } else if (p.csharpType.startsWith("Guid")) {
        csharpDefaultValue = `Guid.Parse("${rawDefault}")`;
        efDefaultValue = `Guid.Parse("${rawDefault}")`;
      } else {
        csharpDefaultValue = String(rawDefault);
        efDefaultValue = String(rawDefault);
      }
    }

    return {
      ...p,
      camelName: toCamelCase(p.name),
      csharpType: p.isEnum ? enumCsharpType : p.csharpType,
      csharpResponseType: p.isEnum ? "string" : p.csharpType,
      isPhysicalFk: p.isForeignKey && p.relationshipType !== "cross-module-guid",
      auditRedacted: bpProp?.isPii ?? p.isPii ?? false,
      hasPrecision: p.precision !== undefined || p.scale !== undefined,
      precisionValue: p.precision ?? 18,
      scaleValue: p.scale ?? 2,
      isString: ["string"].some(t => p.csharpType.startsWith(t)),
      isNumeric: ["int", "decimal", "long", "double", "float"].some(t => p.csharpType.startsWith(t)),
      minLengthValue: p.csharpType.startsWith("string")
        ? (p.constraints.find(c => c.type === "min" || c.type === "minLength")?.value ?? bpProp?.minLength ?? p.minLength)
        : undefined,
      maxLengthValue: p.csharpType.startsWith("string")
        ? (p.constraints.find(c => c.type === "max" || c.type === "maxLength")?.value ?? bpProp?.maxLength ?? p.maxLength)
        : undefined,
      hasMinLength: p.csharpType.startsWith("string") &&
        (p.constraints.find(c => c.type === "min" || c.type === "minLength")?.value ?? bpProp?.minLength ?? p.minLength) !== undefined,
      hasMaxLength: p.csharpType.startsWith("string") &&
        (p.constraints.find(c => c.type === "max" || c.type === "maxLength")?.value ?? bpProp?.maxLength ?? p.maxLength) !== undefined,
      regexPattern: p.constraints.find(c => c.type === "regex")?.pattern ?? bpProp?.pattern ?? p.pattern,
      hasRegexPattern: Boolean(p.constraints.find(c => c.type === "regex")?.pattern ?? bpProp?.pattern ?? p.pattern),
      isEmail: Boolean(
        p.format === "email" ||
        bpProp?.format === "email" ||
        p.constraints.some(c => c.type === "email")
      ),
      hasRange: Boolean(
        p.constraints.some(c => c.type === "range") || (
          ["int", "decimal", "long", "double", "float"].some(t => p.csharpType.startsWith(t)) &&
          ((p.constraints.find(c => c.type === "min")?.value ?? bpProp?.min ?? p.minValue) !== undefined ||
           (p.constraints.find(c => c.type === "max")?.value ?? bpProp?.max ?? p.maxValue) !== undefined)
        )
      ),
      rangeMin: (() => {
        const rMin = p.constraints.find(c => c.type === "range")?.min ?? (p.constraints.find(c => c.type === "min")?.value ?? bpProp?.min ?? p.minValue);
        if (rMin !== undefined && rMin !== null) return rMin;
        return p.csharpType.startsWith("int") ? "int.MinValue" : "0";
      })(),
      rangeMax: (() => {
        const rMax = p.constraints.find(c => c.type === "range")?.max ?? (p.constraints.find(c => c.type === "max")?.value ?? bpProp?.max ?? p.maxValue);
        if (rMax !== undefined && rMax !== null) return rMax;
        return p.csharpType.startsWith("int") ? "int.MaxValue" : "double.MaxValue";
      })(),
      minValue: ["int", "decimal", "long", "double", "float"].some(t => p.csharpType.startsWith(t))
        ? (p.constraints.find(c => c.type === "min")?.value ?? bpProp?.min ?? p.minValue)
        : undefined,
      maxValue: ["int", "decimal", "long", "double", "float"].some(t => p.csharpType.startsWith(t))
        ? (p.constraints.find(c => c.type === "max")?.value ?? bpProp?.max ?? p.maxValue)
        : undefined,
      hasMinValue: ["int", "decimal", "long", "double", "float"].some(t => p.csharpType.startsWith(t)) &&
        (p.constraints.find(c => c.type === "min")?.value ?? bpProp?.min ?? p.minValue) !== undefined,
      hasMaxValue: ["int", "decimal", "long", "double", "float"].some(t => p.csharpType.startsWith(t)) &&
        (p.constraints.find(c => c.type === "max")?.value ?? bpProp?.max ?? p.maxValue) !== undefined,
      isFlags: bpProp?.isFlags ?? p.isFlags ?? false,
      formula: bpProp?.formula ?? p.formula,
      isComputed: Boolean(bpProp?.formula ?? p.formula),
      hasDefaultValue: csharpDefaultValue !== undefined,
      csharpDefaultValue,
      efDefaultValue,
    };
  });

  const writeProperties = enrichedProperties.filter(p => !p.isComputed && !p.formula);

  const piiSearchable = rawProps.find(p => p.isSearchable && p.csharpType.startsWith("string") && !p.isForeignKey && p.isPii);
  if (piiSearchable) {
    throw new Error(`PII property '${piiSearchable.name}' cannot be declared searchable without a module-owned FLS-aware query path.`);
  }
  const explicitSearchable = rawProps.filter(p => p.isSearchable && p.csharpType.startsWith("string") && !p.isForeignKey && !p.isPii);
  const firstSearchable = rawProps.find(p => p.csharpType === "string" && !p.isForeignKey && !p.isPii);
  const searchProperties = (explicitSearchable.length > 0 ? explicitSearchable : firstSearchable ? [firstSearchable] : [])
    .map(p => ({ name: p.name }));
  const firstSearchableProperty = searchProperties[0]?.name ?? "Name";

  const listProperties = enrichedProperties
    .filter(p => !p.isForeignKey && p.showInList !== false && !p.isPii)
    .slice(0, 5);

  const formProperties = enrichedProperties.filter(p => p.showInForm !== false && !p.isReadOnly);
  const firstDisplay = enrichedProperties.find(p => p.csharpType === "string" && !p.isForeignKey && !p.isPii);
  const firstDisplayProperty = firstDisplay ? toCamelCase(firstDisplay.name) : "id";

  const hasEnums = enrichedProperties.some(p => p.isEnum);
  const enumProperties = enrichedProperties.filter(p => p.isEnum);

  let stateMachineCode = "";
  if (entitySpec.stateMachine && isDdd) {
    const enumType = `${entityNaming.name}${entitySpec.stateMachine.field}`;
    stateMachineCode = renderStateMachineCsharp(
      entitySpec.stateMachine,
      enumType,
      entityNaming.name
    );
  }

  // Relations context
  const enrichedRelations = (entitySpec.relations || []).map(r => {
    const isCross = !!(r.target.module && r.target.module !== bp.module.name);
    return {
      ...r,
      isCrossModule: isCross,
      required: r.required !== false,
      onDelete: r.onDelete || "Restrict",
    };
  });

  const optimisticConcurrency = entitySpec.enterprise?.optimisticConcurrency === true;
  const multiTenant = entitySpec.enterprise?.multiTenant !== false;
  const rawGdpr = entitySpec.enterprise?.gdprRetention;
  const gdprRetention = rawGdpr
    ? typeof rawGdpr === "object"
      ? { days: rawGdpr.days || 90, anonymizePii: Boolean(rawGdpr.anonymizePii) }
      : { days: 90, anonymizePii: true }
    : undefined;
  const rowFilter = entitySpec.security?.rowFilter || (multiTenant ? "TenantOnly" : "None");
  const hasTenantIdProperty = enrichedProperties.some(p => p.name.toLowerCase() === "tenantid");
  const hasTenantScope = multiTenant || hasTenantIdProperty || ["TenantOnly", "TenantAndOwner"].includes(rowFilter);
  const generateTenantIdProperty = (multiTenant || ["TenantOnly", "TenantAndOwner"].includes(rowFilter)) && !hasTenantIdProperty;
  const operationalUserOnly = resolveOperationalUserGuard(bp.module.workspaceType, entitySpec.security?.operationalUserOnly);
  const autoSequenceProperties = enrichedProperties.filter(p => Boolean(p.autoSequencePattern));
  const hasAutoSequence = autoSequenceProperties.length > 0;

  // Lookup provider resolution
  const rawLookup = entitySpec.enterprise?.lookupProvider ?? entitySpec.lookup;
  const lookupConfig = typeof rawLookup === "object" ? rawLookup : undefined;
  const hasLookupProvider = rawLookup === true || Boolean(lookupConfig && lookupConfig.enabled !== false) || entitySpec.kind === "lookup";
  const lookupDisplayField = lookupConfig?.displayField?.trim();
  const lookupSearchFields = lookupConfig?.searchFields;
  if (hasLookupProvider) {
    if (!lookupDisplayField) {
      throw new Error(`Lookup provider on entity '${entitySpec.name}' requires an explicit displayField decision.`);
    }
    if (!lookupSearchFields?.length || lookupSearchFields.some(field => !field.trim())) {
      throw new Error(`Lookup provider on entity '${entitySpec.name}' requires an explicit non-empty searchFields allowlist.`);
    }
    const displayProperty = entitySpec.properties.find(p => p.name.toLowerCase() === lookupDisplayField.toLowerCase());
    if (!displayProperty || displayProperty.type !== "string" || displayProperty.isPii === true) {
      throw new Error(`Lookup displayField '${lookupDisplayField}' on entity '${entitySpec.name}' must name a declared non-PII string property.`);
    }
    for (const field of lookupSearchFields) {
      const searchProperty = entitySpec.properties.find(p => p.name.toLowerCase() === field.toLowerCase());
      if (!searchProperty || searchProperty.type !== "string" || searchProperty.isPii === true) {
        throw new Error(`Lookup searchField '${field}' on entity '${entitySpec.name}' must name a declared non-PII string property.`);
      }
    }
    if (["OwnerOnly", "Department", "DepartmentScoped", "TenantAndOwner"].includes(rowFilter)) {
      throw new Error(`Lookup provider on entity '${entitySpec.name}' cannot enforce security.rowFilter '${rowFilter}' with the current tenant-only lookup scope.`);
    }
  }
  const activeProperty = enrichedProperties.find(p => p.name.toLowerCase() === "isactive" && p.csharpType.replace(/\?$/, "") === "bool");
  const lookupHasIsActive = Boolean(activeProperty);
  const lookupIsActiveNullable = activeProperty?.csharpType.endsWith("?") === true || activeProperty?.isNullable === true;
  const lookupSearchProperties = lookupSearchFields && lookupSearchFields.length > 0
    ? lookupSearchFields.map(f => {
        const match = enrichedProperties.find(p => p.name.toLowerCase() === f.toLowerCase());
        return { name: match!.name, isNullable: match!.isNullable ?? false };
      })
    : [];
  const entityTypeModulePrefix = (lookupConfig?.modulePrefix || moduleNaming.kebabName).toLowerCase();

  const rawDataExchange = entitySpec.enterprise?.dataExchange;
  const hasDataExchange =
    rawDataExchange === true ||
    (typeof rawDataExchange === "object" && rawDataExchange !== null && rawDataExchange.enabled !== false);
  if (hasDataExchange) {
    if (isDataExchangeForbiddenTarget(moduleNaming.name, entityNaming.name)) {
      throw new Error(`Enterprise Data Exchange is forbidden on entity '${entityNaming.name}' in module '${moduleNaming.name}'.`);
    }
    if (!hasTenantScope) {
      throw new Error(`Enterprise Data Exchange on entity '${entityNaming.name}' requires tenant-scoped multi-tenancy.`);
    }
  }
  const dxConfig = typeof rawDataExchange === "object" && rawDataExchange !== null ? rawDataExchange : undefined;
  const dxMeta = hasDataExchange
    ? buildDataExchangeTemplateMetadata(writeProperties, {
        enFields: entitySpec.locales?.en?.fields,
        arFields: entitySpec.locales?.ar?.fields,
        quotaFeatureKey: dxConfig?.quotaFeatureKey,
      })
    : undefined;
  const dataExchangeEntityKey = hasDataExchange
    ? `${moduleNaming.name.toLowerCase()}.${entityNaming.kebabName}`
    : undefined;

  const templateContext: Record<string, unknown> = {
    module: moduleNaming,
    entity: entityNaming,
    isDdd,
    properties: enrichedProperties,
    writeProperties,
    relations: enrichedRelations,
    indexes: entitySpec.indexes || [],
    cacheable,
    withWebhooks,
    withCustomFields,
    cleanerBgService,
    optimisticConcurrency,
    multiTenant,
    hasTenantScope,
    generateTenantIdProperty,
    gdprRetention,
    rowFilter,
    operationalUserOnly,
    autoSequenceProperties,
    hasAutoSequence,
    lookupProvider: hasLookupProvider,
    lookupDisplayField,
    lookupHasIsActive,
    lookupIsActiveNullable,
    lookupRepositoryClass: `${entityNaming.name}Repository`,
    lookupSearchProperties,
    entityTypeModulePrefix,
    ui: entitySpec.ui ? {
      ...entitySpec.ui,
      kanbanGroupField: entitySpec.ui.kanbanGroupField ? toCamelCase(entitySpec.ui.kanbanGroupField) : undefined,
      calendarDateField: entitySpec.ui.calendarDateField ? toCamelCase(entitySpec.ui.calendarDateField) : undefined,
    } : undefined,
    entityLocales: entitySpec.locales,
    targetFramework: "net10.0",
    hasEnums,
    enumProperties,
    searchProperties,
    firstSearchableProperty,
    listProperties,
    formProperties,
    firstDisplayProperty,
    stateMachineCode,
    rateLimitPolicy: entitySpec.security?.rateLimitPolicy || "per-user",
    distributedLock: entitySpec.security?.distributedLock ?? false,
    endpoints: (entitySpec.endpoints || []).map((ep) => ({
      ...ep,
      hasIdParam: Boolean(ep.route && ep.route.includes("{id}")),
      rateLimit: ep.rateLimit,
    })),
    ...(withCustomFields
      ? { entityTypeKey: `${moduleNaming.name.toLowerCase()}.${entityNaming.kebabName}` }
      : {}),
    dataExchange: hasDataExchange,
    ...(dataExchangeEntityKey ? { dataExchangeEntityKey } : {}),
    ...(dxMeta ?? {}),
  };

  const backendModule = layout.backendModulePath(moduleNaming.name);
  const frontendModule = layout.frontendModulePath(moduleNaming.name);

  // ── Render Backend Feature Files ──
  if (stack === "full" || stack === "backend") {
    // 1. Events
    files.push({
      path: `${backendModule}/${moduleNaming.name}.Domain/Events/${entityNaming.name}Events.cs`,
      content: renderBundledTemplate("backend/feature/FeatureDomainEvents.cs.hbs", templateContext),
      status: "NEW",
    });

    // 2. Enums
    for (const p of enumProperties) {
      const enumName = `${entityNaming.name}${p.name}`;
      const isFlags = p.isFlags === true;
      const enumValues = p.enumValues || [];
      const nonNoneValues = enumValues.filter(v => v.toLowerCase() !== "none");
      const enumEntries = isFlags
        ? [{ name: "None", value: 0 }, ...nonNoneValues.map((v, i) => ({ name: v, value: 1 << i }))]
        : enumValues.map((v, i) => ({ name: v, value: i }));
      files.push({
        path: `${backendModule}/${moduleNaming.name}.Domain/Enums/${enumName}.cs`,
        content: renderBundledTemplate("backend/feature/FeatureEnum.cs.hbs", {
          ...templateContext,
          enumName,
          name: p.name,
          enumValues,
          enumEntries,
          isFlags,
        }),
        status: "NEW",
      });
    }

    // 3. Entity
    files.push({
      path: `${backendModule}/${moduleNaming.name}.Domain/Entities/${entityNaming.name}.cs`,
      content: renderBundledTemplate("backend/feature/FeatureEntity.cs.hbs", templateContext),
      status: "NEW",
    });

    // 4. IRepository
    files.push({
      path: `${backendModule}/${moduleNaming.name}.Domain/Interfaces/I${entityNaming.name}Repository.cs`,
      content: renderBundledTemplate("backend/feature/FeatureIRepository.cs.hbs", templateContext),
      status: "NEW",
    });

    // 5. SearchSpec
    files.push({
      path: `${backendModule}/${moduleNaming.name}.Domain/Specifications/${entityNaming.name}SearchSpec.cs`,
      content: renderBundledTemplate("backend/feature/FeatureSearchSpec.cs.hbs", templateContext),
      status: "NEW",
    });

    if (hasLookupProvider) {
      files.push({
        path: `${backendModule}/${moduleNaming.name}.Domain/Specifications/${entityNaming.name}LookupSearchSpec.cs`,
        content: renderBundledTemplate("backend/feature/FeatureLookupSearchSpec.cs.hbs", templateContext),
        status: "NEW",
      });
      files.push({
        path: `${backendModule}/${moduleNaming.name}.Application/Services/${entityNaming.name}EntityLookupProvider.cs`,
        content: renderBundledTemplate("backend/feature/FeatureEntityLookupProvider.cs.hbs", templateContext),
        status: "NEW",
      });
    }

    // 6. Commands & Handlers
    files.push({
      path: `${backendModule}/${moduleNaming.name}.Application/Commands/${entityNaming.name}Commands.cs`,
      content: renderBundledTemplate("backend/feature/FeatureCommands.cs.hbs", templateContext),
      status: "NEW",
    });
    files.push({
      path: `${backendModule}/${moduleNaming.name}.Application/Commands/Create${entityNaming.name}CommandHandler.cs`,
      content: renderBundledTemplate("backend/feature/FeatureCreateHandler.cs.hbs", templateContext),
      status: "NEW",
    });
    files.push({
      path: `${backendModule}/${moduleNaming.name}.Application/Commands/Update${entityNaming.name}CommandHandler.cs`,
      content: renderBundledTemplate("backend/feature/FeatureUpdateHandler.cs.hbs", templateContext),
      status: "NEW",
    });
    files.push({
      path: `${backendModule}/${moduleNaming.name}.Application/Commands/Delete${entityNaming.name}CommandHandler.cs`,
      content: renderBundledTemplate("backend/feature/FeatureDeleteHandler.cs.hbs", templateContext),
      status: "NEW",
    });
    files.push({
      path: `${backendModule}/${moduleNaming.name}.Application/Commands/Create${entityNaming.name}CommandValidator.cs`,
      content: renderBundledTemplate("backend/feature/FeatureCreateCommandValidator.cs.hbs", templateContext),
      status: "NEW",
    });
    files.push({
      path: `${backendModule}/${moduleNaming.name}.Application/Commands/Update${entityNaming.name}CommandValidator.cs`,
      content: renderBundledTemplate("backend/feature/FeatureUpdateCommandValidator.cs.hbs", templateContext),
      status: "NEW",
    });

    // 7. Queries & Handlers
    files.push({
      path: `${backendModule}/${moduleNaming.name}.Application/Queries/${entityNaming.name}Queries.cs`,
      content: renderBundledTemplate("backend/feature/FeatureQueries.cs.hbs", templateContext),
      status: "NEW",
    });
    files.push({
      path: `${backendModule}/${moduleNaming.name}.Application/Queries/Get${entityNaming.namePlural}QueryHandler.cs`,
      content: renderBundledTemplate("backend/feature/FeatureGetAllHandler.cs.hbs", templateContext),
      status: "NEW",
    });
    files.push({
      path: `${backendModule}/${moduleNaming.name}.Application/Queries/Get${entityNaming.name}ByIdQueryHandler.cs`,
      content: renderBundledTemplate("backend/feature/FeatureGetByIdHandler.cs.hbs", templateContext),
      status: "NEW",
    });

    // 8. DTOs
    files.push({
      path: `${backendModule}/${moduleNaming.name}.Application/DTOs/${entityNaming.name}ListResponse.cs`,
      content: renderBundledTemplate("backend/feature/FeatureListResponse.cs.hbs", templateContext),
      status: "NEW",
    });
    files.push({
      path: `${backendModule}/${moduleNaming.name}.Application/DTOs/${entityNaming.name}Response.cs`,
      content: renderBundledTemplate("backend/feature/FeatureResponse.cs.hbs", templateContext),
      status: "NEW",
    });
    files.push({
      path: `${backendModule}/${moduleNaming.name}.Application/DTOs/Create${entityNaming.name}Request.cs`,
      content: renderBundledTemplate("backend/feature/FeatureCreateRequest.cs.hbs", templateContext),
      status: "NEW",
    });
    files.push({
      path: `${backendModule}/${moduleNaming.name}.Application/DTOs/Update${entityNaming.name}Request.cs`,
      content: renderBundledTemplate("backend/feature/FeatureUpdateRequest.cs.hbs", templateContext),
      status: "NEW",
    });

    // 9. Mapping
    files.push({
      path: `${backendModule}/${moduleNaming.name}.Application/Mapping/${entityNaming.name}MappingRule.cs`,
      content: renderBundledTemplate("backend/feature/FeatureMappingRule.cs.hbs", templateContext),
      status: "NEW",
    });

    // 10. EF Configuration & Repository
    files.push({
      path: `${backendModule}/${moduleNaming.name}.Infrastructure/Persistence/Configurations/${entityNaming.name}Configuration.cs`,
      content: renderBundledTemplate("backend/feature/FeatureEntityConfig.cs.hbs", templateContext),
      status: "NEW",
    });
    files.push({
      path: `${backendModule}/${moduleNaming.name}.Infrastructure/Persistence/Repositories/${entityNaming.name}Repository.cs`,
      content: renderBundledTemplate("backend/feature/FeatureRepository.cs.hbs", templateContext),
      status: "NEW",
    });
    if (hasDataExchange) {
      files.push({
        path: `${backendModule}/${moduleNaming.name}.Infrastructure/DataExchange/${entityNaming.name}DataExchangeProvider.cs`,
        content: renderBundledTemplate("backend/feature/FeatureEntityDataExchangeProvider.cs.hbs", templateContext),
        status: "NEW",
      });
    }

    // 11. Controller
    files.push({
      path: `${layout.apiControllersPath(moduleNaming.name)}/${entityNaming.namePlural}Controller.cs`,
      content: renderBundledTemplate("backend/feature/FeatureController.cs.hbs", templateContext),
      status: "NEW",
    });

    // 12. Unit Tests
    const testsDir = `SCRIPE-Backend/tests/${moduleNaming.name}.Application.Tests`;
    files.push({
      path: `${testsDir}/Commands/Create${entityNaming.name}CommandHandlerTests.cs`,
      content: renderBundledTemplate("backend/feature/FeatureCreateHandlerTests.cs.hbs", templateContext),
      status: "NEW",
    });
    files.push({
      path: `${testsDir}/Commands/Update${entityNaming.name}CommandHandlerTests.cs`,
      content: renderBundledTemplate("backend/feature/FeatureUpdateHandlerTests.cs.hbs", templateContext),
      status: "NEW",
    });
    files.push({
      path: `${testsDir}/Commands/Delete${entityNaming.name}CommandHandlerTests.cs`,
      content: renderBundledTemplate("backend/module/DeleteEntityCommandHandlerTests.cs.hbs", templateContext),
      status: "NEW",
    });
    files.push({
      path: `${testsDir}/Queries/Get${entityNaming.name}ByIdQueryHandlerTests.cs`,
      content: renderBundledTemplate("backend/module/GetEntityByIdQueryHandlerTests.cs.hbs", templateContext),
      status: "NEW",
    });
    if (hasLookupProvider) {
      files.push({
        path: `${testsDir}/Services/${entityNaming.name}EntityLookupProviderTests.cs`,
        content: renderBundledTemplate("backend/feature/FeatureEntityLookupProviderTests.cs.hbs", templateContext),
        status: "NEW",
      });
      files.push({
        path: `${testsDir}/Persistence/${entityNaming.name}LookupRepositoryScopeTests.cs`,
        content: renderBundledTemplate("backend/feature/FeatureLookupRepositoryScopeTests.cs.hbs", templateContext),
        status: "NEW",
      });
    }

    // Wiring intents for Backend Feature
    wiring.push({
      kind: "db-context-dbset",
      module: moduleNaming.name,
      entity: entityNaming.name,
      pluralName: entityNaming.namePlural,
    });
    wiring.push({
      kind: "infra-di-repo",
      module: moduleNaming.name,
      entity: entityNaming.name,
    });
    if (hasLookupProvider) {
      wiring.push({
        kind: "infra-di-lookup",
        module: moduleNaming.name,
        entity: entityNaming.name,
      });
    }
    if (hasDataExchange) {
      wiring.push({
        kind: "infra-di-data-exchange",
        module: moduleNaming.name,
        entity: entityNaming.name,
      });
    }
    wiring.push({
      kind: "app-di-mapper",
      module: moduleNaming.name,
      entity: entityNaming.name,
    });
    wiring.push({
      kind: "permission-seeder",
      module: moduleNaming.name,
      entity: entityNaming.name,
    });

    if (withWebhooks) {
      wiring.push({ kind: "webhook-catalog", module: moduleNaming.name, entity: entityNaming.name });
      wiring.push({ kind: "webhook-registry", module: moduleNaming.name, entity: entityNaming.name });
    }
    if (withCustomFields) {
      wiring.push({ kind: "entity-type-catalog", module: moduleNaming.name, entity: entityNaming.name });
      wiring.push({ kind: "entity-existence-checker", module: moduleNaming.name, entity: entityNaming.name });
    }
    wiring.push({
      kind: "menu-provider-item",
      module: moduleNaming.name,
      entity: entityNaming.name,
      icon: entitySpec.icon,
    });
  }

  // ── Render Frontend Feature Files ──
  if (stack === "full" || stack === "frontend") {
    const featureDir = `${frontendModule}/${entityNaming.kebabName}`;

    files.push({
      path: `${featureDir}/src/domain/entities/${entityNaming.name}.ts`,
      content: renderBundledTemplate("frontend/feature/FeatureEntity.ts.hbs", templateContext),
      status: "NEW",
    });
    files.push({
      path: `${featureDir}/src/domain/interfaces/I${entityNaming.name}Repository.ts`,
      content: renderBundledTemplate("frontend/feature/FeatureIRepository.ts.hbs", templateContext),
      status: "NEW",
    });
    files.push({
      path: `${featureDir}/src/domain/interfaces/I${entityNaming.name}Service.ts`,
      content: renderBundledTemplate("frontend/feature/FeatureIService.ts.hbs", templateContext),
      status: "NEW",
    });
    files.push({
      path: `${featureDir}/src/data/models/${entityNaming.name}Model.ts`,
      content: renderBundledTemplate("frontend/feature/FeatureModel.ts.hbs", templateContext),
      status: "NEW",
    });
    files.push({
      path: `${featureDir}/src/data/mappers/${entityNaming.name}Mapper.ts`,
      content: renderBundledTemplate("frontend/feature/FeatureMapper.ts.hbs", templateContext),
      status: "NEW",
    });
    files.push({
      path: `${featureDir}/src/data/services/${entityNaming.kebabName}.endpoints.ts`,
      content: renderBundledTemplate("frontend/feature/FeatureEndpoints.ts.hbs", templateContext),
      status: "NEW",
    });
    files.push({
      path: `${featureDir}/src/data/services/${entityNaming.name}Service.ts`,
      content: renderBundledTemplate("frontend/feature/FeatureService.ts.hbs", templateContext),
      status: "NEW",
    });
    files.push({
      path: `${featureDir}/src/data/repositories/${entityNaming.name}Repository.ts`,
      content: renderBundledTemplate("frontend/feature/FeatureRepository.ts.hbs", templateContext),
      status: "NEW",
    });
    files.push({
      path: `${featureDir}/src/presentation/schemas/${entityNaming.name}Schema.ts`,
      content: renderBundledTemplate("frontend/feature/FeatureSchema.ts.hbs", templateContext),
      status: "NEW",
    });
    files.push({
      path: `${featureDir}/src/presentation/stores/use${entityNaming.name}Store.ts`,
      content: renderBundledTemplate("frontend/feature/FeatureStore.ts.hbs", templateContext),
      status: "NEW",
    });
    files.push({
      path: `${featureDir}/src/presentation/viewmodels/use${entityNaming.name}Queries.ts`,
      content: renderBundledTemplate("frontend/feature/FeatureQuery.ts.hbs", templateContext),
      status: "NEW",
    });
    files.push({
      path: `${featureDir}/src/presentation/viewmodels/use${entityNaming.name}ViewModel.ts`,
      content: renderBundledTemplate("frontend/feature/FeatureViewModel.ts.hbs", templateContext),
      status: "NEW",
    });
    files.push({
      path: `${featureDir}/src/presentation/views/${entityNaming.name}ListView.tsx`,
      content: renderBundledTemplate("frontend/feature/FeatureListView.tsx.hbs", templateContext),
      status: "NEW",
    });
    files.push({
      path: `SCRIPE-Frontend/src/routes/_modules/${moduleNaming.kebabName}/${entityNaming.kebabNamePlural}/index.tsx`,
      content: renderBundledTemplate("frontend/feature/FeaturePage.tsx.hbs", templateContext),
      status: "NEW",
    });
    const localesDir = `${featureDir}/locales`;
    files.push({
      path: `${localesDir}/${entityNaming.kebabName}.en.ts`,
      content: renderBundledTemplate("frontend/feature/FeatureLocalesEn.ts.hbs", templateContext),
      status: "NEW",
    });
    files.push({
      path: `${localesDir}/${entityNaming.kebabName}.ar.ts`,
      content: renderBundledTemplate("frontend/feature/FeatureLocalesAr.ts.hbs", templateContext),
      status: "NEW",
    });
    files.push({
      path: `${localesDir}/index.ts`,
      content: renderBundledTemplate("frontend/feature/FeatureLocalesIndex.ts.hbs", templateContext),
      status: "NEW",
    });

    // Wiring intents for Frontend Feature
    wiring.push({
      kind: "frontend-di-container",
      module: moduleNaming.name,
      entity: entityNaming.name,
    });
    wiring.push({
      kind: "frontend-permissions",
      module: moduleNaming.name,
      entity: entityNaming.name,
    });
    wiring.push({
      kind: "frontend-entity-permissions",
      module: moduleNaming.name,
      entity: entityNaming.name,
    });
  }

  for (const f of files) {
    f.entity = entityNaming.name;
  }

  return { files, wiring };
}
