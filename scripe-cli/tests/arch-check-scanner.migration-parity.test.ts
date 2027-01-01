import { describe, it, expect } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  BE043_LINEAGE_BASELINES,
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
  opts: { dbContext?: string; withEntityBody?: boolean; withMigrationAttr?: boolean; migrationId?: string } = {}
): void {
  const dir = join(infraDir, "Migrations", provider);
  mkdirSync(dir, { recursive: true });
  const ctx = opts.dbContext ?? `${provider}${moduleName}DbContext`;
  const entityBody =
    opts.withEntityBody !== false
      ? `            modelBuilder.Entity("${moduleName}.Domain.Entities.Sample", b => { b.ToTable("Samples"); });`
      : `            modelBuilder.HasDefaultSchema("${moduleName.toLowerCase()}");`;
  const migrationAttr = opts.withMigrationAttr !== false ? `    [Migration("${opts.migrationId ?? fileName}")]\n` : "";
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

  describe("BE043_LINEAGE_BASELINES (ADR-P03-02 / D-ORA-COUNT)", () => {
    function cleanContacts(modulesDir: string): string {
      const infra = join(modulesDir, "Contacts", "Contacts.Infrastructure");
      createProviderDesigner(infra, "SqlServer", "Contacts", "20261227142517_Init");
      createProviderDesigner(infra, "PostgreSql", "Contacts", "20261227135828_Init");
      createProviderDesigner(infra, "Oracle", "Contacts", "20261227143018_Init");
      return infra;
    }

    it("checks raw parity after the three approved SCRIPE-860 Contacts Init migrations", () => {
      withTempBackend(modulesDir => {
        const infra = cleanContacts(modulesDir);
        expect(scanBackendMigrationAndConfigParity(infra, "Contacts")).toEqual([]);
        createProviderDesigner(infra, "Oracle", "Contacts", "20270101120000_FollowUp");
        const drift = scanBackendMigrationAndConfigParity(infra, "Contacts");
        expect(drift).toHaveLength(1);
        expect(drift[0].message).toContain("Cross-provider migration count mismatch in Contacts (SqlServer:1, PostgreSql:1, Oracle:2)");
        for (const provider of ["SqlServer", "PostgreSql"]) {
          createProviderDesigner(infra, provider, "Contacts", "20270101120000_FollowUp");
        }
        expect(scanBackendMigrationAndConfigParity(infra, "Contacts")).toEqual([]);
      });
    });

    it.each(["missing migration", "missing designer", "wrong attribute", "previous migration", "wrong context", "empty model"])(
      "retains historical Contacts checks for an unverified Init (%s)",
      defect => {
        withTempBackend(modulesDir => {
          const infra = cleanContacts(modulesDir);
          const id = "20261227143018_Init";
          const file = join(infra, "Migrations", "Oracle", id);
          if (defect === "missing migration") rmSync(file + ".cs");
          if (defect === "missing designer") rmSync(file + ".Designer.cs");
          if (defect === "previous migration") createProviderDesigner(infra, "Oracle", "Contacts", "20261225000000_Earlier");
          if (defect === "wrong attribute") createProviderDesigner(infra, "Oracle", "Contacts", id, { migrationId: "20261227143019_Init" });
          if (defect === "wrong context") createProviderDesigner(infra, "Oracle", "Contacts", id, { dbContext: "OracleOtherDbContext" });
          if (defect === "empty model") createProviderDesigner(infra, "Oracle", "Contacts", id, { withEntityBody: false });
          expect(scanBackendMigrationAndConfigParity(infra, "Contacts").some(v => v.message.includes("ADR-P03-02 lineage baseline"))).toBe(true);
        });
      },
    );

    function seedProviderMigrations(
      infraDir: string,
      moduleName: string,
      counts: { SqlServer: number; PostgreSql: number; Oracle: number }
    ): void {
      for (const provider of ["SqlServer", "PostgreSql", "Oracle"] as const) {
        for (let i = 1; i <= counts[provider]; i++) {
          const ts = `2026122500000${i}`;
          createProviderDesigner(infraDir, provider, moduleName, `${ts}_Migration${i}`);
        }
      }
    }

    it("pins Contacts to the approved ADR-P03-02 lineage offsets (SqlServer:5, PostgreSql:5, Oracle:0)", () => {
      expect(BE043_LINEAGE_BASELINES).toEqual({
        Contacts: { SqlServer: 5, PostgreSql: 5, Oracle: 0, adr: "ADR-P03-02" },
      });
    });

    it("GREEN: accepts Contacts at baseline+1 (SqlServer:6, PostgreSql:6, Oracle:1) and future lockstep (7, 7, 2)", () => {
      withTempBackend((modulesDir) => {
        const infraInitial = join(modulesDir, "Contacts", "Contacts.Infrastructure");
        seedProviderMigrations(infraInitial, "Contacts", { SqlServer: 6, PostgreSql: 6, Oracle: 1 });
        expect(scanBackendMigrationAndConfigParity(infraInitial, "Contacts")).toEqual([]);
      });

      withTempBackend((modulesDir) => {
        const infraNext = join(modulesDir, "Contacts", "Contacts.Infrastructure");
        seedProviderMigrations(infraNext, "Contacts", { SqlServer: 7, PostgreSql: 7, Oracle: 2 });
        expect(scanBackendMigrationAndConfigParity(infraNext, "Contacts")).toEqual([]);
      });
    });

    it("RED: enforces 1:1:1 parity on future Contacts migrations (SqlServer:7, PostgreSql:6, Oracle:2)", () => {
      withTempBackend((modulesDir) => {
        const infraDir = join(modulesDir, "Contacts", "Contacts.Infrastructure");
        seedProviderMigrations(infraDir, "Contacts", { SqlServer: 7, PostgreSql: 6, Oracle: 2 });

        const violations = scanBackendMigrationAndConfigParity(infraDir, "Contacts");
        expect(violations).toHaveLength(1);
        expect(violations[0].severity).toBe("critical");
        expect(violations[0].message).toContain("Cross-provider migration count mismatch in Contacts");
        expect(violations[0].message).toContain("SqlServer:7, PostgreSql:6, Oracle:2");
        expect(violations[0].message).toContain("effective post-ADR-P03-02 delta: SqlServer:2, PostgreSql:1, Oracle:2");
      });
    });

    it("RED: rejects Contacts counts at or below the ADR-P03-02 lineage baseline (5/5/1 and 6/6/0)", () => {
      withTempBackend((modulesDir) => {
        const infraLow = join(modulesDir, "Contacts", "Contacts.Infrastructure");
        seedProviderMigrations(infraLow, "Contacts", { SqlServer: 5, PostgreSql: 5, Oracle: 1 });
        const violations = scanBackendMigrationAndConfigParity(infraLow, "Contacts");
        expect(violations).toHaveLength(1);
        expect(violations[0].severity).toBe("critical");
        expect(violations[0].message).toContain("regressed at or below ADR-P03-02 lineage baseline");
      });

      withTempBackend((modulesDir) => {
        const infraZeroOracle = join(modulesDir, "Contacts", "Contacts.Infrastructure");
        seedProviderMigrations(infraZeroOracle, "Contacts", { SqlServer: 6, PostgreSql: 6, Oracle: 0 });
        const dir = join(infraZeroOracle, "Migrations", "Oracle");
        mkdirSync(dir, { recursive: true });
        const violations = scanBackendMigrationAndConfigParity(infraZeroOracle, "Contacts");
        expect(violations).toHaveLength(1);
        expect(violations[0].severity).toBe("critical");
        expect(violations[0].message).toContain("regressed at or below ADR-P03-02 lineage baseline");
      });
    });

    it("RED: still fails Contacts on missing Oracle folder, bad [DbContext], empty BuildTargetModel, and raw module mismatch", () => {
      withTempBackend((modulesDir) => {
        const infraNoOracle = join(modulesDir, "Contacts", "Contacts.Infrastructure");
        for (const provider of ["SqlServer", "PostgreSql"] as const) {
          for (let i = 1; i <= 6; i++) {
            createProviderDesigner(infraNoOracle, provider, "Contacts", `2026122500000${i}_Migration${i}`);
          }
        }
        const missing = scanBackendMigrationAndConfigParity(infraNoOracle, "Contacts");
        expect(missing.some((v) => v.message.includes("missing provider migration folder(s): Oracle"))).toBe(true);
      });

      withTempBackend((modulesDir) => {
        const infraBadDesigner = join(modulesDir, "Contacts", "Contacts.Infrastructure");
        seedProviderMigrations(infraBadDesigner, "Contacts", { SqlServer: 6, PostgreSql: 6, Oracle: 0 });
        createProviderDesigner(infraBadDesigner, "Oracle", "Contacts", "20261225000001_InitialContacts", {
          dbContext: "OracleUnrelatedDbContext",
          withEntityBody: false,
        });
        const bad = scanBackendMigrationAndConfigParity(infraBadDesigner, "Contacts");
        expect(bad.some((v) => v.message.includes("OracleContactsDbContext"))).toBe(true);
        expect(bad.some((v) => v.message.includes("empty or stubbed BuildTargetModel"))).toBe(true);
      });

      withTempBackend((modulesDir) => {
        const otherInfra = join(modulesDir, "Orders", "Orders.Infrastructure");
        seedProviderMigrations(otherInfra, "Orders", { SqlServer: 6, PostgreSql: 6, Oracle: 1 });
        const other = scanBackendMigrationAndConfigParity(otherInfra, "Orders");
        expect(other).toHaveLength(1);
        expect(other[0].message).toContain("Cross-provider migration count mismatch in Orders");
        expect(other[0].message).not.toContain("ADR-P03-02");
      });
    });

    it("RED: does not treat Object.prototype keys or wrong casing as a baseline exemption", () => {
      withTempBackend((modulesDir) => {
        const lowerInfra = join(modulesDir, "contacts", "contacts.Infrastructure");
        seedProviderMigrations(lowerInfra, "contacts", { SqlServer: 6, PostgreSql: 6, Oracle: 1 });
        const lower = scanBackendMigrationAndConfigParity(lowerInfra, "contacts");
        expect(lower).toHaveLength(1);
        expect(lower[0].message).not.toContain("ADR-P03-02");
      });

      for (const protoKey of ["constructor", "toString"] as const) {
        withTempBackend((modulesDir) => {
          const protoInfra = join(modulesDir, protoKey, `${protoKey}.Infrastructure`);
          seedProviderMigrations(protoInfra, protoKey, { SqlServer: 6, PostgreSql: 6, Oracle: 1 });
          const protoViolations = scanBackendMigrationAndConfigParity(protoInfra, protoKey);
          expect(protoViolations).toHaveLength(1);
          expect(protoViolations[0].message).toContain(
            `Cross-provider migration count mismatch in ${protoKey}`
          );
          expect(protoViolations[0].message).not.toContain("ADR-P03-02");
        });
      }
    });
  });
});
