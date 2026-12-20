import { describe, it, expect } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  scanBackendMigrationAndConfigParity,
  scanBackendModule,
} from "../src/commands/arch-check-scanner.js";

function withTempBackend(run: (modulesDir: string, rootDir: string) => void): void {
  const root = mkdtempSync(join(tmpdir(), "scripe-be043-"));
  const modulesDir = join(root, "src", "Modules");
  mkdirSync(modulesDir, { recursive: true });
  try {
    run(modulesDir, root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function createProviderDesigner(
  infraDir: string,
  provider: string,
  moduleName: string,
  fileName: string,
  opts: { dbContext?: string; withEntityBody?: boolean; withMigrationAttr?: boolean } = {}
): void {
  const dir = join(infraDir, "Migrations", provider);
  mkdirSync(dir, { recursive: true });
  const ctx = opts.dbContext ?? `${provider}${moduleName}DbContext`;
  const entityBody =
    opts.withEntityBody !== false
      ? `            modelBuilder.Entity("${moduleName}.Domain.Entities.Sample", b => { b.ToTable("Samples"); });`
      : `            modelBuilder.HasDefaultSchema("${moduleName.toLowerCase()}");`;
  const migrationAttr = opts.withMigrationAttr !== false ? `    [Migration("${fileName}")]\n` : "";
  writeFileSync(
    join(dir, `${fileName}.cs`),
    `public partial class ${fileName.replace(/^\d+_/, "")} : Migration { protected override void Up(MigrationBuilder migrationBuilder) {} }\n`,
    "utf-8"
  );
  writeFileSync(
    join(dir, `${fileName}.Designer.cs`),
    `using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using ${moduleName}.Infrastructure.Persistence;

namespace ${moduleName}.Infrastructure.Migrations.${provider}
{
    [DbContext(typeof(${ctx}))]
${migrationAttr}    partial class ${fileName.replace(/^\d+_/, "")}
    {
        protected override void BuildTargetModel(ModelBuilder modelBuilder)
        {
${entityBody}
        }
    }
}
`,
    "utf-8"
  );
}

describe("arch-check-scanner: BE-043 Multi-DB Migration & Config Parity", () => {
  it("RED: flags .Designer.cs targeting base DbContext and empty BuildTargetModel", () => {
    withTempBackend((modulesDir) => {
      const infraDir = join(modulesDir, "Academy", "Academy.Infrastructure");
      createProviderDesigner(infraDir, "SqlServer", "Academy", "20261101_Initial");
      createProviderDesigner(infraDir, "Oracle", "Academy", "20261101_Initial");
      createProviderDesigner(infraDir, "PostgreSql", "Academy", "20261101_Initial", {
        dbContext: "AcademyDbContext",
        withEntityBody: false,
      });

      const violations = scanBackendMigrationAndConfigParity(infraDir, "Academy");
      const msgs = violations.map((v) => v.message);
      expect(violations.every((v) => v.rule.startsWith("BE-043") && v.severity === "critical")).toBe(true);
      expect(msgs.some((m) => m.includes("PostgreSqlAcademyDbContext"))).toBe(true);
      expect(msgs.some((m) => m.includes("empty or stubbed BuildTargetModel"))).toBe(true);
    });
  });

  it("RED: flags cross-provider migration count mismatch and missing provider directory", () => {
    withTempBackend((modulesDir) => {
      const infraDir = join(modulesDir, "Academy", "Academy.Infrastructure");
      createProviderDesigner(infraDir, "SqlServer", "Academy", "20261101_Initial");
      createProviderDesigner(infraDir, "Oracle", "Academy", "20261101_Initial");
      createProviderDesigner(infraDir, "PostgreSql", "Academy", "20261101_Initial");
      createProviderDesigner(infraDir, "PostgreSql", "Academy", "20261102_Extra");

      const mismatch = scanBackendMigrationAndConfigParity(infraDir, "Academy");
      expect(mismatch.some((v) => v.message.includes("Cross-provider migration count mismatch"))).toBe(true);

      const partialInfra = join(modulesDir, "Billing", "Billing.Infrastructure");
      createProviderDesigner(partialInfra, "PostgreSql", "Billing", "20261101_Initial");
      const missing = scanBackendMigrationAndConfigParity(partialInfra, "Billing");
      expect(missing.some((v) => v.message.includes("missing provider migration folder(s): SqlServer, Oracle"))).toBe(true);
    });
  });

  it("RED: flags raw HasColumnType(\"jsonb\") and hardcoded schema in shared EF configurations", () => {
    withTempBackend((modulesDir) => {
      const infraDir = join(modulesDir, "Academy", "Academy.Infrastructure");
      const confDir = join(infraDir, "Persistence", "Configurations");
      mkdirSync(confDir, { recursive: true });
      writeFileSync(
        join(confDir, "AcademyTrialConfiguration.cs"),
        `using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
public sealed class AcademyTrialConfiguration : IEntityTypeConfiguration<AcademyTrial>
{
    public void Configure(EntityTypeBuilder<AcademyTrial> builder)
    {
        builder.ToTable("Trials", "academy");
        builder.ToTable("TrialNotes", schema: "academy");
        builder.Property(e => e.RubricBreakdownJson).HasColumnType("jsonb");
    }
}
`,
        "utf-8"
      );

      const violations = scanBackendMigrationAndConfigParity(infraDir, "Academy");
      expect(violations.length).toBe(3);
      expect(violations.some((v) => v.message.includes('HasColumnType("jsonb")'))).toBe(true);
      expect(violations.some((v) => v.message.includes("hardcodes table schema 'academy'") && v.message.includes("AcademyTrialConfiguration"))).toBe(true);
      expect(violations.filter((v) => v.message.includes("hardcodes table schema 'academy'")).length).toBe(2);
    });
  });

  it("RED: flags .Designer.cs missing [Migration(\"...\")] attribute and supports Core.Infrastructure BE-043 scan", () => {
    withTempBackend((_modulesDir, rootDir) => {
      const coreInfra = join(rootDir, "src", "Core", "Core.Infrastructure");
      createProviderDesigner(coreInfra, "SqlServer", "Core", "20261101_Initial");
      createProviderDesigner(coreInfra, "Oracle", "Core", "20261101_Initial");
      createProviderDesigner(coreInfra, "PostgreSql", "Core", "20261101_Initial", {
        withMigrationAttr: false,
      });

      const violations = scanBackendMigrationAndConfigParity(coreInfra, "Core");
      expect(violations.length).toBe(1);
      expect(violations[0].rule).toContain("BE-043");
      expect(violations[0].severity).toBe("critical");
      expect(violations[0].message).toContain('missing [Migration("<id>")]');
    });
  });

  it("GREEN: passes on compliant 3-provider migrations, provider-guarded overrides, and ToTable check constraints", () => {
    withTempBackend((modulesDir, rootDir) => {
      const modDir = join(modulesDir, "Venue");
      const infraDir = join(modDir, "Venue.Infrastructure");
      mkdirSync(join(modDir, "Venue.Domain", "Entities"), { recursive: true });
      mkdirSync(join(modDir, "Venue.Application", "Commands"), { recursive: true });
      mkdirSync(join(modDir, "Venue.Application", "DTOs"), { recursive: true });
      createProviderDesigner(infraDir, "SqlServer", "Venue", "20261101_Initial");
      createProviderDesigner(infraDir, "Oracle", "Venue", "20261101_Initial");
      createProviderDesigner(infraDir, "PostgreSql", "Venue", "20261101_Initial");

      const confDir = join(infraDir, "Persistence", "Configurations");
      mkdirSync(confDir, { recursive: true });
      writeFileSync(
        join(confDir, "CourtConfiguration.cs"),
        `using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
public sealed class CourtConfiguration : IEntityTypeConfiguration<Court>
{
    private readonly bool _isNpgsql;
    public void Configure(EntityTypeBuilder<Court> builder)
    {
        builder.ToTable("Courts", t =>
        {
            t.HasCheckConstraint("CK_Courts_Rate", "hourly_rate >= 0");
        });
        if (_isNpgsql)
        {
            builder.Property(e => e.MetadataJson).HasColumnType("jsonb");
        }
    }
}
`,
        "utf-8"
      );

      const violations = scanBackendModule(modulesDir, "Venue", "standard", rootDir);
      const be043 = violations.filter((v) => v.rule.startsWith("BE-043"));
      expect(be043).toEqual([]);
    });
  });

  it("RED/GREEN: catches multiline ToTable, post-brace unguarded calls, expanded column types, and ModelSnapshot drift while allowing >4-line guarded blocks", () => {
    withTempBackend((modulesDir) => {
      const infraDir = join(modulesDir, "Billing", "Billing.Infrastructure");
      const pgDir = join(infraDir, "Migrations", "PostgreSql");
      const msDir = join(infraDir, "Migrations", "SqlServer");
      const orDir = join(infraDir, "Migrations", "Oracle");
      createProviderDesigner(infraDir, "SqlServer", "Billing", "20261101_Initial");
      createProviderDesigner(infraDir, "Oracle", "Billing", "20261101_Initial");
      createProviderDesigner(infraDir, "PostgreSql", "Billing", "20261101_Initial");
      writeFileSync(
        join(pgDir, "PostgreSqlBillingDbContextModelSnapshot.cs"),
        `[DbContext(typeof(BillingDbContext))]\npartial class PostgreSqlBillingDbContextModelSnapshot : ModelSnapshot { protected override void BuildModel(ModelBuilder modelBuilder) {} private void UnusedHelper(ModelBuilder modelBuilder) { modelBuilder.Entity("Billing.Invoice", b => {}); } }\n`,
        "utf-8"
      );
      writeFileSync(
        join(msDir, "SqlServerBillingDbContextModelSnapshot.cs"),
        `[DbContext(typeof(SqlServerBillingDbContext))]\npartial class SqlServerBillingDbContextModelSnapshot : ModelSnapshot { protected override void BuildModel(ModelBuilder modelBuilder) { ConfigureEntities(modelBuilder); } private void ConfigureEntities(ModelBuilder modelBuilder) { modelBuilder.Entity("Billing.Invoice", b => {}); } }\n`,
        "utf-8"
      );
      writeFileSync(
        join(orDir, "OracleBillingDbContextModelSnapshot.cs"),
        `[DbContext(typeof(OracleBillingDbContext))]\npartial class OracleBillingDbContextModelSnapshot : ModelSnapshot { protected override void BuildModel(ModelBuilder modelBuilder) { modelBuilder.Entity("Billing.Invoice", b => {}); } }\n`,
        "utf-8"
      );

      const confDir = join(infraDir, "Persistence", "Configurations");
      mkdirSync(confDir, { recursive: true });
      writeFileSync(
        join(confDir, "InvoiceConfiguration.cs"),
        `public sealed class InvoiceConfiguration : IEntityTypeConfiguration<Invoice>
{
    private readonly bool _isNpgsql;
    private readonly bool _isOracle;
    public void Configure(EntityTypeBuilder<Invoice> builder)
    {
        if (_isNpgsql)
        {
            var a = 1;
            var b = 2;
            var c = 3;
            var d = 4;
            var e = 5;
            builder.ToTable("GuardedLong", schema: "billing");
            builder.Property(x => x.Payload).HasColumnType("jsonb");
        }
        if (Database.ProviderName == "Npgsql)")
        {
            builder.Property(x => x.ParenLiteral).HasColumnType("jsonb");
        }
        builder.Property(x => x.CreatedAt).HasColumnType("timestamptz");
        builder.ToTable(
            "Invoices",
            schema: "billing"
        );
        if (_isOracle)
        {
            ConfigureOracleClobs(builder);
        }
        ConfigureOracleUnchecked(builder);
        ApplyEarlyReturnGuard(builder);
    }
    private void ConfigureOracleClobs(EntityTypeBuilder<Invoice> builder)
    {
        builder.Property(x => x.Notes).HasColumnType("nclob");
    }
    private void ConfigureOracleUnchecked(EntityTypeBuilder<Invoice> builder)
    {
        builder.Property(x => x.UncheckedBlob).HasColumnType("clob");
    }
    private void ApplyEarlyReturnGuard(EntityTypeBuilder<Invoice> builder)
    {
        if (!_isNpgsql) return;
        builder.Property(x => x.UpdatedAt).HasColumnType("timestamptz");
    }
}
`,
        "utf-8"
      );

      const violations = scanBackendMigrationAndConfigParity(infraDir, "Billing");
      const msgs = violations.map((v) => v.message);
      expect(msgs.some((m) => m.includes("PostgreSqlBillingDbContextModelSnapshot.cs") && m.includes("does not target"))).toBe(true);
      expect(msgs.some((m) => m.includes("PostgreSqlBillingDbContextModelSnapshot.cs") && m.includes("empty or stubbed BuildModel"))).toBe(true);
      expect(msgs.some((m) => m.includes("timestamptz"))).toBe(true);
      expect(msgs.some((m) => m.includes("hardcodes table schema 'billing'"))).toBe(true);
      expect(msgs.some((m) => m.includes("clob"))).toBe(true);
      expect(msgs.some((m) => m.includes("GuardedLong"))).toBe(false);
      expect(msgs.some((m) => m.includes("nclob"))).toBe(false);
      expect(msgs.filter((m) => m.includes("timestamptz"))).toHaveLength(1);
      expect(msgs.some((m) => m.includes("jsonb"))).toBe(false);
      // 1 wrong DbContext + 1 empty BuildModel (uncalled UnusedHelper ignored) + 1 unguarded timestamptz
      // + 1 multiline ToTable schema + 1 unconditionally called ConfigureOracleUnchecked clob = 5 violations
      expect(violations).toHaveLength(5);
    });
  });
});
