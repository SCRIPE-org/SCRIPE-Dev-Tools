/**
 * Backend Module Auto-Wirers
 * Extracted from module-generator.ts.
 *
 * Each function wires a newly generated module into an existing project file:
 * - wireApiCsproj      → adds ProjectReferences to API.csproj
 * - wireProgramCs      → adds using + module registration to ModuleRegistration.cs
 * - wirePermissionSeeder → seeds CRUD permissions in PermissionSeeder.cs
 * - wireCleanupJobRegistration → registers soft-delete job in BackgroundJobsConfiguration.cs
 * - wireAppsettingsDatabase   → adds module DB config to appsettings.json
 * - wireDockerCompose         → adds service block to docker-compose.yml
 * - wireServiceDiscovery      → registers module URL in ServiceDiscovery config
 * - wireGatewayDockerEnv      → adds env vars to gateway service in docker-compose.yml
 * - wireFrontendEnv           → adds VITE_* env vars to .env / .env.example
 */

import { join } from "path";
import { existsSync, writeFileSync, readFileSync } from "fs";
import { readFile, insertBefore, stripJsonComments } from "../../utils/file-ops.js";
import type { NamingContext } from "../../utils/naming.js";

// ─── API.csproj ───────────────────────────────────────────────────────────────

/**
 * Add ProjectReferences from API.csproj → Infrastructure.csproj & Application.csproj
 */
export function wireApiCsproj(apiCsprojPath: string, moduleName: string): void {
  let content = readFile(apiCsprojPath);
  const infraRef = `    <ProjectReference Include="..\\..\\Modules\\${moduleName}\\${moduleName}.Infrastructure\\${moduleName}.Infrastructure.csproj" />`;
  const appRef = `    <ProjectReference Include="..\\..\\Modules\\${moduleName}\\${moduleName}.Application\\${moduleName}.Application.csproj" />`;

  const refsToAdd: string[] = [];
  if (!content.includes(`${moduleName}.Infrastructure.csproj`)) refsToAdd.push(infraRef);
  if (!content.includes(`${moduleName}.Application.csproj`)) refsToAdd.push(appRef);
  if (refsToAdd.length === 0) return;

  const projectRefMarker = '<ProjectReference Include=';
  if (content.includes(projectRefMarker)) {
    const lastRef = content.lastIndexOf(projectRefMarker);
    const closingTag = content.indexOf("</ItemGroup>", lastRef);
    if (closingTag !== -1) {
      const before = content.slice(0, closingTag);
      const after = content.slice(closingTag);
      writeFileSync(apiCsprojPath, before + refsToAdd.join("\r\n") + "\r\n  " + after, "utf-8");
      return;
    }
  }
  insertBefore(apiCsprojPath, "</Project>", `  <ItemGroup>\r\n  ${refsToAdd.join("\r\n  ")}\r\n  </ItemGroup>\r\n\r\n`);
}

// ─── Program.cs ───────────────────────────────────────────────────────────────

/**
 * Add module registration to ModuleRegistration.cs (extracted from Program.cs):
 * 1. Add "using {Module}.Infrastructure;" import
 * 2. Add a conditional block with astraFlow assembly + module services registration
 */
export function wireProgramCs(moduleRegPath: string, moduleName: string): void {
  let content = readFile(moduleRegPath);

  const usingLine = `using ${moduleName}.Infrastructure;\r\n`;
  if (!content.includes(usingLine.trim())) {
    // Anchor on real top-level "using X;" directives only (line-start match), not
    // on any occurrence of the substring "using " — this file's own XML doc comment
    // describes the CLI's anchor patterns using literal example text like
    // `"using {Module}.Infrastructure;"`, which would otherwise false-positive-match
    // and splice the new using statement into the middle of that comment.
    const namespaceIdx = content.indexOf("\nnamespace ");
    const usingBlock = namespaceIdx !== -1 ? content.slice(0, namespaceIdx) : content;
    const usingDirectives = [...usingBlock.matchAll(/^using [^\r\n]*;[ \t]*$/gm)];
    const lastMatch = usingDirectives[usingDirectives.length - 1];
    if (lastMatch) {
      const matchEnd = lastMatch.index! + lastMatch[0].length;
      const endOfLine = content.indexOf("\r\n", matchEnd);
      const insertPoint = endOfLine !== -1 ? endOfLine + 2 : matchEnd;
      content = content.slice(0, insertPoint) + usingLine + content.slice(insertPoint);
    }
  }

  const moduleReg = `builder.Services.Add${moduleName}Module(builder.Configuration);`;
  if (!content.includes(moduleReg)) {
    const coreAppLine = "builder.Services.AddCoreApplication(";
    const coreAppIdx = content.indexOf(coreAppLine);
    if (coreAppIdx !== -1) {
      const commentLine = "// Register Core Application";
      const commentIdx = content.lastIndexOf(commentLine, coreAppIdx);
      if (commentIdx !== -1) {
        const lineStart = content.lastIndexOf("\r\n", commentIdx);
        const insertPoint = lineStart !== -1 ? lineStart : commentIdx;
        const newBlock =
          `\r\nif (isMonolith || moduleName.Equals("${moduleName}", StringComparison.OrdinalIgnoreCase))\r\n` +
          `{\r\n` +
          `    mediatorAssemblies.Add(typeof(${moduleName}.Application.DependencyInjection));\r\n` +
          `    ${moduleReg}\r\n` +
          `}\r\n`;
        content = content.slice(0, insertPoint) + newBlock + content.slice(insertPoint);
      }
    }
  }

  writeFileSync(moduleRegPath, content, "utf-8");
}

