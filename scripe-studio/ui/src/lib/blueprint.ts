// Studio-side model for `.scripe-blueprint.json` (shared format with `scripe new-module --from-blueprint`).
import {
  serializeProperties,
  type PropertyItem,
  type PropertyType,
} from "@/components/PropertyBuilder/PropertyBuilder";

export interface EnterpriseToggles {
  webhooks: boolean;
  cache: boolean;
  customFields: boolean;
  auditTrail: boolean;
  softDelete: boolean;
  multiTenant: boolean;
  outbox: boolean;
  optimisticConcurrency?: boolean;
  distributedLock?: boolean;
  idempotencyKey?: boolean;
}

export interface StateTransition {
  action: string;
  from: string[];
  to: string;
}

export interface StateMachineDef {
  /** Name of the enum property that carries the state */
  field: string;
  transitions: StateTransition[];
}

export interface CompositeIndexDef {
  id: string;
  name: string;
  columns: string[];
  isUnique: boolean;
  filterSql?: string;
}

export interface CustomEndpointDef {
  id: string;
  name: string;
  httpMethod: "POST" | "PATCH" | "PUT" | "GET";
  route: string;
  requestFields: string;
  emitsEvent?: string;
  permission?: string;
}

export type RowOwnershipPolicy = "TenantScoped" | "OwnerOnly" | "DepartmentScoped" | "PublicRead";
export type RateLimitPolicyName = "per-user" | "strict-write" | "public-read" | "global";

export interface SecurityGovernanceDef {
  rowOwnership: RowOwnershipPolicy;
  rateLimitPolicy: RateLimitPolicyName;
  cacheTtlSeconds: number;
  retentionDays: number;
  gdprAnonymizePii: boolean;
  /** Role -> list of granted actions ("View", "Create", "Update", "Delete", "Export") */
  rbacMatrix: Record<string, string[]>;
}

export interface EntityUiConfigDef {
  viewModes: ("Table" | "Kanban" | "CardGrid" | "Calendar" | "SplitPane")[];
  formSurface: "SlideOverDrawer" | "ModalDialog" | "FullPageWizard";
  kanbanGroupByField?: string;
  calendarDateField?: string;
  enableCsvExport: boolean;
  enableCsvImport: boolean;
  enableBulkDelete: boolean;
  enablePdfPrint: boolean;
  seedRowCount: number;
  generateUnitTests: boolean;
  generateIntegrationTests: boolean;
  generateE2eSpec: boolean;
  generateStorybook: boolean;
  titleEn?: string;
  titleAr?: string;
}

export interface EntityDraft {
  id: string;
  name: string;
  icon: string;
  paradigm: "ddd" | "standard";
  properties: PropertyItem[];
  /** Serialized CLI DSL (kept in sync by EntityConfigBuilder) */
  propsString: string;
  enterprise: EnterpriseToggles;
  stateMachine?: StateMachineDef;
  compositeIndexes?: CompositeIndexDef[];
  customEndpoints?: CustomEndpointDef[];
  securityPolicy?: SecurityGovernanceDef;
  uiConfig?: EntityUiConfigDef;
}

export const DEFAULT_ENTERPRISE: EnterpriseToggles = {
  webhooks: false,
  cache: true,
  customFields: true,
  auditTrail: true,
  softDelete: true,
  multiTenant: true,
  outbox: true,
  optimisticConcurrency: true,
  distributedLock: false,
  idempotencyKey: true,
};

export const DEFAULT_SECURITY_POLICY: SecurityGovernanceDef = {
  rowOwnership: "TenantScoped",
  rateLimitPolicy: "per-user",
  cacheTtlSeconds: 300,
  retentionDays: 90,
  gdprAnonymizePii: true,
  rbacMatrix: {
    SuperAdmin: ["View", "Create", "Update", "Delete", "Export"],
    TenantAdmin: ["View", "Create", "Update", "Delete", "Export"],
    Manager: ["View", "Create", "Update", "Export"],
    Operator: ["View", "Create", "Update"],
    Viewer: ["View"],
  },
};

