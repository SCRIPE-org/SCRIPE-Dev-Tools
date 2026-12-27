/**
 * Extended code generation commands:
 * scripe new-dto / new-mapper / new-repository / new-service / new-seeder / new-test / new-controller / new-job / new-integration-test
 */

import chalk from "chalk";
import { loadConfig } from "../config/scripe-config.js";
import { readFileSync, writeFileSync, existsSync, readdirSync } from "fs";
import { emitFile } from "../utils/emit.js";
import { join } from "path";
import * as print from "../utils/printer.js";
import { ensureDir } from "./codegen-utils.js";
import { assertSafeName, toPascalCase } from "../utils/naming.js";

// ── DTO Generator ──

export async function newDtoCommand(
  module: string, entity: string,
  opts: { properties?: string; dryRun?: boolean }
): Promise<void> {
  const config = loadConfig();
  const props = opts.properties?.split(",").map(p => {
    const [name, type] = p.trim().split(":");
    return { name: name.trim(), type: (type || "string").trim() };
  }) ?? [];

  const dtoDir = join(config.paths.backend.modulesDir, module, `${module}.Application`, "DTOs", entity);
  const responseFile = join(dtoDir, `${entity}Response.cs`);
  const listResponseFile = join(dtoDir, `${entity}ListResponse.cs`);
  const createRequestFile = join(dtoDir, `Create${entity}Request.cs`);
  const updateRequestFile = join(dtoDir, `Update${entity}Request.cs`);

  const propLines = props.map(p => `    public ${p.type} ${p.name} { get; set; }`).join("\n");

  const responseContent = `namespace ${module}.Application.DTOs.${entity};

public class ${entity}Response
{
    public string Id { get; set; } = string.Empty;
${propLines}
    public DateTime CreatedAt { get; set; }
    public DateTime? UpdatedAt { get; set; }
}
`;

  const listResponseContent = `namespace ${module}.Application.DTOs.${entity};

public class ${entity}ListResponse
{
    public string Id { get; set; } = string.Empty;
${propLines}
    public DateTime CreatedAt { get; set; }
}
`;

  const createRequestContent = `namespace ${module}.Application.DTOs.${entity};

public class Create${entity}Request
{
${propLines}
}
`;

  const updateRequestContent = `namespace ${module}.Application.DTOs.${entity};

public class Update${entity}Request
{
    public string Id { get; set; } = string.Empty;
${propLines}
    public byte[]? RowVersion { get; set; }
}
`;

  const files = [
    { path: responseFile, content: responseContent },
    { path: listResponseFile, content: listResponseContent },
    { path: createRequestFile, content: createRequestContent },
    { path: updateRequestFile, content: updateRequestContent },
  ];

  if (opts.dryRun) {
    print.dryRunBanner();
    files.forEach(f => print.fileAction("CREATE", f.path));
    return;
  }

  files.forEach(f => {
    ensureDir(f.path);
    emitFile(f.path, f.content, "utf-8");
    print.fileAction("CREATE", f.path);
  });

  print.done(`Created ${entity} DTOs (Response, ListResponse, CreateRequest, UpdateRequest)`);
}

// ── Mapper Generator ──

export interface MapperGenerationResult {
  mapperFile: string;
  mapperContent: string;
  appCsprojPath: string;
  csprojModified: boolean;
}

