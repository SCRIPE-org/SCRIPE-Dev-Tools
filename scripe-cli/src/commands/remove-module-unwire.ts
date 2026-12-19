/**
 * Module Unwiring Helpers
 *
 * Functions that remove module references from various configuration files
 * during `scripe remove-module`. Each function is idempotent and safe to
 * call even if the target file doesn't contain the module reference.
 */

import { existsSync, readFileSync, writeFileSync } from "fs";
import { join } from "path";
import type { NamingContext } from "../utils/naming.js";
import { readFile, stripJsonComments } from "../utils/file-ops.js";
import {
      solutionFolderGuid,
      domainProjectGuid,
      applicationProjectGuid,
      infrastructureProjectGuid,
} from "../utils/guid.js";

// ── Backend Unwiring ──

export function unwireSlnFile(slnPath: string, moduleName: string): void {
      if (!existsSync(slnPath)) return;
      let content = readFile(slnPath);

      if (slnPath.endsWith(".slnx")) {
            content = content.replace(
                  new RegExp(`\\s*<Folder Name="\\/src\\/Modules\\/${moduleName}\\/">[\\s\\S]*?<\\/Folder>\\r?\\n?`, "g"),
                  "\r\n"
            );
            content = content.replace(
                  new RegExp(`\\s*<Folder Name="\\/src\\/Modules\\/${moduleName}\\/"\\s*\\/>\\r?\\n?`, "g"),
                  "\r\n"
            );
            content = content.replace(
                  new RegExp(`\\s*<Project Path="tests\\/${moduleName}[^"]*\\.csproj"\\s*\\/>\\r?\\n?`, "g"),
                  "\r\n"
            );
            content = content.replace(/(\r?\n\s*){3,}/g, "\r\n\r\n");
            writeFileSync(slnPath, content, "utf-8");
            return;
      }

      const folderGuid = solutionFolderGuid(moduleName);
      const domainGuid = domainProjectGuid(moduleName);
      const appGuid = applicationProjectGuid(moduleName);
      const infraGuid = infrastructureProjectGuid(moduleName);
      const allGuids = [folderGuid, domainGuid, appGuid, infraGuid];

      for (const pattern of [
            new RegExp(`\\r?\\n?# ${moduleName} Module\\r?\\n`, "g"),
            new RegExp(`Project\\("\\{[^}]+\\}"\\)\\s*=\\s*"${moduleName}"[^\\n]*\\nEndProject\\r?\\n?`, "g"),
            new RegExp(`Project\\("\\{[^}]+\\}"\\)\\s*=\\s*"${moduleName}\\.[^"]*"[^\\n]*\\nEndProject\\r?\\n?`, "g"),
      ]) {
            content = content.replace(pattern, "");
      }

      for (const guid of allGuids) {
            content = content.replace(new RegExp(`\\t\\t\\{${guid}\\}[^\\n]*\\r?\\n`, "gi"), "");
      }
      for (const guid of allGuids) {
            content = content.replace(new RegExp(`\\t\\t\\{${guid}\\}\\s*=\\s*\\{[^}]+\\}\\r?\\n`, "gi"), "");
      }

      content = content.replace(/(\r?\n\s*){3,}/g, "\r\n\r\n");
      writeFileSync(slnPath, content, "utf-8");
}

export function unwireApiCsproj(csprojPath: string, moduleName: string): void {
      if (!existsSync(csprojPath)) return;
      let content = readFile(csprojPath);
      const pattern = new RegExp(`\\s*<ProjectReference Include="[^"]*${moduleName}[^"]*\\.csproj"\\s*/>`, "g");
      content = content.replace(pattern, "");
      writeFileSync(csprojPath, content, "utf-8");
}

export function unwireProgramCs(moduleRegPath: string, moduleName: string): void {
      if (!existsSync(moduleRegPath)) return;
      let content = readFile(moduleRegPath);
      content = content.replace(new RegExp(`using ${moduleName}\\.Infrastructure;\\r?\\n`, "g"), "");
      const blockPattern = new RegExp(
            `\\r?\\n\\s*if \\(isMonolith \\|\\| moduleName\\.Equals\\("${moduleName}"[^)]+\\)\\)\\r?\\n\\s*\\{[^}]*\\}\\r?\\n`, "g"
      );
      content = content.replace(blockPattern, "");
      writeFileSync(moduleRegPath, content, "utf-8");
}

