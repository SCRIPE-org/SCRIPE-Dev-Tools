import { describe, expect, it } from "vitest";
import { mkdtempSync, rmSync, existsSync, readFileSync, mkdirSync } from "fs";
import { join } from "path";
import { tmpdir } from "os";
import { createIsolatedConfig, loadConfig } from "../src/config/scripe-config.js";
import { generateBackendModule } from "../src/generators/backend/module-generator.js";
import { generateBackendFeature } from "../src/generators/backend/feature-generator.js";
import { generateFrontendModule } from "../src/generators/frontend/module-generator.js";
import { generateFrontendFeature } from "../src/generators/frontend/feature-generator.js";
import { parseProperties } from "../src/parsers/property-parser.js";
import { resolveFrontendModulePath } from "../src/utils/scanner.js";
import { generateManifest } from "../scripts/export-manifest.js";

describe("SCRIPE Agentic Engineering System v6.0 Acceptance Scenarios", () => {
  it("Scenario 1: Scaffolds clean 3-project module boundary in disposable workspace", async () => {
    const root = mkdtempSync(join(tmpdir(), "scripe-acc-s1-"));
    try {
      const config = createIsolatedConfig(root);

      await generateBackendModule("Tournament", config, false, {
        entityName: "Match",
        withNoEntity: false,
      });

      const moduleDir = join(config.paths.backend.modulesDir, "Tournament");
      expect(existsSync(join(moduleDir, "Tournament.Domain"))).toBe(true);
      expect(existsSync(join(moduleDir, "Tournament.Application"))).toBe(true);
      expect(existsSync(join(moduleDir, "Tournament.Infrastructure"))).toBe(true);

      // Verify DbContext exists and includes isolated schema and Outbox support
      const dbContextPath = join(moduleDir, "Tournament.Infrastructure", "Persistence", "TournamentDbContext.cs");
      expect(existsSync(dbContextPath)).toBe(true);
      const dbContent = readFileSync(dbContextPath, "utf8");
      expect(dbContent).toContain('base.Schema ?? "tournament"');
      expect(dbContent).toMatch(/IncludeOutboxInMigrations\s*=>\s*true/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("Scenario 2: Scaffolds end-to-end CRUD feature returning Result<T> without business exceptions", async () => {
    const root = mkdtempSync(join(tmpdir(), "scripe-acc-s2-"));
    try {
      const config = createIsolatedConfig(root);

      // Generate base module first
      await generateBackendModule("Tournament", config, false, { entityName: "Match" });

      const props = parseProperties("Title:string:required:max(100):searchable, Status:enum(Scheduled|Ongoing|Completed):required, PrizePool:decimal:required, Notes:string?:max(500)");

      // Generate feature
      await generateBackendFeature("Tournament", "Match", props, config, false, {
        isDdd: true,
      });

      // Inspect Entity class: must inherit AuditableEntity
      const entityPath = join(config.paths.backend.modulesDir, "Tournament", "Tournament.Domain", "Entities", "Match.cs");
      expect(existsSync(entityPath)).toBe(true);
      const entityCode = readFileSync(entityPath, "utf8");
      expect(entityCode).toContain("public class Match : AuditableEntity");

      // Inspect Command Handler: must return Result<string> (encrypted entity ID) and NOT throw business exceptions
      const createCmdHandlerPath = join(config.paths.backend.modulesDir, "Tournament", "Tournament.Application", "Commands", "CreateMatchCommandHandler.cs");
      expect(existsSync(createCmdHandlerPath)).toBe(true);
      const handlerCode = readFileSync(createCmdHandlerPath, "utf8");
      expect(handlerCode).toMatch(/Result<string>|Result<Guid>/);
      expect(handlerCode).not.toContain("throw new NotFoundException");
      expect(handlerCode).not.toContain("throw new ValidationException");
      expect(handlerCode).not.toContain("throw new Exception");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("Scenario 3: Verifies property DSL parsing with advanced constraints and nullability", () => {
    const props = parseProperties(
      "Title:string:required:max(120):searchable, " +
      "Status:enum(Draft|Published|Archived):required, " +
      "Capacity:int:min(1):max(50000):default(100), " +
      "Budget:decimal:required, " +
      "StartsAt:datetime:required, " +
      "Description:string?:max(2000)"
    );

    expect(props).toHaveLength(6);
    expect(props[0].name).toBe("Title");
    expect(props[0].csharpType).toBe("string");
    expect(props[0].isRequired).toBe(true);

    expect(props[1].name).toBe("Status");
    expect(props[1].isEnum).toBe(true);
    expect(props[1].enumValues).toEqual(["Draft", "Published", "Archived"]);

    expect(props[2].name).toBe("Capacity");
    expect(props[2].csharpType).toBe("int");
    expect(props[2].defaultValue).toBe("100");

    expect(props[5].name).toBe("Description");
    expect(props[5].isNullable).toBe(true);
  });

  it("Scenario 4: Validates multi-DB migration capability and provider isolation", () => {
    const manifest = generateManifest();
    expect(manifest.totalLeafCommands).toBeGreaterThanOrEqual(167);

    const migrationCmd = manifest.commands.find(c => c.fullName === "scripe db add-migration");
    expect(migrationCmd).toBeDefined();
    expect(migrationCmd?.safetyTier).toBe("GENERATIVE_MUTATING");

    const statusCmd = manifest.commands.find(c => c.fullName === "scripe db status");
    expect(statusCmd).toBeDefined();
    expect(statusCmd?.safetyTier).toBe("READ_ONLY");

    const resetCmd = manifest.commands.find(c => c.fullName === "scripe db reset");
    expect(resetCmd).toBeDefined();
    expect(resetCmd?.safetyTier).toBe("DESTRUCTIVE");
    expect(resetCmd?.supportsConfirm).toBe(true);
  });

  it("Scenario 5: Generates frontend sub-module following MVVM and @core/ui/* mandate", async () => {
    const root = mkdtempSync(join(tmpdir(), "scripe-acc-s5-"));
    try {
      const config = createIsolatedConfig(root);
      mkdirSync(config.paths.frontend.modulesDir, { recursive: true });

      // Generate frontend module first
      await generateFrontendModule("Tournament", config, false);

      const props = parseProperties("Title:string:required, Status:enum(Scheduled|Ongoing|Completed)");

      await generateFrontendFeature("Tournament", "Match", props, config, false);

      // Verify sub-module directory structure
      const resolvedModuleDir = resolveFrontendModulePath(config.paths.frontend.modulesDir, "tournament");
      const subModuleDir = join(resolvedModuleDir, "match");
      expect(existsSync(subModuleDir)).toBe(true);

      // Verify locales exist inside sub-module
      const enLocalePath = join(subModuleDir, "locales", "match.en.ts");
      const arLocalePath = join(subModuleDir, "locales", "match.ar.ts");
      expect(existsSync(enLocalePath)).toBe(true);
      expect(existsSync(arLocalePath)).toBe(true);

      // Verify View component uses GenericCrudView (which encapsulates @core/ui/*)
      const viewPath = join(subModuleDir, "src", "presentation", "views", "MatchListView.tsx");
      expect(existsSync(viewPath)).toBe(true);
      const viewCode = readFileSync(viewPath, "utf8");
      expect(viewCode).toContain("@core/crud/components/generic-crud-view");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("Scenario 6: Correctly distinguishes implementation status and reports known limitations", () => {
    const manifest = generateManifest();

    // Verify verified commands
    const newFeature = manifest.commands.find(c => c.fullName === "scripe new-feature");
    expect(newFeature?.implementationStatus).toBe("VERIFIED");

    // Verify known defect annotation
    const dbBackup = manifest.commands.find(c => c.fullName === "scripe db backup");
    expect(dbBackup?.implementationStatus).toBe("KNOWN_DEFECT");
    expect(dbBackup?.knownLimitations).toContain("SQL Server");

    // Verify known stub annotation (scripe db anonymize)
    const dbAnonymize = manifest.commands.find(c => c.fullName === "scripe db anonymize");
    expect(dbAnonymize?.implementationStatus).toBe("KNOWN_STUB");
    expect(dbAnonymize?.knownLimitations).toContain("anonymization strategy only");

    // Verify status counts exist
    expect(manifest.statusCounts["VERIFIED"]).toBeGreaterThan(0);
    expect(manifest.statusCounts["TESTED"]).toBeGreaterThan(0);
    expect(manifest.statusCounts["DOCUMENTED"]).toBeGreaterThan(0);
    expect(manifest.statusCounts["KNOWN_STUB"]).toBe(2);
    expect(manifest.statusCounts["KNOWN_DEFECT"]).toBe(2);
  });

  it("Scenario 7: Guarantees generator tests using createIsolatedConfig never write into live SCRIPE product directories", async () => {
    const liveConfig = loadConfig();
    const watchedFiles = [
      join(liveConfig.paths.frontend.coreDir, "common", "types", "permissions.ts"),
      join(liveConfig.paths.frontend.coreDir, "services", "api-factory.ts"),
      join(liveConfig.paths.frontend.root, ".env.example"),
      liveConfig.paths.backend.solutionFile,
      liveConfig.paths.backend.apiCsproj,
      liveConfig.paths.backend.moduleRegistrationCs,
    ].filter((p) => existsSync(p));

    const beforeSnapshots = new Map<string, string>(
      watchedFiles.map((p) => [p, readFileSync(p, "utf8")])
    );

    const root = mkdtempSync(join(tmpdir(), "scripe-acc-isolation-"));
    try {
      const isolated = createIsolatedConfig(root);
      expect(isolated.rootDir).toBe(root);
      expect(isolated.paths.backend.root.startsWith(root)).toBe(true);
      expect(isolated.paths.frontend.root.startsWith(root)).toBe(true);
      expect(isolated.paths.frontend.appDir.startsWith(root)).toBe(true);
      expect(isolated.paths.frontend.coreDir.startsWith(root)).toBe(true);
      expect(isolated.paths.frontend.localesDir.startsWith(root)).toBe(true);

      await generateBackendModule("SandboxCheck", isolated, false, { entityName: "Probe" });
      await generateFrontendModule("SandboxCheck", isolated, false);
      const props = parseProperties("Label:string:required");
      await generateBackendFeature("SandboxCheck", "Probe", props, isolated, false);
      await generateFrontendFeature("SandboxCheck", "Probe", props, isolated, false);

      for (const [filePath, beforeContent] of beforeSnapshots.entries()) {
        expect(readFileSync(filePath, "utf8")).toBe(beforeContent);
      }
      expect(existsSync(join(liveConfig.paths.frontend.appDir, "(modules)", "sandbox-check"))).toBe(false);
      expect(existsSync(join(liveConfig.paths.backend.modulesDir, "SandboxCheck"))).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

