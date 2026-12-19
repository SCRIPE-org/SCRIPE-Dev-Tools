import { existsSync, lstatSync, readFileSync, readdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { nativeRoutePath } from "@scripe/codegen";

/** File-route IDs include pathless layouts. Public URLs and permission keys do not. */
export function publicRoute(path: string): string | undefined {
  const parts = path.replaceAll("\\", "/").replace(/\.tsx?$/, "").split(/[/.]/);
  if (parts.some(part => part.startsWith("-"))) return;
  if (parts.at(-1) === "lazy") parts.pop();
  if (["route", "index"].includes(parts.at(-1) ?? "")) parts.pop();
  const segments = parts.filter(part => part && !part.startsWith("_") && !part.startsWith("("));
  if (!segments.length && !/index\.tsx?$/.test(path)) return;
  return "/" + segments.map(part => part.replace(/_$/, "")).join("/");
}

/** Compare native leaf files, index routes and flat files, ignoring case and parameter names. */
export function assertNewPageAvailable(root: string, route: string): string {
  const native = nativeRoutePath(route);
  const proposed = publicRoute(`_modules/${native}/index.tsx`)!;
  const key = (path: string) => path.toLowerCase().replace(/\/\$\w+/g, "/[]");
  // A nested Dev Tools checkout has a standalone fallback config. Never create
  // a second frontend there when the actual workspace lives one level higher.
  if (!existsSync(root) && basename(dirname(root)) === "SCRIPE-Dev-Tools" &&
      existsSync(join(dirname(root), "..", basename(root)))) {
    throw new Error("Run frontend scaffolding from the SCRIPE workspace root.");
  }
  const routes = join(root, "src", "routes");
  if (existsSync(routes)) {
    for (const file of readdirSync(routes, { recursive: true, encoding: "utf8" })) {
      if (!/\.tsx?$/.test(file)) continue;
      const url = publicRoute(file);
      if (url && key(url) === key(proposed)) {
        // A parent layout may own this exact file-route ID while its index is
        // still missing. Never bypass a different group's layout or an index.
        const stem = file.replaceAll("\\", "/").replace(/\.tsx?$/, "").replaceAll(".", "/");
        const parent = `_modules/${native}`;
        if ((stem === parent || stem === parent + "/route") && /<Outlet\b|\bcomponent\s*:\s*Outlet\b/.test(readFileSync(join(routes, file), "utf8"))) continue;
        throw new Error(`Page already exists for /${route}: src/routes/${file}`);
      }
    }
  }
  return native;
}

/** Plan removal of module directories and sibling leaf files under pathless layouts only. */
export function moduleRoutePaths(root: string, module: string): string[] {
  const routes = join(root, "src", "routes");
  const base = join(routes, "_modules");
  const paths: string[] = [];
  if (![routes, base].every(path => existsSync(path) && lstatSync(path).isDirectory())) return paths;
  function visit(dir: string): void {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === module) paths.push(path);
        else if (entry.name.startsWith("_") || /^\(.+\)$/.test(entry.name)) visit(path);
      } else if (entry.isFile() && entry.name.replace(/(?:\.lazy)?\.tsx?$/, "") === module && /\.tsx?$/.test(entry.name)) {
        paths.push(path);
      }
    }
  }
  visit(base);
  return paths;
}
