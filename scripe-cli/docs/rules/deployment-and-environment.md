---
trigger: model_decision
description: "Rules for Multi-DB persistence (SQL Server, Oracle, PostgreSQL), Docker Compose, and environment secrets."
---

# SCRIPE Deployment & Environment Rules

> Rules for Docker, environment configuration, and deployment.

---

## Environment Configuration

### appsettings.json Structure
```json
{
  "Database": {
    "Provider": "SqlServer|Oracle|PostgreSql",
    "Mode": "Single|Multi",
    "ConnectionString": "...",
    "Modules": {
      "Identity": "module-specific-conn-string",
      "Entitlements": "module-specific-conn-string"
    }
  },
  "Jwt": {
    "Secret": "CHANGE-THIS-PER-DEPLOYMENT",
    "Issuer": "scripe",
    "AccessTokenExpiryMinutes": 60,
    "RefreshTokenExpiryDays": 30
  },
  "IdEncryption": {
    "Key": "CHANGE-THIS-PER-DEPLOYMENT"
  },
  "Redis": {
    "ConnectionString": "localhost:6379",
    "Enabled": true
  },
  "BackgroundJobs": {
    "Provider": "Native|Hangfire|Quartz"
  },
  "ServiceDiscovery": {
    "Services": {
      "Identity": "https://localhost:5001",
      "Entitlements": "https://localhost:5002"
    }
  }
}
```

### Secrets That MUST Change Per Deployment
| Secret | Why |
|---|---|
| `Jwt.Secret` | JWT signature — shared secret = shared auth |
| `IdEncryption.Key` | AES key for encrypting entity IDs |
| `Database.ConnectionString` | Database credentials |
| `Redis.ConnectionString` | Redis credentials |

### Frontend Environment (.env)
```bash
NEXT_PUBLIC_API_URL=https://localhost:5001
NEXT_PUBLIC_IDENTITY_API_URL=https://localhost:5001
NEXT_PUBLIC_ENTITLEMENTS_API_URL=https://localhost:5002
# Add per module: NEXT_PUBLIC_{MODULE}_API_URL=...
```

---

## Docker Compose

### Module Service Block
Each module gets its own service in `docker-compose.yml`:
```yaml
module-name:
  build:
    context: ./SCRIPE-Backend
    dockerfile: Dockerfile
  environment:
    - Database__Provider=SqlServer
    - Database__ConnectionString=...
    - ServiceDiscovery__Services__Identity=http://identity:5001
```

### Gateway Environment
The API gateway aggregates all module URLs:
```yaml
gateway:
  environment:
    - ServiceDiscovery__Services__Identity=http://identity:5001
    - ServiceDiscovery__Services__Entitlements=http://entitlements:5002
```

### Auto-Wiring
The CLI (`scripe new-module`) automatically adds:
- Module service block to `docker-compose.yml`
- `ServiceDiscovery__Services__` env var for the gateway
- Connection string in `appsettings.json`

---

## Database Mode

### Single Mode (Default: Modular Monolith with Isolated Schemas)
All modules connect to ONE physical database (`Database:ConnectionString`), but **each module strictly enforces its own dedicated schema** (`identity`, `entitlements`, `venue`, `analytics`, etc.):
```json
{
  "Database": {
    "Mode": "Single",
    "ConnectionString": "Host=localhost;Port=5432;Database=SCRIPE_SHARED;Username=postgres;Password=...;",
    "Modules": {
      "Identity": { "Schema": "identity" },
      "Venue": { "Schema": "venue" },
      "Analytics": { "Schema": "analytics" }
    }
  }
}
```
- Each module has its own `DbContext` and isolated schema.
- Tables are **never** collapsed into `dbo` or `public`.
- Each module maintains its own `outbox_messages` and `inbox_messages` in its schema.
- Zero cross-module physical foreign keys exist; inter-module references use logical IDs (`Guid`).

### Multi Mode (Distributed Microservices)
Each module connects to its OWN independent database:
```json
{
  "Database": {
    "Mode": "Multi",
    "Modules": {
      "Identity": {
        "ConnectionString": "Host=identity-db;Database=Scripe_Identity;..."
      },
      "Venue": {
        "ConnectionString": "Host=venue-db;Database=Scripe_Venue;..."
      }
    }
  }
}
```
Switching between Single Mode and Multi Mode requires **zero code changes**—only connection strings in configuration.

