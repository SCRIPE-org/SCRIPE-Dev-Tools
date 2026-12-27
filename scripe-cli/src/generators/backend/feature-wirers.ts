/**
 * Backend Feature Auto-Wirers
 * Extracted from feature-generator.ts.
 *
 * Handles wiring a newly generated entity into existing module files:
 * - wireDbContext        → adds DbSet<Entity> to the module DbContext
 * - wireDI              → adds repository registration to Infrastructure DI
 * - wirePermissionSeeder → seeds CRUD permissions in PermissionSeeder.cs
 * - wireWebhookEvents    → registers lifecycle events in WebhookEventCatalog.cs
 * - wireWebhookRegistry  → wires IWebhookEventRegistry in Infrastructure DI
 * - wireEntityTypeCatalogEntry     → registers the entity type in {Module}EntityTypeCatalog.cs
 * - wireEntityExistenceCheckerEntry → adds the entity's case/ctor param to {Module}EntityExistenceChecker.cs
 * - wireEntityTypeRegistryDI       → registers both of the above in Application DI
 */

import { dirname, join } from "path";
import { existsSync, mkdirSync, writeFileSync } from "fs";
import { readFile } from "../../utils/file-ops.js";
import type { NamingContext } from "../../utils/naming.js";

// ─── DbContext ────────────────────────────────────────────────────────────────

/**
 * Add DbSet<Entity> to the existing module DbContext.
 */
export function wireDbContext(infraDir: string, module: NamingContext, entity: NamingContext): void {
  const dbContextPath = join(infraDir, "Persistence", `${module.name}DbContext.cs`);
  let content = readFile(dbContextPath);

  const dbSetLine = `    public DbSet<${entity.name}> ${entity.namePlural} => Set<${entity.name}>();`;
  if (content.includes(entity.namePlural + " =>")) return;

  const dbSetPattern = /public DbSet<[^>]+>[^;]+;/g;
  let lastMatch: RegExpExecArray | null = null;
  let match: RegExpExecArray | null;
  while ((match = dbSetPattern.exec(content)) !== null) lastMatch = match;

  if (lastMatch) {
    const insertAt = lastMatch.index + lastMatch[0].length;
    content = content.slice(0, insertAt) + "\r\n" + dbSetLine + content.slice(insertAt);
  } else {
    const closingBrace = content.lastIndexOf("}");
    const secondLastBrace = content.lastIndexOf("}", closingBrace - 1);
    if (secondLastBrace !== -1) {
      content = content.slice(0, secondLastBrace) + dbSetLine + "\r\n" + content.slice(secondLastBrace);
    }
  }

  const entityUsing = `using ${module.name}.Domain.Entities;`;
  if (!content.includes(entityUsing)) content = entityUsing + "\r\n" + content;

  writeFileSync(dbContextPath, content, "utf-8");
}

// ─── DI ───────────────────────────────────────────────────────────────────────

/**
 * Add repository registration to the existing module Infrastructure DI.
 */
export function wireDI(infraDir: string, module: NamingContext, entity: NamingContext, lookupProvider = false, dataExchange = false): void {
  const diPath = join(infraDir, "DependencyInjection.cs");
  let content = readFile(diPath);

  const registration = `        services.AddScoped<I${entity.name}Repository, ${entity.name}Repository>();`;
  if (!content.includes(`I${entity.name}Repository`)) {
    const repoPattern = /services\.AddScoped<I\w+Repository[^;]+;/g;
    let lastRepoMatch: RegExpExecArray | null = null;
    let m: RegExpExecArray | null;
    while ((m = repoPattern.exec(content)) !== null) lastRepoMatch = m;

    if (lastRepoMatch) {
      const insertAt = lastRepoMatch.index + lastRepoMatch[0].length;
      content = content.slice(0, insertAt) + "\r\n" + registration + content.slice(insertAt);
    } else {
      const returnIdx = content.indexOf("return services;");
      if (returnIdx !== -1) {
        content = content.slice(0, returnIdx) + registration + "\r\n\r\n        " + content.slice(returnIdx);
      }
    }
  }

  if (lookupProvider && !content.includes(`${entity.name}EntityLookupProvider`)) {
    const providerRegistration = `        services.AddScoped<Core.Application.Abstractions.IEntityLookupProvider, ${entity.name}EntityLookupProvider>();`;
    const returnIdx = content.indexOf("return services;");
    if (returnIdx !== -1) content = content.slice(0, returnIdx) + providerRegistration + "\r\n        " + content.slice(returnIdx);
  }

  if (dataExchange && !content.includes(`${entity.name}DataExchangeProvider`)) {
    const dxRegistration = `        services.AddScoped<Core.Application.DataExchange.IEntityDataExchangeProvider, ${entity.name}DataExchangeProvider>();`;
    const returnIdx = content.indexOf("return services;");
    if (returnIdx !== -1) content = content.slice(0, returnIdx) + dxRegistration + "\r\n        " + content.slice(returnIdx);
  }

  const domainUsing = `using ${module.name}.Domain.Interfaces;`;
  const repoUsing = `using ${module.name}.Infrastructure.Persistence.Repositories;`;
  if (!content.includes(domainUsing)) content = domainUsing + "\r\n" + content;
  if (!content.includes(repoUsing)) content = repoUsing + "\r\n" + content;
  const providerUsing = `using ${module.name}.Application.Services;`;
  if (lookupProvider && !content.includes(providerUsing)) content = providerUsing + "\r\n" + content;
  const dxUsing = `using ${module.name}.Infrastructure.DataExchange;`;
  if (dataExchange && !content.includes(dxUsing)) content = dxUsing + "\r\n" + content;

  writeFileSync(diPath, content, "utf-8");
}

