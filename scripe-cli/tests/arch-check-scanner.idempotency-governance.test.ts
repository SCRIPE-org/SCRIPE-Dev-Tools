import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scanBackendModule } from "../src/commands/arch-check-scanner.js";

describe("arch-check-scanner: BE-035 Command Idempotency Policy Governance", () => {
  let tempRoot: string;
  let backendRoot: string;
  let modulesDir: string;
  let venueCommandsDir: string;

  beforeEach(() => {
    tempRoot = mkdtempSync(join(tmpdir(), "scripe-arch-be035-"));
    backendRoot = join(tempRoot, "backend");
    modulesDir = join(backendRoot, "src", "Modules");

    const venueDomain = join(modulesDir, "Venue", "Venue.Domain", "Entities");
    const venueApp = join(modulesDir, "Venue", "Venue.Application");
    venueCommandsDir = join(venueApp, "Commands");
    const venueInfra = join(modulesDir, "Venue", "Venue.Infrastructure");

    mkdirSync(venueDomain, { recursive: true });
    mkdirSync(venueCommandsDir, { recursive: true });
    mkdirSync(venueInfra, { recursive: true });

    // Valid dummy domain entity to avoid BE-001/002 errors
    writeFileSync(
      join(venueDomain, "Court.cs"),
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
      // ignore
    }
  });

  it("RED: flags a mutating ICommand lacking any idempotency policy", () => {
    writeFileSync(
      join(venueCommandsDir, "CreateCourtCommand.cs"),
      `namespace Venue.Application.Commands;
using AstraFlow.Mediator;
using Core.Application.Common;

public sealed record CreateCourtCommand(string Name) : ICommand<Result<Guid>>;
`,
      "utf-8"
    );

    const violations = scanBackendModule(modulesDir, "Venue", "deep", tempRoot);
    const be035 = violations.filter(v => v.rule.startsWith("BE-035: Command Idempotency Policy"));

    expect(be035.length).toBe(1);
    expect(be035[0].severity).toBe("critical");
    expect(be035[0].message).toContain("lacks an explicit idempotency policy");
  });

  it("RED: flags a command with boilerplate justification 'TODO: add reason'", () => {
    writeFileSync(
      join(venueCommandsDir, "DeleteCourtCommand.cs"),
      `namespace Venue.Application.Commands;
using AstraFlow.Mediator;
using Core.Application.Common;
using Core.Application.Idempotency;

[NaturallyIdempotent("TODO: add reason")]
public sealed record DeleteCourtCommand(Guid Id) : ICommand<Result>;
`,
      "utf-8"
    );

    const violations = scanBackendModule(modulesDir, "Venue", "deep", tempRoot);
    const be035 = violations.filter(v => v.rule.startsWith("BE-035: Command Idempotency Policy"));

    expect(be035.length).toBe(1);
    expect(be035[0].severity).toBe("critical");
    expect(be035[0].message).toContain("boilerplate or insufficient idempotency justification");
  });

  it("RED: flags a command with justification under 10 characters", () => {
    writeFileSync(
      join(venueCommandsDir, "DeleteCourtCommand.cs"),
      `namespace Venue.Application.Commands;
using AstraFlow.Mediator;
using Core.Application.Common;
using Core.Application.Idempotency;

[NaturallyIdempotent("short")]
public sealed record DeleteCourtCommand(Guid Id) : ICommand<Result>;
`,
      "utf-8"
    );

    const violations = scanBackendModule(modulesDir, "Venue", "deep", tempRoot);
    const be035 = violations.filter(v => v.rule.startsWith("BE-035: Command Idempotency Policy"));

    expect(be035.length).toBe(1);
    expect(be035[0].severity).toBe("critical");
    expect(be035[0].message).toContain("boilerplate or insufficient idempotency justification");
  });

  it("GREEN: passes when commands implement IIdempotentCommand, [NaturallyIdempotent], or [IdempotencyExempt]", () => {
    writeFileSync(
      join(venueCommandsDir, "CreateCourtCommand.cs"),
      `namespace Venue.Application.Commands;
using AstraFlow.Mediator;
using Core.Application.Common;
using Core.Application.Idempotency;

public sealed record CreateCourtCommand(string Name) : ICommand<Result<Guid>>, IIdempotentCommand
{
    public string? IdempotencyKey { get; init; } = IdempotencyContext.ResolveAmbientKey();
}
`,
      "utf-8"
    );

    writeFileSync(
      join(venueCommandsDir, "DeleteCourtCommand.cs"),
      `namespace Venue.Application.Commands;
using AstraFlow.Mediator;
using Core.Application.Common;
using Core.Application.Idempotency;

[NaturallyIdempotent("Natural idempotency: HTTP DELETE of court entity")]
public sealed record DeleteCourtCommand(Guid Id) : ICommand<Result>;
`,
      "utf-8"
    );

    writeFileSync(
      join(venueCommandsDir, "TrackCourtMetricCommand.cs"),
      `namespace Venue.Application.Commands;
using AstraFlow.Mediator;
using Core.Application.Common;
using Core.Application.Idempotency;

[IdempotencyExempt("High-frequency telemetry: append-only counter metrics")]
public sealed record TrackCourtMetricCommand(string Metric) : ICommand<Result>;
`,
      "utf-8"
    );

    const violations = scanBackendModule(modulesDir, "Venue", "deep", tempRoot);
    const be035 = violations.filter(v => v.rule.startsWith("BE-035: Command Idempotency Policy"));

    expect(be035.length).toBe(0);
  });

  it("RED: flags a request DTO declaring IdempotencyKey property (BE-035)", () => {
    const dtosDir = join(modulesDir, "Venue", "Venue.Application", "DTOs");
    mkdirSync(dtosDir, { recursive: true });

    writeFileSync(
      join(dtosDir, "CreateCourtRequestDto.cs"),
      `namespace Venue.Application.DTOs;

public sealed record CreateCourtRequestDto(
    string Name,
    string? IdempotencyKey = null
);
`,
      "utf-8"
    );

    const violations = scanBackendModule(modulesDir, "Venue", "deep", tempRoot);
    const be035Dto = violations.filter(v => v.rule === "BE-035: Request DTO IdempotencyKey Prohibited");

    expect(be035Dto.length).toBe(1);
    expect(be035Dto[0].severity).toBe("critical");
    expect(be035Dto[0].message).toContain("declares IdempotencyKey");
  });

  it("GREEN: passes when request DTO has no IdempotencyKey property", () => {
    const dtosDir = join(modulesDir, "Venue", "Venue.Application", "DTOs");
    mkdirSync(dtosDir, { recursive: true });

    writeFileSync(
      join(dtosDir, "CreateCourtRequestDto.cs"),
      `namespace Venue.Application.DTOs;

public sealed record CreateCourtRequestDto(
    string Name,
    int Capacity
);
`,
      "utf-8"
    );

    const violations = scanBackendModule(modulesDir, "Venue", "deep", tempRoot);
    const be035Dto = violations.filter(v => v.rule === "BE-035: Request DTO IdempotencyKey Prohibited");

    expect(be035Dto.length).toBe(0);
  });
});