---

## Production Deployment Checklist

- [ ] Change `Jwt.Secret` to a unique 256-bit key
- [ ] Change `IdEncryption.Key` to a unique AES key
- [ ] Set `Database.ConnectionString` to production DB
- [ ] Enable Redis (`Redis.Enabled = true`) for caching
- [ ] Set CORS origins to production domain only
- [ ] Disable Swagger in production (`Swagger.Enabled = false`)
- [ ] Configure HTTPS/TLS certificates
- [ ] Set proper rate limiting values
- [ ] Run migrations: `scripe db update --all`
- [ ] Verify health checks: `/health` and `/health/ready`
- [ ] Set `ASPNETCORE_ENVIRONMENT=Production`
- [ ] Set `NODE_ENV=production` for frontend

---

## Multi-Database Provider Support

| Config | SQL Server | Oracle | PostgreSQL |
|---|---|---|---|
| Provider key | `SqlServer` | `Oracle` | `PostgreSql` |
| Bool type | `bit` | `NUMBER(1)` | `boolean` |
| GUID type | `uniqueidentifier` | `RAW(16)` | `uuid` |
| DateTime | `datetime2` | `TIMESTAMP` | `timestamp` |
| Naming | PascalCase | UPPERCASE | snake_case |
| Migrations dir | `Migrations/SqlServer/` | `Migrations/Oracle/` | `Migrations/PostgreSql/` |

### Switching Providers
Just change `Database.Provider` in `appsettings.json` — no code changes needed.
Run `scripe db update -m <Module> -p <Provider>` to apply migrations.

---

## Multi-DB Migration & Configuration Parity (`BE-043` + Dynamic Gates)

All modules with EF Core persistence MUST satisfy both static **`BE-043`** (`scripe arch-check`) and dynamic EF runtime checks (`scripe db` / `scripe check`):

1. **`.Designer.cs` `[DbContext]` & `BuildTargetModel` Invariant (`BE-043`):**
   - Every `Migrations/<Provider>/*.Designer.cs` file MUST declare `[DbContext(typeof(<Provider><Module>DbContext))]` (e.g., `[DbContext(typeof(PostgreSqlAcademyDbContext))]`, never the base `<Module>DbContext`).
   - Every `.Designer.cs` `BuildTargetModel(ModelBuilder)` MUST contain a complete, non-empty entity model (`modelBuilder.Entity(...)` mappings), never an empty stub.
2. **3-Provider Migration Count Parity (`BE-043`):**
   - `Migrations/SqlServer/`, `Migrations/PostgreSql/`, and `Migrations/Oracle/` MUST exist and maintain identical migration counts (`BE-043` flags missing provider folders whenever at least one provider folder exists; verify `Migrations/` presence separately for modules with new `DbContext`s). Always generate migrations across all 3 providers via `scripe db add-migration <Name> -m <Module>`.
3. **Provider-Neutral Shared EF Configurations (`BE-043`):**
   - Shared `IEntityTypeConfiguration<T>` classes under `Persistence/Configurations/` or `Persistence/EntityConfigurations/` MUST NOT hardcode provider-specific column types (e.g. `.HasColumnType("jsonb")`) without an explicit provider guard (`IsNpgsql` / `IsSqlServer` / `IsOracle`), and MUST NOT hardcode schema strings in `.ToTable("TableName", "schema")` (let each provider `DbContext` apply its canonical schema casing).
4. **Dynamic Model-Drift & 2x Idempotent Seed Gates (`scripe db` / `scripe check`):**
   - Run `scripe db diff --all-providers` (executes `dotnet ef migrations has-pending-model-changes` across `SqlServer`, `PostgreSql`, and `Oracle`) before PRs.
   - Run single-pass `scripe db seed --dev -m <Module>` twice consecutively against a disposable non-production database, inspecting database table counts and rows after the first pass and verifying zero duplicates or constraint failures after the second pass (do not use `--verify-idempotent` or `scripe check --verify-seed` for mid-run state inspection, as they execute both passes back-to-back without pausing; dynamic DB checks live outside static `scripe arch-check`).
