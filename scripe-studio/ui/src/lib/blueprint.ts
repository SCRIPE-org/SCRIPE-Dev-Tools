// Studio-side model for `.scripe-blueprint.json` (shared format with `scripe new-module --from-blueprint`).
import type {
  PropertyItem,
  PropertyType,
} from "../components/PropertyBuilder/PropertyBuilder";

export function serializeProperties(properties: PropertyItem[]): string {
  return properties
    .filter((p) => p.name.trim().length > 0)
    .map((p) => {
      let typePart: string = p.type;
      if (p.type === "enum") {
        const vals =
          p.enumValues && p.enumValues.length > 0
            ? p.enumValues.join("|")
            : "Default";
        typePart = `enum(${vals})`;
      } else if (p.type === "FK") {
        typePart = `FK:${p.fkEntity || "Entity"}`;
      }

      const parts = [p.name.trim(), typePart];
      if (p.isRequired && p.type !== "bool") parts.push("required");

      if (p.type === "enum" && p.isFlags) {
        parts.push("flags");
      }

      if (p.type === "string") {
        if (p.maxLength && p.maxLength !== 200) parts.push(`max(${p.maxLength})`);
        if (p.minLength && p.minLength > 0) parts.push(`min(${p.minLength})`);
        const pat = p.regexPattern || p.pattern;
        if (pat && pat.trim().length > 0) parts.push(`regex(${pat.trim()})`);
        if (p.format && p.format !== "none") parts.push(`format(${p.format})`);
      }

      if (p.type === "int" || p.type === "decimal") {
        if (p.minValue !== undefined && !Number.isNaN(p.minValue))
          parts.push(`min(${p.minValue})`);
        if (p.maxValue !== undefined && !Number.isNaN(p.maxValue))
          parts.push(`max(${p.maxValue})`);
      }

      if (p.type === "decimal") {
        if (p.precision && p.precision !== 18) parts.push(`precision(${p.precision})`);
        if (p.scale !== undefined && p.scale !== 2) parts.push(`scale(${p.scale})`);
        if (p.format && p.format !== "none") parts.push(`format(${p.format})`);
      }

      if (p.type === "FK" && p.relationshipType === "cross-module-guid") {
        parts.push("rel(cross)");
      }

      if (p.isUnique) parts.push("unique");
      else if (p.isIndexed) parts.push("index");

      if (p.isEncryptedPii) parts.push("pii");
      if (p.isSearchable) parts.push("searchable");
      if (p.isFilterable) parts.push("filterable");
      if (p.isSortable === false) parts.push("nosort");
      else if (p.isSortable) parts.push("sortable");
      if (p.isReadOnly || p.isComputed || p.autoSequencePattern) parts.push("readonly");
      if (p.showInList === false) parts.push("hidelist");
      if (p.showInForm === false) parts.push("hideform");
      if (p.showInDetail === false) parts.push("hidedetail");
      if (p.uiWidget && p.uiWidget !== "auto") parts.push(`widget(${p.uiWidget})`);
      if (p.pinColumn && p.pinColumn !== "none") parts.push(`pin(${p.pinColumn})`);
      if (p.autoSequencePattern) parts.push(`seq(${p.autoSequencePattern})`);
      const formExpr = p.computedExpression || p.formula;
      if (formExpr && formExpr.trim().length > 0) parts.push(`formula(${formExpr.trim()})`);

      if (p.defaultValue && p.defaultValue.trim().length > 0) {
        parts.push(`default(${p.defaultValue.trim()})`);
      }

      return parts.join(":");
    })
    .join(",");
}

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
  dataExchange?: boolean;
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
  httpMethod: "POST" | "PATCH" | "PUT" | "GET" | "DELETE";
  route: string;
  requestFields: string;
  summary?: string;
  emitsEvent?: string;
  permission?: string;
  rateLimitPolicy?: RateLimitPolicyName | "none";
  useAstraFlow?: boolean;
}

export type RowOwnershipPolicy = "TenantScoped" | "OwnerOnly" | "DepartmentScoped" | "PublicRead";
export type RateLimitPolicyName = "per-user" | "strict-write" | "public-read" | "global";