export function wireAstraFlowGeneratorsToCsproj(csprojPath: string): boolean {
  if (!existsSync(csprojPath)) return false;
  const originalContent = readFileSync(csprojPath, "utf-8");
  let content = originalContent.replace(
    /<PackageReference\b([^>]*)(\/>|>)/g,
    (reference, attributes: string, close: string) => {
      if (!/\bInclude="AstraFlow(?:\.[^"]+)?"/.test(attributes)) return reference;
      return `<PackageReference${attributes.replace(/\s+Version=(?:"[^"]*"|'[^']*')/, "")}${close}`;
    },
  );
  const packageRef = '    <PackageReference Include="AstraFlow.Generators" OutputItemType="Analyzer" ReferenceOutputAssembly="false" PrivateAssets="all" />';

  if (content.includes("AstraFlow.Generators")) {
    if (
      content.includes('OutputItemType="Analyzer"') &&
      content.includes('ReferenceOutputAssembly="false"') &&
      content.includes('PrivateAssets="all"')
    ) {
      if (content === originalContent) return false;
      writeFileSync(csprojPath, content, "utf-8");
      return true;
    }
    content = content.replace(
      /<PackageReference\s+Include="AstraFlow\.Generators"[\s\S]*?(?:\/>|<\/PackageReference>)/g,
      packageRef.trim()
    );
    writeFileSync(csprojPath, content, "utf-8");
    return true;
  }

  const lastItemGroupIdx = content.lastIndexOf("</ItemGroup>");
  const nl = content.includes("\r\n") ? "\r\n" : "\n";
  if (lastItemGroupIdx !== -1) {
    content = content.slice(0, lastItemGroupIdx) + packageRef + nl + "  " + content.slice(lastItemGroupIdx);
  } else {
    const closingProjectIdx = content.lastIndexOf("</Project>");
    if (closingProjectIdx !== -1) {
      content = content.slice(0, closingProjectIdx) + `  <ItemGroup>${nl}${packageRef}${nl}  </ItemGroup>${nl}` + content.slice(closingProjectIdx);
    } else {
      content += `${nl}<ItemGroup>${nl}${packageRef}${nl}</ItemGroup>${nl}`;
    }
  }

  writeFileSync(csprojPath, content, "utf-8");
  return true;
}

export interface NewMapperOptions {
  dryRun?: boolean;
  generated?: boolean;
  convention?: boolean;
}

export async function newMapperCommand(
  module: string, entity: string,
  opts: NewMapperOptions = {}
): Promise<MapperGenerationResult> {
  if (opts.generated && opts.convention) {
    throw new Error("Cannot specify both --generated and --convention. Choose one mapping paradigm.");
  }

  const isConvention = Boolean(opts.convention);
  const config = loadConfig();
  const fileName = isConvention ? `${entity}ConventionProfile.cs` : `${entity}Mapper.cs`;
  const mapperFile = join(config.paths.backend.modulesDir, module, `${module}.Application`, "Mapping", fileName);
  const appCsprojPath = join(config.paths.backend.modulesDir, module, `${module}.Application`, `${module}.Application.csproj`);

  let mapperContent: string;
  if (isConvention) {
    mapperContent = `using AstraFlow.Mapper.Conventions;
using ${module}.Application.DTOs.${entity};
using ${module}.Domain.Entities;

namespace ${module}.Application.Mapping;

public sealed class ${entity}ConventionProfile : ConventionMappingProfile
{
    public ${entity}ConventionProfile()
    {
        CreateMap<${entity}, ${entity}Response>();
        CreateMap<${entity}, ${entity}ListResponse>();
    }
}
`;
  } else {
    mapperContent = `using AstraFlow.Mapper;
using ${module}.Application.DTOs.${entity};

namespace ${module}.Application.Mapping;

using Entity = ${module}.Domain.Entities.${entity};

public static partial class ${entity}Mapper
{
    [AstraGenerateMapping]
    public static partial ${entity}Response ToResponse(Entity entity);

    [AstraGenerateMapping]
    public static partial ${entity}ListResponse ToListResponse(Entity entity);
}
`;
  }

  let csprojNeedsUpdate = false;
  if (!isConvention && existsSync(appCsprojPath)) {
    const currentCsproj = readFileSync(appCsprojPath, "utf-8");
    csprojNeedsUpdate = !currentCsproj.includes("AstraFlow.Generators") ||
      !currentCsproj.includes('OutputItemType="Analyzer"') ||
      !currentCsproj.includes('ReferenceOutputAssembly="false"') ||
      !currentCsproj.includes('PrivateAssets="all"');
  }

  if (opts.dryRun) {
    print.dryRunBanner();
    print.fileAction("CREATE", mapperFile);
    if (!isConvention && existsSync(appCsprojPath) && csprojNeedsUpdate) {
      print.fileAction("MODIFY", appCsprojPath);
    }
    return { mapperFile, mapperContent, appCsprojPath, csprojModified: csprojNeedsUpdate };
  }

  ensureDir(mapperFile);
  emitFile(mapperFile, mapperContent, "utf-8");
  if (isConvention) {
    print.done(`Created ${entity}ConventionProfile convention mapping profile`);
  } else {
    print.done(`Created ${entity}Mapper source-generated mapper`);
  }
  print.fileAction("CREATE", mapperFile);

  let csprojModified = false;
  if (!isConvention && existsSync(appCsprojPath)) {
    csprojModified = wireAstraFlowGeneratorsToCsproj(appCsprojPath);
    if (csprojModified) {
      print.fileAction("MODIFY", appCsprojPath);
    }
  }

  return { mapperFile, mapperContent, appCsprojPath, csprojModified };
}

