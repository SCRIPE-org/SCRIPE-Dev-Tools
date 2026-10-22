/**
 * remove-feature Helpers
 * Entity discovery, confirmation, and backend/frontend unwiring functions.
 */

import { existsSync, readdirSync, readFileSync, writeFileSync, statSync, rmSync } from "fs";
import { join } from "path";
import type { NamingContext } from "../utils/naming.js";
import { readFile } from "../utils/file-ops.js";
import { entityTypeKeyFor } from "../generators/backend/feature-wirers.js";
import * as readline from "readline";

// ── Entity Discovery ──

export function findLastEntity(moduleDir: string, moduleName: string): string | undefined {
  const entitiesDir = join(moduleDir, `${moduleName}.Domain`, "Entities");
  if (!existsSync(entitiesDir)) return undefined;
  const entities = readdirSync(entitiesDir)
    .filter(f => f.endsWith(".cs") && !f.startsWith("_"))
    .map(f => ({ name: f.replace(".cs", ""), birthtime: statSync(join(entitiesDir, f)).birthtimeMs }))
    .sort((a, b) => b.birthtime - a.birthtime);
  return entities[0]?.name;
}

export function findLastFrontendEntity(frontendModuleDir: string): string | undefined {
  const entitiesDir = join(frontendModuleDir, "src", "domain", "entities");
  if (!existsSync(entitiesDir)) return undefined;
  const entities = readdirSync(entitiesDir)
    .filter(f => f.endsWith(".ts") && !f.startsWith("_") && !f.startsWith("index"))
    .map(f => ({ name: f.replace(".ts", ""), birthtime: statSync(join(entitiesDir, f)).birthtimeMs }))
    .sort((a, b) => b.birthtime - a.birthtime);
  return entities[0]?.name;
}

// ── Confirmation ──────────────────────────────────────────────────

export async function askConfirmation(prompt: string): Promise<boolean> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise(resolve => {
    rl.question(prompt, answer => { rl.close(); resolve(answer.toLowerCase() === "y" || answer.toLowerCase() === "yes"); });
  });
}

// ── Backend Unwiring ──────────────────────────────────────────────

export function unwireDbSet(dbContextPath: string, entity: NamingContext): void {
  if (!existsSync(dbContextPath)) return;
  let content = readFile(dbContextPath);
  // Matches both arrow property (=> Set<T>()) and auto-property ({ get; set; }) forms
  content = content.replace(
    new RegExp(`[ \\t]*public DbSet<${entity.name}> ${entity.namePlural}[^\\n]*\\r?\\n`, "g"), ""
  );
  writeFileSync(dbContextPath, content, "utf-8");
}

export function unwireDI(diPath: string, entity: NamingContext): void {
  if (!existsSync(diPath)) return;
  let content = readFile(diPath);
  content = content.replace(
    new RegExp(`\\s*services\\.AddScoped<I${entity.name}Repository,\\s*${entity.name}Repository>\\(\\);[^\\n]*\\n`, "g"), ""
  );
  writeFileSync(diPath, content, "utf-8");
}

export function unwirePermissions(seederPath: string, entity: NamingContext): void {
  if (!existsSync(seederPath)) return;
  let content = readFile(seederPath);
  const escaped = entity.name.toUpperCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  content = content.replace(
 new RegExp(`\\r?\\n\\s*// [=]{3,} ${escaped} MANAGEMENT[^\\r\\n]*[=]{3,}\\r?\\n[\\s\\S]*?(?=\\r?\\n\\s*// [=]{3,}|\\r?\\n\\s*\\};)`, ""),
    ""
  );
  writeFileSync(seederPath, content, "utf-8");
}

// ── Application Mapping Rule Unwiring ──────────────────────────────
//
// The exact inverse of feature-wirers.ts's wireApplicationMappingRule. Without
// this, remove-feature deletes {Entity}MappingRule.cs but leaves
// {Module}.Application/DependencyInjection.cs still registering it, failing
// {Module}.Application with CS0246.
//
// Unlike the entity-type catalog/checker below, this registration is not
// gated by withCustomFields -- ApplicationDI.cs.hbs emits it under
// `{{#unless withNoEntity}}` alone -- so it must be un-wired regardless of
// whether custom fields are enabled for the module.

