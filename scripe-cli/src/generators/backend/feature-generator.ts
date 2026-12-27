import { join } from "path";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "fs";
import { createFile, normalizeEndings } from "../../utils/file-ops.js";
import { createNamingContext, toCamelCase } from "../../utils/naming.js";
import { renderTemplate } from "../../utils/template-engine.js";
import { log } from "../../utils/logger.js";
import type { ResolvedConfig } from "../../config/scripe-config.js";
import type { ParsedProperty } from "../../parsers/property-parser.js";
import { renderStateMachineCsharp, validateStateMachine, type StateMachine } from "../../utils/state-machine.js";
import { wireApplicationMappingRule, wireDbContext, wireDI, wirePermissionSeeder, wireWebhookEvents, wireWebhookRegistry, wireMenuProviderItem, wireEntityTypeCatalogEntry, wireEntityExistenceCheckerEntry } from "./feature-wirers.js";
import { buildDataExchangeTemplateMetadata, isDataExchangeForbiddenTarget, resolveOperationalUserGuard, type ModuleSpec, type EntitySpec } from "@scripe/codegen";
import { blueprintEnablesDataExchange } from "../../utils/shared-foundations-capabilities.js";

export interface BackendFeatureResult {
      filesCreated: string[];
      filesModified: string[];
}

export interface BackendFeatureOptions {
      /** Whether queries/commands should include cache interfaces (default: true) */
      cacheable?: boolean;
      /** Whether to check for / append to soft-delete cleanup job (default: true) */
      cleanerBgService?: boolean;
      /** Whether to include IWebhookEmitter on generated CRUD commands */
      withWebhooks?: boolean;
      lookupProvider?: boolean;
      lookupDisplayField?: string;
      lookupSearchFields?: string[];
      /** Whether to register this module's entity with the cross-module entity-type catalog (default: true) */
      withCustomFields?: boolean;
      requiresTenantContext?: boolean;
      requiresPlatformContext?: boolean;
      featureFlag?: string;
      /** DDD aggregate (default) vs standard AuditableEntity */
      isDdd?: boolean;
      /** Domain actions that transition an enum property (DDD only) */
      stateMachine?: StateMachine;
      /** Optional BlueprintV1 EntitySpec when invoked via --from-blueprint */
      blueprintEntity?: EntitySpec;
      workspaceType?: ModuleSpec["workspaceType"];
      operationalUserOnly?: boolean;
      savedSecurity?: EntitySpec["security"];
      /** Generate IEntityDataExchangeProvider (Excel/CSV Import, Export, Smart Template) */
      dataExchange?: boolean;
}

/**
 * Lookup repositories deliberately bypass ambient EF filters so they can reapply the
 * registry-resolved tenant/platform scope before candidate selection. Refuse generation
 * if the module Infrastructure source declares any additional global filter that this
 * generated repository cannot prove it reapplies.
 */
