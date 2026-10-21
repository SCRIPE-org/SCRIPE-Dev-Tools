/**
 * Naming Utilities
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
  name: string;
  namePlural: string;
  camelName: string;
  camelNamePlural: string;
  kebabName: string;
  kebabNamePlural: string;
  snakeName: string;
  snakeNamePlural: string;
  upperSnakeName: string;
}

export function createNamingContext(name: string): NamingContext {
  const pascal = toPascalCase(name);
  const plural = toPlural(pascal);

  return {
    name: pascal,
    namePlural: plural,
    camelName: toCamelCase(pascal),
    camelNamePlural: toCamelCase(plural),
    kebabName: toKebabCase(pascal),
    kebabNamePlural: toKebabCase(plural),
    snakeName: toSnakeCase(pascal),
    snakeNamePlural: toSnakeCase(plural),
    upperSnakeName: toSnakeCase(pascal).toUpperCase(),
  };
}

const SAFE_NAME_PATTERN = /^[A-Za-z0-9 _-]+$/;

export function assertSafeName(name: string, label = "name"): string {
  if (typeof name !== "string" || name.trim().length === 0) {
    throw new Error(`Invalid ${label}: must be a non-empty string.`);
  }
  if (!SAFE_NAME_PATTERN.test(name)) {
    throw new Error(
      `Invalid ${label} "${name}": only letters, digits, spaces, hyphens and underscores are allowed (no path separators, ".." or shell characters).`
    );
  }
  return name;
}