export interface SecurityGovernanceDef {
  operationalUserOnly?: boolean;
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
  // Idempotency is command-specific and requires module-owned receipt and
  // fingerprint policy; never opt every generated entity in by default.
  idempotencyKey: false,
  dataExchange: false,
};

export const DEFAULT_SECURITY_POLICY: SecurityGovernanceDef = {
  rowOwnership: "TenantScoped",
  rateLimitPolicy: "per-user",
  cacheTtlSeconds: 300,
  retentionDays: 90,
  gdprAnonymizePii: true,
  rbacMatrix: {
    // Seeded system roles require explicit grants. Tenant role codes depend on the tenant.
    SYSTEM_SUPER_USER: [],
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
  const isPii = Boolean(extra.isEncryptedPii);
  return {
    id: newId("prop"),
    name,
    type,
    isRequired: true,
    maxLength: type === "string" ? 200 : undefined,
    precision: type === "decimal" ? 18 : undefined,
    scale: type === "decimal" ? 2 : undefined,
    isSearchable: isPii ? false : type === "string",
    isFilterable: type === "enum" || type === "bool" || type === "FK",
    isSortable: true,
    showInList: isPii ? false : true,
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
  workspaceType: "Module" | "User";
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
      else if (m === "flags") item.isFlags = true;
      else if (m.startsWith("max(")) { const v = Number(m.slice(4, -1)); if (type === "string") item.maxLength = v; else item.maxValue = v; }
      else if (m.startsWith("min(")) { const v = Number(m.slice(4, -1)); if (type === "string") item.minLength = v; else item.minValue = v; }
      else if (m.startsWith("regex(")) { item.regexPattern = m.slice(6, -1); item.pattern = m.slice(6, -1); }
      else if (m.startsWith("pattern(")) { item.regexPattern = m.slice(8, -1); item.pattern = m.slice(8, -1); }
      else if (m.startsWith("formula(")) { item.computedExpression = m.slice(8, -1); item.formula = m.slice(8, -1); item.isComputed = true; }
      else if (m.startsWith("default(")) item.defaultValue = m.slice(8, -1);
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
      else if (m.startsWith("precision(")) item.precision = Number(m.slice(10, -1));
      else if (m.startsWith("scale(")) item.scale = Number(m.slice(6, -1));
      else if (m.startsWith("format(")) item.format = m.slice(7, -1) as PropertyItem["format"];
      else if (m.startsWith("widget(")) item.uiWidget = m.slice(7, -1) as PropertyItem["uiWidget"];
      else if (m.startsWith("seq(")) { item.autoSequencePattern = m.slice(4, -1); item.isReadOnly = true; }
      else if (m.startsWith("pin(")) item.pinColumn = m.slice(4, -1) as PropertyItem["pinColumn"];
      else if (m === "rel(cross)") item.relationshipType = "cross-module-guid";
    }
    return item;
  });
}

function validateDraftSecurity(policy: unknown, workspace: ModuleDraft["workspaceType"]) {
  if (policy === undefined) return;
  if (!policy || typeof policy !== "object" || Array.isArray(policy)) {
    throw new Error("Invalid securityPolicy object");
  }
  for (const key of Object.keys(policy)) {
    if (key !== "operationalUserOnly" && !Object.hasOwn(DEFAULT_SECURITY_POLICY, key)) {
      throw new Error("Unsupported securityPolicy option: " + key);
    }
  }
  resolveOperationalUserGuard(workspace === "User" ? "Host" : "Module", (policy as SecurityGovernanceDef).operationalUserOnly);
}

export function assertWorkspacePolicies(
  entities: readonly EntityDraft[],
  workspace: ModuleDraft["workspaceType"],
): void {
  for (const entity of entities) validateDraftSecurity(entity.securityPolicy, workspace);
}

export function securityMatrixRoles(matrix: SecurityGovernanceDef["rbacMatrix"]): string[] {
  return [...new Set([...Object.keys(DEFAULT_SECURITY_POLICY.rbacMatrix), ...Object.keys(matrix)])];
}

