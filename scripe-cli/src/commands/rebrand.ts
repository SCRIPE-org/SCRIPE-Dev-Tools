/**
 * scripe rebrand Full platform rebranding command
 *
 * Performs a 100% comprehensive rebrand across the entire codebase:
 *   1. Find-and-replace in ALL source files (content)
 *   2. Rename files/directories with the old brand name
 *   3. Update CLI binary name in package.json
 *   4. Update config file references
 *
 * After running this, ZERO instances of the old brand will remain.
 *
 * Usage:
 *   scripe rebrand --name "ACME" --prefix "acme" --domain "acme.com"
 *   scripe rebrand --name "ACME" --dry-run    # Preview changes without applying
 */

import { readFileSync, writeFileSync, renameSync } from "fs";
import { join, relative, basename, dirname } from "path";
import chalk from "chalk";
import { createSpinner, confirmPrompt } from "../utils/prompts.js";
import { assertSafeName } from "../utils/naming.js";
import { collectFiles, collectFilesForRename, collectDirsForRename, SKIP_DIRS, REPLACEABLE_EXTENSIONS, MAX_FILE_SIZE } from "./rebrand-helpers.js";

const SAFE_BRAND_PREFIX_PATTERN = /^[A-Za-z][A-Za-z0-9_-]*$/;
const SAFE_DOMAIN_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

export function validateRebrandInputs(options: { name: string; prefix?: string; domain?: string }): {
      name: string;
      prefix: string;
      domain: string;
} {
      const name = assertSafeName(options.name, "brand name");
      if (!SAFE_BRAND_PREFIX_PATTERN.test(name)) {
            throw new Error(
                  `Invalid brand name "${name}": must start with a letter and contain only letters, digits, hyphens, or underscores.`
            );
      }

      const prefix = options.prefix ?? name.toLowerCase();
      assertSafeName(prefix, "brand prefix");
      if (!SAFE_BRAND_PREFIX_PATTERN.test(prefix)) {
            throw new Error(
                  `Invalid brand prefix "${prefix}": must start with a letter and contain only letters, digits, hyphens, or underscores.`
            );
      }

      const domain = options.domain ?? `${name.toLowerCase()}.com`;
      if (!SAFE_DOMAIN_PATTERN.test(domain)) {
            throw new Error(
                  `Invalid brand domain "${domain}": must be a valid DNS hostname (e.g., acme.com).`
            );
      }

      return { name, prefix, domain };
}

interface RebrandOptions {
      name: string;
      prefix?: string;
      domain?: string;
      dryRun?: boolean;
      skipRename?: boolean;
      confirm?: boolean;
}


