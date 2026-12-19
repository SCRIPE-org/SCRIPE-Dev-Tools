# `@scripe/studio-engine` (`SCRIPE-Dev-Tools/scripe-studio/engine`)

> **v5.1.0** — Express 5 + Socket.io + SQLite backend server powering SCRIPE Studio (`http://127.0.0.1:4201`).

---

## Architecture

The Studio Engine uses a modular, controller-based Dependency Injection architecture instead of a monolithic route file:

```text
engine/src/
├── server.ts                  # Express 5 app, Socket.io server, token gen, CORS, rate limit (200 req/min)
├── container.ts               # EngineContainer singleton (scripeRoot, io, securityPolicy, database, token)
├── security.ts                # Bearer token middleware (only /api/health is public) + ENGINE_HOST=127.0.0.1
├── interfaces/
│   ├── controller.interface.ts # IController & ControllerContext contract
│   └── security-policy.interface.ts
├── controllers/               # 17 domain controllers exposing 182 REST endpoints under /api/*
│   ├── index.ts               # createRoutes(io, scripeRoot) — instantiates and mounts all 17 controllers
│   ├── actions.controller.ts  # 39 routes (build, dev, start, seed, check, lint, format, docker, devops)
│   ├── astraflow.controller.ts# 13 routes (status, commands, run, preview, doctor, baselines, compare, export, install/update/uninstall)
│   ├── catalog.controller.ts  #  3 routes (discover, diff, sync)
│   ├── codegen.controller.ts  #  5 routes (blueprint preview, apply, blueprints, entities)
│   ├── commands.controller.ts #  6 routes (execute, kill, running, history, output, activity)
│   ├── config.controller.ts   #  6 routes (config, show, health-score/history, health-score/current, preferences)
│   ├── database.controller.ts # 13 routes (migrations, backup, reset, compare, snapshot, history, export/import)
│   ├── diagnostics.controller.ts # 13 routes (info, list, graph, stats, diff, inspect, unused, complexity, coverage, arch-check)
│   ├── docs.controller.ts     # 20 routes (tree, file, stats, search, coverage, stale, health, reconcile, ingest, docs-* actions)
│   ├── enterprise.controller.ts # 8 routes (tenants, cache, webhooks, features, crypto/status)
│   ├── environment.controller.ts # 7 routes (.env read/write/delete/generate/validate/init, secrets/generate)
│   ├── generators.controller.ts # 21 routes (/catalog, /preview, /run + 18 legacy generator routes)
│   ├── health.controller.ts   #  1 route (/api/health)
│   ├── locale.controller.ts   #  6 routes (validate-locales, add, sync, stats, fix-undefined, export)
│   ├── modules.controller.ts  # 13 routes (modules CRUD, frontend-mapping, permissions, features, endpoints, bg-service)
│   ├── packages.controller.ts #  4 routes (add, remove, outdated, deps)
│   └── security.controller.ts #  4 routes (license-check, secret-scan, cors-check, permissions-audit)
├── services/
│   ├── cli-executor.ts        # child_process spawner with Socket.io streaming + SQLite persistence
│   ├── security-policy.service.ts # Command whitelist (scripe, dotnet, pnpm, npm, npx, node, docker, git) & arg guard
│   ├── arch-auditor.ts        # Delegates to `scripe arch-check --json` (99-rule parity) + .scripe/arch-history.json
│   ├── gen-preview.ts         # @scripe/codegen & `scripe gen-preview` live file preview adapter
│   ├── database.ts            # better-sqlite3 v12 WAL-mode store (.studio/studio.db)
│   ├── solution-scanner.ts    # .slnx / .csproj / .ts filesystem scanner
│   └── config-scanner.ts      # appsettings.json (comment-safe) + .env parser with secret masking
├── middleware/
│   ├── logger.ts
│   └── error-handler.ts
└── utils/
    ├── sanitize.ts            # Input validation (shell metacharacters, path traversal, URL validation)
    ├── coverage-parser.ts     # Cobertura XML / LCOV coverage summary parser
    └── port-checker.ts        # TCP port availability detection
```

---

## Adding a New Controller or Route

1. Create `src/controllers/<domain>.controller.ts` implementing `IController` from `../interfaces/index.js`:
   ```ts
   import type { Request, Response } from "express";
   import type { IController, ControllerContext } from "../interfaces/index.js";

   export class MyDomainController implements IController {
     readonly name = "MyDomain";

     register({ router, io, scripeRoot }: ControllerContext): void {
       router.get("/my-domain/status", (_req: Request, res: Response) => {
         res.json({ ok: true });
       });
     }
   }
   ```
2. Register `new MyDomainController()` inside `createRoutes()` in `src/controllers/index.ts`.
3. Sanitize all user-supplied CLI arguments via `src/utils/sanitize.ts` (`sanitizeArg`, `sanitizeArgs`, `validateTarget`, `validateUrl`) before passing them to `executeCommand()`.
4. Add typed client methods under `scripe-studio/ui/src/lib/engine/` and re-export in `scripe-studio/ui/src/lib/engine-client.ts`.

---

## Security & Runtime Storage

- **Auth Token:** Generated at startup (or read from `STUDIO_ENGINE_TOKEN`) and written to `.studio/token`; validated on all `/api/*` HTTP requests (except `GET /api/health`) and Socket.io handshakes.
- **Host Binding:** Binds to `127.0.0.1` (`ENGINE_HOST`) by default.
- **Rate Limiting:** 200 requests/minute per IP sliding window.
- **SQLite Database (`.studio/studio.db`):** Stores 5 tables (`command_history`, `activity`, `preferences`, `health_snapshots`, `docs_pages`).

---

## Scripts

```bash
pnpm --filter @scripe/studio-engine build   # Compile TypeScript (tsc)
pnpm --filter @scripe/studio-engine dev     # Hot dev server (tsx src/server.ts)
pnpm --filter @scripe/studio-engine test    # Run security.test.ts + astraflow.controller.test.js
pnpm --filter @scripe/studio-engine start   # Run dist/server.js
```
