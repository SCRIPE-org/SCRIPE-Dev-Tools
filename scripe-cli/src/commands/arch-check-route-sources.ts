import { readFileSync } from "fs";
import { dirname, join } from "path";

export interface RouteSource {
  file: string;
  raw: string;
  stripped: string;
  lines: string[];
}

/** Read only directly registered domain arrays. Never execute workspace code. */
export function routeSources(
  file: string,
  raw: string,
  strip: (text: string) => string,
  mask: (text: string) => string,
  withinRoot: (path: string) => boolean,
  unresolved: (name: string, line: number) => void,
): RouteSource[] {
  const stripped = strip(raw);
  const sources = [{ file, raw, stripped, lines: raw.split(/\r?\n/) }];
  const code = mask(stripped);
  const root = arrayBody(code, "APP_ROUTE_MANIFEST");
  if (!root) return sources;

  const imports = new Map<string, string>();
  const named = /\bimport\s*\{\s*(\w+)\s*,?\s*\}\s*from\s*["']\.\/route-manifest\/([\w-]+)(?:\.ts)?["']/g;
  for (const m of stripped.matchAll(named)) {
    if (code.startsWith("import", m.index)) imports.set(m[1], m[2]);
  }

  for (const spread of root.text.matchAll(/\.\.\.\s*(\w+)/g)) {
    const name = spread[1];
    const line = code.slice(0, root.start + (spread.index ?? 0)).split("\n").length;
    const stem = imports.get(name);
    const path = stem && join(dirname(file), "route-manifest", stem + ".ts");
    if (!path || !withinRoot(path)) {
      unresolved(name, line);
      continue;
    }
    try {
      const content = readFileSync(path, "utf8");
      const clean = strip(content);
      const body = arrayBody(mask(clean), name);
      if (!body) {
        unresolved(name, line);
        continue;
      }
      // Ignore unrelated exports while retaining line offsets for scoped exceptions.
      const padding = "\n".repeat(clean.slice(0, body.start).split("\n").length - 1);
      sources.push({
        file: path,
        raw: content,
        stripped: padding + clean.slice(body.start, body.start + body.text.length),
        lines: content.split(/\r?\n/),
      });
    } catch {
      unresolved(name, line);
    }
  }
  return sources;
}

function arrayBody(code: string, name: string) {
  const declaration = new RegExp("\\bexport\\s+const\\s+" + name + "\\b[^;=]*=\\s*\\[").exec(code);
  if (!declaration) return undefined;
  const start = declaration.index + declaration[0].length;
  let depth = 1;
  for (let i = start; i < code.length; i++) {
    if (code[i] === "[") depth++;
    if (code[i] === "]" && --depth === 0) return { start, text: code.slice(start, i) };
  }
  return undefined;
}
