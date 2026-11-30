import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { newCqrsCommand } from "../src/commands/codegen-cqrs.js";

describe("scripe new-cqrs: AstraFlow & Result Pattern Generator", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), "scripe-cqrs-test-"));
  });

  afterEach(() => {
    try {
      rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // Best-effort cleanup
    }
  });

  it("generates AstraFlow command, handler returning Result<Guid>, and validator in dry-run mode", async () => {
    const result = await newCqrsCommand("Venue", "ApproveCourtBooking", {
      type: "command",
      properties: "CourtId:Guid,ApprovedBy:Guid,Notes:string?",
      returns: "Guid",
      dryRun: true,
    });

    expect(result.commandFile).toContain("ApproveCourtBookingCommand.cs");
    expect(result.handlerFile).toContain("ApproveCourtBookingCommandHandler.cs");
    expect(result.validatorFile).toContain("ApproveCourtBookingCommandValidator.cs");
  });

  it("generates AstraFlow query and handler returning Result<T> without validator in dry-run mode", async () => {
    const result = await newCqrsCommand("Venue", "GetAvailableCourts", {
      type: "query",
      properties: "Date:DateTime,FacilityId:Guid",
      returns: "IReadOnlyList<CourtDto>",
      dryRun: true,
    });

    expect(result.commandFile).toContain("GetAvailableCourtsQuery.cs");
    expect(result.handlerFile).toContain("GetAvailableCourtsQueryHandler.cs");
    expect(result.validatorFile).toBeUndefined();
  });

  it("generates void return Command implementing ICommand and returning Result", async () => {
    const result = await newCqrsCommand("Venue", "CancelCourtBooking", {
      type: "command",
      properties: "BookingId:Guid",
      returns: "void",
      dryRun: true,
    });

    expect(result.commandFile).toContain("CancelCourtBookingCommand.cs");
    expect(result.handlerFile).toContain("CancelCourtBookingCommandHandler.cs");
  });

  it("supports --feature sub-folder and auto-wires RowVersion (BE-025), IInvalidatesCache (BE-031), and XML docs (BE-032) on Update/Delete commands", async () => {
    const result = await newCqrsCommand("Venue", "UpdateCourtPricing", {
      type: "command",
      feature: "Courts",
      properties: "CourtId:Guid,HourlyRate:decimal",
      returns: "Guid",
      dryRun: true,
    });

    expect(result.commandFile).toMatch(/Commands[\\/]Courts[\\/]UpdateCourtPricingCommand\.cs$/);
    expect(result.requestContent).toContain("namespace Venue.Application.Commands.Courts;");
    expect(result.requestContent).toContain("byte[] RowVersion");
    expect(result.requestContent).toContain("IInvalidatesCache");
    expect(result.requestContent).toContain('CachePrefixesToInvalidate => ["venue:"];');
    expect(result.handlerContent).toContain("/// <summary>");
    expect(result.validatorContent).toContain("/// <summary>");
  });

  it("emits IIdempotentCommand and IdempotencyContext.ResolveAmbientKey by default for mutating commands", async () => {
    const result = await newCqrsCommand("Venue", "CreateCourt", {
      type: "command",
      properties: "Name:string",
      returns: "Guid",
      dryRun: true,
    });

    expect(result.requestContent).toContain("IIdempotentCommand");
    expect(result.requestContent).toContain("public string? IdempotencyKey { get; init; } = IdempotencyContext.ResolveAmbientKey(IdempotencyKey);");
    expect(result.validatorContent).toContain("RuleFor(x => x.IdempotencyKey)");
    expect(result.validatorContent).toContain("MaximumLength(IdempotencyConstants.MaxKeyLength)");
  });

  it("supports --naturally-idempotent with valid reason and rejects reason under 10 chars", async () => {
    const valid = await newCqrsCommand("Venue", "ArchiveCourt", {
      type: "command",
      properties: "CourtId:Guid",
      returns: "void",
      naturallyIdempotent: "Natural idempotency: archive operation is idempotent state transition",
      dryRun: true,
    });

    expect(valid.requestContent).toContain('[NaturallyIdempotent("Natural idempotency: archive operation is idempotent state transition")]');
    expect(valid.requestContent).not.toContain("IIdempotentCommand");

    await expect(
      newCqrsCommand("Venue", "ArchiveCourt", {
        type: "command",
        properties: "CourtId:Guid",
        returns: "void",
        naturallyIdempotent: "short",
        dryRun: true,
      })
    ).rejects.toThrow("at least 10 characters");

    await expect(
      newCqrsCommand("Venue", "ArchiveCourt", {
        type: "command",
        properties: "CourtId:Guid",
        returns: "void",
        naturallyIdempotent: "",
        dryRun: true,
      })
    ).rejects.toThrow("at least 10 characters");
  });

  it("supports --exempt with valid reason and rejects reason under 10 chars", async () => {
    const valid = await newCqrsCommand("Venue", "EmitTelemetry", {
      type: "command",
      properties: "MetricName:string",
      returns: "void",
      exempt: "High-throughput append-only telemetry metric",
      dryRun: true,
    });

    expect(valid.requestContent).toContain('[IdempotencyExempt("High-throughput append-only telemetry metric")]');
    expect(valid.requestContent).not.toContain("IIdempotentCommand");

    await expect(
      newCqrsCommand("Venue", "EmitTelemetry", {
        type: "command",
        properties: "MetricName:string",
        returns: "void",
        exempt: "too brief",
        dryRun: true,
      })
    ).rejects.toThrow("at least 10 characters");
  });

  it("emits IRequireFeature with default <Module>.Enabled gate and supports --feature-flag / --no-feature-gate", async () => {
    const cmd = await newCqrsCommand("Academy", "ActivateEnrollment", {
      type: "command",
      properties: "EnrollmentId:Guid",
      returns: "Guid",
      idempotent: true,
      dryRun: true,
    });
    expect(cmd.requestContent).toContain("IRequireFeature");
    expect(cmd.requestContent).toContain("IIdempotentCommand");
    expect(cmd.requestContent).toContain('public string RequiredFeatureName => "Academy.Enabled";');

    const query = await newCqrsCommand("Academy", "GetAthleteCard", {
      type: "query",
      properties: "AthleteId:Guid",
      returns: "AthleteCardDto",
      featureFlag: "Academy.AthleteCards",
      dryRun: true,
    });
    expect(query.requestContent).toContain("IQuery<Result<AthleteCardDto>>, IRequireFeature");
    expect(query.requestContent).toContain('public string RequiredFeatureName => "Academy.AthleteCards";');

    const ungated = await newCqrsCommand("Core", "GetPublicHealth", {
      type: "query",
      returns: "HealthDto",
      noFeatureGate: true,
      dryRun: true,
    });
    expect(ungated.requestContent).not.toContain("IRequireFeature");

    await expect(
      newCqrsCommand("Academy", "ConflictCommand", {
        type: "command",
        idempotent: true,
        exempt: "Valid long exemption reason here",
        dryRun: true,
      })
    ).rejects.toThrow("Cannot combine --idempotent");

    await expect(
      newCqrsCommand("Academy", "InjectedFlagQuery", {
        type: "query",
        featureFlag: 'Academy.Enabled"; /* injection */',
        dryRun: true,
      })
    ).rejects.toThrow("Invalid --feature-flag");
  });
});

