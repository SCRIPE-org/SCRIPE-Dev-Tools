import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, mkdirSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { Command } from "commander";
import { registerFrontendRouteHooks } from "../src/registrars/index.js";
import { assertFrontendBuild } from "../src/commands/start.js";
import { scanFrontendSecurityGates } from "../src/commands/arch-check-security-rules.js";

describe("operations frontend", () => {
  let root: string;
  const put = (path: string, text = "") => {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  };
  const fixture = () => root = mkdtempSync(join(tmpdir(), "scripe-vite-"));
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it("requires both host and complete client assets", () => {
    fixture();
    put("dist/index.html", '<script src="/assets/main.js"></script><link href="/assets/base.css">');
    expect(() => assertFrontendBuild(root)).toThrow(/host/);
    put("build-server/host.mjs");
    put("dist/assets/main.js");
    expect(() => assertFrontendBuild(root)).toThrow(/assets/);
    put("dist/assets/base.css");
    expect(() => assertFrontendBuild(root)).not.toThrow();
  });

  it("refreshes and checks page wrappers after writes only", async () => {
    fixture();
    const program = new Command();
    registerFrontendRouteHooks(program, () => root);
    put("build-tools/generate-routes.mjs", 'import { appendFileSync } from "node:fs"; appendFileSync("trace", process.argv[2] ?? "generate");');
    program.command("new-page").option("--dry-run").action(opts => {
      if (!opts.dryRun) put("src/app/(modules)/invoices/[id]/page.tsx");
    });
    for (const args of [["--dry-run"], [], []]) await program.parseAsync(["new-page", ...args], { from: "user" });
    expect(readFileSync(join(root, "trace"), "utf8")).toBe("generate--check");
  });

  it("checks both public prefixes, production maps and environment exposure", () => {
    fixture();
    const issues = () => scanFrontendSecurityGates(root, { rules: ["FE-035"] });
    put("src/client.ts", "const url = import.meta.env.VITE_API_URL");
    put("vite.config.ts", "export default { build: { sourcemap: false } }");
    expect(issues()).toHaveLength(0);
    put("src/client.ts", 'import.meta.env.VITE_CLIENT_SECRET;\nprocess.env["NEXT_PUBLIC_PASSWORD"];');
    put("vite.config.ts", "export default { build: { sourcemap: 'inline' } }");
    expect(issues()).toHaveLength(3);
    put("vite.config.ts", 'export default { define: { "process.env": JSON.stringify(process.env) } }');
    expect(issues()).toHaveLength(3);
  });
});
