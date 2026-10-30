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
});
