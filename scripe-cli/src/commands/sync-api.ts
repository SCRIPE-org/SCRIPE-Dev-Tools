/**
 * sync-api Command
 *
 * Fetches a Swagger/OpenAPI JSON document and generates frontend code:
 * - TypeScript interfaces for all schemas
 * - Zod validation schemas
 * - Repository method stubs grouped by tag
 *
 * Usage:
 *   scripe sync-api https://localhost:5001/swagger/v1/swagger.json -m Products
 *   scripe sync-api ./swagger.json -m Products --dry-run
 */

import { readFileSync, existsSync, writeFileSync, mkdirSync } from "fs";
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
}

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

      // ── 3. Generate Output ──
      const moduleDir = resolveFrontendModulePath(config.paths.frontend.modulesDir, moduleKebab);
      const generatedDir = join(moduleDir, "src", "data", "generated");
      let filesCreated = 0;

      // 3a. Generate types file
      const typesContent = generateTypesFile(parsed.schemas);
      const typesPath = join(generatedDir, "api-types.ts");
      if (!opts.dryRun) {
            mkdirSync(dirname(typesPath), { recursive: true });
            writeFileSync(typesPath, normalizeEndings(typesContent, false), "utf-8");
            log.created(typesPath);
            filesCreated++;
      } else {
            log.dryRun(typesPath);
      }

      // 3b. Generate Zod schemas file
      const zodContent = generateZodFile(parsed.schemas);
      const zodPath = join(generatedDir, "api-schemas.ts");
      if (!opts.dryRun) {
            writeFileSync(zodPath, normalizeEndings(zodContent, false), "utf-8");
            log.created(zodPath);
            filesCreated++;
      } else {
            log.dryRun(zodPath);
      }

      // 3c. Generate API client per tag
      const endpointsByTag = groupByTag(parsed.endpoints);
      for (const [tag, endpoints] of Object.entries(endpointsByTag)) {
            const clientContent = generateApiClient(tag, endpoints);
            const clientPath = join(generatedDir, `${toKebabCase(tag)}-api.ts`);
            if (!opts.dryRun) {
                  writeFileSync(clientPath, normalizeEndings(clientContent, false), "utf-8");
                  log.created(clientPath);
                  filesCreated++;
            } else {
                  log.dryRun(clientPath);
            }
      }

      // ── Summary ──
      log.summary("API sync complete!", [
            { label: "Schemas generated", value: parsed.schemas.length },
            { label: "Endpoints mapped", value: parsed.endpoints.length },
            { label: "API client groups", value: Object.keys(endpointsByTag).length },
            { label: "Files created", value: filesCreated },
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
            ` * Generated at: ${new Date().toISOString()}`,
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
            ` * Generated at: ${new Date().toISOString()}`,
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
            ` * Generated at: ${new Date().toISOString()}`,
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
