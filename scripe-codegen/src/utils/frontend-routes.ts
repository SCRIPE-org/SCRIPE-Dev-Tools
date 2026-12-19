/** Convert SCRIPE CLI parameter syntax to native TanStack file segments. */
export function nativeRoutePath(route: string): string {
  const parts = route.split("/");
  if (!parts.every(part =>
    /^(?:[A-Za-z0-9][\w-]*|\[\w+\]|\$\w+)$/.test(part) && !part.endsWith("_") && !part.endsWith("_]") && !["index", "route"].includes(part)
  )) throw new Error("Expected non-reserved path segments such as reports/invoices/[id]");
  return parts.map(part => part.replace(/^\[(\w+)\]$/, (_, key) => "$" + key)).join("/");
}
