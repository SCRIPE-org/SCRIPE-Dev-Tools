/**
 * remove-feature Helpers
 * Entity discovery, confirmation, and backend/frontend unwiring functions.
 */

import { existsSync, readdirSync, readFileSync, writeFileSync, statSync } from "fs";
import { join } from "path";
import type { NamingContext } from "../utils/naming.js";
import { readFile } from "../utils/file-ops.js";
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
