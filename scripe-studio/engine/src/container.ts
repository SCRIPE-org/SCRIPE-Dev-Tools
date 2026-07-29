// ─── DI Container ────────────────────────────────────────────────
// Manual dependency injection container for the Studio Engine.
// All services are constructed once and shared via this singleton.

import type { Server as SocketServer } from "socket.io";
import { SecurityPolicyService } from "./services/security-policy.service.js";
import { getDatabase } from "./services/database.js";
import type { ClientToServerEvents, ServerToClientEvents } from "./types/index.js";

export interface EngineContainer {
  /** Root path of the SCRIPE monorepo */
  readonly scripeRoot: string;
  /** Socket.IO server for real-time communication */
  readonly io: SocketServer<ClientToServerEvents, ServerToClientEvents>;
  /** Security policy for command whitelisting */
  readonly securityPolicy: SecurityPolicyService;
  /** SQLite database (Better-SQLite3) */
  readonly database: ReturnType<typeof getDatabase>;
  /** Engine authentication token */
  readonly engineToken: string;
}

let _container: EngineContainer | null = null;

/**
 * Initialize the DI container. Must be called once during server startup.
 */
export function initializeContainer(deps: {
  scripeRoot: string;
  io: SocketServer<ClientToServerEvents, ServerToClientEvents>;
  engineToken: string;
}): EngineContainer {
  if (_container) {
    throw new Error("Container already initialized — initializeContainer() called twice");
  }

  _container = {
    scripeRoot: deps.scripeRoot,
    io: deps.io,
    securityPolicy: new SecurityPolicyService(),
    database: getDatabase(),
    engineToken: deps.engineToken,
  };

  return _container;
}

/**
 * Get the DI container. Throws if not yet initialized.
 */
export function getContainer(): EngineContainer {
  if (!_container) {
    throw new Error("Container not initialized — call initializeContainer() first");
  }
  return _container;
}
