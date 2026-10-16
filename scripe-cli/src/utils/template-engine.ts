/**
 * Handlebars Template Engine
 *
 * Configures Handlebars with custom helpers and loads templates
 * from the templates/ directory.
 */

import Handlebars from "handlebars";
import { readFileSync, existsSync } from "fs";
import { join } from "path";

// Register custom helpers
Handlebars.registerHelper("eq", (a: unknown, b: unknown) => a === b);
Handlebars.registerHelper("neq", (a: unknown, b: unknown) => a !== b);
Handlebars.registerHelper("or", (...args: unknown[]) => {
      // Last arg is the Handlebars options object
      return args.slice(0, -1).some(Boolean);
});
Handlebars.registerHelper("and", (...args: unknown[]) => {
      return args.slice(0, -1).every(Boolean);
});

/** Join array items with separator */
Handlebars.registerHelper("join", (arr: string[], sep: string) => {
      if (!Array.isArray(arr)) return "";
      return arr.join(typeof sep === "string" ? sep : ", ");
});

/** Indent each line of a block */
Handlebars.registerHelper("indent", function (this: unknown, count: number, options: Handlebars.HelperOptions) {
      const indent = " ".repeat(count);
      const content = options.fn(this);
      return content
            .split("\n")
            .map((line: string) => (line.trim() ? indent + line : line))
            .join("\n");
});

/** Lowercase entire string */
Handlebars.registerHelper("lower", (str: unknown) => {
      if (str === null || str === undefined) return "";
      return String(str).toLowerCase();
});

/** Uppercase entire string */
Handlebars.registerHelper("upper", (str: unknown) => {
      if (str === null || str === undefined) return "";
      return String(str).toUpperCase();
});

/** Lowercase first letter */
Handlebars.registerHelper("lowerFirst", (str: string) => {
      if (!str) return "";
      return str.charAt(0).toLowerCase() + str.slice(1);
});

/** Uppercase first letter */
Handlebars.registerHelper("upperFirst", (str: string) => {
      if (!str) return "";
      return str.charAt(0).toUpperCase() + str.slice(1);
});

/** For loop (1..n) */
Handlebars.registerHelper("times", function (this: unknown, n: number, options: Handlebars.HelperOptions) {
      let result = "";
      const ctx = (typeof this === "object" && this !== null ? this : {}) as Record<string, unknown>;
      for (let i = 0; i < n; i++) {
            result += options.fn({ ...ctx, index: i, first: i === 0, last: i === n - 1 });
      }
      return result;
});

/** Check if value is in array */
Handlebars.registerHelper("includes", (arr: unknown[], value: unknown) => {
      if (!Array.isArray(arr)) return false;
      return arr.includes(value);
});

/** Template cache */
const templateCache = new Map<string, HandlebarsTemplateDelegate>();

/**
 * Load and compile a Handlebars template from the templates directory.
 * Results are cached for performance.
 */
export function loadTemplate(
      templatesDir: string,
      templatePath: string
): HandlebarsTemplateDelegate {
      const fullPath = join(templatesDir, templatePath);
      const cacheKey = fullPath;

      if (templateCache.has(cacheKey)) {
            return templateCache.get(cacheKey)!;
      }

      if (!existsSync(fullPath)) {
            throw new Error(`Template not found: ${fullPath}`);
      }

      const source = readFileSync(fullPath, "utf-8").replace(/\r\n/g, "\n");
      const compiled = Handlebars.compile(source, { noEscape: true });
      templateCache.set(cacheKey, compiled);

      return compiled;
}

/**
 * Render a template with the given context.
 */
export function renderTemplate(
      templatesDir: string,
      templatePath: string,
      context: Record<string, unknown>
): string {
      const template = loadTemplate(templatesDir, templatePath);
      return template(context);
}

export { Handlebars };