export const DEFAULT_UI_CONFIG: EntityUiConfigDef = {
  viewModes: ["Table", "Kanban"],
  formSurface: "SlideOverDrawer",
  enableCsvExport: true,
  enableCsvImport: true,
  enableBulkDelete: true,
  enablePdfPrint: false,
  seedRowCount: 10,
  generateUnitTests: true,
  generateIntegrationTests: true,
  generateE2eSpec: true,
  generateStorybook: true,
};

let seq = 0;
export const newId = (prefix = "ent") => `${prefix}-${Date.now().toString(36)}-${(seq++).toString(36)}`;

export function prop(
  name: string,
  type: PropertyType,
  extra: Partial<PropertyItem> = {},
): PropertyItem {
  return {
    id: newId("prop"),
    name,
    type,
    isRequired: true,
    maxLength: type === "string" ? 200 : undefined,
    precision: type === "decimal" ? 18 : undefined,
    scale: type === "decimal" ? 2 : undefined,
    isSearchable: type === "string",
    isFilterable: type === "enum" || type === "bool" || type === "FK",
    isSortable: true,
    showInList: true,
    showInForm: true,
    showInDetail: true,
    ...extra,
  };
}

export function makeEntity(name: string, properties: PropertyItem[], extra: Partial<EntityDraft> = {}): EntityDraft {
  return {
    id: newId(),
    name,
    icon: "Box",
    paradigm: "ddd",
    properties,
    propsString: serializeProperties(properties),
    enterprise: { ...DEFAULT_ENTERPRISE },
    compositeIndexes: [],
    customEndpoints: [],
    securityPolicy: {
      ...DEFAULT_SECURITY_POLICY,
      rbacMatrix: { ...DEFAULT_SECURITY_POLICY.rbacMatrix },
    },
    uiConfig: { ...DEFAULT_UI_CONFIG, viewModes: [...DEFAULT_UI_CONFIG.viewModes] },
    ...extra,
  };
}

export function cloneEntity(e: EntityDraft, name: string): EntityDraft {
  return {
    ...e,
    id: newId(),
    name,
    properties: e.properties.map((p) => ({ ...p, id: newId("prop") })),
    enterprise: { ...e.enterprise },
    stateMachine: e.stateMachine
      ? { field: e.stateMachine.field, transitions: e.stateMachine.transitions.map((t) => ({ ...t, from: [...t.from] })) }
      : undefined,
    compositeIndexes: e.compositeIndexes?.map((ix) => ({ ...ix, id: newId("ix"), columns: [...ix.columns] })) ?? [],
    customEndpoints: e.customEndpoints?.map((ep) => ({ ...ep, id: newId("ep") })) ?? [],
    securityPolicy: e.securityPolicy
      ? { ...e.securityPolicy, rbacMatrix: { ...e.securityPolicy.rbacMatrix } }
      : { ...DEFAULT_SECURITY_POLICY },
    uiConfig: e.uiConfig
      ? { ...e.uiConfig, viewModes: [...e.uiConfig.viewModes] }
      : { ...DEFAULT_UI_CONFIG },
  };
}

// ─── Presets ─────────────────────────────────────────────────────

export interface BlueprintPreset {
  id: string;
  label: string;
  description: string;
  module: string;
  build: () => EntityDraft[];
}

const status = (vals: string[]) =>
  prop("Status", "enum", { enumValues: vals, defaultValue: vals[0], isIndexed: true, uiWidget: "Badge" });

