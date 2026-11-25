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
    supported: true,
    status: "supported",
    evidence: "Core.Domain/Abstractions/IConcurrencyAwareEntity.cs and BaseDbContext.cs",
    description: "Automatic RowVersion concurrency token generation and HTTP 409 Conflict checking."
  },
  "enterprise.dataExchange": {
    id: "enterprise.dataExchange",
    name: "Data Exchange Studio (Import / Export / Templates)",
    category: "enterprise",
    supported: true,
    status: "supported",
    evidence: "Core.Application/DataExchange/DataExchangeContracts.cs and Core/crud/GenericCrudView.tsx",
    description: "Generates tenant-scoped IEntityDataExchangeProvider and wires GenericCrudView Excel/CSV Import, Export, and Smart Template actions."
  },
  "enterprise.gdprRetention": {
    id: "enterprise.gdprRetention",
    name: "Declarative GDPR Retention",
    category: "enterprise",
    supported: true,
    status: "supported",
    evidence: "Core.Domain/Abstractions/GdprRetentionAttribute.cs and SoftDeleteCleanupJob.cs",
    description: "Declarative entity-level GDPR retention policies enforced by SoftDeleteCleanupJob."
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
    supported: true,
    status: "supported",
    evidence: "Core.Application/Abstractions/ISequenceGenerator.cs and SequenceGenerator.cs",
    description: "Distributed-lock-backed auto-number sequence generator with pattern tokens."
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
    supported: true,
    status: "supported",
    evidence: "Core.Application/Idempotency/IIdempotentCommand.cs and Core.Infrastructure/Database/ModuleReceiptContextExtensions.cs (services.AddModuleReceiptContext<TContext>(moduleName))",
    description: "Emits IIdempotentCommand with ambient key resolution, RowVersion concurrency tokens, and durable receipt context registration."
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
    supported: true,
    status: "supported",
    evidence: "Core.Domain/Abstractions/IDataScopedEntities.cs and BaseDbContext.ApplyRowSecurityFilters",
    description: "Automated row-level ownership and department scoping in BaseDbContext."
  },
  "security.defaultRoleGrants": {
    id: "security.defaultRoleGrants",
    name: "Default Role Grants Map",
    category: "security",
    supported: true,
    status: "supported",
    evidence: "PermissionDefinition.DefaultRoles and RoleAndAdminSeeder.SyncDefaultRoleGrantsAsync",
    description: "Declarative role-to-permission grant mapping in module permission providers."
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
    supported: true,
    status: "supported",
    evidence: "SCRIPE-Frontend/src/core/crud/components/generic-crud-view.tsx",
    description: "Extended view modes (Kanban, CardGrid, Calendar, SplitPane) in GenericCrudView."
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
    supported: true,
    status: "supported",
    evidence: "SCRIPE-Frontend/src/core/crud/components/generic-modal.tsx",
    description: "Per-entity slide-over drawer or multi-step wizard form surface in GenericModal."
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
    supported: true,
    status: "supported",
    evidence: "SCRIPE-Frontend/src/core/crud/components/generic-crud-view.tsx",
    description: "Built-in CRUD CSV export/import and PDF print actions in GenericCrudView."
  },
  "ui.columnPinning": {
    id: "ui.columnPinning",
    name: "Column Pinning",
    category: "ui",
    supported: true,
    status: "supported",
    evidence: "SCRIPE-Frontend/src/core/crud/components/generic-table.tsx",
    description: "Left/right column pinning via sticky CSS positioning in GenericTable."
  }
};

export function isCapabilitySupported(id: string): boolean {
  const cap = PLATFORM_CAPABILITIES[id];
  return cap ? cap.supported : false;
}

export function getUnsupportedBlueprintDiagnostics(bp: BlueprintV1): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];

  for (const [capId, cap] of Object.entries(PLATFORM_CAPABILITIES)) {
    const isRequested = capId === "concurrency.idempotentCommand"
      ? bp.entities.some((entity) => entity.security?.idempotent === true)
      : false;

    if (!cap.supported && isRequested) {
      diagnostics.push({
        code: "CAPABILITY_UNSUPPORTED",
        message: `Capability '${cap.name}' (${capId}) is not supported.`,
        severity: "error",
        capabilityId: capId,
        path: `capabilities[${capId}]`
      });
    }
  }

  void bp;
  return diagnostics;
}
