---
trigger: model_decision
description: "Rules for domain entity hierarchy, AuditableEntity, specifications, domain events, UTC discipline, and query performance."
---

# SCRIPE Domain Modeling & Performance Rules

> Rules for entity design, specifications, domain events, and performance patterns.

---

## Entity Hierarchy

All domain entities extend from a base:

```
BaseEntity (Id: Guid)
  └── AuditableEntity (CreatedBy, CreatedAt, UpdatedBy, UpdatedAt, DeletedBy, DeletedAt, IsDeleted, RowVersion)
        └── Your entities
```

### Creating a New Entity
```csharp
public class Invoice : AuditableEntity
{
    public string Title { get; set; } = string.Empty;
    public decimal Amount { get; set; }
    public InvoiceStatus Status { get; set; } = InvoiceStatus.Draft;
    
    // FK relationship
    public Guid ClientId { get; set; }
    public virtual Client Client { get; set; } = default!;
}
```

### Entity Rules
- **ALWAYS inherit from `AuditableEntity`** (gives audit trail + soft delete)
- **ALWAYS use `Guid` for IDs** (auto-generated)
- **Navigation properties are strictly intra-module only (`BE-034`)**: Never add navigation properties or physical foreign keys to entities owned by another module; use logical `Guid` IDs instead. Within the same module, marking navigation properties `virtual` (`BE-015`) is optional unless EF Core lazy-loading proxies (`UseLazyLoadingProxies`) are explicitly enabled, as SCRIPE mandates `AsNoTracking()` and explicit `.Select()` projections.
- **NEVER expose collections as `List<T>`** — use `ICollection<T>` or `IReadOnlyCollection<T>`
- **ALWAYS initialize string properties** with `string.Empty`
- **Use enums** for status/type fields

---

## Specifications (Query Filters)

Use Ardalis.Specification for reusable query predicates:

```csharp
public class InvoiceSearchSpec : Specification<Invoice>
{
    public InvoiceSearchSpec(string? search)
    {
        if (!string.IsNullOrWhiteSpace(search))
        {
            Query.Where(x => x.Title.Contains(search) || 
                            x.Client.Name.Contains(search));
        }
        Query.OrderByDescending(x => x.CreatedAt);
    }
}
```

### Usage in Handler
```csharp
var spec = new InvoiceSearchSpec(request.Search);
var result = await _repository.ListAsync(spec, page, pageSize);
```

---

## Domain Events

### Defining Events
```csharp
public record InvoicePaidEvent(Guid InvoiceId, decimal Amount) : INotification;
```

### Raising Events (in Entity)
```csharp
public void MarkAsPaid()
{
    Status = InvoiceStatus.Paid;
    PaidAt = DateTime.UtcNow;
    AddDomainEvent(new InvoicePaidEvent(Id, Amount));
}
```

### Handling Events
```csharp
public class InvoicePaidEventHandler : INotificationHandler<InvoicePaidEvent>
{
    public async Task Handle(InvoicePaidEvent notification, CancellationToken ct)
    {
        // Send notification, update analytics, trigger webhook, etc.
    }
}
```

### Event Rules
- Events are dispatched AFTER `SaveChangesAsync` (via Outbox pattern)
- Handlers run in the same transaction unless marked otherwise
- **NEVER put critical business logic in event handlers** — it should be in the command handler
- Event handlers are for side effects (notifications, analytics, cross-module sync)

---

## Enums & Constants

### Defining Enums
```csharp
public enum InvoiceStatus
{
    Draft = 0,
    Sent = 1,
    Paid = 2,
    Overdue = 3,
    Cancelled = 4
}
```

### Serialization
- Enums are serialized as **strings** in JSON (configured globally)
- EF Core stores them as **integers** in the database
- **ALWAYS assign explicit integer values** to prevent ordering issues

---

## Repository Interface Pattern

```csharp
public interface IInvoiceRepository : IRepository<Invoice>
{
    // Add custom query methods only if needed
    Task<Invoice?> GetByNumberAsync(string number, CancellationToken ct = default);
}
```

The base `IRepository<T>` provides:
- `GetByIdAsync(Guid id)`
- `ListAsync(ISpecification<T> spec, int page, int pageSize)`
- `AddAsync(T entity)`
- `UpdateAsync(T entity)`
- `DeleteAsync(T entity)` — soft delete
- `CountAsync(ISpecification<T> spec)`

---

## EF Entity Configuration

```csharp
public class InvoiceConfiguration : IEntityTypeConfiguration<Invoice>
{
    public void Configure(EntityTypeBuilder<Invoice> builder)
    {
        builder.ToTable("Invoices");
        builder.Property(x => x.Title).HasMaxLength(200).IsRequired();
        builder.Property(x => x.Amount).HasPrecision(18, 2);
        builder.HasIndex(x => x.Number).IsUnique();
        builder.HasOne(x => x.Client).WithMany().HasForeignKey(x => x.ClientId);
    }
}
```

### Configuration Rules
- **ALWAYS configure MaxLength** for string properties
- **ALWAYS configure Precision** for decimal properties
- **ALWAYS add indexes** for frequently queried fields
- **ALWAYS configure FK relationships** explicitly
- Place in `Infrastructure/Persistence/EntityConfigurations/`

---

## Performance Patterns

### DateTime Discipline
- **ALWAYS use `DateTime.UtcNow`** — never `DateTime.Now`
- **ALWAYS store DateTimes as UTC** in the database
- Frontend converts to local time for display
- Use `DateTimeOffset` when timezone matters

### Zero-Allocation Patterns
- Use `string.IsNullOrWhiteSpace()` instead of `string == null || string == ""`
- Use `StringBuilder` for string concatenation in loops
- Use `ReadOnlySpan<char>` for string slicing
- Avoid LINQ in hot paths — use loops

### Query Performance
- **ALWAYS use `AsNoTracking()`** for read-only queries
- **ALWAYS use pagination** — never return all records
- **ALWAYS use `Select()` projection** to select only needed fields
- **NEVER use `.Include()` without `.Select()`** — fetch only what you need
- Use `IQueryable` to build queries, not `IEnumerable`

### Managed Code Guarantee
- **NEVER use `unsafe` code** or pointer operations
- **NEVER use `System.Runtime.InteropServices`** for P/Invoke
- **NEVER use `Marshal` class** for memory operations
- All code runs in managed CLR — no exceptions

---

## Distributed Locking

For operations requiring exclusive access:
```csharp
await using var @lock = await _lockProvider.AcquireAsync($"entity:{id}", TimeSpan.FromSeconds(30));
if (@lock == null) return Result.Fail("Resource is busy");
// ... critical section
```

Use for: unique constraint enforcement, counter increments, cross-service coordination.

---

## Saga/Orchestration Pattern

For multi-step workflows spanning multiple entities:
1. Define saga steps
2. Each step has a compensating action (undo)
3. If any step fails, compensating actions execute in reverse order
4. All steps are idempotent

---

## Observability (OpenTelemetry)

- Tracing: automatic span creation for HTTP requests, DB queries, Redis operations
- Metrics: request count, duration, error rate
- Logging: structured logging via `ILogger<T>`
- **ALWAYS use structured logging**: `_logger.LogInformation("Created {EntityType} with ID {Id}", type, id)`
- **NEVER log sensitive data** (passwords, tokens, PII)
