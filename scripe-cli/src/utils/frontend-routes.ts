import { existsSync, lstatSync, readFileSync, readdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { nativeRoutePath } from "@scripe/codegen";

/** Enumerate native route files without following junctions or descending into ignored folders. */
export function* routeFiles(routes: string): Generator<string> {
  if (!existsSync(routes) || !lstatSync(routes).isDirectory()) return;
  function* walk(dir: string, prefix: string): Generator<string> {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith(".") || entry.name.startsWith("-")) continue;
      const path = prefix + entry.name;
      if (entry.isDirectory()) {
        yield* walk(join(dir, entry.name), path + "/");
      } else if (entry.isFile() && /\.[jt]sx?$/.test(path) && !path.endsWith(".d.ts")) {
        yield path;
      }
    }
  }
  yield* walk(routes, "");
}

/** File-route IDs include pathless layouts. Public URLs and permission keys do not. */
export function publicRoute(path: string): string | undefined {
  const parts = path.replaceAll("\\", "/").replace(/\.[jt]sx?$/, "").split(/[/.]/);
  if (parts.some(part => part.startsWith("-"))) return;
  if (parts.at(-1) === "lazy") parts.pop();
  if (["route", "index"].includes(parts.at(-1) ?? "")) parts.pop();
  const segments = parts.filter(part => part && !part.startsWith("_") && !part.startsWith("("));
  if (!segments.length && !/index\.[jt]sx?$/.test(path)) return;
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
  for (const file of routeFiles(routes)) {
    const url = publicRoute(file);
    if (url && key(url) === key(proposed)) {
      // A parent layout may own this exact file-route ID while its index is
      // still missing. Never bypass a different group's layout or an index.
      const stem = file.replace(/\.[jt]sx?$/, "").replaceAll(".", "/");
      const parent = `_modules/${native}`;
      if ((stem === parent || stem === parent + "/route") && /<Outlet\b|\bcomponent\s*:\s*Outlet\b/.test(readFileSync(join(routes, file), "utf8"))) continue;
      throw new Error(`Page already exists for /${route}: src/routes/${file}`);
    }
  }
  return native;
}

/**
 * Select only protected route files below the requested public path.
 * Dots and directories are equivalent in TanStack Router. Selecting files
 * individually keeps ignored views and unrelated assets out of the removal.
 */
export function moduleRoutePaths(root: string, module: string, feature?: string): string[] {
  const src = join(root, "src");
  if (!existsSync(src) || !lstatSync(src).isDirectory()) return [];
  const routes = join(src, "routes");
  const target = feature ? `/${module}/${feature}` : `/${module}`;
  const paths: string[] = [];
  for (const file of routeFiles(routes)) {
    if (!/^_modules[./]/.test(file)) continue;
    const url = publicRoute(file);
    if (url === target || url?.startsWith(target + "/")) paths.push(join(routes, file));
  }
  return paths;
}
