import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { validatePortNumber } from "./runner.js";

/** Match Studio's frontend port and keep browser, Vite and PORT in sync. */
export function frontendDevLaunch(root: string | undefined, override?: string) {
  let configured: string | undefined;
  let scriptPort: string | undefined;
  if (root) {
    for (const name of [".env.local", ".env"]) {
      const file = join(root, name);
      if (existsSync(file)) configured = readFileSync(file, "utf8").match(/^PORT=(\d+)/m)?.[1];
      if (configured) break;
    }
    const pkg = join(root, "package.json");
    if (existsSync(pkg)) {
      const script = JSON.parse(readFileSync(pkg, "utf8")).scripts?.dev ?? "";
      scriptPort = script.match(/(?:^|\s)--port(?:=|\s+)(\d+)(?=\s|$)/)?.[1];
    }
  }
  const port = validatePortNumber(override || configured || scriptPort || "3000", "-p/--port");
  const args = ["run", "dev"];
  if (port !== scriptPort) args.push("--port", port);
  args.push("--strictPort");
  return { port, args };
}
