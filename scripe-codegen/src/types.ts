/**
 * SCRIPE Codegen — Unified Type Definitions
 * Source of truth for Blueprint v1, generators, rendering, and diagnostics.
 */

export interface BlueprintV1 {
  $schema?: string;
  version: 1;
  source?: "studio" | "cli" | "ai" | "imported";
  module: ModuleSpec;
  entities: EntitySpec[];
}

export interface ModuleSpec {
  name: string;
  stack?: "full" | "backend" | "frontend";
  workspaceType?: "Module" | "Core" | "Host";
  contextScope?: "TenantOnly" | "Global" | "CrossTenant";
  icon?: string;
  featureFlag?: string | null;
  colorHue?: number | null;
  homeRoute?: string | null;
  platformHomeRoute?: string | null;
  requiredPermission?: string | null;
}

export type EntityParadigm = "ddd" | "anemic";
export type EntityKind = "entity" | "join" | "lookup" | "aggregate-root";

export interface EntitySpec {
  name: string;
  pluralName?: string;
  icon?: string;
  paradigm?: EntityParadigm;
  kind?: EntityKind;
  properties: PropertySpec[];
  relations?: RelationSpec[];
  indexes?: CompositeIndexSpec[];
  stateMachine?: StateMachineSpec;
  endpoints?: CustomEndpointSpec[];
  security?: SecuritySpec;
  enterprise?: EnterpriseSpec;
  lookup?: boolean | LookupSpec;
  ui?: UiSpec;
  locales?: LocalesSpec;
  generation?: GenerationSpec;
}

export type PropertyType =
  | "string"
  | "int"
  | "decimal"
  | "bool"
  | "datetime"
  | "guid"
  | "enum"
  | "json";

export interface PropertyUiSpec {
  list?: boolean;
  form?: boolean;
  detail?: boolean;
  pin?: "left" | "right" | "none";
  colSpan?: number;
  widget?: string;
  sortable?: boolean;
  filterable?: boolean;
  searchable?: boolean;
  readOnly?: boolean;
}

export interface PropertySpec {
  name: string;
  type: PropertyType;
  required?: boolean;
  isNullable?: boolean;
  unique?: boolean;
  indexed?: boolean;
  maxLength?: number;
  minLength?: number;
  min?: number;
  max?: number;
  pattern?: string;
  autoSequencePattern?: string;
  precision?: [number, number];
  scale?: number;
  defaultValue?: string;
  isPii?: boolean;
  enumValues?: string[];
  isFlags?: boolean;
  formula?: string;
  format?: string;
  labels?: {
    en?: string;
    ar?: string;
  };
  ui?: PropertyUiSpec;
}

export type RelationKind = "ManyToOne" | "OneToMany" | "OneToOne" | "ManyToMany";
export type RelationScope = "intra-module" | "cross-module";
export type DeleteBehavior = "Restrict" | "Cascade" | "SetNull";

export interface RelationTarget {
  entity: string;
  module?: string;
}

export interface RelationSpec {
  id?: string;
  name: string;
  target: RelationTarget;
  kind: RelationKind;
  scope?: RelationScope;
  required?: boolean;
  onDelete?: DeleteBehavior;
  displayField?: string;
  inverse?: string;
  sourceEntity?: string;
  navigationProperty?: string;
  inverseCollection?: string;
}

export type ModuleBlueprint = BlueprintV1;

export interface CompositeIndexSpec {
  name?: string;
  columns: string[];
  unique?: boolean;
  filter?: string;
}

export interface StateMachineTransition {
  action: string;
  from: string[];
  to: string;
}

export interface StateMachineSpec {
  field: string;
  initial?: string;
  transitions: StateMachineTransition[];
}

export interface EndpointParam {
  name: string;
  type: string;
  required?: boolean;
}

export interface CustomEndpointSpec {
  name: string;
  method: "GET" | "POST" | "PUT" | "DELETE" | "PATCH";
  route: string;
  summary?: string;
  request?: EndpointParam[];
  responseType?: string;
  emitsEvent?: string;
  permission?: string;
  rateLimit?: string;
  requestFields?: string[] | string;
}

export type RateLimitPolicy =
  | "per-user"
  | "read-api"
  | "mutation-api"
  | "export-heavy"
  | "PerIp"
  | "Global"
  | "Login"
  | "webhook";