/**
 * Remove the entity's `services.AddScoped<IObjectMappingRule, Mapping.{Entity}MappingRule>();`
 * registration from {Module}.Application/DependencyInjection.cs.
 */
export function unwireApplicationMappingRule(appDiPath: string, entity: NamingContext): boolean {
  if (!existsSync(appDiPath)) return false;

  const original = readFile(appDiPath);
  const content = original.replace(
    new RegExp(`[ \\t]*services\\.AddScoped<IObjectMappingRule,\\s*Mapping\\.${entity.name}MappingRule>\\(\\);[ \\t]*\\r?\\n`),
    ""
  );
  if (content === original) return false;

  writeFileSync(appDiPath, content, "utf-8");
  return true;
}

// ── Entity-Type Catalog / Existence Checker Unwiring ──────────────
//
// The exact inverse of feature-wirers.ts's wireEntityTypeCatalogEntry /
// wireEntityExistenceCheckerEntry / wireEntityTypeRegistryDI. Without these,
// `remove-feature` leaves behind:
//   - a phantom entity type still offered in the Custom Fields admin UI, whose
//     existence checks silently return false, and
//   - a checker still declaring `I{Entity}Repository` as a primary-constructor
//     parameter after remove-feature deleted that interface — CS0246, which
//     fails the whole {Module}.Application project.
//
// "The removed entity was the module's last one" resolves to *delete the file*,
// because that is exactly how new-module represents a custom-fields-enabled
// module with no entities: module-generator.ts emits neither file when
// withNoEntity is set, and ApplicationDI.cs.hbs gates its registration block on
// the same condition. An empty catalog would also register nothing while still
// being resolved as a singleton, and an empty checker's ExistsAsync would lose
// its only `await` (CS1998).

/** Escape a string for literal use inside a RegExp. */
function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Outcome of un-wiring one file: `changed` drives the caller's log/counter,
 * `deleted` drives whether the class's DI registration must go too.
 * Both false means the file was absent, or never mentioned this entity — in
 * which case nothing at all is written, which is what makes a second
 * `remove-feature` for the same entity a genuine no-op.
 */
export interface UnwireResult {
  changed: boolean;
  deleted: boolean;
}

const UNCHANGED: UnwireResult = { changed: false, deleted: false };

/**
 * Remove the entity's `registry.Register("{module}.{entity}", …);` line from
 * {Module}EntityTypeCatalog.cs, deleting the file when that was its last
 * registration.
 */
export function unwireEntityTypeCatalogEntry(
  catalogPath: string,
  module: NamingContext,
  entity: NamingContext
): UnwireResult {
  if (!existsSync(catalogPath)) return UNCHANGED;

  const original = readFile(catalogPath);
  const key = escapeRegExp(entityTypeKeyFor(module, entity));
  // Quoted on both sides, exactly like the wirer's idempotency guard, so
  // "widget.widget" never matches the "widget.widget-item" line.
  const content = original.replace(
    new RegExp(`[ \\t]*registry\\.Register\\("${key}"[^\\n]*\\r?\\n`),
    ""
  );
  if (content === original) return UNCHANGED;

  if (!content.includes("registry.Register(")) {
    rmSync(catalogPath, { force: true });
    return { changed: true, deleted: true };
  }

  writeFileSync(catalogPath, content, "utf-8");
  return { changed: true, deleted: false };
}

/**
 * Remove the entity from {Module}EntityExistenceChecker.cs: its switch arm, its
 * HandledKeys entry, and its `I{Entity}Repository` primary-constructor
 * parameter — the last of which is the compile-breaking one, since
 * remove-feature has already deleted that interface's file.
 *
 * Deletes the file when the removal left the checker handling no keys at all.
 */
export function unwireEntityExistenceCheckerEntry(
  checkerPath: string,
  module: NamingContext,
  entity: NamingContext
): UnwireResult {
  if (!existsSync(checkerPath)) return UNCHANGED;

  const original = readFile(checkerPath);
  const key = entityTypeKeyFor(module, entity);

  // 1. Switch arm.
  let content = original.replace(
    new RegExp(`[ \\t]*"${escapeRegExp(key)}"\\s*=>[^\\n]*\\r?\\n`),
    ""
  );
  // 1b. ExistsBatchAsync switch arm.
  content = removeBatchSwitchArm(content, key);
  // 2. HandledKeys entry — load-bearing: EntityExistenceRegistry routes on it.
  content = removeHandledKey(content, key);
  // 3. Primary-constructor parameter.
  content = removeCheckerCtorParam(content, module, entity);

  if (content === original) return UNCHANGED;

  if (!hasAnyHandledKey(content)) {
    rmSync(checkerPath, { force: true });
    return { changed: true, deleted: true };
  }

  writeFileSync(checkerPath, content, "utf-8");
  return { changed: true, deleted: false };
}

