import { afterEach, describe, expect, it } from "vitest";
import { existsSync, mkdtempSync, mkdirSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { newPageCommand } from "../src/commands/codegen.js";
import { createNamingContext } from "../src/utils/naming.js";
import { wireFrontendEnv } from "../src/generators/backend/module-wirers.js";
import { unwireFrontendEnv } from "../src/commands/remove-module-unwire.js";
import { moduleRoutePaths } from "../src/utils/frontend-routes.js";
import { buildDevInvocation } from "../src/registrars/build-dev.js";
import { buildDevAllLaunchSpecs } from "../src/commands/dev-all.js";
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
    expect(source).not.toContain("use client");
    expect(existsSync(join(root, "src/routeTree.gen.ts"))).toBe(false);
  });

  it("rejects duplicate grouped URLs, leaf files and equivalent parameters before writing", async () => {
    fixture();
    put("src/routes/_modules/_workspace-crm/crm/index.tsx", "existing");
    put("src/routes/_modules/_workspace-crm/crm/$id.tsx");
    put("src/routes/_modules/venues.tsx");
    put("src/routes/_modules.books.$tag.tsx");
    for (const route of ["crm", "CRM", "crm/[contactId]", "venues", "books/[name]"]) {
      await expect(newPageCommand(route, {}, root)).rejects.toThrow(/Page already exists/);
    }
    expect(existsSync(join(root, "src/routes/_modules/crm"))).toBe(false);
    expect(readFileSync(join(root, "src/routes/_modules/_workspace-crm/crm/index.tsx"), "utf8")).toBe("existing");
    expect(scanRoutes(join(root, "src/routes"))).toEqual(["/books/$tag", "/crm", "/crm/$id", "/venues"]);
  });

  it("adds an index below the matching parent layout without replacing a page", async () => {
    fixture();
    const layout = 'export const Route = createFileRoute("/_modules/reports")({ component: () => <Outlet /> });';
    put("src/routes/_modules/reports/route.tsx", layout);
    await newPageCommand("reports", {}, root);
    expect(readFileSync(join(root, "src/routes/_modules/reports/route.tsx"), "utf8")).toBe(layout);
    expect(readFileSync(join(root, "src/routes/_modules/reports/index.tsx"), "utf8")).toContain('createFileRoute("/_modules/reports/")');
    await expect(newPageCommand("reports", {}, root)).rejects.toThrow(/already exists/);
    put("src/routes/_modules/users.tsx", 'export const Route = createFileRoute("/_modules/users")({ component: Outlet });');
    await newPageCommand("users", {}, root);
    expect(existsSync(join(root, "src/routes/_modules/users/index.tsx"))).toBe(true);
  });

  it("rejects non-nested aliases and protects pathless workspace layouts", async () => {
    fixture();
    put("src/routes/_modules/reports.tsx", "existing");
    put("src/routes/_modules/users_.tsx", "existing");
    put("src/routes/_modules/_workspace/billing/route.tsx", "export const Layout = () => <Outlet/>;");
    for (const path of ["reports_", "reports_/audit", "users", "billing"]) {
      await expect(newPageCommand(path, {}, root)).rejects.toThrow(/non-reserved|already exists/);
    }
    expect(existsSync(join(root, "src/routes/_modules/reports_"))).toBe(false);
  });

  it("plans only the selected module or feature across flat, nested and pathless route files", () => {
    fixture();
    const base = "src/routes/";
    const invoices = [
      "_modules/crm.invoices.tsx",
      "_modules.crm.invoices.$id.lazy.tsx",
      "_modules._workspace-crm.crm._protected.invoices.index.tsx",
      "_modules/_workspace-crm/crm/invoices/route.tsx",
      "_modules/crm/invoices/index.tsx",
      "_modules.crm/invoices/$id.tsx",
      "_modules/crm_.invoices.tsx",
    ];
    const routes = [
      ...invoices, "_modules.crm.tsx", "_modules/crm/index.tsx", "_modules/_workspace-crm/crm.tsx",
      "_modules/_workspace-crm/crm.lazy.tsx", "_modules/_workspace-crm/_nested/crm/index.tsx",
      "_modules/crm.invoice-summary.ts", "_modules.crm.invoices-old.tsx", "_modules/(admin)/crm.contacts.tsx",
    ];
    const untouched = [
      "_modules/crm-tools.tsx", "_modules/billing/crm.tsx", "_modules/_workspace-crm.tsx",
      "_modules/_workspace-crm/orders.tsx", "_modules.billing.crm.tsx", "_auth.crm.tsx",
      "crm.tsx", "_modules/crm/notes.md", "_modules/crm/-scratch.tsx", "_modules/crm/-draft/view.tsx",
      "_modules/crm/types.d.ts", "_modules/-crm.invoices.tsx", "_modules.crm.json",
    ];
    for (const path of [...routes, ...untouched]) put(base + path);
    const expected = (files: string[]) => files.map(path => join(root, base, path)).sort();
    expect(moduleRoutePaths(root, "crm").sort()).toEqual(expected(routes));
    expect(moduleRoutePaths(root, "crm", "invoices").sort()).toEqual(expected(invoices));
    expect(moduleRoutePaths(root, "missing")).toEqual([]);
  });

  it("finds fully flat routes when there is no _modules directory", async () => {
    fixture();
    const file = "src/routes/_modules._workspace-crm.crm.invoices.tsx";
    put(file);
    expect(moduleRoutePaths(root, "crm")).toEqual([join(root, file)]);
    expect(scanRoutes(join(root, "src/routes"))).toEqual(["/crm/invoices"]);
    await expect(newPageCommand("crm/invoices", {}, root)).rejects.toThrow(/already exists/);
  });

  it("includes retained flat and grouped module pages, their imports and tests only", () => {
    fixture();
    const app = "src/shell/modules/";
    const retained = "workspace-hrms/hrms/";
    const route = "src/routes/_modules/hrms/index.tsx";
    put(route, 'import Page from "@/shell/modules/workspace-hrms/hrms/HrmsPage";');
    put(app + retained + "HrmsPage.tsx", 'import { View } from "@/modules/hrms/hrms/overview/src/View";');
    put(app + retained + "__tests__/HrmsPage.test.tsx", 'import Page from "../HrmsPage";');
    put("src/routes/_modules/hrms/jobs.tsx", 'import { redirectPage } from "@/shell/modules/workspace-hrms/hrms/jobs/redirect";');
    put(app + retained + "jobs/redirect.ts");
    put("src/shell/__tests__/RouteParity.test.ts", 'import { redirectPage } from "../modules/workspace-hrms/hrms/jobs/redirect";');
    put(app + retained + "notes.md");
    put(app + retained + "theme.css");
    put(app + retained + "helper.ts");
    put(app + retained + "UnrelatedPage.tsx");
    put(app + "workspace-hrms/Loading.tsx");
    put(app + "hrms-admin/HrmsAdminPage.tsx");
    put(app + "crm/CrmPage.tsx", 'const View = dynamic(() => import("@modules/crm/core/src/presentation/views/View"));');
    put(app + "crm/invoices/InvoicesPage.tsx", 'import { Invoice } from "@modules/crm/invoice/src/View";');
    put(app + "crm/notes.ts");
    const expected = (...paths: string[]) => paths.map(path => join(root, path)).sort();
    expect(moduleRoutePaths(root, "hrms").sort()).toEqual(expected(
      route, "src/routes/_modules/hrms/jobs.tsx", app + retained + "HrmsPage.tsx", app + retained + "__tests__/HrmsPage.test.tsx"
    ));
    expect(moduleRoutePaths(root, "crm").sort()).toEqual(expected(app + "crm/CrmPage.tsx", app + "crm/invoices/InvoicesPage.tsx"));
    expect(moduleRoutePaths(root, "crm", "invoices")).toEqual(expected(app + "crm/invoices/InvoicesPage.tsx"));
  });

  it("limits native route removal to owned grouped shell files and leaves unrelated views alone", () => {
    fixture();
    const route = "src/routes/_modules/crm/accounts/$id.tsx";
    const page = "src/shell/modules/workspace-crm/crm/accounts/detail-id/Loading.tsx";
    put(route, 'import Loading from "@/shell/modules/workspace-crm/crm/accounts/detail-id/Loading";');
    put(page, "export default function Loading() { return null; }");
    put("src/shell/modules/workspace-crm/Loading.tsx");
    put("src/shell/modules/workspace-crm/crm/accounts/UnrelatedPage.tsx");
    expect(moduleRoutePaths(root, "crm", "accounts").sort()).toEqual([join(root, route), join(root, page)].sort());
  });

  it("preserves retained boundaries used by surviving native routes", () => {
    fixture();
    const route = "src/routes/_modules.crm.tsx";
    put(route, 'import Loading from "@/shell/modules/crm/Loading";');
    put("src/routes/_modules/accounts.tsx", 'import Loading from "../../shell/modules/crm/Loading";');
    put("src/shell/modules/crm/Loading.tsx", "export default function Loading() { return null; }");
    expect(moduleRoutePaths(root, "crm")).toEqual([join(root, route)]);
  });

  it("blocks removal if a surviving route still needs a module-dependent retained view", () => {
    fixture();
    put("src/routes/_modules/accounts.tsx", 'import Layout from "@/shell/modules/crm/Layout";');
    put("src/shell/modules/crm/Layout.tsx", 'import Page from "./CrmPage";');
    put("src/shell/modules/crm/CrmPage.tsx", 'import { View } from "@modules/crm/core/src/presentation/views/View";');
    expect(() => moduleRoutePaths(root, "crm")).toThrow(/Shared view .* still imports crm/);
  });

  it("blocks removal when an unowned page needs a removed module through a candidate", () => {
    fixture();
    put("src/routes/_modules.crm.tsx", 'import Page from "@/shell/modules/crm/CrmPage";');
    put("src/shell/modules/crm/UnrelatedPage.tsx", 'import Page from "./CrmPage";');
    put("src/shell/modules/crm/CrmPage.tsx", 'import { View } from "@modules/crm/core/src/View";');
    expect(() => moduleRoutePaths(root, "crm")).toThrow(/Shared view .*CrmPage still imports crm/);
  });

  it("preserves indirect and cyclic dependencies of surviving candidates and their tests", () => {
    fixture();
    const route = "src/routes/_modules.crm.tsx";
    put(route, 'import Loading from "@/shell/modules/crm/Loading";');
    put("src/shell/modules/crm/UnrelatedPage.tsx", 'import Layout from "./Layout";');
    put("src/shell/modules/crm/Layout.tsx", 'import Loading from "./Loading";');
    put("src/shell/modules/crm/Loading.tsx", 'import Layout from "./Layout";');
    put("src/shell/modules/crm/__tests__/Loading.spec.ts", 'import Loading from "../Loading";');
    expect(moduleRoutePaths(root, "crm")).toEqual([join(root, route)]);
  });

  it("uses the Vite script port for both development launchers and respects overrides", () => {
    fixture();
    put("package.json", JSON.stringify({ scripts: { dev: "vite --port 3100" } }));
    for (const [port, expected] of [[undefined, "3100"], ["3111", "3111"]] as const) {
      const frontend = buildDevInvocation("frontend", { port }, {}, root);
      const all = buildDevAllLaunchSpecs({ port }, root);
      expect(frontend.port).toBe(expected);
      expect(frontend.env.PORT).toBe(expected);
      expect(all.fePort).toBe(expected);
      expect(frontend.command).toBe("pnpm " + all.feArgs.join(" "));
      if (!port) expect(frontend.command).toBe("pnpm run dev --strictPort");
    }
    put(".env.local", "PORT=3200\n");
    expect(buildDevInvocation("frontend", {}, {}, root).port).toBe("3200");
    expect(buildDevAllLaunchSpecs({}, root).fePort).toBe("3200");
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

  it("recognizes native Vite splitting and honors an explicit opt-out", () => {
    fixture();
    const dir = "src/modules/billing/invoice/src";
    put(dir + "/presentation/views/ListView.tsx");
    put("src/routes/_modules/billing/invoices.tsx", 'import { ListView } from "@modules/billing/invoice/src/presentation/views/ListView"; export const Route = createFileRoute("/_modules/billing/invoices")({ component: ListView });');
    const findings = () => scanFrontendFeature(join(root, dir), "invoice", "billing", "standard")
      .filter(finding => finding.rule.startsWith("FE-022"));
    put("tsr.config.json", JSON.stringify({ autoCodeSplitting: true }));
    expect(findings()).toHaveLength(1);
    const plugin = 'import { tanstackRouter } from "@tanstack/router-plugin/vite";';
    put("vite.config.ts", plugin + 'export default {plugins:[tanstackRouter()]};');
    expect(findings()).toHaveLength(0);
    put("vite.config.ts", plugin + 'export default {plugins:[tanstackRouter({autoCodeSplitting:false})]};');
    expect(findings()).toHaveLength(1);
  });

  it("only accepts automatic splitting that includes the page component", () => {
    fixture();
    const dir = "src/modules/billing/invoice/src";
    put(dir + "/presentation/views/ListView.tsx");
    put("src/routes/_modules/billing/invoices.tsx", 'import { ListView } from "@modules/billing/invoice/src/presentation/views/ListView"; export const Route = createFileRoute("/_modules/billing/invoices")({ component: ListView });');
    const findings = () => scanFrontendFeature(join(root, dir), "invoice", "billing", "standard")
      .filter(finding => finding.rule.startsWith("FE-022"));
    const plugin = 'import { tanstackRouter } from "@tanstack/router-plugin/vite";';
    put("tsr.config.json", JSON.stringify({ autoCodeSplitting: true }));
    for (const behavior of ["[]", '[["loader"], ["errorComponent"]]']) {
      put("vite.config.ts", plugin + `export default {plugins:[tanstackRouter({codeSplittingOptions:{defaultBehavior:${behavior}}})]};`);
      expect(findings()).toHaveLength(1);
    }
    put("vite.config.ts", plugin + "export default {plugins:[tanstackRouter({codeSplittingOptions: {defaultBehavior: [['loader'], ['component', 'errorComponent']],},})]};");
    expect(findings()).toHaveLength(0);
  });

  it("honors per-route codeSplitGroupings before global defaults only when splitting is enabled", () => {
    fixture();
    const dir = "src/modules/billing/invoice/src";
    put(dir + "/presentation/views/ListView.tsx");
    const findings = (groups: string) => {
      put("src/routes/_modules/billing/invoices.tsx",
        'import { ListView } from "@modules/billing/invoice/src/presentation/views/ListView";' +
        'export const Route = createFileRoute("/_modules/billing/invoices")({component: ListView, codeSplitGroupings: ' + groups + '});');
      return scanFrontendFeature(join(root, dir), "invoice", "billing", "standard")
        .filter(finding => finding.rule.startsWith("FE-022"));
    };
    const plugin = 'import { tanstackRouter } from "@tanstack/router-plugin/vite";';
    put("vite.config.ts", plugin + 'export default {plugins:[tanstackRouter({autoCodeSplitting:true})]};');
    expect(findings("[]")).toHaveLength(1);
    expect(findings('[["loader"]]')).toHaveLength(1);
    put("vite.config.ts", plugin + 'export default {plugins:[tanstackRouter({autoCodeSplitting:true,codeSplittingOptions:{defaultBehavior:[]}})]};');
    expect(findings("[['component']]")).toHaveLength(0);
    put("vite.config.ts", plugin + 'export default {plugins:[tanstackRouter({autoCodeSplitting:false})]};');
    expect(findings("[['component']]")).toHaveLength(1);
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
    expect(read(".env")).toBe("VITE_GADGET_API_URL = http://localhost:5099/api\n");
    unwireFrontendEnv(root, naming);
    expect(read(factory)).toBe(base);
    expect(read(".env.example")).not.toContain("GADGET_API_URL");
    expect(read(".env")).toBe("");
  });

  it("does not treat comments or other modules as active environment entries", () => {
    fixture();
    const naming = createNamingContext("Gadget");
    put(".env", "# VITE_GADGET_API_URL=example\nexport NEXT_PUBLIC_GADGET_API_URL='kept'\nVITE_OTHER_API_URL=other\n");
    wireFrontendEnv(root, naming, 5035);
    expect(readFileSync(join(root, ".env"), "utf8")).toContain("export VITE_GADGET_API_URL='kept'");
    unwireFrontendEnv(root, naming);
    expect(readFileSync(join(root, ".env"), "utf8")).toBe("# VITE_GADGET_API_URL=example\nVITE_OTHER_API_URL=other\n");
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