export function fromBlueprintJson(raw: unknown): ModuleDraft {
  if (!raw || typeof raw !== "object") throw new Error("Blueprint must be a JSON object");
  const b = raw as Record<string, any>;
  if (b.version !== 1) throw new Error("Unsupported blueprint version (expected 1)");
  if (typeof b.module !== "string" || !b.module.trim()) throw new Error("Blueprint 'module' is required");
  if (!Array.isArray(b.entities)) throw new Error("Blueprint 'entities' must be an array");
  if (b.workspaceType !== undefined && b.workspaceType !== "Module" && b.workspaceType !== "User") {
    throw new Error("Blueprint workspaceType must be Module or User");
  }
  const entities: EntityDraft[] = b.entities.map((e: any, i: number) => {
    if (!e || typeof e.name !== "string") throw new Error(`Entity #${i + 1}: 'name' is required`);
    if ("security" in e) throw new Error("Draft entities require securityPolicy instead of security");
    validateDraftSecurity(e.securityPolicy, b.workspaceType ?? "Module");
    const props: PropertyItem[] = Array.isArray(e.propertiesAst) && e.propertiesAst.length
      ? e.propertiesAst.map((p: PropertyItem) => ({ ...p, id: newId("prop") }))
      : parsePropertyDsl(String(e.properties ?? ""));
    return makeEntity(e.name, props, {
      icon: e.icon ?? "Box",
      paradigm: e.paradigm === "standard" ? "standard" : "ddd",
      enterprise: { ...DEFAULT_ENTERPRISE, ...e.options },
      stateMachine: e.stateMachine,
      compositeIndexes: Array.isArray(e.compositeIndexes) ? e.compositeIndexes : [],
      customEndpoints: Array.isArray(e.customEndpoints) ? e.customEndpoints : [],
      securityPolicy: e.securityPolicy ? { ...DEFAULT_SECURITY_POLICY, ...e.securityPolicy } : { ...DEFAULT_SECURITY_POLICY },
      uiConfig: e.uiConfig ? { ...DEFAULT_UI_CONFIG, ...e.uiConfig } : { ...DEFAULT_UI_CONFIG },
    });
  });
  return {
    module: b.module,
    workspaceType: b.workspaceType === "User" ? "User" : "Module",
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

import { resolveOperationalUserGuard, SecuritySpecSchema, type BlueprintV1 as CodegenModuleBlueprint, type EntitySpec as CodegenEntitySpec } from "@scripe/codegen";

export function toModuleBlueprint(m: ModuleDraft): CodegenModuleBlueprint {
  return {
    $schema: "https://scripe.dev/schemas/blueprint.v1.json",
    version: 1,
    module: {
      name: m.module,
      stack: "full",
      workspaceType: m.workspaceType === "User" ? "Host" : "Module",
      contextScope:
        m.contextScope === "PlatformOnly"
          ? "Global"
          : m.contextScope === "Both"
            ? "CrossTenant"
            : "TenantOnly",
      featureFlag: m.featureFlag || null,
      colorHue: m.colorHue ?? 220,
      icon: m.icon || "Folder",
    },
    entities: m.entities.map((e) => {
      validateDraftSecurity(e.securityPolicy, m.workspaceType);
      // Invert rbacMatrix (role -> actions[]) into defaultRoleGrants (action -> roles[])
      const defaultRoleGrants: Record<string, string[]> = {};
      if (e.securityPolicy?.rbacMatrix) {
        for (const [role, actions] of Object.entries(e.securityPolicy.rbacMatrix)) {
          for (const act of actions) {
            if (act === "View" || act === "Create" || act === "Update" || act === "Delete") {
              if (!defaultRoleGrants[act]) defaultRoleGrants[act] = [];
              if (!defaultRoleGrants[act].includes(role)) {
                defaultRoleGrants[act].push(role);
              }
            }
          }
        }
      }

      const rowOwnership = e.securityPolicy?.rowOwnership ?? "TenantScoped";
      const rowFilter: "OwnerOnly" | "DepartmentScoped" | "None" =
        rowOwnership === "OwnerOnly"
          ? "OwnerOnly"
          : rowOwnership === "DepartmentScoped"
            ? "DepartmentScoped"
            : "None";

      const formSurfaceMap: Record<string, "Modal" | "FullPage" | "SlideOverDrawer" | "Wizard"> = {
        ModalDialog: "Modal",
        SlideOverDrawer: "SlideOverDrawer",
        FullPageWizard: "Wizard",
      };

      const rateLimitMap: Record<string, "per-user" | "mutation-api" | "read-api" | "Global"> = {
        "per-user": "per-user",
        "strict-write": "mutation-api",
        "public-read": "read-api",
        global: "Global",
      };

      return {
        name: e.name,
        icon: e.icon || "Box",
        paradigm: e.paradigm === "standard" ? ("anemic" as const) : ("ddd" as const),
        properties: e.properties
          .filter((p) => !(p.type === "FK" && p.fkEntity))
          .map((p) => ({
            name: p.name,
            type: (p.type === "FK" ? "guid" : p.type) as CodegenEntitySpec["properties"][number]["type"],
            required: p.isRequired !== false,
            unique: Boolean(p.isUnique),
            indexed: Boolean(p.isIndexed || p.isUnique),
            enumValues: p.enumValues,
            defaultValue: p.defaultValue,
            maxLength: p.maxLength,
            minLength: p.minLength,
            min: p.minValue,
            max: p.maxValue,
            pattern: p.regexPattern,
            precision: p.precision !== undefined ? ([p.precision, p.scale ?? 2] as [number, number]) : undefined,
            scale: p.scale,
            isPii: Boolean(p.isEncryptedPii),
            isFlags: Boolean(p.isFlags),
            formula: p.computedExpression || p.formula,
            autoSequencePattern: p.autoSequencePattern || undefined,
            labels:
              p.labelEn || p.labelAr
                ? {
                    en: p.labelEn,
                    ar: p.labelAr,
                  }
                : undefined,
            ui: {
              widget: p.uiWidget && p.uiWidget !== "auto" ? p.uiWidget : undefined,
              colSpan: p.formColSpan,
              pin: p.pinColumn,
              list: p.isEncryptedPii ? false : p.showInList,
              form: p.showInForm,
              detail: p.showInDetail,
              readOnly: p.isReadOnly,
              searchable: p.isEncryptedPii ? false : p.isSearchable,
              filterable: p.isFilterable,
              sortable: p.isSortable,
            },
          })),
        relations: e.properties
          .filter((p) => p.type === "FK" && p.fkEntity)
          .map((p) => {
            const isCrossModule = Boolean(p.relationshipType === "cross-module-guid" || (p.fkModule && p.fkModule !== m.module));
            const rawOnDelete = p.onDelete === "NoAction" ? "Restrict" : (p.onDelete ?? "Cascade");
            return {
              name: p.navigationName || p.fkEntity!,
              kind:
                p.cardinality === "OneToOne"
                  ? ("OneToOne" as const)
                  : p.relationshipType === "one-to-many-collection"
                    ? ("OneToMany" as const)
                    : ("ManyToOne" as const),
              target: {
                entity: p.fkEntity!,
                module: isCrossModule ? (p.fkModule || "Identity") : undefined,
              },
              sourceEntity: e.name,
              onDelete: isCrossModule ? undefined : (rawOnDelete as "Restrict" | "Cascade" | "SetNull"),
              displayField: p.fkDisplayField,
            };
          }),
        indexes: (e.compositeIndexes || [])
          .filter((ix) => ix.columns && ix.columns.length > 0)
          .map((ix) => ({
            name: ix.name,
            columns: ix.columns,
            unique: Boolean(ix.isUnique),
            filter: ix.filterSql || undefined,
          })),
        stateMachine: e.stateMachine,
        endpoints: (e.customEndpoints || []).map((ep) => ({
          name: ep.name,
          method: ep.httpMethod,
          route: ep.route,
          summary: ep.summary || undefined,
          emitsEvent: ep.emitsEvent || undefined,
          permission: ep.permission || undefined,
          rateLimit: ep.rateLimitPolicy && ep.rateLimitPolicy !== "none" ? ep.rateLimitPolicy : undefined,
          requestFields: ep.requestFields
            ? ep.requestFields.split(",").map((s) => s.trim()).filter(Boolean)
            : undefined,
        })),
        security: {
          rateLimitPolicy: rateLimitMap[e.securityPolicy?.rateLimitPolicy ?? "per-user"] ?? "per-user",
          operationalUserOnly: m.workspaceType === "User" || e.securityPolicy?.operationalUserOnly === true,
          rowFilter,
          defaultRoleGrants,
          distributedLock: Boolean(e.enterprise.distributedLock),
          idempotent: Boolean(e.enterprise.idempotencyKey),
        },
        enterprise: {
          webhooks: Boolean(e.enterprise.webhooks),
          cache: e.enterprise.cache !== false,
          customFields: e.enterprise.customFields !== false,
          auditTrail: e.enterprise.auditTrail !== false,
          softDelete: e.enterprise.softDelete !== false,
          multiTenant: e.enterprise.multiTenant !== false,
          outbox: e.enterprise.outbox !== false,
          optimisticConcurrency: Boolean(e.enterprise.optimisticConcurrency),
          dataExchange:
            !/^(tenant|tenants)$/i.test(e.name) &&
            !/^tenants$/i.test(m.module) &&
            e.enterprise.multiTenant !== false
              ? Boolean(e.enterprise.dataExchange)
              : false,
          gdprRetention: e.securityPolicy?.retentionDays
            ? {
                days: e.securityPolicy.retentionDays,
                anonymizePii: Boolean(e.securityPolicy.gdprAnonymizePii),
              }
            : undefined,
        },
        ui: e.uiConfig
          ? {
              viewModes: e.uiConfig.viewModes,
              defaultView: e.uiConfig.viewModes?.[0] ?? "Table",
              kanbanGroupField: e.uiConfig.kanbanGroupByField || undefined,
              calendarDateField: e.uiConfig.calendarDateField || undefined,
              formSurface: formSurfaceMap[e.uiConfig.formSurface] ?? "SlideOverDrawer",
              bulk: {
                bulkDelete: Boolean(e.uiConfig.enableBulkDelete),
                csvExport: Boolean(e.uiConfig.enableCsvExport),
                csvImport: Boolean(e.uiConfig.enableCsvImport),
                pdfPrint: Boolean(e.uiConfig.enablePdfPrint),
              },
            }
          : undefined,
        locales:
          e.uiConfig?.titleEn || e.uiConfig?.titleAr
            ? {
                en: e.uiConfig?.titleEn
                  ? { singular: e.uiConfig.titleEn, plural: `${e.uiConfig.titleEn}s` }
                  : undefined,
                ar: e.uiConfig?.titleAr
                  ? { singular: e.uiConfig.titleAr, plural: e.uiConfig.titleAr }
                  : undefined,
              }
            : undefined,
      };
    }),
  };
}

export function fromModuleBlueprint(bp: CodegenModuleBlueprint): ModuleDraft {
  const entities: EntityDraft[] = bp.entities.map((e: CodegenEntitySpec) => {
    if ("securityPolicy" in e) throw new Error("Canonical entities require security instead of securityPolicy");
    const security = SecuritySpecSchema.parse(e.security);
    const operationalUserOnly = resolveOperationalUserGuard(bp.module.workspaceType, security?.operationalUserOnly);
    const props: PropertyItem[] = e.properties.map((p) => {
      const rel = e.relations?.find((r) => `${r.name}Id` === p.name || r.name === p.name);
      const isFk = Boolean(rel);
      const isCross = Boolean(rel?.target.module && rel.target.module !== bp.module.name);
      return {
        id: newId("prop"),
        name: p.name,
        type: (isFk ? "FK" : p.type) as PropertyType,
        isRequired: p.required !== false,
        isUnique: Boolean(p.unique),
        isIndexed: Boolean(p.indexed || p.unique),
        fkEntity: rel?.target.entity,
        fkModule: rel?.target.module,
        cardinality: rel?.kind,
        onDelete: rel?.onDelete,
        fkDisplayField: rel?.displayField,
        navigationName: rel?.name,
        relationshipType: isFk
          ? isCross
            ? "cross-module-guid"
            : rel?.kind === "OneToMany"
              ? "one-to-many-collection"
              : "intra-module-fk"
          : undefined,
        labelEn: p.labels?.en || p.name,
        labelAr: p.labels?.ar,
        enumValues: p.enumValues,
        isFlags: Boolean(p.isFlags),
        defaultValue: p.defaultValue,
        maxLength: p.maxLength,
        minLength: p.minLength,
        minValue: p.min,
        maxValue: p.max,
        regexPattern: p.pattern,
        pattern: p.pattern,
        formula: p.formula,
        computedExpression: p.formula,
        isComputed: Boolean(p.formula),
        precision: Array.isArray(p.precision) ? p.precision[0] : undefined,
        scale: p.scale ?? (Array.isArray(p.precision) ? p.precision[1] : undefined),
        isEncryptedPii: Boolean(p.isPii),
        isSearchable: p.ui?.searchable,
        isFilterable: p.ui?.filterable,
        isSortable: p.ui?.sortable,
        isReadOnly: p.ui?.readOnly,
        showInList: p.ui?.list !== false,
        showInForm: p.ui?.form !== false,
        showInDetail: p.ui?.detail !== false,
        uiWidget: p.ui?.widget as PropertyItem["uiWidget"],
        formColSpan: p.ui?.colSpan === 2 ? 2 : 1,
        pinColumn: p.ui?.pin,
        autoSequencePattern: p.autoSequencePattern,
      };
    });

    for (const rel of e.relations || []) {
      const fkPropName = rel.name.endsWith("Id") ? rel.name : `${rel.name}Id`;
      const alreadyExists = props.some(
        (p) => p.name === fkPropName || p.name === rel.name || (p.type === "FK" && p.navigationName === rel.name),
      );
      if (!alreadyExists) {
        const isCross = Boolean(rel.target.module && rel.target.module !== bp.module.name);
        props.push({
          id: newId("prop"),
          name: fkPropName,
          type: "FK",
          isRequired: rel.required !== false,
          isUnique: false,
          isIndexed: true,
          fkEntity: rel.target.entity,
          fkModule: rel.target.module,
          cardinality: rel.kind,
          onDelete: rel.onDelete,
          fkDisplayField: rel.displayField,
          navigationName: rel.name,
          relationshipType: isCross
            ? "cross-module-guid"
            : rel.kind === "OneToMany"
              ? "one-to-many-collection"
              : "intra-module-fk",
          labelEn: rel.name,
          isSearchable: false,
          isFilterable: true,
          isSortable: true,
          showInList: true,
          showInForm: true,
          showInDetail: true,
          formColSpan: 1,
        });
      }
    }

    // Reconstruct rbacMatrix from defaultRoleGrants if present
    const rbacMatrix: Record<string, string[]> = { ...DEFAULT_SECURITY_POLICY.rbacMatrix };
    if (e.security?.defaultRoleGrants && Object.keys(e.security.defaultRoleGrants).length > 0) {
      for (const role of Object.keys(rbacMatrix)) {
        rbacMatrix[role] = [];
      }
      for (const [action, roles] of Object.entries(e.security.defaultRoleGrants)) {
        for (const r of roles || []) {
          if (!rbacMatrix[r]) rbacMatrix[r] = [];
          if (!rbacMatrix[r].includes(action)) rbacMatrix[r].push(action);
        }
      }
    }

    const rowFilter = e.security?.rowFilter ?? "None";
    const rowOwnership: RowOwnershipPolicy =
      rowFilter === "OwnerOnly" || rowFilter === "TenantAndOwner"
        ? "OwnerOnly"
        : rowFilter === "Department" || rowFilter === "DepartmentScoped"
          ? "DepartmentScoped"
          : "TenantScoped";

    const surfaceReverseMap: Record<string, EntityUiConfigDef["formSurface"]> = {
      Modal: "ModalDialog",
      FullPage: "FullPageWizard",
      Wizard: "FullPageWizard",
      SlideOverDrawer: "SlideOverDrawer",
    };

    const gdprObj = typeof e.enterprise?.gdprRetention === "object" ? e.enterprise.gdprRetention : undefined;

    return makeEntity(e.name, props, {
      icon: e.icon || "Box",
      paradigm: e.paradigm === "anemic" ? "standard" : "ddd",
      enterprise: {
        ...DEFAULT_ENTERPRISE,
        webhooks: Boolean(e.enterprise?.webhooks),
        cache: e.enterprise?.cache !== false,
        customFields: e.enterprise?.customFields !== false,
        auditTrail: e.enterprise?.auditTrail !== false,
        softDelete: e.enterprise?.softDelete !== false,
        multiTenant: e.enterprise?.multiTenant !== false,
        outbox: e.enterprise?.outbox !== false,
        optimisticConcurrency: Boolean(e.enterprise?.optimisticConcurrency),
        distributedLock: Boolean(e.security?.distributedLock),
        idempotencyKey: Boolean(e.security?.idempotent),
        dataExchange:
          e.enterprise?.dataExchange === true ||
          (typeof e.enterprise?.dataExchange === "object" &&
            e.enterprise.dataExchange !== null &&
            (e.enterprise.dataExchange as { enabled?: boolean }).enabled !== false),
      },
      stateMachine: e.stateMachine,
      compositeIndexes: (e.indexes || []).map((ix, idx) => ({
        id: newId(`ix-${idx}`),
        name: ix.name || `IX_${e.name}_${ix.columns.join("_")}`,
        columns: ix.columns,
        isUnique: Boolean(ix.unique),
        filterSql: ix.filter,
      })),
      customEndpoints: (e.endpoints || []).map((ep, idx) => ({
        id: newId(`ep-${idx}`),
        name: ep.name,
        httpMethod: (ep.method === "DELETE" ? "POST" : ep.method) as CustomEndpointDef["httpMethod"],
        route: ep.route,
        summary: ep.summary,
        permission: ep.permission,
        rateLimitPolicy: (ep.rateLimit as RateLimitPolicyName) || "per-user",
        requestFields: ep.requestFields
          ? (Array.isArray(ep.requestFields) ? ep.requestFields.join(", ") : String(ep.requestFields))
          : "",
        emitsEvent: ep.emitsEvent,
      })),
      securityPolicy: {
        ...DEFAULT_SECURITY_POLICY,
        operationalUserOnly,
        rowOwnership,
        rateLimitPolicy: (e.security?.rateLimitPolicy as RateLimitPolicyName) || "per-user",
        retentionDays: gdprObj?.days ?? DEFAULT_SECURITY_POLICY.retentionDays,
        gdprAnonymizePii: gdprObj?.anonymizePii ?? DEFAULT_SECURITY_POLICY.gdprAnonymizePii,
        rbacMatrix,
      },
      uiConfig: {
        ...DEFAULT_UI_CONFIG,
        viewModes: (e.ui?.viewModes as EntityUiConfigDef["viewModes"]) ?? DEFAULT_UI_CONFIG.viewModes,
        formSurface: surfaceReverseMap[e.ui?.formSurface || "SlideOverDrawer"] ?? "SlideOverDrawer",
        kanbanGroupByField: e.ui?.kanbanGroupField,
        calendarDateField: e.ui?.calendarDateField,
        enableBulkDelete: e.ui?.bulk?.bulkDelete ?? DEFAULT_UI_CONFIG.enableBulkDelete,
        enableCsvExport: e.ui?.bulk?.csvExport ?? DEFAULT_UI_CONFIG.enableCsvExport,
        enableCsvImport: e.ui?.bulk?.csvImport ?? DEFAULT_UI_CONFIG.enableCsvImport,
        enablePdfPrint: e.ui?.bulk?.pdfPrint ?? DEFAULT_UI_CONFIG.enablePdfPrint,
        titleEn: e.locales?.en?.singular,
        titleAr: e.locales?.ar?.singular,
      },
    });
  });

  return {
    module: bp.module.name,
    workspaceType: bp.module.workspaceType === "Host" ? "User" : "Module",
    contextScope:
      bp.module.contextScope === "Global"
        ? "PlatformOnly"
        : bp.module.contextScope === "CrossTenant"
          ? "Both"
          : "TenantOnly",
    featureFlag: bp.module.featureFlag ?? undefined,
    colorHue: bp.module.colorHue ?? undefined,
    icon: bp.module.icon,
    entities,
  };
}

export function entitiesFromBlueprint(bp: CodegenModuleBlueprint): EntityDraft[] {
  return fromModuleBlueprint(bp).entities;
}

