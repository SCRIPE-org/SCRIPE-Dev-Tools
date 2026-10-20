/**
 * sync-api Command
 *
 * Fetches a Swagger/OpenAPI JSON document and generates frontend code:
 * - TypeScript interfaces for all schemas
 * - Zod validation schemas
 * - Repository method stubs grouped by tag
 *
 * Usage:
 *   scripe sync-api https://localhost:5035/swagger/v1/swagger.json -m Products
 *   scripe sync-api ./swagger.json -m Products --dry-run
 */

import { readFileSync, existsSync, writeFileSync, mkdirSync, readdirSync, unlinkSync } from "fs";
import { createHash } from "crypto";
import { join, dirname } from "path";
import { loadConfig } from "../config/scripe-config.js";
import { parseSwaggerJson, type ParsedSchema, type ParsedEndpoint } from "../parsers/swagger-parser.js";
import { log } from "../utils/logger.js";
import { toPascalCase, toKebabCase } from "../utils/naming.js";
import { normalizeEndings } from "../utils/file-ops.js";
import { resolveFrontendModulePath } from "../utils/scanner.js";

interface SyncApiOptions {
      module: string;
      dryRun?: boolean;
      /** Drift gate: write nothing, exit 1 when generated files differ from the spec */
      check?: boolean;
      /** Only these OpenAPI tags (comma separated) */
      tag?: string;
      /** Delete generated *-api.ts clients whose tag disappeared from the spec */
      prune?: boolean;
      /** Machine-readable report on stdout */
      json?: boolean;
}

/** Deterministic header value: same spec => byte-identical output (no timestamps). */
let specHash = "";

type FileStatus = "new" | "changed" | "unchanged";
interface PlannedFile { path: string; content: string; status: FileStatus }