/**
 * Add explicit mapper rule registration to the existing module Application DI.
 */
export function wireApplicationMappingRule(appDir: string, _module: NamingContext, entity: NamingContext): void {
  const diPath = join(appDir, "DependencyInjection.cs");
  let content = readFile(diPath);

  const registration = `        services.AddScoped<IObjectMappingRule, Mapping.${entity.name}MappingRule>();`;
  if (content.includes(`${entity.name}MappingRule`)) return;

  const mappingUsing = "using AstraFlow.Mapper;";
  if (!content.includes(mappingUsing)) {
    content = mappingUsing + "\r\n" + content;
  }

  const existingMappingPattern = /services\.AddScoped<IObjectMappingRule,\s*Mapping\.\w+MappingRule>\(\);/g;
  let lastMappingMatch: RegExpExecArray | null = null;
  let match: RegExpExecArray | null;
  while ((match = existingMappingPattern.exec(content)) !== null) lastMappingMatch = match;

  if (lastMappingMatch) {
    const insertAt = lastMappingMatch.index + lastMappingMatch[0].length;
    content = content.slice(0, insertAt) + "\r\n" + registration + content.slice(insertAt);
  } else {
    const returnIdx = content.indexOf("return services;");
    if (returnIdx !== -1) {
      content = content.slice(0, returnIdx) + registration + "\r\n\r\n        " + content.slice(returnIdx);
    }
  }

  writeFileSync(diPath, content, "utf-8");
}

// ─── PermissionSeeder.cs ──────────────────────────────────────────────────────

/**
 * Append CRUD permissions for the new entity to Identity's PermissionSeeder.cs.
 */
