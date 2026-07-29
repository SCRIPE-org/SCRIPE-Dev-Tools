/**
 * Swagger/OpenAPI Parser
 *
 * Parses an OpenAPI 3.0 JSON document and extracts:
 * - Schemas → TypeScript interfaces
 * - Endpoints → Repository method stubs
 * - DTOs → Zod validation schemas
 */

export interface SwaggerSchema {
      type?: string;
      format?: string;
      properties?: Record<string, SwaggerSchema>;
      required?: string[];
      items?: SwaggerSchema;
      enum?: string[];
      $ref?: string;
      allOf?: SwaggerSchema[];
      oneOf?: SwaggerSchema[];
      anyOf?: SwaggerSchema[];
      nullable?: boolean;
      description?: string;
}

export interface SwaggerParameter {
      name: string;
      in: "query" | "path" | "header" | "cookie";
      required?: boolean;
      schema?: SwaggerSchema;
      description?: string;
}

export interface SwaggerRequestBody {
      content?: Record<string, { schema?: SwaggerSchema }>;
      required?: boolean;
}

export interface SwaggerResponse {
      description?: string;
      content?: Record<string, { schema?: SwaggerSchema }>;
}

export interface SwaggerEndpoint {
      path: string;
      method: "get" | "post" | "put" | "delete" | "patch";
      operationId?: string;
      tags?: string[];
      summary?: string;
      parameters?: SwaggerParameter[];
      requestBody?: SwaggerRequestBody;
      responses?: Record<string, SwaggerResponse>;
}

export interface ParsedSchema {
      name: string;
      tsInterface: string;
      zodSchema: string;
      properties: Array<{
            name: string;
            tsType: string;
            zodType: string;
            required: boolean;
            description?: string;
      }>;
}

export interface ParsedEndpoint {
      path: string;
      method: string;
      operationId: string;
      tag: string;
      summary: string;
      queryParams: Array<{ name: string; tsType: string; required: boolean }>;
      pathParams: Array<{ name: string; tsType: string }>;
      requestBodyType: string | null;
      responseType: string | null;
      tsMethodSignature: string;
}

export interface SwaggerParseResult {
      schemas: ParsedSchema[];
      endpoints: ParsedEndpoint[];
      basePath: string;
}

/**
 * Parse a Swagger/OpenAPI JSON document.
 */
export function parseSwaggerJson(json: any): SwaggerParseResult {
      const schemas = parseSchemas(json.components?.schemas ?? {}, json);
      const endpoints = parseEndpoints(json.paths ?? {}, json);
      const basePath = json.servers?.[0]?.url ?? "";

      return { schemas, endpoints, basePath };
}

function resolveRef(ref: string, doc: any): SwaggerSchema {
      // "#/components/schemas/MyType" → doc.components.schemas.MyType
      const parts = ref.replace("#/", "").split("/");
      let result = doc;
      for (const part of parts) {
            result = result?.[part];
      }
      return result ?? {};
}

function refToName(ref: string): string {
      return ref.split("/").pop() ?? "unknown";
}

function schemaToTsType(schema: SwaggerSchema, doc: any): string {
      if (schema.$ref) {
            return refToName(schema.$ref);
      }

      if (schema.enum) {
            return schema.enum.map((e) => `"${e}"`).join(" | ");
      }

      switch (schema.type) {
            case "string":
                  if (schema.format === "date-time") return "Date";
                  if (schema.format === "uuid") return "string";
                  return "string";
            case "integer":
            case "number":
                  return "number";
            case "boolean":
                  return "boolean";
            case "array":
                  if (schema.items) {
                        return `${schemaToTsType(schema.items, doc)}[]`;
                  }
                  return "unknown[]";
            case "object":
                  if (schema.properties) {
                        const props = Object.entries(schema.properties)
                              .map(([key, val]) => `  ${key}: ${schemaToTsType(val, doc)}`)
                              .join(";\n");
                        return `{\n${props}\n}`;
                  }
                  return "Record<string, unknown>";
            default:
                  return "unknown";
      }
}

function schemaToZodType(schema: SwaggerSchema, doc: any): string {
      if (schema.$ref) {
            const name = refToName(schema.$ref);
            return `${name}Schema`;
      }

      if (schema.enum) {
            return `z.enum([${schema.enum.map((e) => `"${e}"`).join(", ")}])`;
      }

      switch (schema.type) {
            case "string":
                  if (schema.format === "date-time") return "z.coerce.date()";
                  if (schema.format === "uuid") return "z.string().uuid()";
                  if (schema.format === "email") return "z.string().email()";
                  return "z.string()";
            case "integer":
                  return "z.number().int()";
            case "number":
                  return "z.number()";
            case "boolean":
                  return "z.boolean()";
            case "array":
                  if (schema.items) {
                        return `z.array(${schemaToZodType(schema.items, doc)})`;
                  }
                  return "z.array(z.unknown())";
            default:
                  return "z.unknown()";
      }
}