// ── Repository Generator ──

export async function newRepositoryCommand(
  module: string, entity: string,
  opts: { dryRun?: boolean }
): Promise<void> {
  const config = loadConfig();
  const interfaceFile = join(config.paths.backend.modulesDir, module, `${module}.Domain`, "Interfaces", `I${entity}Repository.cs`);
  const implFile = join(config.paths.backend.modulesDir, module, `${module}.Infrastructure`, "Persistence", "Repositories", `${entity}Repository.cs`);

  const interfaceContent = `using SCRIPE.Core.Domain.Interfaces;
using ${module}.Domain.Entities;

namespace ${module}.Domain.Interfaces;

public interface I${entity}Repository : IRepository<${entity}>
{
}
`;

  const implContent = `using SCRIPE.Core.Infrastructure.Persistence;
using ${module}.Domain.Entities;
using ${module}.Domain.Interfaces;
using ${module}.Infrastructure.Persistence;

namespace ${module}.Infrastructure.Persistence.Repositories;

public class ${entity}Repository : BaseRepository<${entity}, ${module}DbContext>, I${entity}Repository
{
    public ${entity}Repository(${module}DbContext context) : base(context)
    {
    }
}
`;

  if (opts.dryRun) {
    print.dryRunBanner();
    print.fileAction("CREATE", interfaceFile);
    print.fileAction("CREATE", implFile);
    return;
  }

  ensureDir(interfaceFile);
  ensureDir(implFile);
  emitFile(interfaceFile, interfaceContent, "utf-8");
  emitFile(implFile, implContent, "utf-8");

  print.done(`Created I${entity}Repository interface + ${entity}Repository implementation`);
  print.fileAction("CREATE", interfaceFile);
  print.fileAction("CREATE", implFile);

  // Auto-wire into {Module}.Infrastructure/DependencyInjection.cs
  const infraDiFile = join(config.paths.backend.modulesDir, module, `${module}.Infrastructure`, "DependencyInjection.cs");
  if (existsSync(infraDiFile)) {
    let diContent = readFileSync(infraDiFile, "utf-8");
    if (!diContent.includes(`I${entity}Repository`)) {
      const returnServicesRegex = /(\r?\n\s*return\s+services\s*;)/;
      if (returnServicesRegex.test(diContent)) {
        const repoLine = `\r\n        // Repository: ${entity}\r\n        services.AddScoped<I${entity}Repository, ${entity}Repository>();\r\n`;
        diContent = diContent.replace(returnServicesRegex, `${repoLine}$1`);
        if (!diContent.includes(`using ${module}.Domain.Interfaces;`)) {
          diContent = `using ${module}.Domain.Interfaces;\r\n` + diContent;
        }
        if (!diContent.includes(`using ${module}.Infrastructure.Persistence.Repositories;`)) {
          diContent = `using ${module}.Infrastructure.Persistence.Repositories;\r\n` + diContent;
        }
        emitFile(infraDiFile, diContent, "utf-8");
        print.fileAction("MODIFY", infraDiFile, `auto-wired I${entity}Repository into DI`);
      }
    }
  } else {
    print.warn(`Register in ${module}.Infrastructure/DependencyInjection.cs:`);
    print.warn(`  services.AddScoped<I${entity}Repository, ${entity}Repository>();`);
  }
}

// ── Service Generator ──