function removeBatchSwitchArm(content: string, key: string): string {
  const methodStart = content.indexOf("Task<IReadOnlySet<Guid>> ExistsBatchAsync");
  if (methodStart < 0) return content;
  const switchStart = content.indexOf("IReadOnlyList<Guid> found = entityTypeKey switch", methodStart);
  if (switchStart < 0) return content;

  const armRegex = new RegExp(
    `[ \\t]*"${escapeRegExp(key)}"\\s*=>[\\s\\S]*?\\.Select\\(e\\s*=>\\s*e\\.Id\\)\\.ToList\\(\\),?\\r?\\n`
  );
  const switchContent = content.slice(switchStart);
  const updatedSwitch = switchContent.replace(armRegex, "");
  return content.slice(0, switchStart) + updatedSwitch;
}

/** The text between the brackets of the checker's `HandledKeys` expression. */
function handledKeysBody(content: string): { body: string; start: number; end: number } | null {
  const match = /HandledKeys\s*\{\s*get;\s*\}\s*=\s*\[/.exec(content);
  if (!match) return null;
  const start = match.index + match[0].length;
  const end = content.indexOf("]", start);
  if (end === -1) return null;
  return { body: content.slice(start, end), start, end };
}

function hasAnyHandledKey(content: string): boolean {
  const found = handledKeysBody(content);
  return found ? /"[^"]*"/.test(found.body) : false;
}

/**
 * Drop `"key"` from the HandledKeys collection expression, preserving whichever
 * of the two shipped layouts the file uses — the single-line `= ["a", "b"];`
 * form or the multi-line trailing-comma block. C# collection expressions permit
 * a trailing comma, so the multi-line branch needs no separator fix-up.
 */
function removeHandledKey(content: string, key: string): string {
  const found = handledKeysBody(content);
  if (!found) return content;

  const quoted = escapeRegExp(`"${key}"`);
  let body = found.body;
  if (body.includes("\n")) {
    body = body.replace(new RegExp(`[ \\t]*${quoted}[ \\t]*,?[ \\t]*\\r?\\n`), "");
  }
  if (body === found.body) {
    body = body.replace(new RegExp(`,[ \\t]*${quoted}`), "");
  }
  if (body === found.body) {
    body = body.replace(new RegExp(`${quoted}[ \\t]*,[ \\t]*`), "");
  }
  if (body === found.body) {
    body = body.replace(new RegExp(quoted), "");
  }
  if (body === found.body) return content;

  return content.slice(0, found.start) + body + content.slice(found.end);
}

/**
 * Drop `I{Entity}Repository {param}` from the checker's primary-constructor
 * parameter list. Located by the same class-name + `) : IEntityExistenceChecker`
 * bounded regex `ensureCheckerCtorParam` inserts through, so removal undoes
 * insertion exactly.
 *
 * Unlike a collection expression, a C# parameter list may not end with a comma —
 * so removing the *last* parameter also has to strip the separator the
 * now-last parameter is left carrying.
 */
function removeCheckerCtorParam(
  content: string,
  module: NamingContext,
  entity: NamingContext
): string {
  const ctorRe = new RegExp(
    `(class\\s+${module.name}EntityExistenceChecker\\s*\\()([\\s\\S]*?)(\\)\\s*:\\s*IEntityExistenceChecker)`
  );
  const match = ctorRe.exec(content);
  if (!match) return content;

  const param = `I${entity.name}Repository\\s+\\w+`;
  const original = match[2];
  let body = original;

  if (body.includes("\n")) {
    body = body.replace(new RegExp(`[ \\t]*${param}[ \\t]*,?[ \\t]*\\r?\\n`), "");
  }
  if (body === original) {
    body = body.replace(new RegExp(`,[ \\t]*${param}`), "");
  }
  if (body === original) {
    body = body.replace(new RegExp(`${param}[ \\t]*,[ \\t]*`), "");
  }
  if (body === original) {
    body = body.replace(new RegExp(param), "");
  }
  if (body === original) return content;

  body = body.replace(/,([ \t\r\n]*)$/, "$1");

  return (
    content.slice(0, match.index) +
    match[1] + body + match[3] +
    content.slice(match.index + match[0].length)
  );
}

