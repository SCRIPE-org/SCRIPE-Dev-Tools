import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join, resolve } from "path";
import { describe, expect, it } from "vitest";
import {
  extractRegisteredRlsEntities,
  isApprovedRawSqlFile,
  scanBackendSecurityGates,
  stripCSharpComments,
} from "../src/commands/arch-check-security-rules.js";
import { CHECK_ARCH_RULES, runBackendArchSecurityGate } from "../src/commands/check.js";
import {
  discoverSchemasForDevRole,
  generateDevRoleSetupSql,
} from "../src/commands/db-rls.js";
import type { ResolvedConfig } from "../src/config/scripe-config.js";

describe("Architecture Security Gates — RLS Rules (BE-044 & BE-045)", () => {
  it("BE-044: flags AddDbContextPool and AddPooledDbContextFactory in code while ignoring comments", () => {
    const tmp = mkdtempSync(join(tmpdir(), "scripe-be044-pool-"));
    try {
      const dbDir = join(tmp, "src", "Core", "Core.Infrastructure", "Database");
      mkdirSync(dbDir, { recursive: true });

      writeFileSync(
        join(dbDir, "SafeDatabaseExtensions.cs"),
        `// NOTE: AddDbContext (not AddDbContextPool or AddPooledDbContextFactory) is required for scoped RLS.\n/* AddDbContextPool<CoreDbContext>(...) is forbidden */\npublic static class SafeDatabaseExtensions {\n  public static void Configure(IServiceCollection services) {\n    services.AddDbContext<CoreDbContext>(o => {});\n  }\n}`
      );
      expect(
        scanBackendSecurityGates(tmp).filter((v) => v.rule.startsWith("BE-044"))
      ).toEqual([]);

      writeFileSync(
        join(dbDir, "BadDatabaseExtensions.cs"),
        [
          `public static class BadDatabaseExtensions {`,
          `  public static void Configure(IServiceCollection services) {`,
          `    services.AddDbContextPool<CoreDbContext>(o => {});`,
          `    services.AddPooledDbContextFactory<CoreDbContext>(o => {});`,
          `  }`,
          `}`,
        ].join("\n")
      );
      const violations = scanBackendSecurityGates(tmp).filter((v) =>
        v.rule.startsWith("BE-044")
      );
      expect(violations).toHaveLength(2);
      expect(violations.every((v) => v.severity === "critical")).toBe(true);
      expect(violations[0].message).toContain("AddDbContextPool");
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("BE-044: verifies TenantId/ScopedTenantId/MemberTenantId, primary-ctor records, EOF-safe slicing, and accurate registry parsing", () => {
    const tmp = mkdtempSync(join(tmpdir(), "scripe-be044-registry-"));
    try {
      const rlsDir = join(
        tmp,
        "src",
        "Core",
        "Core.Infrastructure",
        "RowLevelSecurity"
      );
      const entityDir = join(tmp, "src", "Modules", "Sales", "Sales.Domain", "Entities");
      const persistDir = join(
        tmp,
        "src",
        "Modules",
        "Sales",
        "Sales.Infrastructure",
        "Persistence"
      );
      mkdirSync(rlsDir, { recursive: true });
      mkdirSync(entityDir, { recursive: true });
      mkdirSync(persistDir, { recursive: true });

      // Notice GlobalCurrency is placed BEFORE tenant-scoped entities in the same file
      // (regression test for the old EOF slicing bug!)
      writeFileSync(
        join(entityDir, "SalesEntities.cs"),
        [
          `public class GlobalCurrency { public Guid Id { get; set; } public string Code { get; set; } = ""; }`,
          `public abstract class TenantBaseEntity { public Guid TenantId { get; set; } }`,
          `public class RegisteredOrder { public Guid Id { get; set; } public Guid TenantId { get; set; } }`,
          `public class UnregisteredInvoice { public Guid Id { get; set; } public Guid? TenantId { get; set; } }`,
          `public class UnregisteredChild : TenantBaseEntity { public Guid Id { get; set; } }`,
          `public class UnregisteredScopedToken { public Guid Id { get; set; } public Guid? ScopedTenantId { get; set; } }`,
          `public class UnregisteredMemberGrant { public Guid Id { get; set; } public Guid MemberTenantId { get; set; } }`,
          `public sealed record UnregisteredPrimaryCtorRecord(Guid Id, Guid TenantId, string Label);`,
        ].join("\n")
      );

      writeFileSync(
        join(persistDir, "SalesDbContext.cs"),
        [
          `public abstract class SalesDbContext : BaseDbContext {`,
          `  public DbSet<GlobalCurrency> Currencies => Set<GlobalCurrency>();`,
          `  public DbSet<RegisteredOrder> Orders => Set<RegisteredOrder>();`,
          `  public DbSet<UnregisteredInvoice> Invoices => Set<UnregisteredInvoice>();`,
          `  public DbSet<UnregisteredChild> Children => Set<UnregisteredChild>();`,
          `  public DbSet<UnregisteredScopedToken> Tokens => Set<UnregisteredScopedToken>();`,
          `  public DbSet<UnregisteredMemberGrant> Grants => Set<UnregisteredMemberGrant>();`,
          `  public DbSet<UnregisteredPrimaryCtorRecord> Records => Set<UnregisteredPrimaryCtorRecord>();`,
          `}`,
        ].join("\n")
      );

      // Before RlsPolicyRegistry.cs exists, registry check is skipped cleanly
      expect(
        scanBackendSecurityGates(tmp).filter((v) => v.rule.startsWith("BE-044"))
      ).toEqual([]);

      // Create RlsPolicyRegistry.cs registering RegisteredOrder via Strict(...) while mentioning
      // "UnregisteredInvoice" only in an unrelated Notes string — parser must NOT treat arbitrary
      // capitalized words as registered entities!
      writeFileSync(
        join(rlsDir, "RlsPolicyRegistry.cs"),
        [
          `public static class RlsPolicyRegistry {`,
          `  private static void Build() {`,
          `    void Strict(string module, params string[] entities) {}`,
          `    Strict("Sales", "RegisteredOrder");`,
          `    var unrelatedNote = "UnregisteredInvoice";`,
          `  }`,
          `}`,
        ].join("\n")
      );

      const registered = extractRegisteredRlsEntities(rlsDir);
      expect(registered.has("RegisteredOrder")).toBe(true);
      expect(registered.has("UnregisteredInvoice")).toBe(false);
      expect(registered.has("Sales")).toBe(false);

      const violations = scanBackendSecurityGates(tmp).filter((v) =>
        v.rule.startsWith("BE-044")
      );
      expect(violations).toHaveLength(5);
      const messages = violations.map((v) => v.message).join("\n");
      expect(messages).toContain("UnregisteredInvoice");
      expect(messages).toContain("UnregisteredChild");
      expect(messages).toContain("UnregisteredScopedToken");
      expect(messages).toContain("UnregisteredMemberGrant");
      expect(messages).toContain("UnregisteredPrimaryCtorRecord");
      expect(messages).not.toContain("RegisteredOrder");
      expect(messages).not.toContain("GlobalCurrency");
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("BE-045: flags privileged creds, MigrationConnectionString, and RLS-disablement flags across appsettings, Staging, and Production", () => {
    const tmp = mkdtempSync(join(tmpdir(), "scripe-be045-cfg-"));
    try {
      const apiDir = join(tmp, "src", "Host", "API");
      mkdirSync(apiDir, { recursive: true });

      // Non-production dev file with postgres & MigrationConnectionString is allowed
      writeFileSync(
        join(apiDir, "appsettings.Development.json"),
        `{\n  "Database": {\n    "ConnectionString": "Host=localhost;Username=postgres;Password=dev",\n    "MigrationConnectionString": "Host=localhost;Username=postgres;Password=dev",\n    "RowLevelSecurity": { "Enabled": true, "AllowUnrestrictedRuntimeRoleInDevelopment": true }\n  }\n}`
      );
      // Clean base appsettings.json with empty MigrationConnectionString placeholder and enforced RLS is allowed
      writeFileSync(
        join(apiDir, "appsettings.json"),
        `{\n  "Database": {\n    "ConnectionString": "",\n    "MigrationConnectionString": "",\n    "RowLevelSecurity": {\n      "Enabled": true,\n      "EnforcementMode": "Enforce",\n      "VerifyRuntimeRoleOnStartup": true,\n      "AllowUnrestrictedRuntimeRoleInDevelopment": false\n    }\n  }\n}`
      );
      expect(
        scanBackendSecurityGates(tmp).filter((v) => v.rule.startsWith("BE-045"))
      ).toEqual([]);

      // Production config with forbidden entries + RLS disablement flags
      writeFileSync(
        join(apiDir, "appsettings.Production.json"),
        [
          `{`,
          `  // Comment mentioning MigrationConnectionString and Username=postgres must be ignored`,
          `  "Database": {`,
          `    "ConnectionString": "Host=db.prod;Username=postgres;Password=secret",`,
          `    "MigrationConnectionString": "",`,
          `    "LegacySql": "Server=sql.prod;User Id=sa;Password=secret",`,
          `    "SupabaseUri": "postgresql://supabase_admin:secret@db.supabase.co:5432/postgres",`,
          `    "RowLevelSecurity": {`,
          `      "Enabled": false,`,
          `      "EnforcementMode": "Audit",`,
          `      "VerifyRuntimeRoleOnStartup": false,`,
          `      "AllowUnrestrictedRuntimeRoleInDevelopment": true`,
          `    }`,
          `  }`,
          `}`,
        ].join("\n")
      );

      // Staging config with scripe_migrator credential
      writeFileSync(
        join(apiDir, "appsettings.Staging.json"),
        `{\n  "Database": {\n    "ConnectionString": "Host=db.stage;Username=scripe_migrator;Password=secret"\n  }\n}`
      );

      // Base appsettings.json with non-empty MigrationConnectionString
      writeFileSync(
        join(apiDir, "appsettings.json"),
        `{\n  "Database": {\n    "MigrationConnectionString": "Host=db;Username=scripe_app;Password=x"\n  }\n}`
      );

      const violations = scanBackendSecurityGates(tmp).filter((v) =>
        v.rule.startsWith("BE-045")
      );
      // 4 line-level in Prod + 4 RLS-disablement in Prod + 1 in Staging + 1 in base appsettings.json = 10
      expect(violations).toHaveLength(10);
      expect(violations.every((v) => v.severity === "critical")).toBe(true);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("BE-045: enforces repo-relative raw SQL/ADO.NET allowlist (rejects basename spoofing) and forbids all TestFixture references in src/", () => {
    const tmp = mkdtempSync(join(tmpdir(), "scripe-be045-sql-"));
    try {
      const approvedRlsDir = join(
        tmp,
        "src",
        "Core",
        "Core.Infrastructure",
        "RowLevelSecurity",
        "Provisioning"
      );
      const approvedSeederDir = join(
        tmp,
        "src",
        "Modules",
        "Identity",
        "Identity.Infrastructure",
        "Persistence",
        "Seeding"
      );
      const repoDir = join(
        tmp,
        "src",
        "Modules",
        "CRM",
        "CRM.Infrastructure",
        "Repositories"
      );
      mkdirSync(approvedRlsDir, { recursive: true });
      mkdirSync(approvedSeederDir, { recursive: true });
      mkdirSync(repoDir, { recursive: true });

      // Approved repo-relative infrastructure files are permitted to use raw SQL / ADO.NET
      writeFileSync(
        join(approvedRlsDir, "RlsVerificationProbe.cs"),
        `public class RlsVerificationProbe {\n  public Task Check(DbContext db) => db.Database.SqlQueryRaw<int>("SELECT 1").ToListAsync();\n}`
      );
      writeFileSync(
        join(approvedSeederDir, "GuardianTriggerSeeder.Postgres.cs"),
        `public partial class GuardianTriggerSeeder {\n  public Task Run(DbContext db) => db.Database.ExecuteSqlRawAsync("SELECT 1");\n}`
      );

      expect(
        isApprovedRawSqlFile(join(approvedRlsDir, "RlsVerificationProbe.cs"), tmp)
      ).toBe(true);
      expect(
        isApprovedRawSqlFile(join(approvedSeederDir, "GuardianTriggerSeeder.Postgres.cs"), tmp)
      ).toBe(true);
      // Basename spoofing in a module repository MUST be rejected!
      expect(
        isApprovedRawSqlFile(join(repoDir, "RlsVerificationProbe.cs"), tmp)
      ).toBe(false);
      expect(isApprovedRawSqlFile(join(repoDir, "LeadRepository.cs"), tmp)).toBe(false);

      expect(
        scanBackendSecurityGates(tmp).filter((v) => v.rule.startsWith("BE-045"))
      ).toEqual([]);

      // Basename-spoofed file trying to smuggle raw SQL MUST be flagged
      writeFileSync(
        join(repoDir, "RlsVerificationProbe.cs"),
        `public class SpoofedProbe { public void Run(DbContext db) { _ = db.Database.GetDbConnection(); } }`
      );

      // Unapproved repository using raw SQL, ADO.NET, BeginAmbient(TestFixture), and bare TestFixture ref
      writeFileSync(
        join(repoDir, "LeadRepository.cs"),
        [
          `public class LeadRepository {`,
          `  public async Task Bad(DbContext db, IRlsElevationScope elevation) {`,
          `    using var scope = elevation.Begin(RlsElevationReason.TestFixture, "oops");`,
          `    using var scope2 = RlsElevationScope.BeginAmbient(RlsElevationReason.TestFixture, "ambient");`,
          `    var leakedReason = RlsElevationReason.TestFixture;`,
          `    _ = db.Set<string>().FromSqlRaw("SELECT * FROM crm.leads");`,
          `    _ = db.Set<string>().FromSqlInterpolated($"SELECT * FROM crm.leads");`,
          `    _ = db.Set<string>().FromSql($"SELECT * FROM crm.leads");`,
          `    _ = db.Database.SqlQueryRaw<int>("SELECT 1");`,
          `    _ = db.Database.SqlQuery<int>($"SELECT 1");`,
          `    await db.Database.ExecuteSqlRawAsync("DELETE FROM crm.leads");`,
          `    await db.Database.ExecuteSqlInterpolatedAsync($"DELETE FROM crm.leads");`,
          `    await db.Database.ExecuteSqlAsync($"DELETE FROM crm.leads");`,
          `    var conn = db.Database.GetDbConnection();`,
          `    using var cmd = conn.CreateCommand();`,
          `    using var rawPg = new NpgsqlConnection("Host=localhost");`,
          `  }`,
          `}`,
        ].join("\n")
      );

      const violations = scanBackendSecurityGates(tmp).filter((v) =>
        v.rule.startsWith("BE-045")
      );
      expect(
        violations.filter((v) => v.message.includes("TestFixture"))
      ).toHaveLength(3);
      // 11 in LeadRepository + 1 in spoofed RlsVerificationProbe = 12
      expect(
        violations.filter((v) => v.message.includes("Raw SQL / direct ADO.NET"))
      ).toHaveLength(12);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("wires BE-008, BE-036, BE-043, BE-044, BE-045, BE-050, BE-051 into check.ts runBackendArchSecurityGate", () => {
    expect([...CHECK_ARCH_RULES]).toEqual(["BE-008", "BE-036", "BE-043", "BE-044", "BE-045", "BE-050", "BE-051"]);

    const tmp = mkdtempSync(join(tmpdir(), "scripe-check-gate-"));
    try {
      const repoDir = join(tmp, "src", "Modules", "CRM", "CRM.Infrastructure", "Repositories");
      mkdirSync(repoDir, { recursive: true });
      writeFileSync(
        join(repoDir, "BadRepo.cs"),
        `public class BadRepo { public void X() { using var _ = RlsElevationScope.BeginAmbient(RlsElevationReason.TestFixture, "bad"); } }`
      );
      const gateRes = runBackendArchSecurityGate(tmp);
      expect(gateRes.ok).toBe(false);
      expect(gateRes.criticalCount).toBeGreaterThanOrEqual(1);
      expect(gateRes.violations.some((v) => v.rule.startsWith("BE-045"))).toBe(true);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("stripCSharpComments preserves string URLs and line counts", () => {
    const src = [
      `var url = "https://example.com/a//b"; // trailing comment`,
      `/* multi`,
      `   line comment */`,
      `var ok = 1;`,
    ].join("\n");
    const stripped = stripCSharpComments(src);
    expect(stripped.split("\n")).toHaveLength(4);
    expect(stripped).toContain('"https://example.com/a//b"');
    expect(stripped).not.toContain("trailing comment");
    expect(stripped).not.toContain("line comment");
  });

  it("passes cleanly with 0 BE-044 / BE-045 violations on the live SCRIPE-Backend repository", () => {
    const monorepoRoot = resolve(__dirname, "..", "..", "..");
    const backendDir = join(monorepoRoot, "SCRIPE-Backend");
    if (existsSync(backendDir)) {
      const rlsViolations = scanBackendSecurityGates(backendDir).filter(
        (v) => v.rule.startsWith("BE-044") || v.rule.startsWith("BE-045")
      );
      expect(rlsViolations).toEqual([]);
    }
  });

  it("limits default PostgreSQL dev role grants to the canonical schemas (SCRIPE-848)", () => {
    const sql = generateDevRoleSetupSql("postgresql");
    const expectedSchemas = [
      "core", "identity", "entitlements", "compliance", "plugins", "marketplace",
      "analytics", "catalogpricing", "communication", "customfields", "datatransfer",
      "finance", "hrms", "integrations", "media", "organizationcore", "contacts",
      "sportscore", "academy", "venue", "workmanagement", "crm", "hangfire",
    ];
    expect(sql).toContain("FOREACH s IN ARRAY ARRAY['" + expectedSchemas.join("', '") + "']");
    expect(sql).toContain(
      "EXECUTE pg_catalog.format('GRANT CONNECT, CREATE ON DATABASE %I TO %I', pg_catalog.current_database(), 'scripe_migrator');"
    );
    expect(sql).toContain(
      "EXECUTE pg_catalog.format('GRANT CONNECT ON DATABASE %I TO %I', pg_catalog.current_database(), 'scripe_app');"
    );
    expect(sql).not.toContain('ON DATABASE "SCRIPE_DEV"');
    expect(sql).not.toContain("GRANT CONNECT, CREATE ON DATABASE %I TO %I', pg_catalog.current_database(), 'scripe_app'");

    const explicitSql = generateDevRoleSetupSql("postgresql", {
      database: "SCRIPE_DEV",
    });
    expect(explicitSql).toContain(
      'GRANT CONNECT, CREATE ON DATABASE "SCRIPE_DEV" TO "scripe_migrator";'
    );
    expect(explicitSql).toContain(
      'GRANT CONNECT ON DATABASE "SCRIPE_DEV" TO "scripe_app";'
    );
    expect(explicitSql).not.toContain(
      'GRANT CONNECT, CREATE ON DATABASE "SCRIPE_DEV" TO "scripe_app"'
    );
  });

  it("rejects overlapping appRole and migratorRole names case-insensitively in generateDevRoleSetupSql (SCRIPE-848)", () => {
    expect(() =>
      generateDevRoleSetupSql("postgresql", {
        appRole: "scripe_app",
        migratorRole: "SCRIPE_APP",
      })
    ).toThrow(/must be distinct/);

    expect(() =>
      generateDevRoleSetupSql("postgresql", {
        appRole: " scripe_shared ",
        migratorRole: "scripe_shared",
      })
    ).toThrow(/must be distinct/);
  });

  it("grants only discovered module schemas plus core and hangfire in discoverSchemasForDevRole (SCRIPE-848)", () => {
    const makeCfg = (modulesDir: string, coreDir: string) =>
      ({
        paths: {
          backend: { modulesDir, coreDir },
        },
      }) as unknown as ResolvedConfig;

    const createEfModule = (modulesDir: string, name: string) => {
      mkdirSync(join(modulesDir, name, `${name}.Infrastructure`, "Migrations"), {
        recursive: true,
      });
    };

    const tmp = mkdtempSync(join(tmpdir(), "scripe-rls-schemas-"));
    try {
      const postModules = join(tmp, "post", "src", "Modules");
      createEfModule(postModules, "Contacts");
      const postSchemas = discoverSchemasForDevRole(
        makeCfg(postModules, join(tmp, "post", "src", "Core"))
      );
      expect(postSchemas).toEqual(["core", "hangfire", "contacts"]);

      const otherModules = join(tmp, "other", "src", "Modules");
      createEfModule(otherModules, "Venue");
      const otherSchemas = discoverSchemasForDevRole(
        makeCfg(otherModules, join(tmp, "other", "src", "Core"))
      );
      expect(otherSchemas).toEqual(["core", "hangfire", "venue"]);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
