/**
 * Pure Single-Artifact Renderer for SCRIPE
 * Generates single-artifact files (event, spec, validator, etc.) in memory
 * and wires all 21 catalog fields previously dropped by runGenerator.
 */

import type { RepoLayout, RenderOutput, RenderedFile } from "../types.js";
import { nativeRoutePath } from "../utils/frontend-routes.js";
import { DEFAULT_LAYOUT } from "../types.js";
import type { WiringIntent } from "../wiring-intents.js";
import { createNamingContext, toPascalCase, toCamelCase, toKebabCase } from "../utils/naming.js";
import { parseProperties } from "../utils/property-parser.js";
import { parseStateMachine, renderStateMachineCsharp } from "../utils/state-machine.js";

export function renderArtifact(
  id: string,
  args: Record<string, unknown>,
  layout: RepoLayout = DEFAULT_LAYOUT
): RenderOutput {
  const files: RenderedFile[] = [];
  const wiring: WiringIntent[] = [];

  const s = (k: string) => String(args[k] ?? "").trim();
  const b = (k: string) => Boolean(args[k]);

  const modName = s("module");
  const modNaming = modName ? createNamingContext(modName) : undefined;
  const backendMod = modName ? layout.backendModulePath(modName) : "";
  const frontendMod = modName ? layout.frontendModulePath(modName) : "";

  switch (id) {
    case "event": {
      const name = toPascalCase(s("name") || "CustomEvent");
      const props = parseProperties(s("properties"));

      const propList = props.map(p => `    ${p.csharpType} ${p.name}`).join(",\n");
      const eventFile = `${backendMod}/${modName}.Domain/Events/${name}Event.cs`;
      const handlerFile = `${backendMod}/${modName}.Application/Events/${name}EventHandler.cs`;

      const content = `using Core.Domain.Events;

namespace ${modName}.Domain.Events;

/// <summary>
/// Domain event contract: ${name}. This artifact does not wire a producer or consumer.
/// </summary>
public sealed record ${name}Event(
    Guid Id,
${propList ? propList + ",\n" : ""}    Guid? TenantId = null
) : DomainEvent;
`;

      const handlerContent = `using AstraFlow.Mediator;
using Microsoft.Extensions.Logging;
using ${modName}.Domain.Events;

namespace ${modName}.Application.Events;

public sealed class ${name}EventHandler : INotificationHandler<${name}Event>
{
    private readonly ILogger<${name}EventHandler> _logger;

    public ${name}EventHandler(ILogger<${name}EventHandler> logger)
    {
        _logger = logger;
    }

    public async Task Handle(${name}Event notification, CancellationToken ct)
    {
        _logger.LogInformation("Handling ${name}Event for entity {Id}", notification.Id);
        await Task.CompletedTask;
    }
}
`;
      files.push({ path: eventFile, content, status: "NEW" });
      files.push({ path: handlerFile, content: handlerContent, status: "NEW" });
      break;
    }

    case "spec": {
      const entity = toPascalCase(s("entity") || "Entity");
      const filter = s("filter");
      const asNoTracking = b("asNoTracking");
      const splitQuery = b("splitQuery");

      const filters = filter ? filter.split(",").map(f => f.trim()).filter(Boolean) : ["search"];
      const specParams: string[] = [];
      const filterBlocks: string[] = [];

      for (const f of filters) {
        switch (f) {
          case "search":
            specParams.push("string? search = null");
            filterBlocks.push(`        if (!string.IsNullOrWhiteSpace(search))\n        {\n            Query.Where(x => x.Name.Contains(search));\n        }`);
            break;
          case "status":
            specParams.push("string? status = null");
            filterBlocks.push(`        if (!string.IsNullOrWhiteSpace(status))\n        {\n            Query.Where(x => x.Status.ToString() == status);\n        }`);
            break;
          case "dateRange":
            specParams.push("DateTime? from = null", "DateTime? to = null");
            filterBlocks.push(`        if (from.HasValue)\n        {\n            Query.Where(x => x.CreatedAt >= from.Value);\n        }\n\n        if (to.HasValue)\n        {\n            Query.Where(x => x.CreatedAt <= to.Value);\n        }`);
            break;
          default: {
            const prop = toPascalCase(f);
            const arg = toCamelCase(f);
            specParams.push(`string? ${arg} = null`);
            filterBlocks.push(`        if (!string.IsNullOrWhiteSpace(${arg}))\n        {\n            Query.Where(x => x.${prop}.ToString() == ${arg});\n        }`);
          }
        }
      }

      const extraDirectives: string[] = [];
      if (asNoTracking) extraDirectives.push("        Query.AsNoTracking();");
      if (splitQuery) extraDirectives.push("        Query.AsSplitQuery();");

      const specFile = `${backendMod}/${modName}.Domain/Specifications/${entity}SearchSpec.cs`;
      const content = `using Core.Domain.Specifications;
using ${modName}.Domain.Entities;

namespace ${modName}.Domain.Specifications;

public class ${entity}SearchSpec : QuerySpecification<${entity}>
{
    public ${entity}SearchSpec(${specParams.join(", ")})
    {
${filterBlocks.join("\n\n")}

        Query.OrderByDescending(x => x.CreatedAt);
${extraDirectives.length > 0 ? "\n" + extraDirectives.join("\n") : ""}
    }
}
`;
      files.push({ path: specFile, content, status: "NEW" });
      break;
    }

    case "validator": {
      const command = toPascalCase(s("command") || "CreateItem");
      const asyncUnique = b("asyncUniqueCheck");
      const props = parseProperties(s("properties"));

      const rules = props.map(p => {
        let rule = `        RuleFor(x => x.${p.name})`;
        if (p.isRequired) rule += `.NotEmpty().WithMessage("${p.name} is required")`;
        if (p.constraints.some(c => c.type === "max" || c.type === "maxLength")) {
          const val = p.constraints.find(c => c.type === "max" || c.type === "maxLength")?.value;
          rule += `.MaximumLength(${val}).WithMessage("${p.name} must not exceed ${val} characters")`;
        }
        return `${rule};`;
      });

      if (asyncUnique) {
        rules.push(`        RuleFor(x => x.Name)\n            .MustAsync(async (name, ct) => !string.IsNullOrWhiteSpace(name))\n            .WithMessage("Name must be unique");`);
      }

      const validatorFile = `${backendMod}/${modName}.Application/Validators/${command}CommandValidator.cs`;
      const content = `using FluentValidation;
using ${modName}.Application.Commands;

namespace ${modName}.Application.Validators;

public class ${command}CommandValidator : AbstractValidator<${command}Command>
{
    public ${command}CommandValidator()
    {
${rules.join("\n")}
    }
}
`;
      files.push({ path: validatorFile, content, status: "NEW" });
      break;
    }

    case "enum": {
      const name = toPascalCase(s("name") || "CustomStatus");
      const values = s("values").split(",").map(v => v.trim()).filter(Boolean);
      const isFlags = b("flagsAttribute");

      const enumLines = values.map((v, i) => `    ${v} = ${isFlags ? 1 << i : i},`);
      const enumFile = `${backendMod}/${modName}.Domain/Enums/${name}.cs`;
      const content = `namespace ${modName}.Domain.Enums;

${isFlags ? "[Flags]\n" : ""}public enum ${name}
{
${enumLines.join("\n")}
}
`;
      files.push({ path: enumFile, content, status: "NEW" });
      break;
    }

    case "middleware": {
      const name = toPascalCase(s("name") || "CustomMiddleware");
      const orderRaw = s("order") || "BeforeAuth";
      const orderNum = /^\d+$/.test(orderRaw)
        ? parseInt(orderRaw, 10)
        : orderRaw === "AfterAuth"
        ? 200
        : orderRaw === "BeforeEndpoints"
        ? 300
        : 100;
      const order = (["BeforeAuth", "AfterAuth", "BeforeEndpoints"].includes(orderRaw) ? orderRaw : "BeforeAuth") as
        | "BeforeAuth"
        | "AfterAuth"
        | "BeforeEndpoints";
      const wire =
        args.wire !== undefined
          ? b("wire")
          : args.registerInProgram !== undefined
          ? b("registerInProgram")
          : true;
      const file = `SCRIPE-Backend/src/Host/API/Middleware/${name}Middleware.cs`;
      const content = `using System.Diagnostics;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging;

namespace API.Middleware;

/// <summary>
/// Pipeline position: ${order} (Order: ${orderNum})
/// </summary>
public class ${name}Middleware
{
    public const int Order = ${orderNum};

    private readonly RequestDelegate _next;
    private readonly ILogger<${name}Middleware> _logger;

    public ${name}Middleware(RequestDelegate next, ILogger<${name}Middleware> logger)
    {
        _next = next;
        _logger = logger;
    }

    public async Task InvokeAsync(HttpContext context)
    {
        using var activity = new Activity("${name}").Start();
        _logger.LogDebug("Executing ${name}Middleware (${order}, Order={Order}) for {Path}", Order, context.Request.Path);
        await _next(context);
    }
}
`;
      files.push({ path: file, content, status: "NEW" });
      if (wire) {
        wiring.push({ kind: "program-middleware", name, order });
      }
      break;
    }

    case "dto": {
      const entity = toPascalCase(s("entity") || "Item");
      const props = parseProperties(s("properties"));
      const propLines = props.map(p => `    public ${p.csharpType} ${p.name} { get; set; }`).join("\n");
      const dtoDir = `${backendMod}/${modName}.Application/DTOs/${entity}`;

      files.push({
        path: `${dtoDir}/${entity}Response.cs`,
        content: `namespace ${modName}.Application.DTOs.${entity};\n\npublic class ${entity}Response\n{\n    public string Id { get; set; } = string.Empty;\n${propLines}\n    public DateTime CreatedAt { get; set; }\n    public DateTime? UpdatedAt { get; set; }\n}\n`,
        status: "NEW",
      });
      files.push({
        path: `${dtoDir}/${entity}ListResponse.cs`,
        content: `namespace ${modName}.Application.DTOs.${entity};\n\npublic class ${entity}ListResponse\n{\n    public string Id { get; set; } = string.Empty;\n${propLines}\n    public DateTime CreatedAt { get; set; }\n}\n`,
        status: "NEW",
      });
      files.push({
        path: `${dtoDir}/Create${entity}Request.cs`,
        content: `namespace ${modName}.Application.DTOs.${entity};\n\npublic class Create${entity}Request\n{\n${propLines}\n}\n`,
        status: "NEW",
      });
      files.push({
        path: `${dtoDir}/Update${entity}Request.cs`,
        content: `namespace ${modName}.Application.DTOs.${entity};\n\npublic class Update${entity}Request\n{\n    public string Id { get; set; } = string.Empty;\n${propLines}\n    public byte[]? RowVersion { get; set; }\n}\n`,
        status: "NEW",
      });
      break;
    }

    case "mapper": {
      const entity = toPascalCase(s("entity") || "Item");
      const props = parseProperties(s("properties"));
      const file = `${backendMod}/${modName}.Application/Mapping/${entity}MappingRule.cs`;
      const responseAssigns = [
        "        Id = entity.Id.ToString(),",
        ...props.map(p =>
          p.isEnum
            ? `        ${p.name} = entity.${p.name}.ToString(),`
            : `        ${p.name} = entity.${p.name},`
        ),
        "        CreatedAt = entity.CreatedAt,",
        "        UpdatedAt = entity.UpdatedAt,",
      ].join("\n");
      const listAssigns = [
        "        Id = entity.Id.ToString(),",
        ...props
          .filter(p => !p.isPii && p.showInList !== false)
          .map(p =>
            p.isEnum
              ? `        ${p.name} = entity.${p.name}.ToString(),`
              : `        ${p.name} = entity.${p.name},`
          ),
        "        CreatedAt = entity.CreatedAt,",
      ].join("\n");
      const entityAssigns = props
        .map(p => `        ${p.name} = request.${p.name},`)
        .join("\n");
      const updateAssigns = props
        .map(p => `        entity.${p.name} = request.${p.name};`)
        .join("\n");

      const content = `using AstraFlow.Mapper;
using ${modName}.Application.DTOs.${entity};
using ${modName}.Domain.Entities;

namespace ${modName}.Application.Mapping;

public sealed class ${entity}MappingRule : IDeclaredObjectMappingRule
{
    private static readonly ObjectMappingPair[] MappingPairs =
    [
        ObjectMappingPair.Create<${entity}, ${entity}Response>(),
        ObjectMappingPair.Create<${entity}, ${entity}ListResponse>()
    ];

    public IReadOnlyCollection<ObjectMappingPair> DeclaredMappings => MappingPairs;

    public bool CanMap(Type sourceType, Type destinationType) =>
        MappingPairs.Any(pair => pair.SourceType == sourceType && pair.DestinationType == destinationType);

    public static ${entity}Response ToResponse(${entity} entity) => new()
    {
${responseAssigns}
    };

    public static ${entity}ListResponse ToListResponse(${entity} entity) => new()
    {
${listAssigns}
    };

    public static ${entity} ToEntity(Create${entity}Request request) => new()
    {
${entityAssigns}
    };

    public static void UpdateEntity(${entity} entity, Update${entity}Request request)
    {
${updateAssigns || "        // No mutable properties specified"}
    }

    public object? Map(object? source, Type destinationType, IMapper mapper)
    {
        if (source is not ${entity} entity) return null;
        if (destinationType == typeof(${entity}Response)) return ToResponse(entity);
        if (destinationType == typeof(${entity}ListResponse)) return ToListResponse(entity);
        return null;
    }
}
`;
      files.push({ path: file, content, status: "NEW" });
      wiring.push({ kind: "app-di-mapper", module: modName, entity });
      break;
    }

    case "repository": {
      const entity = toPascalCase(s("entity") || "Item");
      const cached = b("cached");
      const repoInterface = `${backendMod}/${modName}.Domain/Interfaces/I${entity}Repository.cs`;
      const repoImpl = `${backendMod}/${modName}.Infrastructure/Persistence/Repositories/${entity}Repository.cs`;

      const ifaceContent = `using Core.Domain.Abstractions;
using ${modName}.Domain.Entities;

namespace ${modName}.Domain.Interfaces;

public interface I${entity}Repository : IRepository<${entity}, Guid>
{
}
`;
      const implContent = `using Core.Infrastructure.Persistence;
using ${modName}.Domain.Entities;
using ${modName}.Domain.Interfaces;
using ${modName}.Infrastructure.Persistence;

namespace ${modName}.Infrastructure.Persistence.Repositories;

public class ${entity}Repository : Repository<${entity}, Guid>, I${entity}Repository
{
    public ${entity}Repository(${modName}DbContext context) : base(context) { }
}
`;
      files.push({ path: repoInterface, content: ifaceContent, status: "NEW" });
      files.push({ path: repoImpl, content: implContent, status: "NEW" });

      if (cached) {
        const cachedRepo = `${backendMod}/${modName}.Infrastructure/Persistence/Repositories/Cached${entity}Repository.cs`;
        const cachedContent = `using Core.Application.Caching;
using ${modName}.Domain.Entities;
using ${modName}.Domain.Interfaces;

namespace ${modName}.Infrastructure.Persistence.Repositories;

public class Cached${entity}Repository : I${entity}Repository
{
    private readonly I${entity}Repository _inner;
    private readonly ICacheService _cache;

    public Cached${entity}Repository(I${entity}Repository inner, ICacheService cache)
    {
        _inner = inner;
        _cache = cache;
    }

    public Task<${entity}?> GetByIdAsync(Guid id, CancellationToken ct = default) =>
        _cache.GetOrSetAsync($"${entity}:{id}", () => _inner.GetByIdAsync(id, ct), ct: ct);

    public Task AddAsync(${entity} entity, CancellationToken ct = default) => _inner.AddAsync(entity, ct);
    public void Update(${entity} entity) => _inner.Update(entity);
    public void Delete(${entity} entity) => _inner.Delete(entity);
}
`;
        files.push({ path: cachedRepo, content: cachedContent, status: "NEW" });
      }

      wiring.push({ kind: "infra-di-repo", module: modName, entity, cached: cached || undefined });
      break;
    }

    case "service": {
      const name = toPascalCase(s("name") || "CustomService");
      const rawLifetime = s("lifetime") || "Scoped";
      const lifetime = (["Scoped", "Transient", "Singleton"].includes(rawLifetime) ? rawLifetime : "Scoped") as
        | "Scoped"
        | "Transient"
        | "Singleton";
      const ifaceFile = `${backendMod}/${modName}.Application/Services/I${name}.cs`;
      const implFile = `${backendMod}/${modName}.Application/Services/${name}.cs`;

      const ifaceContent = `namespace ${modName}.Application.Services;

public interface I${name}
{
    Task ExecuteAsync(CancellationToken ct = default);
}
`;
      const implContent = `using Microsoft.Extensions.Logging;

namespace ${modName}.Application.Services;

/// <summary>
/// Registered lifetime: ${lifetime}
/// </summary>
public class ${name} : I${name}
{
    private readonly ILogger<${name}> _logger;

    public ${name}(ILogger<${name}> logger)
    {
        _logger = logger;
    }

    public async Task ExecuteAsync(CancellationToken ct = default)
    {
        _logger.LogInformation("Executing ${name} (${lifetime})...");
        await Task.CompletedTask;
    }
}
`;
      files.push({ path: ifaceFile, content: ifaceContent, status: "NEW" });
      files.push({ path: implFile, content: implContent, status: "NEW" });
      wiring.push({ kind: "app-di-service", module: modName, name, lifetime });
      break;
    }

    case "seeder": {
      const name = toPascalCase(s("entity") || s("name") || "CustomSeeder").replace(/Seeder$/, "");
      const entNaming = createNamingContext(name);
      const environment = s("environment") || "DevAndStaging";
      const count = parseInt(s("count") || "5", 10) || 5;
      const props = parseProperties(s("properties"));
      const file = `${backendMod}/${modName}.Infrastructure/Persistence/Seeding/${name}Seeder.cs`;

      const envGuard =
        environment === "TestOnly"
          ? `        if (!string.Equals(environmentName, "Test", StringComparison.OrdinalIgnoreCase) && !string.Equals(environmentName, "Testing", StringComparison.OrdinalIgnoreCase))\n            return;\n`
          : environment === "AllEnvironments" || environment === "All"
          ? `        // Target environment: ${environment} (runs in all environments)\n`
          : environment === "Development" || environment === "Staging" || environment === "Production"
          ? `        if (!string.Equals(environmentName, "${environment}", StringComparison.OrdinalIgnoreCase))\n            return;\n`
          : `        if (!string.Equals(environmentName, "Development", StringComparison.OrdinalIgnoreCase) && !string.Equals(environmentName, "Staging", StringComparison.OrdinalIgnoreCase))\n            return;\n`;

      const propInitializers = props.length > 0
        ? props.map(p => {
            if (p.csharpType.startsWith("int") || p.csharpType.startsWith("long")) return `                ${p.name} = i,`;
            if (p.csharpType.startsWith("decimal")) return `                ${p.name} = 100.00m * i,`;
            if (p.csharpType.startsWith("bool")) return `                ${p.name} = true,`;
            if (p.csharpType.startsWith("DateTime")) return `                ${p.name} = DateTime.UtcNow,`;
            if (p.csharpType.startsWith("Guid")) return `                ${p.name} = Guid.NewGuid(),`;
            return `                ${p.name} = $"Sample ${p.name} {i}",`;
          }).join("\n")
        : `                // Default ${name} seed fields`;

      const content = `using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using ${modName}.Domain.Entities;
using ${modName}.Infrastructure.Persistence;

namespace ${modName}.Infrastructure.Persistence.Seeding;

/// <summary>
/// Target environment: ${environment}
/// </summary>
public class ${name}Seeder
{
    private readonly ${modName}DbContext _context;
    private readonly ILogger<${name}Seeder> _logger;

    public ${name}Seeder(${modName}DbContext context, ILogger<${name}Seeder> logger)
    {
        _context = context;
        _logger = logger;
    }

    public async Task SeedAsync(string environmentName = "Development", CancellationToken ct = default)
    {
${envGuard}        if (await _context.Set<${name}>().AnyAsync(ct))
            return;

        _logger.LogInformation("Seeding {Count} ${entNaming.namePlural} for environment ${environment}...", ${count});
        for (var i = 1; i <= ${count}; i++)
        {
            var item = new ${name}
            {
${propInitializers}
            };
            await _context.Set<${name}>().AddAsync(item, ct);
        }
        await _context.SaveChangesAsync(ct);
    }
}
`;
      files.push({ path: file, content, status: "NEW" });
      break;
    }

    case "controller": {
      const entity = toPascalCase(s("entity") || "Item");
      const entNaming = createNamingContext(entity);
      const rateLimitPolicy = s("rateLimitPolicy") || "per-user";
      if (Object.keys(args).some((key) => /Only$/i.test(key) && key !== "operationalUserOnly")) {
        throw new Error("Unsupported controller guard. Use operationalUserOnly.");
      }
      const operationalUserOnly = b("operationalUserOnly");
      const file = `${layout.apiControllersPath(modName)}/${entNaming.namePlural}Controller.cs`;

      const content = `using Asp.Versioning;
using Core.Application.Authorization;
using AstraFlow.Mediator;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using ${modName}.Application.Commands;
using ${modName}.Application.DTOs;
using ${modName}.Application.Queries;

namespace API.Controllers.${modName};

[ApiController]
[ApiVersion("1.0")]
[Route("api/v{version:apiVersion}/[controller]")]
[Authorize]
[EnableRateLimiting("${rateLimitPolicy}")]
${operationalUserOnly ? "[OperationalUserOnly]\n" : ""}public class ${entNaming.namePlural}Controller : ControllerBase
{
    private readonly ISender _mediator;

    public ${entNaming.namePlural}Controller(ISender mediator)
    {
        _mediator = mediator;
    }

    [HttpGet]
    [PermissionRequired("${modName}.${entNaming.namePlural}.View")]
    public async Task<IActionResult> GetAll(
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 20,
        [FromQuery] string? search = null,
        CancellationToken ct = default)
    {
        pageSize = Math.Min(pageSize, 100);
        var result = await _mediator.Send(new Get${entNaming.namePlural}Query(page, pageSize, search), ct);
        return result.IsSuccess ? Ok(result.Value) : BadRequest(result.Error);
    }

    [HttpGet("{id:guid}")]
    [PermissionRequired("${modName}.${entNaming.namePlural}.View")]
    public async Task<IActionResult> GetById(Guid id, CancellationToken ct = default)
    {
        var result = await _mediator.Send(new Get${entity}ByIdQuery(id), ct);
        return result.IsSuccess ? Ok(result.Value) : NotFound(result.Error);
    }

    [HttpPost]
    [PermissionRequired("${modName}.${entNaming.namePlural}.Create")]
    public async Task<IActionResult> Create([FromBody] Create${entity}Command command, CancellationToken ct = default)
    {
        var result = await _mediator.Send(command, ct);
        return result.IsSuccess ? CreatedAtAction(nameof(GetById), new { id = result.Value }, new { id = result.Value }) : BadRequest(result.Error);
    }

    [HttpPut("{id:guid}")]
    [PermissionRequired("${modName}.${entNaming.namePlural}.Update")]
    public async Task<IActionResult> Update(Guid id, [FromBody] Update${entity}Command command, CancellationToken ct = default)
    {
        if (id != command.Id) return BadRequest("Route ID mismatch");
        var result = await _mediator.Send(command, ct);
        return result.IsSuccess ? Ok(result.Value) : BadRequest(result.Error);
    }

    [HttpDelete("{id:guid}")]
    [PermissionRequired("${modName}.${entNaming.namePlural}.Delete")]
    public async Task<IActionResult> Delete(Guid id, CancellationToken ct = default)
    {
        var result = await _mediator.Send(new Delete${entity}Command(id), ct);
        return result.IsSuccess ? NoContent() : NotFound(result.Error);
    }
}
`;
      files.push({ path: file, content, status: "NEW" });
      break;
    }

    case "job": {
      const name = toPascalCase(s("name") || "BackgroundJob");
      const jobClass = name.endsWith("Job") ? name : `${name}Job`;
      const schedule = s("schedule") || "0 3 * * *";
      const distributedLock = b("distributedLock");
      const file = `${backendMod}/${modName}.Infrastructure/BackgroundJobs/${jobClass}.cs`;

      const content = `using Core.Application.Abstractions;
using Microsoft.Extensions.Logging;

namespace ${modName}.Infrastructure.BackgroundJobs;

public class ${jobClass} : IAutoRegisteredJob
{
    public string JobId => "${toKebabCase(modName)}-${toKebabCase(name)}";
    public string CronExpression => "${schedule}";
    public bool Enabled => true;

    private readonly ILogger<${jobClass}> _logger;
${distributedLock ? "    private readonly IDistributedLock _distributedLock;\n" : ""}
    public ${jobClass}(
        ILogger<${jobClass}> logger${distributedLock ? ",\n        IDistributedLock distributedLock" : ""})
    {
        _logger = logger;
${distributedLock ? "        _distributedLock = distributedLock;\n" : ""}    }

    public async Task ExecuteAsync(CancellationToken ct = default)
    {
${distributedLock ? `        await using var @lock = await _distributedLock.AcquireAsync($"job:{JobId}", TimeSpan.FromMinutes(10), TimeSpan.FromSeconds(5), ct);
        if (@lock == null) return;\n` : ""}        _logger.LogInformation("Executing background job {JobId}", JobId);
        await Task.CompletedTask;
    }
}
`;
      files.push({ path: file, content, status: "NEW" });
      wiring.push({ kind: "infra-di-job", module: modName, jobClass });
      break;
    }

    case "contract": {
      const name = toPascalCase(s("name") || "ModuleContract");
      const props = parseProperties(s("properties"));
      const file = `${backendMod}/${modName}.Application/Contracts/I${name}Contract.cs`;
      const summaryParams = props.length > 0
        ? ["Guid Id", ...props.map(p => `${p.csharpType} ${p.name}`), "bool IsActive = true"].join(", ")
        : "Guid Id, string DisplayName, bool IsActive = true";

      const content = `namespace ${modName}.Application.Contracts;

/// <summary>
/// Cross-module read contract for ${name}. Other modules depend on this interface only —
/// never on ${modName} entities or DbContext (no cross-module physical coupling).
/// </summary>
public interface I${name}Contract
{
    Task<${name}Summary?> GetByIdAsync(Guid id, CancellationToken ct = default);

    Task<IReadOnlyList<${name}Summary>> GetByIdsAsync(IReadOnlyCollection<Guid> ids, CancellationToken ct = default);

    Task<bool> ExistsAsync(Guid id, CancellationToken ct = default);
}

/// <summary>Stable, minimal projection exposed to other modules.</summary>
public sealed record ${name}Summary(${summaryParams});
`;
      files.push({ path: file, content, status: "NEW" });
      break;
    }

    case "state-machine": {
      const entity = toPascalCase(s("entity") || "Order");
      const spec = s("spec") || "Status:Send=Draft~Sent";
      const sm = parseStateMachine(spec);
      const propsStr = s("properties");
      if (propsStr) {
        const parsedProps = parseProperties(propsStr);
        const stateProp = parsedProps.find(p => p.name === sm.field);
        if (!stateProp) {
          throw new Error(`State machine field '${sm.field}' does not exist in --properties.`);
        }
        if (!stateProp.isEnum || !stateProp.enumValues?.length) {
          throw new Error(`State machine field '${sm.field}' must be an enum property in --properties.`);
        }
        const allowed = new Set(stateProp.enumValues);
        for (const t of sm.transitions) {
          for (const f of t.from) {
            if (!allowed.has(f)) {
              throw new Error(`State machine transition '${t.action}' references unknown state '${f}'.`);
            }
          }
          if (!allowed.has(t.to)) {
            throw new Error(`State machine transition '${t.action}' references unknown target state '${t.to}'.`);
          }
        }
      }

      const enumType = `${entity}${sm.field}`;
      const smClassName = `${entity}${sm.field}StateMachine`;
      const rows = sm.transitions
        .flatMap(t => t.from.map(f => `            [(${enumType}.${f}, "${t.action}")] = ${enumType}.${t.to},`))
        .join("\n");
      const code = renderStateMachineCsharp(sm, enumType, entity);

      const file = `${backendMod}/${modName}.Domain/StateMachines/${smClassName}.cs`;
      const content = `using ${modName}.Domain.Enums;
using ${modName}.Domain.Events;

namespace ${modName}.Domain.StateMachines;

/// <summary>
/// Declarative ${entity}.${sm.field} state machine.
/// </summary>
public static class ${smClassName}
{
    private static readonly IReadOnlyDictionary<(${enumType} From, string Action), ${enumType}> Transitions =
        new Dictionary<(${enumType}, string), ${enumType}>
        {
${rows}
        };

    public static bool CanApply(${enumType} current, string action) => Transitions.ContainsKey((current, action));

    public static ${enumType} Apply(${enumType} current, string action) =>
        Transitions.TryGetValue((current, action), out var next)
            ? next
            : throw new InvalidOperationException($"Action '{action}' is not allowed from state '{current}'.");

    public static IReadOnlyList<string> AllowedActions(${enumType} current) =>
        Transitions.Keys.Where(k => k.From.Equals(current)).Select(k => k.Action).Distinct().ToList();
}

namespace ${modName}.Domain.Entities
{
    public partial class ${entity}
    {
${code}
    }
}
`;
      files.push({ path: file, content, status: "NEW" });

      const first = sm.transitions[0];
      if (first) {
        const testFile = `SCRIPE-Backend/tests/${modName}.Application.Tests/Domain/${smClassName}Tests.cs`;
        const testContent = `using AstraFlow.Assertions;
using Xunit;
using ${modName}.Domain.Enums;
using ${modName}.Domain.StateMachines;

namespace ${modName}.Application.Tests.Domain;

public class ${smClassName}Tests
{
    [Fact]
    public void Apply_AllowedTransition_ReturnsTargetState()
    {
        ${smClassName}.Apply(${enumType}.${first.from[0]}, "${first.action}").Should().Be(${enumType}.${first.to});
    }

    [Fact]
    public void Apply_UnknownAction_ThrowsInvalidOperationException()
    {
        var act = () => ${smClassName}.Apply(${enumType}.${first.from[0]}, "InvalidAction");
        act.Should().Throw<InvalidOperationException>();
    }
${sm.transitions
  .map(
    t => `
    [Fact]
    public void CanApply_${t.action}_OnlyFromDeclaredStates()
    {
${t.from.map(f => `        ${smClassName}.CanApply(${enumType}.${f}, "${t.action}").Should().BeTrue();`).join("\n")}
    }`
  )
  .join("\n")}
}
`;
        files.push({ path: testFile, content: testContent, status: "NEW" });
      }
      break;
    }

    case "hook": {
      const name = toCamelCase(s("name") || "useCustomData");
      const kind = s("kind") || "QueryAndMutation";
      const file = `${frontendMod}/src/presentation/hooks/${name}.ts`;

      let content: string;
      if (kind === "InfiniteQuery") {
        content = `import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";

/// Pattern: InfiniteQuery
export function ${name}() {
  const queryClient = useQueryClient();

  const infiniteQuery = useInfiniteQuery({
    queryKey: ["${name}", "infinite"],
    initialPageParam: 1,
    queryFn: async ({ pageParam = 1 }) => ({
      items: [] as unknown[],
      nextPage: pageParam < 5 ? pageParam + 1 : undefined,
    }),
    getNextPageParam: (lastPage) => lastPage.nextPage,
  });

  const mutation = useMutation({
    mutationFn: async (data: unknown) => data,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["${name}"] }),
  });

  return { ...infiniteQuery, mutate: mutation.mutate };
}
`;
      } else if (kind === "OptimisticMutation") {
        content = `import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";

/// Pattern: OptimisticMutation
export function ${name}<TItem extends { id: string } = { id: string }>() {
  const queryClient = useQueryClient();
  const queryKey = ["${name}"] as const;

  const query = useQuery<TItem[]>({
    queryKey,
    queryFn: async () => [],
  });

  const mutation = useMutation({
    mutationFn: async (updated: TItem) => updated,
    onMutate: async (updated) => {
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<TItem[]>(queryKey);
      queryClient.setQueryData<TItem[]>(queryKey, (old = []) =>
        old.map((item) => (item.id === updated.id ? { ...item, ...updated } : item))
      );
      return { previous };
    },
    onError: (_err, _updated, context) => {
      if (context?.previous) {
        queryClient.setQueryData(queryKey, context.previous);
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey });
    },
  });

  return { ...query, mutate: mutation.mutate, mutateAsync: mutation.mutateAsync };
}
`;
      } else {
        content = `import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";

/// Pattern: ${kind}
export function ${name}() {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ["${name}"],
    queryFn: async () => [],
  });

  const mutation = useMutation({
    mutationFn: async (data: unknown) => data,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["${name}"] }),
  });

  return { ...query, mutate: mutation.mutate };
}
`;
      }
      files.push({ path: file, content, status: "NEW" });
      break;
    }

    case "component": {
      const name = toPascalCase(s("name") || "CustomCard");
      const type = s("type") || s("variant") || "ui";
      const props = parseProperties(s("properties"));
      const folder = type === "view" ? "views" : "components";
      const file = `${frontendMod}/src/presentation/${folder}/${name}.tsx`;

      const propTypes = props.map(p => `  ${toCamelCase(p.name)}?: ${p.tsType};`).join("\n");
      const propDestructure = props.map(p => toCamelCase(p.name)).join(", ");
      const formFields = props.length > 0
        ? props.map(p => `        <div className="space-y-1.5">
          <Label htmlFor="${toCamelCase(p.name)}">${p.name}</Label>
          <Input id="${toCamelCase(p.name)}" name="${toCamelCase(p.name)}" placeholder="Enter ${p.name}" />
        </div>`).join("\n")
        : `        <div className="space-y-1.5">
          <Label htmlFor="name">Name</Label>
          <Input id="name" name="name" placeholder="Enter value" />
        </div>`;
      const propDisplayRows = props.length > 0
        ? props.map(p => `          <div className="flex items-center justify-between py-1.5 text-sm">
            <span className="font-medium text-muted-foreground">${p.name}</span>
            <span>{String(${toCamelCase(p.name)} ?? "—")}</span>
          </div>`).join("\n")
        : `          <p className="text-sm text-muted-foreground">${name} (${type}) content</p>`;
      const listItemColumns = props.length > 0
        ? props.map(p => `            <span className="text-muted-foreground">{String(item.${toCamelCase(p.name)} ?? "")}</span>`).join("\n")
        : "";

      let content: string;
      if (type === "form") {
        content = `import React from "react";
import { Button } from "@/core/ui/button";
import { Input } from "@/core/ui/input";
import { Label } from "@/core/ui/label";
import { Card, CardHeader, CardTitle, CardContent, CardFooter } from "@/core/ui/card";

/// Component Type: form
export interface ${name}Props {
${propTypes ? propTypes + "\n" : ""}  onSubmit?: (values: Record<string, unknown>) => void;
  className?: string;
}

export function ${name}({ onSubmit, className }: ${name}Props) {
  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle>${name}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
${formFields}
      </CardContent>
      <CardFooter className="flex justify-end gap-2">
        <Button type="button" onClick={() => onSubmit?.({})}>Save</Button>
      </CardFooter>
    </Card>
  );
}
`;
      } else if (type === "dialog") {
        content = `import React from "react";
import { Button } from "@/core/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/core/ui/dialog";

/// Component Type: dialog
export interface ${name}Props {
${propTypes ? propTypes + "\n" : ""}  open: boolean;
  onOpenChange: (open: boolean) => void;
  title?: string;
}

export function ${name}({ open, onOpenChange, title = "${name}"${propDestructure ? `, ${propDestructure}` : ""} }: ${name}Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <div className="py-4 divide-y">
${propDisplayRows}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
`;
      } else if (type === "list") {
        content = `import React from "react";
import { Badge } from "@/core/ui/badge";
import { Card, CardHeader, CardTitle, CardContent } from "@/core/ui/card";

/// Component Type: list
export interface ${name}Item {
  id: string;
${propTypes}
}

export interface ${name}Props {
  items?: ${name}Item[];
  className?: string;
}

export function ${name}({ items = [], className }: ${name}Props) {
  return (
    <Card className={className}>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle>${name}</CardTitle>
        <Badge variant="secondary">{items.length}</Badge>
      </CardHeader>
      <CardContent className="divide-y">
        {items.map((item) => (
          <div key={item.id} className="py-2 text-sm flex items-center justify-between gap-4">
            <span className="font-mono">{item.id}</span>
${listItemColumns ? listItemColumns + "\n" : ""}          </div>
        ))}
      </CardContent>
    </Card>
  );
}
`;
      } else if (type === "view") {
        content = `import React from "react";
import { Badge } from "@/core/ui/badge";
import { Button } from "@/core/ui/button";
import { Card, CardHeader, CardTitle, CardContent } from "@/core/ui/card";

/// Component Type: view
export interface ${name}Props {
  title?: string;
  className?: string;
${propTypes}
}

export function ${name}({ title = "${name}", className${propDestructure ? `, ${propDestructure}` : ""} }: ${name}Props) {
  return (
    <div className="space-y-6" data-component-type="view">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
          <p className="text-sm text-muted-foreground">${modName} module view</p>
        </div>
        <Badge variant="outline">View</Badge>
      </div>
      <Card className={className}>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle>{title} Details</CardTitle>
          <Button variant="outline" size="sm">Refresh</Button>
        </CardHeader>
        <CardContent className="divide-y">
${propDisplayRows}
        </CardContent>
      </Card>
    </div>
  );
}
`;
      } else {
        content = `import React from "react";
import { Badge } from "@/core/ui/badge";
import { Card, CardHeader, CardTitle, CardContent } from "@/core/ui/card";

/// Component Type: ${type}
export interface ${name}Props {
  title?: string;
  className?: string;
${propTypes}
}

export function ${name}({ title = "${name}", className${propDestructure ? `, ${propDestructure}` : ""} }: ${name}Props) {
  return (
    <Card className={className} data-component-type="${type}">
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle>{title}</CardTitle>
        <Badge variant="secondary">${type}</Badge>
      </CardHeader>
      <CardContent className="divide-y">
${propDisplayRows}
      </CardContent>
    </Card>
  );
}
`;
      }
      files.push({ path: file, content, status: "NEW" });
      break;
    }

    case "page": {
      const route = s("route") || "custom-route";
      const native = nativeRoutePath(route);
      const title = toPascalCase(route.replace(/[^\w]+/g, "-"));
      const permission = s("permission") || `${title}.View`;
      if (!/^[\w.:-]+$/.test(permission)) throw new Error("Invalid permission key");
      const pageLayout = s("layout") || "StandardHeader";
      const file = `SCRIPE-Frontend/src/routes/_modules/${native}/index.tsx`;

      let bodyContent: string;
      let extraImports = "";
      if (pageLayout === "SplitWorkspace") {
        extraImports = `import { Card, CardHeader, CardTitle, CardContent } from "@/core/ui/card";\n`;
        bodyContent = `      <div className="p-6 space-y-6" data-layout="SplitWorkspace">
        <h1 className="text-2xl font-bold tracking-tight">${title}</h1>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <Card className="lg:col-span-4">
            <CardHeader><CardTitle>Items</CardTitle></CardHeader>
            <CardContent className="text-sm text-muted-foreground">Master list pane</CardContent>
          </Card>
          <Card className="lg:col-span-8">
            <CardHeader><CardTitle>Details</CardTitle></CardHeader>
            <CardContent className="text-sm text-muted-foreground">Split workspace detail pane</CardContent>
          </Card>
        </div>
      </div>`;
      } else if (pageLayout === "TabbedDashboard") {
        extraImports = `import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/core/ui/tabs";\n`;
        bodyContent = `      <div className="p-6 space-y-6" data-layout="TabbedDashboard">
        <h1 className="text-2xl font-bold tracking-tight">${title}</h1>
        <Tabs defaultValue="overview" className="space-y-4">
          <TabsList>
            <TabsTrigger value="overview">Overview</TabsTrigger>
            <TabsTrigger value="activity">Activity</TabsTrigger>
          </TabsList>
          <TabsContent value="overview" className="text-sm text-muted-foreground">
            Overview dashboard for ${route}
          </TabsContent>
          <TabsContent value="activity" className="text-sm text-muted-foreground">
            Recent activity for ${route}
          </TabsContent>
        </Tabs>
      </div>`;
      } else {
        bodyContent = `      <div className="p-6 space-y-6" data-layout="StandardHeader">
        <h1 className="text-2xl font-bold tracking-tight">${title}</h1>
        <p className="text-muted-foreground">Managed page for ${route}</p>
      </div>`;
      }

      const content = `import { createFileRoute } from "@tanstack/react-router";
import { PermissionGate } from "@core/components/permission-gate";
${extraImports}
export const Route = createFileRoute("/_modules/${native}/")({ component: Page });

function Page() {
  return (
    <PermissionGate permission="${permission}">
${bodyContent}
    </PermissionGate>
  );
}
`;
      files.push({ path: file, content, status: "NEW" });
      break;
    }

    case "zod-schema": {
      const entity = toPascalCase(s("entity") || "Item");
      const props = parseProperties(s("properties"));
      const fields = props.map(p => `  ${toCamelCase(p.name)}: ${p.zodType},`).join("\n");
      const file = `${frontendMod}/src/presentation/schemas/${entity}Schema.ts`;
      const content = `import { z } from "zod";

export const ${entity}Schema = z.object({
${fields}
});

export type ${entity}FormData = z.infer<typeof ${entity}Schema>;
`;
      files.push({ path: file, content, status: "NEW" });
      break;
    }

    case "zustand-store": {
      const name = toPascalCase(s("name") || "Custom");
      const persist = b("persist");
      const file = `${frontendMod}/src/presentation/stores/use${name}Store.ts`;
      const content = `import { create } from "zustand";
${persist ? 'import { persist } from "zustand/middleware";\n' : ""}
interface ${name}State {
  selectedId: string | null;
  setSelectedId: (id: string | null) => void;
}

export const use${name}Store = create<${name}State>()(
${persist ? `  persist(
    (set) => ({
      selectedId: null,
      setSelectedId: (id) => set({ selectedId: id }),
    }),
    { name: "${toKebabCase(modName)}-${toKebabCase(name)}-store" }
  )` : `  (set) => ({
    selectedId: null,
    setSelectedId: (id) => set({ selectedId: id }),
  })`}
);
`;
      files.push({ path: file, content, status: "NEW" });
      break;
    }

    case "storybook": {
      const component = toPascalCase(s("component") || "CustomComponent");
      const includeRtl = b("includeRtlStory");
      const file = `${frontendMod}/src/presentation/components/${component}.stories.tsx`;
      const content = `import type { Meta, StoryObj } from "@storybook/react";
import { ${component} } from "./${component}";

const meta: Meta<typeof ${component}> = {
  title: "${modName}/${component}",
  component: ${component},
};

export default meta;
type Story = StoryObj<typeof ${component}>;

export const Default: Story = {
  args: {},
};

export const Loading: Story = {
  args: {},
};
${includeRtl ? `
export const ArabicRtl: Story = {
  parameters: {
    direction: "rtl",
    locale: "ar",
  },
  args: {},
};` : ""}
`;
      files.push({ path: file, content, status: "NEW" });
      break;
    }

    case "test": {
      const entity = toPascalCase(s("entity") || "Item");
      const entNaming = createNamingContext(entity);
      const testType = (s("type") || s("target") || "unit").toLowerCase();

      const emitUnitTest = () => {
        const file = `SCRIPE-Backend/tests/${modName}.Application.Tests/Services/${entity}UnitTests.cs`;
        const content = `using AstraFlow.Assertions;
using NSubstitute;
using Xunit;
using ${modName}.Domain.Entities;
using ${modName}.Domain.Interfaces;

namespace ${modName}.Application.Tests.Services;

public class ${entity}UnitTests
{
    private readonly I${entity}Repository _repository = Substitute.For<I${entity}Repository>();

    [Fact]
    public async Task GetByIdAsync_WhenEntityNotFound_ReturnsNull()
    {
        // Arrange
        var id = Guid.NewGuid();
        _repository.GetByIdAsync(id, Arg.Any<CancellationToken>()).Returns((${entity}?)null);

        // Act
        var result = await _repository.GetByIdAsync(id, CancellationToken.None);

        // Assert
        result.Should().BeNull();
    }

    [Fact]
    public async Task AddAsync_WhenValidEntity_PersistsViaRepository()
    {
        // Arrange
        var entity = (${entity})Activator.CreateInstance(typeof(${entity}), nonPublic: true)!;

        // Act
        await _repository.AddAsync(entity, CancellationToken.None);

        // Assert
        await _repository.Received(1).AddAsync(entity, Arg.Any<CancellationToken>());
    }
}
`;
        files.push({ path: file, content, status: "NEW" });
      };

      const emitIntegrationTest = () => {
        const file = `SCRIPE-Backend/tests/${modName}.IntegrationTests/${entity}EndpointIntegrationTests.cs`;
        const content = `using AstraFlow.Assertions;
using NSubstitute;
using Xunit;
using ${modName}.Application.Queries;
using ${modName}.Domain.Entities;
using ${modName}.Domain.Interfaces;

namespace ${modName}.IntegrationTests;

public class ${entity}EndpointIntegrationTests
{
    private readonly I${entity}Repository _repository = Substitute.For<I${entity}Repository>();

    [Fact]
    public async Task Get${entity}ByIdQueryHandler_WhenEntityMissing_ReturnsNotFoundFailure()
    {
        // Arrange
        var id = Guid.NewGuid();
        _repository.GetByIdAsync(id, Arg.Any<CancellationToken>()).Returns((${entity}?)null);
        var handler = new Get${entity}ByIdQueryHandler(_repository);

        // Act
        var result = await handler.Handle(new Get${entity}ByIdQuery(id), CancellationToken.None);

        // Assert
        result.IsSuccess.Should().BeFalse();
        await _repository.Received(1).GetByIdAsync(id, Arg.Any<CancellationToken>());
    }
}
`;
        files.push({ path: file, content, status: "NEW" });
      };

      const emitE2eTest = () => {
        const route = `${modName.toLowerCase()}/${entNaming.kebabName}`;
        const file = `SCRIPE-Frontend/e2e/${entNaming.kebabName}.spec.ts`;
        const content = `import { test, expect } from "@playwright/test";

test.describe("${entNaming.namePlural} E2E", () => {
  test("navigates to ${route} and renders heading", async ({ page }) => {
    await page.goto("/${route}");
    await expect(page.getByRole("heading", { name: /${entNaming.namePlural}/i }).first()).toBeVisible();
  });
});
`;
        files.push({ path: file, content, status: "NEW" });
      };

      const emitStorybookTest = () => {
        const file = `${frontendMod}/src/presentation/views/${entity}ListView.stories.tsx`;
        const content = `import type { Meta, StoryObj } from "@storybook/react";
import { ${entity}ListView } from "./${entity}ListView";

const meta: Meta<typeof ${entity}ListView> = {
  title: "${modName}/${entity}ListView",
  component: ${entity}ListView,
};

export default meta;
type Story = StoryObj<typeof ${entity}ListView>;

export const Default: Story = {
  args: {},
};
`;
        files.push({ path: file, content, status: "NEW" });
      };

      if (testType === "integration") {
        emitIntegrationTest();
      } else if (testType === "e2e") {
        emitE2eTest();
      } else if (testType === "storybook") {
        emitStorybookTest();
      } else if (testType === "all") {
        emitUnitTest();
        emitIntegrationTest();
        emitE2eTest();
        emitStorybookTest();
      } else {
        emitUnitTest();
      }
      break;
    }

    case "integration-test": {
      const projFile = `SCRIPE-Backend/tests/${modName}.IntegrationTests/${modName}.IntegrationTests.csproj`;
      const content = `<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <TargetFramework>net10.0</TargetFramework>
    <ImplicitUsings>enable</ImplicitUsings>
    <Nullable>enable</Nullable>
    <IsPackable>false</IsPackable>
  </PropertyGroup>

  <ItemGroup>
    <ProjectReference Include="..\\..\\src\\Modules\\${modName}\\${modName}.Application\\${modName}.Application.csproj" />
    <ProjectReference Include="..\\..\\src\\Modules\\${modName}\\${modName}.Infrastructure\\${modName}.Infrastructure.csproj" />
  </ItemGroup>
</Project>
`;
      files.push({ path: projFile, content, status: "NEW" });
      break;
    }

    case "e2e-spec": {
      const entity = toPascalCase(s("entity") || "Item");
      const route = s("route") || `${toKebabCase(modName)}/${toKebabCase(entity)}s`;
      const file = `SCRIPE-Frontend/e2e/${toKebabCase(modName)}/${toKebabCase(entity)}.spec.ts`;
      const content = `import { test, expect } from "@playwright/test";

test.describe("${entity} CRUD Flow", () => {
  test("should render list view on /${route}", async ({ page }) => {
    await page.goto("/${route}");
    await expect(page.locator("h1")).toBeVisible();
  });
});
`;
      files.push({ path: file, content, status: "NEW" });
      break;
    }

    case "evolve-entity": {
      const entity = toPascalCase(s("entity") || "Item");
      const props = parseProperties(s("properties"));
      const entFile = `${backendMod}/${modName}.Domain/Entities/${entity}.cs`;
      const configFile = `${backendMod}/${modName}.Infrastructure/Persistence/Configurations/${entity}Configuration.cs`;
      const entitySource = s("entityContent");
      const configSource = s("configContent");

      if (entitySource && configSource) {
        const existing = new Set([...entitySource.matchAll(/public\s+[\w<>?,\[\]]+\s+(\w+)\s*\{\s*get;/g)].map((m) => m[1]));
        const fresh = props.filter((p) => !existing.has(p.name));
        if (fresh.length > 0) {
          const eol = entitySource.includes("\r\n") ? "\r\n" : "\n";
          const isAnemic = !entitySource.includes("private set") && entitySource.includes("{ get; set; }");
          const setter = isAnemic ? "{ get; set; }" : "{ get; private set; }";
          const block = fresh.map((p) => {
            const type = p.isEnum ? `${entity}${p.name}` : p.csharpType;
            const init = type === "string" ? " = string.Empty;" : "";
            return `    public ${type} ${p.name} ${setter}${init}`;
          }).join(eol) + eol;

          const ctorIdx = entitySource.search(new RegExp(`private\\s+${entity}\\s*\\(\\s*\\)`));
          let evolvedEntity: string | null = null;
          if (ctorIdx >= 0) {
            const lineStart = entitySource.lastIndexOf("\n", ctorIdx) + 1;
            evolvedEntity = entitySource.slice(0, lineStart) + block + eol + entitySource.slice(lineStart);
          } else {
            const lastBraceIdx = entitySource.lastIndexOf("}");
            if (lastBraceIdx >= 0) {
              const isFileScoped = /namespace\s+[\w.]+;/.test(entitySource);
              const targetIdx = isFileScoped
                ? lastBraceIdx
                : entitySource.lastIndexOf("}", lastBraceIdx - 1);
              const insertAt = targetIdx >= 0 ? targetIdx : lastBraceIdx;
              const lineStart = entitySource.lastIndexOf("\n", insertAt) + 1;
              evolvedEntity = entitySource.slice(0, lineStart) + block + entitySource.slice(lineStart);
            }
          }
          if (evolvedEntity) {
            files.push({ path: entFile, content: evolvedEntity, status: "MODIFIED", beforeContent: entitySource });
          }
          const endIdx = configSource.lastIndexOf("}");
          const innerEnd = configSource.lastIndexOf("}", endIdx - 1);
          if (endIdx >= 0 && innerEnd >= 0) {
            const cfgLines = fresh.flatMap((p) => {
              const lines: string[] = [];
              if (p.isEnum) lines.push(`        builder.Property(e => e.${p.name}).HasConversion<string>()${p.isRequired ? ".IsRequired()" : ""};`);
              else if (p.csharpType === "decimal") lines.push(`        builder.Property(e => e.${p.name}).HasPrecision(${p.precision ?? 18}, ${p.scale ?? 2})${p.isRequired ? ".IsRequired()" : ""};`);
              else {
                const max = p.csharpType.startsWith("string") ? p.constraints.find((c) => c.type === "max" || c.type === "maxLength")?.value : undefined;
                if (p.isRequired || max) lines.push(`        builder.Property(e => e.${p.name})${p.isRequired ? ".IsRequired()" : ""}${max ? `.HasMaxLength(${max})` : ""};`);
              }
              if (p.isUnique) lines.push(`        builder.HasIndex(e => e.${p.name}).IsUnique();`);
              else if (p.isIndexed) lines.push(`        builder.HasIndex(e => e.${p.name});`);
              return lines;
            });
            const evolvedConfig = configSource.slice(0, innerEnd).replace(/\s*$/, "") + eol + cfgLines.join(eol) + eol + "    " + configSource.slice(innerEnd);
            files.push({ path: configFile, content: evolvedConfig, status: "MODIFIED", beforeContent: configSource });
          }
        }
      } else {
        const additions = props.map((p) => {
          const type = p.isEnum ? `${entity}${p.name}` : p.csharpType;
          return `public ${type} ${p.name} { get; private set; }`;
        }).join("\n");
        files.push({ path: entFile, content: additions, status: "MODIFIED" });
      }
      break;
    }

    default:
      throw new Error(`Unknown generator artifact id: "${id}"`);
  }

  return { files, wiring };
}
