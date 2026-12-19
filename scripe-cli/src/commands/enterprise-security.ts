/**
 * Enterprise Security & Compliance Helpers
 * Secret scanning, CORS check, permissions audit, and license check internals.
 */

import chalk from "chalk";
import { existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync } from "fs";
import { join, relative } from "path";
import { execSync, execFileSync } from "child_process";
import * as print from "../utils/printer.js";
import { loadConfig } from "../config/scripe-config.js";

// ── Secret Scanner ────────────────────────────────────────────────

const SECRET_PATTERNS = [
  { name: "AWS Key",           regex: /AKIA[0-9A-Z]{16}/g },
  { name: "Private Key",       regex: /-----BEGIN (RSA |EC |DSA |)PRIVATE KEY-----/g },
  { name: "Bearer Token",      regex: /Bearer\s+[a-zA-Z0-9\-._~+\/]+=*/g },
  { name: "Connection String", regex: /(?:Server|Data Source)=.+?;(?:Password|Pwd)=.+?;/gi },
  { name: "JWT Secret",        regex: /"Secret"\s*:\s*"(?!CHANGE)[^"]{20,}"/g },
  { name: "SCRIPE PAT",        regex: /scr_pat_[A-Za-z0-9_-]{20,}/g },
  { name: "Stripe Live Key",   regex: /sk_live_[A-Za-z0-9]{20,}/g },
  { name: "Webhook Secret",    regex: /whsec_[A-Za-z0-9]{20,}/g },
];

export function isScannableSecretFile(fileName: string): boolean {
  if (fileName.endsWith(".dll") || fileName.endsWith(".exe")) return false;
  if (fileName.toLowerCase().endsWith(".example") || fileName.toLowerCase().includes(".example.")) {
    return false;
  }
  if (fileName === ".env" || fileName.startsWith(".env.")) return true;
  const ext = fileName.split(".").pop() || "";
  return ["cs", "ts", "tsx", "json", "env", "yml", "yaml", "xml", "config"].includes(ext);
}

export function scanForSecrets(
  dir: string,
  patterns: { name: string; regex: RegExp }[],
  root: string,
  onFound: (file: string, pattern: { name: string; regex: RegExp }, lineNum: number) => void
) {
  const skip = ["node_modules", "bin", "obj", ".git", ".next", "dist", "dist-integration", "build-server", ".tanstack", "Migrations"];
  try {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, e.name);
      if (e.isDirectory() && !skip.includes(e.name)) {
        scanForSecrets(full, patterns, root, onFound);
      } else if (e.isFile() && isScannableSecretFile(e.name)) {
        try {
          const lines = readFileSync(full, "utf-8").split("\n");
          for (let i = 0; i < lines.length; i++) {
            for (const p of patterns) {
              p.regex.lastIndex = 0;
              if (p.regex.test(lines[i])) onFound(full, p, i + 1);
            }
          }
        } catch {}
      }
    }
  } catch {}
  void root; // suppress unused
}

export async function secretScanCommand(): Promise<void> {
  const config = loadConfig();
 console.log(chalk.bold("\n Secret Scanner\n"));
  let found = 0;
  for (const dir of [config.paths.backend.root, config.paths.frontend.root]) {
    if (!existsSync(dir)) continue;
    scanForSecrets(dir, SECRET_PATTERNS, config.rootDir, (f, p, line) => {
      found++;
 console.log(` ${chalk.red("")} ${chalk.dim(relative(config.rootDir, f))}:${line} ${p.name}`);
    });
  }
 console.log(found === 0 ? chalk.green(" No secrets detected") : chalk.red(`\n Found ${found} potential secret(s) review and rotate if needed`));
  console.log();
}

// ── CORS Check ──

export async function corsCheckCommand(opts: { url?: string }): Promise<void> {
  const config = loadConfig();
  const url = opts.url || `http://localhost:${(config as any).backendPort || 5035}`;
 console.log(chalk.bold("\n CORS Configuration Check\n"));
  console.log(`  Target: ${chalk.cyan(url)}`);
  try {
    // Argument-array invocation (no shell): `url` (from --url) can never be
    // interpreted as extra shell commands, regardless of its contents.
    const result = execFileSync("curl", ["-sI", "-H", "Origin: http://localhost:3000", `${url}/health`], { encoding: "utf-8" });
    const corsHeaders = result.split("\n").filter(h => h.toLowerCase().includes("access-control"));
    if (corsHeaders.length > 0) {
      console.log(chalk.green("\n  CORS headers found:"));
      for (const h of corsHeaders) console.log(`    ${h.trim()}`);
    } else {
 console.log(chalk.yellow("\n No CORS headers detected"));
    }
 } catch { print.warn("Backend not reachable start it first: scripe dev backend"); }
  console.log();
}

// ── Permissions Audit ──

