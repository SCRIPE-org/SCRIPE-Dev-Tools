// ─── Pull Request Command Registrar ──────────────────────────────

import type { Command } from "commander";
import { mergeCommandOptions } from "../utils/command-options.js";
import { prCreateCommand, prStatusCommand } from "../commands/pr.js";

export function registerPrCommands(program: Command): void {
  const pr = program
    .command("pr")
    .description("Template-enforced Pull Request creation and monorepo CI status checks");

  pr.command("create")
    .description("Create a Pull Request populated from the target repository pull_request_template.md")
    .option("-r, --repo <target>", "Target repo (root, backend, frontend, docs, dev-tools)", "root")
    .option("-b, --base <branch>", "Target base branch", "main")
    .requiredOption("-t, --title <title>", "Conventional Commits PR title")
    .option("-s, --summary <text>", "High-level summary injected into template")
    .option("--draft", "Open PR as draft")
    .option("--dry-run", "Preview template selection and metadata without creating a PR")
    .action(async (rawOpts: Record<string, unknown>, command: Command) => {
      const opts = mergeCommandOptions(rawOpts, command);
      await prCreateCommand({
        repo: opts.repo as string | undefined,
        base: opts.base as string | undefined,
        title: opts.title as string | undefined,
        summary: opts.summary as string | undefined,
        draft: opts.draft === true,
        dryRun: opts.dryRun === true,
      });
    });

  pr.command("status")
    .description("Display open Pull Requests and CI check-run readiness across all SCRIPE repositories")
    .action(async (rawOpts: Record<string, unknown>, command: Command) => {
      const opts = mergeCommandOptions(rawOpts, command);
      await prStatusCommand({ json: opts.json === true });
    });
}
