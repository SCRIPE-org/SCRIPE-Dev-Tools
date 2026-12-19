import { afterEach, describe, expect, it } from "vitest";
import { existsSync, mkdtempSync, mkdirSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { newPageCommand } from "../src/commands/codegen.js";
import { createNamingContext } from "../src/utils/naming.js";
import { wireFrontendEnv } from "../src/generators/backend/module-wirers.js";
import { unwireFrontendEnv } from "../src/commands/remove-module-unwire.js";
import { scanRoutes } from "../src/utils/scanner.js";
import { buildFrontendRouteOwnershipMap, scanFrontendFeature } from "../src/commands/arch-check-scanner.js";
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

  it("writes only a native route and leaves the typed tree to Vite", async () => {
    fixture();
    await newPageCommand("billing/[id]", { dryRun: true }, root);
    expect(existsSync(join(root, "src"))).toBe(false);
    await newPageCommand("billing/[id]", { permission: "Billing.View" }, root);
    const source = readFileSync(join(root, "src/routes/_modules/billing/$id/index.tsx"), "utf8");
    expect(source).toContain('createFileRoute("/_modules/billing/$id/")');
    expect(source).toContain('<PermissionGate permission="Billing.View">');
    expect(existsSync(join(root, "src/app"))).toBe(false);
    expect(existsSync(join(root, "src/routeTree.gen.ts"))).toBe(false);
  });

  it("rejects duplicate grouped URLs, leaf files and equivalent parameters before writing", async () => {
    fixture();
    put("src/routes/_modules/_workspace-crm/crm/index.tsx", "existing");
    put("src/routes/_modules/_workspace-crm/crm/$id.tsx");
    put("src/routes/_modules/venues.tsx");
    put("src/routes/_modules.books.$tag.tsx");
    for (const route of ["crm", "CRM", "crm/[partyId]", "venues", "books/[name]"]) {
      await expect(newPageCommand(route, {}, root)).rejects.toThrow(/Page already exists/);
    }
    expect(existsSync(join(root, "src/routes/_modules/crm"))).toBe(false);
    expect(readFileSync(join(root, "src/routes/_modules/_workspace-crm/crm/index.tsx"), "utf8")).toBe("existing");
    expect(scanRoutes(join(root, "src/routes"))).toEqual(["/books/$tag", "/crm", "/crm/$id", "/venues"]);
  });

  it("uses the public path for feature ownership below pathless layouts", () => {
    fixture();
    put("src/modules/billing/di.ts");
    put("src/modules/billing/invoice/src/presentation/views/ListView.tsx", "export const View = 1;");
    put("src/routes/_modules/_workspace/billing/invoices/$id.tsx",
      'const View = dynamic(() => import("@modules/billing/invoice/src/presentation/views/ListView"));');
    const map = buildFrontendRouteOwnershipMap(root);
    expect(map.get("billing::invoice")?.[0].route).toBe("/billing/invoices");
  });

  it("does not scaffold a second frontend inside a nested tools checkout", async () => {
    fixture();
    put("SCRIPE-Frontend/src/routes/__root.tsx");
    const nested = join(root, "SCRIPE-Dev-Tools", "SCRIPE-Frontend");
    await expect(newPageCommand("reports", {}, nested)).rejects.toThrow(/workspace root/);
    expect(existsSync(nested)).toBe(false);
  });

  it("excludes type-only View imports without hiding eager mixed imports", () => {
    fixture();
    const dir = "src/modules/billing/invoice/src";
    put(dir + "/presentation/views/ListView.tsx");
    const file = "src/routes/_modules/billing/invoices.tsx";
    const view = "@modules/billing/invoice/src/presentation/views/ListView";
    const findings = () => scanFrontendFeature(join(root, dir), "invoice", "billing", "standard")
      .filter(finding => finding.rule.startsWith("FE-022"));
    put(file, `import type { Props } from "${view}";\nimport { type State } from "${view}";\nconst View = dynamic(() => import("${view}"));`);
    expect(findings()).toHaveLength(0);
    put(file, `import { type Props, ListView } from "${view}";\nconst View = dynamic(() => import("${view}"));`);
    expect(findings()).toHaveLength(1);
  });

  it("rejects reserved TanStack segments before creating any folders", async () => {
    fixture();
    for (const route of ["-ignored", "_layout", "crm/-ignored", "crm/_layout", "crm/index", "crm/route"]) {
      await expect(newPageCommand(route, {}, root)).rejects.toThrow(/non-reserved/);
    }
    expect(existsSync(join(root, "src"))).toBe(false);
  });

  it("writes VITE_ API mappings and removes both generations without duplicate entries", () => {
    fixture();
    const naming = createNamingContext("Gadget");
    const factory = "src/core/services/api-factory.ts";
    const read = (name: string) => readFileSync(join(root, name), "utf8");
    const base = "const ENV_MAP = {\n  // ── Add new modules below this line ──\n  OTHER: process.env.VITE_OTHER_API_URL,\n};";
    put(factory, base);
    put(".env", "NEXT_PUBLIC_GADGET_API_URL = http://localhost:5099/api\n");
    for (let i = 0; i < 2; i++) wireFrontendEnv(root, naming, 5035);
    expect(read(factory).match(/GADGET: process\.env\.VITE_GADGET_API_URL/g)).toHaveLength(1);
    expect(read(".env.example")).toContain("VITE_GADGET_API_URL=http://localhost:5035/api");
    expect(read(".env")).toBe("NEXT_PUBLIC_GADGET_API_URL = http://localhost:5099/api\n");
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
    put("vite.config.ts", 'const env = { NODE_ENV: "production" }; export default { define: { "process.env": JSON.stringify(env) } }');
    expect(issues()).toHaveLength(0);
    put("vite.config.ts", 'const env = loadEnv(mode, root, ""); export default { define: { "process.env": JSON.stringify(env) } }');
    expect(issues()).toHaveLength(1);
    put("src/client.ts", 'import.meta.env.VITE_CLIENT_SECRET;\nprocess.env["NEXT_PUBLIC_PASSWORD"];');
    put("vite.config.ts", "export default { build: { sourcemap: 'inline' } }");
    expect(issues()).toHaveLength(3);
    put("vite.config.ts", 'export default { define: { "process.env": JSON.stringify(process.env) } }');
    expect(issues()).toHaveLength(3);
  });
});
