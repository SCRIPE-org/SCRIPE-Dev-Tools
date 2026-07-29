/**
 * Locale Validator Helpers rendering, fixing, dry-run preview, report building.
 * Extracted from validate-locales.ts to keep the command entry point thin.
 */

import chalk from "chalk";
import { readFileSync, writeFileSync } from "fs";
import { basename } from "path";
import * as print from "../utils/printer.js";
import type { LocaleModuleRecord, ModuleAuditResult } from "../utils/locale-deep-validator.js";

// ── Rendering ──

export function renderResults(
  results: ModuleAuditResult[],
  opts: { showDeep?: boolean; showUnused?: boolean }
): boolean {
  let hasProblem = false;

  for (const result of results) {
    const hasParityIssue = result.missingInAr.length > 0 || result.extraInAr.length > 0;
    const hasUndefined   = result.usage.undefinedKeys.length > 0;
    const moduleHasProblem = hasParityIssue || hasUndefined;
    if (moduleHasProblem) hasProblem = true;
    if (!moduleHasProblem && !opts.showDeep && !opts.showUnused) continue;

 const statusIcon = moduleHasProblem ? chalk.red("") : result.usage.deadKeys.length > 0 ? chalk.yellow(" ") : chalk.green("");
    console.log(`\n  ${statusIcon} ${chalk.bold(result.name)}`);

    if (result.missingInAr.length > 0) {
      hasProblem = true;
      console.log(chalk.red(`    Missing in AR: ${result.missingInAr.length} key${result.missingInAr.length > 1 ? "s" : ""}`));
 for (const key of result.missingInAr.slice(0, 12)) console.log(chalk.dim(` ${key}`));
 if (result.missingInAr.length > 12) console.log(chalk.dim(` and ${result.missingInAr.length - 12} more`));
    }
    if (result.extraInAr.length > 0) {
      console.log(chalk.yellow(`    Extra in AR (not in EN): ${result.extraInAr.length} key${result.extraInAr.length > 1 ? "s" : ""}`));
      for (const key of result.extraInAr.slice(0, 6)) console.log(chalk.dim(`      + ${key}`));
    }
    if (result.usage.undefinedKeys.length > 0) {
      hasProblem = true;
      const byKey = new Map<string, { file: string; line: number }>();
      for (const u of result.usage.undefinedKeys) if (!byKey.has(u.key)) byKey.set(u.key, u);
      const uniqueUndefined = [...byKey.entries()];
      console.log(chalk.red(`    Undefined keys (used in code, missing in all locales): ${uniqueUndefined.length}`));
 for (const [key, loc] of uniqueUndefined.slice(0, 10)) console.log(chalk.dim(` "${key}"`) + chalk.dim(` ${loc.file}:${loc.line}`));
 if (uniqueUndefined.length > 10) console.log(chalk.dim(` and ${uniqueUndefined.length - 10} more`));
    }
    if (opts.showUnused && result.usage.deadKeys.length > 0) {
      console.log(chalk.dim(`    Dead keys (defined, never used): ${result.usage.deadKeys.length}`));
 for (const key of result.usage.deadKeys.slice(0, 8)) console.log(chalk.dim(` ${key}`));
 if (result.usage.deadKeys.length > 8) console.log(chalk.dim(` and ${result.usage.deadKeys.length - 8} more`));
    }
    if (opts.showDeep && result.usage.crossModuleRefs.length > 0) {
      const uniqueXRefs = new Map<string, string>();
      for (const ref of result.usage.crossModuleRefs) uniqueXRefs.set(ref.key, ref.definedIn);
      console.log(chalk.dim(`    Cross-module refs (valid, informational): ${uniqueXRefs.size}`));
 for (const [key, definedIn] of [...uniqueXRefs.entries()].slice(0, 6)) console.log(chalk.dim(` "${key}" defined in ${definedIn}`));
    }
  }

  const totalMissingAr = results.reduce((s, r) => s + r.missingInAr.length, 0);
  const totalUndefined  = results.reduce((s, r) => s + new Set(r.usage.undefinedKeys.map(u => u.key)).size, 0);
  const totalDead       = results.reduce((s, r) => s + r.usage.deadKeys.length, 0);
  console.log();
  console.log(chalk.bold("  Summary"));
 console.log(chalk.dim(" "));
 print.statusLine(totalMissingAr === 0,"ENAR parity", `${totalMissingAr} missing keys`);
  print.statusLine(totalUndefined  === 0, "Usage integrity", `${totalUndefined} undefined keys used in code`);
  if (totalDead > 0) print.statusLine("warn", "Dead keys", `${totalDead} keys defined but never used`);

  return hasProblem;
}

