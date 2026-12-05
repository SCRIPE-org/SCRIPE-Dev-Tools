// ─── SCRIPE Studio Engine — Controller Registry ──────────────────
// Auto-discovers and registers all domain controllers onto the Express router.
// This replaces the monolithic createRoutes() function.

import { Router } from "express";
import type { IController, ControllerContext, StudioIO } from "../interfaces/index.js";
import { resolve } from "path";

// ── Import all controllers ────────────────────────────────────────
import { HealthController } from "./health.controller.js";
import { ConfigController } from "./config.controller.js";
import { CommandsController } from "./commands.controller.js";
import { ModulesController } from "./modules.controller.js";
import { DatabaseController } from "./database.controller.js";
import { GeneratorsController } from "./generators.controller.js";
import { ActionsController } from "./actions.controller.js";
import { PackagesController } from "./packages.controller.js";
import { EnvironmentController } from "./environment.controller.js";
import { DiagnosticsController } from "./diagnostics.controller.js";
import { DocsController } from "./docs.controller.js";
import { SecurityController } from "./security.controller.js";
import { EnterpriseController } from "./enterprise.controller.js";
import { LocaleController } from "./locale.controller.js";
import { CodegenController } from "./codegen.controller.js";
import { AstraFlowController } from "./astraflow.controller.js";
import { CatalogController } from "./catalog.controller.js";

/**
 * Creates all controllers and registers their routes onto a single router.
 * Returns both the router and the security policy (needed by WebSocket handler).
 */
export function createRoutes(io: StudioIO, scripeRoot: string): Router {
  const router = Router();
  const backendRoot = resolve(scripeRoot, "SCRIPE-Backend");

  const ctx: ControllerContext = { router, io, scripeRoot, backendRoot };

  // Instantiate all controllers
  const controllers: IController[] = [
    new HealthController(),
    new ConfigController(),
    new CommandsController(),
    new ModulesController(),
    new DatabaseController(),
    new GeneratorsController(),
    new ActionsController(),
    new PackagesController(),
    new EnvironmentController(),
    new DiagnosticsController(),
    new DocsController(),
    new SecurityController(),
    new EnterpriseController(),
    new LocaleController(),
    new CodegenController(),
    new AstraFlowController(),
    new CatalogController(),
  ];

  // Register each controller's routes
  for (const controller of controllers) {
    controller.register(ctx);
  }

  return router;
}

// Re-export security policy for WebSocket handler in server.ts
export { SecurityPolicyService } from "../services/security-policy.service.js";
