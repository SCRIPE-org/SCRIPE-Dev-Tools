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

function runCommand(command, cwd) {
  log(`\n> Running: ${command}`, colors.cyan);
  try {
    execSync(command, { cwd, stdio: 'inherit', env: { ...process.env, PUPPETEER_SKIP_DOWNLOAD: 'true' } });
  } catch (error) {
    log(`\n❌ Error executing: ${command}`, colors.red);
    if (process.platform === 'win32' && command.includes('npm link')) {
      log(`\nWindows Hint: If 'npm link' failed due to execution policies, run PowerShell as Administrator and run:`, colors.yellow);
      log(`Set-ExecutionPolicy RemoteSigned -Scope CurrentUser`, colors.yellow);
    }
    process.exit(1);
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
    log('\n📦 Installing @scripe/codegen dependencies...', colors.cyan);
    runCommand('npm install', codegenDir);
    log('\n🔨 Building @scripe/codegen...', colors.cyan);
    runCommand('npm run build', codegenDir);
  }

  log('\n📦 Installing dependencies...', colors.cyan);
  runCommand('npm install', cliDir);

  log('\n🔨 Building the CLI...', colors.cyan);
  runCommand('npm run build', cliDir);

  log('\n🔗 Linking the CLI globally...', colors.cyan);
  
  if (process.platform === 'win32') {
    const pkgJsonPath = path.join(cliDir, 'package.json');
    if (fs.existsSync(pkgJsonPath)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
        if (pkg.name) {
          // Attempt to clean up stale npm link on Windows
          execSync(`npm rm -g ${pkg.name}`, { cwd: cliDir, stdio: 'ignore' });
        }
      } catch (e) {
        // Ignore errors during cleanup
      }
    }
  }
  
  runCommand('npm link', cliDir);

  log('\n✅ SCRIPE CLI setup complete!', colors.green);
  log('\nYou can now use the CLI commands globally. For example, run:', colors.cyan);
  log('scripe --help\n', colors.yellow);
}

setup();
