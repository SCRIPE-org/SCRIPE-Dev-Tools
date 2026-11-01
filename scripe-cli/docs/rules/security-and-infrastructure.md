---
trigger: model_decision
description: "Rules for 5-layer security defense, PBAC authorization, tenant data isolation, AES-GCM encryption, and audit logging."
---

# SCRIPE Security & Infrastructure Rules

> These rules cover security patterns, multi-tenancy, caching, events, and infrastructure
> that MUST be followed in all backend code.

---

## Security Patterns

### Authentication & Authorization Attributes
```csharp
[AdminOnly]                                    // Admin JWT required
[UserOnly]                                     // User (client) JWT required  
[PermissionRequired("module.resource.action")] // Dynamic RBAC check
[EnableRateLimiting("per-user")]               // 100 req/min per user
[EnableRateLimiting("login")]                  // 10 req/5 min (auth endpoints)
```

### Permission Format
`{category}.{action}` — e.g., `admins.create`, `roles.manage_permissions`, `tenants.drill_down`

When adding NEW permissions:
1. Add to `PermissionSeeder.cs` with `RequiredModule = "{Module}"`
2. Add bilingual display names (EN + AR)
3. Frontend: add to `permissions.ts` in `SYSTEM_PERMISSIONS` + `PAGE_PERMISSIONS`

### CSRF Protection (Double-Submit Cookie)
- Backend validates `X-CSRF-Token` header matches `csrf_token` cookie
- Frontend sends token via Axios interceptor automatically
- **NEVER bypass CSRF on mutation endpoints**

### Replay Protection
- All mutations require `X-Request-Timestamp` + `X-Request-Nonce` headers
- Nonces are checked for uniqueness (prevents replay attacks)
- Frontend handles this automatically via API interceptors

### ID Encryption
- All entity IDs are **AES-encrypted** in API transit
- Use `IdEncryptionHelper.Encrypt/Decrypt` in controllers
- Frontend uses encrypted IDs — NEVER expose raw GUIDs
- Change `IdEncryption.Key` in `appsettings.json` per deployment

### Field-Level Security
- Use `[FieldProjection]` to restrict which fields a role can see
- Implemented as a AstraFlow pipeline behavior

---

## Multi-Tenancy Rules

### Tenant Hierarchy
- Tenants can have **parent-child** relationships
- Cascade delete is supported (propagates to children)
- Tenant-scoped data requires `TenantId` filter in queries

### Tenant Settings
- Each tenant has settings (JSON fields: branding, auth pages, etc.)
- Settings flow: `DraftSettings` → publish → `LiveSettings`
- Resolution: first check tenant-specific override, then fall back to system defaults

### Cross-Tenant Data Isolation
- **ALWAYS filter by TenantId** in queries
- Use `ITenantContext` to get the current tenant
- **NEVER allow a tenant to access another tenant's data**

---

## Soft Delete Pattern

- ALL entities use `IsDeleted` + `DeletedAt` — NEVER hard delete
- Global query filter automatically excludes soft-deleted entities
- Recycle bin allows restore
- Background jobs clean up soft-deleted items after 30 days (configurable)
- Override query filter with `IgnoreQueryFilters()` only for recycle bin views

---

## Caching Rules

### Redis with In-Memory Fallback
- Use `ICacheService` for caching (NOT direct Redis calls)
- Cache keys: `{EntityType}:{TenantId}:{Id}` or `{ListKey}:{Page}:{PageSize}`

### Cache Invalidation
Commands implement `IInvalidatesCache`:
```csharp
public record UpdateCommand(...) : ICommand, IInvalidatesCache
{
    public string[] CachePrefixesToInvalidate => ["EntityName:"];
}
```

### Feature Cache (Entitlements)
- Singleton `FeatureCache` with per-tenant lazy loading
- Invalidated on subscription/override/edition changes
- **Always invalidate caches after mutation operations**

---

## AstraFlow Pipeline Behaviors

Requests flow through these behaviors IN ORDER:
1. **UnhandledExceptionBehavior** — global exception handling
2. **ValidationBehavior** — FluentValidation
3. **AuthorizationBehavior** — permission checks
4. **FeatureCheckBehavior** — edition feature gating
5. **CachingBehavior** — Redis cache read
6. **AuditBehavior** — mutation logging
7. **Handler** — actual business logic

### Adding a New Behavior
- Register in `DependencyInjection.cs` via `AddBehavior<TBehavior>()`
- Behaviors are generic `IPipelineBehavior<TRequest, TResponse>`

---

## Background Jobs

### Framework: Multi-Provider (config-switchable)
- Native, Hangfire, or Quartz.NET — set in `appsettings.json`
- Register jobs in `BackgroundJobsConfiguration.cs`

### Common Job Patterns
| Job | Schedule | Purpose |
|---|---|---|
| `{Module}SoftDeleteCleanupJob` | Daily 3:00 AM | Permanent delete after 30 days |
| `TrialReconciliationJob` | Daily 2:00 AM | Expire trial subscriptions |

### Adding a Background Job
```bash
scripe add-bg-service <Module>    # Generates job + registers it
```

---

## Event Bus & Domain Events

### Domain Events (In-Process)
- Entities raise events via `AddDomainEvent(new XyzEvent(...))`
- Handlers implement `INotificationHandler<XyzEvent>`
- Events are dispatched AFTER `SaveChangesAsync` via the Outbox pattern

### Cross-Module Communication
- **NEVER reference one module from another directly**
- Use Core interfaces (e.g., `IFeatureChecker`, `IPermissionReader`, `ITenantPermissionManager`)
- Entitlements → Identity communication goes through `Core.Application` abstractions

---

## Localization

### Backend Localization
- Resource files per module: `en.json`, `ar.json`
- Use `IScripeLocalizer` for localized error messages
- Generated by CLI: `scripe new-module` creates locale files

### Environment & Configuration
- All config in `appsettings.json` — never hardcode connection strings
- Environment-specific: `appsettings.Development.json`, `appsettings.Production.json`
- Secrets: change `Jwt.Secret`, `IdEncryption.Key` per deployment

---

## Entitlements Cross-Module Rules

### Boundary Rules (Inviolable)
| Rule | Why |
|---|---|
| Identity NEVER references Entitlements | Prevents circular dependency |
| Entitlements NEVER writes to Identity tables directly | Uses Core interfaces |
| Tenant entity has NO EditionId field | TenantSubscription owns mapping |
| Feature checks run as AstraFlow pipeline behavior | Not embedded in handlers |

### Feature Gating
Add `IRequireFeature` to commands that need edition gating:
```csharp
public record CreateAdminCommand(...) : ICommand<Guid>, IRequireFeature
{
    public string FeatureName => "Identity.MaxAdminsPerTenant";
    public FeatureCheckType CheckType => FeatureCheckType.QuotaCheck;
}
```

### Resolution Chain
`TenantFeatureOverride → EditionFeature → Feature.DefaultValue`

| ValueType | Merge Rule (multi-subscription) |
|---|---|
| Boolean | OR — `true` wins |
| Numeric | MAX — highest wins, -1 = unlimited |
| String | First subscription wins (Base > Trial > AddOn) |