// ── Fix Mode ──────────────────────────────────────────────────────

export function applyFixes(
  results: ModuleAuditResult[],
  moduleRecords: LocaleModuleRecord[],
  coreRecord: LocaleModuleRecord
): void {
  let totalFixed = 0;
  for (const result of results) {
    if (result.missingInAr.length === 0) continue;
    const record = result.name === "core" ? coreRecord : moduleRecords.find(m => m.name === result.name);
    if (!record?.arPath || !record?.enPath) continue;
    let arContent: string;
 try { arContent = readFileSync(record.arPath, "utf-8"); } catch { console.log(chalk.yellow(` Could not read ${basename(record.arPath)} skipping`)); continue; }
    let enContent = "";
    try { enContent = readFileSync(record.enPath, "utf-8"); } catch {}
    let modified = arContent;
    let fixedCount = 0;
    for (const missingKey of result.missingInAr) {
      const injected = injectMissingKey(modified, missingKey, enContent);
      if (injected !== null) { modified = injected; fixedCount++; }
    }
    if (fixedCount > 0) {
      try { writeFileSync(record.arPath, modified, "utf-8"); print.fileAction("MODIFY", basename(record.arPath), `+${fixedCount} keys added`); totalFixed += fixedCount; }
 catch { console.log(chalk.red(` Failed to write ${basename(record.arPath)}`)); }
    }
  }
  if (totalFixed > 0) print.done(`Fixed: added ${totalFixed} missing AR keys with [MISSING] placeholders`);
  else print.success("No fixes needed");
}

// ── Dry-Run Preview ──

export function renderWhatWouldFix(
  results: ModuleAuditResult[],
  moduleRecords: LocaleModuleRecord[],
  coreRecord: LocaleModuleRecord
): void {
  let totalWould = 0;
  for (const result of results) {
    if (result.missingInAr.length === 0) continue;
    const record = result.name === "core" ? coreRecord : moduleRecords.find(m => m.name === result.name);
    console.log(`\n  ${chalk.bold(result.name)}`);
    console.log(chalk.dim(`    Would add ${result.missingInAr.length} key${result.missingInAr.length !== 1 ? "s" : ""} to ${record?.arPath ? basename(record.arPath) : "AR file"}`));
    for (const key of result.missingInAr.slice(0, 8)) console.log(chalk.dim(`      + ${key}: "[MISSING] ..."`));
 if (result.missingInAr.length > 8) console.log(chalk.dim(` and ${result.missingInAr.length - 8} more`));
    totalWould += result.missingInAr.length;
  }
  console.log(chalk.dim(`\n  Total: would add ${totalWould} missing AR keys`));
}

// ── JSON Report Builder ──

export function buildReport(results: ModuleAuditResult[]) {
  const totalMissingAr  = results.reduce((s, r) => s + r.missingInAr.length, 0);
  const totalUndefined  = results.reduce((s, r) => s + new Set(r.usage.undefinedKeys.map(u => u.key)).size, 0);
  const totalDead       = results.reduce((s, r) => s + r.usage.deadKeys.length, 0);
  const totalExtra      = results.reduce((s, r) => s + r.extraInAr.length, 0);
  return {
    summary: { totalModules: results.length, totalMissingAr, totalUndefinedKeys: totalUndefined, totalDeadKeys: totalDead, totalExtraInAr: totalExtra, healthy: totalMissingAr === 0 && totalUndefined === 0 },
    modules: results.map(r => ({
      name: r.name, missingInAr: r.missingInAr, extraInAr: r.extraInAr,
      undefinedKeys: [...new Set(r.usage.undefinedKeys.map(u => u.key))],
      deadKeys: r.usage.deadKeys,
      crossModuleRefs: [...new Set(r.usage.crossModuleRefs.map(x => x.key))],
    })),
  };
}

