/**
 * SCRIPE Codegen — Platform Capabilities Matrix
 * Audited and verified against SCRIPE-Backend and SCRIPE-Frontend.
 * Used by Studio to hide unsupported controls and by CLI/validation to reject invalid options.
 */

import type { BlueprintV1, Diagnostic } from "./types.js";

export interface CapabilityDefinition {
  id: string;
  name: string;
  label?: string;
  category: "entity" | "property" | "relations" | "workflow" | "concurrency" | "security" | "ui" | "enterprise";
  supported: boolean;
  status: "supported" | "deferred" | "unsupported";
  targetSubproject?: string;
  evidence?: string;
  description: string;
  notes?: string;
}

export type CapabilityId = string;

export const PLATFORM_CAPABILITIES: Record<string, CapabilityDefinition> = {
  "entity.paradigm.ddd": {
    id: "entity.paradigm.ddd",
    name: "DDD Aggregate Root",
    category: "entity",
    supported: true,
    status: "supported",
    evidence: "SCRIPE-Backend/src/Core/Core.Domain/Primitives/AggregateRoot.cs",
    description: "Domain-Driven Design entity inheriting from AggregateRoot with domain event dispatching."
  },
  "entity.paradigm.anemic": {
    id: "entity.paradigm.anemic",
    name: "Anemic / Auditable Entity",
    category: "entity",
    supported: true,
    status: "supported",
    evidence: "SCRIPE-Backend/src/Core/Core.Domain/Entities/AuditableEntity.cs",
    description: "Clean CRUD entity inheriting from AuditableEntity with audit stamps and soft-delete."
  },
  "enterprise.multiTenant": {
    id: "enterprise.multiTenant",
    name: "Multi-Tenancy",
    category: "enterprise",
    supported: true,
    status: "supported",
    evidence: "Core.Domain/Abstractions/ITenantAwareEntity.cs and BaseDbContext.cs",
    description: "Automatic TenantId column and global query filter."
  },
  "enterprise.softDelete": {
    id: "enterprise.softDelete",
    name: "Soft Delete",
    category: "enterprise",
    supported: true,
    status: "supported",
    evidence: "Core.Domain/Primitives/Entity.cs and SoftDeleteCleanupJob",
    description: "IsDeleted flag, DeletedAt timestamp, and background cleanup job."
  },
  "enterprise.auditTrail": {
    id: "enterprise.auditTrail",
    name: "Audit Trail",
    category: "enterprise",
    supported: true,
    status: "supported",
    evidence: "Core.Infrastructure/Persistence/AuditableEntityInterceptor.cs",
    description: "Automatic CreatedBy, CreatedAt, UpdatedBy, UpdatedAt capture."
  },
  "enterprise.customFields": {
    id: "enterprise.customFields",
    name: "Custom Fields",
    category: "enterprise",
    supported: true,
    status: "supported",
    evidence: "Core.Application/Abstractions/IEntityTypeRegistry.cs and GenericCrudView",
    description: "Dynamic custom field schemas attached at runtime."
  },
  "enterprise.outboxEvents": {
    id: "enterprise.outboxEvents",
    name: "Transactional Outbox",
    category: "enterprise",
    supported: true,
    status: "supported",
    evidence: "Core.Infrastructure/Persistence/BaseDbContext.cs",
    description: "Guaranteed event publishing via outbox_messages."
  },
  "enterprise.webhooks": {
    id: "enterprise.webhooks",
    name: "Webhooks",
    category: "enterprise",
    supported: true,
    status: "supported",
    evidence: "Core Webhook Dispatcher & WebhookCatalog",
    description: "Emits webhook events upon entity mutation."
  },
  "enterprise.caching": {
    id: "enterprise.caching",
    name: "Cache Invalidation",
    category: "enterprise",
    supported: true,
    status: "supported",
    evidence: "AstraFlow IInvalidatesCache pipeline",
    description: "Automatic Redis / in-memory cache eviction on create/update/delete."
  },
  "enterprise.optimisticConcurrency": {
    id: "enterprise.optimisticConcurrency",
    name: "Optimistic Concurrency (RowVersion)",
    category: "enterprise",
    supported: false,
    status: "deferred",
    targetSubproject: "F",
    description: "Only present in Venue module; deferred to Core Sub-Project F."
  },
  "enterprise.gdprRetention": {
    id: "enterprise.gdprRetention",
    name: "Declarative GDPR Retention",
    category: "enterprise",
    supported: false,
    status: "deferred",
    targetSubproject: "F",
    description: "Declarative entity-level GDPR retention policies; deferred to Sub-Project F."
  },
  "property.isPii": {
    id: "property.isPii",
    name: "PII Field Redaction",
    category: "property",
    supported: true,
    status: "supported",
    evidence: "Core.Domain/Abstractions/AuditRedactedAttribute.cs",
    description: "[AuditRedacted] attribute prevents sensitive property leaking into audit logs."
  },
  "property.autoSequencePattern": {
    id: "property.autoSequencePattern",
    name: "Auto-Numbering Sequences",
    category: "property",
    supported: false,
    status: "deferred",
    targetSubproject: "F",
    description: "Database-backed auto-number sequence generator; deferred to Sub-Project F."
  },
  "relations.intraModule": {
    id: "relations.intraModule",
    name: "Intra-Module Physical FK",
    category: "relations",
    supported: true,
    status: "supported",
    description: "Physical FK, navigation properties, indexes, and OnDelete cascades within same module."
  },
  "relations.crossModule": {
    id: "relations.crossModule",
    name: "Cross-Module Logical Reference",
    category: "relations",
    supported: true,
    status: "supported",
    description: "Logical Guid ID reference without physical FK, adhering to SCRIPE schema isolation."
  },
  "relations.manyToMany": {
    id: "relations.manyToMany",
    name: "Many-to-Many via Join Entity",
    category: "relations",
    supported: true,
    status: "supported",
    description: "Auto-normalized explicit join entity with composite unique key and two 1:N relations."
  },
  "workflow.stateMachine": {
    id: "workflow.stateMachine",
    name: "Domain State Machine",
    category: "workflow",
    supported: true,
    status: "supported",
    description: "Enum-driven transitions, domain validation, transition actions, and UI flow."
  },
  "concurrency.distributedLock": {
    id: "concurrency.distributedLock",
    name: "Distributed Lock",
    category: "concurrency",
    supported: true,
    status: "supported",
    evidence: "Core.Application/Abstractions/IDistributedLock.cs",
    description: "Wraps command handler mutation in IDistributedLock.AcquireAsync."
  },
  "concurrency.rateLimiting": {
    id: "concurrency.rateLimiting",
    name: "Rate Limiting",
    category: "concurrency",
    supported: true,
    status: "supported",
    evidence: "RateLimitingConfiguration.cs (per-user, read-api, mutation-api, export-heavy, PerIp)",
    description: "Applies [EnableRateLimiting] to ASP.NET Core controller."
  },
  "concurrency.idempotentCommand": {
    id: "concurrency.idempotentCommand",
    name: "Idempotent Commands",
    category: "concurrency",
    supported: false,
    status: "deferred",
    targetSubproject: "F",
    description: "Declarative [IdempotentEndpoint] filter; deferred to Sub-Project F."
  },
  "security.rowFilter.tenantOnly": {
    id: "security.rowFilter.tenantOnly",
    name: "Tenant-Only Row Filter",
    category: "security",
    supported: true,
    status: "supported",
    description: "Standard multi-tenant row isolation via BaseDbContext."
  },
  "security.rowFilter.ownerOrDept": {
    id: "security.rowFilter.ownerOrDept",
    name: "Owner / Department Row Scoping",
    category: "security",
    supported: false,
    status: "deferred",
    targetSubproject: "F",
    description: "Automated row-level ownership and department scoping; deferred to Sub-Project F."
  },
  "security.defaultRoleGrants": {
    id: "security.defaultRoleGrants",
    name: "Default Role Grants Map",
    category: "security",
    supported: false,
    status: "deferred",
    targetSubproject: "F",
    description: "Static role-to-permission grant mapping in Core seeder; deferred to Sub-Project F."
  },
  "ui.viewMode.table": {
    id: "ui.viewMode.table",
    name: "Table View",
    category: "ui",
    supported: true,
    status: "supported",
    description: "Standard GenericCrudView data table."
  },
  "ui.viewMode.extended": {
    id: "ui.viewMode.extended",
    name: "Kanban / CardGrid / Calendar / SplitPane",
    category: "ui",
    supported: false,
    status: "deferred",
    targetSubproject: "F",
    description: "Extended view modes in GenericCrudView; deferred to Sub-Project F."
  },
  "ui.formSurface.modalOrPage": {
    id: "ui.formSurface.modalOrPage",
    name: "Modal / FullPage Form Surface",
    category: "ui",
    supported: true,
    status: "supported",
    description: "Modal or standalone page form presentation."
  },
  "ui.formSurface.drawerOrWizard": {
    id: "ui.formSurface.drawerOrWizard",
    name: "SlideOverDrawer / Wizard",
    category: "ui",
    supported: false,
    status: "deferred",
    targetSubproject: "F",
    description: "Per-entity drawer or step wizard; deferred to Sub-Project F."
  },
  "ui.bulkActions.delete": {
    id: "ui.bulkActions.delete",
    name: "Bulk Delete",
    category: "ui",
    supported: true,
    status: "supported",
    description: "Multi-select bulk delete action in GenericCrudView."
  },
  "ui.bulkActions.exportImportPrint": {
    id: "ui.bulkActions.exportImportPrint",
    name: "Bulk CSV Export/Import & PDF Print",
    category: "ui",
    supported: false,
    status: "deferred",
    targetSubproject: "F",
    description: "Built-in CRUD export/import actions; deferred to Sub-Project F."
  },
  "ui.columnPinning": {
    id: "ui.columnPinning",
    name: "Column Pinning",
    category: "ui",
    supported: false,
    status: "deferred",
    targetSubproject: "F",
    description: "Left/right column pinning (only stickyActions supported currently); deferred to F."
  }
};

