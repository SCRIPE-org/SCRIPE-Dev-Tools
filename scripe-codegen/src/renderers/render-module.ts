/**
 * Pure Module Renderer for SCRIPE
 * Generates all 3 backend projects, frontend sub-module structure, and all entities.
 */

import type { BlueprintV1, RepoLayout, RenderOutput, RenderedFile } from "../types.js";
import { DEFAULT_LAYOUT } from "../types.js";
import type { WiringIntent } from "../wiring-intents.js";
import { createNamingContext } from "../utils/naming.js";
import { renderBundledTemplate } from "../template-engine.js";
import { renderFeature } from "./render-feature.js";

export function renderModule(
  bp: BlueprintV1,
  layout: RepoLayout = DEFAULT_LAYOUT
): RenderOutput {
  const moduleNaming = createNamingContext(bp.module.name);
  const stack = bp.module.stack || "full";

  const files: RenderedFile[] = [];
  const wiring: WiringIntent[] = [];

  const firstEntity = bp.entities[0];
  const firstEntityNaming = firstEntity ? createNamingContext(firstEntity.name) : undefined;

  const backendModule = layout.backendModulePath(moduleNaming.name);
  const frontendModule = layout.frontendModulePath(moduleNaming.name);

  const permissionEntries: Array<Record<string, unknown>> = [];
  for (const ent of bp.entities) {
    const entNaming = createNamingContext(ent.name);
    const roleGrantsMap = ent.security?.defaultRoleGrants || ent.security?.rbac || {};
    const actions: Array<{ action: string; descEn: string; descAr: string; nameEn: string; nameAr: string }> = [
      {
        action: "view",
        descEn: `View the list of ${entNaming.camelNamePlural} and their basic information.`,
        descAr: `عرض قائمة ${entNaming.namePlural} ومعلوماتهم الأساسية.`,
        nameEn: `View ${entNaming.namePlural}`,
        nameAr: `عرض ${entNaming.namePlural}`,
      },
      {
        action: "create",
        descEn: `Create new ${entNaming.camelName} records.`,
        descAr: `إنشاء سجلات ${entNaming.name} جديدة.`,
        nameEn: `Create ${entNaming.name}`,
        nameAr: `إنشاء ${entNaming.name}`,
      },
      {
        action: "update",
        descEn: `Modify existing ${entNaming.camelName} details.`,
        descAr: `تعديل تفاصيل ${entNaming.name} الحالي.`,
        nameEn: `Update ${entNaming.name}`,
        nameAr: `تعديل ${entNaming.name}`,
      },
      {
        action: "delete",
        descEn: `Delete a ${entNaming.camelName} record (soft delete).`,
        descAr: `حذف سجل ${entNaming.name} (حذف مؤقت).`,
        nameEn: `Delete ${entNaming.name}`,
        nameAr: `حذف ${entNaming.name}`,
      },
    ];

    const entDx = ent.enterprise?.dataExchange;
    const entHasDataExchange =
      entDx === true ||
      (typeof entDx === "object" && entDx !== null && entDx.enabled !== false);
    if (entHasDataExchange) {
      actions.push(
        {
          action: "import",
          descEn: `Import ${entNaming.camelNamePlural} from Excel or CSV via Data Exchange.`,
          descAr: `استيراد ${entNaming.namePlural} من ملف إكسل أو CSV عبر تبادل البيانات.`,
          nameEn: `Import ${entNaming.namePlural}`,
          nameAr: `استيراد ${entNaming.namePlural}`,
        },
        {
          action: "export",
          descEn: `Export ${entNaming.camelNamePlural} to Excel or CSV via Data Exchange.`,
          descAr: `تصدير ${entNaming.namePlural} إلى ملف إكسل أو CSV عبر تبادل البيانات.`,
          nameEn: `Export ${entNaming.namePlural}`,
          nameAr: `تصدير ${entNaming.namePlural}`,
        }
      );
    }

    for (const act of actions) {
      // Collect roles granted this action:
      // Supports either action -> [roles] OR role -> [actions]
      const grantedRoles = new Set<string>();
      for (const [k, vals] of Object.entries(roleGrantsMap)) {
        if (!Array.isArray(vals)) continue;
        if (k.toLowerCase() === act.action) {
          for (const r of vals) grantedRoles.add(r);
        } else if (vals.some(v => v.toLowerCase() === act.action || v === "*")) {
          grantedRoles.add(k);
        }
      }
      const rolesArr = Array.from(grantedRoles);
      permissionEntries.push({
        resource: entNaming.kebabNamePlural,
        action: act.action,
        descriptionEn: act.descEn,
        descriptionAr: act.descAr,
        nameEn: act.nameEn,
        nameAr: act.nameAr,
        category: `${moduleNaming.name} Management`,
        requiredModule: moduleNaming.name,
        defaultRolesLiteral: rolesArr.length > 0 ? rolesArr.map(r => `"${r}"`).join(", ") : undefined,
      });
    }
  }

  const dataExchangeEntities = bp.entities
    .filter((ent) => {
      const dx = ent.enterprise?.dataExchange;
      return dx === true || (typeof dx === "object" && dx !== null && dx.enabled !== false);
    })
    .map((ent) => createNamingContext(ent.name).name);

  const context: Record<string, unknown> = {
    module: moduleNaming,
    entity: firstEntityNaming,
    entityLocales: firstEntity?.locales,
    permissionEntries: permissionEntries.length > 0 ? permissionEntries : undefined,
    dataExchangeEntities: dataExchangeEntities.length > 0 ? dataExchangeEntities : undefined,
    hasDataExchangeEntities: dataExchangeEntities.length > 0,
    targetFramework: "net10.0",
    // Blueprint entities are rendered by renderFeature under the module path.
    menuRoute: firstEntityNaming ? "/" + moduleNaming.kebabName + "/" + firstEntityNaming.kebabNamePlural : undefined,
    workspaceType: bp.module.workspaceType === "Host" ? "User" : "Module",
    contextScope: bp.module.contextScope || "TenantOnly",
    featureFlag: bp.module.featureFlag,
    colorHue: bp.module.colorHue ?? 220,
    homeRoute: bp.module.homeRoute,
    platformHomeRoute: bp.module.platformHomeRoute,
    requiredPermission: bp.module.requiredPermission,
    cacheable: true,
    cleanerBgService: true,
    withWebhooks: bp.entities.some(e => e.enterprise?.webhooks),
    withCustomFields: bp.entities.some(e => e.enterprise?.customFields !== false),
    withNoEntity: bp.entities.length === 0,
  };

  // ── Render Backend Module Skeleton ──
  if (stack === "full" || stack === "backend") {
    // 1. Projects (.csproj)
    files.push({
      path: `${backendModule}/${moduleNaming.name}.Domain/${moduleNaming.name}.Domain.csproj`,
      content: renderBundledTemplate("backend/module/Domain.csproj.hbs", context),
      status: "NEW",
    });
    files.push({
      path: `${backendModule}/${moduleNaming.name}.Application/${moduleNaming.name}.Application.csproj`,
      content: renderBundledTemplate("backend/module/Application.csproj.hbs", context),
      status: "NEW",
    });
    files.push({
      path: `${backendModule}/${moduleNaming.name}.Infrastructure/${moduleNaming.name}.Infrastructure.csproj`,
      content: renderBundledTemplate("backend/module/Infrastructure.csproj.hbs", context),
      status: "NEW",
    });

    // 2. Dependency Injections
    files.push({
      path: `${backendModule}/${moduleNaming.name}.Application/DependencyInjection.cs`,
      content: renderBundledTemplate("backend/module/ApplicationDI.cs.hbs", context),
      status: "NEW",
    });
    files.push({
      path: `${backendModule}/${moduleNaming.name}.Infrastructure/DependencyInjection.cs`,
      content: renderBundledTemplate("backend/module/InfrastructureDI.cs.hbs", context),
      status: "NEW",
    });

    // 3. DbContext & Factory
    files.push({
      path: `${backendModule}/${moduleNaming.name}.Infrastructure/Persistence/${moduleNaming.name}DbContext.cs`,
      content: renderBundledTemplate("backend/module/DbContext.cs.hbs", context),
      status: "NEW",
    });
    files.push({
      path: `${backendModule}/${moduleNaming.name}.Infrastructure/Persistence/${moduleNaming.name}DbContextFactory.cs`,
      content: renderBundledTemplate("backend/module/DbContextFactory.cs.hbs", context),
      status: "NEW",
    });

    // 4. Entity Type Catalog & Existence Checker
    if (context.withCustomFields && !context.withNoEntity && firstEntityNaming) {
      files.push({
        path: `${backendModule}/${moduleNaming.name}.Infrastructure/Persistence/EntityTypeCatalog.cs`,
        content: renderBundledTemplate("backend/module/EntityTypeCatalog.cs.hbs", context),
        status: "NEW",
      });
      files.push({
        path: `${backendModule}/${moduleNaming.name}.Infrastructure/Persistence/EntityExistenceChecker.cs`,
        content: renderBundledTemplate("backend/module/EntityExistenceChecker.cs.hbs", context),
        status: "NEW",
      });
    }

    // 5. Background Cleanup Job
    files.push({
      path: `${backendModule}/${moduleNaming.name}.Infrastructure/BackgroundJobs/${moduleNaming.name}SoftDeleteCleanupJob.cs`,
      content: renderBundledTemplate("backend/module/SoftDeleteCleanupJob.cs.hbs", context),
      status: "NEW",
    });

    // 5b. Providers & Module Seeder
    files.push({
      path: `${backendModule}/${moduleNaming.name}.Infrastructure/Providers/${moduleNaming.name}PermissionProvider.cs`,
      content: renderBundledTemplate("backend/module/PermissionProvider.cs.hbs", context),
      status: "NEW",
    });
    files.push({
      path: `${backendModule}/${moduleNaming.name}.Infrastructure/Providers/${moduleNaming.name}MenuProvider.cs`,
      content: renderBundledTemplate("backend/module/MenuProvider.cs.hbs", context),
      status: "NEW",
    });
    files.push({
      path: `${backendModule}/${moduleNaming.name}.Infrastructure/Persistence/${moduleNaming.name}ModuleSeeder.cs`,
      content: renderBundledTemplate("backend/module/ModuleSeeder.cs.hbs", context),
      status: "NEW",
    });

    // 6. Test Project
    files.push({
      path: `SCRIPE-Backend/tests/${moduleNaming.name}.Application.Tests/${moduleNaming.name}.Application.Tests.csproj`,
      content: renderBundledTemplate("backend/module/Tests.csproj.hbs", context),
      status: "NEW",
    });

    // Module-level wiring intents
    wiring.push({ kind: "sln-add-module", module: moduleNaming.name });
    wiring.push({ kind: "api-csproj-ref", module: moduleNaming.name });
    wiring.push({ kind: "module-registration", module: moduleNaming.name });
    wiring.push({ kind: "cleanup-job-registration", module: moduleNaming.name });
    wiring.push({ kind: "appsettings-db", module: moduleNaming.name });
    wiring.push({ kind: "docker-compose-service", module: moduleNaming.name });
    wiring.push({ kind: "service-discovery", module: moduleNaming.name });
    wiring.push({ kind: "gateway-docker-env", module: moduleNaming.name });
  }

  // ── Render Frontend Module Skeleton ──
  if (stack === "full" || stack === "frontend") {
    files.push({
      path: `${frontendModule}/di.ts`,
      content: renderBundledTemplate("frontend/module/di.ts.hbs", context),
      status: "NEW",
    });
    files.push({
      path: `${frontendModule}/index.ts`,
      content: renderBundledTemplate("frontend/module/index.ts.hbs", context),
      status: "NEW",
    });
    files.push({
      path: `${frontendModule}/core/locales/${moduleNaming.kebabName}.en.ts`,
      content: renderBundledTemplate("frontend/module/module.en.ts.hbs", context),
      status: "NEW",
    });
    files.push({
      path: `${frontendModule}/core/locales/${moduleNaming.kebabName}.ar.ts`,
      content: renderBundledTemplate("frontend/module/module.ar.ts.hbs", context),
      status: "NEW",
    });
    files.push({
      path: `${frontendModule}/core/locales/index.ts`,
      content: renderBundledTemplate("frontend/module/locales-index.ts.hbs", context),
      status: "NEW",
    });

    wiring.push({ kind: "frontend-env", module: moduleNaming.name });
    wiring.push({ kind: "frontend-tsconfig-alias", module: moduleNaming.name });
    wiring.push({ kind: "frontend-module-registry", module: moduleNaming.name });
  }

  // ── Render All Entities in Module ──
  for (const entity of bp.entities) {
    const featureOutput = renderFeature(bp, entity.name, layout);
    files.push(...featureOutput.files);
    wiring.push(...featureOutput.wiring);
  }

  return { files, wiring };
}
