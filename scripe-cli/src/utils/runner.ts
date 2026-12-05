/**
 * Shared CLI Runner Utility
 * Standardized shell command execution with spinners, colors, and error handling.
 */

import { execFileSync, execSync, spawn, type ChildProcess, type SpawnOptions } from "child_process";
import chalk from "chalk";

export interface RunOptions {
      /** Working directory */
      cwd: string;
      /** Label for output */
      label?: string;
      /** If true, pipe stdio directly */
      stdio?: "inherit" | "pipe";
      /** If true, don't throw on non-zero exit */
      ignoreError?: boolean;
      /** Environment variables to merge */
      env?: Record<string, string>;
}

/**
 * Run a shell command synchronously with labeled output
 */
export function run(cmd: string, opts: RunOptions): string {
      const label = opts.label ? chalk.bold.cyan(`[${opts.label}]`) + " " : "";
      if (opts.stdio === "inherit" && (process.env.SCRIPE_DEBUG === "1" || process.argv.includes("--verbose") || process.argv.includes("-v"))) {
            console.log(`${label}${chalk.dim("$")} ${chalk.white(cmd)}`);
      }

      try {
            const result = execSync(cmd, {
                  cwd: opts.cwd,
                  stdio: opts.stdio ?? "pipe",
                  encoding: "utf-8",
                  maxBuffer: 64 * 1024 * 1024,
                  env: { ...cleanEnv(), ...opts.env },
            });
            return typeof result === "string" ? result.trim() : "";
      } catch (err: any) {
            if (opts.ignoreError) {
                  return err.stdout?.toString()?.trim() ?? "";
            }
            if (opts.stdio !== "inherit") {
                  const stderr = err.stderr?.toString()?.trim();
                  if (stderr) console.error(chalk.red(stderr));
            }
            throw err;
      }
}

/**
 * Run a command and return success/failure without throwing
 */
export function tryRun(cmd: string, opts: RunOptions): { ok: boolean; output: string } {
      try {
            const output = run(cmd, { ...opts, stdio: "pipe" });
            return { ok: true, output };
      } catch (err: any) {
            const output = err.stdout?.toString()?.trim() ?? err.stderr?.toString()?.trim() ?? "";
            return { ok: false, output };
      }
}

/**
 * Check if a command exists in PATH
 */
export function commandExists(cmd: string): boolean {
      try {
            const check = process.platform === "win32" ? `where ${cmd}` : `which ${cmd}`;
            execSync(check, { stdio: "pipe" });
            return true;
      } catch {
            return false;
      }
}

/**
 * Get a command's version string
 */
export function getVersion(cmd: string, flag = "--version"): string | null {
      try {
            const output = execSync(`${cmd} ${flag}`, {
                  stdio: "pipe",
                  encoding: "utf-8",
                  timeout: 10000,
            }).trim();
            // Extract version number pattern
            const match = output.match(/(\d+\.\d+[\.\d]*)/);
            return match ? match[1] : output.split("\n")[0];
      } catch {
            return null;
      }
}

/**
 * Spawn a long-running process with prefixed output
 */
/**
 * Build a clean env that strips pnpm-injected npm config keys
 * (prevents "npm warn Unknown env config" noise)
 */
export function cleanEnv(): NodeJS.ProcessEnv {
      const env = { ...process.env };
      const pnpmKeys = ["npm_config_npm-globalconfig", "npm_config_recursive",
            "npm_config_verify-deps-before-run", "npm_config__jsr-registry"];
      for (const key of pnpmKeys) delete env[key];
      // Also strip any npm_config_ keys with hyphens (non-standard)
      for (const key of Object.keys(env)) {
            if (key.startsWith("npm_config_") && key.includes("-")) delete env[key];
      }
      return env;
}

/**
 * npm-ecosystem commands that resolve to a .cmd/.ps1 shim on Windows: Node
 * can only launch these through a shell (spawn without `shell` fails with
 * ENOENT/EINVAL). Real executables (dotnet, git, docker...) don't need it.
 */
const WINDOWS_SHELL_COMMANDS = new Set(["pnpm", "npm", "npx", "yarn", "scripe", "dart", "flutter"]);

