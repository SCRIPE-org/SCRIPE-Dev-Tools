/**
 * SCRIPE Codegen — Wiring Intents
 * Declarative description of modifications to existing files.
 * Pure transformation functions apply these intents to string contents in-memory.
 */

export type WiringIntent =
  | { kind: "db-context-dbset"; module: string; entity: string; pluralName: string }
  | { kind: "infra-di-repo"; module: string; entity: string; cached?: boolean }
  | { kind: "infra-di-lookup"; module: string; entity: string }
  | { kind: "infra-di-data-exchange"; module: string; entity: string }
  | { kind: "infra-di-job"; module: string; jobClass: string }
  | { kind: "app-di-mapper"; module: string; entity: string }
  | { kind: "app-di-service"; module: string; name: string; lifetime: "Scoped" | "Transient" | "Singleton" }
  | { kind: "program-middleware"; name: string; order: "BeforeAuth" | "AfterAuth" | "BeforeEndpoints" }
  | { kind: "permission-seeder"; module: string; entity: string }
  | { kind: "webhook-catalog"; module: string; entity: string }
  | { kind: "webhook-registry"; module: string; entity: string }
  | { kind: "entity-type-catalog"; module: string; entity: string }
  | { kind: "entity-existence-checker"; module: string; entity: string }
  | { kind: "entity-type-registry-di"; module: string }
  | { kind: "menu-provider-item"; module: string; entity: string; icon?: string }
  | { kind: "sln-add-module"; module: string }
  | { kind: "api-csproj-ref"; module: string }
  | { kind: "module-registration"; module: string }
  | { kind: "cleanup-job-registration"; module: string }
  | { kind: "appsettings-db"; module: string }
  | { kind: "docker-compose-service"; module: string }
  | { kind: "service-discovery"; module: string }
  | { kind: "gateway-docker-env"; module: string }
  | { kind: "frontend-env"; module: string }
  | { kind: "frontend-tsconfig-alias"; module: string }
  | { kind: "frontend-di-container"; module: string; entity: string }
  | { kind: "frontend-permissions"; module: string; entity: string }
  | { kind: "frontend-entity-permissions"; module: string; entity: string }
  | { kind: "frontend-module-registry"; module: string };

import { toKebabCase } from "./utils/naming.js";

/**
 * Pure helper to apply an intent to existing file content string.
 * Returns the transformed string. If no change was necessary, returns existingContent.
 */