export async function syncApiCommand(
      url: string,
      options: Record<string, unknown>
): Promise<void> {
      const opts = options as unknown as SyncApiOptions;
      const moduleName = toPascalCase(opts.module);
      const moduleKebab = toKebabCase(moduleName);
      const config = loadConfig();

 log.header("SCRIPE CLI Sync API");
      log.info(`Source: ${url}`);
      log.info(`Target module: ${moduleName}`);

      if (opts.dryRun) {
            log.blank();
 log.info("DRY RUN no files will be created");
            log.blank();
      }

      // ── 1. Fetch/Read Swagger JSON ──
      let swaggerJson: any;
      const spinner = log.spinner("Loading Swagger JSON...");

      try {
            if (url.startsWith("http://") || url.startsWith("https://")) {
                  // Fetch from URL
                  const response = await fetch(url);
                  if (!response.ok) {
                        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
                  }
                  swaggerJson = await response.json();
            } else {
                  // Read from file
                  if (!existsSync(url)) {
                        throw new Error(`File not found: ${url}`);
                  }
                  swaggerJson = JSON.parse(readFileSync(url, "utf-8"));
            }
            spinner.succeed("Swagger JSON loaded");
      } catch (error) {
            spinner.fail(`Failed to load Swagger JSON: ${(error as Error).message}`);
            process.exit(1);
      }

      // ── 2. Parse ──
      const parseSpinner = log.spinner("Parsing schemas and endpoints...");
      const parsed = parseSwaggerJson(swaggerJson);
      parseSpinner.succeed(
            `Parsed ${parsed.schemas.length} schemas, ${parsed.endpoints.length} endpoints`
      );

      // ── 3. Plan output (deterministic) ──
      specHash = createHash("sha256").update(JSON.stringify(swaggerJson)).digest("hex").slice(0, 12);
      const moduleDir = resolveFrontendModulePath(config.paths.frontend.modulesDir, moduleKebab);
      const generatedDir = join(moduleDir, "src", "data", "generated");

      const tagFilter = opts.tag ? String(opts.tag).split(",").map((s) => s.trim().toLowerCase()).filter(Boolean) : null;
      const endpoints = tagFilter ? parsed.endpoints.filter((e) => tagFilter.includes(e.tag.toLowerCase())) : parsed.endpoints;
      if (tagFilter && endpoints.length === 0) {
            log.error(`No endpoints match tag(s): ${tagFilter.join(", ")}`);
            process.exit(1);
      }

      const endpointsByTag = groupByTag(endpoints);
      const planned: PlannedFile[] = [];
      const plan = (path: string, content: string) => {
            const normalized = normalizeEndings(content, false);
            const status: FileStatus = !existsSync(path) ? "new" : readFileSync(path, "utf-8") === normalized ? "unchanged" : "changed";
            planned.push({ path, content: normalized, status });
      };
      plan(join(generatedDir, "api-types.ts"), generateTypesFile(parsed.schemas));
      plan(join(generatedDir, "api-schemas.ts"), generateZodFile(parsed.schemas));
      for (const [tag, eps] of Object.entries(endpointsByTag)) {
            plan(join(generatedDir, `${toKebabCase(tag)}-api.ts`), generateApiClient(tag, eps));
      }

      // Stale clients: generated *-api.ts files whose tag is no longer produced
      const plannedPaths = new Set(planned.map((p) => p.path));
      const stale: string[] = existsSync(generatedDir)
            ? readdirSync(generatedDir).filter((f) => f.endsWith("-api.ts")).map((f) => join(generatedDir, f)).filter((p) => !plannedPaths.has(p))
            : [];

      const counts = {
            new: planned.filter((p) => p.status === "new").length,
            changed: planned.filter((p) => p.status === "changed").length,
            unchanged: planned.filter((p) => p.status === "unchanged").length,
            stale: tagFilter ? 0 : stale.length,
      };
      const drift = counts.new + counts.changed + counts.stale > 0;

      // ── 4. Report / apply ──
      for (const p of planned) {
            if (p.status === "unchanged") continue;
            if (opts.check || opts.dryRun) log.dryRun(`${p.status === "new" ? "CREATE" : "UPDATE"} ${p.path}`);
      }
      if (!tagFilter) for (const s of stale) log.dryRun(`STALE  ${s}${opts.prune && !opts.check && !opts.dryRun ? " (pruned)" : ""}`);

      if (opts.json) {
            console.log(JSON.stringify({
                  specHash, module: moduleName, schemas: parsed.schemas.length, endpoints: endpoints.length, counts, drift,
                  files: planned.map((p) => ({ path: p.path, status: p.status })), stale: tagFilter ? [] : stale,
            }, null, 2));
      }

      if (opts.check) {
            if (drift) {
                  log.error(`API drift detected: ${counts.new} new, ${counts.changed} changed, ${counts.stale} stale. Run: scripe sync-api <url> -m ${moduleName}`);
                  process.exit(1);
            }
            log.success("Generated API files are in sync with the spec");
            return;
      }

      let filesWritten = 0;
      if (!opts.dryRun) {
            for (const p of planned) {
                  if (p.status === "unchanged") continue;
                  mkdirSync(dirname(p.path), { recursive: true });
                  writeFileSync(p.path, p.content, "utf-8");
                  log.created(p.path);
                  filesWritten++;
            }
            if (opts.prune && !tagFilter) {
                  for (const s of stale) { unlinkSync(s); log.info(`Pruned stale client ${s}`); }
            }
      }

      // ── Summary ──
      log.summary("API sync complete!", [
            { label: "Spec hash", value: specHash },
            { label: "Schemas generated", value: parsed.schemas.length },
            { label: "Endpoints mapped", value: endpoints.length },
            { label: "API client groups", value: Object.keys(endpointsByTag).length },
            { label: "New / changed / unchanged", value: `${counts.new} / ${counts.changed} / ${counts.unchanged}` },
            { label: "Files written", value: filesWritten },
            ...(counts.stale > 0 ? [{ label: "Stale clients", value: opts.prune ? `${counts.stale} pruned` : `${counts.stale} (use --prune)` }] : []),
      ]);

      if (!opts.dryRun) {
            log.info("Generated files are in:");
            console.log(`  ${generatedDir}`);
            log.blank();
            log.info("Import in your code:");
            console.log(`  import type { MyType } from "./generated/api-types.js";`);
            console.log(`  import { MyTypeSchema } from "./generated/api-schemas.js";`);
      }
}

// ── Generators ──

