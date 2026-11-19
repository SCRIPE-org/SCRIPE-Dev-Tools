import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, writeFileSync, readFileSync, mkdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Command } from "commander";
import { newEventCommand } from "../src/commands/codegen.js";
import { newMapperCommand, wireAstraFlowGeneratorsToCsproj } from "../src/commands/codegen-extended.js";
import { registerCodegenCommands } from "../src/registrars/codegen.js";
import { generateManifest } from "../scripts/export-manifest.js";

describe("AstraFlow 2.4.7 Generator Alignment (new-event & new-mapper)", () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), "scripe-m2a-test-"));
  });

  afterEach(() => {
    try {
      rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // Best-effort cleanup
    }
  });

  describe("scripe new-event", () => {
    it("imports AstraFlow.Contracts in domain events and does NOT import AstraFlow.Mediator", async () => {
      const result = await newEventCommand("Venue", "CourtBookingCreated", {
        properties: "BookingId:Guid,CourtId:Guid,TotalAmount:decimal",
        dryRun: true,
      });

      expect(result.eventFile).toMatch(/Venue\.Domain[\\/]Events[\\/]CourtBookingCreatedEvent\.cs$/);
      expect(result.eventContent).toContain("using AstraFlow.Contracts;");
      expect(result.eventContent).not.toContain("using AstraFlow.Mediator;");
      expect(result.eventContent).toContain("public record CourtBookingCreatedEvent(Guid BookingId, Guid CourtId, decimal TotalAmount) : INotification;");

      // Verify handler resides in Application and uses AstraFlow.Mediator
      expect(result.handlerFile).toMatch(/Venue\.Application[\\/]EventHandlers[\\/]CourtBookingCreatedEventHandler\.cs$/);
      expect(result.handlerContent).toContain("using AstraFlow.Mediator;");
      expect(result.handlerContent).toContain("public class CourtBookingCreatedEventHandler : INotificationHandler<CourtBookingCreatedEvent>");
    });
  });

  describe("scripe new-mapper", () => {
    it("emits [AstraGenerateMapping] static partial methods and no reflection-based ctor invocation", async () => {
      const result = await newMapperCommand("Venue", "Court", { dryRun: true });

      expect(result.mapperFile).toMatch(/Venue\.Application[\\/]Mapping[\\/]CourtMapper\.cs$/);
      expect(result.mapperContent).toContain("using AstraFlow.Mapper;");
      expect(result.mapperContent).toContain("namespace Venue.Application.Mapping;");
      expect(result.mapperContent).toContain("using Entity = Venue.Domain.Entities.Court;");
      expect(result.mapperContent).toContain("public static partial class CourtMapper");
      expect(result.mapperContent).toContain("[AstraGenerateMapping]");
      expect(result.mapperContent).toContain("public static partial CourtResponse ToResponse(Entity entity);");
      expect(result.mapperContent).toContain("public static partial CourtListResponse ToListResponse(Entity entity);");

      // Verify zero reflection or legacy runtime mapping rule
      expect(result.mapperContent).not.toContain("GetConstructors");
      expect(result.mapperContent).not.toContain("ctor.Invoke");
      expect(result.mapperContent).not.toContain("IDeclaredObjectMappingRule");
      expect(result.mapperContent).not.toContain("ObjectMappingPair");
    });

    it("emits ConventionMappingProfile subclass when --convention flag is specified", async () => {
      const result = await newMapperCommand("Venue", "Court", { convention: true, dryRun: true });

      expect(result.mapperFile).toMatch(/Venue\.Application[\\/]Mapping[\\/]CourtConventionProfile\.cs$/);
      expect(result.mapperContent).toContain("using AstraFlow.Mapper.Conventions;");
      expect(result.mapperContent).toContain("using Venue.Application.DTOs.Court;");
      expect(result.mapperContent).toContain("using Venue.Domain.Entities;");
      expect(result.mapperContent).toContain("namespace Venue.Application.Mapping;");
      expect(result.mapperContent).toContain("public sealed class CourtConventionProfile : ConventionMappingProfile");
      expect(result.mapperContent).toContain("public CourtConventionProfile()");
      expect(result.mapperContent).toContain("CreateMap<Court, CourtResponse>();");
      expect(result.mapperContent).toContain("CreateMap<Court, CourtListResponse>();");

      // Verify no Roslyn source generation or reflection
      expect(result.mapperContent).not.toContain("[AstraGenerateMapping]");
      expect(result.mapperContent).not.toContain("GetConstructors");
      expect(result.mapperContent).not.toContain("ctor.Invoke");
      expect(result.mapperContent).not.toContain("IDeclaredObjectMappingRule");

      // Verify convention mapping does not request csproj analyzer modification
      expect(result.csprojModified).toBe(false);
    });

    it("emits [AstraGenerateMapping] static partial mapper when --generated flag is explicitly specified", async () => {
      const result = await newMapperCommand("Venue", "Court", { generated: true, dryRun: true });

      expect(result.mapperFile).toMatch(/Venue\.Application[\\/]Mapping[\\/]CourtMapper\.cs$/);
      expect(result.mapperContent).toContain("using AstraFlow.Mapper;");
      expect(result.mapperContent).toContain("using Venue.Application.DTOs.Court;");
      expect(result.mapperContent).toContain("public static partial class CourtMapper");
      expect(result.mapperContent).toContain("[AstraGenerateMapping]");
      expect(result.mapperContent).toContain("public static partial CourtResponse ToResponse(Entity entity);");
      expect(result.mapperContent).toContain("public static partial CourtListResponse ToListResponse(Entity entity);");
    });

    it("throws an error when both --generated and --convention are specified", async () => {
      await expect(
        newMapperCommand("Venue", "Court", { generated: true, convention: true, dryRun: true })
      ).rejects.toThrow("Cannot specify both --generated and --convention. Choose one mapping paradigm.");
    });

    it("wires isolated AstraFlow.Generators and removes AstraFlow package versions from CPM projects", () => {
      const appDir = join(tempDir, "Venue.Application");
      mkdirSync(appDir, { recursive: true });
      const csprojPath = join(appDir, "Venue.Application.csproj");

      const initialCsproj = `<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <TargetFramework>net10.0</TargetFramework>
  </PropertyGroup>
  <ItemGroup>
    <PackageReference Include="AstraFlow.Mediator" Version="2.4.7" />
    <PackageReference Include="AstraFlow.Mapper" Version="2.4.7" />
  </ItemGroup>
</Project>`;
      writeFileSync(csprojPath, initialCsproj, "utf-8");

      const modified = wireAstraFlowGeneratorsToCsproj(csprojPath);
      expect(modified).toBe(true);

      const updatedContent = readFileSync(csprojPath, "utf-8");
      expect(updatedContent).toContain('<PackageReference Include="AstraFlow.Generators"');
      expect(updatedContent).toContain('OutputItemType="Analyzer"');
      expect(updatedContent).toContain('ReferenceOutputAssembly="false"');
      expect(updatedContent).toContain('PrivateAssets="all"');
      expect(updatedContent).not.toContain('Version="2.4.7"');

      // Subsequent call is idempotent and does not duplicate
      const secondPass = wireAstraFlowGeneratorsToCsproj(csprojPath);
      expect(secondPass).toBe(false);

      const thirdContent = readFileSync(csprojPath, "utf-8");
      const occurrences = (thirdContent.match(/AstraFlow\.Generators/g) || []).length;
      expect(occurrences).toBe(1);
    });

    it("updates existing incomplete AstraFlow.Generators package reference in Application.csproj", () => {
      const appDir = join(tempDir, "Inventory.Application");
      mkdirSync(appDir, { recursive: true });
      const csprojPath = join(appDir, "Inventory.Application.csproj");

      const initialCsproj = `<Project Sdk="Microsoft.NET.Sdk">
  <ItemGroup>
    <PackageReference Include="AstraFlow.Generators" Version="2.4.7" />
  </ItemGroup>
</Project>`;
      writeFileSync(csprojPath, initialCsproj, "utf-8");

      const modified = wireAstraFlowGeneratorsToCsproj(csprojPath);
      expect(modified).toBe(true);

      const updatedContent = readFileSync(csprojPath, "utf-8");
      expect(updatedContent).toContain('OutputItemType="Analyzer"');
      expect(updatedContent).toContain('ReferenceOutputAssembly="false"');
      expect(updatedContent).toContain('PrivateAssets="all"');
      expect(updatedContent).not.toContain('Version="2.4.7"');
    });
  });

  describe("Application.csproj.hbs template", () => {
    it("contains AstraFlow.Generators analyzer reference with OutputItemType and PrivateAssets", () => {
      const templatePath = fileURLToPath(new URL("../templates/backend/module/Application.csproj.hbs", import.meta.url));
      const content = readFileSync(templatePath, "utf-8");

      expect(content).toContain('<PackageReference Include="AstraFlow.Generators"');
      expect(content).toContain('OutputItemType="Analyzer"');
      expect(content).toContain('ReferenceOutputAssembly="false"');
      expect(content).toContain('PrivateAssets="all"');
    });
  });

  describe("scripe new-mapper CLI Registration & Options Parity", () => {
    it("registers --generated and --convention flags on Commander new-mapper command", () => {
      const program = new Command();
      registerCodegenCommands(program);

      const cmd = program.commands.find((c) => c.name() === "new-mapper");
      expect(cmd).toBeDefined();

      const options = cmd!.options.map((o) => o.long);
      expect(options).toContain("--generated");
      expect(options).toContain("--convention");
      expect(options).toContain("--dry-run");
    });

    it("reflects --generated and --convention options in live manifest", () => {
      const manifest = generateManifest();
      const mapperCmd = manifest.commands.find((c) => c.id === "scripe_new-mapper");
      expect(mapperCmd).toBeDefined();

      const optionFlags = mapperCmd!.options.map((o) => o.long);
      expect(optionFlags).toContain("--generated");
      expect(optionFlags).toContain("--convention");
      expect(optionFlags).toContain("--dry-run");
    });
  });

  describe("scripe new-event Layer Decoupling & Registration", () => {
    it("registers new-event with properties option and module/event arguments in Commander", () => {
      const program = new Command();
      registerCodegenCommands(program);

      const cmd = program.commands.find((c) => c.name() === "new-event");
      expect(cmd).toBeDefined();

      const args = (cmd as any)._args.map((a: any) => a.name());
      expect(args).toEqual(["module", "event"]);

      const hasPropertiesOption = cmd!.options.some(
        (o) => o.short === "-p" && o.long === "--properties"
      );
      expect(hasPropertiesOption).toBe(true);

      const hasDryRunOption = cmd!.options.some(
        (o) => o.long === "--dry-run"
      );
      expect(hasDryRunOption).toBe(true);
    });

    it("verifies Domain.csproj.hbs template does NOT reference AstraFlow.Mediator", () => {
      const templatePath = fileURLToPath(new URL("../templates/backend/module/Domain.csproj.hbs", import.meta.url));
      if (existsSync(templatePath)) {
        const content = readFileSync(templatePath, "utf-8");
        expect(content).not.toContain("AstraFlow.Mediator");
        expect(content).toContain("Core.Domain.csproj");
      }
    });

    it("generates multi-property domain event with pure AstraFlow.Contracts", async () => {
      const result = await newEventCommand("Academy", "AthleteGraduated", {
        properties: "AthleteId:Guid,GraduationDate:DateTime,Honors:string",
        dryRun: true,
      });

      expect(result.eventContent).toContain("using AstraFlow.Contracts;");
      expect(result.eventContent).not.toContain("using AstraFlow.Mediator;");
      expect(result.eventContent).toContain(
        "public record AthleteGraduatedEvent(Guid AthleteId, DateTime GraduationDate, string Honors) : INotification;"
      );
    });
  });
});