export const BLUEPRINT_PRESETS: BlueprintPreset[] = [
  {
    id: "billing",
    label: "SaaS Billing",
    description: "Customer, Invoice (state machine), Payment",
    module: "Billing",
    build: () => [
      makeEntity("Customer", [
        prop("Name", "string"),
        prop("Email", "string", { format: "email", isUnique: true, isIndexed: true, maxLength: 256 }),
        prop("TaxNumber", "string", { isRequired: false, isEncryptedPii: true, showInList: false }),
      ], { icon: "Users" }),
      makeEntity("Invoice", [
        prop("Number", "string", { isUnique: true, isIndexed: true, maxLength: 40, autoSequencePattern: "INV-{YYYY}-{SEQ:6}", isReadOnly: true }),
        prop("CustomerId", "FK", { fkEntity: "Customer", relationshipType: "intra-module-fk", fkDisplayField: "Name", isIndexed: true }),
        prop("Total", "decimal", { format: "money", minValue: 0, uiWidget: "CurrencyInput" }),
        status(["Draft", "Sent", "Paid", "Overdue", "Cancelled"]),
      ], {
        icon: "Receipt",
        stateMachine: {
          field: "Status",
          transitions: [
            { action: "Send", from: ["Draft"], to: "Sent" },
            { action: "MarkPaid", from: ["Sent", "Overdue"], to: "Paid" },
            { action: "Cancel", from: ["Draft", "Sent"], to: "Cancelled" },
          ],
        },
        compositeIndexes: [
          { id: newId("ix"), name: "IX_Invoice_CustomerId_Status", columns: ["CustomerId", "Status"], isUnique: false },
        ],
        customEndpoints: [
          {
            id: newId("ep"),
            name: "Refund",
            httpMethod: "POST",
            route: "{id}/refund",
            requestFields: "Reason:string,Amount:decimal",
            emitsEvent: "InvoiceRefundedEvent",
            permission: "Billing.Invoices.Refund",
          },
        ],
        enterprise: { ...DEFAULT_ENTERPRISE, webhooks: true, distributedLock: true },
      }),
      makeEntity("Payment", [
        prop("InvoiceId", "FK", { fkEntity: "Invoice", relationshipType: "intra-module-fk", fkDisplayField: "Number", isIndexed: true }),
        prop("Amount", "decimal", { format: "money", minValue: 0, uiWidget: "CurrencyInput" }),
        prop("PaidAt", "datetime"),
      ], { icon: "CreditCard" }),
    ],
  },
  {
    id: "catalog",
    label: "E-Commerce Catalog",
    description: "Category, Product, Order",
    module: "Catalog",
    build: () => [
      makeEntity("Category", [prop("Name", "string"), prop("Slug", "string", { format: "slug", isUnique: true })], { icon: "Tag" }),
      makeEntity("Product", [
        prop("Sku", "string", { isUnique: true, isIndexed: true, maxLength: 64 }),
        prop("Name", "string"),
        prop("Description", "string", { isRequired: false, maxLength: 2000, uiWidget: "Textarea", formColSpan: 2 }),
        prop("Price", "decimal", { format: "money", minValue: 0, uiWidget: "CurrencyInput" }),
        prop("CategoryId", "FK", { fkEntity: "Category", relationshipType: "intra-module-fk", fkDisplayField: "Name", isIndexed: true }),
      ], { icon: "Package" }),
      makeEntity("Order", [
        prop("Reference", "string", { isUnique: true, maxLength: 40, autoSequencePattern: "ORD-{YYYY}-{SEQ:6}" }),
        prop("Total", "decimal", { format: "money", minValue: 0 }),
        status(["Pending", "Paid", "Shipped", "Delivered", "Cancelled"]),
      ], { icon: "ShoppingCart" }),
    ],
  },
  {
    id: "hr",
    label: "HR & Leave",
    description: "Department, Employee, LeaveRequest",
    module: "People",
    build: () => [
      makeEntity("Department", [prop("Name", "string")], { icon: "Building2" }),
      makeEntity("Employee", [
        prop("FullName", "string"),
        prop("Email", "string", { format: "email", isUnique: true }),
        prop("NationalId", "string", { isEncryptedPii: true, showInList: false, maxLength: 64 }),
        prop("DepartmentId", "FK", { fkEntity: "Department", relationshipType: "intra-module-fk", fkDisplayField: "Name", isIndexed: true }),
      ], { icon: "User" }),
      makeEntity("LeaveRequest", [
        prop("EmployeeId", "FK", { fkEntity: "Employee", relationshipType: "intra-module-fk", fkDisplayField: "FullName", isIndexed: true }),
        prop("Days", "int", { minValue: 1, maxValue: 60 }),
        status(["Requested", "Approved", "Rejected"]),
      ], {
        icon: "CalendarDays",
        stateMachine: {
          field: "Status",
          transitions: [
            { action: "Approve", from: ["Requested"], to: "Approved" },
            { action: "Reject", from: ["Requested"], to: "Rejected" },
          ],
        },
      }),
    ],
  },
  {
    id: "helpdesk",
    label: "Helpdesk",
    description: "Ticket (state machine) and Comment",
    module: "Support",
    build: () => [
      makeEntity("Ticket", [
        prop("Subject", "string"),
        prop("Body", "string", { maxLength: 4000, uiWidget: "Textarea", showInList: false, formColSpan: 2 }),
        status(["Open", "InProgress", "Resolved", "Closed"]),
      ], {
        icon: "LifeBuoy",
        stateMachine: {
          field: "Status",
          transitions: [
            { action: "Start", from: ["Open"], to: "InProgress" },
            { action: "Resolve", from: ["InProgress"], to: "Resolved" },
            { action: "Close", from: ["Resolved"], to: "Closed" },
            { action: "Reopen", from: ["Resolved", "Closed"], to: "Open" },
          ],
        },
      }),
      makeEntity("Comment", [
        prop("TicketId", "FK", { fkEntity: "Ticket", relationshipType: "intra-module-fk", fkDisplayField: "Subject", isIndexed: true }),
        prop("Text", "string", { maxLength: 2000, uiWidget: "Textarea", formColSpan: 2 }),
      ], { icon: "MessageSquare" }),
    ],
  },
  {
    id: "single",
    label: "Single Entity",
    description: "One entity with Title/Amount/Status",
    module: "Inventory",
    build: () => [
      makeEntity("Item", [
        prop("Title", "string"),
        prop("Amount", "decimal", { minValue: 0 }),
        status(["Draft", "Active", "Archived"]),
      ]),
    ],
  },
];

