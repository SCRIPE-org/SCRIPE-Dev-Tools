import { existsSync, readdirSync } from "node:fs";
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
      if (url && key(url) === key("/" + native)) {
        throw new Error(`Page already exists for /${route}: src/routes/${file}`);
      }
    }
  }
  return native;
}
