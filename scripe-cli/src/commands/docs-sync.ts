/**
 * scripe docs CLI command group for documentation management
 * Runs the docs-sync generator script from the SCRIPE root via tsx (through node, no shell).
 */

import { Command } from 'commander';
import { spawn } from 'child_process';
import * as path from 'path';
import * as fs from 'fs';
import { fileURLToPath, pathToFileURL } from 'url';
import { createRequire } from 'module';
import { cleanEnv } from '../utils/runner.js';
import { mergeCommandOptions } from '../utils/command-options.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// When compiled, __dirname = dist/src/commands/ 5 levels up reaches the SCRIPE root
const CLI_ROOT = path.resolve(__dirname, '../../..');     // tools/scripe-cli/
const SCRIPE_ROOT = path.resolve(CLI_ROOT, '../..');      // SCRIPE root
const DOCS_DIR = path.resolve(SCRIPE_ROOT, 'SCRIPE-Docs-Portal');
const SCRIPT = path.resolve(CLI_ROOT, 'src/generators/docs-sync.ts');

/**
 * Resolve tsx's real CLI entry file so it can be run via `node` directly.
 * Every docs subcommand below forwards free-form CLI input (search queries,
 * slugs, category names...) as spawn args; `npx`/`tsx` are Windows .cmd
 * shims that Node can only launch through a shell, and a shell join does
 * not escape metacharacters in those args (Node DEP0190). Invoking tsx's
 * own .mjs entry with `node` sidesteps the shim -- and the shell -- entirely.
 *
 * Lazy + memoized: `registerDocsCommands` runs at CLI startup for every
 * `scripe` invocation (see bin/scripe.ts), not just `scripe docs ...`, so
 * resolving this eagerly at module load would take down the whole CLI if
 * tsx were ever unresolvable, instead of just the docs command group.
 */
let tsxCliPath: string | undefined;
function resolveTsxCli(): string {
  if (tsxCliPath) return tsxCliPath;
  const require = createRequire(pathToFileURL(path.join(CLI_ROOT, 'package.json')).href);
  const tsxPkgPath = require.resolve('tsx/package.json');
  const tsxPkg = require('tsx/package.json') as { bin: string };
  tsxCliPath = path.join(path.dirname(tsxPkgPath), tsxPkg.bin);
  return tsxCliPath;
}

/** Spawn tsx (via node, no shell) with the given script + args, streaming output */
function runScript(extraArgs: string[]): Promise<number> {
  return new Promise((resolve) => {
    const proc = spawn(process.execPath, [resolveTsxCli(), SCRIPT, ...extraArgs], {
      cwd: SCRIPE_ROOT,
      stdio: 'inherit',
      env: cleanEnv(),
    });
    proc.on('close', (code) => resolve(code ?? 0));
    proc.on('error', (err) => { console.error(err.message); resolve(1); });
  });
}

/** Watch mode: re-run script when source files change */
function runScriptWatch(extraArgs: string[]) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const srcDir = path.join(DOCS_DIR, 'src/data');

  function run() {
    runScript(extraArgs.filter(a => a !== '--watch'));
  }
  run();

  fs.watch(srcDir, { recursive: true }, () => {
    if (timer) clearTimeout(timer);
 timer = setTimeout(() => { console.log('\n Source changed re-syncing...\n'); run(); }, 500);
  });

 console.log('\n Watching for changes in SCRIPE-Docs-Portal/src/data... (Ctrl+C to stop)\n');
}