// ─── PermissionSeeder.cs ──────────────────────────────────────────────────────

/**
 * Append CRUD permissions for the new module to Identity's PermissionSeeder.cs.
 */
export function wirePermissionSeeder(seederPath: string, naming: NamingContext, moduleName: string): void {
  let content = readFile(seederPath);
  const resourceKey = naming.kebabNamePlural;
  if (content.includes(`"${resourceKey}"`)) return;

  const category = `${naming.name} Management`;
  const permissions = [
 { action: "view", descEn: `View the list of ${naming.camelNamePlural} and their basic information.`, descAr: ` ${naming.namePlural} .`, nameEn: `View ${naming.namePlural}`, nameAr: ` ${naming.namePlural}` },
 { action: "create", descEn: `Create new ${naming.camelName} records.`, descAr: ` ${naming.name} .`, nameEn: `Create ${naming.name}`, nameAr: ` ${naming.name}` },
 { action: "update", descEn: `Modify existing ${naming.camelName} details.`, descAr: ` ${naming.name} .`, nameEn: `Update ${naming.name}`, nameAr: ` ${naming.name}` },
 { action: "delete", descEn: `Delete a ${naming.camelName} record (soft delete).`, descAr: ` ${naming.name} ( ).`, nameEn: `Delete ${naming.name}`, nameAr: ` ${naming.name}` },
  ];

  const pCalls = permissions.map(p =>
    `            P(\r\n` +
    `                "${resourceKey}",\r\n` +
    `                "${p.action}",\r\n` +
    `                "${p.descEn}",\r\n` +
    `                "${p.descAr}",\r\n` +
    `                "${category}",\r\n` +
    `                "${p.nameEn}",\r\n` +
    `                "${p.nameAr}",\r\n` +
    `                "${moduleName}"\r\n` +
    `            )`
  ).join(",\r\n");

  const block =
    `\r\n            // ═══ ${naming.name.toUpperCase()} MANAGEMENT (4 permissions) ═══\r\n` +
    pCalls + ",";

  const getDefsIdx = content.indexOf("GetDefinitions()");
  if (getDefsIdx === -1) return;
  const afterGetDefs = content.substring(getDefsIdx);
  const closingMatch = afterGetDefs.lastIndexOf("};");
  if (closingMatch === -1) return;
  const absoluteClosingIdx = getDefsIdx + closingMatch;
  const lastNewline = content.lastIndexOf("\r\n", absoluteClosingIdx);
  if (lastNewline === -1) return;
  content = content.slice(0, lastNewline) + block + content.slice(lastNewline);
  writeFileSync(seederPath, content, "utf-8");
}

// ─── BackgroundJobsConfiguration.cs ──────────────────────────────────────────

/**
 * Wire the module's SoftDeleteCleanupJob into BackgroundJobsConfiguration.cs.
 */