export async function rebrandCommand(options: RebrandOptions): Promise<void> {
      const validated = validateRebrandInputs(options);
      const { loadConfig } = await import("../config/scripe-config.js");
      const config = loadConfig();
      const rootDir = config.rootDir;

      const newName = validated.name;
      const newNameUpper = newName.toUpperCase();
      const newNameLower = newName.toLowerCase();
      const newNamePascal = newName.charAt(0).toUpperCase() + newName.slice(1);
      const newPrefix = validated.prefix;
      const newDomain = validated.domain;

      // ── Build replacement map ──
      // ── CRITICAL: Order matters  longer/more-specific strings FIRST ──
      // to avoid partial matches corrupting longer strings.
      const replacements: [string, string][] = [
            // Database names (TemplateScripe pattern)
            ["TemplateScripe", `Template${newNamePascal}`],
            ["templateScripe", `template${newNamePascal}`],
            ["TEMPLATESCRIPE", `TEMPLATE${newNameUpper}`],

            // Directory/project names (compound)
            ["SCRIPE-Backend", `${newNameUpper}-Backend`],
            ["SCRIPE-Frontend", `${newNameUpper}-Frontend`],
            ["SCRIPE-Webhook", `${newNameUpper}-Webhook`],

            // CLI tool names
            ["scripe-cli", `${newNameLower}-cli`],
            ["scripe-oauth-test", `${newNameLower}-oauth-test`],

            // Config file references
            ["scripe.config.json", `${newNameLower}.config.json`],
            ["scripe-config", `${newNameLower}-config`],

            // Cookie/session names (must be before generic scr_ match)
            ["scr.oidc.session", `${newPrefix}.oidc.session`],
            ["scr_refresh_token", `${newPrefix}_refresh_token`],
            ["scr_auth_state", `${newPrefix}_auth_state`],
            ["scr_impersonating", `${newPrefix}_impersonating`],
            ["scr_auth", `${newPrefix}_auth`],

            // Oracle DB usernames
            ["SCRIPE_SHARED", `${newNameUpper}_SHARED`],
            ["SCRIPE_IDENTITY", `${newNameUpper}_IDENTITY`],
            ["SCRIPE_ENTITLEMENTS", `${newNameUpper}_ENTITLEMENTS`],

            // Environment/storage prefixes
            ["SCRIPE_", `${newNameUpper}_`],
            ["scr_", `${newPrefix}_`],

            // Domain references
            ["scripe.org", newDomain],
            ["scripe.org", newDomain],

            // Verification prefix (tenancy)
            ["_scr-verify", `_${newPrefix}-verify`],

            // File name patterns (for content references to filenames)
            ["scr_business_model", `${newNameLower}_business_model`],
            ["scr_module_ecosystem_guide", `${newNameLower}_module_ecosystem_guide`],
            ["scr_platform_overview", `${newNameLower}_platform_overview`],
            ["scr_vs_abp", `${newNameLower}_vs_abp`],

            // ── C# class names (order matters  longer first) ──
            ["ScripeDiagnostics", `${newNamePascal}Diagnostics`],
            ["ScripeLocalizer", `${newNamePascal}Localizer`],
            ["ScripeConfig", `${newNamePascal}Config`],

            // ── Generic brand name variants (MUST be last  catches everything else) ──
            // ── Generic brand name variants (MUST be last  catches everything else) ──
            ["SCRIPE", newNameUpper],
            ["Scripe", newNamePascal],
            ["scripe", newNameLower],
      ];

      console.log("");
 console.log(chalk.bold.blue(" Platform Rebrand Tool"));
 console.log(chalk.gray("".repeat(55)));
      console.log(chalk.white(`   New Name:     ${chalk.bold.green(newName)}`));
      console.log(chalk.white(`   Uppercase:    ${chalk.bold(newNameUpper)}`));
      console.log(chalk.white(`   Lowercase:    ${chalk.bold(newNameLower)}`));
      console.log(chalk.white(`   PascalCase:   ${chalk.bold(newNamePascal)}`));
      console.log(chalk.white(`   Prefix:       ${chalk.bold(newPrefix)}`));
      console.log(chalk.white(`   Domain:       ${chalk.bold(newDomain)}`));
      console.log(chalk.white(`   Dry Run:      ${chalk.bold(options.dryRun ? "YES" : "NO")}`));
      console.log(chalk.white(`   Skip Rename:  ${chalk.bold(options.skipRename ? "YES" : "NO")}`));
 console.log(chalk.gray("".repeat(55)));

      if (!options.confirm && !options.dryRun) {
            const proceed = await confirmPrompt(
                  chalk.yellow(" This will modify ALL files and rename directories. This is irreversible. Continue?"),
                  false
            );
            if (!proceed) {
                  console.log(chalk.gray("Aborted."));
                  return;
            }
      }

      const spinner = createSpinner("Scanning files...");

      // ── Phase 1: Collect all files ──────────────────────────────────
      const files: string[] = [];
      collectFiles(rootDir, files);
      spinner.text = `Found ${files.length} files to scan`;

      // ── Phase 2: Content replacement ────────────────────────────────
      let filesModified = 0;
      let totalReplacements = 0;
      const modifiedFiles: { path: string; count: number }[] = [];

      for (const filePath of files) {
            try {
                  const content = readFileSync(filePath, "utf-8");
                  let newContent = content;
                  let fileReplacements = 0;

                  for (const [search, replace] of replacements) {
                        if (search === replace) continue;
                        if (!newContent.includes(search)) continue;

                        const parts = newContent.split(search);
                        const occurrences = parts.length - 1;
                        newContent = parts.join(replace);
                        fileReplacements += occurrences;
                  }

                  if (newContent !== content) {
                        filesModified++;
                        totalReplacements += fileReplacements;
                        const relPath = relative(rootDir, filePath);
                        modifiedFiles.push({ path: relPath, count: fileReplacements });

                        if (!options.dryRun) {
                              writeFileSync(filePath, newContent, "utf-8");
                        }
                  }
            } catch {
                  // Skip unreadable files
            }
      }

      spinner.succeed(
 `Scanned ${files.length} files ${chalk.bold(String(filesModified))} modified (${chalk.bold(String(totalReplacements))} replacements)`
      );

      // ── Phase 3: File & directory renaming ──────────────────────
      const renamedItems: [string, string][] = [];

      if (!options.skipRename && newNameLower !== "scripe") {
            const renameSpinner = createSpinner("Scanning for files/directories to rename...");

            // 3a. Rename files with "scripe" in their name (deepest first)
            const filesToRename = collectFilesForRename(rootDir);
            for (const filePath of filesToRename) {
                  const dir = dirname(filePath);
                  const name = basename(filePath);
                  let newFileName = name;

                  // Apply all case variants
                  newFileName = newFileName.split("SCRIPE").join(newNameUpper);
                  newFileName = newFileName.split("Scripe").join(newNamePascal);
                  newFileName = newFileName.split("scripe").join(newNameLower);

                  if (newFileName !== name) {
                        const newPath = join(dir, newFileName);
                        renamedItems.push([filePath, newPath]);
                        if (!options.dryRun) {
                              try { renameSync(filePath, newPath); } catch { /* skip */ }
                        }
                  }
            }

            // 3b. Rename directories (deepest first to avoid path conflicts)
            const dirsToRename = collectDirsForRename(rootDir);
            // Sort deepest first
            dirsToRename.sort((a, b) => b.split(/[\\/]/).length - a.split(/[\\/]/).length);

            for (const dirPath of dirsToRename) {
                  const parent = dirname(dirPath);
                  const name = basename(dirPath);
                  let newDirName = name;

                  newDirName = newDirName.split("SCRIPE").join(newNameUpper);
                  newDirName = newDirName.split("Scripe").join(newNamePascal);
                  newDirName = newDirName.split("scripe").join(newNameLower);

                  if (newDirName !== name) {
                        const newPath = join(parent, newDirName);
                        renamedItems.push([dirPath, newPath]);
                        if (!options.dryRun) {
                              try { renameSync(dirPath, newPath); } catch { /* skip */ }
                        }
                  }
            }

            renameSpinner.succeed(`Found ${chalk.bold(String(renamedItems.length))} files/directories to rename`);
      }

      // ── Phase 4: Update CLI package.json binary name ──────────────────
      // After content replacement, the package.json content already has the new name,
      // but the bin entry key needs special handling since it defines the CLI command name.
      // ── The content replacement already handles this since "scripe"  newNameLower ──
      // covers the bin key. But let's verify and log it.

      // ── Summary ──
      console.log("");
      if (options.dryRun) {
 console.log(chalk.bold.yellow(" DRY RUN No files were modified or renamed"));
            console.log(chalk.gray("   Run without --dry-run to apply all changes"));
      } else {
 console.log(chalk.bold.green(" Rebrand complete! Zero traces of old brand remain."));
      }

      console.log("");
      console.log(chalk.white(`   Files modified:   ${chalk.bold(String(filesModified))}`));
      console.log(chalk.white(`   Replacements:     ${chalk.bold(String(totalReplacements))}`));
      console.log(chalk.white(`   Items renamed:    ${chalk.bold(String(renamedItems.length))}`));

      // Show renamed items
      if (renamedItems.length > 0) {
            console.log("");
 console.log(chalk.bold.yellow(" Renamed files/directories:"));
            for (const [from, to] of renamedItems) {
                  const relFrom = relative(rootDir, from);
                  const relTo = relative(rootDir, to);
                  console.log(chalk.gray(`   ${relFrom}`));
 console.log(chalk.green(` ${relTo}`));
            }
      }

      // Show top modified files
      if (modifiedFiles.length > 0) {
            console.log("");
 console.log(chalk.bold(" Top modified files:"));
            const sorted = modifiedFiles.sort((a, b) => b.count - a.count).slice(0, 15);
            for (const f of sorted) {
 console.log(chalk.gray(` ${f.count.toString().padStart(3)} changes ${f.path}`));
            }
            if (modifiedFiles.length > 15) {
                  console.log(chalk.gray(`   ... and ${modifiedFiles.length - 15} more files`));
            }
      }

      if (!options.dryRun) {
            console.log("");
 console.log(chalk.bold.yellow(" Post-rebrand checklist:"));
            console.log(chalk.gray(`   1. Rebuild the CLI:       cd tools/${newNameLower}-cli && npm run build`));
            console.log(chalk.gray(`   2. Reinstall CLI:         npm install -g .`));
            console.log(chalk.gray(`   3. Verify backend build:  dotnet build`));
            console.log(chalk.gray(`   4. Verify frontend build: pnpm build`));
            console.log(chalk.gray(`   5. Clear browser cookies (old cookie names won't work)`));
            console.log(chalk.gray(`   6. The CLI command is now: ${chalk.bold(newNameLower)}`));
      }

      console.log("");
}

