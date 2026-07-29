// ─── SCRIPE Studio Engine — Controller Interface ──────────────────
// Defines the contract that all domain controllers must implement.
// Each controller registers its routes on a given Express Router.

import type { Router } from "express";
import type { Server as SocketServer } from "socket.io";
import type { ClientToServerEvents, ServerToClientEvents } from "../types/index.js";

export type StudioIO = SocketServer<ClientToServerEvents, ServerToClientEvents>;

/**
 * Context injected into every controller during registration.
 * Provides access to shared infrastructure without tight coupling.
 */
export interface ControllerContext {
  /** Express router instance (mounted at /api) */
  router: Router;
  /** Socket.io server for real-time events */
  io: StudioIO;
  /** Absolute path to SCRIPE monorepo root */
  scripeRoot: string;
  /** Absolute path to SCRIPE-Backend directory */
  backendRoot: string;
}

/**
 * All domain controllers implement this interface.
 * The `register` method is called once during server startup.
 */
export interface IController {
  /** Human-readable name for logging (e.g. "Health", "Modules") */
  readonly name: string;
  /** Register all routes onto the shared router */
  register(ctx: ControllerContext): void;
}