export function spawnPrefixed(
      cmd: string,
      args: string[],
      opts: { cwd: string; prefix: string; color: (s: string) => string; env?: Record<string, string> }
): ChildProcess {
      // Pass `cmd`/`args` straight through instead of joining into one string.
      // Joining used to be done "to avoid DEP0190 (shell:true + args is
      // deprecated)", but that only silenced the warning -- Node still runs
      // shell:true commands unescaped either way, so callers must not pass
      // unvalidated user input in `args` when `cmd` needs a shell. Since most
      // commands here (dotnet, git, docker) are real executables, only
      // opt into `shell` for the ones that actually require it.
      const needsShell = process.platform === "win32" && WINDOWS_SHELL_COMMANDS.has(cmd);
      const spawnCmd = needsShell && args.length > 0 ? `${cmd} ${args.join(" ")}` : cmd;
      const spawnArgs = needsShell && args.length > 0 ? [] : args;
      const child = spawn(spawnCmd, spawnArgs, {
            cwd: opts.cwd,
            stdio: ["ignore", "pipe", "pipe"],
            shell: needsShell,
            env: { ...cleanEnv(), ...opts.env },
      });

      const prefix = opts.color(`[${opts.prefix}]`);

      child.stdout?.on("data", (data: Buffer) => {
            const lines = data.toString().split("\n").filter(Boolean);
            for (const line of lines) {
                  console.log(`${prefix} ${line}`);
            }
      });

      child.stderr?.on("data", (data: Buffer) => {
            const lines = data.toString().split("\n").filter(Boolean);
            for (const line of lines) {
                  console.error(`${prefix} ${chalk.red(line)}`);
            }
      });

      return child;
}

/**
 * Check TCP port connectivity (e.g., Redis, RabbitMQ)
 */
export async function checkPort(host: string, port: number, timeoutMs = 3000): Promise<boolean> {
      const { createConnection } = await import("net");
      return new Promise((resolve) => {
            const socket = createConnection({ host, port });
            socket.setTimeout(timeoutMs);
            socket.on("connect", () => { socket.destroy(); resolve(true); });
            socket.on("timeout", () => { socket.destroy(); resolve(false); });
            socket.on("error", () => { socket.destroy(); resolve(false); });
      });
}

/**
 * Validate port string as a numeric TCP port (1-65535)
 */
export function validatePortNumber(portStr: string, flagName = "--port"): string {
      if (!/^\d{1,5}$/.test(portStr) || Number(portStr) < 1 || Number(portStr) > 65535) {
            console.error(chalk.red(` Invalid ${flagName} "${portStr}": must be a valid port number (1-65535).`));
            process.exit(1);
      }
      return portStr;
}

/**
 * Execute a native executable synchronously with an explicit argument array
 * and `shell: false`, preventing shell metacharacter interpolation.
 */
export function runFile(cmd: string, args: string[], opts: RunOptions): string {
      const label = opts.label ? chalk.bold.cyan(`[${opts.label}]`) + " " : "";
      if (opts.stdio === "inherit" && (process.env.SCRIPE_DEBUG === "1" || process.argv.includes("--verbose"))) {
            console.log(`${label}${chalk.dim("$")} ${chalk.white([cmd, ...args].join(" "))}`);
      }

      try {
            const result = execFileSync(cmd, args, {
                  cwd: opts.cwd,
                  stdio: opts.stdio ?? "pipe",
                  encoding: "utf-8",
                  maxBuffer: 64 * 1024 * 1024,
                  shell: false,
                  env: { ...cleanEnv(), ...opts.env },
            });
            return typeof result === "string" ? result.trim() : "";
      } catch (err: any) {
            if (opts.ignoreError) {
                  return err.stdout?.toString()?.trim() ?? "";
            }
            if (opts.stdio !== "inherit") {
                  const stderr = err.stderr?.toString()?.trim();
                  if (stderr) console.error(chalk.red(stderr));
            }
            throw err;
      }
}

/**
 * Execute a native executable synchronously with `shell: false` and return
 * `{ ok, output }` without throwing.
 */
export function tryRunFile(cmd: string, args: string[], opts: RunOptions): { ok: boolean; output: string } {
      try {
            const output = runFile(cmd, args, { ...opts, stdio: "pipe" });
            return { ok: true, output };
      } catch (err: any) {
            const output = err.stdout?.toString()?.trim() ?? err.stderr?.toString()?.trim() ?? "";
            return { ok: false, output };
      }
}