function generateTypesFile(schemas: ParsedSchema[]): string {
      const lines = [
            "/**",
            " * Auto-generated API types from Swagger/OpenAPI",
            ` * Spec hash: ${specHash}`,
 " * DO NOT EDIT re-run: scripe sync-api <url> -m <module>",
            " */",
            "",
      ];

      for (const schema of schemas) {
            lines.push(schema.tsInterface);
            lines.push("");
      }

      return lines.join("\n");
}

function generateZodFile(schemas: ParsedSchema[]): string {
      const lines = [
            "/**",
            " * Auto-generated Zod validation schemas from Swagger/OpenAPI",
            ` * Spec hash: ${specHash}`,
 " * DO NOT EDIT re-run: scripe sync-api <url> -m <module>",
            " */",
            "",
            'import { z } from "zod";',
            "",
      ];

      for (const schema of schemas) {
            lines.push(schema.zodSchema);
            lines.push("");
      }

      return lines.join("\n");
}

function groupByTag(endpoints: ParsedEndpoint[]): Record<string, ParsedEndpoint[]> {
      const groups: Record<string, ParsedEndpoint[]> = {};
      for (const ep of endpoints) {
            const tag = ep.tag;
            if (!groups[tag]) groups[tag] = [];
            groups[tag].push(ep);
      }
      return groups;
}

function generateApiClient(tag: string, endpoints: ParsedEndpoint[]): string {
      const className = `${toPascalCase(tag)}Api`;

      const lines = [
            "/**",
            ` * Auto-generated API client for ${tag}`,
            ` * Spec hash: ${specHash}`,
 " * DO NOT EDIT re-run: scripe sync-api <url> -m <module>",
            " */",
            "",
            'import type { IApiService } from "@core/interfaces/api.interface";',
            'import { buildUrl } from "@core/config/api-endpoints";',
            "",
            `export class ${className} {`,
            "  constructor(private readonly api: IApiService) {}",
            "",
      ];

      for (const ep of endpoints) {
            lines.push(`  /** ${ep.summary || ep.operationId} */`);

            // Build method parameters
            const params: string[] = [];
            for (const pp of ep.pathParams) {
                  params.push(`${pp.name}: ${pp.tsType}`);
            }
            if (ep.requestBodyType) {
                  params.push(`data: ${ep.requestBodyType}`);
            }
            if (ep.queryParams.length > 0) {
                  const queryObj = ep.queryParams
                        .map((q) => `${q.name}${q.required ? "" : "?"}: ${q.tsType}`)
                        .join("; ");
                  params.push(`params?: { ${queryObj} }`);
            }

            const returnType = ep.responseType ? ep.responseType : "void";

            lines.push(`  async ${ep.operationId}(${params.join(", ")}): Promise<${returnType}> {`);

            // Build URL with path params
            let urlExpr = `"${ep.path}"`;
            for (const pp of ep.pathParams) {
                  urlExpr = urlExpr.replace(`{${pp.name}}`, `\${${pp.name}}`);
                  urlExpr = urlExpr.replace('"', '`').replace(/"$/, '`');
            }

            // Add query params
            if (ep.queryParams.length > 0) {
                  lines.push(`    const url = buildUrl(${urlExpr}, params);`);
            } else {
                  lines.push(`    const url = ${urlExpr};`);
            }

            // API call
            switch (ep.method) {
                  case "get":
                        if (returnType !== "void") {
                              lines.push(`    return this.api.get<${returnType}>(url);`);
                        } else {
                              lines.push(`    await this.api.get(url);`);
                        }
                        break;
                  case "post":
                        if (returnType !== "void") {
                              lines.push(`    return this.api.post<${returnType}>(url, ${ep.requestBodyType ? "data" : "{}"});`);
                        } else {
                              lines.push(`    await this.api.post(url, ${ep.requestBodyType ? "data" : "{}"});`);
                        }
                        break;
                  case "put":
                        lines.push(`    await this.api.put(url, ${ep.requestBodyType ? "data" : "{}"});`);
                        break;
                  case "delete":
                        lines.push(`    await this.api.delete(url);`);
                        break;
                  case "patch":
                        lines.push(`    await this.api.put(url, ${ep.requestBodyType ? "data" : "{}"});`);
                        break;
            }

            lines.push("  }");
            lines.push("");
      }

      lines.push("}");
      lines.push("");

      return lines.join("\n");
}