function parseSchemas(
      schemas: Record<string, SwaggerSchema>,
      doc: any
): ParsedSchema[] {
      const result: ParsedSchema[] = [];

      for (const [name, schema] of Object.entries(schemas)) {
            // Skip generic wrapper types
            if (name.includes("PagedResult") || name.includes("Result`1")) continue;

            const resolvedSchema = schema.allOf
                  ? mergeAllOf(schema.allOf, doc)
                  : schema;

            const required = new Set(resolvedSchema.required ?? []);
            const properties = Object.entries(resolvedSchema.properties ?? {}).map(
                  ([propName, propSchema]) => ({
                        name: propName,
                        tsType: schemaToTsType(propSchema, doc),
                        zodType: schemaToZodType(propSchema, doc),
                        required: required.has(propName),
                        description: propSchema.description,
                  })
            );

            // Generate TypeScript interface
            const tsProps = properties
                  .map((p) => `  ${p.name}${p.required ? "" : "?"}: ${p.tsType};`)
                  .join("\n");
            const tsInterface = `export interface ${name} {\n${tsProps}\n}`;

            // Generate Zod schema
            const zodProps = properties
                  .map((p) => {
                        let zodLine = `  ${p.name}: ${p.zodType}`;
                        if (!p.required) zodLine += ".optional()";
                        return zodLine + ",";
                  })
                  .join("\n");
            const zodSchema = `export const ${name}Schema = z.object({\n${zodProps}\n});`;

            result.push({ name, tsInterface, zodSchema, properties });
      }

      return result;
}

function mergeAllOf(schemas: SwaggerSchema[], doc: any): SwaggerSchema {
      const merged: SwaggerSchema = { type: "object", properties: {}, required: [] };

      for (const schema of schemas) {
            const resolved = schema.$ref ? resolveRef(schema.$ref, doc) : schema;
            if (resolved.properties) {
                  merged.properties = { ...merged.properties, ...resolved.properties };
            }
            if (resolved.required) {
                  merged.required = [...(merged.required ?? []), ...resolved.required];
            }
      }

      return merged;
}

function parseEndpoints(
      paths: Record<string, Record<string, any>>,
      doc: any
): ParsedEndpoint[] {
      const endpoints: ParsedEndpoint[] = [];

      for (const [path, methods] of Object.entries(paths)) {
            for (const [method, details] of Object.entries(methods)) {
                  if (!["get", "post", "put", "delete", "patch"].includes(method)) continue;

                  const operation = details as any;
                  const tag = operation.tags?.[0] ?? "General";

                  // Parse parameters
                  const params = (operation.parameters ?? []) as SwaggerParameter[];
                  const queryParams = params
                        .filter((p) => p.in === "query")
                        .map((p) => ({
                              name: p.name,
                              tsType: p.schema ? schemaToTsType(p.schema, doc) : "string",
                              required: p.required ?? false,
                        }));

                  const pathParams = params
                        .filter((p) => p.in === "path")
                        .map((p) => ({
                              name: p.name,
                              tsType: p.schema ? schemaToTsType(p.schema, doc) : "string",
                        }));

                  // Parse request body
                  let requestBodyType: string | null = null;
                  if (operation.requestBody?.content?.["application/json"]?.schema) {
                        const bodySchema = operation.requestBody.content["application/json"].schema;
                        requestBodyType = bodySchema.$ref
                              ? refToName(bodySchema.$ref)
                              : schemaToTsType(bodySchema, doc);
                  }

                  // Parse response type from 200/201
                  let responseType: string | null = null;
                  const successResponse =
                        operation.responses?.["200"] ?? operation.responses?.["201"];
                  if (successResponse?.content?.["application/json"]?.schema) {
                        const respSchema = successResponse.content["application/json"].schema;
                        responseType = respSchema.$ref
                              ? refToName(respSchema.$ref)
                              : schemaToTsType(respSchema, doc);
                  }

                  // Build method signature
                  const operationId =
                        operation.operationId ??
                        `${method}${path.replace(/\//g, "_").replace(/[{}]/g, "")}`;

                  const sigParams: string[] = [];
                  for (const pp of pathParams) {
                        sigParams.push(`${pp.name}: ${pp.tsType}`);
                  }
                  if (requestBodyType) {
                        sigParams.push(`data: ${requestBodyType}`);
                  }
                  if (queryParams.length > 0) {
                        const queryObj = queryParams
                              .map((q) => `${q.name}${q.required ? "" : "?"}: ${q.tsType}`)
                              .join("; ");
                        sigParams.push(`params: { ${queryObj} }`);
                  }

                  const returnType = responseType ? `Promise<${responseType}>` : "Promise<void>";
                  const tsMethodSignature = `${operationId}(${sigParams.join(", ")}): ${returnType}`;

                  endpoints.push({
                        path,
                        method,
                        operationId,
                        tag,
                        summary: operation.summary ?? "",
                        queryParams,
                        pathParams,
                        requestBodyType,
                        responseType,
                        tsMethodSignature,
                  });
            }
      }

      return endpoints;
}