export function wirePermissionSeeder(seederPath: string, naming: NamingContext, moduleName: string, dataExchange = false): void {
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
  if (dataExchange) {
    permissions.push(
      { action: "import", descEn: `Import ${naming.camelNamePlural} from Excel or CSV via Data Exchange.`, descAr: `استيراد ${naming.namePlural} من ملف إكسل أو CSV.`, nameEn: `Import ${naming.namePlural}`, nameAr: `استيراد ${naming.namePlural}` },
      { action: "export", descEn: `Export ${naming.camelNamePlural} to Excel or CSV via Data Exchange.`, descAr: `تصدير ${naming.namePlural} إلى ملف إكسل أو CSV.`, nameEn: `Export ${naming.namePlural}`, nameAr: `تصدير ${naming.namePlural}` },
    );
  }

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
    `\r\n            // ═══ ${naming.name.toUpperCase()} MANAGEMENT (${permissions.length} permissions) ═══\r\n` +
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

// ─── WebhookEventCatalog.cs ───────────────────────────────────────────────────

/**
 * Register webhook events for a new entity in the module's WebhookEventCatalog.cs.
 */
export function wireWebhookEvents(appDiPath: string, module: NamingContext, entity: NamingContext): void {
  const appDir = appDiPath.replace(/DependencyInjection\.cs$/, "");
  const catalogPath = join(appDir, "WebhookEventCatalog.cs");

  const eventBlock =
    `        // ─── ${entity.name} Lifecycle ─────────────────────────────────\r\n` +
    `        registry.Register("${entity.kebabName}.created", "${entity.name}", "New ${entity.camelName} created");\r\n` +
    `        registry.Register("${entity.kebabName}.updated", "${entity.name}", "${entity.name} updated");\r\n` +
    `        registry.Register("${entity.kebabName}.deleted", "${entity.name}", "${entity.name} soft-deleted");`;

  if (existsSync(catalogPath)) {
    let content = readFile(catalogPath);
    if (content.includes(`"${entity.kebabName}.created"`)) return;
    const lastRegisterIdx = content.lastIndexOf("registry.Register(");
    if (lastRegisterIdx !== -1) {
      const endOfLine = content.indexOf(";", lastRegisterIdx);
      if (endOfLine !== -1) {
        content = content.slice(0, endOfLine + 1) + "\r\n\r\n" + eventBlock + content.slice(endOfLine + 1);
      }
    } else {
      const closingBrace = content.lastIndexOf("}");
      const secondLast = content.lastIndexOf("}", closingBrace - 1);
      if (secondLast !== -1) content = content.slice(0, secondLast) + eventBlock + "\r\n    " + content.slice(secondLast);
    }
    writeFileSync(catalogPath, content, "utf-8");
    return;
  }

  // Create catalog from scratch
  const catalogContent =
    `using Core.Application.Abstractions;\r\n\r\n` +
    `namespace ${module.name}.Application;\r\n\r\n` +
    `/// <summary>\r\n/// Declares all webhook event types owned by the ${module.name} module.\r\n/// Called once during startup by the module's DI registration.\r\n/// </summary>\r\n` +
    `internal static class WebhookEventCatalog\r\n{\r\n` +
    `    public static void Register(IWebhookEventRegistry registry)\r\n    {\r\n` +
    eventBlock + `\r\n    }\r\n}\r\n`;
  writeFileSync(catalogPath, catalogContent, "utf-8");

  // Wire DI to delegate to the catalog
  let diContent = readFile(appDiPath);
  if (!diContent.includes("IWebhookEventRegistry")) {
    const methodPattern = new RegExp(`(Add${module.name}Application\\(\\s*this\\s+IServiceCollection\\s+services)\\)`, "s");
    if (methodPattern.test(diContent)) {
      diContent = diContent.replace(methodPattern, `$1,\r\n        Core.Application.Abstractions.IWebhookEventRegistry? webhookRegistry = null)`);
    }
    const returnIdx = diContent.indexOf("return services;");
    if (returnIdx !== -1) {
      const delegateBlock =
 `\r\n // Webhook event catalog -- delegates to dedicated file (SRP)\r\n` +
        `        if (webhookRegistry is not null)\r\n            WebhookEventCatalog.Register(webhookRegistry);\r\n\r\n        `;
      diContent = diContent.slice(0, returnIdx) + delegateBlock + diContent.slice(returnIdx);
    }
    writeFileSync(appDiPath, diContent, "utf-8");
  }
}

// ─── Infrastructure/DependencyInjection.cs ────────────────────────────────────

/**
 * Ensure the Infrastructure DI resolves IWebhookEventRegistry and passes it to Application DI.
 */
export function wireWebhookRegistry(infraDiPath: string, module: NamingContext): void {
  let content = readFile(infraDiPath);
  if (content.includes("IWebhookEventRegistry")) return;

  const simpleCall = `services.Add${module.name}Application();`;
  if (content.includes(simpleCall)) {
    const replacement =
      `// Register Application services (mapping rules, webhook events)\r\n` +
      `        var webhookRegistry = services.BuildServiceProvider().GetService<Core.Application.Abstractions.IWebhookEventRegistry>();\r\n` +
      `        services.Add${module.name}Application(webhookRegistry);`;
    content = content.replace(simpleCall, replacement);
  }

  writeFileSync(infraDiPath, content, "utf-8");
}

// ─── {Module}EntityTypeCatalog.cs / {Module}EntityExistenceChecker.cs ─────────
//
// These three wirers are the `new-feature` (entity #2, #3, …) counterpart to the
// `new-module` templates EntityTypeCatalog.cs.hbs / EntityExistenceChecker.cs.hbs,
// which only ever emit a module's *first* entity. Ground truth for "correctly
// appended" output is the hand-written, currently-shipping
// ResourceSchedulingBookingEntityTypeCatalog.cs / …EntityExistenceChecker.cs.

/**
 * The cross-module entity-type key ("workmanagement.work-item").
 *
 * Derived exactly the way module-generator.ts / feature-generator.ts derive the
 * `entityTypeModulePrefix` template variable (`naming.name.toLowerCase()`), NOT
 * from `module.kebabName` — those diverge for compound module names
 * ("resourceschedulingbooking" vs "resource-scheduling-booking"), and the shipped
 * backend keys use the un-hyphenated form. The wirers receive a NamingContext
 * rather than the generator's precomputed template context, so it is recomputed
 * here from the same source expression.
 *
 * Exported so `remove-feature`'s un-wirers key off the *same* expression: if the
 * two ever derived the key differently, removal would silently match nothing and
 * leave a phantom entity type registered.
 */
export function entityTypeKeyFor(module: NamingContext, entity: NamingContext): string {
  return `${module.name.toLowerCase()}.${entity.kebabName}`;
}

/**
 * The DisplayNameAr placeholder disclosure, verbatim from
 * EntityTypeCatalog.cs.hbs — reused by the from-scratch branch below so template
 * and wirer output stay byte-identical.
 */
const ENTITY_TYPE_AR_TODO =
  `        // TODO: DisplayNameAr below is a placeholder (same text as DisplayNameEn) --\r\n` +
  `        // the generator cannot translate an arbitrary entity name. Replace with a\r\n` +
  `        // real Arabic translation before this entity type ships.`;

/**
 * The same disclosure, worded position-independently, for a line spliced into a
 * catalog that has no such note of its own. Deliberately still contains the
 * literal "DisplayNameAr", which is the marker the append branch tests for — so
 * one note per file is added, never one per appended entity.
 */
const ENTITY_TYPE_AR_TODO_APPENDED =
  `        // TODO: DisplayNameAr repeats DisplayNameEn on generator-appended\r\n` +
  `        // registrations -- the generator cannot translate an arbitrary entity\r\n` +
  `        // name. Replace with a real Arabic translation before it ships.`;

/** Leading whitespace of the final line of `text`, or null when single-line. */
function lastLineIndent(text: string): string | null {
  const nl = text.lastIndexOf("\n");
  if (nl === -1) return null;
  return /^[ \t]*/.exec(text.slice(nl + 1))?.[0] ?? null;
}

/**
 * Register a newly generated entity in the module's {Module}EntityTypeCatalog.cs.
 *
 * Models `wireWebhookEvents` above: identical two-branch shape (idempotency guard
 * then splice after the last `registry.Register(` line when the file exists;
 * otherwise write the file from scratch and patch DI). The search string is
 * literally the same one — both catalogs register through a `registry.Register(`
 * call — so the splice logic is a direct structural copy.
 */
export function wireEntityTypeCatalogEntry(
  catalogPath: string,
  module: NamingContext,
  entity: NamingContext
): void {
  const key = entityTypeKeyFor(module, entity);
  // Arg order matches IEntityTypeRegistry.Register(key, owningModule,
  // displayNameEn, displayNameAr, permissionResource). DisplayNameAr repeats the
  // English text — the same documented placeholder EntityTypeCatalog.cs.hbs emits.
  // Both branches below ensure a TODO explaining it is present in the file.
  const registerLine =
    `        registry.Register("${key}", "${module.name}", "${entity.name}", "${entity.name}", "${entity.kebabNamePlural}");`;

  if (existsSync(catalogPath)) {
    let content = readFile(catalogPath);
    // Quoted on both sides, so "widget.widget" never matches "widget.widget-item".
    if (content.includes(`"${key}"`)) return;

    // A CLI-generated catalog already carries EntityTypeCatalog.cs.hbs's TODO
    // explaining the DisplayNameAr placeholder, so the appended line inherits it.
    // A *hand-written* catalog (WorkManagementEntityTypeCatalog.cs,
    // ResourceSchedulingBookingEntityTypeCatalog.cs) has real Arabic display
    // names and no such note — appending an English placeholder there unmarked
    // is exactly the silently-untranslated-Ar-field failure Phase 5 had to fix,
    // so the line carries its own marker instead.
    const appended = content.includes("DisplayNameAr")
      ? registerLine
      : ENTITY_TYPE_AR_TODO_APPENDED + "\r\n" + registerLine;

    const lastRegisterIdx = content.lastIndexOf("registry.Register(");
    if (lastRegisterIdx !== -1) {
      const endOfLine = content.indexOf(";", lastRegisterIdx);
      if (endOfLine === -1) return;
      content = content.slice(0, endOfLine + 1) + "\r\n" + appended + content.slice(endOfLine + 1);
    } else {
      // Catalog exists but registers nothing yet: fall back to the closing brace
      // of the Register method, the same fallback wireWebhookEvents uses.
      const closingBrace = content.lastIndexOf("}");
      const secondLast = content.lastIndexOf("}", closingBrace - 1);
      if (secondLast === -1) return;
      content = content.slice(0, secondLast) + appended + "\r\n    " + content.slice(secondLast);
    }

    writeFileSync(catalogPath, content, "utf-8");
    return;
  }

  // ── Create the catalog from scratch (module predates Phase 6, or was
  //    generated with --no-custom-fields). Mirrors EntityTypeCatalog.cs.hbs. ──
  const catalogContent =
    `using Core.Application.Abstractions;\r\n\r\n` +
    `namespace ${module.name}.Application;\r\n\r\n` +
    `/// <summary>\r\n` +
    `/// Registers ${module.name}'s entity type(s) with the cross-module entity-type\r\n` +
    `/// registry (see Core.Application.Abstractions.IEntityTypeRegistry). Consumed by\r\n` +
    `/// Custom Fields and other cross-module features that resolve entity types by key.\r\n` +
    `/// </summary>\r\n` +
    `public sealed class ${module.name}EntityTypeCatalog : IEntityTypeCatalog\r\n{\r\n` +
    `    public void Register(IEntityTypeRegistry registry)\r\n    {\r\n` +
    ENTITY_TYPE_AR_TODO + `\r\n` +
    registerLine + `\r\n    }\r\n}\r\n`;
  mkdirSync(dirname(catalogPath), { recursive: true });
  writeFileSync(catalogPath, catalogContent, "utf-8");

  // A from-scratch catalog means this module's Application DI was generated
  // before the registration block existed, so it needs patching too. Done here
  // (rather than in wireEntityExistenceCheckerEntry) so it fires exactly once
  // per module — never on the append path.
  const appDiPath = join(dirname(catalogPath), "DependencyInjection.cs");
  if (existsSync(appDiPath)) wireEntityTypeRegistryDI(appDiPath, module);
}

/**
 * Add a newly generated entity's case to the module's
 * {Module}EntityExistenceChecker.cs.
 *
 * Same two-branch shape as `wireWebhookEvents`, but the existing-file branch has
 * to make three coordinated edits instead of one, because the class is a primary-
 * constructor type whose repositories, HandledKeys and switch arms must stay in
 * sync:
 *   1. a new `I{Entity}Repository {param}` primary-constructor parameter,
 *   2. a new HandledKeys entry — load-bearing, not cosmetic:
 *      Core.Application.Services.EntityExistenceRegistry selects a checker with
 *      `HandledKeys.Contains(entityTypeKey)`, so an entity missing from that list
 *      is never routed here and every existence check for it silently returns
 *      false,
 *   3. a new switch arm before the `_ => false,` default.
 * All three are computed against in-memory content and the file is only written
 * once all three succeed — a partial splice would not compile.
 */
export function wireEntityExistenceCheckerEntry(
  checkerPath: string,
  module: NamingContext,
  entity: NamingContext
): void {
  const key = entityTypeKeyFor(module, entity);

  if (existsSync(checkerPath)) {
    const original = readFile(checkerPath);
    let content = original;
    const ctor = ensureCheckerCtorParam(content, module, entity);
    content = ctor.content;
    if (!hasHandledKey(content, key)) content = insertHandledKey(content, key);
    if (!hasExistsSwitchArm(content, key)) content = insertSwitchArm(content, key, ctor.paramName);
    if (!content.includes("Task<IReadOnlySet<Guid>> ExistsBatchAsync")) {
      throw new Error(
        `Cannot add an entity to this checker: current Core requires ExistsBatchAsync, but ${module.name}EntityExistenceChecker does not implement it. Update the module-owned checker to the current Core contract before generating this feature.`
      );
    }
    if (!hasBatchSwitchArm(content, key)) {
      content = insertBatchSwitchArm(content, key, ctor.paramName);
    }

    const domainUsing = `using ${module.name}.Domain.Interfaces;`;
    if (!content.includes(domainUsing)) content = domainUsing + "\r\n" + content;

    if (content !== original) writeFileSync(checkerPath, content, "utf-8");
    return;
  }

  // ── Create from scratch. Mirrors EntityExistenceChecker.cs.hbs.
  //    The Application/Services directory itself may not exist: module-generator
  //    only creates it when the module was generated WITH custom fields, which
  //    is precisely the case this branch does not cover. ──
  const checkerContent =
    `using Core.Application.Abstractions;\r\n` +
    `using ${module.name}.Domain.Interfaces;\r\n\r\n` +
    `namespace ${module.name}.Application.Services;\r\n\r\n` +
    `/// <summary>\r\n` +
    `/// Tenant scoping is handled by the repository's underlying DbContext (automatic\r\n` +
    `/// EF query filter on ${entity.name}.TenantId) -- the explicit tenantId parameter\r\n` +
    `/// is accepted for interface consistency but the ambient filter already does the\r\n` +
    `/// real enforcement, the same pattern every CLI-generated existence checker uses.\r\n` +
    `/// </summary>\r\n` +
    `public sealed class ${module.name}EntityExistenceChecker(\r\n` +
    `    I${entity.name}Repository ${entity.camelNamePlural}\r\n` +
    `) : IEntityExistenceChecker\r\n{\r\n` +
    `    public IReadOnlyList<string> HandledKeys { get; } = ["${key}"];\r\n\r\n` +
    `    public async Task<bool> ExistsAsync(string entityTypeKey, Guid entityId, Guid? tenantId, CancellationToken ct)\r\n` +
    `    {\r\n` +
    `        return entityTypeKey switch\r\n        {\r\n` +
    `            "${key}" => await ${entity.camelNamePlural}.GetByIdAsync(entityId, ct) is not null,\r\n` +
    `            _ => false,\r\n        };\r\n    }\r\n\r\n` +
    `    public async Task<IReadOnlySet<Guid>> ExistsBatchAsync(\r\n` +
    `        string entityTypeKey, IReadOnlyCollection<Guid> entityIds, Guid? tenantId, CancellationToken ct)\r\n` +
    `    {\r\n` +
    `        if (entityIds.Count == 0)\r\n` +
    `            return new HashSet<Guid>();\r\n\r\n` +
    `        IReadOnlyList<Guid> found = entityTypeKey switch\r\n` +
    `        {\r\n` +
    `            "${key}" =>\r\n` +
    `                (await ${entity.camelNamePlural}.FindAsync(e => entityIds.Contains(e.Id), ct))\r\n` +
    `                    .Select(e => e.Id).ToList(),\r\n` +
    `            _ => [],\r\n` +
    `        };\r\n\r\n` +
    `        return found.ToHashSet();\r\n` +
    `    }\r\n}\r\n`;
  mkdirSync(dirname(checkerPath), { recursive: true });
  writeFileSync(checkerPath, checkerContent, "utf-8");

  // A from-scratch checker needs its DI registration too, and it cannot rely on
  // wireEntityTypeCatalogEntry having triggered the patch: when the catalog file
  // already exists, that wirer takes its append branch and never touches DI, so a
  // checker created here would exist as a class that nothing ever resolves.
  // Safe to call unconditionally now that wireEntityTypeRegistryDI guards each
  // registration line independently — a catalog line already present is left
  // alone, and a run where both are present writes nothing at all.
  // checkerPath is {appDir}/Services/{Module}EntityExistenceChecker.cs.
  const appDiPath = join(dirname(dirname(checkerPath)), "DependencyInjection.cs");
  if (existsSync(appDiPath)) wireEntityTypeRegistryDI(appDiPath, module);
}

/**
 * Insert `I{Entity}Repository {param}` into the checker's primary-constructor
 * parameter list, and report the parameter name the switch arm must call.
 *
 * The list is located by a regex bounded by the class name and the
 * `) : IEntityExistenceChecker` base-list marker; the non-greedy body plus that
 * trailing marker pins the correct closing paren. The insert then keys off "the
 * last non-whitespace character of the parameter list" rather than off a comma,
 * which is what makes the 1-param and 2+-param shapes collapse into one rule:
 * shipped checkers never put a trailing comma before `)`, so the 1-param case
 * ("IWidgetItemRepository widgetItems") and the N-param case (…", \n    IBlackout…")
 * both end on an identifier and both need a `,` + newline + indent prepended to
 * the new parameter. A pre-existing trailing comma is still tolerated.
 */
function ensureCheckerCtorParam(
  content: string,
  module: NamingContext,
  entity: NamingContext
): { content: string; paramName: string } {
  const ctorRe = new RegExp(
    `class\\s+${module.name}EntityExistenceChecker\\s*\\(([\\s\\S]*?)\\)\\s*:\\s*IEntityExistenceChecker`
  );
  const match = ctorRe.exec(content);
  if (!match) {
    throw new Error(
      `Could not locate the ${module.name}EntityExistenceChecker primary-constructor parameter list`
    );
  }

  const params = match[1];

  // Already injected (e.g. a hand-written checker that takes the repository but
  // does not yet handle this key): reuse its declared name, never duplicate it.
  const existing = new RegExp(`\\bI${entity.name}Repository\\s+(\\w+)`).exec(params);
  if (existing) return { content, paramName: existing[1] };

  const paramName = entity.camelNamePlural;
  const paramDecl = `I${entity.name}Repository ${paramName}`;
  const paramsStart = match.index + match[0].indexOf("(") + 1;
  const trimmed = params.replace(/\s+$/, "");
  const insertAt = paramsStart + trimmed.length;

  let addition: string;
  if (trimmed.length === 0) {
    addition = `\r\n    ${paramDecl}\r\n`;
  } else if (params.includes("\n")) {
    const indent = lastLineIndent(trimmed) ?? "    ";
    addition = `${trimmed.endsWith(",") ? "" : ","}\r\n${indent}${paramDecl}`;
  } else {
    addition = `${trimmed.endsWith(",") ? " " : ", "}${paramDecl}`;
  }

  return { content: content.slice(0, insertAt) + addition + content.slice(insertAt), paramName };
}

/**
 * Add `key` to the checker's `HandledKeys` collection expression, preserving
 * whichever of the two shipped layouts the file uses: the single-line
 * `= ["a", "b"];` form (WorkManagement, Identity, EntityExistenceChecker.cs.hbs)
 * or the multi-line trailing-comma block (ResourceSchedulingBooking, Hrms,
 * Contacts, OrganizationCore).
 */
function insertHandledKey(content: string, key: string): string {
  const match = /HandledKeys\s*\{\s*get;\s*\}\s*=\s*\[/.exec(content);
  if (!match) throw new Error("Could not locate the HandledKeys collection expression");

  const openIdx = match.index + match[0].length - 1;
  const closeIdx = content.indexOf("]", openIdx);
  if (closeIdx === -1) throw new Error("Could not locate the end of the HandledKeys collection expression");

  const inner = content.slice(openIdx + 1, closeIdx);
  const trimmed = inner.replace(/\s+$/, "");
  const insertAt = openIdx + 1 + trimmed.length;

  let addition: string;
  if (trimmed.length === 0) {
    addition = `"${key}"`;
  } else if (inner.includes("\n")) {
    const indent = lastLineIndent(trimmed) ?? "        ";
    addition = `${trimmed.endsWith(",") ? "" : ","}\r\n${indent}"${key}",`;
  } else {
    addition = `${trimmed.endsWith(",") ? " " : ", "}"${key}"`;
  }

  return content.slice(0, insertAt) + addition + content.slice(insertAt);
}

/** Add a switch arm immediately above the `_ => false,` default, at its indent. */
function insertSwitchArm(content: string, key: string, paramName: string): string {
  const match = /^([ \t]*)_\s*=>\s*false\s*,?\s*$/m.exec(content);
  if (!match) throw new Error("Could not locate the `_ => false,` default switch arm");

  const arm = `${match[1]}"${key}" => await ${paramName}.GetByIdAsync(entityId, ct) is not null,\r\n`;
  return content.slice(0, match.index) + arm + content.slice(match.index);
}

function hasExistsSwitchArm(content: string, key: string): boolean {
  const methodStart = content.indexOf("Task<bool> ExistsAsync");
  const batchStart = content.indexOf("Task<IReadOnlySet<Guid>> ExistsBatchAsync");
  const methodEnd = batchStart >= 0 ? batchStart : content.length;
  return methodStart >= 0 && content.slice(methodStart, methodEnd).includes(`"${key}" =>`);
}

function hasHandledKey(content: string, key: string): boolean {
  const match = /HandledKeys\s*\{\s*get;\s*\}\s*=\s*\[([\s\S]*?)\]/.exec(content);
  return match?.[1]?.includes(`"${key}"`) === true;
}

function hasBatchSwitchArm(content: string, key: string): boolean {
  const methodStart = content.indexOf("Task<IReadOnlySet<Guid>> ExistsBatchAsync");
  return methodStart >= 0 && content.slice(methodStart).includes(`"${key}" =>`);
}

/** Add the current Core batch contract arm while preserving repository-level tenant filters. */
function insertBatchSwitchArm(content: string, key: string, paramName: string): string {
  const methodStart = content.indexOf("Task<IReadOnlySet<Guid>> ExistsBatchAsync");
  if (methodStart < 0) {
    throw new Error("Cannot add an entity to this checker: current Core requires ExistsBatchAsync, but the existing checker has no batch method. Add the module-owned batched query before generating this feature.");
  }
  const switchStart = content.indexOf("IReadOnlyList<Guid> found = entityTypeKey switch", methodStart);
  if (switchStart < 0) {
    throw new Error("Cannot add an entity to this checker: the ExistsBatchAsync query is not a supported repository switch expression. Add the module-owned batch query before generating this feature.");
  }
  const fallback = /^([ \t]*)_\s*=>\s*\[\],?\s*$/m.exec(content.slice(switchStart));
  if (!fallback) {
    throw new Error("Cannot add an entity to this checker: could not locate the empty batch switch fallback.");
  }
  const insertAt = switchStart + fallback.index;
  const arm = `${fallback[1]}"${key}" => (await ${paramName}.FindAsync(e => entityIds.Contains(e.Id), ct))\r\n` +
    `${fallback[1]}    .Select(e => e.Id).ToList(),\r\n`;
  return content.slice(0, insertAt) + arm + content.slice(insertAt);
}

/**
 * Register {Module}EntityTypeCatalog / {Module}EntityExistenceChecker in an
 * Application/DependencyInjection.cs that predates Phase 6 — i.e. one rendered
 * from ApplicationDI.cs.hbs before Task 2 added its conditional registration
 * block, so it has no registration to be idempotent about.
 *
 * Models `wireWebhookRegistry`: read, guard, patch, write. Insertion point and
 * the "prepend any missing using" idiom are `wireDI`'s (lines 73-82).
 *
 * The two registrations are guarded **independently**, because they are not
 * always both-present-or-both-absent. Hrms, OrganizationCore and Contacts each
 * ship an `IEntityExistenceChecker` registration with no catalog at all — those
 * modules predate the per-module-catalog convention and declare their keys in the
 * central CoreEntityTypeCatalog instead. A single shared guard would read "nothing
 * registered yet" for them and append a *duplicate* checker registration to a
 * hand-maintained file, double-instantiating the checker per request. The mirror
 * case matters just as much: a module that has the catalog but not the checker
 * must still get the checker line, or the class exists and never resolves and
 * every existence check for that module silently returns false.
 */
export function wireEntityTypeRegistryDI(appDiPath: string, module: NamingContext): void {
  let content = readFile(appDiPath);

  const needsCatalog = !content.includes("IEntityTypeCatalog");
  const needsChecker = !content.includes("IEntityExistenceChecker");
  if (!needsCatalog && !needsChecker) return;

  const registrations: string[] = [];
  if (needsCatalog) {
    registrations.push(
      `        services.AddSingleton<IEntityTypeCatalog, ${module.name}EntityTypeCatalog>();`
    );
  }
  if (needsChecker) {
    registrations.push(
      `        services.AddScoped<IEntityExistenceChecker, ${module.name}EntityExistenceChecker>();`
    );
  }

  // First line carries no indent: the `return services;` insertion point already
  // sits after that line's own leading whitespace.
  const registration =
    `// ── Entity-Type Registry (cross-module entity-type catalog) ────────────\r\n` +
    registrations.join("\r\n");

  const returnIdx = content.indexOf("return services;");
  if (returnIdx === -1) {
    throw new Error(`Could not locate "return services;" in ${appDiPath}`);
  }
  content = content.slice(0, returnIdx) + registration + "\r\n\r\n        " + content.slice(returnIdx);

  // Both interfaces live in Core.Application.Abstractions, so either added line
  // needs that using...
  const abstractionsUsing = "using Core.Application.Abstractions;";
  if (!content.includes(abstractionsUsing)) content = abstractionsUsing + "\r\n" + content;

  // ...but only the checker class lives in {Module}.Application.Services, a
  // *child* of this file's own {Module}.Application namespace, which a parent
  // namespace does not see implicitly (CS0246). The catalog class shares this
  // file's namespace and needs no import.
  if (needsChecker) {
    const servicesUsing = `using ${module.name}.Application.Services;`;
    if (!content.includes(servicesUsing)) content = servicesUsing + "\r\n" + content;
  }

  writeFileSync(appDiPath, content, "utf-8");
}

// ─── MenuProvider.cs ─────────────────────────────────────────────────────────

/**
 * Append a MenuItemDefinition to the module's MenuProvider.cs.
 */
export function wireMenuProviderItem(
  menuProviderPath: string,
  moduleNaming: NamingContext,
  entity: NamingContext,
  requiresTenantContext: boolean,
  requiresPlatformContext: boolean,
  featureFlag: string | null
): void {
  let content = readFile(menuProviderPath);

  if (content.includes(`Slug: "${entity.kebabNamePlural}"`)) return;

  const flagParam = featureFlag ? `, FeatureFlag: "${featureFlag}"` : "";
  const tenantParam = requiresTenantContext ? ", RequiresTenantContext: true" : "";
  const platformParam = requiresPlatformContext ? ", RequiresPlatformContext: true" : "";

  const newMenuItem = `                    new(Slug: "${entity.kebabNamePlural}", NameEn: "${entity.namePlural}",\r\n` +
    `                        NameAr: "${entity.namePlural}",\r\n` +
    `                        Route: "/${moduleNaming.kebabName}/${entity.kebabNamePlural}", Icon: "List", SortOrder: 5,\r\n` +
    `                        Resource: "${entity.kebabNamePlural}"${flagParam}${tenantParam}${platformParam}),`;

  const marker = /Children:\s*new\s*List<MenuItemDefinition>\s*\r?\n\s*\{/;
  const match = marker.exec(content);

  if (match) {
    const insertAt = match.index + match[0].length;
    content = content.slice(0, insertAt) + "\r\n" + newMenuItem + content.slice(insertAt);
    writeFileSync(menuProviderPath, content, "utf-8");
  }
}