export function registerDocsCommands(program: Command) {
  const docs = program.command('docs').description('Documentation management tools');

  // ── sync ──────────────────────────────────────────────────────────────
  docs
    .command('sync')
    .description('Generate/update markdown documentation from TypeScript source')
    .option('--clean', 'Wipe output directory before generating')
    .option('--dry-run', 'Preview changes without writing files')
    .option('--json', 'Output results as JSON')
    .option('--watch', 'Re-sync on source file changes (500ms debounce)')
    .option('--category <name>', 'Sync only a specific category (slug prefix)')
    .option('--scope <scope>', 'Scope filter: tech|comm|both (default: both)', 'both')
    .option('--lang <code>', 'Language: en|ar|fr|ru|zh|es|de|all (default: en)', 'en')
    .option('--no-readme', 'Skip README generation')
    .option('--out <dir>', 'Override output directory')
    .option('--force', 'Overwrite even if content is unchanged')
    .option('--verbose', 'Detailed per-file logging')
    .option('--quiet', 'Suppress output (exit code only)')
    .option('--no-health', 'Skip health score calculation')
    .option('--parallel', 'Generate languages in parallel (use with --lang all)')
    .action(async (rawOpts, command: Command) => {
      const opts = mergeCommandOptions(rawOpts, command) as Record<string, any>;
      const args: string[] = [];
      if (opts.clean)    args.push('--clean');
      if (opts.dryRun)   args.push('--dry-run');
      if (opts.json)     args.push('--json');
      if (opts.noReadme) args.push('--no-readme');
      if (opts.force)    args.push('--force');
      if (opts.verbose)  args.push('--verbose');
      if (opts.quiet)    args.push('--quiet');
      if (opts.noHealth) args.push('--no-health');
      if (opts.category) args.push('--category', opts.category);
      if (opts.scope && opts.scope !== 'both') args.push('--scope', opts.scope);
      if (opts.lang)     args.push('--lang', opts.lang);
      if (opts.out)      args.push('--out', opts.out);

      if (opts.watch) { runScriptWatch(args); }
      else { process.exit(await runScript(args)); }
    });

  // ── validate ──────────────────────────────────────────────────────────
  docs
    .command('validate')
    .description('Run read-only quality audit on documentation (pass --sync to write files)')
    .option('--json', 'JSON output')
    .option('--category <name>', 'Validate specific category')
    .option('--scope <scope>', 'Scope filter: tech|comm|both (default: both)', 'both')
    .option('--lang <code>', 'Validate specific language (default: en)', 'en')
    .option('--out <dir>', 'Override docs directory to validate against')
    .option('--sync', 'Explicitly write/sync generated markdown files (default: false / read-only)')
    .option('--strict', 'Fail on warnings too (exit code 1)')
    .option('--fix', 'Auto-fix fixable issues')
    .action(async (opts) => {
      const args = ['--validate'];
      if (opts.json)     args.push('--json');
      if (opts.sync)     args.push('--sync');
      if (opts.strict)   args.push('--strict');
      if (opts.fix)      args.push('--fix');
      if (opts.category) args.push('--category', opts.category);
      if (opts.scope && opts.scope !== 'both') args.push('--scope', opts.scope);
      if (opts.lang)     args.push('--lang', opts.lang);
      if (opts.out)      args.push('--out', opts.out);
      process.exit(await runScript(args));
    });

  // ── coverage ──────────────────────────────────────────────────────────
  docs
    .command('coverage')
    .description('Show content coverage report (nav items vs generated pages)')
    .option('--json', 'JSON output')
    .option('--category <name>', 'Filter by category')
    .option('--scope <scope>', 'Scope filter: tech|comm|both (default: both)', 'both')
    .option('--lang <code>', 'Check specific language', 'en')
    .action(async (opts) => {
      const args = ['--coverage'];
      if (opts.json)     args.push('--json');
      if (opts.category) args.push('--category', opts.category);
      if (opts.scope && opts.scope !== 'both') args.push('--scope', opts.scope);
      if (opts.lang)     args.push('--lang', opts.lang);
      process.exit(await runScript(args));
    });

  // ── health ────────────────────────────────────────────────────────────
  docs
    .command('health')
    .description('Show per-page health scores (0-100) with improvement suggestions')
    .option('--json', 'JSON output')
    .option('--category <name>', 'Filter by category')
    .option('--scope <scope>', 'Scope filter: tech|comm|both (default: both)', 'both')
    .option('--min-score <n>', 'Only show pages below threshold', '100')
    .option('--suggestions', 'Include improvement suggestions')
    .option('--sort <field>', 'Sort by: score|name|category (default: score)', 'score')
    .action(async (opts) => {
      const args = ['--health'];
      if (opts.json)        args.push('--json');
      if (opts.suggestions) args.push('--suggestions');
      if (opts.category)    args.push('--category', opts.category);
      if (opts.scope && opts.scope !== 'both') args.push('--scope', opts.scope);
      if (opts.minScore)    args.push('--min-score', opts.minScore);
      if (opts.sort)        args.push('--sort', opts.sort);
      process.exit(await runScript(args));
    });

  // ── ci ────────────────────────────────────────────────────────────────
  docs
    .command('ci')
    .description('Read-only CI pipeline check exits 1 if docs are out of sync or unhealthy')
    .option('--fail-on-drift', 'Exit 1 if docs out of sync with source (default: true)', true)
    .option('--no-fail-on-drift', 'Do not fail when generated docs differ from disk')
    .option('--fail-on-orphans', 'Exit 1 if orphaned files exist')
    .option('--fail-on-coverage', 'Exit 1 if coverage < 100%')
    .option('--fail-on-health <n>', 'Exit 1 if avg health score below threshold')
    .option('--scope <scope>', 'Scope filter: tech|comm|both (default: both)', 'both')
    .option('--lang <code|all>', 'Validate specific language(s)', 'en')
    .option('--out <dir>', 'Override docs directory to check against')
    .option('--json', 'JSON output for CI reporting')
    .action(async (opts) => {
      const args = ['--ci'];
      if (opts.failOnDrift === false) args.push('--no-fail-on-drift');
      else if (opts.failOnDrift)      args.push('--fail-on-drift');
      if (opts.failOnOrphans)  args.push('--fail-on-orphans');
      if (opts.failOnCoverage) args.push('--fail-on-coverage');
      if (opts.failOnHealth)   args.push('--fail-on-health', opts.failOnHealth);
      if (opts.scope && opts.scope !== 'both') args.push('--scope', opts.scope);
      if (opts.lang)           args.push('--lang', opts.lang);
      if (opts.out)            args.push('--out', opts.out);
      if (opts.json)           args.push('--json');
      process.exit(await runScript(args));
    });

  // ── new ──
  docs
    .command('new <category> <slug>')
    .description('Scaffold a new documentation page with auto-wiring')
    .option('--title <text>', 'Page title')
    .option('--type <tech|comm>', 'Technical or commercial (auto-detected from category)')
    .option('--template <name>', 'Template: basic|feature|api|tutorial|module (default: basic)', 'basic')
    .option('--sections <list>', 'Pre-add sections (comma-separated): heading,paragraph,code,table,flowchart,info')
    .option('--related <slugs>', 'Comma-separated related page slugs')
    .option('--open', 'Open the created file in editor after scaffolding')
    .action(async (category, slug, opts) => {
      const args = ['--new', category, slug];
      if (opts.title)    args.push('--title', opts.title);
      if (opts.type)     args.push('--type', opts.type);
      if (opts.template) args.push('--template', opts.template);
      if (opts.sections) args.push('--sections', opts.sections);
      if (opts.related)  args.push('--related', opts.related);
      if (opts.open)     args.push('--open');
      process.exit(await runScript(args));
    });

  // ── diff ──────────────────────────────────────────────────────────────
  docs
    .command('diff')
    .description('Show documentation changes since last sync')
    .option('--since <commit>', 'Compare against git commit (default: last sync)')
    .option('--stat', 'Summary only')
    .option('--json', 'JSON output')
    .option('--lang <code>', 'Diff specific language', 'en')
    .action(async (opts) => {
      const args = ['--diff'];
      if (opts.since) args.push('--since', opts.since);
      if (opts.stat)  args.push('--stat');
      if (opts.json)  args.push('--json');
      if (opts.lang)  args.push('--lang', opts.lang);
      process.exit(await runScript(args));
    });

  // ── list ──────────────────────────────────────────────────────────────
  docs
    .command('list')
    .description('List all documentation pages')
    .option('--orphans', 'Show only orphaned files')
    .option('--stale', 'Show only stale pages')
    .option('--low-health', 'Show only pages with health score < 60')
    .option('--category <name>', 'Filter by category')
    .option('--scope <scope>', 'Scope filter: tech|comm|both (default: both)', 'both')
    .option('--lang <code>', 'List specific language', 'en')
    .option('--sort <field>', 'Sort by: name|date|words|category|health', 'name')
    .option('--json', 'JSON output')
    .option('--format <fmt>', 'Display format: table|csv', 'table')
    .action(async (opts) => {
      const args = ['--list'];
      if (opts.orphans)   args.push('--orphans');
      if (opts.stale)     args.push('--stale');
      if (opts.lowHealth) args.push('--low-health');
      if (opts.json)      args.push('--json');
      if (opts.category)  args.push('--category', opts.category);
      if (opts.scope && opts.scope !== 'both') args.push('--scope', opts.scope);
      if (opts.lang)      args.push('--lang', opts.lang);
      if (opts.sort)      args.push('--sort', opts.sort);
      if (opts.format)    args.push('--format', opts.format);
      process.exit(await runScript(args));
    });

  // ── stats ──
  docs
    .command('stats')
    .description('Show documentation statistics')
    .option('--json', 'JSON output')
    .option('--category <name>', 'Stats for specific category')
    .option('--scope <scope>', 'Scope filter: tech|comm|both (default: both)', 'both')
    .option('--lang <code|all>', 'Stats per language or all', 'en')
    .action(async (opts) => {
      const args = ['--stats'];
      if (opts.json)     args.push('--json');
      if (opts.category) args.push('--category', opts.category);
      if (opts.scope && opts.scope !== 'both') args.push('--scope', opts.scope);
      if (opts.lang)     args.push('--lang', opts.lang);
      process.exit(await runScript(args));
    });

  // ── search ────────────────────────────────────────────────────────────
  docs
    .command('search <query>')
    .description('Full-text search across generated documentation')
    .option('--category <name>', 'Search within category')
    .option('--scope <scope>', 'Scope filter: tech|comm|both (default: both)', 'both')
    .option('--lang <code>', 'Search specific language', 'en')
    .option('--limit <n>', 'Max results (default: 20)', '20')
    .option('--context <n>', 'Lines around match (default: 2)', '2')
    .action(async (query, opts) => {
      const args = ['--search', query];
      if (opts.category) args.push('--category', opts.category);
      if (opts.scope && opts.scope !== 'both') args.push('--scope', opts.scope);
      if (opts.lang)     args.push('--lang', opts.lang);
      if (opts.limit)    args.push('--limit', opts.limit);
      if (opts.context)  args.push('--context', opts.context);
      process.exit(await runScript(args));
    });

  // ── open ──────────────────────────────────────────────────────────────
  docs
    .command('open <slug>')
    .description('Open a documentation page in your editor')
    .option('--source', 'Open TypeScript source file (default)')
    .option('--output', 'Open generated markdown file')
    .option('--lang <code>', 'Open specific language version', 'en')
    .action(async (slug, opts) => {
      const args = ['--open-page', slug];
      if (opts.output) args.push('--output');
      if (opts.lang)   args.push('--lang', opts.lang);
      process.exit(await runScript(args));
    });

  // ── export ────────────────────────────────────────────────────────────
  docs
    .command('export')
    .description('Export documentation in multiple formats (MD, HTML, PDF, DOCX)')
    .option('--format <fmt>', 'Output format: md|html|pdf|docx (default: html)', 'html')
    .option('--scope <scope>', 'Scope filter: tech|comm|both (default: both)', 'both')
    .option('--lang <code|all>', 'Export specific language(s)', 'en')
    .option('--book', 'Compile as SCRIPE Reference Book (single file, all chapters)')
    .option('--toc', 'Include table of contents')
    .option('--cover', 'Include professional cover page (for book mode)')
    .option('--page <slug>', 'Export single page only')
    .option('--theme <light|dark>', 'Visual theme', 'light')
    .option('--out <path>', 'Output directory/file path')
    .option('--no-logo', 'Omit SCRIPE logo from headers')
    .option('--no-header', 'Omit page headers/footers')
    .option('--self-contained', 'Inline assets for offline use (skip CDN fonts)')
    .option('--flat', 'Export all files flat (no directory grouping)')
    .action(async (opts) => {
      const exportScript = path.resolve(CLI_ROOT, 'src/generators/docs-export/index.ts');
      const args: string[] = [];
      if (opts.format)   args.push('--format', opts.format);
      if (opts.scope)    args.push('--scope', opts.scope);
      if (opts.lang)     args.push('--lang', opts.lang);
      if (opts.book)     args.push('--book');
      if (opts.toc)      args.push('--toc');
      if (opts.cover)    args.push('--cover');
      if (opts.page)     args.push('--page', opts.page);
      if (opts.theme)    args.push('--theme', opts.theme);
      if (opts.out)      args.push('--out', opts.out);
      if (opts.noLogo)   args.push('--no-logo');
      if (opts.noHeader) args.push('--no-header');
      if (opts.selfContained) args.push('--self-contained');
      if (opts.flat) args.push('--flat');
      const proc = spawn(process.execPath, [resolveTsxCli(), exportScript, ...args], {
        cwd: SCRIPE_ROOT, stdio: 'inherit', env: cleanEnv(),
      });
      proc.on('close', (code) => process.exit(code ?? 0));
      proc.on('error', (err) => { console.error(err.message); process.exit(1); });
    });

  // ── clean ──
  docs
    .command('clean')
    .description('Remove generated documentation files')
    .option('--dry-run', 'Preview what would be deleted')
    .option('--orphans-only', 'Delete only orphaned files')
    .option('--scope <scope>', 'Scope filter: tech|comm|both (default: both)', 'both')
    .option('--lang <code>', 'Clean specific language only')
    .action(async (opts) => {
      const args = ['--clean-docs'];
      if (opts.dryRun)      args.push('--dry-run');
      if (opts.orphansOnly) args.push('--orphans-only');
      if (opts.scope && opts.scope !== 'both') args.push('--scope', opts.scope);
      if (opts.lang)        args.push('--lang', opts.lang);
      process.exit(await runScript(args));
    });
}