export function wireCleanupJobRegistration(bgConfigPath: string, naming: NamingContext): void {
  let content = readFile(bgConfigPath);
  const jobType = `${naming.name}.Infrastructure.BackgroundJobs.${naming.name}SoftDeleteCleanupJob`;
  if (content.includes(jobType)) return;

  const closeHangfireMarker = "} // Close if (settings.UseHangfire)";
  const closeIdx = content.indexOf(closeHangfireMarker);
  if (closeIdx !== -1) {
    const diBlock =
      `\r\n            // Register ${naming.name} cleanup job when module is loaded\r\n` +
      `            {\r\n` +
      `                var ${naming.camelName}Loaded = string.IsNullOrEmpty(moduleName)\r\n` +
      `                    || moduleName.Equals("${naming.name}", StringComparison.OrdinalIgnoreCase);\r\n` +
      `                if (${naming.camelName}Loaded)\r\n` +
      `                {\r\n` +
      `                    services.AddScoped<${jobType}>();\r\n` +
      `                }\r\n` +
      `            }\r\n`;
    content = content.slice(0, closeIdx) + diBlock + "        " + content.slice(closeIdx);
  }

  const registerMethodMarker = "public static void RegisterRecurringJobs(";
  const registerIdx = content.indexOf(registerMethodMarker);
  if (registerIdx !== -1) {
    const scheduleBlock =
      `\r\n            // Register ${naming.name} cleanup job\r\n` +
      `            {\r\n` +
      `                var ${naming.camelName}Loaded = string.IsNullOrEmpty(moduleName)\r\n` +
      `                    || moduleName.Equals("${naming.name}", StringComparison.OrdinalIgnoreCase);\r\n` +
      `                if (${naming.camelName}Loaded)\r\n` +
      `                {\r\n` +
      `                    RecurringJob.AddOrUpdate<${jobType}>(\r\n` +
      `                        "${naming.kebabName}-soft-delete-cleanup",\r\n` +
      `                        job => job.ExecuteAsync(CancellationToken.None),\r\n` +
      `                        cleanupOptions.CronExpression,\r\n` +
      `                        new RecurringJobOptions\r\n` +
      `                        {\r\n` +
      `                            TimeZone = TimeZoneInfo.Local,\r\n` +
      `                            MisfireHandling = MisfireHandlingMode.Relaxed,\r\n` +
      `                        }\r\n` +
      `                    );\r\n` +
      `                }\r\n` +
      `            }\r\n`;

    const emailMarker = "Deferred Email Processing";
    const emailIdx = content.indexOf(emailMarker, registerIdx);
    if (emailIdx !== -1) {
      const cleanupCloseIdx = content.lastIndexOf("}", emailIdx);
      if (cleanupCloseIdx !== -1 && cleanupCloseIdx > registerIdx) {
        content = content.slice(0, cleanupCloseIdx) + scheduleBlock + "        " + content.slice(cleanupCloseIdx);
      }
    } else {
      const nextMethodMarker = "public static IApplicationBuilder UseBackgroundJobsConfiguration(";
      const nextMethodIdx = content.indexOf(nextMethodMarker, registerIdx);
      if (nextMethodIdx !== -1) {
        const methodCloseIdx = content.lastIndexOf("    }", nextMethodIdx);
        if (methodCloseIdx !== -1 && methodCloseIdx > registerIdx) {
          content = content.slice(0, methodCloseIdx) + scheduleBlock + content.slice(methodCloseIdx);
        }
      }
    }
  }

  const usingLine = `using ${naming.name}.Infrastructure.BackgroundJobs;\r\n`;
  if (!content.includes(usingLine.trim())) {
    const namespaceIdx = content.indexOf("namespace ");
    if (namespaceIdx !== -1) {
      const beforeNamespace = content.slice(0, namespaceIdx);
      const lastUsing = beforeNamespace.lastIndexOf("using ");
      const endOfLine = content.indexOf("\r\n", lastUsing);
      if (endOfLine !== -1) {
        content = content.slice(0, endOfLine + 2) + usingLine + content.slice(endOfLine + 2);
      }
    }
  }

  writeFileSync(bgConfigPath, content, "utf-8");
}

// ─── appsettings.json ─────────────────────────────────────────────────────────

/**
 * Wire the module's database configuration into appsettings.json.
 */
export function wireAppsettingsDatabase(appsettingsPath: string, moduleName: string): void {
  const raw = readFile(appsettingsPath);
  const json = JSON.parse(stripJsonComments(raw));
  if (!json.Database) json.Database = {};
  if (!json.Database.Modules) json.Database.Modules = {};
  if (json.Database.Modules[moduleName]) return;
  json.Database.Modules[moduleName] = {
    Provider: json.Database.Provider || "PostgreSql",
    ConnectionString: json.Database.ConnectionString || `Host=localhost;Port=5432;Database=SCRIPE_SHARED;Username=postgres;Password=1598741258;`,
    Schema: moduleName.toLowerCase(),
  };
  writeFileSync(appsettingsPath, JSON.stringify(json, null, 2) + "\n", "utf-8");
}