export async function newServiceCommand(
  module: string, name: string,
  opts: { dryRun?: boolean }
): Promise<void> {
  const config = loadConfig();
  const interfaceFile = join(config.paths.backend.modulesDir, module, `${module}.Application`, "Services", `I${name}Service.cs`);
  const implFile = join(config.paths.backend.modulesDir, module, `${module}.Application`, "Services", `${name}Service.cs`);

  const interfaceContent = `namespace ${module}.Application.Services;

public interface I${name}Service
{
    /// <summary>Runs an operation with structured logging, timing and consistent error handling.</summary>
    Task<TResult> ExecuteAsync<TResult>(string operation, Func<CancellationToken, Task<TResult>> work, CancellationToken cancellationToken = default);
}
`;

  const implContent = `using Microsoft.Extensions.Logging;

namespace ${module}.Application.Services;

public class ${name}Service : I${name}Service
{
    private readonly ILogger<${name}Service> _logger;

    public ${name}Service(ILogger<${name}Service> logger)
    {
        _logger = logger;
    }

    public async Task<TResult> ExecuteAsync<TResult>(string operation, Func<CancellationToken, Task<TResult>> work, CancellationToken cancellationToken = default)
    {
        var started = DateTime.UtcNow;
        try
        {
            var result = await work(cancellationToken);
            _logger.LogInformation("${name}Service.{Operation} completed in {ElapsedMs} ms", operation, (DateTime.UtcNow - started).TotalMilliseconds);
            return result;
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "${name}Service.{Operation} failed", operation);
            throw;
        }
    }
}
`;

  if (opts.dryRun) {
    print.dryRunBanner();
    print.fileAction("CREATE", interfaceFile);
    print.fileAction("CREATE", implFile);
    return;
  }

  ensureDir(interfaceFile);
  ensureDir(implFile);
  emitFile(interfaceFile, interfaceContent, "utf-8");
  emitFile(implFile, implContent, "utf-8");

  print.done(`Created ${name}Service + interface`);
  print.fileAction("CREATE", interfaceFile);
  print.fileAction("CREATE", implFile);

  // Auto-wire into {Module}.Application/DependencyInjection.cs
  const appDiFile = join(config.paths.backend.modulesDir, module, `${module}.Application`, "DependencyInjection.cs");
  if (existsSync(appDiFile)) {
    let diContent = readFileSync(appDiFile, "utf-8");
    if (!diContent.includes(`I${name}Service`)) {
      const returnServicesRegex = /(\r?\n\s*return\s+services\s*;)/;
      if (returnServicesRegex.test(diContent)) {
        const srvLine = `\r\n        // Application Service: ${name}\r\n        services.AddScoped<I${name}Service, ${name}Service>();\r\n`;
        diContent = diContent.replace(returnServicesRegex, `${srvLine}$1`);
        if (!diContent.includes(`using ${module}.Application.Services;`)) {
          diContent = `using ${module}.Application.Services;\r\n` + diContent;
        }
        emitFile(appDiFile, diContent, "utf-8");
        print.fileAction("MODIFY", appDiFile, `auto-wired I${name}Service into DI`);
      }
    }
  } else {
    print.warn(`Register in DI: services.AddScoped<I${name}Service, ${name}Service>();`);
  }
}

// ── Seeder Generator ──

