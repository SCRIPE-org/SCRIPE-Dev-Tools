import { describe, expect, it } from "vitest";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { renderTemplate } from "../src/utils/template-engine.js";
import { createNamingContext } from "../src/utils/naming.js";
import { wireDI } from "../src/generators/backend/feature-wirers.js";
import { generateBackendFeature } from "../src/generators/backend/feature-generator.js";
import { generateBackendModule } from "../src/generators/backend/module-generator.js";
import { parseProperties } from "../src/parsers/property-parser.js";
import { loadConfig } from "../src/config/scripe-config.js";
import { Command } from "commander";
import { registerScaffoldingCommands } from "../src/registrars/scaffolding.js";

const templatesDir = join(dirname(fileURLToPath(import.meta.url)), "..", "templates");
const module = createNamingContext("WorkOrder");
const entity = createNamingContext("WorkOrderLine");
const context = {
  module,
  entity,
  entityTypeModulePrefix: module.name.toLowerCase(),
  lookupDisplayField: "Name",
  lookupSearchProperties: [{ name: "Name", isNullable: false }],
  withNoEntity: false,
};

describe("opt-in entity lookup provider scaffolding", () => {
  it("discloses the small-catalog query-plan limit in both CLI options", () => {
    const program = new Command();
    registerScaffoldingCommands(program);
    for (const commandName of ["new-module", "new-feature"]) {
      const command = program.commands.find((candidate) => candidate.name() === commandName);
      const option = command?.options.find((candidate) => candidate.long === "--lookup-provider");
      expect(option?.description).toContain("small reference catalog");
      expect(option?.description).toContain("scan authorized rows");
    }
  });

  it("preserves the old default: no provider file or DI registration unless selected", () => {
    const di = renderTemplate(templatesDir, "backend/module/InfrastructureDI.cs.hbs", context);
    expect(di).not.toContain("IEntityLookupProvider");
    expect(di).not.toContain("WorkOrderLineEntityLookupProvider");
  });

  it("registers the selected new-module provider against the registered entity key", () => {
    const di = renderTemplate(templatesDir, "backend/module/InfrastructureDI.cs.hbs", {
      ...context,
      lookupProvider: true,
    });
    expect(di).toContain("IEntityLookupProvider, WorkOrderLineEntityLookupProvider");
  });

  it("emits a scoped repository-backed provider with explicit field allowlists and FLS guards", () => {
    const provider = renderTemplate(templatesDir, "backend/feature/FeatureEntityLookupProvider.cs.hbs", context);
    expect(provider).toContain('"workorder.work-order-line"');
    expect(provider).toContain("IEntityLookupProvider");
    expect(provider).toContain("EnforcesScopeInSearchQuery => true");
    expect(provider).toContain("EnforcesFieldVisibilityForResolution => true");
    expect(provider).toContain("GetRestrictedFieldsAsync(\"work-order-lines\"");
    expect(provider).toContain("restricted.Overlaps(SearchFields)");
    expect(provider).toContain("repository.GetLookupPagedAsync(");
    expect(provider).toContain("scope.TenantIds, scope.AllowsPlatformRows");
    expect(provider).toContain("repository.GetLookupByIdAsync(entityId, scope.TenantIds, scope.AllowsPlatformRows, ct)");
    expect(provider).toContain("var (items, totalCount, mayHaveMoreResults)");
    expect(provider).toContain("request.Page, request.PageSize, mayHaveMoreResults");
    expect(provider).toContain("entity.TenantId");
    expect(provider).toContain("IsActive: true");
    expect(provider).not.toContain("entity.IsActive");
    expect(provider).not.toContain("Email");

    const activeProvider = renderTemplate(templatesDir, "backend/feature/FeatureEntityLookupProvider.cs.hbs", {
      ...context,
      lookupHasIsActive: true,
    });
    expect(activeProvider).toContain("nameof(WorkOrderLine.IsActive)");
    expect(activeProvider).toContain("IsActive: entity.IsActive");
    const nullableActiveProvider = renderTemplate(templatesDir, "backend/feature/FeatureEntityLookupProvider.cs.hbs", {
      ...context,
      lookupHasIsActive: true,
      lookupIsActiveNullable: true,
    });
    expect(nullableActiveProvider).toContain("IsActive: entity.IsActive == true");
  });

  it("applies scope before a bounded candidate fetch, then pages deterministically", () => {
    const repository = renderTemplate(templatesDir, "backend/feature/FeatureRepository.cs.hbs", {
      ...context,
      lookupProvider: true,
    });
    const lookupMethod = repository.slice(
      repository.indexOf("GetLookupPagedAsync"),
      repository.indexOf("GetLookupByIdAsync"),
    );
    expect(repository).toContain("int TotalCount, bool MayHaveMoreResults");
    const scope = lookupMethod.indexOf("tenantIds.Contains(e.TenantId.Value)");
    const candidateFetch = lookupMethod.indexOf(".Take(lookupCandidateLimit + 1)");
    expect(scope).toBeGreaterThan(-1);
    expect(scope).toBeLessThan(candidateFetch);
    expect(lookupMethod).toContain("exact authorized tenant list may include hierarchy descendants");
    expect(candidateFetch).toBeGreaterThan(-1);
    expect(lookupMethod).not.toContain("CountAsync(ct)");
    expect(lookupMethod).toContain(".ThenBy(e => e.Id)");
    expect(lookupMethod).toContain("pageSize = Math.Clamp(pageSize, 1, 100)");
    expect(lookupMethod).toContain("lookupCandidateLimit = 500");
    expect(lookupMethod).toContain("mayHaveMoreResults");
    expect(lookupMethod).toContain("candidates.Skip((int)offset).Take(pageSize)");
    expect(lookupMethod.match(/\.IgnoreQueryFilters\(\)/g)).toHaveLength(1);
    expect(lookupMethod).toContain(".Where(e => !e.IsDeleted)");
    expect(repository.slice(0, repository.indexOf("GetLookupPagedAsync"))).toContain("NotDeletedSpec<WorkOrderLine>");
    expect(repository.slice(0, repository.indexOf("GetLookupPagedAsync"))).not.toContain("IgnoreQueryFilters");

    const resolveMethod = repository.slice(repository.indexOf("GetLookupByIdAsync"));
    expect(resolveMethod).toContain(".IgnoreQueryFilters()");
    expect(resolveMethod).toContain(".Where(e => !e.IsDeleted)");
    expect(resolveMethod).toContain("tenantIds.Contains(e.TenantId.Value)");
    expect(resolveMethod.indexOf("tenantIds.Contains(e.TenantId.Value)")).toBeLessThan(
      resolveMethod.indexOf("FirstOrDefaultAsync(e => e.Id == entityId, ct)"),
    );

    const searchSpec = renderTemplate(templatesDir, "backend/feature/FeatureLookupSearchSpec.cs.hbs", {
      ...context,
      lookupSearchProperties: [{ name: "Name", isNullable: false }, { name: "Alias", isNullable: true }],
    });
    expect(searchSpec).toContain("e.Name.ToLower().Contains(_search)");
    expect(searchSpec).toContain("e.Alias != null && e.Alias.ToLower().Contains(_search)");
    expect(searchSpec).not.toContain("Email");
  });

  it("does not add lookup methods or provider code when the option is disabled", () => {
    const repository = renderTemplate(templatesDir, "backend/feature/FeatureRepository.cs.hbs", context);
    const contract = renderTemplate(templatesDir, "backend/feature/FeatureIRepository.cs.hbs", context);
    expect(repository).not.toContain("GetLookupPagedAsync");
    expect(contract).not.toContain("GetLookupPagedAsync");
    const testProject = renderTemplate(templatesDir, "backend/module/Tests.csproj.hbs", { ...context, lookupProvider: false });
    expect(testProject).not.toContain("EntityFrameworkCore.InMemory");
  });

  it("keeps new-module lookup methods optional and scopes the generated Name-only adapter", () => {
    const moduleRepository = renderTemplate(templatesDir, "backend/module/EntityRepository.cs.hbs", {
      ...context,
      lookupProvider: true,
    });
    const moduleContract = renderTemplate(templatesDir, "backend/module/IEntityRepository.cs.hbs", context);
    const moduleSearch = renderTemplate(templatesDir, "backend/module/EntityLookupSearchSpec.cs.hbs", context);
    expect(moduleRepository).toContain("tenantIds.Contains(e.TenantId.Value)");
    expect(moduleRepository).toContain("new WorkOrderLineLookupSearchSpec(search)");
    expect(moduleContract).not.toContain("GetLookupPagedAsync");
    expect(moduleSearch).toContain("e.Name.ToLower().Contains(_search)");
  });

  it("scaffolds behavior checks for authorized scope and FLS rejection only when selected", () => {
    const tests = renderTemplate(templatesDir, "backend/feature/FeatureEntityLookupProviderTests.cs.hbs", {
      ...context,
      lookupSearchProperties: [{ name: "Name" }, { name: "Code" }],
    });
    expect(tests).toContain("Search_pushes_authorized_tenant_scope_to_repository");
    expect(tests).toContain("Provider_declares_both_required_registry_safety_guards");
    expect(tests).toContain("Resolve_pushes_the_exact_authorized_hierarchy_scope_to_repository");
    expect(tests).toContain("Search_passes_platform_scope_without_inventing_tenant_ids");
    expect(tests).toContain("Search_propagates_candidate_truncation_signal");
    expect(tests).toContain("Restricted_search_or_projection_field_stops_before_repository_query");
    expect(tests).toContain("EntityLookupScope.ForTenants([TenantId, ChildTenantId])");
    expect(tests).toContain("ids.SequenceEqual([TenantId, ChildTenantId])");
    expect(tests).toContain("DidNotReceive().GetLookupByIdAsync");
    expect(tests).toContain("nameof(WorkOrderLine.Name), nameof(WorkOrderLine.Code)");
  });

  it("rejects missing owner choices, PII fields and unsupported owner scope before writing", async () => {
    const config = {
      paths: { backend: { modulesDir: "D:/missing-module" }, cli: { templatesDir } },
    } as never;
    const props = parseProperties("TenantId:guid,Name:string:required,Email:string:pii,Notes:string");
    const invoke = (options: Record<string, unknown>) => generateBackendFeature(
      "WorkOrder", "Contact", props, config, true, { lookupProvider: true, ...options } as never,
    );

    await expect(invoke({ lookupSearchFields: ["Name"] })).rejects.toThrow("requires --lookup-display-field");
    await expect(invoke({ lookupDisplayField: "Email", lookupSearchFields: ["Name"] })).rejects.toThrow("non-PII string");
    await expect(generateBackendFeature(
      "WorkOrder", "Contact", parseProperties("TenantId:guid,Name:string:required,IsActive:string"), config, true,
      { lookupProvider: true, lookupDisplayField: "Name", lookupSearchFields: ["Name"] },
    )).rejects.toThrow("IsActive must be a boolean");
    await expect(invoke({ lookupDisplayField: "Name", lookupSearchFields: ["Email"] })).rejects.toThrow("non-PII string");
    await expect(generateBackendFeature(
      "WorkOrder", "Contact", props, config, true,
      { lookupProvider: true, lookupDisplayField: "Name", lookupSearchFields: ["Name"],
        blueprintEntity: { security: { rowFilter: "OwnerOnly" } } as never },
    )).rejects.toThrow("supports tenant scope only");
    await expect(generateBackendFeature(
      "WorkOrder", "CreatePayment", props, config, true,
      { blueprintEntity: { security: { idempotent: true } } as never },
    )).rejects.toThrow("no module-owned receipt/fingerprint contract");
    await expect(generateBackendModule("WorkOrder", config, true, {
      blueprint: { module: { name: "WorkOrder" }, entities: [{ name: "Payment", security: { idempotent: true } }] } as never,
    })).rejects.toThrow("no module-owned receipt/fingerprint contract");
    const controller = renderTemplate(templatesDir, "backend/feature/FeatureController.cs.hbs", {
      ...context,
      idempotent: true,
    });
    expect(controller).not.toContain("IdempotentEndpoint");
  });

  it("refuses exact-scope lookup generation when the existing DbContext declares custom query filters", async () => {
    const root = mkdtempSync(join(tmpdir(), "scripe-lookup-custom-filter-"));
    try {
      const config = loadConfig();
      config.paths.backend.root = join(root, "backend");
      config.paths.backend.modulesDir = join(config.paths.backend.root, "src", "Modules");
      config.paths.cli.templatesDir = templatesDir;
      const dbContextDir = join(config.paths.backend.modulesDir, module.name, `${module.name}.Infrastructure`, "Persistence");
      mkdirSync(dbContextDir, { recursive: true });
      writeFileSync(join(dbContextDir, `${module.name}DbContext.cs`),
        "modelBuilder.Entity<Existing>().HasQueryFilter(row => row.IsActive);\n");

      await expect(generateBackendFeature(
        module.name,
        "Contact",
        parseProperties("TenantId:guid,Name:string:required"),
        config,
        false,
        { lookupProvider: true, lookupDisplayField: "Name", lookupSearchFields: ["Name"] },
      )).rejects.toThrow("cannot bypass custom DbContext query filters");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("wires an added-feature provider once in an existing module", () => {
    const root = mkdtempSync(join(tmpdir(), "scripe-foundations-provider-"));
    try {
      const diPath = join(root, "DependencyInjection.cs");
      writeFileSync(diPath, [
        "namespace WorkOrder.Infrastructure;",
        "public static class DependencyInjection {",
        "    public static IServiceCollection AddModule(IServiceCollection services) {",
        "        services.AddScoped<IExistingRepository, ExistingRepository>();",
        "        return services;",
        "    }",
        "}",
      ].join("\n"));

      wireDI(root, module, entity, true);
      wireDI(root, module, entity, true);
      const di = readFileSync(diPath, "utf-8");
      expect(di.match(/IEntityLookupProvider, WorkOrderLineEntityLookupProvider/g)).toHaveLength(1);
      expect(di).toContain("using WorkOrder.Application.Services;");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("generates the selected feature files into a disposable project fixture", async () => {
    const root = mkdtempSync(join(tmpdir(), "scripe-lookup-generated-fixture-"));
    try {
      const config = loadConfig();
      config.paths.backend.root = join(root, "backend");
      config.paths.backend.modulesDir = join(root, "backend", "src", "Modules");
      config.paths.backend.hostDir = join(root, "backend", "src", "Host", "API");
      config.paths.cli.templatesDir = templatesDir;
      const moduleRoot = join(config.paths.backend.modulesDir, module.name);
      const infraRoot = join(moduleRoot, `${module.name}.Infrastructure`);
      const appRoot = join(moduleRoot, `${module.name}.Application`);
      const testsRoot = join(config.paths.backend.root, "tests", `${module.name}.Application.Tests`);
      mkdirSync(join(infraRoot, "Persistence"), { recursive: true });
      mkdirSync(appRoot, { recursive: true });
      mkdirSync(testsRoot, { recursive: true });
      writeFileSync(join(testsRoot, `${module.name}.Application.Tests.csproj`), `<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net10.0</TargetFramework></PropertyGroup><ItemGroup><PackageReference Include="Microsoft.EntityFrameworkCore.InMemory" Version="10.0.1" /></ItemGroup></Project>`);
      writeFileSync(join(infraRoot, `${module.name}.Infrastructure.csproj`), `<Project Sdk="Microsoft.NET.Sdk"><ItemGroup><PackageReference Include="Microsoft.EntityFrameworkCore.SqlServer" Version="10.0.12" /></ItemGroup></Project>`);
      writeFileSync(join(infraRoot, "Persistence", `${module.name}DbContext.cs`),
        `using Microsoft.EntityFrameworkCore;\nnamespace ${module.name}.Infrastructure.Persistence;\npublic sealed class ${module.name}DbContext(DbContextOptions<${module.name}DbContext> options) : DbContext(options) { public DbSet<Existing> Existings => Set<Existing>(); }\n`);
      writeFileSync(join(infraRoot, "DependencyInjection.cs"),
        `using Microsoft.Extensions.DependencyInjection;\nnamespace ${module.name}.Infrastructure;\npublic static class DependencyInjection { public static IServiceCollection Add${module.name}Module(IServiceCollection services) { return services; } }\n`);
      writeFileSync(join(appRoot, "DependencyInjection.cs"),
        `using Microsoft.Extensions.DependencyInjection;\nnamespace ${module.name}.Application;\npublic static class DependencyInjection { public static IServiceCollection Add${module.name}Application(this IServiceCollection services) { return services; } }\n`);

      await generateBackendFeature(
        module.name,
        entity.name,
        parseProperties("TenantId:guid,Name:string:required,Alias:string?"),
        config,
        false,
        { lookupProvider: true, lookupDisplayField: "Name", lookupSearchFields: ["Name", "Alias"] },
      );

      const providerPath = join(config.paths.backend.modulesDir, module.name, `${module.name}.Application`, "Services", `${entity.name}EntityLookupProvider.cs`);
      const repoPath = join(config.paths.backend.modulesDir, module.name, `${module.name}.Infrastructure`, "Persistence", "Repositories", `${entity.name}Repository.cs`);
      const testPath = join(config.paths.backend.root, "tests", `${module.name}.Application.Tests`, "Services", `${entity.name}EntityLookupProviderTests.cs`);
      const repositoryTestPath = join(config.paths.backend.root, "tests", `${module.name}.Application.Tests`, "Persistence", `${entity.name}LookupRepositoryScopeTests.cs`);
      const infraDiPath = join(infraRoot, "DependencyInjection.cs");
      const provider = readFileSync(providerPath, "utf-8");
      const repository = readFileSync(repoPath, "utf-8");
      expect(provider).toContain("nameof(WorkOrderLine.Name)");
      expect(provider).toContain("nameof(WorkOrderLine.Alias)");
      expect(provider).not.toContain("nameof(.Name)");
      expect(provider).toContain("restricted.Overlaps(SearchFields)");
      expect(provider).toContain("GetLookupPagedAsync");
      expect(repository).toContain("tenantIds.Contains(e.TenantId.Value)");
      expect(repository).toContain("WorkOrderLineLookupSearchSpec");
      expect(repository).toContain("lookupCandidateLimit = 500");
      expect(repository).toContain("Take(lookupCandidateLimit + 1)");
      const generatedLookupMethod = repository.slice(repository.indexOf("GetLookupPagedAsync"));
      expect(generatedLookupMethod).not.toContain("CountAsync(ct)");
      expect(readFileSync(infraDiPath, "utf-8")).toContain("IEntityLookupProvider, WorkOrderLineEntityLookupProvider");
      expect(readFileSync(testPath, "utf-8")).toContain("Restricted_search_or_projection_field_stops_before_repository_query");
      const repositoryTest = readFileSync(repositoryTestPath, "utf-8");
      expect(repositoryTest).toContain("Lookup_page_and_resolution_include_only_non_deleted_rows_in_exact_scope");
      expect(repositoryTest).toContain("Platform_scope_returns_only_non_deleted_platform_rows");
      expect(readFileSync(join(testsRoot, `${module.name}.Application.Tests.csproj`), "utf-8")).toContain("EntityFrameworkCore.InMemory");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("generates the selected Name-only provider in a new-module fixture", async () => {
    const root = mkdtempSync(join(tmpdir(), "scripe-lookup-new-module-"));
    try {
      const config = loadConfig();
      config.paths.backend.root = join(root, "backend");
      config.paths.backend.modulesDir = join(root, "backend", "src", "Modules");
      config.paths.backend.hostDir = join(root, "backend", "src", "Host", "API");
      config.paths.backend.solutionFile = join(root, "backend", "SCRIPE-Backend.slnx");
      config.paths.backend.apiCsproj = join(config.paths.backend.hostDir, "API.csproj");
      config.paths.backend.moduleRegistrationCs = join(config.paths.backend.hostDir, "ModuleRegistration.cs");
      config.paths.cli.templatesDir = templatesDir;

      await generateBackendModule("Inventory", config, false, { lookupProvider: true, entityName: "Asset" });

      const moduleRoot = join(config.paths.backend.modulesDir, "Inventory");
      const providerPath = join(moduleRoot, "Inventory.Application", "Services", "AssetEntityLookupProvider.cs");
      const repositoryPath = join(moduleRoot, "Inventory.Infrastructure", "Persistence", "Repositories", "AssetRepository.cs");
      const testPath = join(config.paths.backend.root, "tests", "Inventory.Application.Tests", "Services", "AssetEntityLookupProviderTests.cs");
      const repositoryTestPath = join(config.paths.backend.root, "tests", "Inventory.Application.Tests", "Persistence", "AssetLookupRepositoryScopeTests.cs");
      expect(readFileSync(providerPath, "utf-8")).toContain("nameof(Asset.Name)");
      expect(readFileSync(providerPath, "utf-8")).not.toContain("nameof(.Name)");
      expect(readFileSync(repositoryPath, "utf-8")).toContain("GetLookupPagedAsync");
      expect(readFileSync(testPath, "utf-8")).toContain("Search_pushes_authorized_tenant_scope_to_repository");
      const repositoryTest = readFileSync(repositoryTestPath, "utf-8");
      expect(repositoryTest).toContain("Lookup_page_and_resolution_include_only_non_deleted_rows_in_exact_scope");
      expect(repositoryTest).toContain("new AssetRepository(context)");
      const testsProject = readFileSync(join(config.paths.backend.root, "tests", "Inventory.Application.Tests", "Inventory.Application.Tests.csproj"), "utf-8");
      expect(testsProject).toContain("Microsoft.EntityFrameworkCore.InMemory");
      expect(testsProject).toContain("Inventory.Infrastructure.csproj");
      expect(testsProject).toContain("Version=\"10.0.12\"");
      expect(readFileSync(join(moduleRoot, "Inventory.Infrastructure", "DependencyInjection.cs"), "utf-8"))
        .toContain("IEntityLookupProvider, AssetEntityLookupProvider");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