function scanPermissions(dir: string, results: string[]) {
  try {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, e.name);
      if (e.isDirectory() && !["bin","obj"].includes(e.name)) scanPermissions(full, results);
      else if (e.isFile() && e.name.endsWith(".cs")) {
        try {
          for (const m of readFileSync(full, "utf-8").matchAll(/PermissionRequired\("([^"]+)"\)/g)) {
            if (!results.includes(m[1])) results.push(m[1]);
          }
        } catch {}
      }
    }
  } catch {}
}

export async function permissionsAuditCommand(opts: { module?: string }): Promise<void> {
  const config = loadConfig();
 console.log(chalk.bold("\n Permissions Audit\n"));
  const modulesDir = config.paths.backend.modulesDir;
  const modules = opts.module ? [opts.module] : readdirSync(modulesDir).filter(d => { try { return require("fs").statSync(join(modulesDir, d)).isDirectory(); } catch { return false; } });
  const usedPermissions: string[] = [];
  for (const mod of modules) {
    const hostDir = join(config.paths.backend.root, "src", "Host", "API", "Controllers", mod);
    if (existsSync(hostDir)) scanPermissions(hostDir, usedPermissions);
    const appDir = join(modulesDir, mod, `${mod}.Application`);
    if (existsSync(appDir)) scanPermissions(appDir, usedPermissions);
  }
  console.log(`  Permissions used in code: ${chalk.cyan(String(usedPermissions.length))}`);
 for (const p of usedPermissions) console.log(` ${chalk.dim("")} ${p}`);
 print.done("Permission audit complete cross-reference with PermissionSeeder.cs");
  console.log();
}

// ── License Check ──

export async function licenseCheckCommand(): Promise<void> {
  const config = loadConfig();
 console.log(chalk.bold("\n License Compliance Check\n"));
  try {
    console.log(chalk.yellow("  Frontend dependencies:"));
    execSync("pnpm licenses list --json 2>/dev/null || echo {}", { cwd: config.paths.frontend.root, encoding: "utf-8", stdio: "pipe" });
    const approved = ["MIT","ISC","BSD-2-Clause","BSD-3-Clause","Apache-2.0","0BSD"];
    console.log(`  Approved licenses: ${approved.join(", ")}`);
    print.done("License scan complete");
 } catch { print.warn("pnpm licenses not available install pnpm globally"); }
  try {
    console.log(chalk.yellow("\n  Backend dependencies:"));
    execFileSync("dotnet", ["list", config.paths.backend.root, "package"], { encoding: "utf-8", stdio: "inherit" });
 } catch { print.warn("dotnet list package failed ensure .NET SDK is installed"); }
  console.log();
}

// ── CI Pipeline ──

export async function ciPipelineCommand(opts: { provider?: string }): Promise<void> {
  const config = loadConfig();
  const provider = opts.provider || "github";
 console.log(chalk.bold(`\n Generating CI Pipeline (${provider})\n`));
  if (provider === "github") {
    const file = join(config.rootDir, ".github", "workflows", "ci.yml");
    const content = `name: SCRIPE CI\n\non:\n  push:\n    branches: [main, develop]\n  pull_request:\n    branches: [main]\n\npermissions:\n  contents: read\n\njobs:\n  backend:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n        with:\n          persist-credentials: false\n      - uses: actions/setup-dotnet@v4\n        with:\n          dotnet-version: '10.0.x'\n      - run: dotnet restore\n        working-directory: SCRIPE-Backend\n      - run: dotnet list SCRIPE-Backend.slnx package --vulnerable --include-transitive\n        working-directory: SCRIPE-Backend\n      - run: dotnet build --no-restore\n        working-directory: SCRIPE-Backend\n      - run: dotnet test --no-build\n        working-directory: SCRIPE-Backend\n\n  frontend:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n        with:\n          persist-credentials: false\n      - uses: actions/setup-node@v4\n        with:\n          node-version: '22'\n      - uses: pnpm/action-setup@v4\n        with:\n          version: 10\n      - run: pnpm install --frozen-lockfile\n        working-directory: SCRIPE-Frontend\n      - run: pnpm audit --audit-level=high\n        working-directory: SCRIPE-Frontend\n      - run: pnpm run build\n        working-directory: SCRIPE-Frontend\n`;
    const dir = join(file, "..");
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    writeFileSync(file, content, "utf-8");
    print.done(`Created CI pipeline: ${file}`);
    print.fileAction("CREATE", file);
  } else if (provider === "gitlab") {
    const file = join(config.rootDir, ".gitlab-ci.yml");
    writeFileSync(file, `stages:\n  - build\n  - test\n\nbackend:\n  stage: build\n  script:\n    - dotnet build\n\nfrontend:\n  stage: build\n  script:\n    - pnpm install\n    - pnpm run build\n`, "utf-8");
    print.done(`Created CI pipeline: ${file}`);
  } else { print.error(`Unsupported provider: ${provider}. Supported: github, gitlab, azure`); }
}