export function findModuleQueryFilter(infrastructureDir: string): string | undefined {
      const pending = [infrastructureDir];
      while (pending.length > 0) {
            const directory = pending.pop()!;
            let entries;
            try {
                  entries = readdirSync(directory, { withFileTypes: true });
            } catch {
                  throw new Error(`--lookup-provider cannot inspect module Infrastructure source at ${directory}; refusing to bypass unknown query filters.`);
            }

            for (const entry of entries) {
                  const path = join(directory, entry.name);
                  if (entry.isSymbolicLink()) {
                        throw new Error(`--lookup-provider cannot inspect linked Infrastructure source at ${path}; refusing to bypass unknown query filters.`);
                  }
                  if (["bin", "obj", ".git"].includes(entry.name)) continue;
                  if (entry.isDirectory()) {
                        pending.push(path);
                        continue;
                  }
                  if (!entry.isFile() || !entry.name.toLowerCase().endsWith(".cs")) continue;
                  let source: string;
                  try {
                        source = readFileSync(path, "utf-8");
                  } catch {
                        throw new Error(`--lookup-provider cannot inspect module Infrastructure source file ${path}; refusing to bypass unknown query filters.`);
                  }
                  if (/\.\s*HasQueryFilter\s*\(/.test(source)) return path;
            }
      }
      return undefined;
}

function csharpClassBody(source: string, className: string): string | undefined {
      const declaration = new RegExp(`\\bclass\\s+${className}\\b`).exec(source);
      if (!declaration) return undefined;
      const openBrace = source.indexOf("{", declaration.index);
      if (openBrace < 0) return undefined;
      let depth = 0;
      for (let index = openBrace; index < source.length; index++) {
            if (source[index] === "{") depth++;
            else if (source[index] === "}" && --depth === 0) return source.slice(openBrace, index + 1);
      }
      return undefined;
}

/**
 * ADR-011 requires the module's generated provider migration models to include Core's
 * mapped Outbox/Inbox tables. Accept a base-context override inherited by all providers,
 * or explicit overrides on every provider context. Partial provider ownership is unsafe.
 */
export function hasCompleteOutboxMigrationOwnership(infrastructureDir: string, moduleName: string): boolean {
      const persistenceDir = join(infrastructureDir, "Persistence");
      const pending = [persistenceDir];
      const sources: string[] = [];
      while (pending.length > 0) {
            const directory = pending.pop()!;
            let entries;
            try {
                  entries = readdirSync(directory, { withFileTypes: true });
            } catch {
                  return false;
            }
            for (const entry of entries) {
                  const path = join(directory, entry.name);
                  if (entry.isSymbolicLink()) return false;
                  if (["bin", "obj", ".git"].includes(entry.name)) continue;
                  if (entry.isDirectory()) pending.push(path);
                  else if (entry.isFile() && entry.name.toLowerCase().endsWith(".cs")) {
                        try { sources.push(readFileSync(path, "utf-8")); } catch { return false; }
                  }
            }
      }

      const owns = (body: string | undefined) => Boolean(body && /IncludeOutboxInMigrations\s*=>\s*true\b/.test(body));
      const baseClass = sources
            .map((source) => csharpClassBody(source, `${moduleName}DbContext`))
            .find((body) => body !== undefined);
      if (owns(baseClass)) return true;

      return ["SqlServer", "Oracle", "PostgreSql"].every((provider) =>
            sources.some((source) => owns(csharpClassBody(source, `${provider}${moduleName}DbContext`)))
      );
}

/**
 * Generate a complete CRUD feature (entity) within an existing backend module.
 */
export async function generateBackendFeature(
      moduleName: string,
      entityName: string,
      properties: ParsedProperty[],
      config: ResolvedConfig,
      dryRun = false,
      featureOptions: BackendFeatureOptions = {}
): Promise<BackendFeatureResult> {
      const moduleNaming = createNamingContext(moduleName);
      const entityNaming = createNamingContext(entityName);
      const moduleDir = join(config.paths.backend.modulesDir, moduleNaming.name);
      const templatesDir = config.paths.cli.templatesDir;
      const bpEntity = featureOptions.blueprintEntity;
      const security = { ...featureOptions.savedSecurity, ...bpEntity?.security };
      const blueprintGuard = resolveOperationalUserGuard(featureOptions.workspaceType, security.operationalUserOnly);
      if (security.idempotent === true) {
            throw new Error(
                  `Blueprint entity '${entityName}' requests durable idempotency, but the CLI has no module-owned receipt/fingerprint contract. ` +
                  "Define operation identity, fingerprint/version, receipt transaction/retention, replay authorization and side-effect policy before generation."
            );
      }
      const cacheable = bpEntity?.enterprise?.cache !== undefined ? bpEntity.enterprise.cache : featureOptions.cacheable !== false;
      const cleanerBgService = featureOptions.cleanerBgService !== false; // default true
      const withWebhooks = bpEntity?.enterprise?.webhooks !== undefined ? bpEntity.enterprise.webhooks : featureOptions.withWebhooks === true;
      const withCustomFields = bpEntity?.enterprise?.customFields !== undefined ? bpEntity.enterprise.customFields : featureOptions.withCustomFields !== false;
      const lookupProvider = featureOptions.lookupProvider === true;
      const dataExchange =
            featureOptions.dataExchange === true ||
            (featureOptions.dataExchange !== false && blueprintEnablesDataExchange(bpEntity?.enterprise?.dataExchange));
      if (dataExchange && isDataExchangeForbiddenTarget(moduleNaming.name, entityNaming.name)) {
            throw new Error(`Data Exchange scaffolding is forbidden on entity '${entityNaming.name}' in module '${moduleNaming.name}'.`);
      }
      if (dataExchange && featureOptions.requiresPlatformContext === true) {
            throw new Error(`Data Exchange scaffolding on entity '${entityNaming.name}' requires tenant scope and cannot run with PlatformOnly context.`);
      }
      const isDdd = featureOptions.isDdd !== false; // default true
      if (lookupProvider && !withCustomFields) {
            throw new Error("--lookup-provider requires an entity-type catalog. Enable custom fields or add an explicit catalog registration first.");
      }
      const lookupRowFilter = security.rowFilter ?? "None";
      let lookupDisplayField: string | undefined;
      let lookupHasIsActive = false;
      let lookupIsActiveNullable = false;
      let lookupSearchProperties: Array<ParsedProperty & { isNullable: boolean }> = [];
      if (lookupProvider) {
            if (["OwnerOnly", "TenantAndOwner", "Department", "DepartmentScoped"].includes(lookupRowFilter)) {
                  throw new Error("--lookup-provider currently supports tenant scope only. Owner/department scope must be modeled by an owning-module provider.");
            }
            const lookupTenantId = properties.find((p) => p.name.toLowerCase() === "tenantid");
            const hasLookupTenantScope = bpEntity?.enterprise?.multiTenant === true ||
                  ["TenantOnly"].includes(lookupRowFilter) || Boolean(lookupTenantId);
            if (!hasLookupTenantScope) {
                  throw new Error("--lookup-provider requires a generated TenantId scope (blueprint enterprise.multiTenant=true, TenantOnly row filter, or an explicit TenantId property).");
            }

            const displayInput = featureOptions.lookupDisplayField?.trim();
            const display = properties.find((p) => p.name.toLowerCase() === displayInput?.toLowerCase());
            if (!displayInput || !display) {
                  throw new Error("--lookup-provider requires --lookup-display-field <string-property> so the owning module explicitly selects the label field.");
            }
            if (display.csharpType.replace(/\?$/, "") !== "string" || display.isForeignKey || display.isPii) {
                  throw new Error(`Lookup display field '${display.name}' must be a non-PII string property and cannot be a relationship.`);
            }
            const displayBlueprintProperty = bpEntity?.properties.find((p) => p.name.toLowerCase() === display.name.toLowerCase());
            if (displayBlueprintProperty?.isPii) {
                  throw new Error(`Lookup display field '${display.name}' is marked PII by the blueprint and cannot be exposed.`);
            }
            lookupDisplayField = display.name;

            const activeProperty = properties.find((property) => property.name.toLowerCase() === "isactive");
            if (activeProperty && activeProperty.csharpType.replace(/\?$/, "") !== "bool") {
                  throw new Error("When declared, IsActive must be a boolean lookup-status property.");
            }
            lookupHasIsActive = Boolean(activeProperty);
            lookupIsActiveNullable = activeProperty?.csharpType.endsWith("?") === true || activeProperty?.isNullable === true;

            const requestedSearchNames = featureOptions.lookupSearchFields?.length
                  ? featureOptions.lookupSearchFields
                  : properties.filter((p) => p.isSearchable === true).map((p) => p.name);
            const uniqueSearchNames = [...new Set(requestedSearchNames.map((name) => name.trim().toLowerCase()).filter(Boolean))];
            if (uniqueSearchNames.length === 0) {
                  throw new Error("--lookup-provider requires --lookup-search-fields or explicitly searchable property declarations.");
            }
            lookupSearchProperties = uniqueSearchNames.map((name) => {
                  const prop = properties.find((p) => p.name.toLowerCase() === name);
                  if (!prop) throw new Error(`Lookup search field '${name}' is not a declared property.`);
                  if (prop.csharpType.replace(/\?$/, "") !== "string" || prop.isForeignKey || prop.isPii) {
                        throw new Error(`Lookup search field '${prop.name}' must be a non-PII string property and cannot be a relationship.`);
                  }
                  const blueprintProperty = bpEntity?.properties.find((p) => p.name.toLowerCase() === prop.name.toLowerCase());
                  if (blueprintProperty?.isPii) {
                        throw new Error(`Lookup search field '${prop.name}' is marked PII by the blueprint and cannot be queried.`);
                  }
                  return { ...prop, isNullable: prop.isNullable };
            });
      }

      if (lookupProvider) {
            const infrastructureDir = join(moduleDir, `${moduleNaming.name}.Infrastructure`);
            const dbContextPath = join(infrastructureDir, "Persistence", `${moduleNaming.name}DbContext.cs`);
            if (!existsSync(dbContextPath)) {
                  throw new Error(`--lookup-provider requires the existing module DbContext at ${dbContextPath}; refusing to bypass unknown query filters.`);
            }
            const filterSourcePath = findModuleQueryFilter(infrastructureDir);
            if (filterSourcePath) {
                  throw new Error(`--lookup-provider cannot bypass a module query filter declared in ${filterSourcePath}. Review every visibility predicate and implement an exact-scope lookup repository before generating.`);
            }
            const testsProjectDir = join(config.paths.backend.root, "tests", `${moduleNaming.name}.Application.Tests`);
            ensureLookupTestProjectDependencies(testsProjectDir, moduleNaming.name, dryRun);
      }

      // Validate module exists
      if (!existsSync(moduleDir) && !dryRun) {
            throw new Error(
                  `Module "${moduleNaming.name}" does not exist at ${moduleDir}. ` +
                  `Run "scripe new-module ${moduleNaming.name}" first.`
            );
      }

      if (isDdd && !dryRun) {
            const infrastructureDir = join(moduleDir, `${moduleNaming.name}.Infrastructure`);
            if (!hasCompleteOutboxMigrationOwnership(infrastructureDir, moduleNaming.name)) {
                  throw new Error(
                        `DDD feature generation emits transactional domain events, but ${moduleNaming.name} provider DbContexts do not all declare IncludeOutboxInMigrations => true. ` +
                        "ADR-011 requires module-owned Outbox/Inbox migration models. Add the reviewed context override, generate and inspect provider migrations with the official scripe db workflow, then retry. No files were written."
                  );
            }
      }

      const result: BackendFeatureResult = {
            filesCreated: [],
            filesModified: [],
      };

      // Build template context with property information
      const enrichedProperties = properties.map((p) => {
            const bpProp = bpEntity?.properties.find((bp) => bp.name.toLowerCase() === p.name.toLowerCase());
            const enumCsharpType = p.isEnum ? `${entityNaming.name}${p.name}` : p.csharpType;
            const resolvedPrecision = bpProp?.precision?.[0] ?? p.precision;
            const resolvedScale = bpProp?.precision?.[1] ?? bpProp?.scale ?? p.scale;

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
                  // FK navigation + HasOne only for intra-module FKs (cross-module = logical Guid, no physical FK)
                  isPhysicalFk: p.isForeignKey && p.relationshipType !== "cross-module-guid",
                  hasPrecision: resolvedPrecision !== undefined || resolvedScale !== undefined,
                  precisionValue: resolvedPrecision ?? 18,
                  scaleValue: resolvedScale ?? 2,
                  isString: ["string"].some((t) => p.csharpType.startsWith(t)),
                  isNumeric: ["int", "decimal", "long", "double", "float"].some((t) => p.csharpType.startsWith(t)),
                  minLengthValue: p.csharpType.startsWith("string")
                        ? (p.constraints.find((c) => c.type === "min" || c.type === "minLength")?.value ?? bpProp?.minLength ?? p.minLength)
                        : undefined,
                  maxLengthValue: p.csharpType.startsWith("string")
                        ? (p.constraints.find((c) => c.type === "max" || c.type === "maxLength")?.value ?? bpProp?.maxLength ?? p.maxLength)
                        : undefined,
                  hasMinLength: p.csharpType.startsWith("string") &&
                        (p.constraints.find((c) => c.type === "min" || c.type === "minLength")?.value ?? bpProp?.minLength ?? p.minLength) !== undefined,
                  hasMaxLength: p.csharpType.startsWith("string") &&
                        (p.constraints.find((c) => c.type === "max" || c.type === "maxLength")?.value ?? bpProp?.maxLength ?? p.maxLength) !== undefined,
                  regexPattern: p.constraints.find((c) => c.type === "regex")?.pattern ?? bpProp?.pattern ?? p.pattern,
                  hasRegexPattern: Boolean(p.constraints.find((c) => c.type === "regex")?.pattern ?? bpProp?.pattern ?? p.pattern),
                  isEmail: Boolean(
                        p.format === "email" ||
                        bpProp?.format === "email" ||
                        p.constraints.some((c) => c.type === "email")
                  ),
                  hasRange: Boolean(
                        p.constraints.some((c) => c.type === "range") || (
                              ["int", "decimal", "long", "double", "float"].some((t) => p.csharpType.startsWith(t)) &&
                              ((p.constraints.find((c) => c.type === "min")?.value ?? bpProp?.min ?? p.minValue) !== undefined ||
                               (p.constraints.find((c) => c.type === "max")?.value ?? bpProp?.max ?? p.maxValue) !== undefined)
                        )
                  ),
                  rangeMin: (() => {
                        const rMin = p.constraints.find((c) => c.type === "range")?.min ?? (p.constraints.find((c) => c.type === "min")?.value ?? bpProp?.min ?? p.minValue);
                        if (rMin !== undefined && rMin !== null) return rMin;
                        return p.csharpType.startsWith("int") ? "int.MinValue" : "0";
                  })(),
                  rangeMax: (() => {
                        const rMax = p.constraints.find((c) => c.type === "range")?.max ?? (p.constraints.find((c) => c.type === "max")?.value ?? bpProp?.max ?? p.maxValue);
                        if (rMax !== undefined && rMax !== null) return rMax;
                        return p.csharpType.startsWith("int") ? "int.MaxValue" : "double.MaxValue";
                  })(),
                  minValue: ["int", "decimal", "long", "double", "float"].some((t) => p.csharpType.startsWith(t))
                        ? (p.constraints.find((c) => c.type === "min")?.value ?? bpProp?.min ?? p.minValue)
                        : undefined,
                  maxValue: ["int", "decimal", "long", "double", "float"].some((t) => p.csharpType.startsWith(t))
                        ? (p.constraints.find((c) => c.type === "max")?.value ?? bpProp?.max ?? p.maxValue)
                        : undefined,
                  hasMinValue: ["int", "decimal", "long", "double", "float"].some((t) => p.csharpType.startsWith(t)) &&
                        (p.constraints.find((c) => c.type === "min")?.value ?? bpProp?.min ?? p.minValue) !== undefined,
                  hasMaxValue: ["int", "decimal", "long", "double", "float"].some((t) => p.csharpType.startsWith(t)) &&
                        (p.constraints.find((c) => c.type === "max")?.value ?? bpProp?.max ?? p.maxValue) !== undefined,
                  isFlags: bpProp?.isFlags ?? p.isFlags ?? false,
                  formula: bpProp?.formula ?? p.formula,
                  isComputed: Boolean(bpProp?.formula ?? p.formula),
                  hasDefaultValue: csharpDefaultValue !== undefined,
                  csharpDefaultValue,
                  efDefaultValue,
                  auditRedacted: bpProp?.isPii ?? p.isPii ?? false,
                  autoSequencePattern: bpProp?.autoSequencePattern ?? p.autoSequencePattern,
                  isPii: bpProp?.isPii ?? p.isPii,
                  isRequired: bpProp ? bpProp.required !== false : p.isRequired,
                  showInList: bpProp?.ui?.list ?? p.showInList,
            };
      });

      const writeProperties = enrichedProperties.filter((p) => !p.isComputed && !p.formula);

      const autoSequenceProperties = enrichedProperties.filter((p) => Boolean(p.autoSequencePattern));
      const hasAutoSequence = autoSequenceProperties.length > 0;
      const hasSequenceGenerator = hasAutoSequence;

      // CRUD list search has no field-level visibility predicate. Never derive it from PII.
      const piiSearchProperties = properties.filter((p) => p.isSearchable && p.csharpType.startsWith("string") && !p.isForeignKey && p.isPii);
      if (piiSearchProperties.length > 0) {
            throw new Error(`PII property '${piiSearchProperties[0].name}' cannot be declared searchable without a module-owned FLS-aware query path.`);
      }
      const explicitSearchable = properties.filter((p) => p.isSearchable && p.csharpType.startsWith("string") && !p.isForeignKey && !p.isPii);
      const firstSearchable = properties.find(
            (p) => p.csharpType === "string" && !p.isForeignKey && !p.isPii
      );
      const searchProperties = (explicitSearchable.length > 0 ? explicitSearchable : firstSearchable ? [firstSearchable] : [])
            .map((p) => ({ name: p.name }));
      const firstSearchableProperty = searchProperties[0]?.name ?? "Name";

      // For list response, select first 5 non-FK properties that are visible in lists (PII is never listed)
      const listProperties = enrichedProperties
            .filter((p) => !p.isForeignKey && p.showInList !== false && !p.isPii)
            .slice(0, 5);

      const hasEnums = enrichedProperties.some((p) => p.isEnum);
      const enumProperties = enrichedProperties.filter((p) => p.isEnum);

      let stateMachineCode = "";
      if (featureOptions.stateMachine) {
            if (!isDdd) throw new Error("State machines require the DDD aggregate paradigm");
            validateStateMachine(featureOptions.stateMachine, properties);
            stateMachineCode = renderStateMachineCsharp(
                  featureOptions.stateMachine,
                  `${entityNaming.name}${featureOptions.stateMachine.field}`,
                  entityNaming.name
            );
      }

      const enrichedRelations = (bpEntity?.relations || []).map((r) => {
            const isCross = !!(r.target.module && r.target.module !== moduleNaming.name);
            return {
                  ...r,
                  isCrossModule: isCross,
                  required: r.required !== false,
                  onDelete: r.onDelete || "Restrict",
            };
      });

      const optimisticConcurrency = bpEntity?.enterprise?.optimisticConcurrency === true;
      const multiTenant = bpEntity
            ? bpEntity.enterprise?.multiTenant !== false
            : Boolean(featureOptions.requiresTenantContext ?? dataExchange);
      const rawGdpr = bpEntity?.enterprise?.gdprRetention;
      const gdprRetention = rawGdpr
            ? typeof rawGdpr === "object"
                  ? { days: rawGdpr.days || 90, anonymizePii: Boolean(rawGdpr.anonymizePii) }
                  : { days: 90, anonymizePii: true }
            : undefined;
      const rowFilter = security.rowFilter || (multiTenant ? "TenantOnly" : "None");
      const hasTenantIdProperty = enrichedProperties.some((p) => p.name.toLowerCase() === "tenantid");
      const hasTenantId = multiTenant && !hasTenantIdProperty;
      const hasTenantScope = multiTenant || hasTenantIdProperty || ["TenantOnly", "TenantAndOwner"].includes(rowFilter);
      if (dataExchange && !hasTenantScope) {
            throw new Error(`Data Exchange scaffolding on entity '${entityNaming.name}' requires tenant-scoped multi-tenancy.`);
      }
      const generateTenantIdProperty = (multiTenant || ["TenantOnly", "TenantAndOwner"].includes(rowFilter)) && !hasTenantIdProperty;
      const distributedLock = security.distributedLock === true;
      const dxConfig = typeof bpEntity?.enterprise?.dataExchange === "object" && bpEntity.enterprise.dataExchange !== null
            ? bpEntity.enterprise.dataExchange
            : undefined;
      const dxMeta = dataExchange
            ? buildDataExchangeTemplateMetadata(writeProperties, {
                    enFields: bpEntity?.locales?.en?.fields,
                    arFields: bpEntity?.locales?.ar?.fields,
                    quotaFeatureKey: dxConfig?.quotaFeatureKey,
              })
            : undefined;
      const dataExchangeEntityKey = dataExchange
            ? `${moduleNaming.name.toLowerCase()}.${entityNaming.kebabName}`
            : undefined;

      const context = {
            module: moduleNaming,
            entity: entityNaming,
            properties: enrichedProperties,
            writeProperties,
            relations: enrichedRelations,
            indexes: bpEntity?.indexes || [],
            listProperties,
            searchProperties,
            firstSearchableProperty,
            hasEnums,
            enumProperties,
            cacheable,
            cleanerBgService,
            withWebhooks,
            withCustomFields,
            lookupProvider,
            lookupDisplayField,
            lookupHasIsActive,
            lookupIsActiveNullable,
            lookupRepositoryClass: `${entityNaming.name}Repository`,
            lookupSearchProperties,
            entityTypeModulePrefix: moduleNaming.name.toLowerCase(),
            isDdd,
            stateMachineCode,
            hasTenantId,
            hasTenantScope,
            generateTenantIdProperty,
            optimisticConcurrency,
            hasOptimisticConcurrency: optimisticConcurrency,
            multiTenant,
            gdprRetention,
            rowFilter,
            distributedLock,
            hasDistributedLock: distributedLock,
            autoSequenceProperties,
            hasAutoSequence,
            hasSequenceGenerator,
            rateLimitPolicy: security.rateLimitPolicy || "per-user",
            operationalUserOnly: blueprintGuard || featureOptions.operationalUserOnly === true,
            endpoints: (bpEntity?.endpoints || []).map((ep) => ({
                  ...ep,
                  httpAttr: ep.method === "GET" ? "HttpGet" : ep.method === "POST" ? "HttpPost" : ep.method === "PUT" ? "HttpPut" : ep.method === "PATCH" ? "HttpPatch" : "HttpDelete",
                  hasIdParam: Boolean(ep.route && ep.route.includes("{id}")),
                  rateLimit: ep.rateLimit,
            })),
            dataExchange,
            ...(dataExchangeEntityKey ? { dataExchangeEntityKey } : {}),
            ...(dxMeta ?? {}),
      };

 log.header(`Feature: ${entityNaming.name} ${moduleNaming.name}`);

      // ── Domain Layer ──
      const domainDir = join(moduleDir, `${moduleNaming.name}.Domain`);

      // Domain Events
      await createFeatureFile(
            join(domainDir, "Events"),
            `${entityNaming.name}Events.cs`,
            "backend/feature/FeatureDomainEvents.cs.hbs",
            context, templatesDir, result, dryRun
      );

      // Domain Enums
      for (const p of enumProperties) {
            const enumName = `${entityNaming.name}${p.name}`;
            const isFlags = p.isFlags === true;
            const enumValues = p.enumValues || [];
            const nonNoneValues = enumValues.filter((v) => v.toLowerCase() !== "none");
            const enumEntries = isFlags
                  ? [{ name: "None", value: 0 }, ...nonNoneValues.map((v, i) => ({ name: v, value: 1 << i }))]
                  : enumValues.map((v, i) => ({ name: v, value: i }));
            const enumContext = {
                  ...context,
                  enumName,
                  name: p.name,
                  enumValues,
                  enumEntries,
                  isFlags,
            };
            await createFeatureFile(
                  join(domainDir, "Enums"),
                  `${enumName}.cs`,
                  "backend/feature/FeatureEnum.cs.hbs",
                  enumContext, templatesDir, result, dryRun
            );
      }

      await createFeatureFile(
            join(domainDir, "Entities"),
            `${entityNaming.name}.cs`,
            "backend/feature/FeatureEntity.cs.hbs",
            context, templatesDir, result, dryRun
      );

      await createFeatureFile(
            join(domainDir, "Interfaces"),
            `I${entityNaming.name}Repository.cs`,
            "backend/feature/FeatureIRepository.cs.hbs",
            context, templatesDir, result, dryRun
      );

      await createFeatureFile(
            join(domainDir, "Specifications"),
            `${entityNaming.name}SearchSpec.cs`,
            "backend/feature/FeatureSearchSpec.cs.hbs",
            context, templatesDir, result, dryRun
      );
      if (lookupProvider) {
            await createFeatureFile(
                  join(domainDir, "Specifications"),
                  `${entityNaming.name}LookupSearchSpec.cs`,
                  "backend/feature/FeatureLookupSearchSpec.cs.hbs",
                  context, templatesDir, result, dryRun
            );
      }

      // ── Application Layer ──
      const appDir = join(moduleDir, `${moduleNaming.name}.Application`);

      // Commands
      const commandsDir = join(appDir, "Commands");
      await createFeatureFile(commandsDir, `${entityNaming.name}Commands.cs`, "backend/feature/FeatureCommands.cs.hbs", context, templatesDir, result, dryRun);
      await createFeatureFile(commandsDir, `Create${entityNaming.name}CommandHandler.cs`, "backend/feature/FeatureCreateHandler.cs.hbs", context, templatesDir, result, dryRun);
      await createFeatureFile(commandsDir, `Update${entityNaming.name}CommandHandler.cs`, "backend/feature/FeatureUpdateHandler.cs.hbs", context, templatesDir, result, dryRun);
      await createFeatureFile(commandsDir, `Delete${entityNaming.name}CommandHandler.cs`, "backend/feature/FeatureDeleteHandler.cs.hbs", context, templatesDir, result, dryRun);
      await createFeatureFile(commandsDir, `Create${entityNaming.name}CommandValidator.cs`, "backend/feature/FeatureCreateCommandValidator.cs.hbs", context, templatesDir, result, dryRun);
      await createFeatureFile(commandsDir, `Update${entityNaming.name}CommandValidator.cs`, "backend/feature/FeatureUpdateCommandValidator.cs.hbs", context, templatesDir, result, dryRun);

      // Queries
      const queriesDir = join(appDir, "Queries");
      await createFeatureFile(queriesDir, `${entityNaming.name}Queries.cs`, "backend/feature/FeatureQueries.cs.hbs", context, templatesDir, result, dryRun);
      await createFeatureFile(queriesDir, `Get${entityNaming.namePlural}QueryHandler.cs`, "backend/feature/FeatureGetAllHandler.cs.hbs", context, templatesDir, result, dryRun);
      await createFeatureFile(queriesDir, `Get${entityNaming.name}ByIdQueryHandler.cs`, "backend/feature/FeatureGetByIdHandler.cs.hbs", context, templatesDir, result, dryRun);

      // DTOs
      const dtosDir = join(appDir, "DTOs");
      await createFeatureFile(dtosDir, `${entityNaming.name}ListResponse.cs`, "backend/feature/FeatureListResponse.cs.hbs", context, templatesDir, result, dryRun);
      await createFeatureFile(dtosDir, `${entityNaming.name}Response.cs`, "backend/feature/FeatureResponse.cs.hbs", context, templatesDir, result, dryRun);
      await createFeatureFile(dtosDir, `Create${entityNaming.name}Request.cs`, "backend/feature/FeatureCreateRequest.cs.hbs", context, templatesDir, result, dryRun);
      await createFeatureFile(dtosDir, `Update${entityNaming.name}Request.cs`, "backend/feature/FeatureUpdateRequest.cs.hbs", context, templatesDir, result, dryRun);

      // Explicit mapping rule
      await createFeatureFile(
            join(appDir, "Mapping"),
            `${entityNaming.name}MappingRule.cs`,
            "backend/feature/FeatureMappingRule.cs.hbs",
            context, templatesDir, result, dryRun
      );

      if (lookupProvider) {
            await createFeatureFile(
                  join(appDir, "Services"),
                  `${entityNaming.name}EntityLookupProvider.cs`,
                  "backend/feature/FeatureEntityLookupProvider.cs.hbs",
                  context, templatesDir, result, dryRun
            );
      }

      // ── Infrastructure Layer ──
      const infraDir = join(moduleDir, `${moduleNaming.name}.Infrastructure`);

      // Entity Configuration
      await createFeatureFile(
            join(infraDir, "Persistence", "Configurations"),
            `${entityNaming.name}Configuration.cs`,
            "backend/feature/FeatureEntityConfig.cs.hbs",
            context, templatesDir, result, dryRun
      );

      // Repository Implementation
      await createFeatureFile(
            join(infraDir, "Persistence", "Repositories"),
            `${entityNaming.name}Repository.cs`,
            "backend/feature/FeatureRepository.cs.hbs",
            context, templatesDir, result, dryRun
      );

      if (dataExchange) {
            await createFeatureFile(
                  join(infraDir, "DataExchange"),
                  `${entityNaming.name}DataExchangeProvider.cs`,
                  "backend/feature/FeatureEntityDataExchangeProvider.cs.hbs",
                  context, templatesDir, result, dryRun
            );
      }

      // ── Controller ──
      const controllersDir = join(config.paths.backend.hostDir, "Controllers", moduleNaming.name);
      await createFeatureFile(
            controllersDir,
            `${entityNaming.namePlural}Controller.cs`,
            "backend/feature/FeatureController.cs.hbs",
            context, templatesDir, result, dryRun
      );

      // ── Scaffolding Unit Tests for Feature ──
      const testsProjectDir = join(config.paths.backend.root, "tests", `${moduleNaming.name}.Application.Tests`);
      await createFeatureFile(
            join(testsProjectDir, "Commands"),
            `Create${entityNaming.name}CommandHandlerTests.cs`,
            "backend/feature/FeatureCreateHandlerTests.cs.hbs",
            context, templatesDir, result, dryRun
      );
      await createFeatureFile(
            join(testsProjectDir, "Commands"),
            `Update${entityNaming.name}CommandHandlerTests.cs`,
            "backend/feature/FeatureUpdateHandlerTests.cs.hbs",
            context, templatesDir, result, dryRun
      );
      await createFeatureFile(
            join(testsProjectDir, "Commands"),
            `Delete${entityNaming.name}CommandHandlerTests.cs`,
            "backend/module/DeleteEntityCommandHandlerTests.cs.hbs",
            context, templatesDir, result, dryRun
      );
      await createFeatureFile(
            join(testsProjectDir, "Queries"),
            `Get${entityNaming.name}ByIdQueryHandlerTests.cs`,
            "backend/module/GetEntityByIdQueryHandlerTests.cs.hbs",
            context, templatesDir, result, dryRun
      );
      if (lookupProvider) {
            await createFeatureFile(
                  join(testsProjectDir, "Services"),
                  `${entityNaming.name}EntityLookupProviderTests.cs`,
                  "backend/feature/FeatureEntityLookupProviderTests.cs.hbs",
                  context, templatesDir, result, dryRun
            );
            await createFeatureFile(
                  join(testsProjectDir, "Persistence"),
                  `${entityNaming.name}LookupRepositoryScopeTests.cs`,
                  "backend/feature/FeatureLookupRepositoryScopeTests.cs.hbs",
                  context, templatesDir, result, dryRun
            );
      }

      // ── Auto-Wiring ──
      if (!dryRun) {
            log.blank();
            log.header("Auto-Wiring into existing module");

            // ── 1. Wire DbContext  add DbSet ──
            try {
                  wireDbContext(infraDir, moduleNaming, entityNaming);
                  log.modified(`${moduleNaming.name}DbContext.cs (added DbSet<${entityNaming.name}>)`);
                  result.filesModified.push(join(infraDir, "Persistence", `${moduleNaming.name}DbContext.cs`));
            } catch (e) {
                  log.warn(`Could not modify DbContext: ${(e as Error).message}`);
            }

            // ── 2. Wire DI  add repository registration ──
            try {
                  wireDI(infraDir, moduleNaming, entityNaming, lookupProvider, dataExchange);
                  log.modified(`DependencyInjection.cs (added I${entityNaming.name}Repository${dataExchange ? ` + ${entityNaming.name}DataExchangeProvider` : ""})`);
                  result.filesModified.push(join(infraDir, "DependencyInjection.cs"));
            } catch (e) {
                  log.warn(`Could not modify DI: ${(e as Error).message}`);
            }

            // 2b. Wire Application DI: add mapping rule registration
            try {
                  wireApplicationMappingRule(appDir, moduleNaming, entityNaming);
                  log.modified(`Application/DependencyInjection.cs (added ${entityNaming.name}MappingRule)`);
                  result.filesModified.push(join(appDir, "DependencyInjection.cs"));
            } catch (e) {
                  log.warn(`Could not modify Application DI: ${(e as Error).message}`);
            }

            // 3. Seed permissions in Identity's PermissionSeeder.cs
            try {
                  const seederPath = join(
                        config.paths.backend.modulesDir,
                        "Identity", "Identity.Infrastructure", "Persistence", "Seeding", "PermissionSeeder.cs"
                  );
                  if (existsSync(seederPath)) {
                        wirePermissionSeeder(seederPath, entityNaming, moduleNaming.name, dataExchange);
                        log.modified("PermissionSeeder.cs (added entity permissions)");
                        result.filesModified.push(seederPath);
                  } else {
 log.warn("PermissionSeeder.cs not found skipping permission seeding");
                  }
            } catch (e) {
                  log.warn(`Could not modify PermissionSeeder.cs: ${(e as Error).message}`);
            }

            // 4. Check for existing cleanup job and inform about the new entity
            if (cleanerBgService) {
                  const cleanupJobPath = join(
                        infraDir, "BackgroundJobs",
                        `${moduleNaming.name}SoftDeleteCleanupJob.cs`
                  );
                  if (existsSync(cleanupJobPath)) {
                        log.success(
 `${moduleNaming.name}SoftDeleteCleanupJob auto-discovers ${entityNaming.name} no changes needed`
                        );
                  } else {
                        log.warn(
                              `No SoftDeleteCleanupJob found for ${moduleNaming.name}. ` +
                              `Soft-deleted ${entityNaming.namePlural} will NOT be permanently cleaned up. ` +
                              `Re-create the module with cleanup, or add a job manually.`
                        );
                  }
            }

            // 5. Wire webhook event registration (when --with-webhooks)
            if (withWebhooks) {
                  try {
                        const appDiPath = join(appDir, "DependencyInjection.cs");
                        if (existsSync(appDiPath)) {
                              wireWebhookEvents(appDiPath, moduleNaming, entityNaming);
                              log.modified(`WebhookEventCatalog.cs (registered ${entityNaming.name} webhook events)`);
                              result.filesModified.push(join(appDir, "WebhookEventCatalog.cs"));
                        }
                  } catch (e) {
                        log.warn(`Could not register webhook events: ${(e as Error).message}`);
                  }
                  try {
                        const infraDiPath = join(infraDir, "DependencyInjection.cs");
                        if (existsSync(infraDiPath)) {
                              wireWebhookRegistry(infraDiPath, moduleNaming);
                              log.modified(`Infrastructure/DependencyInjection.cs (wired IWebhookEventRegistry)`);
                        }
                  } catch (e) {
                        log.warn(`Could not wire webhook registry: ${(e as Error).message}`);
                  }
            }

            // ── 6. Wire menu item in MenuProvider ──
            try {
                  const menuProviderPath = join(
                        infraDir, "Providers", `${moduleNaming.name}MenuProvider.cs`
                  );
                  if (existsSync(menuProviderPath)) {
                        wireMenuProviderItem(
                              menuProviderPath,
                              moduleNaming,
                              entityNaming,
                              featureOptions.requiresTenantContext ?? false,
                              featureOptions.requiresPlatformContext ?? false,
                              featureOptions.featureFlag || null
                        );
                        log.modified(`${moduleNaming.name}MenuProvider.cs (added menu item)`);
                        result.filesModified.push(menuProviderPath);
                  }
            } catch (e) {
                  log.warn(`Could not modify MenuProvider: ${(e as Error).message}`);
            }

            // ── 7. Wire entity-type catalog + existence checker entry (when custom fields enabled) ──
            // Guarded on withCustomFields alone: unlike step 5's webhook wirers,
            // these two handle the file-does-not-exist case themselves (a module
            // generated before Phase 6, or with --no-custom-fields, has neither
            // file yet), so an existsSync pre-check here would skip exactly the
            // case they exist to cover.
            if (withCustomFields) {
                  try {
                        const catalogPath = join(appDir, `${moduleNaming.name}EntityTypeCatalog.cs`);
                        wireEntityTypeCatalogEntry(catalogPath, moduleNaming, entityNaming);
                        log.modified(`${moduleNaming.name}EntityTypeCatalog.cs (registered ${entityNaming.name})`);
                        result.filesModified.push(catalogPath);
                  } catch (e) {
                        log.warn(`Could not wire entity-type catalog: ${(e as Error).message}`);
                  }
                  try {
                        const checkerPath = join(appDir, "Services", `${moduleNaming.name}EntityExistenceChecker.cs`);
                        wireEntityExistenceCheckerEntry(checkerPath, moduleNaming, entityNaming);
                        log.modified(`${moduleNaming.name}EntityExistenceChecker.cs (added ${entityNaming.name} case)`);
                        result.filesModified.push(checkerPath);
                  } catch (e) {
                        log.warn(`Could not wire entity existence checker: ${(e as Error).message}`);
                  }
            }
      }

      return result;
}