// ─── docker-compose.yml (module service) ─────────────────────────────────────

/**
 * Wire a new service block into docker-compose.yml for microservice mode.
 */
export function wireDockerCompose(dockerPath: string, naming: NamingContext): void {
  let content = readFile(dockerPath);
  const kebab = naming.kebabName.toLowerCase();
  if (content.includes(`MODULE_NAME=${naming.name}`)) return;

  const portPattern = /"(50\d+):8080"/g;
  let maxPort = 5000;
  let m: RegExpExecArray | null;
  while ((m = portPattern.exec(content)) !== null) {
    const port = parseInt(m[1], 10);
    if (port > maxPort) maxPort = port;
  }
  const nextPort = maxPort + 1;

  const serviceBlock =
 `\n # ── ${naming.name} Module -- Port ${nextPort} (uses SQL Server) ──\n` +
    `  ${kebab}:\n` +
    `    build:\n      context: .\n      dockerfile: Dockerfile\n` +
    `    ports:\n      - "${nextPort}:8080"\n` +
    `    environment:\n` +
    `      - ASPNETCORE_ENVIRONMENT=Development\n` +
    `      - MODULE_NAME=${naming.name}\n` +
    `      - Cache__RedisConnectionString=redis:6379\n` +
    `      - EventBus__RabbitMqHost=rabbitmq\n` +
    `      - Database__Modules__${naming.name}__ConnectionString=Server=host.docker.internal\\SEIF;Database=${naming.name};User Id=sa;Password=15987412;TrustServerCertificate=True;\n` +
    `    depends_on:\n      redis:\n        condition: service_started\n      rabbitmq:\n        condition: service_healthy\n` +
    `    networks:\n      - scripe-network\n`;

  const redisMarker = "  # ── Redis";
  const redisIdx = content.indexOf(redisMarker);
  if (redisIdx !== -1) {
    content = content.slice(0, redisIdx) + serviceBlock + "\n" + content.slice(redisIdx);
  } else {
    const volumesIdx = content.indexOf("volumes:");
    if (volumesIdx !== -1) content = content.slice(0, volumesIdx) + serviceBlock + "\n" + content.slice(volumesIdx);
  }

  writeFileSync(dockerPath, content, "utf-8");
}

// ─── ServiceDiscovery ─────────────────────────────────────────────────────────

/**
 * Wire ServiceDiscovery entry in appsettings.json for the API gateway.
 * Returns the port number assigned, or 0 if skipped.
 */
export function wireServiceDiscovery(appsettingsPath: string, moduleName: string): number {
  const raw = readFile(appsettingsPath);
  const json = JSON.parse(stripJsonComments(raw));
  if (!json.ServiceDiscovery) json.ServiceDiscovery = {};
  if (!json.ServiceDiscovery.Services) json.ServiceDiscovery.Services = {};
  if (json.ServiceDiscovery.Services[moduleName]) return 0;

  let maxPort = 5000;
  for (const url of Object.values(json.ServiceDiscovery.Services) as string[]) {
    const m = url.match(/:(\d+)$/);
    if (m) { const port = parseInt(m[1], 10); if (port > maxPort) maxPort = port; }
  }
  const moduleCount = json.Database?.Modules ? Object.keys(json.Database.Modules).length : 0;
  const nextPort = Math.max(maxPort + 1, 5000 + moduleCount + 1);
  json.ServiceDiscovery.Services[moduleName] = `http://localhost:${nextPort}`;
  writeFileSync(appsettingsPath, JSON.stringify(json, null, 2) + "\n", "utf-8");
  return nextPort;
}

// ─── docker-compose.yml (gateway env) ────────────────────────────────────────

/**
 * Wire the gateway service section in docker-compose.yml with ServiceDiscovery env var.
 */