export const SUPPORTED_ROW_FILTERS = [
  "None",
  "TenantOnly",
  "OwnerOnly",
  "Department",
  "DepartmentScoped",
  "TenantAndOwner",
] as const;

export type RowFilterScope = (typeof SUPPORTED_ROW_FILTERS)[number];

export interface SecuritySpec {
  rbac?: Record<string, string[]>;
  defaultRoleGrants?: Record<string, string[]>;
  rateLimitPolicy?: RateLimitPolicy;
  distributedLock?: boolean;
  idempotent?: boolean;
  operationalUserOnly?: boolean;
  rowFilter?: RowFilterScope;
}

export interface GdprRetentionSpec {
  days: number;
  anonymizePii?: boolean;
}

export interface LookupSpec {
  enabled?: boolean;
  displayField?: string;
  searchFields?: string[];
  modulePrefix?: string;
}

export interface DataExchangeSpec {
  enabled?: boolean;
  quotaFeatureKey?: string;
}

export interface EnterpriseSpec {
  multiTenant?: boolean;
  softDelete?: boolean;
  auditTrail?: boolean;
  customFields?: boolean;
  outbox?: boolean;
  webhooks?: boolean;
  cache?: boolean;
  optimisticConcurrency?: boolean;
  gdprRetention?: boolean | GdprRetentionSpec;
  lookupProvider?: boolean | LookupSpec;
  dataExchange?: boolean | DataExchangeSpec;
}

export interface UiSpec {
  viewModes?: Array<"Table" | "Kanban" | "CardGrid" | "Calendar" | "SplitPane">;
  defaultView?: "Table" | "Kanban" | "CardGrid" | "Calendar" | "SplitPane";
  kanbanGroupField?: string;
  calendarDateField?: string;
  formSurface?: "Modal" | "FullPage" | "SlideOverDrawer" | "Wizard";
  listColumns?: string[];
  searchableFields?: string[];
  bulk?: {
    bulkDelete?: boolean;
    csvExport?: boolean;
    csvImport?: boolean;
    pdfPrint?: boolean;
  };
}

export interface LocaleContent {
  singular?: string;
  plural?: string;
  fields?: Record<string, string>;
}

export interface LocalesSpec {
  en?: LocaleContent;
  ar?: LocaleContent;
}

export interface GenerationSpec {
  seedRows?: number;
  tests?: {
    unit?: boolean;
    integration?: boolean;
    e2e?: boolean;
    storybook?: boolean;
  };
}

/** Layout coordinates for the interactive ERD visual canvas */
export interface EntityCanvasLayout {
  x: number;
  y: number;
  width?: number;
  height?: number;
  collapsed?: boolean;
}

export interface BlueprintLayout {
  version: 1;
  module: string;
  entities: Record<string, EntityCanvasLayout>;
}

/** Diagnostic issue returned by validation */
export interface Diagnostic {
  code: string;
  message: string;
  severity: "error" | "warning" | "info";
  path?: string;
  entity?: string;
  property?: string;
  capabilityId?: string;
}

/** Rendered file output */
export interface RenderedFile {
  path: string;
  content: string;
  status?: "NEW" | "MODIFIED" | "UNCHANGED" | "DELETED";
  beforeContent?: string;
  diff?: string;
  entity?: string;
}

/** Repo path layout helper */
export interface RepoLayout {
  backendRoot?: string;
  frontendRoot?: string;
  backendModulePath: (moduleName: string) => string;
  frontendModulePath: (moduleName: string) => string;
  apiControllersPath: (moduleName: string) => string;
}

export interface RenderOutput {
  files: RenderedFile[];
  wiring: import("./wiring-intents.js").WiringIntent[];
}

export const DEFAULT_LAYOUT: RepoLayout = {
  backendRoot: "SCRIPE-Backend/src",
  frontendRoot: "SCRIPE-Frontend/src",
  backendModulePath: (mod: string) => `SCRIPE-Backend/src/Modules/${mod}`,
  frontendModulePath: (mod: string) => {
    const kebab = mod.replace(/([a-z0-9])([A-Z])/g, "$1-$2").replace(/([A-Z])([A-Z][a-z])/g, "$1-$2").toLowerCase();
    return `SCRIPE-Frontend/src/modules/shared/${kebab}`;
  },
  apiControllersPath: (mod: string) => `SCRIPE-Backend/src/Host/API/Controllers/${mod}`,
};