export function unwireAppsettings(appsettingsPath: string, moduleName: string): void {
      const raw = readFile(appsettingsPath);
      const json = JSON.parse(stripJsonComments(raw));
      if (json.Database?.Modules?.[moduleName]) delete json.Database.Modules[moduleName];
      if (json.ServiceDiscovery?.Services?.[moduleName]) delete json.ServiceDiscovery.Services[moduleName];
      writeFileSync(appsettingsPath, JSON.stringify(json, null, 2) + "\n", "utf-8");
}

export function unwireDockerCompose(dockerPath: string, naming: NamingContext): void {
      if (!existsSync(dockerPath)) return;
      let content = readFile(dockerPath);
      const kebab = naming.kebabName.toLowerCase();
      const servicePattern = new RegExp(
            `\\r?\\n\\s*# ── ${naming.name} Module[^\\n]*\\r?\\n\\s*${kebab}:\\r?\\n[\\s\\S]*?(?=\\r?\\n\\s*# ──|\\r?\\nvolumes:|\\r?\\n\\r?\\n\\s*redis:)`, ""
      );
      content = content.replace(servicePattern, "");
      content = content.replace(new RegExp(`\\r?\\n\\s*- ServiceDiscovery__Services__${naming.name}=[^\\n]*`, "g"), "");
      content = content.replace(new RegExp(`\\r?\\n\\s*- Database__Modules__${naming.name}__ConnectionString=[^\\n]*`, "g"), "");
      content = content.replace(/(\r?\n\s*){3,}/g, "\n\n");
      writeFileSync(dockerPath, content, "utf-8");
}

export function unwireBackgroundJobs(bgConfigPath: string, naming: NamingContext): void {
      if (!existsSync(bgConfigPath)) return;
      let content = readFile(bgConfigPath);
      content = content.replace(new RegExp(`using ${naming.name}\\.Infrastructure\\.BackgroundJobs;\\r?\\n`, "g"), "");
      const diPattern = new RegExp(
            `\\r?\\n\\s*// Register ${naming.name} cleanup job when module is loaded\\r?\\n` +
            `\\s*\\{[\\s\\S]*?${naming.name}SoftDeleteCleanupJob[\\s\\S]*?\\}\\r?\\n\\s*\\}\\r?\\n`, "g"
      );
      content = content.replace(diPattern, "");
      const recurringPattern = new RegExp(
            `\\r?\\n\\s*// Register ${naming.name} cleanup job\\r?\\n` +
            `\\s*\\{[\\s\\S]*?${naming.kebabName}-soft-delete-cleanup[\\s\\S]*?\\}\\r?\\n\\s*\\}\\r?\\n`, "g"
      );
      content = content.replace(recurringPattern, "");
      writeFileSync(bgConfigPath, content, "utf-8");
}

export function unwirePermissionSeeder(seederPath: string, naming: NamingContext): void {
      if (!existsSync(seederPath)) return;
      let content = readFile(seederPath);
      const escapedName = naming.name.toUpperCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const blockPattern = new RegExp(
 `\\r?\\n\\s*// [=]{3,} ${escapedName}S? MANAGEMENT[^\\r\\n]*[=]{3,}\\r?\\n` +
 `[\\s\\S]*?(?=\\r?\\n\\s*// [=]{3,}|\\r?\\n\\s*\\};)`, ""
      );
      content = content.replace(blockPattern, "");
      writeFileSync(seederPath, content, "utf-8");
}

// ── Frontend Unwiring ────────────────────────────────────────────