export function applyWiringIntentToContent(intent: WiringIntent, content: string): string {
  switch (intent.kind) {
    case "db-context-dbset": {
      const dbSetRegex = new RegExp(`DbSet<${intent.entity}>\\s+${intent.pluralName}\\b`);
      if (dbSetRegex.test(content)) return content;
      const marker = "// Entity DbSets";
      const dbSetLine = `    public DbSet<${intent.entity}> ${intent.pluralName} => Set<${intent.entity}>();`;
      if (content.includes(marker)) {
        return content.replace(marker, `${marker}\n${dbSetLine}`);
      }
      // fallback before OnModelCreating or end of class
      const fallback = "protected override void OnModelCreating";
      if (content.includes(fallback)) {
        return content.replace(fallback, `${dbSetLine}\n\n    ${fallback}`);
      }
      const lastBrace = content.lastIndexOf("}");
      if (lastBrace !== -1) {
        return content.slice(0, lastBrace) + `${dbSetLine}\n}\n`;
      }
      return content;
    }

    case "infra-di-repo": {
      if (content.includes(`I${intent.entity}Repository`)) return content;
      const marker = "// Repositories";
      const repoLines = intent.cached
        ? `        services.AddScoped<${intent.entity}Repository>();\n        services.AddScoped<I${intent.entity}Repository>(sp => new Cached${intent.entity}Repository(sp.GetRequiredService<${intent.entity}Repository>(), sp.GetRequiredService<Core.Application.Caching.ICacheService>()));`
        : `        services.AddScoped<I${intent.entity}Repository, ${intent.entity}Repository>();`;
      if (content.includes(marker)) {
        return content.replace(marker, `${marker}\n${repoLines}`);
      }
      const returnServices = "return services;";
      if (content.includes(returnServices)) {
        return content.replace(returnServices, `${repoLines}\n        ${returnServices}`);
      }
      return content;
    }

    case "infra-di-lookup": {
      if (content.includes(`${intent.entity}EntityLookupProvider`)) return content;
      let res = content;
      const providerUsing = `using ${intent.module}.Application.Services;`;
      if (!res.includes(providerUsing)) {
        res = `${providerUsing}\n${res}`;
      }
      const lookupLine = `        services.AddScoped<Core.Application.Abstractions.IEntityLookupProvider, ${intent.entity}EntityLookupProvider>();`;
      const returnServices = "return services;";
      if (res.includes(returnServices)) {
        return res.replace(returnServices, `${lookupLine}\n        ${returnServices}`);
      }
      return res;
    }

    case "infra-di-data-exchange": {
      const providerName = `${intent.entity}DataExchangeProvider`;
      if (content.includes(providerName)) return content;

      let updated = content;
      const coreDxUsing = "using Core.Application.DataExchange;";
      const modDxUsing = `using ${intent.module}.Infrastructure.DataExchange;`;
      if (!updated.includes(coreDxUsing)) updated = `${coreDxUsing}\n${updated}`;
      if (!updated.includes(modDxUsing)) updated = `${modDxUsing}\n${updated}`;

      const line = `        services.AddScoped<IEntityDataExchangeProvider, ${providerName}>();`;
      const returnServices = "return services;";
      if (updated.includes(returnServices)) {
        return updated.replace(returnServices, `${line}\n        ${returnServices}`);
      }
      return updated;
    }

    case "infra-di-job": {
      if (content.includes(`AddScoped<${intent.jobClass}>()`)) return content;
      let res = content;
      const jobUsing = `using ${intent.module}.Infrastructure.BackgroundJobs;`;
      if (!res.includes(jobUsing)) {
        res = `${jobUsing}\n${res}`;
      }
      const jobLines = `        services.AddScoped<${intent.jobClass}>();\n        services.AddScoped<Core.Application.Abstractions.IAutoRegisteredJob>(sp => sp.GetRequiredService<${intent.jobClass}>());`;
      const returnServices = "return services;";
      if (res.includes(returnServices)) {
        return res.replace(returnServices, `${jobLines}\n        ${returnServices}`);
      }
      return res;
    }

    case "app-di-mapper": {
      if (content.includes(`${intent.entity}MappingRule`)) return content;
      const marker = "// AstraFlow Mapper Rules";
      const mapLine = `        services.AddSingleton<IAstraFlowRule, ${intent.entity}MappingRule>();`;
      if (content.includes(marker)) {
        return content.replace(marker, `${marker}\n${mapLine}`);
      }
      const returnServices = "return services;";
      if (content.includes(returnServices)) {
        return content.replace(returnServices, `${mapLine}\n        ${returnServices}`);
      }
      return content;
    }

    case "app-di-service": {
      if (content.includes(`I${intent.name}`)) return content;
      let res = content;
      const svcUsing = `using ${intent.module}.Application.Services;`;
      if (!res.includes(svcUsing)) {
        res = `${svcUsing}\n${res}`;
      }
      const svcLine = `        services.Add${intent.lifetime}<I${intent.name}, ${intent.name}>();`;
      const returnServices = "return services;";
      if (res.includes(returnServices)) {
        return res.replace(returnServices, `${svcLine}\n        ${returnServices}`);
      }
      return res;
    }

    case "program-middleware": {
      const mwCall = `app.UseMiddleware<API.Middleware.${intent.name}Middleware>();`;
      if (
        content.includes(mwCall) ||
        content.includes(`UseMiddleware<${intent.name}Middleware>`) ||
        content.includes(`UseMiddleware<API.Middleware.${intent.name}Middleware>`) ||
        content.includes(`app.Use${intent.name}()`)
      ) {
        return content;
      }
      if (intent.order === "BeforeAuth" && content.includes("app.UseAuthentication();")) {
        const target = content.includes("        app.UseAuthentication();") ? "        app.UseAuthentication();" : "app.UseAuthentication();";
        const indent = target.startsWith("        ") ? "        " : "";
        return content.replace(target, `${indent}${mwCall}\n${target}`);
      }
      if (intent.order === "AfterAuth" && content.includes("app.UseAuthorization();")) {
        const target = content.includes("        app.UseAuthorization();") ? "        app.UseAuthorization();" : "app.UseAuthorization();";
        const indent = target.startsWith("        ") ? "        " : "";
        return content.replace(target, `${target}\n${indent}${mwCall}`);
      }
      if (content.includes("app.MapControllers();")) {
        const target = content.includes("        app.MapControllers();") ? "        app.MapControllers();" : "app.MapControllers();";
        const indent = target.startsWith("        ") ? "        " : "";
        return content.replace(target, `${indent}${mwCall}\n${target}`);
      }
      return `${content}\n${mwCall}\n`;
    }

    case "frontend-di-container": {
      if (content.includes(`${intent.entity}Repository`)) return content;
      // Add repo imports and container wiring
      let res = content;
      const kebab = toKebabCase(intent.entity);
      const importMarker = "// Services & Repositories";
      const importLines = `import { ${intent.entity}Service } from "./${kebab}/src/data/services/${intent.entity}Service";\nimport { ${intent.entity}Repository } from "./${kebab}/src/data/repositories/${intent.entity}Repository";\nimport type { I${intent.entity}Repository } from "./${kebab}/src/domain/interfaces/I${intent.entity}Repository";`;
      if (res.includes(importMarker)) {
        res = res.replace(importMarker, `${importMarker}\n${importLines}`);
      } else {
        res = `${importLines}\n${res}`;
      }
      const camel = intent.entity.charAt(0).toLowerCase() + intent.entity.slice(1);
      const containerProp = `  ${camel}Repository: I${intent.entity}Repository;`;
      const interfaceMarker = "export interface ";
      if (res.includes(interfaceMarker)) {
        const interfaceStart = res.indexOf(interfaceMarker);
        const braceOpen = res.indexOf("{", interfaceStart);
        if (braceOpen !== -1) {
          res = res.slice(0, braceOpen + 1) + `\n${containerProp}` + res.slice(braceOpen + 1);
        }
      }
      return res;
    }

    default:
      // Other intents have safe fallbacks or are handled by cli adapters
      return content;
  }
}

