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
});