// ─── Blueprint (de)serialization ─────────────────────────────────

export interface ModuleDraft {
  module: string;
  workspaceType: "Module" | "Admin";
  contextScope: "TenantOnly" | "PlatformOnly" | "Both";
  featureFlag?: string;
  colorHue?: number;
  icon?: string;
  entities: EntityDraft[];
}

export function toBlueprintJson(m: ModuleDraft): Record<string, unknown> {
  return {
    version: 1,
    module: m.module,
    workspaceType: m.workspaceType,
    contextScope: m.contextScope,
    featureFlag: m.featureFlag || undefined,
    colorHue: m.colorHue,
    icon: m.icon,
    entities: m.entities.map((e) => ({
      name: e.name,
      properties: serializeProperties(e.properties),
      icon: e.icon,
      paradigm: e.paradigm,
      options: e.enterprise,
      stateMachine: e.stateMachine,
      compositeIndexes: e.compositeIndexes,
      customEndpoints: e.customEndpoints,
      securityPolicy: e.securityPolicy,
      uiConfig: e.uiConfig,
      // Studio-only: lossless round-trip of the full PropertyBuilder 3.0 AST (CLI ignores it)
      propertiesAst: e.properties.map(({ isExpanded: _x, ...rest }) => rest),
    })),
  };
}

const TYPE_MAP: Record<string, PropertyType> = {
  string: "string", int: "int", decimal: "decimal", bool: "bool", datetime: "datetime", guid: "guid",
};

