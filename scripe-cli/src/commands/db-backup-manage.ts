/**
 * SCRIPE CLI -- Database Backup Inventory and Pruning Management
 *
 * Discovers existing backup files, reports disk usage, and prunes old snapshots.
 */

import { existsSync, readdirSync, statSync, unlinkSync } from "fs";
import { join, resolve } from "path";
import chalk from "chalk";
import * as print from "../utils/printer.js";
import { loadConfig } from "../config/scripe-config.js";
import { formatBytes } from "./db-backup-helpers.js";

export interface BackupFileInfo {
  name: string;
  path: string;
  sizeBytes: number;
  sizeFormatted: string;
  createdAt: string;
  extension: string;
}

function scanBackups(dir: string): BackupFileInfo[] {
  if (!existsSync(dir)) return [];
  const files = readdirSync(dir);
  const results: BackupFileInfo[] = [];

  for (const f of files) {
    if (f.startsWith(".")) continue;
    const full = join(dir, f);
    const stat = statSync(full);
    if (!stat.isFile()) continue;

    results.push({
      name: f,
      path: full,
      sizeBytes: stat.size,
      sizeFormatted: formatBytes(stat.size),
      createdAt: stat.mtime.toISOString(),
      extension: f.includes(".") ? f.substring(f.lastIndexOf(".")) : "",
    });
  }

  return results.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function dbListBackupsCommand(opts: {
  output?: string;
  json?: boolean;
}): Promise<void> {
  const config = loadConfig();
  const dir = opts.output ? resolve(opts.output) : join(config.rootDir, "backups");
  const backups = scanBackups(dir);

  if (opts.json) {
    console.log(JSON.stringify(backups, null, 2));
    return;
  }

  print.header("Database Backup Inventory");
  console.log(chalk.dim(`  Location: ${dir}\n`));

  if (backups.length === 0) {
    console.log(chalk.yellow("  No backup snapshots found.\n"));
    return;
  }

  const totalBytes = backups.reduce((sum, b) => sum + b.sizeBytes, 0);

  console.log(chalk.cyan("  File Name                                   Format   Size        Created (UTC)"));
  console.log(chalk.dim("  ─────────────────────────────────────────────────────────────────────────────────"));

  for (const b of backups) {
    const namePad = b.name.padEnd(42).substring(0, 42);
    const extPad = b.extension.padEnd(8).substring(0, 8);
    const sizePad = b.sizeFormatted.padEnd(11).substring(0, 11);
    console.log(`  ${chalk.bold(namePad)} ${chalk.dim(extPad)} ${chalk.green(sizePad)} ${chalk.dim(b.createdAt.substring(0, 19))}`);
  }

  console.log(chalk.dim("  ─────────────────────────────────────────────────────────────────────────────────"));
  console.log(`  Total: ${chalk.bold(backups.length)} snapshots (${chalk.green(formatBytes(totalBytes))})\n`);
}

export async function dbPruneBackupsCommand(opts: {
  output?: string;
  olderThan?: string;
  keep?: string;
  confirm?: boolean;
  dryRun?: boolean;
}): Promise<void> {
  const config = loadConfig();
  const dir = opts.output ? resolve(opts.output) : join(config.rootDir, "backups");
  const backups = scanBackups(dir);

  if (backups.length === 0) {
    console.log(chalk.yellow("  No backups found to prune.\n"));
    return;
  }

  let candidates = [...backups];

  if (opts.keep) {
    const keepCount = parseInt(opts.keep, 10);
    if (!isNaN(keepCount) && keepCount >= 0) {
      candidates = candidates.slice(keepCount);
    }
  }

  if (opts.olderThan) {
    const days = parseFloat(opts.olderThan);
    if (!isNaN(days) && days >= 0) {
      const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
      candidates = candidates.filter((b) => new Date(b.createdAt).getTime() < cutoff);
    }
  }

  if (candidates.length === 0) {
    print.done("All backups satisfy retention policy. None to prune.");
    return;
  }

  const reclaimBytes = candidates.reduce((sum, b) => sum + b.sizeBytes, 0);

  if (opts.dryRun) {
    print.dryRunBanner();
    for (const c of candidates) {
      print.fileAction("DELETE", c.name, `${c.sizeFormatted}`);
    }
    console.log(chalk.yellow(`\n  Would reclaim: ${formatBytes(reclaimBytes)} (${candidates.length} files)\n`));
    return;
  }

  if (!opts.confirm) {
    print.error(`Pruning requires --confirm to permanently delete ${candidates.length} backups.`);
    process.exit(1);
  }

  print.header("Pruning Database Backups");
  for (const c of candidates) {
    try {
      unlinkSync(c.path);
      print.statusLine(true, c.name, "deleted");
    } catch (e: any) {
      print.statusLine(false, c.name, e.message);
    }
  }

  print.done(`Pruning complete. Reclaimed ${formatBytes(reclaimBytes)} across ${candidates.length} files.`);
}