function ensureLookupTestProjectDependencies(testsProjectDir: string, moduleName: string, dryRun: boolean): void {
      const projectPath = join(testsProjectDir, `${moduleName}.Application.Tests.csproj`);
      if (!existsSync(projectPath)) {
            throw new Error(`--lookup-provider requires the existing test project '${projectPath}' so repository scope behavior can be compiled and tested.`);
      }
      if (dryRun) return;

      let project = readFileSync(projectPath, "utf-8");
      const infrastructureProjectPath = join(testsProjectDir, "..", "..", "src", "Modules", moduleName, `${moduleName}.Infrastructure`, `${moduleName}.Infrastructure.csproj`);
      if (!existsSync(infrastructureProjectPath)) {
            throw new Error(`--lookup-provider requires the existing Infrastructure project at '${infrastructureProjectPath}' to align its repository test dependencies.`);
      }
      const infrastructureProject = readFileSync(infrastructureProjectPath, "utf-8");
      const efVersion = infrastructureProject.match(/<PackageReference\s+Include="Microsoft\.EntityFrameworkCore\.SqlServer"\s+Version="([^"]+)"/i)?.[1];
      if (!efVersion) {
            throw new Error(`Cannot determine Microsoft.EntityFrameworkCore version from '${infrastructureProjectPath}'. Align the test provider package explicitly before generating lookup tests.`);
      }
      const additions: string[] = [];
      const inMemoryPackagePattern = /<PackageReference\s+Include="Microsoft\.EntityFrameworkCore\.InMemory"\s+Version="([^"]+)"\s*\/>/i;
      const existingInMemoryPackage = project.match(inMemoryPackagePattern);
      if (existingInMemoryPackage && existingInMemoryPackage[1] !== efVersion) {
            project = project.replace(existingInMemoryPackage[0], existingInMemoryPackage[0].replace(existingInMemoryPackage[1]!, efVersion));
      } else if (project.includes("Microsoft.EntityFrameworkCore.InMemory") && !existingInMemoryPackage) {
            throw new Error(`--lookup-provider found a centrally managed InMemory dependency in '${projectPath}'. Align it with EF Core ${efVersion} before generating repository tests.`);
      } else if (!existingInMemoryPackage) {
            additions.push(`    <PackageReference Include="Microsoft.EntityFrameworkCore.InMemory" Version="${efVersion}" />`);
      }
      const infrastructureReference = `../../src/Modules/${moduleName}/${moduleName}.Infrastructure/${moduleName}.Infrastructure.csproj`;
      if (!project.includes(infrastructureReference)) {
            additions.push(`    <ProjectReference Include="${infrastructureReference}" />`);
      }
      if (!additions.length) return;
      const itemGroup = `\n  <ItemGroup>\n${additions.join("\n")}\n  </ItemGroup>\n`;
      if (!project.includes("</Project>")) throw new Error(`Test project '${projectPath}' is not valid project XML.`);
      project = project.replace("</Project>", `${itemGroup}</Project>`);
      writeFileSync(projectPath, project, "utf-8");
}

// ── Helpers ──

async function createFeatureFile(
      dir: string,
      fileName: string,
      templatePath: string,
      context: Record<string, unknown>,
      templatesDir: string,
      result: BackendFeatureResult,
      dryRun: boolean
): Promise<void> {
      const filePath = join(dir, fileName);
      const content = renderTemplate(templatesDir, templatePath, context);
      const normalized = normalizeEndings(content, fileName.endsWith(".cs"));

      if (dryRun) {
            log.dryRun(filePath);
      } else {
            const created = createFile(filePath, normalized);
            if (created) {
                  log.created(filePath);
                  result.filesCreated.push(filePath);
            } else {
                  log.skipped(filePath);
            }
      }
}

// All wirer functions are in ./feature-wirers.ts
