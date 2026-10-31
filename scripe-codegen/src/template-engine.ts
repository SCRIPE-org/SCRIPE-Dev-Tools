/**
 * Pure In-Memory Handlebars Template Engine
 * Browser-safe and Node-safe: executes completely in memory using pre-bundled templates.
 */

import Handlebars from "handlebars";
import { BUNDLED_TEMPLATES } from "./templates/generated-templates.js";

// Register custom helpers
Handlebars.registerHelper("eq", (a: unknown, b: unknown) => a === b);
Handlebars.registerHelper("neq", (a: unknown, b: unknown) => a !== b);
Handlebars.registerHelper("or", (...args: unknown[]) => {
  return args.slice(0, -1).some(Boolean);
});
Handlebars.registerHelper("and", (...args: unknown[]) => {
  return args.slice(0, -1).every(Boolean);
});

Handlebars.registerHelper("join", (arr: string[], sep: string) => {
  if (!Array.isArray(arr)) return "";
  return arr.join(typeof sep === "string" ? sep : ", ");
});

Handlebars.registerHelper("indent", function (this: unknown, count: number, options: Handlebars.HelperOptions) {
  const indent = " ".repeat(count);
  const content = options.fn(this);
  return content
    .split("\n")
    .map((line: string) => (line.trim() ? indent + line : line))
    .join("\n");
});

Handlebars.registerHelper("lower", (str: unknown) => {
  if (str === null || str === undefined) return "";
  return String(str).toLowerCase();
});

Handlebars.registerHelper("upper", (str: unknown) => {
  if (str === null || str === undefined) return "";
  return String(str).toUpperCase();
});

Handlebars.registerHelper("lowerFirst", (str: string) => {
  if (!str) return "";
  return str.charAt(0).toLowerCase() + str.slice(1);
});

Handlebars.registerHelper("upperFirst", (str: string) => {
  if (!str) return "";
  return str.charAt(0).toUpperCase() + str.slice(1);
});

Handlebars.registerHelper("times", function (this: unknown, n: number, options: Handlebars.HelperOptions) {
  let result = "";
  const ctx = (typeof this === "object" && this !== null ? this : {}) as Record<string, unknown>;
  for (let i = 0; i < n; i++) {
    result += options.fn({ ...ctx, index: i, first: i === 0, last: i === n - 1 });
  }
  return result;
});

Handlebars.registerHelper("includes", (arr: unknown[], value: unknown) => {
  if (!Array.isArray(arr)) return false;
  return arr.includes(value);
});

const templateCache = new Map<string, HandlebarsTemplateDelegate>();

export function getTemplate(templatePath: string): HandlebarsTemplateDelegate {
  const normalizedPath = templatePath.replace(/\\/g, "/");
  if (templateCache.has(normalizedPath)) {
    return templateCache.get(normalizedPath)!;
  }

  const source = BUNDLED_TEMPLATES[normalizedPath];
  if (!source) {
    throw new Error(`Bundled template not found: "${normalizedPath}". Available templates count: ${Object.keys(BUNDLED_TEMPLATES).length}`);
  }

  const compiled = Handlebars.compile(source, { noEscape: true });
  templateCache.set(normalizedPath, compiled);
  return compiled;
}

export function renderBundledTemplate(
  templatePath: string,
  context: Record<string, unknown>
): string {
  const template = getTemplate(templatePath);
  return template(context).replace(/\r\n/g, "\n");
}

export { Handlebars };
