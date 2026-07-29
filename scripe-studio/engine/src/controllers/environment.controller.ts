// ─── Environment Controller ───────────────────────────────────────
// Environment config read/write/delete, .env generation, secrets, validation.

import type { Request, Response } from "express";
import type { IController, ControllerContext } from "../interfaces/index.js";
import { executeCommand } from "../services/cli-executor.js";
import { resolve } from "path";
import { readFileSync, writeFileSync, existsSync } from "fs";
import { validateEnvKey } from "../utils/sanitize.js";

export class EnvironmentController implements IController {
  readonly name = "Environment";

  register({ router, io, scripeRoot }: ControllerContext): void {

    // Pattern-based secret detection
    const SENSITIVE_KEYS = /(secret|password|passwd|pwd|pass\b|connectionstring|apikey|accesskey|secretkey|token|credential|certificate|encryption|signing|authtoken|webhooksecret|sid\b)/i;

    function parseEnv(filePath: string): Array<{ key: string; value: string; masked: boolean }> {
      if (!existsSync(filePath)) return [];
      const content = readFileSync(filePath, "utf-8");
      return content.split("\n")
        .filter((line: string) => line.trim() && !line.startsWith("#"))
        .map((line: string) => {
          const eqIndex = line.indexOf("=");
          if (eqIndex === -1) return null;
          const key = line.slice(0, eqIndex).trim();
          const rawValue = line.slice(eqIndex + 1).trim();
          return { key, value: rawValue, masked: SENSITIVE_KEYS.test(key) };
        })
        .filter((e): e is { key: string; value: string; masked: boolean } => e !== null);
    }

    function flattenJson(obj: any, prefix = ""): Array<{ key: string; value: string; masked: boolean }> {
      const entries: Array<{ key: string; value: string; masked: boolean }> = [];
      for (const [k, v] of Object.entries(obj)) {
        const fullKey = prefix ? `${prefix}.${k}` : k;
        if (v !== null && typeof v === "object" && !Array.isArray(v)) {
          entries.push(...flattenJson(v, fullKey));
        } else if (Array.isArray(v)) {
          for (let i = 0; i < v.length; i++) {
            const item = v[i];
            const itemKey = `${fullKey}[${i}]`;
            if (item !== null && typeof item === "object") {
              entries.push(...flattenJson(item, itemKey));
            } else {
              entries.push({ key: itemKey, value: String(item ?? ""), masked: SENSITIVE_KEYS.test(fullKey) });
            }
          }
        } else {
          entries.push({ key: fullKey, value: String(v ?? ""), masked: SENSITIVE_KEYS.test(fullKey) });
        }
      }
      return entries;
    }

    function safeParseJson(filePath: string): any | null {
      try {
        const raw = readFileSync(filePath, "utf-8").replace(/^\uFEFF/, "");
        const cleanJson = raw.replace(/("(?:[^"\\]|\\.)*")|\/\*[\s\S]*?\*\/|\/\/.*/g, (m, g1) => g1 ?? "");
        return JSON.parse(cleanJson);
      } catch {
        return null;
      }
    }

    const hostDir = resolve(scripeRoot, "SCRIPE-Backend", "src", "Host", "API");
    const frontendDir = resolve(scripeRoot, "SCRIPE-Frontend");

    const fileMap: Record<string, string> = {
      frontend_env: resolve(frontendDir, ".env"),
      frontend_env_local: resolve(frontendDir, ".env.local"),
      frontend_env_dev: resolve(frontendDir, ".env.development"),
      frontend_env_prod: resolve(frontendDir, ".env.production"),
      frontend_env_example: resolve(frontendDir, ".env.example"),
      backend_env: resolve(hostDir, ".env"),
      backend_env_local: resolve(hostDir, ".env.local"),
      backend_env_dev: resolve(hostDir, ".env.development"),
      backend_env_prod: resolve(hostDir, ".env.production"),
      backend_env_example: resolve(hostDir, ".env.example"),
    };

    // Read all environment configs
    router.get("/config/env", (_req: Request, res: Response) => {
      try {
        const result: Record<string, any> = {};
        for (const [label, path] of Object.entries(fileMap)) {
          if (existsSync(path)) result[label] = { path, entries: parseEnv(path) };
        }
        
        const appsettingsConfigs = [
          { key: "backend_appsettings", file: "appsettings.json" },
          { key: "backend_appsettings_dev", file: "appsettings.Development.json" },
          { key: "backend_appsettings_prod", file: "appsettings.Production.json" },
          { key: "backend_appsettings_local", file: "appsettings.local.json" },
          { key: "backend_appsettings_example", file: "appsettings.example.json" },
          { key: "backend_appsettings_oracle_example", file: "appsettings.Oracle.example.json" },
          { key: "backend_appsettings_postgresql_example", file: "appsettings.PostgreSQL.example.json" }
        ];

        for (const config of appsettingsConfigs) {
          const path = resolve(hostDir, config.file);
          if (existsSync(path)) {
            const json = safeParseJson(path);
            if (json) {
              result[config.key] = { path, entries: flattenJson(json) };
            }
          }
        }
        res.json(result);
      } catch (err: any) { res.status(500).json({ error: err.message }); }
    });

    // Write env key
    router.post("/config/env/write", (req: Request, res: Response) => {
      try {
        const { file, key, value } = req.body;
        const safeKey = validateEnvKey(String(key));
        const filePath = fileMap[file];
        if (!filePath) { res.status(400).json({ error: `Unknown file key: ${file}` }); return; }
        let content = existsSync(filePath) ? readFileSync(filePath, "utf-8") : "";
        const lines = content.split("\n");
        const safeValue = String(value).replace(/[\n\r]/g, "");
        const idx = lines.findIndex((l: string) => l.startsWith(`${safeKey}=`));
        if (idx >= 0) { lines[idx] = `${safeKey}=${safeValue}`; } else { lines.push(`${safeKey}=${safeValue}`); }
        writeFileSync(filePath, lines.join("\n"), "utf-8");
        res.json({ success: true });
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });

    // Delete env key
    router.post("/config/env/delete", (req: Request, res: Response) => {
      try {
        const { file, key } = req.body;
        const safeKey = validateEnvKey(String(key));
        const filePath = fileMap[file];
        if (!filePath || !existsSync(filePath)) { res.status(404).json({ error: "File not found" }); return; }
        const content = readFileSync(filePath, "utf-8");
        const filtered = content.split("\n").filter((l: string) => !l.startsWith(`${safeKey}=`)).join("\n");
        writeFileSync(filePath, filtered, "utf-8");
        res.json({ success: true });
      } catch (err: any) { res.status(400).json({ error: err.message }); }
    });

    // Generate .env from appsettings — supports multi-environment via body.environment and stack selection
    // body.environment: "default" | "production" | "development" | "example" | "local" | "all"
    // body.stack: "backend" | "frontend" | "fullstack" (default)
    const envMappings: Array<{ env: string; source: string; output: string }> = [
      { env: "default",     source: "appsettings.json",              output: ".env" },
      { env: "development", source: "appsettings.Development.json",  output: ".env.development" },
      { env: "production",  source: "appsettings.Production.json",   output: ".env.production" },
      { env: "example",     source: "appsettings.example.json",      output: ".env.example" },
      { env: "local",       source: "appsettings.local.json",        output: ".env.local" },
    ];

    router.post("/config/env/generate", (req: Request, res: Response) => {
      try {
        const environment = req.body?.environment || "default";
        const essential = req.body?.essential || false;
        const stack = req.body?.stack || "fullstack";
        const results: Array<{ env: string; output: string; keyCount: number }> = [];

        const mappingsToProcess = environment === "all"
          ? envMappings
          : envMappings.filter(m => m.env === environment);

        if (mappingsToProcess.length === 0) {
          res.status(400).json({ error: `Unknown environment: ${environment}. Valid: default, production, development, example, local, all` });
          return;
        }

        const isBackend = stack === "backend" || stack === "fullstack";
        const isFrontend = stack === "frontend" || stack === "fullstack";

        for (const mapping of mappingsToProcess) {
          const sourcePath = resolve(hostDir, mapping.source);
          if (!existsSync(sourcePath)) {
            if (environment !== "all") {
              res.status(404).json({ error: `${mapping.source} not found` });
              return;
            }
            continue;
          }

          const rawContent = readFileSync(sourcePath, "utf-8").replace(/^\uFEFF/, "");
          const cleanJson = rawContent.replace(/("(?:[^"\\]|\\.)*")|\/\*[\s\S]*?\*\/|\/\/.*/g, (m, g1) => g1 ?? "");
          const json = JSON.parse(cleanJson);

          function flatten(obj: any, prefix = ""): string[] {
            const lines: string[] = [];
            for (const [k, v] of Object.entries(obj)) {
              const fullKey = prefix ? `${prefix}__${k}` : k;
              if (v !== null && typeof v === "object" && !Array.isArray(v)) {
                lines.push(...flatten(v, fullKey));
              } else if (Array.isArray(v)) {
                for (let i = 0; i < v.length; i++) {
                  const item = v[i];
                  if (item !== null && typeof item === "object") lines.push(...flatten(item, `${fullKey}__${i}`));
                  else lines.push(`${fullKey}__${i}=${item ?? ""}`);
                }
              } else { lines.push(`${fullKey}=${v ?? ""}`); }
            }
            return lines;
          }

          let envLines = flatten(json);

          if (essential) {
            const essentialKeywords = [
              "ConnectionString", "Provider", "Secret", "Key", "User", "Pass",
              "AllowedOrigins", "PlatformDomain", "CnameTarget", "FrontendBaseUrl",
              "RpId", "RpName", "Origin", "Mode", "Host", "Port", "FromEmail",
              "FromName", "EnableSsl", "Enabled", "SecretKey", "PublishableKey",
              "WebhookSecret", "ClientId", "ClientSecret", "ApiKey", "HmacSecret",
              "AccountSid", "AuthToken", "FromNumber"
            ];
            envLines = envLines.filter(line => {
              const lineKey = line.split("=")[0];
              return essentialKeywords.some(kw => lineKey.includes(kw));
            });
          }

          // Generate Backend
          if (isBackend) {
            const envOutPath = resolve(hostDir, mapping.output);
            const envContent = [
              `# ═══════════════════════════════════════════════════════════════`,
              `# Auto-generated from ${mapping.source}`,
              `# Generated by: SCRIPE Studio`,
              `# Timestamp: ${new Date().toISOString()}`,
              `# ═══════════════════════════════════════════════════════════════`,
              "", ...envLines
            ].join("\n");
            writeFileSync(envOutPath, envContent, "utf-8");
            results.push({ env: `${mapping.env} (Backend)`, output: envOutPath, keyCount: envLines.length });
          }

          // Generate Frontend
          if (isFrontend) {
            const services = json.ServiceDiscovery?.Services;
            if (services) {
              const frontendOutPath = resolve(frontendDir, mapping.output);
              const frontendLines = [
                `# ═══════════════════════════════════════════════════════════════`,
                `# Auto-generated from ${mapping.source}`,
                `# Generated by: SCRIPE Studio`,
                `# Timestamp: ${new Date().toISOString()}`,
                `# ═══════════════════════════════════════════════════════════════`,
                "",
              ];

              const frontMappings = [
                { key: "NEXT_PUBLIC_API_URL",              service: "Identity" },
                { key: "NEXT_PUBLIC_ENTITLEMENTS_API_URL",  service: "Entitlements" },
                { key: "NEXT_PUBLIC_COMPLIANCE_API_URL",    service: "Compliance" },
                { key: "NEXT_PUBLIC_PLUGINS_API_URL",       service: "Plugins" },
                { key: "NEXT_PUBLIC_MARKETPLACE_API_URL",    service: "Marketplace" },
              ];

              let frontCount = 0;
              for (const map of frontMappings) {
                let val = services[map.service];
                if (val) {
                  if (!val.endsWith("/api")) {
                    val = val.endsWith("/") ? `${val}api` : `${val}/api`;
                  }
                  frontendLines.push(`${map.key}=${val}`);
                  frontCount++;
                }
              }

              if (frontCount > 0) {
                writeFileSync(frontendOutPath, frontendLines.join("\n"), "utf-8");
                results.push({ env: `${mapping.env} (Frontend)`, output: frontendOutPath, keyCount: frontCount });
              }
            }
          }
        }

        res.json({
          success: true,
          generated: results,
          path: results[0]?.output,
          keyCount: results.reduce((sum, r) => sum + r.keyCount, 0),
        });
      } catch (err: any) { res.status(500).json({ error: err.message }); }
    });

    // Validate / Init / Secrets
    router.post("/config/env/validate", (_req: Request, res: Response) => {
      const id = executeCommand("scripe", ["env", "validate"], io, { cwd: scripeRoot });
      res.json({ id });
    });
    router.post("/config/env/init", (req: Request, res: Response) => {
      const args = ["env", "init"];
      if (req.body.force) args.push("--force");
      const id = executeCommand("scripe", args, io, { cwd: scripeRoot });
      res.json({ id });
    });
    router.post("/config/secrets/generate", (req: Request, res: Response) => {
      const args = ["secrets", "generate"];
      if (req.body.apply) args.push("--apply");
      if (req.body.env) args.push("--env");
      const id = executeCommand("scripe", args, io, { cwd: scripeRoot });
      res.json({ id });
    });
  }
}
