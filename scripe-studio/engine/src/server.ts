// ─── SCRIPE Studio Engine — Server Entry Point ───────────────────
// Express HTTP + Socket.io WebSocket server
// Serves as the brain of SCRIPE Studio

import express from "express";
import { createServer } from "http";
import { Server as SocketServer } from "socket.io";
import cors from "cors";
import { resolve, join } from "path";
import { writeFileSync, mkdirSync, existsSync } from "fs";
import { randomBytes } from "crypto";
import chalk from "chalk";
import { createRoutes } from "./controllers/index.js";
import { initializeContainer } from "./container.js";
import { executeCommand, getRunningCommands } from "./services/cli-executor.js";
import { logger, requestLogger, errorHandler } from "./middleware/index.js";
import { sanitizeArgs } from "./utils/sanitize.js";
import type { ClientToServerEvents, ServerToClientEvents } from "./types/index.js";

const ENGINE_PORT = parseInt(process.env.STUDIO_ENGINE_PORT ?? "4201");
const UI_PORT = parseInt(process.env.STUDIO_UI_PORT ?? "4200");

// Resolve SCRIPE root (go up from tools/scripe-studio/engine/)
const SCRIPE_ROOT = process.env.SCRIPE_ROOT ?? resolve(process.cwd(), "..", "..", "..");

// ─── Authentication Token ─────────────────────────────────────────
// Generate a session token on startup. UI reads it from .studio/token
const STUDIO_DIR = join(process.cwd(), ".studio");
if (!existsSync(STUDIO_DIR)) mkdirSync(STUDIO_DIR, { recursive: true });

const ENGINE_TOKEN = process.env.STUDIO_ENGINE_TOKEN ?? randomBytes(32).toString("hex");
writeFileSync(join(STUDIO_DIR, "token"), ENGINE_TOKEN, "utf-8");

// ─── CORS Origins ─────────────────────────────────────────────────
const ALLOWED_ORIGINS = [
  `http://localhost:${UI_PORT}`,
  `http://127.0.0.1:${UI_PORT}`,
  // Common dev ports — ensure the UI connects regardless of port setting
  "http://localhost:3000",
  "http://localhost:3100",
  "http://localhost:4200",
  "http://127.0.0.1:3000",
  "http://127.0.0.1:3100",
  "http://127.0.0.1:4200",
];

// ─── Express App ──────────────────────────────────────────────────
const app: ReturnType<typeof express> = express();
app.use(cors({ origin: ALLOWED_ORIGINS, credentials: true }));
app.use(express.json({ limit: "1mb" }));

// ─── Request Logging ──────────────────────────────────────────────
app.use("/api", requestLogger);

// ─── Rate Limiting (basic per-IP) ─────────────────────────────────
const rateLimitMap = new Map<string, { count: number; resetAt: number }>();
const RATE_LIMIT_WINDOW_MS = 60_000; // 1 minute
const RATE_LIMIT_MAX = 200; // 200 requests per minute

// Periodic cleanup of stale rate limit entries (every 5 minutes)
setInterval(() => {
  const now = Date.now();
  for (const [ip, entry] of rateLimitMap) {
    if (now > entry.resetAt) rateLimitMap.delete(ip);
  }
}, 300_000);

app.use((req, res, next) => {
  const ip = req.ip ?? "unknown";
  const now = Date.now();
  const entry = rateLimitMap.get(ip);

  if (!entry || now > entry.resetAt) {
    rateLimitMap.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return next();
  }

  entry.count++;
  if (entry.count > RATE_LIMIT_MAX) {
    res.status(429).json({ error: "Too many requests. Try again later." });
    return;
  }
  next();
});

// ─── Auth Middleware ───────────────────────────────────────────────
// Health and token endpoints are public. Everything else requires token.
app.use("/api", (req, res, next) => {
  // Allow health endpoint and CLI ingest/reconcile without auth (localhost-only internal endpoints)
  if (req.path === "/health" || req.path === "/docs/ingest" || req.path === "/docs/reconcile") return next();

  const authHeader = req.headers.authorization;
  const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : null;

  if (token !== ENGINE_TOKEN) {
    res.status(401).json({ error: "Unauthorized — invalid or missing engine token" });
    return;
  }
  next();
});

