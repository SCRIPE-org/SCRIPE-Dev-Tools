const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT_DIR = path.resolve(__dirname, '..');
const TOOLS_DIR = __dirname;

const colors = {
  reset: '\x1b[0m',
  cyan: '\x1b[36m',
  green: '\x1b[32m',
  red: '\x1b[31m',
  yellow: '\x1b[33m'
};

function log(msg, color = colors.reset) {
  console.log(`${color}${msg}${colors.reset}`);
}

function runCommand(command, cwd, allowFailure = false) {
  log(`\n> Running: ${command}`, colors.cyan);
  try {
    execSync(command, {
      cwd,
      stdio: 'inherit',
      env: {
        ...process.env,
        PUPPETEER_SKIP_DOWNLOAD: 'true',
        NPM_CONFIG_AUDIT: 'false',
        NPM_CONFIG_FUND: 'false'
      }
    });
    return true;
  } catch (error) {
    if (allowFailure) {
      return false;
    }
    log(`\n❌ Error executing: ${command}`, colors.red);
    if (process.platform === 'win32' && command.includes('npm link')) {
      log(`\nWindows Hint: If 'npm link' failed due to execution policies, run PowerShell as Administrator and run:`, colors.yellow);
      log(`Set-ExecutionPolicy RemoteSigned -Scope CurrentUser`, colors.yellow);
    }
    process.exit(1);
  }
}

/**
 * Cleans mixed pnpm/npm artifacts, broken symlinks, staging folders (e.g. .chalk-xxxx, .ignored_*),
 * and half-extracted empty package folders that cause ERR_MODULE_NOT_FOUND on updates.
 */
function sanitizeNodeModules(projectDir) {
  const nmDir = path.join(projectDir, 'node_modules');
  if (!fs.existsSync(nmDir)) return;

  let cleanedCount = 0;

  // 1. Remove pnpm virtual store & markers so npm install / npm link does not collide with pnpm symlinks
  const pnpmArtifacts = ['.pnpm', '.modules.yaml', '.pnpm-workspace-state-v1.json', '.ignored'];
  for (const artifact of pnpmArtifacts) {
    const fullPath = path.join(nmDir, artifact);
    if (fs.existsSync(fullPath)) {
      try {
        fs.rmSync(fullPath, { recursive: true, force: true });
        cleanedCount++;
      } catch {}
    }
  }

  // 2. Remove leftover npm/pnpm staging directories & broken symlinks (.ignored_*, .pkg-xxxxx)
  const keepDotDirs = new Set(['.bin', '.cache', '.package-lock.json', '.vite', '.vite-temp']);
  try {
    const entries = fs.readdirSync(nmDir);
    for (const entry of entries) {
      if (entry.startsWith('.') && !keepDotDirs.has(entry)) {
        const fullPath = path.join(nmDir, entry);
        try {
          fs.rmSync(fullPath, { recursive: true, force: true });
          cleanedCount++;
        } catch {}
      }
    }
  } catch {}

  // 3. Check declared dependencies for empty directories or broken symlinks missing package.json
  const pkgJsonPath = path.join(projectDir, 'package.json');
  if (fs.existsSync(pkgJsonPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
      const deps = [
        ...Object.keys(pkg.dependencies || {}),
        ...Object.keys(pkg.devDependencies || {})
      ];
      for (const dep of deps) {
        const depDir = path.join(nmDir, ...dep.split('/'));
        const depPkgJson = path.join(depDir, 'package.json');
        let stat = null;
        try {
          stat = fs.lstatSync(depDir);
        } catch {}
        if (stat && !fs.existsSync(depPkgJson)) {
          try {
            fs.rmSync(depDir, { recursive: true, force: true });
            cleanedCount++;
          } catch {}
        }
      }
    } catch {}
  }

  if (cleanedCount > 0) {
    log(`🧹 Cleaned ${cleanedCount} stale/corrupted artifact(s) in ${path.basename(projectDir)}/node_modules`, colors.yellow);
  }
}

/**
 * Verifies that every declared dependency in package.json has a valid package.json in node_modules.
 */
function verifyDependencies(projectDir) {
  const pkgJsonPath = path.join(projectDir, 'package.json');
  if (!fs.existsSync(pkgJsonPath)) return true;

  try {
    const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
    const deps = [
      ...Object.keys(pkg.dependencies || {}),
      ...Object.keys(pkg.devDependencies || {})
    ];
    for (const dep of deps) {
      const depPkgJson = path.join(projectDir, 'node_modules', ...dep.split('/'), 'package.json');
      if (!fs.existsSync(depPkgJson)) {
        log(`⚠️ Missing or corrupted dependency detected: ${dep}`, colors.yellow);
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

function installDependenciesSafely(projectDir, label) {
  log(`\n📦 Installing ${label} dependencies...`, colors.cyan);
  sanitizeNodeModules(projectDir);

  const ok = runCommand('npm install --no-audit --no-fund', projectDir, true);
  if (!ok || !verifyDependencies(projectDir)) {
    log(`\n🔄 Self-healing ${label} node_modules (performing clean reinstall)...`, colors.yellow);
    const nmDir = path.join(projectDir, 'node_modules');
    try {
      fs.rmSync(nmDir, { recursive: true, force: true });
    } catch {}
    runCommand('npm install --no-audit --no-fund', projectDir);
    if (!verifyDependencies(projectDir)) {
      log(`\n❌ Dependency verification failed for ${label} after clean reinstall.`, colors.red);
      process.exit(1);
    }
  }
}

function findCliFolder() {
  const items = fs.readdirSync(TOOLS_DIR);
  for (const item of items) {
    if (item.endsWith('-cli')) {
      const fullPath = path.join(TOOLS_DIR, item);
      if (fs.statSync(fullPath).isDirectory()) {
        return item;
      }
    }
  }
  return null;
}

function setup() {
  log('\n🚀 Starting SCRIPE CLI Setup...', colors.cyan);

  const cliFolderName = findCliFolder();
  if (!cliFolderName) {
    log('❌ Could not find a CLI folder ending with "-cli" in tools/', colors.red);
    process.exit(1);
  }

  const cliDir = path.join(TOOLS_DIR, cliFolderName);
  log(`\n📁 Found CLI directory: ${cliFolderName}`, colors.green);

  const codegenDir = path.join(TOOLS_DIR, 'scripe-codegen');
  if (fs.existsSync(codegenDir)) {
    installDependenciesSafely(codegenDir, '@scripe/codegen');
    log('\n🔨 Building @scripe/codegen...', colors.cyan);
    runCommand('npm run build', codegenDir);
  }

  installDependenciesSafely(cliDir, 'scripe-cli');

  log('\n🔨 Building the CLI...', colors.cyan);
  runCommand('npm run build', cliDir);

  log('\n🔗 Linking the CLI globally...', colors.cyan);
  runCommand('npm link --no-audit --no-fund', cliDir);

  log('\n🧪 Verifying CLI runtime health...', colors.cyan);
  const cliEntry = path.join(cliDir, 'dist', 'bin', 'scripe.js');
  const versionOutput = execSync(`node "${cliEntry}" --version`, { cwd: ROOT_DIR, encoding: 'utf8' }).trim();
  log(`✔ Verified scripe-cli v${versionOutput}`, colors.green);

  log('\n✅ SCRIPE CLI setup complete!', colors.green);
  log('\nYou can now use the CLI commands globally. For example, run:', colors.cyan);
  log('scripe --help\n', colors.yellow);
}

setup();