/**
 * Remove the Application DI registrations whose implementing class this removal
 * just deleted. Guarded per line for the same reason wireEntityTypeRegistryDI
 * guards them independently: Hrms/OrganizationCore/PartyKernel ship a checker
 * registration with no catalog at all.
 *
 * `using {Module}.Application.Services;` is dropped only once the Services
 * directory holds no other `.cs` file: with the checker gone that namespace can
 * cease to exist entirely (WorkManagement's Services/ holds nothing else), and a
 * using of a non-existent namespace is CS0246 in its own right. Where the
 * namespace survives (ResourceSchedulingBooking's Services/ has four other
 * files) the using is left alone, since another registration may depend on it.
 * `using Core.Application.Abstractions;` is always left in place — that
 * namespace always exists, so at worst it is unused, and leaving harmless usings
 * behind is what unwireDI above already does.
 */
export function unwireEntityTypeRegistryDI(
  appDiPath: string,
  module: NamingContext,
  removed: { catalog: boolean; checker: boolean },
  servicesDir?: string
): boolean {
  if (!existsSync(appDiPath)) return false;
  if (!removed.catalog && !removed.checker) return false;

  const original = readFile(appDiPath);
  let content = original;

  if (removed.catalog) {
    content = content.replace(
      new RegExp(
        `[ \\t]*services\\.AddSingleton<IEntityTypeCatalog,\\s*${module.name}EntityTypeCatalog>\\(\\);[ \\t]*\\r?\\n`
      ),
      ""
    );
  }

  if (removed.checker) {
    content = content.replace(
      new RegExp(
        `[ \\t]*services\\.AddScoped<IEntityExistenceChecker,\\s*${module.name}EntityExistenceChecker>\\(\\);[ \\t]*\\r?\\n`
      ),
      ""
    );

    const namespaceGone =
      !servicesDir ||
      !existsSync(servicesDir) ||
      readdirSync(servicesDir).every(f => !f.endsWith(".cs"));
    if (namespaceGone) {
      content = content.replace(
        new RegExp(`[ \\t]*using ${module.name}\\.Application\\.Services;[ \\t]*\\r?\\n`),
        ""
      );
    }
  }

  // The section header the template and the wirer both emit is dead once
  // neither registration is left under it.
  if (!content.includes("IEntityTypeCatalog") && !content.includes("IEntityExistenceChecker")) {
    content = content.replace(
      /[ \t]*\/\/ [─-]+ Entity-Type Registry \(cross-module entity-type catalog\) [─-]*\r?\n\r?\n?/,
      ""
    );
  }

  if (content === original) return false;
  writeFileSync(appDiPath, content, "utf-8");
  return true;
}

// ── Frontend Unwiring ──

export function unwireFrontendPermissions(permissionsPath: string, entity: NamingContext): void {
  if (!existsSync(permissionsPath)) return;
  let content = readFileSync(permissionsPath, "utf-8");
  const upperPlural = entity.snakeNamePlural.toUpperCase();
  if (!content.includes(`${upperPlural}_VIEW`)) return;
  content = content.replace(
    new RegExp(
      `\\n\\n\\s*// ${entity.name} Management\\n` +
      `\\s*${upperPlural}_VIEW:[^\\n]*\\n` +
      `\\s*${upperPlural}_CREATE:[^\\n]*\\n` +
      `\\s*${upperPlural}_UPDATE:[^\\n]*\\n` +
      `\\s*${upperPlural}_DELETE:[^\\n]*`, ""
    ), ""
  );
  content = content.replace(
    new RegExp(`\\n\\n\\s*// ${entity.name} Feature\\n\\s*"/.*\\/${entity.kebabNamePlural}":[^\\n]*`, ""),
    ""
  );
  writeFileSync(permissionsPath, content, "utf-8");
}
