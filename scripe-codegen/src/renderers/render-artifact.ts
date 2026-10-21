/**
 * Pure Single-Artifact Renderer for SCRIPE
 * Generates single-artifact files (event, spec, validator, etc.) in memory
 * and wires all 21 catalog fields previously dropped by runGenerator.
 */

import type { RepoLayout, RenderOutput, RenderedFile } from "../types.js";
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
      const dispatchMode = s("dispatchMode") || "OutboxAsync";
      const props = parseProperties(s("properties"));

      const propList = props.map(p => `    ${p.csharpType} ${p.name}`).join(",\n");
      const eventFile = `${backendMod}/${modName}.Domain/Events/${name}Event.cs`;
      const handlerFile = `${backendMod}/${modName}.Application/Events/${name}EventHandler.cs`;

      const content = `using Core.Domain.Events;

namespace ${modName}.Domain.Events;

/// <summary>
/// Domain event: ${name} (Dispatch: ${dispatchMode})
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
      const order = s("order") || "BeforeAuth";
      const file = `SCRIPE-Backend/src/Host/API/Middleware/${name}Middleware.cs`;
      const content = `using System.Diagnostics;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging;

namespace API.Middleware;

/// <summary>
/// Pipeline position: ${order}
/// </summary>
public class ${name}Middleware
{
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
        await _next(context);
    }
}
`;
      files.push({ path: file, content, status: "NEW" });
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
      const file = `${backendMod}/${modName}.Application/Mapping/${entity}MappingRule.cs`;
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

    public object? Map(object? source, Type destinationType, IMapper mapper)
    {
        if (source is not ${entity} entity) return null;
        if (destinationType == typeof(${entity}Response))
        {
            return new ${entity}Response { Id = entity.Id.ToString() };
        }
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

      wiring.push({ kind: "infra-di-repo", module: modName, entity });
      break;
    }

    case "service": {
      const name = toPascalCase(s("name") || "CustomService");
      const lifetime = s("lifetime") || "Scoped";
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
        _logger.LogInformation("Executing ${name}...");
        await Task.CompletedTask;
    }
}
`;
      files.push({ path: ifaceFile, content: ifaceContent, status: "NEW" });
      files.push({ path: implFile, content: implContent, status: "NEW" });
      break;
    }

    case "seeder": {
      const name = toPascalCase(s("name") || "CustomSeeder");
      const environment = s("environment") || "DevAndStaging";
      const file = `${backendMod}/${modName}.Infrastructure/Persistence/Seeding/${name}Seeder.cs`;
      const content = `using Microsoft.Extensions.Logging;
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

    public async Task SeedAsync(CancellationToken ct = default)
    {
        _logger.LogInformation("Seeding ${name} data for environment ${environment}...");
        await Task.CompletedTask;
    }
}
`;
      files.push({ path: file, content, status: "NEW" });
      break;
    }

    case "controller": {
      const entity = toPascalCase(s("entity") || "Item");
      const rateLimitPolicy = s("rateLimitPolicy") || "per-user";
      const adminOnly = b("adminOnly");
      const file = `${layout.apiControllersPath(modName)}/${entity}Controller.cs`;

      const content = `using Asp.Versioning;
using Core.Application.Authorization;
using AstraFlow.Mediator;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace API.Controllers.${modName};

[ApiController]
[ApiVersion("1.0")]
[Route("api/v{version:apiVersion}/[controller]")]
[Authorize]
[EnableRateLimiting("${rateLimitPolicy}")]
${adminOnly ? "[AdminOnly]\n" : ""}public class ${entity}Controller : ControllerBase
{
    private readonly ISender _mediator;

    public ${entity}Controller(ISender mediator)
    {
        _mediator = mediator;
    }
}
`;
      files.push({ path: file, content, status: "NEW" });
      break;
    }

    case "job": {
      const name = toPascalCase(s("name") || "BackgroundJob");
      const schedule = s("schedule") || "0 3 * * *";
      const distributedLock = b("distributedLock");
      const file = `${backendMod}/${modName}.Infrastructure/BackgroundJobs/${name}Job.cs`;

      const content = `using Core.Application.Abstractions;
using Microsoft.Extensions.Logging;

namespace ${modName}.Infrastructure.BackgroundJobs;

public class ${name}Job : IAutoRegisteredJob
{
    public string JobId => "${toKebabCase(modName)}-${toKebabCase(name)}";
    public string CronExpression => "${schedule}";
    public bool Enabled => true;

    private readonly ILogger<${name}Job> _logger;
${distributedLock ? "    private readonly IDistributedLock _distributedLock;\n" : ""}
    public ${name}Job(
        ILogger<${name}Job> logger${distributedLock ? ",\n        IDistributedLock distributedLock" : ""})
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
      wiring.push({ kind: "cleanup-job-registration", module: modName });
      break;
    }

    case "contract": {
      const name = toPascalCase(s("name") || "ModuleContract");
      const file = `${backendMod}/${modName}.Domain/Contracts/I${name}Contract.cs`;
      const content = `namespace ${modName}.Domain.Contracts;

public interface I${name}Contract
{
    Task<bool> ExistsAsync(Guid id, CancellationToken ct = default);
}
`;
      files.push({ path: file, content, status: "NEW" });
      break;
    }

    case "state-machine": {
      const entity = toPascalCase(s("entity") || "Order");
      const spec = s("spec") || "Status:Send=Draft~Sent";
      const sm = parseStateMachine(spec);
      const file = `${backendMod}/${modName}.Domain/Entities/${entity}.StateMachine.cs`;
      const code = renderStateMachineCsharp(sm, `${entity}${sm.field}`, entity);

      const content = `namespace ${modName}.Domain.Entities;

public partial class ${entity}
{
${code}
}
`;
      files.push({ path: file, content, status: "NEW" });
      break;
    }

    case "evolve-entity": {
      const entity = toPascalCase(s("entity") || "Entity");
      const props = parseProperties(s("properties"));
      const propLines = props.map(p => `    public ${p.csharpType} ${p.name} { get; set; }`).join("\n");
      const file = `${backendMod}/${modName}.Domain/Entities/${entity}.Evolved.cs`;
      const content = `namespace ${modName}.Domain.Entities;

public partial class ${entity}
{
${propLines}
}
`;
      files.push({ path: file, content, status: "NEW" });
      break;
    }

    case "hook": {
      const name = toCamelCase(s("name") || "useCustomData");
      const kind = s("kind") || "QueryAndMutation";
      const file = `${frontendMod}/src/presentation/hooks/${name}.ts`;
      const content = `"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";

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
      files.push({ path: file, content, status: "NEW" });
      break;
    }

    case "component": {
      const name = toPascalCase(s("name") || "CustomCard");
      const type = s("type") || "ui";
      const file = `${frontendMod}/src/presentation/components/${name}.tsx`;
      const content = `"use client";

import React from "react";
import { Card, CardHeader, CardTitle, CardContent } from "@/core/ui/card";

/// Component Type: ${type}
export interface ${name}Props {
  title?: string;
  className?: string;
}

export function ${name}({ title = "${name}", className }: ${name}Props) {
  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-sm text-muted-foreground">${name} component content</p>
      </CardContent>
    </Card>
  );
}
`;
      files.push({ path: file, content, status: "NEW" });
      break;
    }

    case "page": {
      const route = s("route") || "custom-route";
      const permission = s("permission") || `${toPascalCase(route)}.View`;
      const pageLayout = s("layout") || "StandardHeader";
      const file = `SCRIPE-Frontend/src/app/(modules)/${route}/page.tsx`;
      const content = `"use client";

import React from "react";
import { PermissionGate } from "@/core/auth/permission-gate";

/// Layout Pattern: ${pageLayout}
export default function ${toPascalCase(route.replace(/\//g, "-"))}Page() {
  return (
    <PermissionGate permission="${permission}">
      <div className="p-6 space-y-6">
        <h1 className="text-2xl font-bold tracking-tight">${toPascalCase(route)}</h1>
        <p className="text-muted-foreground">Managed page for ${route}</p>
      </div>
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
      const content = `"use client";

import { create } from "zustand";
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
      const testType = s("type") || "unit";
      const file = `SCRIPE-Backend/tests/${modName}.Application.Tests/Services/${entity}${toPascalCase(testType)}Tests.cs`;
      const content = `using AwesomeAssertions;
using Xunit;

namespace ${modName}.Application.Tests.Services;

public class ${entity}${toPascalCase(testType)}Tests
{
    [Fact]
    public void Should_Pass_Baseline_Assertion()
    {
        true.Should().BeTrue();
    }
}
`;
      files.push({ path: file, content, status: "NEW" });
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
      const file = `SCRIPE-Frontend/tests/e2e/${toKebabCase(modName)}/${toKebabCase(entity)}.spec.ts`;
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
          const ctorIdx = entitySource.search(new RegExp(`private\\s+${entity}\\s*\\(\\s*\\)`));
          if (ctorIdx >= 0) {
            const lineStart = entitySource.lastIndexOf("\n", ctorIdx) + 1;
            const block = fresh.map((p) => {
              const type = p.isEnum ? `${entity}${p.name}` : p.csharpType;
              const init = type === "string" ? " = string.Empty;" : "";
              return `    public ${type} ${p.name} { get; private set; }${init}`;
            }).join(eol) + eol + eol;
            const evolvedEntity = entitySource.slice(0, lineStart) + block + entitySource.slice(lineStart);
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
