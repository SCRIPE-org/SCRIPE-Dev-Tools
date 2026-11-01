---
trigger: model_decision
description: "Rules for API design, Result<T> pattern, endpoint conventions, response formats, rate limiting, and CORS."
---

# SCRIPE API Conventions & Patterns

> Rules for API design, response formats, versioning, and infrastructure patterns.

---

## Result Pattern (No Exceptions for Flow Control)

All handlers return `Result<T>` — never throw exceptions for expected errors:
```csharp
// ✅ Correct
if (entity == null)
    return Result<EntityResponse>.Fail("Entity not found");

// ❌ Wrong — never throw for business logic
throw new NotFoundException("Entity not found");
```

Exception handling is ONLY for unexpected errors (caught by `UnhandledExceptionBehavior`).

---

## API Versioning

- Default version: `v1` (applied automatically)
- Controllers do NOT need `[ApiVersion]` unless supporting multiple versions
- Versioned routes: `/api/v1/features`, `/api/v2/features`
- Use query string or URL path versioning (configured in `Program.cs`)

---

## Response Formats

### Success Responses
```json
// Single item
{ "id": "encrypted-id", "name": "...", ... }

// Paginated list
{ "items": [...], "totalCount": 100, "page": 1, "pageSize": 20 }
```

### Error Responses (Structured)
```json
{
  "type": "https://tools.ietf.org/html/rfc7231#section-6.5.1",
  "title": "Bad Request",
  "status": 400,
  "errors": { "Name": ["Name is required"] }
}
```

- **NEVER leak stack traces** — global exception handler sanitizes all responses
- Use FluentValidation for input validation (auto-returns 400 with structured errors)

---

## Controller Patterns

### Standard CRUD Endpoint Order
```csharp
[HttpGet]           // 1. List (paginated)
[HttpGet("{id}")]   // 2. Get by ID
[HttpPost]          // 3. Create
[HttpPut("{id}")]   // 4. Update
[HttpDelete("{id}")]// 5. Delete
```

### Pagination Parameters
```csharp
[HttpGet]
public async Task<IActionResult> GetAll(
    int page = 1,
    int pageSize = 20,
    string? search = null,
    string? sortBy = null,
    bool sortDesc = false)
{
    pageSize = Math.Min(pageSize, 100); // Max page size guard
    // ...
}
```

### File Upload Endpoints
```csharp
[HttpPost("{id}/logo")]
[RequestSizeLimit(5_000_000)] // 5MB
public async Task<IActionResult> UploadLogo(Guid id, IFormFile file)
```

---

## CORS Configuration

- Configured in `Program.cs` via `AddCors()`
- Development: allows `localhost:3000` (Next.js dev)
- Production: restrict to actual domain
- Credentials enabled for cookie-based auth
- **NEVER use `AllowAnyOrigin()` with credentials**

---

## Health Checks

| Endpoint | Purpose |
|---|---|
| `/health` | Liveness probe — returns 200 if process is alive |
| `/health/ready` | Readiness probe — checks DB, Redis, external services |

Health checks are registered in `Program.cs` via `AddHealthChecks()`.

---

## ETag Caching

- GET responses include `ETag` header (hash of response body)
- `If-None-Match` header to check freshness — returns 304 if unchanged
- Applied to list/detail GET endpoints
- Reduces bandwidth for unchanged data

---

## Serialization Rules

- JSON serialization via `System.Text.Json` (NOT Newtonsoft)
- Configured in `Program.cs`: camelCase, ignore null values
- DateTime: always UTC (`DateTime.UtcNow`, never `DateTime.Now`)
- Guids: lowercase format
- Enums: serialized as strings (not integers)

---

## Optimistic Concurrency

- All `AuditableEntity` types have `RowVersion` (byte[])
- Update requests MUST include the current `RowVersion`
- If another user modified the entity, returns 409 Conflict
- **ALWAYS include `RowVersion` in update DTOs**

---

## File Management Patterns

### Chunked Upload
```
POST /api/uploads
Content-Type: multipart/form-data
Headers: X-Chunk-Index, X-Total-Chunks, X-File-Id
```

### Download Sessions
```
POST /api/downloads/session  → { sessionId: "..." }
GET  /api/downloads/session/{id}  → file stream (no auth needed)
```

### File Validation Rules
- Extension whitelist (configurable)
- Max file size limits per entity type
- Content-type validation (matches extension)
- **NEVER trust client-provided content type alone**

---

## Webhook System

When creating features that emit events:
1. Define the event type in `WebhookEventType` enum
2. Raise domain event in the handler
3. Webhook dispatcher automatically sends to registered URLs
4. Payload format: JSON with event type, timestamp, and data

---

## Rate Limiting Policies

| Policy | Limit | Window | Used On |
|---|---|---|---|
| `per-user` | 100 requests | 1 minute (sliding) | All authenticated endpoints |
| `login` | 10 requests | 5 minutes | Auth endpoints only |
| `global` | 1000 requests | 1 minute | Per IP (DDoS protection) |

### Adding Custom Rate Limit
```csharp
[EnableRateLimiting("custom-policy")]  // Define policy in Program.cs
```