// ── Key Injection Helpers (private) ──────────────────────────────

function escapeRegex(s: string): string { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }

function findMatchingClose(text: string, openIdx: number): number {
  let depth = 0; let inString: string | null = null;
  for (let i = openIdx; i < text.length; i++) {
    const ch = text[i];
    if (inString) { if (ch === "\\") { i++; continue; } if (ch === inString) inString = null; continue; }
    if (ch === '"' || ch === "'" || ch === "`") { inString = ch; continue; }
    if (ch === "{") depth++;
    else if (ch === "}") { depth--; if (depth === 0) return i; }
  }
  return -1;
}

function getValueFromContent(content: string, dotPath: string): string | null {
  const parts = dotPath.split(".");
  let remaining = content;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (i === parts.length - 1) {
      const valueMatch = remaining.match(new RegExp(`["']?${escapeRegex(part)}["']?\\s*:\\s*["'\`]([^"'\`]+)["'\`]`));
      return valueMatch ? valueMatch[1] : null;
    }
    const blockMatch = remaining.match(new RegExp(`["']?${escapeRegex(part)}["']?\\s*:\\s*\\{`));
    if (!blockMatch) return null;
    const blockStart = remaining.indexOf(blockMatch[0]) + blockMatch[0].length - 1;
    const blockEnd = findMatchingClose(remaining, blockStart);
    if (blockEnd === -1) return null;
    remaining = remaining.slice(blockStart + 1, blockEnd);
  }
  return null;
}

function injectMissingKey(content: string, dotPath: string, enContent: string): string | null {
  const parts = dotPath.split(".");
  const leafKey = parts[parts.length - 1];
  const enValue = getValueFromContent(enContent, dotPath) ?? "";
  const placeholder = enValue ? `"[MISSING] ${enValue}"` : '"[MISSING]"';

  if (parts.length === 1) {
    const lastClose = content.lastIndexOf("};");
    if (lastClose === -1) return null;
    return content.slice(0, lastClose) + `  ${leafKey}: ${placeholder},\n` + content.slice(lastClose);
  }

  const parentPath = parts.slice(0, -1);
  let searchContent = content; let baseOffset = 0;
  for (let depth = 0; depth < parentPath.length; depth++) {
    const segKey = parentPath[depth];
    const blockPattern = new RegExp(`(["']?${escapeRegex(segKey)}["']?\\s*:\\s*\\{)`, "g");
    blockPattern.lastIndex = 0;
    let blockMatch: RegExpExecArray | null; let found = false;
    while ((blockMatch = blockPattern.exec(searchContent)) !== null) {
      const blockStart = blockMatch.index + blockMatch[0].length;
      const blockEnd = findMatchingClose(searchContent, blockStart - 1);
      if (blockEnd === -1) continue;
      if (depth === parentPath.length - 1) {
        const absoluteStart = baseOffset + blockStart;
        const absoluteEnd = baseOffset + blockEnd;
        const lineStart = content.lastIndexOf("\n", absoluteStart) + 1;
        const existingIndent = content.slice(lineStart, absoluteStart).match(/^(\s*)/)?.[1] ?? "";
        const childIndent = existingIndent + "  ";
        return content.slice(0, absoluteEnd) + `\n${childIndent}${leafKey}: ${placeholder},` + content.slice(absoluteEnd);
      } else {
        const absoluteBlockStart = baseOffset + blockStart;
        baseOffset = absoluteBlockStart;
        searchContent = content.slice(absoluteBlockStart, baseOffset + findMatchingClose(content.slice(absoluteBlockStart), 0));
        found = true; break;
      }
    }
    if (!found && depth < parentPath.length - 1) break;
  }
  return null;
}