// ─── HTTP Server + Socket.io ──────────────────────────────────────
const server = createServer(app);
const io = new SocketServer<ClientToServerEvents, ServerToClientEvents>(server, {
  cors: {
    origin: ALLOWED_ORIGINS,
    methods: ["GET", "POST"],
    credentials: true,
  },
});

// ─── WebSocket Authentication ─────────────────────────────────────
io.use((socket, next) => {
  const token = socket.handshake.auth?.token;
  if (token === ENGINE_TOKEN) {
    next();
  } else {
    next(new Error("Unauthorized — invalid engine token"));
  }
});

// ─── Initialize DI Container ─────────────────────────────────────
const container = initializeContainer({
  scripeRoot: SCRIPE_ROOT,
  io,
  engineToken: ENGINE_TOKEN,
});

// ─── Mount API Routes (Controller-based architecture) ─────────
app.use("/api", createRoutes(io, SCRIPE_ROOT));

// ─── Global Error Handler (must be AFTER routes) ──────────────────
app.use("/api", errorHandler);

// ─── WebSocket Handlers ───────────────────────────────────────────
io.on("connection", (socket) => {
  logger.info("WebSocket", `Client connected: ${socket.id}`);

  // Handle command execution via WebSocket (whitelist + shell-metacharacter validation)
  socket.on("command:execute", (data, callback) => {
    // Same generic passthrough shape as POST /api/commands/execute, spawned
    // through the same shell:true-on-Windows executeCommand() -- needs the
    // same sanitizeArgs() pass the REST endpoint applies, not just the
    // narrower SecurityPolicyService pattern check.
    let args: string[];
    try {
      args = sanitizeArgs(Array.isArray(data.args) ? data.args.map(String) : [], "argument");
    } catch (err: any) {
      callback({ error: err.message });
      return;
    }
    const check = container.securityPolicy.checkCommand(data.command, args);
    if (!check.allowed) {
      callback({ error: check.reason ?? "Command not allowed" });
      return;
    }
    const id = executeCommand(data.command, args, io, { cwd: SCRIPE_ROOT });
    callback({ id });
  });

  socket.on("disconnect", (reason) => {
    logger.debug("WebSocket", `Client disconnected: ${socket.id} (${reason})`);
  });
});

// ─── Start Server ─────────────────────────────────────────────────
server.listen(ENGINE_PORT, () => {
  console.log("");
  console.log(chalk.bold.cyan("  ╔══════════════════════════════════════════╗"));
  console.log(chalk.bold.cyan("  ║        SCRIPE Studio Engine v4.0        ║"));
  console.log(chalk.bold.cyan("  ╚══════════════════════════════════════════╝"));
  console.log("");
  console.log(chalk.white("  🚀 Engine:     ") + chalk.green(`http://localhost:${ENGINE_PORT}`));
  console.log(chalk.white("  📡 WebSocket:  ") + chalk.green(`ws://localhost:${ENGINE_PORT}`));
  console.log(chalk.white("  📁 SCRIPE Root:") + chalk.yellow(` ${SCRIPE_ROOT}`));
  console.log(chalk.white("  🗄️  Database:   ") + chalk.yellow(`.studio/studio.db`));
  console.log(chalk.white("  🔐 Auth Token: ") + chalk.gray(`.studio/token`));
  console.log("");
  logger.info("Server", "Waiting for Studio UI connection...");
  console.log("");
});

// ─── Graceful Shutdown (L2 — kill running commands) ───────────────
async function shutdown() {
  logger.warn("Server", "Shutting down Studio Engine...");

  // Kill all running child processes
  const running = getRunningCommands();
  if (running.size > 0) {
    logger.warn("Server", `Killing ${running.size} running command(s)...`);
    const treeKill = (await import("tree-kill")).default;
    for (const [, cmd] of running) {
      if (cmd.process.pid) {
        treeKill(cmd.process.pid, "SIGTERM", () => {});
      }
    }
  }

  io.close();
  server.close();
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

export { app, server, io, ENGINE_TOKEN };