export function isCapabilitySupported(id: string): boolean {
  const cap = PLATFORM_CAPABILITIES[id];
  return cap ? cap.supported : false;
}

export function getUnsupportedBlueprintDiagnostics(bp: BlueprintV1): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];

  for (const entity of bp.entities) {
    if (entity.enterprise?.optimisticConcurrency) {
      diagnostics.push({
        code: "CAPABILITY_DEFERRED",
        message: "Optimistic concurrency (RowVersion) is deferred to Core Sub-Project F.",
        severity: "error",
        capabilityId: "enterprise.optimisticConcurrency",
        entity: entity.name,
        path: `entities[${entity.name}].enterprise.optimisticConcurrency`
      });
    }

    if (entity.enterprise?.gdprRetention) {
      diagnostics.push({
        code: "CAPABILITY_DEFERRED",
        message: "Declarative GDPR retention is deferred to Core Sub-Project F.",
        severity: "error",
        capabilityId: "enterprise.gdprRetention",
        entity: entity.name,
        path: `entities[${entity.name}].enterprise.gdprRetention`
      });
    }

    if (entity.security?.rowFilter && entity.security.rowFilter !== "None" && entity.security.rowFilter !== "TenantOnly") {
      diagnostics.push({
        code: "CAPABILITY_DEFERRED",
        message: `Row filter '${entity.security.rowFilter}' is deferred to Sub-Project F. Only 'TenantOnly' or 'None' is currently supported.`,
        severity: "error",
        capabilityId: "security.rowFilter.ownerOrDept",
        entity: entity.name,
        path: `entities[${entity.name}].security.rowFilter`
      });
    }

    if (entity.ui?.viewModes?.some(vm => vm !== "Table")) {
      diagnostics.push({
        code: "CAPABILITY_DEFERRED",
        message: "Extended view modes (Kanban, CardGrid, Calendar, SplitPane) are deferred to Sub-Project F.",
        severity: "error",
        capabilityId: "ui.viewMode.extended",
        entity: entity.name,
        path: `entities[${entity.name}].ui.viewModes`
      });
    }

    if (entity.ui?.formSurface && entity.ui.formSurface !== "Modal" && entity.ui.formSurface !== "FullPage") {
      diagnostics.push({
        code: "CAPABILITY_DEFERRED",
        message: `Form surface '${entity.ui.formSurface}' is deferred to Sub-Project F. Use 'Modal' or 'FullPage'.`,
        severity: "error",
        capabilityId: "ui.formSurface.drawerOrWizard",
        entity: entity.name,
        path: `entities[${entity.name}].ui.formSurface`
      });
    }

    if (entity.ui?.bulk?.csvExport || entity.ui?.bulk?.csvImport || entity.ui?.bulk?.pdfPrint) {
      diagnostics.push({
        code: "CAPABILITY_DEFERRED",
        message: "Built-in CRUD CSV export/import and PDF print are deferred to Sub-Project F.",
        severity: "error",
        capabilityId: "ui.bulkActions.exportImportPrint",
        entity: entity.name,
        path: `entities[${entity.name}].ui.bulk`
      });
    }

    for (const prop of entity.properties) {
      if (prop.ui?.pin && prop.ui.pin !== "none") {
        diagnostics.push({
          code: "CAPABILITY_DEFERRED",
          message: `Column pinning on property '${prop.name}' is deferred to Sub-Project F.`,
          severity: "error",
          capabilityId: "ui.columnPinning",
          entity: entity.name,
          property: prop.name,
          path: `entities[${entity.name}].properties[${prop.name}].ui.pin`
        });
      }
    }
  }

  return diagnostics;
}