import type { RepoLayout } from "./types.js";
import { DEFAULT_LAYOUT } from "./types.js";

export function getWiringIntentPath(intent: WiringIntent, layout: RepoLayout = DEFAULT_LAYOUT): string {
  switch (intent.kind) {
    case "db-context-dbset":
      return `${layout.backendModulePath(intent.module)}/${intent.module}.Infrastructure/Persistence/${intent.module}DbContext.cs`;
    case "infra-di-repo":
    case "infra-di-lookup":
    case "infra-di-data-exchange":
    case "infra-di-job":
      return `${layout.backendModulePath(intent.module)}/${intent.module}.Infrastructure/DependencyInjection.cs`;
    case "app-di-mapper":
    case "app-di-service":
      return `${layout.backendModulePath(intent.module)}/${intent.module}.Application/DependencyInjection.cs`;
    case "permission-seeder":
      return `SCRIPE-Backend/src/Modules/Identity/Identity.Infrastructure/Persistence/Seeding/PermissionSeeder.cs`;
    case "frontend-di-container":
      return `${layout.frontendModulePath(intent.module)}/di.ts`;
    case "sln-add-module":
      return "SCRIPE-Backend/SCRIPE-Backend.slnx";
    case "api-csproj-ref":
      return "SCRIPE-Backend/src/Host/API/API.csproj";
    case "module-registration":
      return "SCRIPE-Backend/src/Host/API/Program.cs";
    case "program-middleware":
      return "SCRIPE-Backend/src/Host/API/Extensions/MiddlewarePipeline.cs";
    case "appsettings-db":
      return "SCRIPE-Backend/src/Host/API/appsettings.json";
    case "frontend-module-registry":
      return "SCRIPE-Frontend/src/core/locales/module-registry.ts";
    case "frontend-permissions":
    case "frontend-entity-permissions":
      return "SCRIPE-Frontend/src/core/common/types/permissions.ts";
    default:
      return `${layout.backendModulePath((intent as any).module || "")}`;
  }
}

