/**
 * Naming Utilities
 *
 * Converts between naming conventions used in backend (PascalCase C#)
 * and frontend (camelCase, kebab-case TypeScript/Next.js).
 */

import pluralize from "pluralize";

/** "invoiceItem" → "InvoiceItem" */
export function toPascalCase(str: string): string {
      return str
            .replace(/[-_\s]+(.)?/g, (_, c) => (c ? c.toUpperCase() : ""))
            .replace(/^(.)/, (_, c) => c.toUpperCase());
}

/** "InvoiceItem" → "invoiceItem" */
export function toCamelCase(str: string): string {
      const pascal = toPascalCase(str);
      return pascal.charAt(0).toLowerCase() + pascal.slice(1);
}

/** "InvoiceItem" → "invoice-item" */
export function toKebabCase(str: string): string {
      return str
            .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
            .replace(/([A-Z])([A-Z][a-z])/g, "$1-$2")
            .toLowerCase();
}

/** "InvoiceItem" → "invoice_item" */
export function toSnakeCase(str: string): string {
      return str
            .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
            .replace(/([A-Z])([A-Z][a-z])/g, "$1_$2")
            .toLowerCase();
}

/** "Invoice" → "Invoices" */
export function toPlural(str: string): string {
      return pluralize.plural(str);
}

/** "Invoices" → "Invoice" */
export function toSingular(str: string): string {
      return pluralize.singular(str);
}

/**
 * Generate all naming variants for a given entity name.
 * Used as template context in Handlebars.
 */
export interface NamingContext {
      /** Original PascalCase: "Invoice" */
      name: string;
      /** Plural PascalCase: "Invoices" */
      namePlural: string;
      /** camelCase: "invoice" */
      camelName: string;
      /** Plural camelCase: "invoices" */
      camelNamePlural: string;
      /** kebab-case: "invoice" */
      kebabName: string;
      /** Plural kebab-case: "invoices" */
      kebabNamePlural: string;
      /** snake_case: "invoice" */
      snakeName: string;
      /** Plural snake_case: "invoices" */
      snakeNamePlural: string;
      /** UPPER_SNAKE_CASE: "INVOICE" */
      upperSnakeName: string;
}

/** Characters allowed in a user-supplied module/entity/artifact name. */
const SAFE_NAME_PATTERN = /^[A-Za-z0-9 _-]+$/;

/**
 * Validate a user-supplied name (module, entity, workspace, migration, etc.)
 * before it is used to build any on-disk output path or shell command.
 *
 * Rejects path separators, ".." traversal, drive-letter/absolute-path
 * injection, and shell metacharacters at the source, so no downstream
 * `join()` can be tricked into writing outside the intended output
 * directory and no downstream shell invocation can be tricked into
 * running a second command. Legitimate names (letters, digits, spaces,
 * hyphens, underscores) are unaffected.
 *
 * @throws Error if the name is empty or contains disallowed characters.
 */
export function assertSafeName(name: string, label = "name"): string {
      if (typeof name !== "string" || name.trim().length === 0) {
            throw new Error(`Invalid ${label}: must be a non-empty string.`);
      }
      if (!SAFE_NAME_PATTERN.test(name)) {
            throw new Error(
                  `Invalid ${label} "${name}": only letters, digits, spaces, hyphens and underscores are allowed ` +
                  `(no path separators, ".." or shell characters).`
            );
      }
      return name;
}

/**
 * Same intent as {@link assertSafeName} but for Next.js-style multi-segment
 * route paths (e.g. "settings/billing", "invoices/[id]"), which legitimately
 * contain "/" and "[...]" dynamic-segment brackets. Still rejects ".."
 * traversal, drive-letter/absolute-path injection, and shell metacharacters.
 *
 * @throws Error if the route is empty or contains disallowed characters.
 */
export function assertSafeRoutePath(route: string, label = "route"): string {
      if (typeof route !== "string" || route.trim().length === 0) {
            throw new Error(`Invalid ${label}: must be a non-empty string.`);
      }
      if (
            route.includes("..") ||
            /^[A-Za-z]:/.test(route) ||
            route.startsWith("/") ||
            route.startsWith("\\") ||
            !/^[A-Za-z0-9/_[\]-]+$/.test(route)
      ) {
            throw new Error(
                  `Invalid ${label} "${route}": only letters, digits, "/", "-", "_" and "[...]" route segments ` +
                  `are allowed (no ".." traversal, leading slash, or shell characters).`
            );
      }
      return route;
}

/** Characters allowed in an npm/NuGet package specifier: name, scope, version range. */
const SAFE_PACKAGE_SPEC_PATTERN = /^[A-Za-z0-9@/_.^~+-]+$/;

/**
 * Validate a user-supplied package specifier (npm or NuGet) before it is
 * interpolated into a package-manager shell command (`pnpm add`, `npm
 * install`, `dotnet add package`, etc.). Package managers on Windows are
 * invoked through a shell (see naming.ts callers in packages.ts), so this
 * is the only line of defense against shell metacharacters in a package
 * name/version -- covers plain names ("lodash"), scoped names
 * ("@scope/name"), and version ranges ("lodash@^4.17.21").
 *
 * @throws Error if the spec is empty or contains disallowed characters.
 */
export function assertSafePackageSpec(spec: string, label = "package"): string {
      if (typeof spec !== "string" || spec.trim().length === 0) {
            throw new Error(`Invalid ${label}: must be a non-empty string.`);
      }
      if (!SAFE_PACKAGE_SPEC_PATTERN.test(spec)) {
            throw new Error(
                  `Invalid ${label} "${spec}": only letters, digits, "@", "/", "-", "_", ".", "^", "~" and "+" ` +
                  `are allowed (no spaces or shell characters).`
            );
      }
      return spec;
}

export function createNamingContext(entityName: string): NamingContext {
      const name = toPascalCase(entityName);
      const namePlural = toPlural(name);
      const camelName = toCamelCase(name);
      const camelNamePlural = toCamelCase(namePlural);
      const kebabName = toKebabCase(name);
      const kebabNamePlural = toKebabCase(namePlural);
      const snakeName = toSnakeCase(name);
      const snakeNamePlural = toSnakeCase(namePlural);

      return {
            name,
            namePlural,
            camelName,
            camelNamePlural,
            kebabName,
            kebabNamePlural,
            snakeName,
            snakeNamePlural,
            upperSnakeName: snakeName.toUpperCase(),
      };
}
