import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  scanBackendModule,
  discoverAllEntityOwnership,
} from "../src/commands/arch-check-scanner.js";

describe("arch-check-scanner: BE-034 Cross-Module Persistence Decoupling", () => {
  let tempRoot: string;
  let backendRoot: string;
  let modulesDir: string;

  beforeEach(() => {
    tempRoot = mkdtempSync(join(tmpdir(), "scripe-arch-be034-"));
    backendRoot = join(tempRoot, "backend");
    modulesDir = join(backendRoot, "src", "Modules");

    // Setup Venue module
    const venueEntities = join(modulesDir, "Venue", "Venue.Domain", "Entities");
    const venueApp = join(modulesDir, "Venue", "Venue.Application");
    const venueInfra = join(modulesDir, "Venue", "Venue.Infrastructure");
    mkdirSync(venueEntities, { recursive: true });
    mkdirSync(venueApp, { recursive: true });
    mkdirSync(venueInfra, { recursive: true });

    // Setup Academy module
    const academyEntities = join(modulesDir, "Academy", "Academy.Domain", "Entities");
    const academyApp = join(modulesDir, "Academy", "Academy.Application");
    const academyInfra = join(modulesDir, "Academy", "Academy.Infrastructure");
    mkdirSync(academyEntities, { recursive: true });
    mkdirSync(academyApp, { recursive: true });
    mkdirSync(academyInfra, { recursive: true });

    // Base valid entities
    writeFileSync(
      join(academyEntities, "Athlete.cs"),
      `namespace Academy.Domain.Entities;
public class Athlete : AuditableEntity {
    public string Name { get; set; } = string.Empty;
}
`,
      "utf-8"
    );

    writeFileSync(
      join(venueEntities, "Court.cs"),
      `namespace Venue.Domain.Entities;
public class Court : AuditableEntity {
    public string Name { get; set; } = string.Empty;
}
`,
      "utf-8"
    );
  });

  afterEach(() => {
    try {
      rmSync(tempRoot, { recursive: true, force: true });
    } catch {
      // Best-effort cleanup
    }
  });

  it("correctly discovers entity ownership across modules", () => {
    const ownership = discoverAllEntityOwnership(backendRoot);
    expect(ownership.get("Athlete")).toBe("Academy");
    expect(ownership.get("Court")).toBe("Venue");
  });

  it("permits local entity navigation within the same module when marked virtual", () => {
    const venueEntities = join(modulesDir, "Venue", "Venue.Domain", "Entities");
    writeFileSync(
      join(venueEntities, "Booking.cs"),
      `namespace Venue.Domain.Entities;
public class Booking : AuditableEntity {
    public virtual Court Court { get; set; } = null!;
}
`,
      "utf-8"
    );

    const violations = scanBackendModule(modulesDir, "Venue", "standard", tempRoot);
    const be034 = violations.filter((v) => v.rule.startsWith("BE-034"));
    expect(be034).toHaveLength(0);
  });

  it("flags cross-module navigation property as critical BE-034 violation", () => {
    const venueEntities = join(modulesDir, "Venue", "Venue.Domain", "Entities");
    writeFileSync(
      join(venueEntities, "Booking.cs"),
      `namespace Venue.Domain.Entities;
public class Booking : AuditableEntity {
    public virtual Athlete Athlete { get; set; } = null!;
}
`,
      "utf-8"
    );

    const violations = scanBackendModule(modulesDir, "Venue", "standard", tempRoot);
    const be034 = violations.filter((v) => v.rule.startsWith("BE-034"));
    expect(be034.length).toBeGreaterThanOrEqual(1);
    expect(be034[0].severity).toBe("critical");
    expect(be034[0].message).toContain("references entity 'Athlete' from module 'Academy'");
    expect(be034[0].expected).toBe("public Guid AthleteId { get; set; }");
  });

  it("flags cross-module navigation using init and private set accessors", () => {
    const venueEntities = join(modulesDir, "Venue", "Venue.Domain", "Entities");
    writeFileSync(
      join(venueEntities, "BookingWithInit.cs"),
      `namespace Venue.Domain.Entities;
public class BookingWithInit : AuditableEntity {
    public virtual Athlete Athlete { get; init; } = null!;
    public virtual Athlete OtherAthlete { get; private set; } = null!;
}
`,
      "utf-8"
    );

    const violations = scanBackendModule(modulesDir, "Venue", "standard", tempRoot);
    const be034 = violations.filter((v) => v.rule.startsWith("BE-034"));
    expect(be034.length).toBe(2);
    expect(be034[0].severity).toBe("critical");
    expect(be034[1].severity).toBe("critical");
  });

  it("flags cross-module collection navigation properties (ICollection, List, ISet, HashSet)", () => {
    const venueEntities = join(modulesDir, "Venue", "Venue.Domain", "Entities");
    writeFileSync(
      join(venueEntities, "BookingWithCollections.cs"),
      `namespace Venue.Domain.Entities;
public class BookingWithCollections : AuditableEntity {
    public virtual ICollection<Athlete> Roster { get; set; } = new List<Athlete>();
    public virtual List<Athlete> AlternateRoster { get; set; } = new();
    public virtual ISet<Athlete> Trainees { get; init; } = new HashSet<Athlete>();
    public virtual HashSet<Athlete> ReservedAthletes { get; private set; } = new();
}
`,
      "utf-8"
    );

    const violations = scanBackendModule(modulesDir, "Venue", "standard", tempRoot);
    const be034 = violations.filter((v) => v.rule.startsWith("BE-034"));
    expect(be034.length).toBe(4);
    for (const v of be034) {
      expect(v.severity).toBe("critical");
      expect(v.message).toContain("references entity 'Athlete' from module 'Academy'");
    }
  });

  it("flags cross-module [ForeignKey] attribute referencing another module entity", () => {
    const venueEntities = join(modulesDir, "Venue", "Venue.Domain", "Entities");
    writeFileSync(
      join(venueEntities, "BookingWithFkAttr.cs"),
      `namespace Venue.Domain.Entities;
public class BookingWithFkAttr : AuditableEntity {
    [ForeignKey("Athlete")]
    public Guid AthleteId { get; set; }

    [ForeignKey(nameof(Athlete))]
    public Guid SecondaryAthleteId { get; set; }
}
`,
      "utf-8"
    );

    const violations = scanBackendModule(modulesDir, "Venue", "standard", tempRoot);
    const be034 = violations.filter((v) => v.rule.startsWith("BE-034"));
    expect(be034.length).toBe(2);
    expect(be034[0].message).toContain("[ForeignKey] attribute references entity 'Athlete'");
    expect(be034[1].message).toContain("[ForeignKey] attribute references entity 'Athlete'");
  });

  it("flags cross-module Fluent API relationships in EntityConfigurations", () => {
    const venueConfigs = join(modulesDir, "Venue", "Venue.Infrastructure", "Persistence", "EntityConfigurations");
    mkdirSync(venueConfigs, { recursive: true });

    writeFileSync(
      join(venueConfigs, "BookingConfiguration.cs"),
      `using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using Venue.Domain.Entities;

namespace Venue.Infrastructure.Persistence.EntityConfigurations;

public class BookingConfiguration : IEntityTypeConfiguration<Booking>
{
    public void Configure(EntityTypeBuilder<Booking> builder)
    {
        builder.HasKey(e => e.Id);

        // Same-module relationship is allowed
        builder.HasOne<Court>()
            .WithMany()
            .HasForeignKey(e => e.CourtId);

        // Cross-module relationship is forbidden!
        builder.HasOne<Athlete>()
            .WithMany()
            .HasForeignKey(e => e.AthleteId);
    }
}
`,
      "utf-8"
    );

    const violations = scanBackendModule(modulesDir, "Venue", "standard", tempRoot);
    const be034 = violations.filter((v) => v.rule.startsWith("BE-034"));
    expect(be034.length).toBe(1);
    expect(be034[0].severity).toBe("critical");
    expect(be034[0].message).toContain("EF Configuration in BookingConfiguration.cs configures physical relationship with entity 'Athlete' from module 'Academy'");
  });

  it("flags multi-line, expression-bodied, and namespace-qualified cross-module navigation properties", () => {
    const venueEntities = join(modulesDir, "Venue", "Venue.Domain", "Entities");
    writeFileSync(
      join(venueEntities, "MultiLineBooking.cs"),
      `namespace Venue.Domain.Entities;
public class MultiLineBooking : AuditableEntity {
    public virtual
        Athlete?
        PrimaryAthlete
    {
        get;
        private set;
    }

    public virtual Academy.Domain.Entities.Athlete? QualifiedAthlete { get; set; }

    public virtual Athlete? ComputedAthlete => PrimaryAthlete;
}
`,
      "utf-8"
    );

    const violations = scanBackendModule(modulesDir, "Venue", "standard", tempRoot);
    const be034 = violations.filter((v) => v.rule.startsWith("BE-034"));
    expect(be034.length).toBe(3);
  });

  it("flags [ForeignKey] attributes referencing logical FK property names (e.g. AthleteId)", () => {
    const venueEntities = join(modulesDir, "Venue", "Venue.Domain", "Entities");
    writeFileSync(
      join(venueEntities, "FkByIdBooking.cs"),
      `namespace Venue.Domain.Entities;
public class FkByIdBooking : AuditableEntity {
    [ForeignKey("AthleteId")]
    public Guid AthleteId { get; set; }

    [ForeignKey(
        nameof(AthleteId)
    )]
    public Guid BackupAthleteId { get; set; }
}
`,
      "utf-8"
    );

    const violations = scanBackendModule(modulesDir, "Venue", "standard", tempRoot);
    const be034 = violations.filter((v) => v.rule.startsWith("BE-034"));
    expect(be034.length).toBe(2);
    expect(be034[0].message).toContain("references entity 'Athlete' from module 'Academy'");
    expect(be034[1].message).toContain("references entity 'Athlete' from module 'Academy'");
  });

  it("flags lambda-based EF Core Fluent API relationships (.HasOne(b => b.Athlete) and .HasMany(b => b.Athletes))", () => {
    const venueConfigs = join(modulesDir, "Venue", "Venue.Infrastructure", "Persistence", "EntityConfigurations");
    mkdirSync(venueConfigs, { recursive: true });

    writeFileSync(
      join(venueConfigs, "LambdaBookingConfiguration.cs"),
      `using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using Venue.Domain.Entities;

namespace Venue.Infrastructure.Persistence.EntityConfigurations;

public class LambdaBookingConfiguration : IEntityTypeConfiguration<Booking>
{
    public void Configure(EntityTypeBuilder<Booking> builder)
    {
        builder.HasOne(b => b.Court)
            .WithMany();

        builder.HasOne(b => b.Athlete)
            .WithMany()
            .HasForeignKey(b => b.AthleteId);

        builder.HasMany(b => b.Athletes)
            .WithOne();
    }
}
`,
      "utf-8"
    );

    const violations = scanBackendModule(modulesDir, "Venue", "standard", tempRoot);
    const be034 = violations.filter((v) => v.rule.startsWith("BE-034"));
    expect(be034.length).toBe(2);
    expect(be034[0].message).toContain("via Fluent API lambda 'Athlete'");
    expect(be034[1].message).toContain("via Fluent API lambda 'Athletes'");
  });

  it("flags cross-module DbSet<T>, .Set<T>(), and cross-module DbContext injection", () => {
    const venuePersistence = join(modulesDir, "Venue", "Venue.Infrastructure", "Persistence");
    mkdirSync(venuePersistence, { recursive: true });

    writeFileSync(
      join(venuePersistence, "VenueDbContext.cs"),
      `using Microsoft.EntityFrameworkCore;
namespace Venue.Infrastructure.Persistence;

public class VenueDbContext : DbContext
{
    public DbSet<Court> Courts => Set<Court>();
    public DbSet<Athlete> Athletes => Set<Athlete>();
    private readonly AcademyDbContext _academyDb;
}
`,
      "utf-8"
    );

    const violations = scanBackendModule(modulesDir, "Venue", "standard", tempRoot);
    const be034 = violations.filter((v) => v.rule.startsWith("BE-034"));
    expect(be034.length).toBeGreaterThanOrEqual(2);
    expect(be034.some((v) => v.message.includes("DbSet/Set for entity 'Athlete'"))).toBe(true);
    expect(be034.some((v) => v.message.includes("AcademyDbContext"))).toBe(true);
  });

  it("ignores commented-out navigation properties, preserves logical Guid IDs, and allows Core entities", () => {
    const coreEntities = join(backendRoot, "src", "Core", "Core.Domain", "Entities");
    mkdirSync(coreEntities, { recursive: true });
    writeFileSync(
      join(coreEntities, "TenantSetting.cs"),
      `namespace Core.Domain.Entities;
public class TenantSetting : AuditableEntity {
    public string Key { get; set; } = string.Empty;
}
`,
      "utf-8"
    );

    const venueEntities = join(modulesDir, "Venue", "Venue.Domain", "Entities");
    writeFileSync(
      join(venueEntities, "CleanBooking.cs"),
      `namespace Venue.Domain.Entities;
public class CleanBooking : AuditableEntity {
    // Logical foreign key is the required pattern:
    public Guid AthleteId { get; set; }
    public Guid? OptionalAthleteId { get; set; }

    // public virtual Athlete Athlete { get; set; } = null!;
    /*
     * [ForeignKey("Athlete")]
     * public virtual ICollection<Athlete> Athletes { get; set; } = new List<Athlete>();
     */

    // Core entity reference is permitted when virtual:
    public virtual TenantSetting? Setting { get; set; }
}
`,
      "utf-8"
    );

    const violations = scanBackendModule(modulesDir, "Venue", "standard", tempRoot);
    const be034 = violations.filter((v) => v.rule.startsWith("BE-034"));
    expect(be034).toHaveLength(0);
  });

  it("flags C# using type aliases, generic wrapper properties, class base type wrappers, and nested Entities subdirectories", () => {
    // 1. Nested entity inside Academy.Domain/Entities/Rosters/RosterSlot.cs
    const nestedAcademyEntities = join(modulesDir, "Academy", "Academy.Domain", "Entities", "Rosters");
    mkdirSync(nestedAcademyEntities, { recursive: true });
    writeFileSync(
      join(nestedAcademyEntities, "RosterSlot.cs"),
      `namespace Academy.Domain.Entities.Rosters;
public class RosterSlot : AuditableEntity {
    public string SlotCode { get; set; } = string.Empty;
}
`,
      "utf-8"
    );

    const venueEntities = join(modulesDir, "Venue", "Venue.Domain", "Entities");
    writeFileSync(
      join(venueEntities, "AliasedAndWrappedBooking.cs"),
      `using ExternalAthlete = Academy.Domain.Entities.Athlete;
global using AliasedSlot = Academy.Domain.Entities.Rosters.RosterSlot;

namespace Venue.Domain.Entities;

public class AliasedAndWrappedBooking : EntityHolder<ExternalAthlete> {
    public virtual ExternalAthlete? LinkedAthlete { get; set; }
    public virtual Lazy<AliasedSlot>? DeferredSlot { get; set; }
}
`,
      "utf-8"
    );

    const venuePersistence = join(modulesDir, "Venue", "Venue.Infrastructure", "Persistence");
    mkdirSync(venuePersistence, { recursive: true });
    writeFileSync(
      join(venuePersistence, "AliasedVenueDbContext.cs"),
      `using Microsoft.EntityFrameworkCore;
using ExternalAthlete = Academy.Domain.Entities.Athlete;
using ExtAcademyDb = Academy.Infrastructure.Persistence.AcademyDbContext;

namespace Venue.Infrastructure.Persistence;

public class AliasedVenueDbContext : DbContext
{
    public DbSet<ExternalAthlete> Athletes => Set<ExternalAthlete>();
    private readonly ExtAcademyDb _extDb;
}
`,
      "utf-8"
    );

    const violations = scanBackendModule(modulesDir, "Venue", "standard", tempRoot);
    const be034 = violations.filter((v) => v.rule.startsWith("BE-034"));
    const be021 = violations.filter((v) => v.rule.startsWith("BE-021"));

    // BE-034 should flag: class inheritance wrapper (Athlete), LinkedAthlete (Athlete), DeferredSlot (RosterSlot), DbSet/Set (Athlete), and ExtAcademyDb (AcademyDbContext)
    expect(be034.some((v) => v.message.includes("inherits or wraps cross-module entity 'Athlete'"))).toBe(true);
    expect(be034.some((v) => v.message.includes("Navigation property 'LinkedAthlete'") && v.message.includes("Athlete"))).toBe(true);
    expect(be034.some((v) => v.message.includes("Navigation property 'DeferredSlot'") && v.message.includes("RosterSlot"))).toBe(true);
    expect(be034.some((v) => v.message.includes("DbSet/Set for entity 'Athlete'"))).toBe(true);
    expect(be034.some((v) => v.message.includes("AcademyDbContext"))).toBe(true);

    // BE-021 should also flag both `using ExternalAthlete = Academy...` and `global using AliasedSlot = Academy...`
    expect(be021.length).toBeGreaterThanOrEqual(3);
  });

  it("resolves cross-file global using type aliases from GlobalUsings.cs across the module", () => {
    const venueDomain = join(modulesDir, "Venue", "Venue.Domain");
    writeFileSync(
      join(venueDomain, "GlobalUsings.cs"),
      `global using GlobalExternalAthlete = Academy.Domain.Entities.Athlete;\n`,
      "utf-8"
    );

    const venueEntities = join(venueDomain, "Entities");
    writeFileSync(
      join(venueEntities, "CrossFileAliasBooking.cs"),
      `namespace Venue.Domain.Entities;
public class CrossFileAliasBooking : AuditableEntity {
    public virtual GlobalExternalAthlete? AthleteFromGlobalAlias { get; set; }
}
`,
      "utf-8"
    );

    const violations = scanBackendModule(modulesDir, "Venue", "standard", tempRoot);
    const be034 = violations.filter((v) => v.rule.startsWith("BE-034"));
    expect(be034.some((v) => v.message.includes("Navigation property 'AthleteFromGlobalAlias'") && v.message.includes("Athlete"))).toBe(true);
  });

  it("flags primary constructor parameters, backing fields, and modelBuilder.Entity<T>() cross-module persistence leaks", () => {
    const venueEntities = join(modulesDir, "Venue", "Venue.Domain", "Entities");
    writeFileSync(
      join(venueEntities, "PrimaryCtorAndBackingFieldBooking.cs"),
      `namespace Venue.Domain.Entities;
public class PrimaryCtorAndBackingFieldBooking(Athlete PrimaryAthlete) : AuditableEntity {
    private readonly List<Athlete> _athletes = new();
    private Athlete? _cachedAthlete;
}
`,
      "utf-8"
    );

    const venuePersistence = join(modulesDir, "Venue", "Venue.Infrastructure", "Persistence");
    mkdirSync(venuePersistence, { recursive: true });
    writeFileSync(
      join(venuePersistence, "ModelBuilderVenueDbContext.cs"),
      `using Microsoft.EntityFrameworkCore;
namespace Venue.Infrastructure.Persistence;
public class ModelBuilderVenueDbContext : DbContext {
    protected override void OnModelCreating(ModelBuilder modelBuilder) {
        modelBuilder.Entity<Athlete>().ToTable("athletes");
    }
}
`,
      "utf-8"
    );

    const violations = scanBackendModule(modulesDir, "Venue", "standard", tempRoot);
    const be034 = violations.filter((v) => v.rule.startsWith("BE-034"));
    expect(be034.some((v) => v.message.includes("Entity primary constructor") && v.message.includes("Athlete"))).toBe(true);
    expect(be034.some((v) => v.message.includes("Backing field '_athletes'") && v.message.includes("Athlete"))).toBe(true);
    expect(be034.some((v) => v.message.includes("Backing field '_cachedAthlete'") && v.message.includes("Athlete"))).toBe(true);
    expect(be034.some((v) => v.message.includes("DbSet/Set for entity 'Athlete'"))).toBe(true);
  });

  it("does not raise false-positive critical BE-015 violations on intra-module navigation when UseLazyLoadingProxies is not used", () => {
    const venueEntities = join(modulesDir, "Venue", "Venue.Domain", "Entities");
    writeFileSync(
      join(venueEntities, "NonProxyBooking.cs"),
      `namespace Venue.Domain.Entities;
public class NonProxyBooking : AuditableEntity {
    public Guid CourtId { get; set; }
    public Court CourtNavigation { get; set; } = null!;
}
`,
      "utf-8"
    );

    const standardViolations = scanBackendModule(modulesDir, "Venue", "standard", tempRoot);
    expect(standardViolations.filter((v) => v.rule.startsWith("BE-015"))).toHaveLength(0);

    // When UseLazyLoadingProxies IS explicitly enabled in Infrastructure, BE-015 becomes critical
    const venueInfra = join(modulesDir, "Venue", "Venue.Infrastructure");
    writeFileSync(
      join(venueInfra, "DependencyInjection.cs"),
      `namespace Venue.Infrastructure;\npublic static class DependencyInjection {\n    // options.UseLazyLoadingProxies();\n}\n`,
      "utf-8"
    );
    const proxyViolations = scanBackendModule(modulesDir, "Venue", "standard", tempRoot);
    const be015 = proxyViolations.filter((v) => v.rule.startsWith("BE-015"));
    expect(be015).toHaveLength(1);
    expect(be015[0].severity).toBe("critical");
  });
});
