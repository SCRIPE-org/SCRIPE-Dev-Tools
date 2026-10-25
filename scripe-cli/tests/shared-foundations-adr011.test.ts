import { describe, expect, it } from "vitest";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { loadConfig } from "../src/config/scripe-config.js";
import { generateBackendModule } from "../src/generators/backend/module-generator.js";
import { generateBackendFeature } from "../src/generators/backend/feature-generator.js";
import { parseProperties } from "../src/parsers/property-parser.js";

const templatesDir = join(dirname(fileURLToPath(import.meta.url)), "..", "templates");

describe("ADR-011 generated module migration ownership", () => {
  it("opts the shared module context into provider-owned Outbox and Inbox migrations", async () => {
    const root = mkdtempSync(join(tmpdir(), "scripe-adr011-module-"));
    try {
      const config = loadConfig();
      config.paths.backend.root = join(root, "backend");
      config.paths.backend.modulesDir = join(config.paths.backend.root, "src", "Modules");
      config.paths.backend.hostDir = join(config.paths.backend.root, "src", "Host", "API");
      config.paths.backend.solutionFile = join(config.paths.backend.root, "SCRIPE-Backend.slnx");
      config.paths.backend.apiCsproj = join(config.paths.backend.hostDir, "API.csproj");
      config.paths.backend.moduleRegistrationCs = join(config.paths.backend.hostDir, "ModuleRegistration.cs");
      config.paths.cli.templatesDir = templatesDir;

      await generateBackendModule("Catalog", config, false, { entityName: "Asset" });

      const moduleRoot = join(config.paths.backend.modulesDir, "Catalog");
      const contextPath = join(moduleRoot, "Catalog.Infrastructure", "Persistence", "CatalogDbContext.cs");
      const providerContextsPath = join(moduleRoot, "Catalog.Infrastructure", "Persistence", "ProviderDbContexts.cs");
      const context = readFileSync(contextPath, "utf-8");
      const providerContexts = readFileSync(providerContextsPath, "utf-8");

      expect(context.match(/IncludeOutboxInMigrations\s*=>\s*true/g)).toHaveLength(1);
      expect(providerContexts).toContain("SqlServerCatalogDbContext : CatalogDbContext");
      expect(providerContexts).toContain("OracleCatalogDbContext : CatalogDbContext");
      expect(providerContexts).toContain("PostgreSqlCatalogDbContext : CatalogDbContext");
      expect(providerContexts).not.toContain("IncludeOutboxInMigrations");
      expect(existsSync(contextPath)).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("keeps default DDD feature event capture on the same module context transaction", () => {
    const moduleTemplate = readFileSync(join(templatesDir, "backend", "module", "DbContext.cs.hbs"), "utf-8");
    const featureTemplate = readFileSync(join(templatesDir, "backend", "feature", "FeatureEntity.cs.hbs"), "utf-8");
    expect(moduleTemplate).toContain("protected override bool IncludeOutboxInMigrations => true;");
    expect(featureTemplate).toContain("AddDomainEvent(new {{entity.name}}CreatedEvent(entity.Id))");
    expect(featureTemplate).toContain("AddDomainEvent(new {{entity.name}}UpdatedEvent(Id))");
  });

  it("refuses DDD add-feature before writing when existing provider contexts omit ADR-011 ownership", async () => {
    const root = mkdtempSync(join(tmpdir(), "scripe-adr011-feature-"));
    try {
      const config = loadConfig();
      const moduleDir = join(root, "backend", "src", "Modules", "Catalog");
      const infrastructureDir = join(moduleDir, "Catalog.Infrastructure");
      const persistenceDir = join(infrastructureDir, "Persistence");
      config.paths.backend.root = join(root, "backend");
      config.paths.backend.modulesDir = join(root, "backend", "src", "Modules");
      config.paths.cli.templatesDir = templatesDir;
      mkdirSync(persistenceDir, { recursive: true });
      writeFileSync(join(persistenceDir, "CatalogDbContext.cs"), "public abstract class CatalogDbContext { }\n");
      writeFileSync(join(persistenceDir, "ProviderDbContexts.cs"), [
        "public sealed class SqlServerCatalogDbContext : CatalogDbContext { }",
        "public sealed class OracleCatalogDbContext : CatalogDbContext { }",
        "public sealed class PostgreSqlCatalogDbContext : CatalogDbContext { }",
      ].join("\n"));

      await expect(generateBackendFeature(
        "Catalog",
        "Asset",
        parseProperties("Name:string:required"),
        config,
      )).rejects.toThrow("ADR-011 requires module-owned Outbox/Inbox migration models");
      expect(existsSync(join(moduleDir, "Catalog.Domain", "Events", "AssetEvents.cs"))).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
