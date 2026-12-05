// ─── Pull Request Template & CI Governance Commands ──────────────
// scripe pr create / scripe pr status

import chalk from "chalk";
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "fs";
import { join } from "path";
import { tmpdir } from "os";
import { randomUUID } from "crypto";
import { execFileSync } from "child_process";
import { loadConfig } from "../config/scripe-config.js";
import { getActiveTheme } from "../ui/index.js";
import { buildFramedCardString } from "../ui/engine/cards.js";

export interface RepoTargetInfo {
  key: string;
  githubRepo: string;
  dir: string;
}

const CONVENTIONAL_TITLE_RE =
  /^(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(\([a-z0-9._/-]+\))?!?:\s+.+$/i;

export function resolvePrRepos(): Record<string, RepoTargetInfo> {
  const config = loadConfig();
  return {
    root: { key: "root", githubRepo: "SCRIPE-org/SCRIPE", dir: config.rootDir },
    backend: { key: "backend", githubRepo: "SCRIPE-org/SCRIPE-Backend", dir: config.paths.backend.root },
    frontend: { key: "frontend", githubRepo: "SCRIPE-org/SCRIPE-Frontend", dir: config.paths.frontend.root },
    docs: { key: "docs", githubRepo: "SCRIPE-org/SCRIPE-Docs-Portal", dir: config.paths.docs.root },
    "dev-tools": {
      key: "dev-tools",
      githubRepo: "SCRIPE-org/SCRIPE-Dev-Tools",
      dir: join(config.rootDir, "SCRIPE-Dev-Tools"),
    },
  };
}

export function buildTemplatePrBody(repoDir: string, summary?: string): { templateFound: boolean; body: string } {
  const candidates = [
    join(repoDir, ".github", "pull_request_template.md"),
    join(repoDir, ".github", "PULL_REQUEST_TEMPLATE.md"),
  ];
  const tmplPath = candidates.find((p) => existsSync(p));
  if (!tmplPath) {
    return {
      templateFound: false,
      body: summary?.trim() ? `## 📋 Summary of Changes\n\n${summary.trim()}\n` : "## 📋 Summary of Changes\n\n",
    };
  }

  let body = readFileSync(tmplPath, "utf-8");
  if (summary && summary.trim()) {
    body = body.replace(/<!--\s*Provide a brief[\s\S]*?-->|<!--\s*Briefly describe[\s\S]*?-->/i, summary.trim());
  }
  return { templateFound: true, body };
}

export function isValidConventionalPrTitle(title: string): boolean {
  return CONVENTIONAL_TITLE_RE.test(title.trim());
}

export async function prCreateCommand(opts: {
  repo?: string;
  base?: string;
  title?: string;
  summary?: string;
  draft?: boolean;
  dryRun?: boolean;
}): Promise<void> {
  const repos = resolvePrRepos();
  const repoKey = (opts.repo || "root").toLowerCase();
  const alias = repoKey === "scripe" ? "root" : repoKey === "docs-portal" ? "docs" : repoKey;
  const target = repos[alias];
  if (!target) {
    console.error(chalk.red(`✖ Unknown --repo "${opts.repo}". Expected: root, backend, frontend, docs, dev-tools.`));
    process.exit(1);
  }

  const base = (opts.base || "main").trim();
  const title = (opts.title || "").trim();
  if (!title || !isValidConventionalPrTitle(title)) {
    console.error(
      chalk.red(`✖ PR title must follow Conventional Commits (e.g. "feat(release): promote development to main").`)
    );
    process.exit(1);
  }

  const { templateFound, body } = buildTemplatePrBody(target.dir, opts.summary);
  if (opts.dryRun) {
    const theme = getActiveTheme();
    console.log(
      buildFramedCardString(
        "PR CREATE DRY-RUN PREVIEW",
        [
          `Repository : ${target.githubRepo}`,
          `Base       : ${base}`,
          `Title      : ${title}`,
          `Template   : ${templateFound ? ".github/pull_request_template.md loaded" : "fallback summary"}`,
        ],
        theme
      )
    );
    return;
  }

  const bodyFile = join(tmpdir(), `scripe-pr-body-${randomUUID()}.md`);
  writeFileSync(bodyFile, body, "utf-8");
  try {
    const args = ["pr", "create", "--repo", target.githubRepo, "--base", base, "--title", title, "--body-file", bodyFile];
    if (opts.draft) args.push("--draft");
    const url = execFileSync("gh", args, { cwd: target.dir, encoding: "utf-8" }).trim();
    console.log(chalk.green(`✓ Created PR (${templateFound ? "template applied" : "default body"}): ${url}`));
  } finally {
    try {
      unlinkSync(bodyFile);
    } catch {
      // ignore cleanup error
    }
  }
}

export async function prStatusCommand(opts: { json?: boolean }): Promise<void> {
  const repos = resolvePrRepos();
  const rows: any[] = [];

  for (const target of Object.values(repos)) {
    if (!existsSync(target.dir)) continue;
    try {
      const raw = execFileSync(
        "gh",
        ["pr", "list", "--repo", target.githubRepo, "--state", "open", "--json", "number,title,headRefName,baseRefName,headRefOid,statusCheckRollup"],
        { cwd: target.dir, encoding: "utf-8" }
      );
      const prs = JSON.parse(raw) as any[];
      for (const pr of prs) {
        const checks = pr.statusCheckRollup || [];
        const failed = checks.filter((c: any) => c.conclusion === "FAILURE").length;
        const pending = checks.filter((c: any) => (c.status || c.state) === "IN_PROGRESS" || c.state === "PENDING").length;
        const passed = checks.filter((c: any) => c.conclusion === "SUCCESS" || c.state === "SUCCESS").length;
        rows.push({
          repo: target.githubRepo,
          number: pr.number,
          branch: `${pr.headRefName} -> ${pr.baseRefName}`,
          sha: (pr.headRefOid || "").slice(0, 9),
          title: pr.title,
          passed,
          pending,
          failed,
        });
      }
    } catch {
      // skip offline/unauthenticated repo gracefully
    }
  }

  if (opts.json) {
    console.log(JSON.stringify(rows, null, 2));
    return;
  }

  const theme = getActiveTheme();
  const lines = rows.length === 0
    ? ["No open pull requests found across SCRIPE repositories."]
    : rows.map(
        (r) =>
          `${r.repo.replace("SCRIPE-org/", "").padEnd(18)} #${String(r.number).padEnd(4)} (${r.sha})  ✓${r.passed}  ⏳${r.pending}  ✗${r.failed}  ${r.branch}`
      );
  console.log();
  console.log(buildFramedCardString("SCRIPE MONOREPO OPEN PR READINESS", lines, theme));
  console.log();
}