export function unwireFrontendEnv(frontendRoot: string, naming: NamingContext): void {
      const envVarName = `NEXT_PUBLIC_${naming.name.toUpperCase()}_API_URL`;
      const commentLine = `# ${naming.name} Module`;

      for (const fileName of [".env", ".env.example"]) {
            const filePath = join(frontendRoot, fileName);
            if (!existsSync(filePath)) continue;
            let content = readFileSync(filePath, "utf-8");
            const viteName = envVarName.replace("NEXT_PUBLIC_", "VITE_");
            if (!content.includes(envVarName) && !content.includes(viteName)) continue;
            const lines = content.split("\n");
            const filtered = lines.filter(line => {
                  const trimmed = line.trim();
                  const key = trimmed.replace(/^export\s+/, "").split("=", 1)[0].trim();
                  if (trimmed.includes("=") && (key === envVarName || key === viteName)) return false;
                  if (trimmed.startsWith(commentLine)) return false;
                  return true;
            });
            let result = filtered.join("\n");
            result = result.replace(/\n{3,}/g, "\n\n");
            writeFileSync(filePath, result, "utf-8");
      }

      const apiFactoryPath = join(frontendRoot, "src", "core", "services", "api-factory.ts");
      if (existsSync(apiFactoryPath)) {
            const content = readFileSync(apiFactoryPath, "utf-8");
            const moduleKey = naming.name.toUpperCase();
            const pattern = new RegExp(
                  `^[ \\t]*${moduleKey}:\\s*process\\.env\\.(?:VITE_|NEXT_PUBLIC_)${moduleKey}_API_URL,?[ \\t]*\\r?\\n`, "gm"
            );
            const result = content.replace(pattern, "");
            if (result !== content) writeFileSync(apiFactoryPath, result, "utf-8");
      }
}

export function unwireFrontendPermissions(permissionsPath: string, naming: NamingContext): void {
      if (!existsSync(permissionsPath)) return;
      let content = readFileSync(permissionsPath, "utf-8");
      const upperPlural = naming.snakeNamePlural.toUpperCase();
      if (!content.includes(`${upperPlural}_VIEW`)) return;
      const permPattern = new RegExp(
            `\\n\\n\\s*// ${naming.name} Management\\n` +
            `\\s*${upperPlural}_VIEW:[^\\n]*\\n` +
            `\\s*${upperPlural}_CREATE:[^\\n]*\\n` +
            `\\s*${upperPlural}_UPDATE:[^\\n]*\\n` +
            `\\s*${upperPlural}_DELETE:[^\\n]*`, ""
      );
      content = content.replace(permPattern, "");
      const routePattern = new RegExp(
            `\\n\\n\\s*// ${naming.name} Module\\n\\s*"/${naming.kebabName}":[^\\n]*`, ""
      );
      content = content.replace(routePattern, "");
      writeFileSync(permissionsPath, content, "utf-8");
}

export function unwireFrontendFeaturePermissions(permissionsPath: string, entity: NamingContext): void {
      if (!existsSync(permissionsPath)) return;
      let content = readFileSync(permissionsPath, "utf-8");
      const upperPlural = entity.snakeNamePlural.toUpperCase();
      if (!content.includes(`${upperPlural}_VIEW`)) return;
      const permPattern = new RegExp(
            `\\n\\n\\s*// ${entity.name} Management\\n` +
            `\\s*${upperPlural}_VIEW:[^\\n]*\\n` +
            `\\s*${upperPlural}_CREATE:[^\\n]*\\n` +
            `\\s*${upperPlural}_UPDATE:[^\\n]*\\n` +
            `\\s*${upperPlural}_DELETE:[^\\n]*`, ""
      );
      content = content.replace(permPattern, "");
      const routePattern = new RegExp(
            `\\n\\n\\s*// ${entity.name} Feature\\n\\s*"/.*\\/${entity.kebabNamePlural}":[^\\n]*`, ""
      );
      content = content.replace(routePattern, "");
      writeFileSync(permissionsPath, content, "utf-8");
}

export function unwireModuleRegistry(registryPath: string, naming: NamingContext): void {
      if (!existsSync(registryPath)) return;
      let content = readFileSync(registryPath, "utf-8");
      const alias = naming.kebabName.replace(/-([a-z])/g, (_: string, c: string) => c.toUpperCase());
      if (!content.includes(`${alias}En`)) return;
      content = content.replace(new RegExp(`import \\{ en as ${alias}En, ar as ${alias}Ar \\} from "[^"]*";\\r?\\n`, ""), "");
      content = content.replace(new RegExp(`\\n\\s*${alias}En,`, ""), "");
      content = content.replace(new RegExp(`\\n\\s*${alias}Ar,`, ""), "");
      content = content.replace(/\n{3,}/g, "\n\n");
      writeFileSync(registryPath, content, "utf-8");
}