export function wireGatewayDockerEnv(dockerPath: string, naming: NamingContext): void {
  let content = readFile(dockerPath);
  const kebab = naming.kebabName.toLowerCase();
  const envVar = `ServiceDiscovery__Services__${naming.name}=http://${kebab}:8080`;
  if (content.includes(envVar)) return;

  const dbEnvVar = `Database__Modules__${naming.name}__ConnectionString=Server=host.docker.internal\\SEIF;Database=${naming.name};User Id=sa;Password=15987412;TrustServerCertificate=True;`;
  const gatewayMarker = "MODULE_NAME=Gateway";
  const gatewayIdx = content.indexOf(gatewayMarker);
  if (gatewayIdx === -1) return;
  const gatewayEnd = content.indexOf("depends_on:", gatewayIdx);
  if (gatewayEnd === -1) return;

  const gatewayEnvSection = content.slice(gatewayIdx, gatewayEnd);
  const lines = gatewayEnvSection.split("\n");
  let lastRelevantLineOffset = -1;
  let cumOffset = gatewayIdx;
  for (const line of lines) {
    if (line.includes("ServiceDiscovery__Services__") || line.includes("Database__Modules__")) {
      lastRelevantLineOffset = cumOffset + line.length;
    }
    cumOffset += line.length + 1;
  }
  if (lastRelevantLineOffset === -1) return;

  const insertions =
    `\n      - ${envVar}` +
    (content.includes(dbEnvVar) ? "" : `\n      - ${dbEnvVar}`);

  content = content.slice(0, lastRelevantLineOffset) + insertions + content.slice(lastRelevantLineOffset);
  writeFileSync(dockerPath, content, "utf-8");
}

// ─── .env / .env.example ─────────────────────────────────────────────────────

/**
 * Wire frontend .env and .env.example with module-specific API URL.
 */
export function wireFrontendEnv(frontendRoot: string, naming: NamingContext, port?: number): void {
  if (!existsSync(frontendRoot)) return;
  const envPath = join(frontendRoot, ".env");
  const envExamplePath = join(frontendRoot, ".env.example");
  const envVarName = `NEXT_PUBLIC_${naming.name.toUpperCase()}_API_URL`;
  const envValue = port ? `http://localhost:${port}/api` : "";
  const viteName = envVarName.replace("NEXT_PUBLIC_", "VITE_");
  const envLine = `${viteName}=${envValue}`;
  const commentLine = `# ${naming.name} Module (leave empty to use VITE_API_URL as fallback)`;

  const baseEnvContent = [
    "# ============================================",
    "# SCRIPE Frontend Environment Variables",
    "# ============================================",
    "",
    "# Base API URL (monolith mode - all modules use this)",
    "VITE_API_URL=http://localhost:5035/api",
    "",
    "# ── Module-Specific API URLs (microservice mode) ──",
    "# Leave empty to use VITE_API_URL as fallback",
    "",
  ].join("\n");

  const appendEnv = (filePath: string) => {
    if (!existsSync(filePath)) {
      writeFileSync(filePath, baseEnvContent + `${commentLine}\n${envLine}\n`, "utf-8");
    } else {
      let c = readFileSync(filePath, "utf-8");
      const activeKey = new RegExp(`^[ \\t]*(?:export[ \\t]+)?${viteName}[ \\t]*=`, "m");
      const oldKey = new RegExp(`^([ \\t]*(?:export[ \\t]+)?)${envVarName}(?=[ \\t]*=)`, "gm");
      if (activeKey.test(c)) return;
      const migrated = c.replace(oldKey, "$1" + viteName);
      if (migrated !== c) {
        writeFileSync(filePath, migrated, "utf-8");
      } else {
        if (!c.endsWith("\n")) c += "\n";
        c += `\n${commentLine}\n${envLine}\n`;
        writeFileSync(filePath, c, "utf-8");
      }
    }
  };

  appendEnv(envPath);
  appendEnv(envExamplePath);

  // Wire ENV_MAP in api-factory.ts
  const apiFactoryPath = join(frontendRoot, "src", "core", "services", "api-factory.ts");
  if (existsSync(apiFactoryPath)) {
    let c = readFileSync(apiFactoryPath, "utf-8");
    const mapEntry = `${naming.name.toUpperCase()}: process.env.${viteName}`;
    const legacyEntry = `${naming.name.toUpperCase()}: process.env.${envVarName}`;
    if (c.includes(legacyEntry)) {
      c = c.replace(legacyEntry, mapEntry);
      writeFileSync(apiFactoryPath, c, "utf-8");
    }
    if (!c.includes(mapEntry)) {
      const marker = "// ── Add new modules below this line ──";
      const markerIdx = c.indexOf(marker);
      if (markerIdx !== -1) {
        c = c.slice(0, markerIdx + marker.length) + `\n  ${mapEntry},` + c.slice(markerIdx + marker.length);
        writeFileSync(apiFactoryPath, c, "utf-8");
      }
    }
  }
}
