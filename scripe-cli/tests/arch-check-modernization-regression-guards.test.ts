/**
 * Regression test suite for permanent SCRIPE-786 modernization gates:
 * - FE-048: Tailwind v4 source("../") scope guard on src/shell/globals.css
 * - FE-049: UX-DEC-01 zero-full-page-spinner regression guard across views, layouts, pages, and guards
 * - FE-050: V07.1 S05 Amendment A record/row action menu presentation-mode prohibition
 * - FE-051: SCRIPE-832 route lifecycle contract guard (app-route-manifest.ts & src/proxy.ts)
 */

import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { dirname, join } from "path";
import { afterEach, describe, expect, it } from "vitest";
import { scanFrontendSecurityGates } from "../src/commands/arch-check-security-rules.js";

const tempDirs: string[] = [];

function createFrontendFixture(): string {
  const root = mkdtempSync(join(tmpdir(), "scripe-fe-modernization-"));
  tempDirs.push(root);
  return root;
}

function writeFixture(root: string, relPath: string, content: string): string {
  const fullPath = join(root, relPath);
  mkdirSync(dirname(fullPath), { recursive: true });
  writeFileSync(fullPath, content, "utf-8");
  return fullPath;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("FE-048: Tailwind v4 Source Scope Guard", () => {
  it("allows source(\"../\") and narrower paths inside src/", () => {
    const root = createFrontendFixture();
    writeFixture(root, "src/shell/globals.css", '@import "tailwindcss" source("../");\n@import "tw-animate-css";\n');
    expect(scanFrontendSecurityGates(root, { rules: ["FE-048"] })).toHaveLength(0);

    writeFixture(root, "src/shell/globals.css", "@import 'tailwindcss' layer(base) source(\"../modules\");\n");
    expect(scanFrontendSecurityGates(root, { rules: ["FE-048"] })).toHaveLength(0);

    writeFixture(root, "src/shell/globals.css", '@import "tailwindcss" source(none);\n@source "../modules";\n');
    expect(scanFrontendSecurityGates(root, { rules: ["FE-048"] })).toHaveLength(0);

    writeFixture(root, "src/shell/globals.css", '@import "tailwindcss" source("../..cache");\n');
    expect(scanFrontendSecurityGates(root, { rules: ["FE-048"] })).toHaveLength(0);
  });

  it("blocks unscoped @import, url() import, root-escaping source(), and widening @source", () => {
    const root = createFrontendFixture();
    writeFixture(root, "src/shell/globals.css", '/* @import "tailwindcss" source("../"); */\n@import "tailwindcss";\n');
    const unscopedHits = scanFrontendSecurityGates(root, { rules: ["FE-048"] });
    expect(unscopedHits).toHaveLength(1);
    expect(unscopedHits[0].severity).toBe("critical");
    expect(unscopedHits[0].rule).toContain("FE-048");
    expect(unscopedHits[0].line).toBe(2);

    writeFixture(root, "src/shell/globals.css", '@import url("tailwindcss");\n');
    expect(scanFrontendSecurityGates(root, { rules: ["FE-048"] })).toHaveLength(1);

    writeFixture(root, "src/shell/globals.css", '@import "tailwindcss" source("../../");\n');
    const escapedHits = scanFrontendSecurityGates(root, { rules: ["FE-048"] });
    expect(escapedHits).toHaveLength(1);
    expect(escapedHits[0].severity).toBe("critical");
    expect(escapedHits[0].message).toContain("escapes src/");

    writeFixture(root, "src/shell/globals.css", '@import "tailwindcss" source("../");\n@source "../../docs";\n');
    const wideSourceHits = scanFrontendSecurityGates(root, { rules: ["FE-048"] });
    expect(wideSourceHits).toHaveLength(1);
    expect(wideSourceHits[0].message).toContain("@source");
  });

  it("scans all src/**/*.css files beyond shell/globals.css for unscoped imports and escaping @source", () => {
    const root = createFrontendFixture();
    writeFixture(root, "src/shell/other.css", '@import "tailwindcss" source("../");\n');
    writeFixture(
      root,
      "src/modules/crm/styles.css",
      '@import "tailwindcss";\n@source "../../../docs";\n'
    );
    const hits = scanFrontendSecurityGates(root, { rules: ["FE-048"] });
    expect(hits).toHaveLength(2);
    expect(hits.every((v) => v.severity === "critical" && v.file?.replace(/\\/g, "/").endsWith("src/modules/crm/styles.css"))).toBe(true);
    expect(hits.some((v) => v.message.includes("modules/crm/styles.css") && v.message.includes("Unscoped"))).toBe(true);
    expect(hits.some((v) => v.message.includes("modules/crm/styles.css") && v.message.includes("@source"))).toBe(true);

    // Module-scoped filtering still scans sibling module CSS without needing shell/globals.css
    const crmOnlyHits = scanFrontendSecurityGates(root, { rules: ["FE-048"], modules: ["crm"] });
    expect(crmOnlyHits).toHaveLength(2);
  });

  it("discovers readable in-root symlinked stylesheets in FE-048 without looping on cycles", () => {
    const root = createFrontendFixture();
    const sharedDir = join(root, "shared-styles");
    const targetCss = writeFixture(root, "shared-styles/theme.css", '@import "tailwindcss";\n');
    mkdirSync(join(root, "src", "shell"), { recursive: true });
    let created = false;
    try {
      symlinkSync(targetCss, join(root, "src", "shell", "linked-theme.css"), "file");
      symlinkSync(sharedDir, join(root, "src", "shell", "linked-dir"), "junction");
      created = true;
    } catch {
      // Unprivileged Windows environments without Developer Mode cannot create file symlinks
    }
    if (!created) return;
    const hits = scanFrontendSecurityGates(root, { rules: ["FE-048"] });
    expect(hits.length).toBeGreaterThanOrEqual(1);
    expect(hits.every((v) => v.severity === "critical" && v.rule.startsWith("FE-048:"))).toBe(true);
  });

  it("honors rule-scoped @arch-exception FE-048 and skips unrelated css", () => {
    const root = createFrontendFixture();
    writeFixture(
      root,
      "src/shell/globals.css",
      '/* @arch-exception FE-048: intentional test fixture */\n@import "tailwindcss";\n'
    );
    expect(scanFrontendSecurityGates(root, { rules: ["FE-048"] })).toHaveLength(0);
  });
});

describe("FE-049: Zero Full-Page Spinner Regression Guard (UX-DEC-01)", () => {
  it("flags non-inline spinners in layouts, pages, guards, and views plus fullHeight/legacy loaders anywhere", () => {
    const root = createFrontendFixture();
    writeFixture(
      root,
      "src/shell/modules/orders/layout.tsx",
      "export default function OrdersLayout() { return <LoadingSpinner />; }\n"
    );
    writeFixture(
      root,
      "src/core/ui/layout/shared/AuthGuard.tsx",
      "export function AuthGuard() { return <LoadingSpinner size=\"md\" />; }\n"
    );
    writeFixture(
      root,
      "src/modules/sales/orders/src/presentation/views/OrdersView.tsx",
      "export function OrdersView() { return <LoadingSpinner size=\"lg\" />; }\n"
    );
    writeFixture(
      root,
      "src/modules/sales/orders/src/presentation/views/nested/OrdersView.tsx",
      "export function OrdersView() { return <LoadingSpinner />; }\n"
    );
    writeFixture(
      root,
      "src/core/ui/layout/shared/route-guard.tsx",
      "export function RouteGuard() { return <LoadingSpinner />; }\n"
    );
    writeFixture(
      root,
      "src/modules/sales/orders/src/presentation/components/OrdersPanel.tsx",
      "export function OrdersPanel() { return <LoadingSpinner fullHeight />; }\n"
    );
    writeFixture(
      root,
      "src/modules/sales/orders/src/presentation/components/DynamicPanel.tsx",
      "export function DynamicPanel({ busy }: { busy: boolean }) { return <LoadingSpinner fullHeight={busy} />; }\n"
    );
    writeFixture(
      root,
      "src/shell/account/Layout.tsx",
      "export default function AccountLayout() { return <LoadingSpinner />; }\n"
    );
    writeFixture(
      root,
      "src/shell/modules/workspace-hrms/hrms/HrmsPage.tsx",
      "export default function HrmsPage() { return <LoadingSpinner />; }\n"
    );
    writeFixture(
      root,
      "src/shell/modules/pending/AuthPending.tsx",
      "export default function AuthPending() { return <LoadingSpinner />; }\n"
    );
    writeFixture(
      root,
      "src/routes/_modules/orders.tsx",
      "export function OrdersRoute() { return <LoadingSpinner />; }\n"
    );
    writeFixture(
      root,
      "src/modules/sales/orders/src/presentation/components/LegacyRouteMask.tsx",
      "export function LegacyRouteMask() { return <FullPageLoader />; }\n"
    );

    const hits = scanFrontendSecurityGates(root, { rules: ["FE-049"] });
    expect(hits).toHaveLength(12);
    expect(hits.every((v) => v.severity === "critical" && v.rule.startsWith("FE-049:"))).toBe(true);

    const fe045RouteHits = scanFrontendSecurityGates(root, { rules: ["FE-045"] });
    const fe045Files = fe045RouteHits.map((v) => v.file?.replace(/\\/g, "/") ?? "");
    expect(fe045Files.some((f) => f.endsWith("src/routes/_modules/orders.tsx"))).toBe(true);
    expect(fe045Files.some((f) => f.endsWith("src/shell/modules/pending/AuthPending.tsx"))).toBe(true);
  });

  it("FE-035 flags array-form envPrefix exposing SCRIPE_ or empty prefix in vite.config.ts", () => {
    const root = createFrontendFixture();
    writeFixture(
      root,
      "vite.config.ts",
      'export default { envPrefix: ["VITE_", "SCRIPE_"] };\n'
    );
    expect(scanFrontendSecurityGates(root, { rules: ["FE-035"] })).toHaveLength(1);
    writeFixture(
      root,
      "vite.config.ts",
      'export default { envPrefix: ["VITE_"] };\n'
    );
    expect(scanFrontendSecurityGates(root, { rules: ["FE-035"] })).toHaveLength(0);
  });

  it("allows inline spinners, fullHeight={false}, upload field size=\"sm\", skeleton layouts, and scoped exceptions", () => {
    const root = createFrontendFixture();
    writeFixture(
      root,
      "src/modules/sales/orders/src/presentation/views/OrdersView.tsx",
      "export function OrdersView() { return <LoadingSpinner size=\"inline\" showText={false} />; }\n"
    );
    writeFixture(
      root,
      "src/modules/sales/orders/src/presentation/components/InlinePanel.tsx",
      "export function InlinePanel() { return <LoadingSpinner fullHeight={false} />; }\n"
    );
    writeFixture(
      root,
      "src/core/ui/image-upload-field.tsx",
      "export function ImageUploadField() { return <LoadingSpinner size=\"sm\" showText={false} />; }\n"
    );
    writeFixture(
      root,
      "src/core/ui/loading-spinner.tsx",
      "export function LoadingSpinner() { return <LoadingSpinner fullHeight />; }\n"
    );
    writeFixture(
      root,
      "src/shell/modules/billing/index.tsx",
      "// @arch-exception FE-049: temporary migration bridge\nexport default function BillingPage() { return <LoadingSpinner />; }\n"
    );
    writeFixture(
      root,
      "src/shell/modules/orders/Loading.tsx",
      "export default function OrdersLoading() { return <LoadingRegion><Skeleton /></LoadingRegion>; }\n"
    );

    expect(scanFrontendSecurityGates(root, { rules: ["FE-049"] })).toHaveLength(0);
  });
});

describe("FE-050: Record Action Menu Presentation-Mode Prohibition (V07.1 S05 Amendment A)", () => {
  it("flags English, Arabic, and action-descriptor presentation-mode switchers", () => {
    const root = createFrontendFixture();
    writeFixture(
      root,
      "src/modules/crm/leads/src/presentation/components/LeadRowMenu.tsx",
      [
        "export const actions = [",
        '  { id: "open-in-side-sheet", label: "Open in Side Sheet" },',
        '  { label: "Open in Split View" },',
        '  { label: "Open in Full Page" },',
        '  { label: "فتح في لوحة جانبية" },',
        '  { label: "عرض في لوحة جانبية" },',
        '  { label: "تحرير في عرض منقسم" },',
        '  { label: "تبديل إلى صفحة كاملة" },',
        '  { label: "تشغيل في صف موسع" },',
        '  { kind: "presentation-mode", label: "Layout" },',
        "  {",
        "    kind:",
        '      "presentation-mode",',
        "  },",
        "  {",
        "    isPresentationMode:",
        "      true,",
        "  },",
        "];",
      ].join("\n")
    );

    const hits = scanFrontendSecurityGates(root, { rules: ["FE-050"] });
    expect(hits).toHaveLength(11);
    expect(hits.every((v) => v.severity === "critical" && v.rule.startsWith("FE-050:"))).toBe(true);
  });

  it("allows semantic actions, comments, preference panels, sanitizers, and module/core locales", () => {
    const root = createFrontendFixture();
    writeFixture(
      root,
      "src/modules/crm/leads/src/presentation/components/LeadRowMenu.tsx",
      [
        "// Amendment A bans Open in Side Sheet and Open in Split View inside row menus",
        "export const actions = [",
        '  { id: "view-details", label: "View details" },',
        '  { id: "edit-record", label: "Edit" },',
        "];",
      ].join("\n")
    );
    writeFixture(
      root,
      "src/core/record-experience/RecordDisplayPreferencesPanel.tsx",
      'export const opts = [{ id: "open-in-side-sheet", label: "Open in Side Sheet" }];\n'
    );
    writeFixture(
      root,
      "src/core/record-experience/record-presentation-preferences.ts",
      'export const banned = /open in side sheet/i;\n'
    );
    writeFixture(
      root,
      "src/core/crud/table/dataGridFlsAndExport.ts",
      'export const isPresentationModeMenuAction = () => /open in side sheet/i;\n'
    );
    writeFixture(
      root,
      "src/modules/crm/leads/src/locales/leads.en.ts",
      'export const leadsEn = { openInSideSheet: "Open in Side Sheet" };\n'
    );
    writeFixture(
      root,
      "src/core/locales/en.ts",
      'export const en = { openInSideSheet: "Open in Side Sheet" };\n'
    );
    writeFixture(
      root,
      "src/modules/crm/leads/src/presentation/components/LeadDetailDrawerBody.tsx",
      '<a data-testid={`lead-drawer-fullpage-link-${lead.id}`}>Open full lead page</a>\n'
    );
    writeFixture(
      root,
      "src/modules/crm/opportunities/src/presentation/components/OpportunityDetailDrawerBody.tsx",
      '<a data-testid={`opportunity-drawer-fullpage-link-${opp.id}`}>Open full deal page</a>\n'
    );
    writeFixture(
      root,
      "src/modules/crm/leads/src/presentation/components/LegacyMenu.tsx",
      '// @arch-exception FE-050: fixture exception check\nexport const a = { label: "Open in Full Page" };\n'
    );

    expect(scanFrontendSecurityGates(root, { rules: ["FE-050"] })).toHaveLength(0);
  });
});

describe("FE-051: Route Lifecycle Contract Guard (SCRIPE-832)", () => {
  const validManifest = [
    "export const APP_ROUTE_MANIFEST = [",
    '  { pattern: "/customization/branding", binding: "menu_bound", requiresTenantContext: true },',
    '  { pattern: "/customization/gallery", binding: "menu_bound", availability: "retired" },',
    '  { pattern: "/customization/menus", binding: "menu_bound", availability: "retired" },',
    '  { pattern: "/customization/themes", binding: "menu_bound", availability: "retired" },',
    '  { pattern: "/customization/menus/customize", binding: "menu_bound", availability: "deferred" },',
    '  { pattern: "/dev-playground", binding: "public", devOnly: true, availability: "dev" },',
    "];",
  ].join("\n");

  const validProxy = [
    'import { getRouteAvailability, isRouteUnavailableInEnv, matchAppRoute } from "./core/config/app-route-manifest.ts";',
    "export function proxy(request: Request, isDev = process.env.NODE_ENV !== 'production') {",
    "  const entry = matchAppRoute(new URL(request.url).pathname);",
    '  const envName = isDev ? "development" : "production";',
    "  const isMatchedUnavailable = Boolean(entry) && isRouteUnavailableInEnv(entry, envName);",
    '  const isDevBlocked = Boolean(entry && (getRouteAvailability(entry) === "dev" || entry.devOnly) && !isDev);',
    "  const response = new Response(null, !entry || isMatchedUnavailable ? { status: 404 } : {});",
    "  return Object.assign(response, { disabled: isDevBlocked });",
    "}",
  ].join("\n");


  const splitRoot = [
    'import { customizationRoutes } from "./route-manifest/customization.ts";',
    'export const APP_ROUTE_MANIFEST: readonly AppRouteManifestEntry[] = [',
    '  ...customizationRoutes,',
    '];',
  ].join("\n");
  const manifest = "src/core/config/app-route-manifest.ts";
  const part = "src/core/config/route-manifest/customization.ts";
  const validPart = validManifest.replace("APP_ROUTE_MANIFEST", "customizationRoutes");

  it("reads registered domain lists, preserving their source paths and line numbers", () => {
    const root = createFrontendFixture();
    writeFixture(root, manifest, splitRoot);
    const file = writeFixture(root, part, validPart);
    const scan = () => scanFrontendSecurityGates(root, { rules: ["FE-051"] });
    expect(scan()).toEqual([]);
    writeFixture(root, part, validPart.replace('"retired"', '"published"').replace('"deferred"', '"invalid"'));
    const findings = scan();
    expect(findings).toHaveLength(2);
    for (const token of ['"/customization/gallery"', '"/customization/menus/customize"']) {
      const line = validPart.split("\n").findIndex(row => row.includes(token)) + 1;
      expect(findings).toContainEqual(expect.objectContaining({ file, line, severity: "critical" }));
    }
  });

  it("ignores disconnected imports and unrelated arrays", () => {
    const root = createFrontendFixture();
    writeFixture(root, manifest, splitRoot.replace("...customizationRoutes,", "") + "\nconst ignored = [...customizationRoutes];");
    writeFixture(root, part, validPart);
    expect(scanFrontendSecurityGates(root, { rules: ["FE-051"] })).toHaveLength(4);
  });

  it("does not accept a disconnected export or a commented-out spread", () => {
    const root = createFrontendFixture();
    writeFixture(root, manifest, splitRoot);
    writeFixture(root, part, validPart.replace("customizationRoutes", "otherRoutes"));
    const scan = () => scanFrontendSecurityGates(root, { rules: ["FE-051"] });
    expect(scan()).toContainEqual(expect.objectContaining({ message: expect.stringContaining("customizationRoutes") }));
    writeFixture(root, part, validPart);
    writeFixture(root, manifest, splitRoot.replace("...customizationRoutes,", "// ...customizationRoutes,"));
    expect(scan()).toHaveLength(4);
  });

  it("reports an unresolved domain even when required routes exist inline", () => {
    const root = createFrontendFixture();
    writeFixture(root, manifest, splitRoot.replace("...customizationRoutes,", "...customizationRoutes,\n" + validManifest.slice(validManifest.indexOf("= [") + 3, validManifest.lastIndexOf("]"))));
    expect(scanFrontendSecurityGates(root, { rules: ["FE-051"] })).toContainEqual(
      expect.objectContaining({ message: expect.stringContaining("customizationRoutes") })
    );
  });
  it("passes valid app-route-manifest.ts and src/proxy.ts lifecycle contracts", () => {
    const root = createFrontendFixture();
    writeFixture(root, "src/core/config/app-route-manifest.ts", validManifest);
    writeFixture(root, "src/proxy.ts", validProxy);
    expect(scanFrontendSecurityGates(root, { rules: ["FE-051"] })).toHaveLength(0);
  });

  it("flags invalid RouteAvailability literals, retired/branding regressions, and missing proxy guards", () => {
    const root = createFrontendFixture();
    writeFixture(
      root,
      "src/core/config/app-route-manifest.ts",
      [
        "export const APP_ROUTE_MANIFEST = [",
        '  { pattern: "/customization/branding", binding: "menu_bound", availability: "retired" },',
        '  { pattern: "/customization/gallery", binding: "menu_bound" },',
        '  { pattern: "/customization/themes", binding: "menu_bound", availability: "published" },',
        '  { pattern: "/legacy-page", binding: "menu_bound", availability: "sunset" },',
        "];",
      ].join("\n")
    );
    writeFixture(
      root,
      "src/proxy.ts",
      "export function proxy() { return Object.assign(new Response(null, { status: 200 }), { disabled: false }); }\n"
    );

    const hits = scanFrontendSecurityGates(root, { rules: ["FE-051"] });
    // 1 invalid literal + 1 missing /customization/menus + 2 non-retired (/gallery, /themes)
    // + 1 non-published (/branding) + 2 proxy violations = 7 critical violations
    expect(hits).toHaveLength(7);
    expect(hits.every((v) => v.severity === "critical" && v.rule.startsWith("FE-051:"))).toBe(true);
    expect(hits.some((v) => v.message.includes('"sunset"'))).toBe(true);
    expect(hits.some((v) => v.message.includes("/customization/menus"))).toBe(true);
    expect(hits.some((v) => v.message.includes("/customization/gallery"))).toBe(true);
    expect(hits.some((v) => v.message.includes("/customization/themes"))).toBe(true);
    expect(hits.some((v) => v.message.includes("/customization/branding"))).toBe(true);
    expect(hits.some((v) => v.message.includes("isRouteUnavailableInEnv"))).toBe(true);
    expect(hits.some((v) => v.message.includes("isDevBlocked"))).toBe(true);
  });

  it("honors file-level @arch-exception FE-051 and skips root files on module-scoped runs", () => {
    const root = createFrontendFixture();
    writeFixture(
      root,
      "src/core/config/app-route-manifest.ts",
      '// @arch-exception FE-051: fixture override\nexport const APP_ROUTE_MANIFEST = [{ pattern: "/legacy", availability: "sunset" }];\n'
    );
    writeFixture(
      root,
      "src/proxy.ts",
      "// @arch-exception FE-051: fixture override\nexport function proxy() { return new Response(null); }\n"
    );
    expect(scanFrontendSecurityGates(root, { rules: ["FE-051"] })).toHaveLength(0);

    const scopedRoot = createFrontendFixture();
    writeFixture(scopedRoot, "src/proxy.ts", "export function proxy() { return new Response(null); }\n");
    expect(scanFrontendSecurityGates(scopedRoot, { rules: ["FE-051"], modules: ["crm"] })).toHaveLength(0);
  });

  it("rejects empty manifest/proxy files, disconnected 404 conditions, and always-false isDevBlocked expressions", () => {
    const emptyRoot = createFrontendFixture();
    writeFixture(emptyRoot, "src/core/config/app-route-manifest.ts", "");
    writeFixture(emptyRoot, "src/proxy.ts", "");
    const emptyHits = scanFrontendSecurityGates(emptyRoot, { rules: ["FE-051"] });
    // 4 missing manifest routes + 2 proxy violations = 6
    expect(emptyHits).toHaveLength(6);

    const bypassRoot = createFrontendFixture();
    writeFixture(bypassRoot, "src/core/config/app-route-manifest.ts", validManifest);
    writeFixture(
      bypassRoot,
      "src/proxy.ts",
      [
        'import { getRouteAvailability, isRouteUnavailableInEnv, matchAppRoute } from "./core/config/app-route-manifest.ts";',
        "export function proxy(request: Request, isDev = false) {",
        "  const entry = matchAppRoute(new URL(request.url).pathname);",
        '  const isMatchedUnavailable = Boolean(entry) && isRouteUnavailableInEnv(entry, "production");',
        '  const isDevBlocked = Boolean(entry && (getRouteAvailability(entry) === "dev" || entry.devOnly) && !isDev && false);',
        "  const response = new Response(null, !entry ? { status: 404 } : {});",
        "  return Object.assign(response, { disabled: isDevBlocked, isMatchedUnavailable });",
        "}",
      ].join("\n")
    );
    const bypassHits = scanFrontendSecurityGates(bypassRoot, { rules: ["FE-051"] });
    expect(bypassHits).toHaveLength(2);
    expect(bypassHits.some((v) => v.message.includes("isRouteUnavailableInEnv"))).toBe(true);
    expect(bypassHits.some((v) => v.message.includes("isDevBlocked"))).toBe(true);

    const negatedRoot = createFrontendFixture();
    writeFixture(negatedRoot, "src/core/config/app-route-manifest.ts", validManifest);
    writeFixture(
      negatedRoot,
      "src/proxy.ts",
      [
        'import { getRouteAvailability, isRouteUnavailableInEnv, matchAppRoute } from "./core/config/app-route-manifest.ts";',
        "export function proxy(request: Request, isDev = false) {",
        "  const entry = matchAppRoute(new URL(request.url).pathname);",
        '  const isMatchedUnavailable = Boolean(entry) && isRouteUnavailableInEnv(entry, "production");',
        '  const isDevBlocked = Boolean(entry && ((getRouteAvailability(entry) === "dev" && !isDev) && false));',
        "  const response = new Response(null, !entry || !isMatchedUnavailable ? { status: 404 } : {});",
        "  return Object.assign(response, { disabled: isDevBlocked });",
        "}",
      ].join("\n")
    );
    const negatedHits = scanFrontendSecurityGates(negatedRoot, { rules: ["FE-051"] });
    expect(negatedHits).toHaveLength(2);
    expect(negatedHits.some((v) => v.message.includes("isRouteUnavailableInEnv"))).toBe(true);
    expect(negatedHits.some((v) => v.message.includes("isDevBlocked"))).toBe(true);
  });

  it("discovers readable linked CSS in FE-048 when frontendRoot itself is a symlink", () => {
    const outer = createFrontendFixture();
    const realRoot = join(outer, "real-fe");
    const realCss = writeFixture(realRoot, "shared-styles/theme.css", '@import "tailwindcss";\n');
    mkdirSync(join(realRoot, "src", "shell"), { recursive: true });
    const linkRoot = join(outer, "linked-fe");
    let created = false;
    try {
      symlinkSync(realRoot, linkRoot, "junction");
      symlinkSync(realCss, join(realRoot, "src", "shell", "linked-theme.css"), "file");
      created = true;
    } catch {
      // Unprivileged Windows environments without Developer Mode cannot create file symlinks
    }
    if (!created) return;
    const hits = scanFrontendSecurityGates(linkRoot, { rules: ["FE-048"] });
    expect(hits.length).toBeGreaterThanOrEqual(1);
    expect(hits.every((v) => v.severity === "critical" && v.rule.startsWith("FE-048:"))).toBe(true);
  });
});