/** Best-effort parse of the CLI property DSL ("Name:type:required:max(200),...") */
export function parsePropertyDsl(dsl: string): PropertyItem[] {
  const parts: string[] = [];
  let depth = 0, cur = "";
  for (const ch of dsl) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) { parts.push(cur); cur = ""; } else cur += ch;
  }
  if (cur.trim()) parts.push(cur);
  return parts.map((raw) => {
    const [name, typeRaw = "string", ...mods] = raw.trim().split(":");
    let type: PropertyType = TYPE_MAP[typeRaw.toLowerCase()] ?? "string";
    let enumValues: string[] | undefined;
    let fkEntity: string | undefined;
    let rel: PropertyItem["relationshipType"];
    if (/^enum\(/i.test(typeRaw)) {
      type = "enum";
      enumValues = typeRaw.slice(5, -1).split("|").filter(Boolean);
    } else if (typeRaw.toUpperCase() === "FK") {
      type = "FK"; fkEntity = mods.shift() ?? "Entity"; rel = "intra-module-fk";
    }
    const item = prop(name, type, { enumValues, fkEntity, relationshipType: rel, isRequired: false });
    for (const m of mods) {
      if (m === "required") item.isRequired = true;
      else if (/^max\(/.test(m)) { const v = Number(m.slice(4, -1)); if (type === "string") item.maxLength = v; else item.maxValue = v; }
      else if (/^min\(/.test(m)) { const v = Number(m.slice(4, -1)); if (type === "string") item.minLength = v; else item.minValue = v; }
      else if (/^default\(/.test(m)) item.defaultValue = m.slice(8, -1);
      else if (m === "unique") { item.isUnique = true; item.isIndexed = true; }
      else if (m === "index") item.isIndexed = true;
      else if (m === "pii") item.isEncryptedPii = true;
      else if (m === "searchable") item.isSearchable = true;
      else if (m === "filterable") item.isFilterable = true;
      else if (m === "sortable") item.isSortable = true;
      else if (m === "readonly") item.isReadOnly = true;
      else if (m === "hidelist") item.showInList = false;
      else if (m === "hideform") item.showInForm = false;
      else if (m === "hidedetail") item.showInDetail = false;
      else if (/^precision\(/.test(m)) item.precision = Number(m.slice(10, -1));
      else if (/^scale\(/.test(m)) item.scale = Number(m.slice(6, -1));
      else if (/^format\(/.test(m)) item.format = m.slice(7, -1) as PropertyItem["format"];
      else if (/^widget\(/.test(m)) item.uiWidget = m.slice(7, -1) as PropertyItem["uiWidget"];
      else if (m === "rel(cross)") item.relationshipType = "cross-module-guid";
    }
    return item;
  });
}

export function fromBlueprintJson(raw: unknown): ModuleDraft {
  if (!raw || typeof raw !== "object") throw new Error("Blueprint must be a JSON object");
  const b = raw as Record<string, any>;
  if (b.version !== 1) throw new Error("Unsupported blueprint version (expected 1)");
  if (typeof b.module !== "string" || !b.module.trim()) throw new Error("Blueprint 'module' is required");
  if (!Array.isArray(b.entities)) throw new Error("Blueprint 'entities' must be an array");
  const entities: EntityDraft[] = b.entities.map((e: any, i: number) => {
    if (!e || typeof e.name !== "string") throw new Error(`Entity #${i + 1}: 'name' is required`);
    const props: PropertyItem[] = Array.isArray(e.propertiesAst) && e.propertiesAst.length
      ? e.propertiesAst.map((p: PropertyItem) => ({ ...p, id: newId("prop") }))
      : parsePropertyDsl(String(e.properties ?? ""));
    return makeEntity(e.name, props, {
      icon: e.icon ?? "Box",
      paradigm: e.paradigm === "standard" ? "standard" : "ddd",
      enterprise: { ...DEFAULT_ENTERPRISE, ...(e.options ?? {}) },
      stateMachine: e.stateMachine,
      compositeIndexes: Array.isArray(e.compositeIndexes) ? e.compositeIndexes : [],
      customEndpoints: Array.isArray(e.customEndpoints) ? e.customEndpoints : [],
      securityPolicy: e.securityPolicy ? { ...DEFAULT_SECURITY_POLICY, ...e.securityPolicy } : { ...DEFAULT_SECURITY_POLICY },
      uiConfig: e.uiConfig ? { ...DEFAULT_UI_CONFIG, ...e.uiConfig } : { ...DEFAULT_UI_CONFIG },
    });
  });
  return {
    module: b.module,
    workspaceType: b.workspaceType === "Admin" ? "Admin" : "Module",
    contextScope: ["TenantOnly", "PlatformOnly", "Both"].includes(b.contextScope) ? b.contextScope : "TenantOnly",
    featureFlag: b.featureFlag,
    colorHue: typeof b.colorHue === "number" ? b.colorHue : undefined,
    icon: b.icon,
    entities,
  };
}

export function downloadBlueprint(m: ModuleDraft): void {
  const blob = new Blob([JSON.stringify(toBlueprintJson(m), null, 2) + "\n"], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = ".scripe-blueprint.json";
  a.click();
  URL.revokeObjectURL(url);
}

export const ENTITY_NAME_RE = /^[A-Z][A-Za-z0-9]*$/;

import type { ModuleBlueprint as CodegenModuleBlueprint, EntitySpec as CodegenEntitySpec } from "@scripe/codegen";

export function toModuleBlueprint(m: ModuleDraft): CodegenModuleBlueprint {
  return {
    $schema: "https://scripe.dev/schemas/blueprint.v1.json",
    version: 1,
    module: {
      name: m.module,
      workspaceType: m.workspaceType === "Admin" ? "Core" : "Module",
    },
    entities: m.entities.map((e) => ({
      name: e.name,
      paradigm: e.paradigm === "standard" ? "anemic" : "ddd",
      properties: e.properties.map((p) => ({
        name: p.name,
        type: (p.type === "FK" ? "guid" : p.type) as any,
        required: p.isRequired !== false,
        unique: Boolean(p.isUnique),
        indexed: Boolean(p.isIndexed),
        labelEn: p.labelEn,
        labelAr: p.labelAr,
        enumValues: p.enumValues,
        defaultValue: p.defaultValue,
        maxLength: p.maxLength,
        minLength: p.minLength,
        precision: p.precision ? [p.precision, p.scale ?? 2] : undefined,
        scale: p.scale,
        encrypted: Boolean(p.isEncryptedPii),
      })),
      relations: e.properties
        .filter((p) => p.type === "FK" && p.fkEntity)
        .map((p) => ({
          name: p.name,
          kind: p.relationshipType === "one-to-many-collection" ? ("OneToMany" as const) : ("ManyToOne" as const),
          target: {
            entity: p.fkEntity!,
            module: p.relationshipType === "cross-module-guid" ? p.fkModule : undefined,
          },
          sourceEntity: e.name,
          onDelete: p.relationshipType === "cross-module-guid" ? ("Restrict" as const) : ("Cascade" as const),
        })),
    })),
  };
}

export function fromModuleBlueprint(bp: CodegenModuleBlueprint): ModuleDraft {
  const entities: EntityDraft[] = bp.entities.map((e: CodegenEntitySpec) => {
    const props: PropertyItem[] = e.properties.map((p: any) => ({
      id: newId("prop"),
      name: p.name,
      type: (p.type === "guid" && e.relations?.some((r: any) => r.name === p.name) ? "FK" : p.type) as PropertyType,
      isRequired: p.required !== false,
      isUnique: Boolean(p.unique),
      isIndexed: Boolean(p.indexed || p.unique),
      labelEn: p.labelEn || p.name,
      labelAr: p.labelAr,
      enumValues: p.enumValues,
      defaultValue: p.defaultValue,
      maxLength: p.maxLength,
      minLength: p.minLength,
      precision: p.precision,
      scale: p.scale,
      isEncryptedPii: Boolean(p.encrypted),
    }));

    return makeEntity(e.name, props, {
      paradigm: e.paradigm === "anemic" ? "standard" : "ddd",
    });
  });

  return {
    module: bp.module.name,
    workspaceType: bp.module.workspaceType === "Core" ? "Admin" : "Module",
    contextScope: "TenantOnly",
    entities,
  };
}
