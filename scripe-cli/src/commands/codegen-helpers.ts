/**
 * codegen-helpers.ts
 *
 * Shared private helpers for codegen.ts and codegen-extended.ts.
 */

import { mkdirSync } from "fs";
import { dirname } from "path";
import { isCapturing } from "../utils/emit.js";

export function ensureDir(filePath: string): void {
  if (isCapturing()) return;
  mkdirSync(dirname(filePath), { recursive: true });
}

export interface SimpleProperty {
  name: string;
  type: string;
  required: boolean;
}

export interface ValidationProp {
  name: string;
  rules: string[];
  required?: boolean;
  maxLength?: number;
  min?: number;
}

export function parseSimpleProperties(propsStr?: string): SimpleProperty[] {
  if (!propsStr?.trim()) return [];
  return propsStr.split(",").map(p => {
    const [name, type = "string"] = p.trim().split(":");
    const required = !type.endsWith("?");
    return { name: name.trim(), type: type.replace("?", "").trim(), required };
  });
}

export function parseValidationProps(propsStr?: string): ValidationProp[] {
  if (!propsStr?.trim()) return [];
  return propsStr.split(",").map(p => {
    const parts = p.trim().split(":");
    const name = parts[0].trim();
    const rules = parts.slice(1);
    const required = rules.some(r => r.toLowerCase() === "required");
    const maxLenRule = rules.find(r => /^maxlength\(\d+\)$/i.test(r));
    const maxLength = maxLenRule ? parseInt(maxLenRule.match(/(\d+)/)?.[1] ?? "0") : undefined;
    const minRule = rules.find(r => /^min\(\d+\)$/i.test(r));
    const min = minRule ? parseInt(minRule.match(/(\d+)/)?.[1] ?? "0") : undefined;
    return { name, rules, required, maxLength, min };
  });
}
