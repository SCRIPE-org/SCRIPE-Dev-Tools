import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, mkdirSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { createNamingContext } from "../src/utils/naming.js";
import { wireFrontendEnv } from "../src/generators/backend/module-wirers.js";
import { unwireFrontendEnv } from "../src/commands/remove-module-unwire.js";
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

  it("writes VITE_ API mappings and removes both generations without duplicate entries", () => {
    fixture();
    const naming = createNamingContext("Gadget");
    const factory = "src/core/services/api-factory.ts";
    const read = (name: string) => readFileSync(join(root, name), "utf8");
    const base = "const ENV_MAP = {\n  // ── Add new modules below this line ──\n  OTHER: process.env.VITE_OTHER_API_URL,\n};";
    put(factory, base);
    put(".env", "NEXT_PUBLIC_GADGET_API_URL=http://localhost:5099/api\n");
    for (let i = 0; i < 2; i++) wireFrontendEnv(root, naming, 5035);
    expect(read(factory).match(/GADGET: process\.env\.VITE_GADGET_API_URL/g)).toHaveLength(1);
    expect(read(".env.example")).toContain("VITE_GADGET_API_URL=http://localhost:5035/api");
    expect(read(".env")).toBe("NEXT_PUBLIC_GADGET_API_URL=http://localhost:5099/api\n");
    unwireFrontendEnv(root, naming);
    expect(read(factory)).toBe(base);
    expect(read(".env.example")).not.toContain("GADGET_API_URL");
    expect(read(".env")).toBe("");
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
