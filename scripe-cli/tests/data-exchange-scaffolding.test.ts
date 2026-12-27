import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { Command } from "commander";
import { registerScaffoldingCommands } from "../src/registrars/scaffolding.js";
import { createIsolatedConfig } from "../src/config/scripe-config.js";
import { generateBackendModule } from "../src/generators/backend/module-generator.js";
import { generateFrontendModule } from "../src/generators/frontend/module-generator.js";
import { generateBackendFeature } from "../src/generators/backend/feature-generator.js";
import { generateFrontendFeature } from "../src/generators/frontend/feature-generator.js";
import { parseProperties } from "../src/parsers/property-parser.js";
import { newFeatureCommand } from "../src/commands/new-feature.js";
import { newModuleCommand } from "../src/commands/new-module.js";

const templatesDir = join(dirname(fileURLToPath(import.meta.url)), "..", "templates");

describe("SCRIPE Data Exchange CLI & Template Scaffolding", () => {
  it("exposes --import-export on both new-module and new-feature commands", () => {
    const program = new Command();
    registerScaffoldingCommands(program);

    for (const commandName of ["new-module", "new-feature"]) {
      const cmd = program.commands.find((c) => c.name() === commandName);
      const option = cmd?.options.find((o) => o.long === "--import-export");
      expect(option, `${commandName} must declare --import-export`).toBeDefined();
      expect(option?.description).toContain("Data Exchange");
    }
  });

  it("refuses --import-export with --frontend-only, sovereign Tenant entities, or PlatformOnly context", async () => {
    await expect(
      newFeatureCommand("Billing", "Invoice", {
        properties: "Title:string:required",
        frontendOnly: true,
        importExport: true,
      }),
    ).rejects.toThrow("Data Exchange Studio generates a backend IEntityDataExchangeProvider");

    await expect(
      newModuleCommand("Billing", {
        frontendOnly: true,
        importExport: true,
      }),
    ).rejects.toThrow("Data Exchange Studio generates a backend IEntityDataExchangeProvider");

    await expect(
      newFeatureCommand("Tenants", "Tenant", {
        properties: "Name:string:required",
        backendOnly: true,
        importExport: true,
      }),
    ).rejects.toThrow(/forbidden on sovereign entity 'Tenant'/i);

    await expect(
      newFeatureCommand("Billing", "Invoice", {
        properties: "Title:string:required",
        backendOnly: true,
        importExport: true,
        requiresPlatformContext: true,
      }),
    ).rejects.toThrow(/requires tenant scope/i);
  });

  it("scaffolds module with --import-export (provider, DI, PermissionProvider, and EntityListView)", async () => {
    const root = mkdtempSync(join(tmpdir(), "scripe-dx-mod-"));
    try {
      const config = createIsolatedConfig(root, templatesDir);
      await generateBackendModule("Logistics", config, false, {
        entityName: "Shipment",
        importExport: true,
      });
      await generateFrontendModule("Logistics", config, false, "shared", {
        entityName: "Shipment",
        importExport: true,
      });

      const moduleRoot = join(config.paths.backend.modulesDir, "Logistics");
      const providerPath = join(moduleRoot, "Logistics.Infrastructure", "DataExchange", "ShipmentDataExchangeProvider.cs");
      expect(existsSync(providerPath)).toBe(true);

      const providerCode = readFileSync(providerPath, "utf-8");
      expect(providerCode).toContain('public string EntityKey => "logistics.shipment";');
      expect(providerCode).toContain("DataExchangeFieldDirection.ExportOnly");

      const diCode = readFileSync(join(moduleRoot, "Logistics.Infrastructure", "DependencyInjection.cs"), "utf-8");
      expect(diCode).toContain("using Logistics.Infrastructure.DataExchange;");
      expect(diCode).toContain("services.AddScoped<IEntityDataExchangeProvider, ShipmentDataExchangeProvider>();");

      const permCode = readFileSync(join(moduleRoot, "Logistics.Infrastructure", "Providers", "LogisticsPermissionProvider.cs"), "utf-8");
      expect(permCode).toContain('Action: "import"');
      expect(permCode).toContain('Action: "export"');

      const listViewPath = join(
        config.paths.frontend.modulesDir,
        "shared",
        "logistics",
        "core",
        "src",
        "presentation",
        "views",
        "LogisticsListView.tsx",
      );
      expect(existsSync(listViewPath)).toBe(true);
      expect(readFileSync(listViewPath, "utf-8")).toContain('dataExchange: { entityKey: "logistics.shipment" },');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("scaffolds feature DataExchangeProvider, DI wiring, PermissionSeeder, and ListView while excluding secrets", async () => {
    const root = mkdtempSync(join(tmpdir(), "scripe-dx-feat-"));
    try {
      const config = createIsolatedConfig(root, templatesDir);
      await generateBackendModule("Billing", config, false, { entityName: "LedgerEntry" });
      await generateFrontendModule("Billing", config, false, "shared", { entityName: "LedgerEntry" });

      // Seed an Identity/PermissionSeeder.cs fixture in the isolated workspace to verify auto-wiring
      const seederDir = join(
        config.paths.backend.modulesDir,
        "Identity",
        "Identity.Infrastructure",
        "Persistence",
        "Seeding",
      );
      mkdirSync(seederDir, { recursive: true });
      const seederPath = join(seederDir, "PermissionSeeder.cs");
      writeFileSync(
        seederPath,
        [
          "namespace Identity.Infrastructure.Persistence.Seeding;",
          "public static class PermissionSeeder",
          "{",
          "    public static object[] GetDefinitions() => new object[]",
          "    {",
          "    };",
          "}",
        ].join("\r\n"),
        "utf-8",
      );

      const props = parseProperties(
        "Code:string:required:seq(INV-{YYYY}-{0001}),Title:string:required:max(200),Amount:decimal:required,WebhookSecret:string:optional,ApiKeyHash:string:optional",
      );

      await generateBackendFeature("Billing", "Invoice", props, config, false, {
        dataExchange: true,
        requiresTenantContext: true,
      });
      await generateFrontendFeature("Billing", "Invoice", props, config, false, {
        dataExchange: true,
      });

      const moduleRoot = join(config.paths.backend.modulesDir, "Billing");
      const menu = readFileSync(join(moduleRoot, "Billing.Infrastructure", "Providers", "BillingMenuProvider.cs"), "utf-8");
      expect(menu).toContain('Route: "/billing", Icon: "List"');
      expect(menu).toContain('Route: "/billing/invoices", Icon: "List"');
      expect(menu).toContain('Resource: "invoices", RequiresTenantContext: true');
      const routes = join(config.paths.frontend.root, "src", "routes", "_modules", "billing");
      expect(readFileSync(join(routes, "index.tsx"), "utf-8")).toContain('createFileRoute("/_modules/billing/")');
      expect(readFileSync(join(routes, "invoices", "index.tsx"), "utf-8")).toContain('createFileRoute("/_modules/billing/invoices/")');
      const providerPath = join(moduleRoot, "Billing.Infrastructure", "DataExchange", "InvoiceDataExchangeProvider.cs");
      expect(existsSync(providerPath)).toBe(true);

      const providerCode = readFileSync(providerPath, "utf-8");
      expect(providerCode).toContain('public string EntityKey => "billing.invoice";');
      expect(providerCode).toContain('"Title"');
      expect(providerCode).toContain('"Amount"');
      expect(providerCode).toContain("DataExchangeFieldDirection.SystemGenerated");
      expect(providerCode).not.toContain('"WebhookSecret"');
      expect(providerCode).not.toContain('"ApiKeyHash"');

      const diCode = readFileSync(join(moduleRoot, "Billing.Infrastructure", "DependencyInjection.cs"), "utf-8");
      expect(diCode).toContain("using Billing.Infrastructure.DataExchange;");
      expect(diCode).toContain("Core.Application.DataExchange.IEntityDataExchangeProvider, InvoiceDataExchangeProvider");

      const seederContent = readFileSync(seederPath, "utf-8");
      expect(seederContent).toContain('"invoices"');
      expect(seederContent).toContain('"import"');
      expect(seederContent).toContain('"export"');

      const listViewPath = join(
        config.paths.frontend.modulesDir,
        "shared",
        "billing",
        "invoice",
        "src",
        "presentation",
        "views",
        "InvoiceListView.tsx",
      );
      expect(existsSync(listViewPath)).toBe(true);
      expect(readFileSync(listViewPath, "utf-8")).toContain('dataExchange: { entityKey: "billing.invoice" },');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
