/**
 * scripe undo — revert the most recent journaled generator/scaffold run.
 *
 *   scripe undo                 undo the latest run
 *   scripe undo --list          show the journal
 *   scripe undo --id <id>       undo a specific run
 *   scripe undo --dry-run       show what would change
 *   scripe undo --force         also revert files edited after generation
 */

import chalk from "chalk";
import { findProjectRoot } from "../config/scripe-config.js";
import { log } from "../utils/logger.js";
import { applyUndo, assertSafeJournalId, listJournals, planUndo } from "../utils/journal.js";

export async function undoCommand(opts: { list?: boolean; id?: string; dryRun?: boolean; force?: boolean }): Promise<void> {
      if (opts.id !== undefined) {
            try {
                  assertSafeJournalId(opts.id);
            } catch (err: any) {
                  log.error(err?.message ?? `Invalid journal id '${opts.id}'.`);
                  process.exitCode = 1;
                  process.exit(1);
                  return;
            }
      }

      const { rootDir } = findProjectRoot();
      const journals = listJournals(rootDir);

      if (opts.list) {
            if (journals.length === 0) { log.info("The undo journal is empty."); return; }
            for (const j of [...journals].reverse()) {
                  const counts = j.entries.reduce<Record<string, number>>((m, e) => ((m[e.op] = (m[e.op] ?? 0) + 1), m), {});
                  const summary = Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(", ");
                  console.log(`  ${j.undone ? chalk.dim("↺") : chalk.green("●")} ${j.id}  ${chalk.bold(j.command)}  ${chalk.dim(summary)}${j.undone ? chalk.dim("  (undone)") : ""}`);
            }
            return;
      }

      const pending = journals.filter((j) => !j.undone);
      const manifest = opts.id ? journals.find((j) => j.id === opts.id) : pending[pending.length - 1];
      if (!manifest) {
            log.error(opts.id ? `No journal entry '${opts.id}'. Use: scripe undo --list` : "Nothing to undo.");
            process.exit(1);
      }
      if (manifest.undone) { log.error(`Entry ${manifest.id} was already undone.`); process.exit(1); }

      log.header(`Undo: ${manifest.command}`);
      const plan = planUndo(rootDir, manifest, Boolean(opts.force));
      for (const item of plan) {
            const label = item.action === "delete-file" ? "DELETE " : item.action === "restore-file" ? "RESTORE" : item.action === "remove-dir" ? "RMDIR  " : "SKIP   ";
            console.log(`  ${label} ${item.entry.path}${item.reason ? chalk.dim(`  — ${item.reason}`) : ""}`);
      }

      if (opts.dryRun) { log.info("DRY RUN — nothing was changed."); return; }

      const result = applyUndo(rootDir, manifest, plan);
      log.summary("Undo complete", [
            { label: "Restored", value: result.restored },
            { label: "Deleted", value: result.deleted },
            { label: "Skipped", value: result.skipped },
      ]);
      if (result.skipped > 0) log.warn("Some files were skipped (edited since generation). Re-run with --force to revert them too.");
      log.info("Database migrations and other child-process changes are not journaled.");
}
