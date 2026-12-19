import { existsSync, lstatSync, readFileSync, readdirSync } from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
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

/** Resolve retained page imports without following user-supplied paths or reading outside the source tree. */
function viewReferences(src: string, file: string): string[] {
  const refs: string[] = [];
  const content = readFileSync(file, "utf8");
  for (const [, spec] of content.matchAll(/\b(?:from\s*|import\s*(?:\(\s*)?|require\s*\(\s*)["']([^"']+)["']/g)) {
    const path = spec.startsWith("@/") ? join(src, spec.slice(2))
      : spec.startsWith("@shell/") ? join(src, "shell", spec.slice(7))
      : spec.startsWith("@modules/") ? join(src, "modules", spec.slice(9))
      : spec.startsWith(".") ? resolve(dirname(file), spec) : undefined;
    if (path) refs.push(path.replace(/\.[jt]sx?$/, ""));
  }
  return refs;
}

/** Retained views are selected by protected URL scope and ownership, never by deleting a shell directory. */
function retainedViews(src: string, target: string, module: string, removed: string[]): string[] {
  const shell = join(src, "shell");
  if (!existsSync(shell) || !lstatSync(shell).isDirectory()) return [];
  const candidates = new Map<string, string>();
  const kept = new Set<string>();
  const owned = new Set<string>();
  const collect = (file: string, refs: Set<string>) => {
    for (const ref of viewReferences(src, file)) refs.add(ref);
  };
  for (const file of routeFiles(shell)) {
    const path = join(shell, file);
    const parts = file.split("/");
    const name = parts.pop()!;
    const url = "/" + parts.slice(parts[1]?.startsWith("workspace-") ? 2 : 1).join("/");
    if (file.startsWith("modules/") && (url === target || url.startsWith(target + "/")) &&
        /^(?:[\w-]+Page|Layout|Loading|Error|NotFound|redirect)(?:\.(?:test|spec))?\.[jt]sx?$/.test(name)) {
      candidates.set(path.replace(/\.[jt]sx?$/, ""), path);
    } else {
      collect(path, kept);
    }
  }
  if (!candidates.size) return [];
  const routes = join(src, "routes");
  const removedRoutes = new Set(removed);
  for (const file of routeFiles(routes)) {
    const path = join(routes, file);
    collect(path, removedRoutes.has(path) ? owned : kept);
  }
  const imports = new Map([...candidates].map(([key, path]) => [key, viewReferences(src, path)]));
  const modulePrefix = join(src, "modules", module);
  const moduleUsers = new Set<string>();
  const tests = new Set<string>();
  for (const [key, refs] of imports) {
    if (refs.some(ref => ref === modulePrefix || ref.startsWith(modulePrefix + sep))) {
      moduleUsers.add(key);
    } else if (!owned.has(key)) {
      // Unowned pages survive even when no native route imports them.
      if (/\.(?:test|spec)$/.test(key)) tests.add(key);
      else kept.add(key);
    }
  }

  // Include all surviving dependencies, even across cycles. A test only
  // follows a removed view while the view itself is still being removed.
  let previousSize: number;
  do {
    previousSize = kept.size;
    for (const key of kept) {
      if (moduleUsers.has(key)) {
        throw new Error(`Shared view ${key} still imports ${module}. Move the dependency before removal.`);
      }
      for (const ref of imports.get(key) ?? []) kept.add(ref);
    }
    for (const key of tests) {
      const followsRemoval = imports.get(key)!.some(ref =>
        candidates.has(ref) && !kept.has(ref) && (owned.has(ref) || moduleUsers.has(ref))
      );
      if (!followsRemoval) kept.add(key);
    }
  } while (kept.size !== previousSize);
  return [...candidates].filter(([key]) => !kept.has(key)).map(([, path]) => path);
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
  return [...paths, ...retainedViews(src, target, module, paths)];
}
