import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import Handlebars from "handlebars";
import "../src/utils/template-engine.js";
import { evolveUpdateCommandSource } from "../src/commands/codegen-advanced.js";

describe("Milestone 4: Feature & Module Idempotency Generator Alignment", () => {
  const templatesRoot = resolve(__dirname, "../templates");

  it("FeatureCommands.cs.hbs emits IIdempotentCommand on Create, Update, and Delete", () => {
    const templatePath = resolve(templatesRoot, "backend/feature/FeatureCommands.cs.hbs");
    const templateSource = readFileSync(templatePath, "utf-8");
    const template = Handlebars.compile(templateSource);

    const context = {
      module: { name: "Venue" },
      entity: { name: "Court", namePlural: "Courts" },
      properties: [
        { name: "Name", type: "string" },
        { name: "Capacity", type: "int" },
      ],
    };

    const rendered = template(context);

    // 1. Using directive
    expect(rendered).toContain("using Core.Application.Idempotency;");

    // 2. Create command
    expect(rendered).toContain("public sealed record CreateCourtCommand(");
    expect(rendered).toContain("string? IdempotencyKey = null");
    expect(rendered).toContain("IIdempotentCommand");
    expect(rendered).toContain("public string? IdempotencyKey { get; init; } = IdempotencyContext.ResolveAmbientKey(IdempotencyKey);");

    // 3. Update command
    expect(rendered).toContain("public sealed record UpdateCourtCommand(");
    expect(rendered).toContain("string? RowVersion = null");
    expect(rendered).toContain("public string? IdempotencyKey { get; init; } = IdempotencyContext.ResolveAmbientKey(IdempotencyKey);");

    // 4. Delete command (Option B: uniform IIdempotentCommand with ambient resolution)
    expect(rendered).toContain("public sealed record DeleteCourtCommand(");
    expect(rendered).toContain("string? IdempotencyKey = null");
    expect(rendered).toContain("IIdempotentCommand");
  });

  it("EntityCommands.cs.hbs emits IIdempotentCommand on Create, Update, and Delete", () => {
    const templatePath = resolve(templatesRoot, "backend/module/EntityCommands.cs.hbs");
    const templateSource = readFileSync(templatePath, "utf-8");
    const template = Handlebars.compile(templateSource);

    const context = {
      module: { name: "Venue" },
      entity: { name: "Court", namePlural: "Courts" },
      properties: [
        { name: "Name", type: "string" },
        { name: "Capacity", type: "int" },
      ],
    };

    const rendered = template(context);

    expect(rendered).toContain("using Core.Application.Idempotency;");
    expect(rendered).toContain("public sealed record CreateCourtCommand(");
    expect(rendered).toContain("IIdempotentCommand");
    expect(rendered).toContain("public string? IdempotencyKey { get; init; } = IdempotencyContext.ResolveAmbientKey(IdempotencyKey);");
    expect(rendered).toContain("string? RowVersion = null");
    expect(rendered).toContain("public sealed record DeleteCourtCommand(");
    expect(rendered).toContain("string? IdempotencyKey = null");
  });

  it("FeatureCreateCommandValidator.cs.hbs and FeatureUpdateCommandValidator.cs.hbs enforce IdempotencyKey length validation", () => {
    const createValPath = resolve(templatesRoot, "backend/feature/FeatureCreateCommandValidator.cs.hbs");
    const createValSource = readFileSync(createValPath, "utf-8");
    const createValTemplate = Handlebars.compile(createValSource);

    const updateValPath = resolve(templatesRoot, "backend/feature/FeatureUpdateCommandValidator.cs.hbs");
    const updateValSource = readFileSync(updateValPath, "utf-8");
    const updateValTemplate = Handlebars.compile(updateValSource);

    const context = {
      module: { name: "Venue" },
      entity: { name: "Court", namePlural: "Courts" },
      properties: [
        { name: "Name", type: "string", validationRules: [{ method: "NotEmpty", message: "Name is required" }] },
      ],
    };

    const renderedCreate = createValTemplate(context);
    expect(renderedCreate).toContain("using Core.Application.Idempotency;");
    expect(renderedCreate).toContain("RuleFor(v => v.IdempotencyKey)");
    expect(renderedCreate).toContain(".MaximumLength(IdempotencyConstants.MaxKeyLength);");

    const renderedUpdate = updateValTemplate(context);
    expect(renderedUpdate).toContain("using Core.Application.Idempotency;");
    expect(renderedUpdate).toContain("RuleFor(v => v.IdempotencyKey)");
    expect(renderedUpdate).toContain(".MaximumLength(IdempotencyConstants.MaxKeyLength);");
  });

  it("InfrastructureDI.cs.hbs wires AddModuleReceiptContext for module DbContext", () => {
    const diPath = resolve(templatesRoot, "backend/module/InfrastructureDI.cs.hbs");
    const diSource = readFileSync(diPath, "utf-8");
    const diTemplate = Handlebars.compile(diSource);

    const context = {
      module: { name: "Tournament" },
      entities: [{ name: "Match" }],
    };

    const rendered = diTemplate(context);
    expect(rendered).toContain('services.AddModuleReceiptContext<TournamentDbContext>("Tournament");');
  });

  it("evolveUpdateCommandSource preserves IIdempotentCommand, RowVersion, and IdempotencyKey ambient resolution", () => {
    const originalSource = `namespace Venue.Application.Commands.Courts;

using AstraFlow.Mediator;
using Core.Application.Common;
using Core.Application.Idempotency;

public sealed record UpdateCourtCommand(
    Guid Id,
    string Name,
    string? RowVersion = null,
    string? IdempotencyKey = null
) : ICommand<Result<CourtDto>>, IIdempotentCommand
{
    public string? IdempotencyKey { get; init; } = IdempotencyContext.ResolveAmbientKey(IdempotencyKey);
}
`;

    const evolved = evolveUpdateCommandSource(originalSource, "Court", [
      { name: "HourlyRate", csharpType: "decimal", isRequired: true } as any,
    ]);

    expect(evolved.added).toEqual(["HourlyRate"]);
    expect(evolved.content).toContain("decimal HourlyRate");
    expect(evolved.content).toContain("string? RowVersion = null");
    expect(evolved.content).toContain("string? IdempotencyKey = null");
    expect(evolved.content).toContain("IIdempotentCommand");
    expect(evolved.content).toContain("public string? IdempotencyKey { get; init; } = IdempotencyContext.ResolveAmbientKey(IdempotencyKey);");
  });
});