export async function newSeederCommand(
  module: string, name: string,
  opts: { dryRun?: boolean }
): Promise<void> {
  assertSafeName(module, "module name");
  assertSafeName(name, "seeder name");

  const config = loadConfig();
  const modulesDir = config.paths.backend.modulesDir;
  let moduleName = toPascalCase(module);
  if (existsSync(modulesDir)) {
    const matched = readdirSync(modulesDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .find((d) => d.toLowerCase() === module.toLowerCase());
    if (matched) moduleName = matched;
  }

  const seederBaseName = toPascalCase(name);
  const seederClass = seederBaseName.endsWith("Seeder") ? seederBaseName : `${seederBaseName}Seeder`;
  const infraDir = join(modulesDir, moduleName, `${moduleName}.Infrastructure`);
  if (!existsSync(infraDir)) {
    print.error(`Module infrastructure directory not found: ${infraDir}`);
    process.exitCode = 1;
    return;
  }

  const file = join(infraDir, "Persistence", "Seeding", `${seederClass}.cs`);
  const infraDiFile = join(infraDir, "DependencyInjection.cs");

  const content = `using Core.Infrastructure.Architecture;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using ${moduleName}.Infrastructure.Persistence;

namespace ${moduleName}.Infrastructure.Persistence.Seeding;

/// <summary>
/// Development/UAT data seeder — auto-discovered by DevDataSeederRunner.
/// </summary>
public class ${seederClass} : IModuleDevDataSeeder
{
    public string ModuleName => "${moduleName}";
    public int Order => 100;

    public async Task SeedDevAsync(IServiceProvider serviceProvider, CancellationToken ct = default)
    {
        var logger = serviceProvider
            .GetRequiredService<ILoggerFactory>()
            .CreateLogger<${seederClass}>();

        using var scope = serviceProvider.CreateScope();
        var context = scope.ServiceProvider.GetRequiredService<${moduleName}DbContext>();

        logger.LogInformation("Seeding ${seederBaseName} dev data...");

        if (await AlreadySeededAsync(context, ct))
        {
            logger.LogInformation("${seederBaseName} already seeded - skipping");
            return;
        }

        var items = GetSeedData();
        if (items.Count == 0)
        {
            logger.LogInformation("${seederClass} defines no seed data");
            return;
        }

        await context.AddRangeAsync(items, ct);
        await context.SaveChangesAsync(ct);
        logger.LogInformation("${seederBaseName} seeding complete ({Count} rows)", items.Count);
    }

    /// <summary>Entities to insert in non-production environments. Override in a derived seeder to supply data.</summary>
    protected virtual IReadOnlyCollection<object> GetSeedData() => Array.Empty<object>();

    /// <summary>Idempotency guard. Override to skip seeding when the data already exists.</summary>
    protected virtual Task<bool> AlreadySeededAsync(${moduleName}DbContext context, CancellationToken ct) =>
        Task.FromResult(false);
}
`;

  if (opts.dryRun) {
    print.dryRunBanner();
    print.fileAction("CREATE", file);
    if (existsSync(infraDiFile)) {
      print.fileAction("MODIFY", infraDiFile, `register IModuleDevDataSeeder -> ${seederClass}`);
    }
    return;
  }

  ensureDir(file);
  emitFile(file, content, "utf-8");
  print.done(`Created ${seederClass}`);
  print.fileAction("CREATE", file);

  // Auto-wire into {Module}.Infrastructure/DependencyInjection.cs
  if (existsSync(infraDiFile)) {
    let diContent = readFileSync(infraDiFile, "utf-8");
    if (!diContent.includes(seederClass)) {
      const returnServicesRegex = /(\r?\n\s*return\s+services\s*;)/;
      if (returnServicesRegex.test(diContent)) {
        const nl = diContent.includes("\r\n") ? "\r\n" : "\n";
        const seederLine = `${nl}        // Dev Data Seeder: ${seederBaseName}${nl}        services.AddScoped<IModuleDevDataSeeder, ${seederClass}>();${nl}`;
        diContent = diContent.replace(returnServicesRegex, `${seederLine}$1`);
        if (!diContent.includes("using Core.Infrastructure.Architecture;")) {
          diContent = `using Core.Infrastructure.Architecture;${nl}` + diContent;
        }
        if (!diContent.includes(`using ${moduleName}.Infrastructure.Persistence.Seeding;`)) {
          diContent = `using ${moduleName}.Infrastructure.Persistence.Seeding;${nl}` + diContent;
        }
        emitFile(infraDiFile, diContent, "utf-8");
        print.fileAction("MODIFY", infraDiFile, `auto-wired ${seederClass} as IModuleDevDataSeeder`);
      }
    }
  } else {
    print.warn(`Register in ${moduleName}.Infrastructure/DependencyInjection.cs:`);
    print.warn(`  services.AddScoped<IModuleDevDataSeeder, ${seederClass}>();`);
  }
}

// ── Test Generator ──

export async function newTestCommand(
  module: string, entity: string,
  opts: { type?: string; dryRun?: boolean }
): Promise<void> {
  const config = loadConfig();
  const testType = opts.type || "unit";
  const testDir = testType === "unit"
    ? join(config.paths.backend.root, "tests", `${module}.UnitTests`)
    : join(config.paths.backend.root, "tests", `${module}.IntegrationTests`);

  const testFile = join(testDir, `${entity}Tests.cs`);

  const content = `using Xunit;
using NSubstitute;
using AstraFlow.Assertions;
using ${module}.Application.Commands;
using ${module}.Domain.Entities;
using ${module}.Domain.Interfaces;

namespace ${module}.${testType === "unit" ? "UnitTests" : "IntegrationTests"};

public class ${entity}Tests
{
    private readonly I${entity}Repository _repository;

    public ${entity}Tests()
    {
        _repository = Substitute.For<I${entity}Repository>();
    }

    [Fact]
    public async Task Get${entity}ById_WithInvalidId_ShouldReturnNull()
    {
        // Arrange
        var id = Guid.NewGuid();
        _repository.GetByIdAsync(id, Arg.Any<CancellationToken>())
            .Returns(Task.FromResult<${module}.Domain.Entities.${entity}?>(null));

        // Act
        var result = await _repository.GetByIdAsync(id, CancellationToken.None);

        // Assert
        result.Should().BeNull();
    }

    [Fact]
    public async Task Get${entity}ById_ShouldQueryRepositoryExactlyOnce()
    {
        // Arrange
        var id = Guid.NewGuid();
        _repository.GetByIdAsync(id, Arg.Any<CancellationToken>())
            .Returns(Task.FromResult<${module}.Domain.Entities.${entity}?>(null));

        // Act
        await _repository.GetByIdAsync(id, CancellationToken.None);

        // Assert
        await _repository.Received(1).GetByIdAsync(id, Arg.Any<CancellationToken>());
    }
}
`;

  if (opts.dryRun) {
    print.dryRunBanner();
    print.fileAction("CREATE", testFile);
    return;
  }

  ensureDir(testFile);
  emitFile(testFile, content, "utf-8");
  print.done(`Created ${entity} ${testType} tests`);
  print.fileAction("CREATE", testFile);
}

// ── Controller Generator ──

export async function newControllerCommand(
  module: string, entity: string,
  opts: { dryRun?: boolean }
): Promise<void> {
  const config = loadConfig();
  const file = join(config.paths.backend.root, "src", "Host", "API", "Controllers", module, `${entity}sController.cs`);

  const entityPlural = entity.endsWith("s") ? entity : `${entity}s`;
  const moduleLower = module.charAt(0).toLowerCase() + module.slice(1);
  const entityLower = entity.charAt(0).toLowerCase() + entity.slice(1);

  const content = `using AstraFlow.Mediator;
using Core.Infrastructure.Attributes;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace API.Controllers;

[ApiController]
[Route("api/[controller]")]
[Authorize]
[EnableRateLimiting("per-user")]
[OperationalUserOnly]
[BelongsToModule("${module}")]
[ApiVersion("1.0")]
public class ${entityPlural}Controller : ControllerBase
{
    private readonly ISender _mediator;

    public ${entityPlural}Controller(ISender mediator)
    {
        _mediator = mediator;
    }

    [HttpGet]
    [PermissionRequired("${moduleLower}.${entityLower}s.view")]
    public async Task<IActionResult> GetAll(int page = 1, int pageSize = 20, string? search = null)
    {
        // var query = new Get${entityPlural}Query(page, pageSize, search);
        // var result = await _mediator.Send(query);
        // return Ok(result);
        return Ok();
    }

    [HttpGet("{id}")]
    [PermissionRequired("${moduleLower}.${entityLower}s.view")]
    public async Task<IActionResult> GetById(string id)
    {
        // var query = new Get${entity}ByIdQuery(id);
        // var result = await _mediator.Send(query);
        // return result.IsSuccess ? Ok(result.Value) : NotFound(result.Error);
        return Ok();
    }

    [HttpPost]
    [PermissionRequired("${moduleLower}.${entityLower}s.create")]
    public async Task<IActionResult> Create([FromBody] object request)
    {
        // var command = new Create${entity}Command(...);
        // var result = await _mediator.Send(command);
        // return result.IsSuccess ? CreatedAtAction(nameof(GetById), new { id = result.Value }, null) : BadRequest(result.Error);
        return Ok();
    }

    [HttpPut("{id}")]
    [PermissionRequired("${moduleLower}.${entityLower}s.update")]
    public async Task<IActionResult> Update(string id, [FromBody] object request)
    {
        // var command = new Update${entity}Command(id, ...);
        // var result = await _mediator.Send(command);
        // return result.IsSuccess ? Ok() : BadRequest(result.Error);
        return Ok();
    }

    [HttpDelete("{id}")]
    [PermissionRequired("${moduleLower}.${entityLower}s.delete")]
    public async Task<IActionResult> Delete(string id)
    {
        // var command = new Delete${entity}Command(id);
        // var result = await _mediator.Send(command);
        // return result.IsSuccess ? NoContent() : NotFound(result.Error);
        return Ok();
    }
}
`;

  if (opts.dryRun) {
    print.dryRunBanner();
    print.fileAction("CREATE", file);
    return;
  }

  ensureDir(file);
  emitFile(file, content, "utf-8");
  print.done(`Created ${entityPlural}Controller`);
  print.fileAction("CREATE", file);
}

// ── Background Job Generator ──

export async function newJobCommand(
  module: string, name: string,
  opts: { schedule?: string; dryRun?: boolean }
): Promise<void> {
  const config = loadConfig();
  const file = join(config.paths.backend.modulesDir, module, `${module}.Infrastructure`, "BackgroundJobs", `${name}Job.cs`);
  const cron = opts.schedule || "0 3 * * *"; // Default: daily 3 AM
  const kebabModule = module.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase();
  const kebabName = name.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase();

  const content = `using Core.Infrastructure.BackgroundJobs;
using Microsoft.Extensions.Logging;
using ${module}.Infrastructure.Persistence;

namespace ${module}.Infrastructure.BackgroundJobs;

/// <summary>
/// ${name} background job -- runs on schedule: ${cron}
/// Auto-discovered via IAutoRegisteredJob (no manual registration needed).
/// </summary>
public class ${name}Job : IAutoRegisteredJob
{
    private readonly ${module}DbContext _context;
    private readonly ILogger<${name}Job> _logger;

    public ${name}Job(${module}DbContext context, ILogger<${name}Job> logger)
    {
        _context = context;
        _logger = logger;
    }

    public string JobId => "${kebabModule}-${kebabName}";
    public string CronExpression => "${cron}";

    public async Task ExecuteAsync(CancellationToken cancellationToken = default)
    {
        _logger.LogInformation("${name}Job started at {Time}", DateTime.UtcNow);

        try
        {
            await RunAsync(cancellationToken);

            await _context.SaveChangesAsync(cancellationToken);
            _logger.LogInformation("${name}Job completed successfully");
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "${name}Job failed");
            throw;
        }
    }

    /// <summary>The unit of work performed on every run. Override in a derived job to add behaviour.</summary>
    protected virtual Task RunAsync(CancellationToken cancellationToken)
    {
        _logger.LogDebug("${name}Job has no work configured");
        return Task.CompletedTask;
    }
}
`;

  if (opts.dryRun) {
    print.dryRunBanner();
    print.fileAction("CREATE", file);
    return;
  }

  ensureDir(file);
  emitFile(file, content, "utf-8");
  print.done(`Created ${name}Job implementing IAutoRegisteredJob (schedule: ${cron})`);
  print.fileAction("CREATE", file);

  // Auto-wire BOTH lines in {Module}.Infrastructure/DependencyInjection.cs
  const infraDiFile = join(config.paths.backend.modulesDir, module, `${module}.Infrastructure`, "DependencyInjection.cs");
  if (existsSync(infraDiFile)) {
    let diContent = readFileSync(infraDiFile, "utf-8");
    if (!diContent.includes(`${name}Job`)) {
      const returnServicesRegex = /(\r?\n\s*return\s+services\s*;)/;
      if (returnServicesRegex.test(diContent)) {
        const diLines = `\r\n        // Auto-registered background job: ${name}Job\r\n        services.AddScoped<${name}Job>();\r\n        services.AddScoped<IAutoRegisteredJob>(sp => sp.GetRequiredService<${name}Job>());\r\n`;
        diContent = diContent.replace(returnServicesRegex, `${diLines}$1`);
        if (!diContent.includes(`using ${module}.Infrastructure.BackgroundJobs;`)) {
          diContent = `using ${module}.Infrastructure.BackgroundJobs;\r\n` + diContent;
        }
        if (!diContent.includes("using Core.Infrastructure.BackgroundJobs;")) {
          diContent = `using Core.Infrastructure.BackgroundJobs;\r\n` + diContent;
        }
        emitFile(infraDiFile, diContent, "utf-8");
        print.fileAction("MODIFY", infraDiFile, `auto-wired ${name}Job into DI (concrete type + IAutoRegisteredJob delegate)`);
      }
    }
  } else {
    print.warn(`Register BOTH lines in ${module}.Infrastructure/DependencyInjection.cs:`);
    print.warn(`  services.AddScoped<${name}Job>();`);
    print.warn(`  services.AddScoped<IAutoRegisteredJob>(sp => sp.GetRequiredService<${name}Job>());`);
  }
}

// ── Integration Test Generator ──

export async function newIntegrationTestCommand(
  module: string,
  opts: { dryRun?: boolean }
): Promise<void> {
  const config = loadConfig();
  const testDir = join(config.paths.backend.root, "tests", `${module}.IntegrationTests`);

  const csprojFile = join(testDir, `${module}.IntegrationTests.csproj`);
  const factoryFile = join(testDir, "CustomWebApplicationFactory.cs");
  const baseTestFile = join(testDir, "BaseIntegrationTest.cs");

  const targetFramework = config.defaults?.targetFramework || "net10.0";

  const csprojContent = `<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <TargetFramework>${targetFramework}</TargetFramework>
    <ImplicitUsings>enable</ImplicitUsings>
    <Nullable>enable</Nullable>
    <IsPackable>false</IsPackable>
  </PropertyGroup>

  <ItemGroup>
    <PackageReference Include="Microsoft.AspNetCore.Mvc.Testing" />
    <PackageReference Include="Microsoft.NET.Test.Sdk" />
    <PackageReference Include="xunit" />
    <PackageReference Include="xunit.runner.visualstudio" />
    <PackageReference Include="AstraFlow.Assertions" />
    <PackageReference Include="AstraFlow.Testing" />
  </ItemGroup>

  <ItemGroup>
    <ProjectReference Include="..\\..\\src\\Host\\API\\SCRIPE.API.csproj" />
  </ItemGroup>
</Project>
`;

  const factoryContent = `using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using ${module}.Infrastructure.Persistence;

namespace ${module}.IntegrationTests;

public class CustomWebApplicationFactory : WebApplicationFactory<Program>
{
    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Testing");
        builder.ConfigureServices(services =>
        {
            // Swap the real database for an isolated in-memory one (requires Microsoft.EntityFrameworkCore.InMemory)
            var descriptor = services.SingleOrDefault(d => d.ServiceType == typeof(DbContextOptions<${module}DbContext>));
            if (descriptor != null) services.Remove(descriptor);
            services.AddDbContext<${module}DbContext>(opt => opt.UseInMemoryDatabase($"${module}-{Guid.NewGuid()}"));
        });
    }
}
`;

  const baseTestContent = `using System.Net.Http.Headers;
using System.Net.Http.Json;

namespace ${module}.IntegrationTests;

public abstract class BaseIntegrationTest : IClassFixture<CustomWebApplicationFactory>
{
    protected readonly HttpClient Client;

    protected BaseIntegrationTest(CustomWebApplicationFactory factory)
    {
        Client = factory.CreateClient();
        // Bearer token for authenticated endpoints (override via SCRIPE_TEST_TOKEN)
        var token = Environment.GetEnvironmentVariable("SCRIPE_TEST_TOKEN") ?? "test-token";
        Client.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", token);
    }

    protected async Task<T?> GetAsync<T>(string url)
        => await Client.GetFromJsonAsync<T>(url);

    protected async Task<HttpResponseMessage> PostAsync<T>(string url, T body)
        => await Client.PostAsJsonAsync(url, body);
}
`;

  const files = [
    { path: csprojFile, content: csprojContent },
    { path: factoryFile, content: factoryContent },
    { path: baseTestFile, content: baseTestContent },
  ];

  if (opts.dryRun) {
    print.dryRunBanner();
    files.forEach(f => print.fileAction("CREATE", f.path));
    return;
  }

  files.forEach(f => {
    ensureDir(f.path);
    emitFile(f.path, f.content, "utf-8");
    print.fileAction("CREATE", f.path);
  });

  print.done(`Created ${module} integration test project with WebApplicationFactory`);
  print.warn(`Add to solution: dotnet sln add tests/${module}.IntegrationTests`);
}
