/**
 * SCRIPE Codegen — Wiring Intents
 * Declarative description of modifications to existing files.
 * Pure transformation functions apply these intents to string contents in-memory.
 */

export type WiringIntent =
  | { kind: "db-context-dbset"; module: string; entity: string; pluralName: string }
  | { kind: "infra-di-repo"; module: string; entity: string }
  | { kind: "app-di-mapper"; module: string; entity: string }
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
      const repoLines = `        services.AddScoped<I${intent.entity}Repository, ${intent.entity}Repository>();`;
      if (content.includes(marker)) {
        return content.replace(marker, `${marker}\n${repoLines}`);
      }
      const returnServices = "return services;";
      if (content.includes(returnServices)) {
        return content.replace(returnServices, `${repoLines}\n        ${returnServices}`);
      }
      return content;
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
      return `${layout.backendModulePath(intent.module)}/${intent.module}.Infrastructure/DependencyInjection.cs`;
    case "app-di-mapper":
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

