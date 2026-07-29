// ─── SCRIPE Studio Engine — CLI Executor ──────────────────────────
// Spawns scripe CLI commands, streams output via WebSocket, records history

import { spawn, type ChildProcess } from "child_process";
import { randomUUID } from "crypto";
import { insertCommand, completeCommand, insertActivity } from "./database.js";
import type { Server as SocketServer } from "socket.io";
import type { ServerToClientEvents, ClientToServerEvents } from "../types/index.js";

interface RunningCommand {
  id: string;
  dbId: number;
  process: ChildProcess;
  command: string;
  args: string[];
  startedAt: number;
  output: string[];
}

const runningCommands = new Map<string, RunningCommand>();

export function getRunningCommands(): Map<string, RunningCommand> {
  return runningCommands;
}

/**
 * Execute a CLI command and stream output via WebSocket.
 * Returns a unique command ID for tracking.
 */
export function executeCommand(
  command: string,
  args: string[] = [],
  io: SocketServer<ClientToServerEvents, ServerToClientEvents>,
  options?: {
    cwd?: string;
    module?: string;
  }
): string {
  const id = randomUUID();
  const fullCommand = `${command} ${args.join(" ")}`.trim();
  const startedAt = Date.now();

  // Record in database
  const dbId = insertCommand({
    command: fullCommand,
    args,
    status: "running",
    startedAt: new Date().toISOString(),
    module: options?.module,
  });

  // Determine the proper command to spawn
  // On Windows, commands need to go through cmd /c or powershell
  const isWindows = process.platform === "win32";
  const shell = isWindows ? true : false;

  const child = spawn(command, args, {
    cwd: options?.cwd ?? process.cwd(),
    shell,
    env: { ...process.env, FORCE_COLOR: "0" }, // Disable colors for clean output
  });

  const MAX_OUTPUT_LINES = 5000; // Prevent unbounded memory growth
  const outputLines: string[] = [];

  const running: RunningCommand = {
    id,
    dbId,
    process: child,
    command: fullCommand,
    args,
    startedAt,
    output: outputLines,
  };

  runningCommands.set(id, running);

  // Stream stdout (with buffer cap)
  child.stdout?.on("data", (data: Buffer) => {
    const lines = data.toString().split("\n").filter(Boolean);
    lines.forEach((line) => {
      outputLines.push(line);
      if (outputLines.length > MAX_OUTPUT_LINES) {
        outputLines.splice(0, outputLines.length - MAX_OUTPUT_LINES);
      }
      io.emit("command:output", { id, line });
    });
  });

  // Stream stderr (with buffer cap)
  child.stderr?.on("data", (data: Buffer) => {
    const lines = data.toString().split("\n").filter(Boolean);
    lines.forEach((line) => {
      outputLines.push(`[stderr] ${line}`);
      if (outputLines.length > MAX_OUTPUT_LINES) {
        outputLines.splice(0, outputLines.length - MAX_OUTPUT_LINES);
      }
      io.emit("command:output", { id, line: `[stderr] ${line}` });
    });
  });

  // Handle completion
  child.on("close", (exitCode) => {
    const duration = Date.now() - startedAt;
    const status = exitCode === 0 ? "success" : "failed";

    // Keep last 200 lines of output
    const outputText = outputLines.slice(-200).join("\n");

    completeCommand(dbId, status, exitCode ?? 1, duration, outputText);

    // Record activity
    insertActivity({
      type: "general",
      title: fullCommand,
      detail: `Completed in ${(duration / 1000).toFixed(1)}s with exit code ${exitCode}`,
      status: status === "success" ? "success" : "failed",
    });

    io.emit("command:output", { id, line: "", done: true, exitCode: exitCode ?? 1 });
    // Broadcast activity update for real-time monitoring
    io.emit("activity:new", {
      type: "general",
      title: fullCommand,
      detail: `Completed in ${(duration / 1000).toFixed(1)}s with exit code ${exitCode}`,
      status: status === "success" ? "success" : "failed",
    });
    runningCommands.delete(id);
  });

  // Handle errors
  child.on("error", (err) => {
    const duration = Date.now() - startedAt;
    completeCommand(dbId, "failed", 1, duration, err.message);

    insertActivity({
      type: "general",
      title: fullCommand,
      detail: `Error: ${err.message}`,
      status: "failed",
    });

    io.emit("command:output", { id, line: `[error] ${err.message}`, done: true, exitCode: 1 });
    io.emit("activity:new", {
      type: "general",
      title: fullCommand,
      detail: `Error: ${err.message}`,
      status: "failed",
    });
    runningCommands.delete(id);
  });

  // Record activity start
  insertActivity({
    type: "general",
    title: `Started: ${fullCommand}`,
    status: "info",
  });

  return id;
}

/**
 * Kill a running command by ID
 */
export async function killCommand(id: string): Promise<boolean> {
  const cmd = runningCommands.get(id);
  if (!cmd) return false;

  const treeKill = (await import("tree-kill")).default;
  return new Promise((resolve) => {
    if (cmd.process.pid) {
      treeKill(cmd.process.pid, "SIGTERM", (err) => {
        resolve(!err);
      });
    } else {
      resolve(false);
    }
  });
}
