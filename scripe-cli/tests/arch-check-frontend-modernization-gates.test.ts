import { afterEach, describe, expect, it } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { execSync } from "child_process";
import {
  filterViolationsByChangedFiles,
  scanBackendModularMonolithBoundaries,
  scanFrontendCoreBoundaryGates,
  scanFrontendModernizationGates,
  scanFrontendSecurityGates,
  normalizeComparisonPath,
} from "../src/commands/arch-check-security-rules.js";
import { applyArchitectureFixes, archCheckCommand } from "../src/commands/arch-check.js";
import {
  buildFrontendRouteOwnershipMap,
  hasArchException,
  hasScopedArchException,
  scanBackendModule,
  scanFrontendFeature,
  scanFrontendNamingGovernance,
  scanMobileApp,
  stripTsComments,
} from "../src/commands/arch-check-scanner.js";
import {
  CHECK_FRONTEND_ARCH_RULES,
  runBackendArchSecurityGate,
  runFrontendArchSecurityGate,
} from "../src/commands/check.js";
import { resolveChangedFiles } from "../src/utils/git-changed-files.js";

const tempDirs: string[] = [];

function createTempWorkspace(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function writeProjectFile(root: string, relPath: string, content: string): string {
  const fullPath = join(root, relPath);
  mkdirSync(join(fullPath, ".."), { recursive: true });
  writeFileSync(fullPath, content, "utf-8");
  return fullPath;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("Frontend Security, Core Boundary & Modernization Arch Gates", () => {
  it("FE-035 flags iframe sandboxes combining allow-scripts and allow-same-origin while allowing safe configurations", () => {
    const feRoot = createTempWorkspace("scripe-fe035-");
    writeProjectFile(
      feRoot,
      "src/core/ui/SafeEmailFrame.tsx",
      `
      export function SafeEmailFrame({ html, src }: { html: string; src: string }) {
        // Comments mentioning allow-same-origin alongside allow-scripts must never trigger
        return (
          <>
            <iframe srcDoc={html} sandbox="allow-same-origin" />
            <iframe src={src} sandbox="allow-scripts" />
          </>
        );
      }
      `
    );
    writeProjectFile(
      feRoot,
      "src/core/ui/SafeTernaryFrame.tsx",
      `
      export function SafeTernaryFrame({ trusted }: { trusted: boolean }) {
        return <iframe sandbox={trusted ? "allow-same-origin" : "allow-scripts"} />;
      }
      `
    );
    const unsafeJsx = writeProjectFile(
      feRoot,
      "src/core/ui/UnsafeFrame.tsx",
      `
      export function UnsafeFrame({ src }: { src: string }) {
        return <iframe src={src} sandbox="allow-scripts allow-same-origin" />;
      }
      `
    );
    const unsafeDom = writeProjectFile(
      feRoot,
      "src/core/ui/UnsafeDomFrame.tsx",
      `
      export function mountFrame(el: HTMLIFrameElement) {
        el.setAttribute("sandbox", "allow-same-origin allow-scripts");
      }
      `
    );
    writeProjectFile(
      feRoot,
      "src/core/ui/ExceptedFrame.tsx",
      `
      export function ExceptedFrame({ src }: { src: string }) {
        // @arch-exception FE-035: legacy vendor widget sandboxed by CSP frame-src
        return <iframe src={src} sandbox="allow-scripts allow-same-origin" />;
      }
      `
    );

    const violations = scanFrontendSecurityGates(feRoot).filter((v) =>
      v.rule.startsWith("FE-035:")
    );
    expect(violations).toHaveLength(2);
    expect(violations.every((v) => v.severity === "critical")).toBe(true);
    expect(violations.map((v) => v.file).sort()).toEqual([unsafeDom, unsafeJsx].sort());
  });

  it("FE-040 catches getCoreContainer as warning and direct API service references as critical without masking critical hits", () => {
    const feRoot = createTempWorkspace("scripe-fe040-");
    writeProjectFile(
      feRoot,
      "src/core/ui/PureCard.tsx",
      `export function PureCard({ onSave }: { onSave: () => void }) { return <button onClick={onSave}>Save</button>; }`
    );
    const mixedFile = writeProjectFile(
      feRoot,
      "src/core/ui/MixedControl.tsx",
      `
      import { getCoreContainer } from "@core/di";
      import { getModuleApiService } from "@core/services/api-factory";
      export function MixedControl() {
        const c = getCoreContainer();
        const api = getModuleApiService("CORE");
        return { c, api };
      }
      `
    );

    const fe040 = scanFrontendCoreBoundaryGates(feRoot).filter((v) =>
      v.rule.startsWith("FE-040:")
    );
    expect(fe040).toHaveLength(2);
    const critical = fe040.find((v) => v.severity === "critical");
    const warning = fe040.find((v) => v.severity === "warning");
    expect(critical?.file).toBe(mixedFile);
    expect(warning?.file).toBe(mixedFile);
    expect(warning?.message).toContain("getCoreContainer");
  });

  it("FE-041 checks queryKey effective security scope across core hooks and modules while banning host/platform fallbacks", () => {
    const feRoot = createTempWorkspace("scripe-fe041-");
    // Compliant hooks & excluded auth folder
    writeProjectFile(
      feRoot,
      "src/core/crud/hooks/useTenantItems.ts",
      `
      import { useQuery } from "@tanstack/react-query";
      import { useCurrentTenantId } from "@core/providers/tenant-context-provider";
      export function useTenantItems() {
        const tenantId = useCurrentTenantId();
        return useQuery({ queryKey: ["items", tenantId], queryFn: async () => [] });
      }
      `
    );
    writeProjectFile(
      feRoot,
      "src/modules/crm/leads/presentation/viewmodels/useScopedLeads.ts",
      `
      import { useQuery } from "@tanstack/react-query";
      export function useScopedLeads() {
        const scopeKey = useEffectiveSecurityScope();
        return useQuery({ queryKey: ["crm", "leads", scopeKey], queryFn: async () => [] });
      }
      `
    );
    writeProjectFile(
      feRoot,
      "src/modules/shared/auth/login/useLoginQuery.ts",
      `
      import { useQuery } from "@tanstack/react-query";
      export function useLoginQuery() {
        return useQuery({ queryKey: ["auth-config"], queryFn: async () => ({}) });
      }
      `
    );

    // Violating hooks: host fallback, platform fallback, unscoped module query
    const hostFallbackFile = writeProjectFile(
      feRoot,
      "src/core/crud/hooks/useGenericQuery.ts",
      `
      import { useQuery } from "@tanstack/react-query";
      export function useGenericQuery(resource: string, tenantId: string | null) {
        const effectiveTenant = tenantId ?? "host";
        return useQuery({ queryKey: [resource, effectiveTenant], queryFn: async () => [] });
      }
      `
    );
    const platformFallbackFile = writeProjectFile(
      feRoot,
      "src/core/hooks/usePermissionCatalog.ts",
      `
      import { useQuery } from "@tanstack/react-query";
      export function usePermissionCatalog(tenantId?: string) {
        return useQuery({ queryKey: ["permissions", tenantId || "platform"], queryFn: async () => [] });
      }
      `
    );
    const unscopedModuleFile = writeProjectFile(
      feRoot,
      "src/modules/crm/deals/presentation/viewmodels/useDeals.ts",
      `
      import { useInfiniteQuery } from "@tanstack/react-query";
      export function useDeals() {
        return useInfiniteQuery({ queryKey: ["crm", "deals"], queryFn: async () => [] });
      }
      `
    );
    // Scoped exception must not bypass FE-039 in the same file
    const exceptionFile = writeProjectFile(
      feRoot,
      "src/core/hooks/useStaticLookup.ts",
      `
      import { useQuery } from "@tanstack/react-query";
      import { leak } from "@modules/crm";
      export function useStaticLookup() {
        // @arch-exception FE-041: platform-static reference table without tenant partition
        return useQuery({ queryKey: ["static-countries"], queryFn: async () => [leak] });
      }
      `
    );

    const violations = scanFrontendCoreBoundaryGates(feRoot);
    const fe041 = violations.filter((v) => v.rule.startsWith("FE-041:"));
    const fe039 = violations.filter((v) => v.rule.startsWith("FE-039:"));

    expect(fe041.map((v) => v.file).sort()).toEqual(
      [hostFallbackFile, platformFallbackFile, unscopedModuleFile].sort()
    );
    expect(fe041.every((v) => v.severity === "warning")).toBe(true);
    expect(fe041.find((v) => v.file === hostFallbackFile)?.message).toContain("host");
    expect(fe041.find((v) => v.file === platformFallbackFile)?.message).toContain("platform");
    expect(fe039.map((v) => v.file)).toEqual([exceptionFile]);
  });

  it("FE-042 flags globals.css moderate/high opacity-0 stagger and unsolicited useEffect writes while ignoring URLSearchParams.delete", () => {
    const feRoot = createTempWorkspace("scripe-fe042-");
    const globalsFile = writeProjectFile(
      feRoot,
      "src/shell/globals.css",
      `
      @keyframes nxFadeUp { from { opacity: 0; } to { opacity: 1; } }
      :root[data-animation="moderate"] .card,
      :root[data-animation="moderate"] tbody tr {
        opacity: 0;
        animation: nxFadeUp 0.25s ease both;
      }
      `
    );
    writeProjectFile(
      feRoot,
      "src/modules/shared/account/SetupAccountView.tsx",
      `
      import { useEffect } from "react";
      export function SetupAccountView() {
        useEffect(() => {
          const url = new URL(window.location.href);
          url.searchParams.delete("token");
          const nextParams = new URLSearchParams(window.location.search);
          nextParams.delete("ssoLinked");
        }, []);
        return <div />;
      }
      `
    );
    const badSettings = writeProjectFile(
      feRoot,
      "src/core/settings/settings-provider.tsx",
      `
      import { useEffect } from "react";
      export function SettingsProvider() {
        useEffect(() => {
          window.dispatchEvent(new CustomEvent("settings-changed", { detail: {} }));
        }, []);
        return <div />;
      }
      `
    );
    const badWorkflow = writeProjectFile(
      feRoot,
      "src/modules/crm/opportunities/OpportunitiesView.tsx",
      `
      import { useEffect } from "react";
      export function OpportunitiesView() {
        useEffect(() => {
          updateCurrentUserSettings({});
          updateCurrentOperatorSettings({});
          setActiveWorkflow("pipeline");
          apiService.delete("/v1/crm/drafts/1");
        }, []);
        return <div />;
      }
      `
    );

    const fe042 = scanFrontendModernizationGates(feRoot).filter((v) =>
      v.rule.startsWith("FE-042:")
    );
    expect(fe042.some((v) => v.file === globalsFile)).toBe(true);
    expect(fe042.some((v) => v.file === badSettings)).toBe(true);
    expect(fe042.filter((v) => v.file === badWorkflow)).toHaveLength(4);
    expect(fe042.some((v) => v.file?.endsWith("SetupAccountView.tsx"))).toBe(false);
  });

  it("FE-043 flags Ctrl/Meta single-letter e.key shortcuts and physical CSS while permitting Enter/Escape/e.code/dir=ltr", () => {
    const feRoot = createTempWorkspace("scripe-fe043-");
    writeProjectFile(
      feRoot,
      "src/core/ui/SafeShortcutsAndRtl.tsx",
      `
      export function SafeShortcutsAndRtl() {
        const onKeyDown = (e: KeyboardEvent) => {
          if (e.key === "Enter" || e.key === "Escape" || e.key === "Tab" || e.key === "Backspace") return;
          if ((e.metaKey || e.ctrlKey) && e.code === "KeyK") return;
        };
        return (
          <div className="sticky start-0 ms-4 pe-2 border-s rounded-e-md rtl:ml-2 flex space-x-2 rtl:space-x-reverse" onKeyDown={onKeyDown}>
            <div dir="ltr" className="ml-4 pr-2 font-mono">LTR-ONLY</div>
          </div>
        );
      }
      `
    );
    const badShortcuts = writeProjectFile(
      feRoot,
      "src/core/ui/ShortcutBar.tsx",
      `
      export function ShortcutBar() {
        const onKeyDown = (event: KeyboardEvent) => {
          if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") event.preventDefault();
          if (event.ctrlKey && event.key === "z") event.preventDefault();
        };
        return <div className="rotate-90 rtl:-rotate-90 sticky left-0 ml-4 flex space-x-3" onKeyDown={onKeyDown} />;
      }
      `
    );

    const fe043 = scanFrontendModernizationGates(feRoot).filter((v) =>
      v.rule.startsWith("FE-043:")
    );
    expect(fe043.every((v) => v.file === badShortcuts)).toBe(true);
    expect(fe043.some((v) => v.message.includes('e.key'))).toBe(true);
    expect(fe043.some((v) => v.message.includes("rotate-90"))).toBe(true);
    expect(fe043.some((v) => v.message.includes("physical directional"))).toBe(true);
    expect(fe043.some((v) => v.message.includes("space-x-3"))).toBe(true);
  });

  it("FE-044 flags conditional enabled: queries relying on raw isLoading unless isPending or unified query helper is used", () => {
    const feRoot = createTempWorkspace("scripe-fe044-");
    writeProjectFile(
      feRoot,
      "src/modules/crm/contacts/UseSafeContacts.ts",
      `
      export function useSafeContacts(tenantId?: string) {
        const q = useQuery({ queryKey: ["contacts", tenantId], enabled: Boolean(tenantId), queryFn: async () => [] });
        const ui = resolveQueryUiState(q);
        return { isLoading: q.isLoading, ui };
      }
      `
    );
    const badFile = writeProjectFile(
      feRoot,
      "src/modules/crm/contacts/UseBadContacts.ts",
      `
      export function useBadContacts(tenantId?: string) {
        const { data, isLoading } = useQuery({ queryKey: ["contacts", tenantId], enabled: Boolean(tenantId), queryFn: async () => [] });
        return { data, isLoading };
      }
      `
    );

    const fe044 = scanFrontendModernizationGates(feRoot).filter((v) =>
      v.rule.startsWith("FE-044:")
    );
    expect(fe044.map((v) => v.file)).toEqual([badFile]);
  });

  it("FE-045 and FE-046 enforce skeleton boundaries, inline spinner scoping, and workspace loading/error coverage", () => {
    const feRoot = createTempWorkspace("scripe-fe045-046-");
    writeProjectFile(
      feRoot,
      "src/modules/account/presentation/components/AccountSkeletons.tsx",
      `export { ProfileSkeleton } from "./ProfileSkeleton";`
    );
    writeProjectFile(
      feRoot,
      "src/modules/crm/leads/presentation/components/InlineBadge.tsx",
      `export function InlineBadge() { return <LoadingSpinner />; }`
    );
    writeProjectFile(
      feRoot,
      "src/modules/crm/leads/presentation/views/CleanView.tsx",
      `export function CleanView() { return <LoadingSpinner size="inline" />; }`
    );
    const badView = writeProjectFile(
      feRoot,
      "src/modules/crm/leads/presentation/views/BadView.tsx",
      `export function BadView() { return <LoadingSpinner showText={false} />; }`
    );
    const badAuthLoading = writeProjectFile(
      feRoot,
      "src/shell/auth/Loading.tsx",
      `export default function AuthLoading() { return (<div aria-hidden="true"><span /></div>); }`
    );
    const doublePaddingWs = writeProjectFile(
      feRoot,
      "src/shell/modules/workspace-crm/Loading.tsx",
      `export default function CrmLoading() { return (<LoadingRegion className="p-6"><div /></LoadingRegion>); }`
    );
    writeProjectFile(
      feRoot,
      "src/shell/modules/workspace-crm/Error.tsx",
      `export default function CrmError() { return <div />; }`
    );
    // Clean workspace group with ModulesLoadingSkeleton & Error.tsx
    writeProjectFile(
      feRoot,
      "src/shell/modules/workspace-user/Loading.tsx",
      `export default function UserLoading() { return <ModulesLoadingSkeleton />; }`
    );
    writeProjectFile(
      feRoot,
      "src/shell/modules/workspace-user/Error.tsx",
      `export default function UserError() { return <div />; }`
    );
    // Incomplete workspace group missing Loading.tsx & Error.tsx
    writeProjectFile(
      feRoot,
      "src/shell/modules/workspace-academy/AcademyPage.tsx",
      `export default function AcademyPage() { return <div />; }`
    );

    const violations = scanFrontendModernizationGates(feRoot);
    const fe045 = violations.filter((v) => v.rule.startsWith("FE-045:"));
    const fe046 = violations.filter((v) => v.rule.startsWith("FE-046:"));

    expect(fe045.map((v) => v.file)).toEqual([badView]);
    expect(fe046.some((v) => v.file?.endsWith("AccountSkeletons.tsx"))).toBe(false);
    expect(fe046.some((v) => v.file?.endsWith("workspace-user\\Loading.tsx") || v.file?.endsWith("workspace-user/Loading.tsx"))).toBe(false);
    expect(fe046.filter((v) => v.file === badAuthLoading).length).toBeGreaterThanOrEqual(2);
    expect(fe046.some((v) => v.file === doublePaddingWs && v.message.includes("p-6"))).toBe(true);
    expect(fe046.some((v) => v.message.includes("workspace-academy") && v.message.includes("Loading.tsx"))).toBe(true);
    expect(fe046.some((v) => v.message.includes("workspace-academy") && v.message.includes("Error.tsx"))).toBe(true);
  });

  it("FE-047 resolves tsconfig @modules/* aliases (including Venue direct locale imports) and catches SYSTEM_PERMISSIONS collisions as critical", () => {
    const feRoot = createTempWorkspace("scripe-fe047-");
    writeProjectFile(
      feRoot,
      "tsconfig.json",
      JSON.stringify({
        compilerOptions: {
          paths: {
            "@modules/identity/*": ["src/modules/user/identity/*"],
            "@modules/*": ["src/modules/*"],
            "@core/*": ["src/core/*"],
          },
        },
      })
    );
    writeProjectFile(
      feRoot,
      "src/modules/user/identity/locales/index.ts",
      `export const identityEn = {};`
    );
    writeProjectFile(
      feRoot,
      "src/modules/venue/courts/locales/index.ts",
      `export const courtsEn = {};`
    );
    writeProjectFile(
      feRoot,
      "src/modules/venue/courts/locales/courts.en.ts",
      `export const courtsLocaleEn = {};`
    );
    const missingLocale = writeProjectFile(
      feRoot,
      "src/modules/organization-core/teams/locales/index.ts",
      `export const teamsEn = {};`
    );
    writeProjectFile(
      feRoot,
      "src/core/locales/module-registry.ts",
      `
      import "@modules/identity/locales";
      import "@modules/venue/courts/locales/courts.en";
      `
    );

    writeProjectFile(
      feRoot,
      "src/modules/crm/permissions.ts",
      `export const CRM_PERMISSIONS = { VIEW_RECORDS: "crm.records.view", SHARED_KEY: "shared.view" } as const;`
    );
    writeProjectFile(
      feRoot,
      "src/modules/venue/permissions.ts",
      `export const VENUE_PERMISSIONS = { VIEW_RECORDS: "venue.records.view", SHARED_KEY: "shared.view" } as const;`
    );
    const permFile = writeProjectFile(
      feRoot,
      "src/core/common/types/permissions.ts",
      `
      import { CRM_PERMISSIONS } from "@modules/crm/permissions";
      import { VENUE_PERMISSIONS } from "@modules/venue/permissions";
      export const SYSTEM_PERMISSIONS = {
        ...CRM_PERMISSIONS,
        ...VENUE_PERMISSIONS,
      } as const;
      `
    );

    const fe047 = scanFrontendModernizationGates(feRoot).filter((v) =>
      v.rule.startsWith("FE-047:")
    );
    const localeMissing = fe047.filter((v) => v.severity === "warning");
    const permCollision = fe047.filter((v) => v.severity === "critical");

    expect(localeMissing.map((v) => v.file)).toEqual([missingLocale]);
    expect(permCollision).toHaveLength(1);
    expect(permCollision[0].file).toBe(permFile);
    expect(permCollision[0].message).toContain("VIEW_RECORDS");
  });
});

describe("BE-051 AspNetCore Boundary & Scoped CLI Gates", () => {
  it("BE-051 blocks FrameworkReference Microsoft.AspNetCore.App outside CRM and DataTransfer", () => {
    const beRoot = createTempWorkspace("scripe-be051-");
    writeProjectFile(
      beRoot,
      "src/Modules/CRM/CRM.Application/CRM.Application.csproj",
      `<Project Sdk="Microsoft.NET.Sdk"><ItemGroup><FrameworkReference Include="Microsoft.AspNetCore.App" /></ItemGroup></Project>`
    );
    const rogueApp = writeProjectFile(
      beRoot,
      "src/Modules/Billing/Billing.Application/Billing.Application.csproj",
      `<Project Sdk="Microsoft.NET.Sdk"><ItemGroup><FrameworkReference Include="Microsoft.AspNetCore.App" /></ItemGroup></Project>`
    );

    const be051 = scanBackendModularMonolithBoundaries(beRoot).filter((v) =>
      v.rule.startsWith("BE-051:")
    );
    expect(be051).toHaveLength(1);
    expect(be051[0].severity).toBe("critical");
    expect(be051[0].file).toBe(rogueApp);
  });

  it("filterViolationsByChangedFiles & runFrontendArchSecurityGate isolate PR-changed files cleanly", () => {
    const feRoot = createTempWorkspace("scripe-changed-gate-");
    const dirtyFile = writeProjectFile(
      feRoot,
      "src/core/ui/DirtyFrame.tsx",
      `export function DirtyFrame() { return <iframe sandbox="allow-scripts allow-same-origin" />; }`
    );
    const cleanChangedFile = writeProjectFile(
      feRoot,
      "src/core/ui/CleanText.tsx",
      `export function CleanText() { return <span>ok</span>; }`
    );
    const wsDir = join(feRoot, "src/shell/modules/workspace-crm");
    const wsPage = writeProjectFile(
      feRoot,
      "src/shell/modules/workspace-crm/CrmPage.tsx",
      `export default function Page() { return <div />; }`
    );

    const dirBoundaryFiltered = filterViolationsByChangedFiles(
      [
        {
          id: "1",
          severity: "warning",
          module: "AppRoutes",
          rule: "FE-046: test",
          message: "missing loading",
          file: wsDir,
        },
        {
          id: "2",
          severity: "critical",
          module: "CoreUI",
          rule: "FE-035: test",
          message: "dirty",
          file: dirtyFile,
        },
      ],
      [wsPage]
    );
    expect(dirBoundaryFiltered.map((v) => v.id)).toEqual(["1"]);

    expect(CHECK_FRONTEND_ARCH_RULES).toContain("FE-047");
    const passCleanOnly = runFrontendArchSecurityGate(feRoot, CHECK_FRONTEND_ARCH_RULES, [
      cleanChangedFile,
    ]);
    expect(passCleanOnly.ok).toBe(true);
    expect(passCleanOnly.criticalCount).toBe(0);

    const failDirty = runFrontendArchSecurityGate(feRoot, CHECK_FRONTEND_ARCH_RULES, [dirtyFile]);
    expect(failDirty.ok).toBe(false);
    expect(failDirty.criticalCount).toBe(1);
  });

  it("resolveChangedFiles supports comparing feature commit against base branch ref", () => {
    const repo = createTempWorkspace("scripe-git-changed-");
    execSync("git init -b development", { cwd: repo, stdio: "ignore" });
    execSync('git config user.email "test@example.com"', { cwd: repo, stdio: "ignore" });
    execSync('git config user.name "Test User"', { cwd: repo, stdio: "ignore" });
    writeProjectFile(repo, "src/base.ts", "export const a = 1;\n");
    execSync("git add . && git commit -m base", { cwd: repo, stdio: "ignore" });
    execSync("git checkout -b feat/test", { cwd: repo, stdio: "ignore" });
    const changed = writeProjectFile(repo, "src/feature.ts", "export const b = 2;\n");
    execSync("git add . && git commit -m feature", { cwd: repo, stdio: "ignore" });

    const resolved = resolveChangedFiles({ cwd: repo, base: "development" });
    expect(resolved.baseRef).toBe("development");
    expect(resolved.files.map((f) => f.replace(/\\/g, "/"))).toEqual(["src/feature.ts"]);
    const filtered = filterViolationsByChangedFiles(
      [
        {
          id: "1",
          severity: "critical",
          module: "Core",
          rule: "FE-035: test",
          message: "changed file hit",
          file: changed,
        },
        {
          id: "2",
          severity: "critical",
          module: "Core",
          rule: "FE-035: test",
          message: "base file untouched",
          file: join(repo, "src/base.ts"),
        },
      ],
      resolved.files,
      repo
    );
    expect(filtered.map((v) => v.id)).toEqual(["1"]);
  });

  it("CodeRabbit & Verify regression suite: scoped exceptions, nested git roots, dedup boundaries, aliases, and cycle scoping", () => {
    // 1. ARCH-EXCEPTION FE-041 without '@' must still remain scoped to FE-041
    const upperScoped = `// ARCH-EXCEPTION FE-041: static table\nimport { x } from "@modules/crm";\n`;
    expect(hasScopedArchException(upperScoped, "FE-041", 1, 2)).toBe(true);
    expect(hasScopedArchException(upperScoped, "FE-039", 1, 2)).toBe(false);
    expect(hasArchException(upperScoped, 1, 2)).toBe(false);
    expect(hasArchException("// ARCH-EXCEPTION: broad legacy exemption\n", 1, 1)).toBe(true);

    // 2. FE-035 data-sandbox attribute vs real sandbox, FE-041 unrelated fallback, FE-042 benign CSS & deferred addEventListener, FE-043 ltr depth across excepted close tag, FE-044 mixed queries, FE-045 inline={false}, FE-046 concise arrow & dual missing boundaries
    const feRoot = createTempWorkspace("scripe-regression-");
    writeProjectFile(
      feRoot,
      "src/shell/globals.css",
      `:root[data-animation="moderate"] .card { color: red; }\n`
    );
    const frameFile = writeProjectFile(
      feRoot,
      "src/core/ui/DataAttrFrame.tsx",
      `
      export function DataAttrFrame() {
        return (
          <>
            <iframe data-sandbox="allow-scripts allow-same-origin" />
            <iframe data-sandbox="safe" sandbox="allow-scripts allow-same-origin" />
          </>
        );
      }
      `
    );
    writeProjectFile(
      feRoot,
      "src/core/hooks/useBenignScopeVar.ts",
      `
      import { useQuery } from "@tanstack/react-query";
      export function useBenignScopeVar(tenantId: string, scopeName?: string) {
        const scopeLabel = scopeName ?? "default";
        return useQuery({ queryKey: ["items", tenantId], meta: { scopeLabel }, queryFn: async () => [] });
      }
      `
    );
    const badReassignHook = writeProjectFile(
      feRoot,
      "src/core/hooks/useReassignedScope.ts",
      `
      import { useQuery } from "@tanstack/react-query";
      export function useReassignedScope(t?: string) {
        let effectiveScope = "";
        effectiveScope = t ?? "platform";
        return useQuery({ queryKey: ["items", effectiveScope], queryFn: async () => [] });
      }
      `
    );
    // ES6 shorthand `queryKey,` with canonical SCRIPE-810 tokens must pass, while unsafe shorthand fallback must still fail
    writeProjectFile(
      feRoot,
      "src/modules/crm/leads/presentation/viewmodels/useShorthandCanonicalScope.ts",
      `
      import { useQuery } from "@tanstack/react-query";
      export function useShorthandCanonicalScope(cacheScope: string, scopeState: { scopeKey: string }) {
        const queryKey = ["crm", "leads", cacheScope, scopeState.scopeKey] as const;
        return useQuery({ queryKey, queryFn: async () => [] });
      }
      `
    );
    const badShorthandFallbackHook = writeProjectFile(
      feRoot,
      "src/modules/crm/leads/presentation/viewmodels/useBadShorthandFallback.ts",
      `
      import { useQuery } from "@tanstack/react-query";
      export function useBadShorthandFallback(t?: string) {
        const queryKey = ["crm", "leads", t ?? "platform"] as const;
        return useQuery({ queryKey, queryFn: async () => [] });
      }
      `
    );
    const effectFile = writeProjectFile(
      feRoot,
      "src/modules/crm/leads/EffectEventsView.tsx",
      `
      import { useEffect } from "react";
      export function EffectEventsView() {
        useEffect(() => {
          const onSave = () => apiService.patch("/v1/deferred", {});
          window.addEventListener("keydown", onSave);
          window.addEventListener("click", () => apiService.put("/v1/inline-deferred", {}));
          (async () => { await apiService.put("/v1/iife-mount", {}); })();
        }, []);
        return <div />;
      }
      `
    );
    const rtlFile = writeProjectFile(
      feRoot,
      "src/core/ui/ExceptedLtrClose.tsx",
      `
      export function ExceptedLtrClose() {
        return (
          <div>
            <div dir="ltr">
              <span>OK</span>
            </div> // @arch-exception FE-043: end ltr container
            <span className="gap-2">Outside LTR</span>
            <span className="ml-4">Leaked physical margin</span>
          </div>
        );
      }
      `
    );
    const mixedQueryFile = writeProjectFile(
      feRoot,
      "src/modules/crm/leads/UseMixedQueries.ts",
      `
      export function useMixedQueries(tenantId: string, ready: boolean) {
        const q1 = useQuery({ queryKey: ["a", tenantId], queryFn: async () => [] });
        const q2 = useQuery({ queryKey: ["b", tenantId], enabled: ready, queryFn: async () => [] });
        return { p: q1.isPending, loading: q2.isLoading };
      }
      `
    );
    const falseInlineSpinnerView = writeProjectFile(
      feRoot,
      "src/modules/crm/leads/presentation/views/FalseInlineView.tsx",
      `export function FalseInlineView() { return <LoadingSpinner inline = {false} />; }`
    );
    const arrowAuthLoading = writeProjectFile(
      feRoot,
      "src/shell/auth/Loading.tsx",
      `export default () => <div aria-hidden="true"><span /></div>;`
    );
    const wsDir = join(feRoot, "src/shell/modules/workspace-crm");
    writeProjectFile(
      feRoot,
      "src/shell/modules/workspace-crm/CrmPage.tsx",
      `export default function CrmPage() { return <div />; }`
    );

    const gateRes = runFrontendArchSecurityGate(feRoot, CHECK_FRONTEND_ARCH_RULES);
    const fe035Hits = gateRes.violations.filter((v) => v.rule.startsWith("FE-035:") && v.file === frameFile);
    expect(fe035Hits).toHaveLength(1);
    const fe041Hits = gateRes.violations.filter((v) => v.rule.startsWith("FE-041:"));
    expect(fe041Hits.map((v) => v.file).sort()).toEqual(
      [badReassignHook, badShorthandFallbackHook].sort()
    );
    const fe042Hits = gateRes.violations.filter((v) => v.rule.startsWith("FE-042:"));
    expect(fe042Hits.some((v) => v.file?.endsWith("globals.css"))).toBe(false);
    expect(fe042Hits.filter((v) => v.file === effectFile)).toHaveLength(1);
    expect(gateRes.violations.filter((v) => v.rule.startsWith("FE-043:") && v.file === rtlFile)).toHaveLength(1);
    expect(gateRes.violations.filter((v) => v.rule.startsWith("FE-044:") && v.file === mixedQueryFile)).toHaveLength(1);
    expect(gateRes.violations.filter((v) => v.rule.startsWith("FE-045:") && v.file === falseInlineSpinnerView)).toHaveLength(1);
    expect(gateRes.violations.filter((v) => v.rule.startsWith("FE-046:") && v.file === arrowAuthLoading).length).toBeGreaterThanOrEqual(2);
    // Both missing Loading.tsx AND missing Error.tsx survive runFrontendArchSecurityGate deduplication
    const wsMissingHits = gateRes.violations.filter((v) => v.rule.startsWith("FE-046:") && v.file === wsDir);
    expect(wsMissingHits).toHaveLength(2);
    expect(wsMissingHits.some((v) => v.message.includes("Loading.tsx"))).toBe(true);
    expect(wsMissingHits.some((v) => v.message.includes("Error.tsx"))).toBe(true);

    // 3. FE-047 directory barrel (no EISDIR crash), aliased import + nested spread, root containment (via imported outside file), and --changed contributingFiles
    const sharedParent = createTempWorkspace("scripe-fe047-containment-");
    const outsideDir = join(sharedParent, "outside-secret");
    writeProjectFile(outsideDir, "leak.ts", `export const OUTSIDE = { COLLIDE: "leaked", EXTRA: "bad" } as const;`);
    const fe047Root = join(sharedParent, "frontend");
    writeProjectFile(
      fe047Root,
      "tsconfig.json",
      JSON.stringify({
        compilerOptions: {
          paths: {
            "@modules/*": ["src/modules/*"],
            "@core/*": ["src/core/*"],
            "@escape/*": ["../outside-secret/*"],
          },
        },
      })
    );
    const crmPermIndex = writeProjectFile(
      fe047Root,
      "src/modules/crm/permissions/index.ts",
      `
      const CRM_NESTED = { COLLIDE: "crm.a" } as const;
      export const CRM_PERMISSIONS = { ...CRM_NESTED } as const;
      `
    );
    writeProjectFile(
      fe047Root,
      "src/modules/venue/permissions.ts",
      `export const VENUE_PERMISSIONS = { COLLIDE: "venue.b" } as const;`
    );
    const missingCrmLocale = writeProjectFile(
      fe047Root,
      "src/modules/crm/leads/locales/index.ts",
      `export const crmEn = {};`
    );
    const registryFile = writeProjectFile(
      fe047Root,
      "src/core/locales/module-registry.ts",
      `export {};`
    );
    // Dedicated outside-root containment probe: relative import targeting outside-secret/leak.ts
    // MUST NOT resolve or cause a collision even if it shares COLLIDE with a local key.
    const containmentRoot = join(sharedParent, "frontend-containment-only");
    writeProjectFile(
      containmentRoot,
      "src/core/common/types/permissions.ts",
      `
      import { OUTSIDE } from "../../../../outside-secret/leak";
      export const SYSTEM_PERMISSIONS = { COLLIDE: "local", ...OUTSIDE } as const;
      `
    );
    const containmentRes = runFrontendArchSecurityGate(containmentRoot, ["FE-047"]);
    expect(containmentRes.criticalCount).toBe(0);

    writeProjectFile(
      fe047Root,
      "src/core/common/types/permissions.ts",
      `
      import { CRM_PERMISSIONS as CRM } from "@modules/crm/permissions";
      import { VENUE_PERMISSIONS } from "@modules/venue/permissions";
      export const SYSTEM_PERMISSIONS = { ...CRM, ...VENUE_PERMISSIONS } as const;
      `
    );
    const fe047OnlyCrm = scanFrontendSecurityGates(fe047Root, { modules: ["crm"] }).filter((v) =>
      v.rule.startsWith("FE-047:")
    );
    expect(fe047OnlyCrm.some((v) => v.file === missingCrmLocale)).toBe(true);
    expect(fe047OnlyCrm.some((v) => v.severity === "critical" && v.message.includes("COLLIDE"))).toBe(true);

    const fe047ScopedByPerm = runFrontendArchSecurityGate(fe047Root, ["FE-047"], [crmPermIndex]);
    expect(fe047ScopedByPerm.ok).toBe(false);
    expect(fe047ScopedByPerm.criticalCount).toBe(1);

    const fe047ScopedByRegistry = runFrontendArchSecurityGate(fe047Root, ["FE-047"], [registryFile]);
    expect(fe047ScopedByRegistry.warningCount).toBe(1);

    // 4. FE-034 standalone scans src/modules/*/src/
    const fe034Root = createTempWorkspace("scripe-fe034-standalone-");
    const badWaveFile = writeProjectFile(fe034Root, "src/modules/crm/leads/src/Wave1Service.ts", `export {};`);
    const fe034Standalone = runFrontendArchSecurityGate(fe034Root, ["FE-034"]);
    expect(fe034Standalone.violations.map((v) => v.file)).toContain(badWaveFile);

    // 5. BE-008 cycle retains finding when only one cycle edge module changes; BE-051 --fix is advisory only
    const beRoot = createTempWorkspace("scripe-be-cycle-");
    const modACsproj = writeProjectFile(
      beRoot,
      "src/Modules/Alpha/Alpha.Domain/Alpha.Domain.csproj",
      `<Project Sdk="Microsoft.NET.Sdk"><ItemGroup><ProjectReference Include="..\\..\\Beta\\Beta.Domain\\Beta.Domain.csproj" /></ItemGroup></Project>`
    );
    writeProjectFile(
      beRoot,
      "src/Modules/Beta/Beta.Domain/Beta.Domain.csproj",
      `<Project Sdk="Microsoft.NET.Sdk"><ItemGroup><ProjectReference Include="..\\..\\Alpha\\Alpha.Domain\\Alpha.Domain.csproj" /></ItemGroup></Project>`
    );
    const beViolations = scanBackendModularMonolithBoundaries(beRoot);
    const cycleOnly = beViolations.filter((v) => v.rule === "BE-008: Module Dependency Cycle");
    expect(cycleOnly).toHaveLength(1);
    expect(filterViolationsByChangedFiles(cycleOnly, [modACsproj], beRoot)).toHaveLength(1);

    // 5b. Overlapping BE-008 cycles (A->B, B->A, A->C, C->B) retain finding when only C changes, regardless of traversal order
    for (const [nameA, nameB, nameC, nameOutside] of [
      ["ModA", "ModB", "ModC", "ModD"],
      ["ModZ", "ModM", "ModA", "ModY"],
    ] as const) {
      const overlapRoot = createTempWorkspace("scripe-be-overlap-cycle-");
      const csA = writeProjectFile(
        overlapRoot,
        `src/Modules/${nameA}/${nameA}.Domain/${nameA}.Domain.csproj`,
        `<Project Sdk="Microsoft.NET.Sdk"><ItemGroup>` +
          `<ProjectReference Include="..\\..\\${nameB}\\${nameB}.Domain\\${nameB}.Domain.csproj" />` +
          `<ProjectReference Include="..\\..\\${nameC}\\${nameC}.Domain\\${nameC}.Domain.csproj" />` +
          `</ItemGroup></Project>`
      );
      const csB = writeProjectFile(
        overlapRoot,
        `src/Modules/${nameB}/${nameB}.Domain/${nameB}.Domain.csproj`,
        `<Project Sdk="Microsoft.NET.Sdk"><ItemGroup>` +
          `<ProjectReference Include="..\\..\\${nameA}\\${nameA}.Domain\\${nameA}.Domain.csproj" />` +
          `</ItemGroup></Project>`
      );
      const csC = writeProjectFile(
        overlapRoot,
        `src/Modules/${nameC}/${nameC}.Domain/${nameC}.Domain.csproj`,
        `<Project Sdk="Microsoft.NET.Sdk"><ItemGroup>` +
          `<ProjectReference Include="..\\..\\${nameB}\\${nameB}.Domain\\${nameB}.Domain.csproj" />` +
          `</ItemGroup></Project>`
      );
      const csOutside = writeProjectFile(
        overlapRoot,
        `src/Modules/${nameOutside}/${nameOutside}.Domain/${nameOutside}.Domain.csproj`,
        `<Project Sdk="Microsoft.NET.Sdk"><ItemGroup>` +
          `<ProjectReference Include="..\\..\\${nameA}\\${nameA}.Domain\\${nameA}.Domain.csproj" />` +
          `</ItemGroup></Project>`
      );
      const overlapCycles = scanBackendModularMonolithBoundaries(overlapRoot).filter(
        (v) => v.rule === "BE-008: Module Dependency Cycle"
      );
      expect(overlapCycles).toHaveLength(1);
      expect(filterViolationsByChangedFiles(overlapCycles, [csA], overlapRoot)).toHaveLength(1);
      expect(filterViolationsByChangedFiles(overlapCycles, [csB], overlapRoot)).toHaveLength(1);
      expect(filterViolationsByChangedFiles(overlapCycles, [csC], overlapRoot)).toHaveLength(1);
      expect(filterViolationsByChangedFiles(overlapCycles, [csOutside], overlapRoot)).toHaveLength(0);
    }

    const fixResult = applyArchitectureFixes(
      [
        {
          id: "BE051-1",
          severity: "critical",
          module: "Billing",
          rule: "BE-051: Application AspNetCore Framework Boundary",
          message: "manual only",
          fix: "Remove FrameworkReference manually",
        },
      ],
      feRoot
    );
    expect(fixResult.fixedCount).toBe(0);
    expect(fixResult.actions).toEqual([]);
    expect(fixResult.advisories).toHaveLength(1);
  });

  it("enforces Round 2 hardening regressions (exception parsing, JSX sandbox, structural deletion paths, ASI scope, FE-042/044/047, FE-034 helpers, realpath containment, scoped banner)", async () => {
    // R2-1 & Arch #4: reason text must not register rule IDs; string literals cannot grant policy waivers
    const waiverProbe = [
      `// ARCH-EXCEPTION FE-041: reviewed alongside FE-039`,
      `const fake = "// @arch-exception FE-035: string literal is not a comment";`,
      `const fakeBlock = \`/* ARCH-EXCEPTION FE-047: template literal is not a comment */\`;`,
      `export const ok = true;`,
    ].join("\n");
    expect(hasScopedArchException(waiverProbe, "FE-041")).toBe(true);
    expect(hasScopedArchException(waiverProbe, "FE-039")).toBe(false);
    expect(hasScopedArchException(waiverProbe, "FE-035")).toBe(false);
    expect(hasScopedArchException(waiverProbe, "FE-047")).toBe(false);
    expect(hasArchException(waiverProbe)).toBe(false);

    const feRoot = createTempWorkspace("scripe-r2-gates-");

    // R2-2 + Arch #4: JSX attribute parsing for sandbox (ignore sandbox= text inside other attrs) & fake string waiver
    const safeIframeWithExampleAttr = writeProjectFile(
      feRoot,
      "src/core/ui/SafeIframeExampleAttr.tsx",
      `
      export function SafeIframeExampleAttr() {
        return <iframe title='Example: sandbox="allow-scripts allow-same-origin"' sandbox="" />;
      }
      `
    );
    const dataSandboxIframe = writeProjectFile(
      feRoot,
      "src/core/ui/DataSandboxIframe.tsx",
      `
      export function DataSandboxIframe() {
        return <iframe data-sandbox="allow-scripts allow-same-origin" />;
      }
      `
    );
    const unsafeIframeAfterFakeWaiver = writeProjectFile(
      feRoot,
      "src/core/ui/UnsafeIframeFakeWaiver.tsx",
      `
      const doc = "// @arch-exception FE-035: string literal waiver must not suppress critical hit";
      export function UnsafeIframeFakeWaiver() {
        return <iframe title={doc} sandbox="allow-scripts allow-same-origin" />;
      }
      `
    );

    // R2-4: Semicolon-free initializer boundary vs genuine multiline array initializer in FE-041
    const badSemicolonFreeHook = writeProjectFile(
      feRoot,
      "src/modules/crm/leads/presentation/viewmodels/useSemicolonFreeBad.ts",
      [
        `import { useQuery } from "@tanstack/react-query";`,
        `export function useSemicolonFreeBad() {`,
        `  const key = "items"`,
        `  const tenantId = useCurrentTenantId()`,
        `  return useQuery({ queryKey: [key], queryFn: async () => [] })`,
        `}`,
      ].join("\n")
    );
    const goodMultilineHook = writeProjectFile(
      feRoot,
      "src/modules/crm/leads/presentation/viewmodels/useMultilineGood.ts",
      [
        `import { useQuery } from "@tanstack/react-query";`,
        `export function useMultilineGood(tenantId: string) {`,
        `  const key = [`,
        `    "items",`,
        `    tenantId,`,
        `  ]`,
        `  return useQuery({ queryKey: key, queryFn: async () => [] })`,
        `}`,
      ].join("\n")
    );

    // R2-5: FE-042 continues past deferred match to flag later direct setActiveWorkflow()
    const fe042AfterDeferred = writeProjectFile(
      feRoot,
      "src/modules/crm/leads/DirectWorkflowAfterDeferred.tsx",
      `
      import { useEffect } from "react";
      export function DirectWorkflowAfterDeferred() {
        useEffect(() => {
          window.addEventListener("click", () => setActiveWorkflow("deferred"));
          setActiveWorkflow("mount-write");
        }, []);
        return <div />;
      }
      `
    );

    // R2-6: FE-044 resolves state reads to the current hook's binding even when two hooks use `const q`
    const sameVarTwoHooks = writeProjectFile(
      feRoot,
      "src/modules/crm/leads/UseTwoHooksSameVar.ts",
      `
      export function useFirstHook(tenantId: string, ready: boolean) {
        const q = useQuery({ queryKey: ["first", tenantId], enabled: ready, queryFn: async () => [] });
        return q.isPending;
      }
      export function useSecondHook(tenantId: string, ready: boolean) {
        const q = useQuery({ queryKey: ["second", tenantId], enabled: ready, queryFn: async () => [] });
        return q.isLoading;
      }
      `
    );

    // R2-10: FE-034 still catches crm/leads/helpers/src/Wave1Service.ts even when crm/leads/src/ exists
    writeProjectFile(
      feRoot,
      "src/modules/crm/leads/src/domain/entities/Lead.ts",
      `export class Lead {}`
    );
    const uncoveredHelperWave = writeProjectFile(
      feRoot,
      "src/modules/crm/leads/helpers/src/Wave1Service.ts",
      `export class Wave1Service {}`
    );

    const gateRes = runFrontendArchSecurityGate(feRoot, CHECK_FRONTEND_ARCH_RULES);
    const fe035Hits = gateRes.violations.filter((v) => v.rule.startsWith("FE-035:"));
    expect(fe035Hits.some((v) => v.file === safeIframeWithExampleAttr)).toBe(false);
    expect(fe035Hits.some((v) => v.file === dataSandboxIframe)).toBe(false);
    expect(fe035Hits.filter((v) => v.file === unsafeIframeAfterFakeWaiver)).toHaveLength(1);

    const fe041Files = gateRes.violations.filter((v) => v.rule.startsWith("FE-041:")).map((v) => v.file);
    expect(fe041Files).toContain(badSemicolonFreeHook);
    expect(fe041Files).not.toContain(goodMultilineHook);

    expect(
      gateRes.violations.filter((v) => v.rule.startsWith("FE-042:") && v.file === fe042AfterDeferred)
    ).toHaveLength(1);

    const fe044TwoHookHits = gateRes.violations.filter(
      (v) => v.rule.startsWith("FE-044:") && v.file === sameVarTwoHooks
    );
    expect(fe044TwoHookHits).toHaveLength(1);
    expect(fe044TwoHookHits[0].line).toBe(8);
    expect(fe044TwoHookHits[0].actual).toContain("q.isLoading");

    const fe034HelperHits = gateRes.violations.filter(
      (v) => v.rule.startsWith("FE-034:") && v.file === uncoveredHelperWave
    );
    expect(fe034HelperHits).toHaveLength(1);

    // R2-3: Fileless structural checks (FE-001, BE-001, MO-005) attach expected paths so deletions stay in --changed scope
    const feStructRoot = createTempWorkspace("scripe-r2-fe-struct-");
    const feStructFeat = join(feStructRoot, "src/modules/crm/deals/src");
    writeProjectFile(feStructRoot, "src/modules/crm/deals/src/data/models/DealDto.ts", `export interface DealDto {}`);
    const feStructViolations = scanFrontendFeature(
      feStructFeat,
      "deals",
      "crm",
      "quick",
      join(feStructRoot, "src/modules/crm/deals")
    );
    const fe001 = feStructViolations.find((v) => v.rule.startsWith("FE-001:"));
    expect(fe001?.file).toBeTruthy();
    expect(
      filterViolationsByChangedFiles(
        feStructViolations,
        ["src/modules/crm/deals/src/domain/entities/Deal.ts"],
        feStructRoot
      ).some((v) => v.rule.startsWith("FE-001:"))
    ).toBe(true);
    expect(
      filterViolationsByChangedFiles(feStructViolations, ["src/unrelated/Other.ts"], feStructRoot)
    ).toEqual([]);

    const beStructRoot = createTempWorkspace("scripe-r2-be-struct-");
    const ghostModDir = join(beStructRoot, "src/Modules/Ghost");
    mkdirSync(ghostModDir, { recursive: true });
    const beStructViolations = scanBackendModule(
      join(beStructRoot, "src/Modules"),
      "Ghost",
      "quick",
      beStructRoot
    );
    const be001 = beStructViolations.filter((v) => v.rule.startsWith("BE-001:"));
    expect(be001.length).toBeGreaterThanOrEqual(3);
    expect(
      filterViolationsByChangedFiles(
        be001,
        ["src/Modules/Ghost/Ghost.Domain/GhostEntity.cs"],
        beStructRoot
      ).length
    ).toBeGreaterThanOrEqual(1);

    const mobStructRoot = createTempWorkspace("scripe-r2-mob-struct-");
    writeProjectFile(mobStructRoot, "lib/features/matches/domain/match.dart", "class Match {}");
    const mobViolations = scanMobileApp(mobStructRoot);
    expect(mobViolations.some((v) => v.rule.startsWith("MO-005:"))).toBe(true);
    expect(
      filterViolationsByChangedFiles(
        mobViolations,
        ["lib/features/matches/presentation/match_view.dart"],
        mobStructRoot
      ).some((v) => v.rule.startsWith("MO-005:"))
    ).toBe(true);

    // R2-7, R2-8, R2-9, Arch #1, Arch #2: tsconfig contributingFiles, barrel re-exports + cycles, local wrapper spreads, and symlink realpath guard
    const fe047Parent = createTempWorkspace("scripe-r2-fe047-");
    const extSecretDir = join(fe047Parent, "external-secret");
    writeProjectFile(extSecretDir, "evil.ts", `export const EVIL = { SHARED: "evil" } as const;`);
    const feAdvRoot = join(fe047Parent, "frontend");
    writeProjectFile(
      feAdvRoot,
      "tsconfig.json",
      JSON.stringify({
        compilerOptions: {
          paths: {
            "@modules/*": ["src/modules/*"],
          },
        },
      })
    );
    const crmDefiningFile = writeProjectFile(
      feAdvRoot,
      "src/modules/crm/permissions/crm.ts",
      `export const CRM_PERMS = { SHARED: "crm.val" } as const;`
    );
    const crmCycleFile = writeProjectFile(
      feAdvRoot,
      "src/modules/crm/permissions/cycle.ts",
      `export * from "./index";`
    );
    expect(crmCycleFile).toBeTruthy();
    const crmBarrelFile = writeProjectFile(
      feAdvRoot,
      "src/modules/crm/permissions/index.ts",
      `
      export * from "./cycle";
      export * from "./crm";
      `
    );
    writeProjectFile(
      feAdvRoot,
      "src/modules/venue/permissions.ts",
      `export const VENUE_PERMS = { SHARED: "venue.val" } as const;`
    );
    writeProjectFile(
      feAdvRoot,
      "src/modules/billing/locales/index.ts",
      `export const en = {};`
    );
    writeProjectFile(
      feAdvRoot,
      "src/core/locales/module-registry.ts",
      `import { crmEn } from "@modules/crm/locales";\nexport const reg = [crmEn];`
    );
    writeProjectFile(
      feAdvRoot,
      "src/core/common/types/permissions.ts",
      `
      import { CRM_PERMS } from "@modules/crm/permissions";
      import { VENUE_PERMS } from "@modules/venue/permissions";
      const combined = { ...CRM_PERMS };
      export const SYSTEM_PERMISSIONS = { ...combined, ...VENUE_PERMS } as const;
      `
    );

    const advFullRes = runFrontendArchSecurityGate(feAdvRoot, ["FE-047"]);
    expect(advFullRes.criticalCount).toBe(1);
    expect(advFullRes.warningCount).toBe(1);

    // Changed-scope attribution for defining file, barrel index, AND tsconfig.json alias edits
    expect(runFrontendArchSecurityGate(feAdvRoot, ["FE-047"], [crmDefiningFile]).criticalCount).toBe(1);
    expect(runFrontendArchSecurityGate(feAdvRoot, ["FE-047"], [crmBarrelFile]).criticalCount).toBe(1);
    const tsconfigOnly = runFrontendArchSecurityGate(feAdvRoot, ["FE-047"], ["tsconfig.json"]);
    expect(tsconfigOnly.criticalCount).toBe(1);
    expect(tsconfigOnly.warningCount).toBe(1);

    // Arch #1: Symlink / junction escape inside frontend root must NOT resolve or read external files
    const symlinkDir = join(feAdvRoot, "src/modules/evil-link");
    mkdirSync(join(symlinkDir, ".."), { recursive: true });
    let linkCreated = false;
    try {
      symlinkSync(extSecretDir, symlinkDir, process.platform === "win32" ? "junction" : "dir");
      linkCreated = true;
    } catch {
      linkCreated = false;
    }
    if (linkCreated) {
      const symlinkTestRoot = join(fe047Parent, "frontend-symlink");
      const linkTargetInTest = join(symlinkTestRoot, "src/modules/evil-link");
      mkdirSync(join(linkTargetInTest, ".."), { recursive: true });
      symlinkSync(extSecretDir, linkTargetInTest, process.platform === "win32" ? "junction" : "dir");
      writeProjectFile(
        symlinkTestRoot,
        "src/core/common/types/permissions.ts",
        `
        import { EVIL } from "../../../modules/evil-link/evil";
        export const SYSTEM_PERMISSIONS = { SHARED: "local", ...EVIL } as const;
        `
      );
      expect(runFrontendArchSecurityGate(symlinkTestRoot, ["FE-047"]).criticalCount).toBe(0);
    }

    // R2-O1: arch-check --changed reporting distinguishes empty scope, non-empty scoped clean, and unscoped clean
    const cliRepo = createTempWorkspace("scripe-r2-arch-cmd-");
    execSync("git init -b development", { cwd: cliRepo, stdio: "ignore" });
    execSync('git config user.email "test@example.com"', { cwd: cliRepo, stdio: "ignore" });
    execSync('git config user.name "Test"', { cwd: cliRepo, stdio: "ignore" });
    writeProjectFile(
      cliRepo,
      "scripe.config.json",
      JSON.stringify({
        backend: {
          root: "./SCRIPE-Backend",
          solutionFile: "SCRIPE.slnx",
          modulesDir: "src/Modules",
          hostDir: "src/Host",
          coreDir: "src/Core",
        },
        frontend: {
          root: "./SCRIPE-Frontend",
          modulesDir: "src/modules",
          appDir: "src/routes",
          coreDir: "src/core",
          localesDir: "src/core/locales",
        },
        defaults: { targetFramework: "net10.0", languages: ["en", "ar"] },
      })
    );
    writeProjectFile(cliRepo, "SCRIPE-Frontend/src/core/ok.ts", `export const ok = 1;\n`);
    writeProjectFile(cliRepo, "README.md", "base\n");
    execSync("git add .", { cwd: cliRepo, stdio: "ignore" });
    execSync('git commit -m "base"', { cwd: cliRepo, stdio: "ignore" });

    const origCwd = process.cwd();
    const origLog = console.log;
    const origExitCode = process.exitCode;
    const captured: string[] = [];
    try {
      process.chdir(cliRepo);
      console.log = (...args: unknown[]) => {
        captured.push(args.map((a) => String(a)).join(" "));
      };

      await archCheckCommand({ target: "frontend", changed: true, depth: "quick" });
      const emptyOut = captured.join("\n");
      expect(emptyOut).toContain("No changed files matched the requested scope");
      expect(emptyOut).not.toContain("architecture is fully compliant");

      captured.length = 0;
      writeProjectFile(cliRepo, "SCRIPE-Frontend/src/core/ok.ts", `export const ok = 2;\n`);
      await archCheckCommand({ target: "frontend", changed: true, depth: "quick" });
      const scopedOut = captured.join("\n");
      expect(scopedOut).toContain("No violations found in changed scope (1 file(s) scanned).");
      expect(scopedOut).not.toContain("architecture is fully compliant");

      captured.length = 0;
      await archCheckCommand({ target: "frontend", depth: "quick" });
      const unscopedOut = captured.join("\n");
      expect(unscopedOut).toContain("No violations found -- architecture is fully compliant!");
    } finally {
      console.log = origLog;
      process.chdir(origCwd);
      process.exitCode = origExitCode;
    }

    // Round 3 hardening regressions (#4912600069, #4912600081, FE-047 deleted fallback candidate, pre-filter --rules skip)
    const r3Root = createTempWorkspace("scripe-r3-gates-");
    const destructuredQueryFnHook = writeProjectFile(
      r3Root,
      "src/modules/crm/leads/presentation/viewmodels/useDestructuredQueryFnOk.ts",
      `
      import { useQuery } from "@tanstack/react-query";
      export function useDestructuredQueryFnOk(tenantId: string) {
        return useQuery({
          queryFn: ({ queryKey }) => fetchItems(queryKey),
          queryKey: ["items", tenantId],
        });
      }
      `
    );
    const shadowedHooksFile = writeProjectFile(
      r3Root,
      "src/modules/crm/leads/presentation/viewmodels/useShadowedQueryKeyBad.ts",
      `
      import { useQuery } from "@tanstack/react-query";
      export function useFirstHook(tenantId: string) {
        const queryKey = ["first", tenantId];
        return useQuery({ queryKey, queryFn: async () => [] });
      }
      export function useSecondHook(queryKey: string[]) {
        return useQuery({ queryKey, queryFn: async () => [] });
      }
      export function useThirdHook(props: { queryKey: string[] }) {
        const { queryKey } = props;
        return useQuery({ queryKey, queryFn: async () => [] });
      }
      `
    );
    const r3Fe041 = scanFrontendSecurityGates(r3Root, { rules: ["FE-041"] });
    expect(r3Fe041.some((v) => v.file === destructuredQueryFnHook)).toBe(false);
    expect(r3Fe041.filter((v) => v.file === shadowedHooksFile)).toHaveLength(2);

    // FE-047 deleted fallback candidate (e.g. deleting crm/permissions.ts falls back to crm/permissions/index.ts)
    const deletedFallbackScoped = runFrontendArchSecurityGate(
      feAdvRoot,
      ["FE-047"],
      ["src/modules/crm/permissions.ts"]
    );
    expect(deletedFallbackScoped.criticalCount).toBe(1);

    // scanFrontendSecurityGates respects --rules BEFORE running unrelated FE-047 permission scans
    expect(scanFrontendSecurityGates(feAdvRoot, { rules: ["FE-041"] })).toEqual([]);
  });

  it("enforces Round 4 regressions (FE-009 hooks, FE-032 route pages, FE-035 string iframe, FE-041 quoted key, FE-042 listener args, FE-047 public re-exports / 3-way contributors / rejected-alias / symlink root & target, FE-034 exclude, scoped export filename)", async () => {
    const r4Root = createTempWorkspace("scripe-r4-gates-");

    // #4913100367: FE-009 includes feature-local presentation/hooks in contributingFiles
    const fe009FeatSrc = join(r4Root, "src/modules/crm/hooks-deleted/src");
    writeProjectFile(r4Root, "src/modules/crm/hooks-deleted/src/domain/entities/Hookless.ts", `export class Hookless {}`);
    const fe009Violations = scanFrontendFeature(
      fe009FeatSrc,
      "hooks-deleted",
      "crm",
      "quick",
      join(r4Root, "src/modules/crm/hooks-deleted")
    );
    const fe009 = fe009Violations.find((v) => v.rule.startsWith("FE-009:"));
    expect(fe009).toBeDefined();
    expect(
      filterViolationsByChangedFiles(
        fe009Violations,
        ["src/modules/crm/hooks-deleted/src/presentation/hooks/useDeletedHook.ts"],
        r4Root
      ).some((v) => v.rule.startsWith("FE-009:"))
    ).toBe(true);

    // #4913100375: FE-032 keeps distinct route count while tracking ALL pagePaths under each normalized route
    const routeRoot = createTempWorkspace("scripe-r4-routes-");
    writeProjectFile(routeRoot, "src/modules/crm/di.ts", `export {};`);
    writeProjectFile(routeRoot, "src/modules/crm/leads/src/domain/entities/Lead.ts", `export class Lead {}`);
    writeProjectFile(
      routeRoot,
      "src/routes/_modules/_workspace-crm/deals/index.tsx",
      `import { A } from "@modules/crm/leads/presentation/A";\nexport default function P1() { return A; }`
    );
    writeProjectFile(
      routeRoot,
      "src/routes/_modules/_workspace-crm/deals/create/index.tsx",
      `import { B } from "@modules/crm/leads/presentation/B";\nexport default function P2() { return B; }`
    );
    const sameNormMap = buildFrontendRouteOwnershipMap(routeRoot);
    const sameNormCtx = { routeOwnershipMap: sameNormMap };
    expect(
      scanFrontendFeature(
        join(routeRoot, "src/modules/crm/leads/src"),
        "leads",
        "crm",
        "standard",
        join(routeRoot, "src/modules/crm/leads"),
        sameNormCtx
      ).filter((v) => v.rule.startsWith("FE-032:"))
    ).toHaveLength(0);

    writeProjectFile(
      routeRoot,
      "src/routes/_modules/_workspace-crm/accounts/index.tsx",
      `import { C } from "@modules/crm/leads/presentation/C";\nexport default function P3() { return C; }`
    );
    const multiNormCtx = { routeOwnershipMap: buildFrontendRouteOwnershipMap(routeRoot) };
    const fe032Multi = scanFrontendFeature(
      join(routeRoot, "src/modules/crm/leads/src"),
      "leads",
      "crm",
      "standard",
      join(routeRoot, "src/modules/crm/leads"),
      multiNormCtx
    ).filter((v) => v.rule.startsWith("FE-032:"));
    expect(fe032Multi).toHaveLength(1);
    expect(
      filterViolationsByChangedFiles(
        fe032Multi,
        ["src/routes/_modules/_workspace-crm/deals/create/index.tsx"],
        routeRoot
      )
    ).toHaveLength(1);

    // #4913100377: Non-JSX <iframe ... /> string and template examples must not trigger FE-035
    const stringIframeDoc = writeProjectFile(
      r4Root,
      "src/core/ui/IframeDocsExample.tsx",
      [
        `const docs1 = '<iframe sandbox="allow-scripts allow-same-origin" />';`,
        `const docs2 = \`Example: <iframe sandbox="allow-scripts allow-same-origin" />\`;`,
        `export function IframeDocsExample() { return <p>{docs1}{docs2}</p>; }`,
      ].join("\n")
    );
    const realTextAndJsxIframe = writeProjectFile(
      r4Root,
      "src/core/ui/ApostropheThenRealIframe.tsx",
      `export function ApostropheThenRealIframe() { return <div><p>User's section</p><iframe sandbox="allow-scripts allow-same-origin" /></div>; }`
    );
    const r4Fe035 = scanFrontendSecurityGates(r4Root, { rules: ["FE-035"] });
    expect(r4Fe035.some((v) => v.file === stringIframeDoc)).toBe(false);
    expect(r4Fe035.filter((v) => v.file === realTextAndJsxIframe)).toHaveLength(1);

    // #4913100386: Quoted "queryKey" property must match FE-041 cleanly
    const quotedKeyOk = writeProjectFile(
      r4Root,
      "src/modules/crm/leads/presentation/viewmodels/useQuotedKeyOk.ts",
      `
      import { useQuery } from "@tanstack/react-query";
      export function useQuotedKeyOk(tenantId: string) {
        return useQuery({ "queryKey": ["items", tenantId], queryFn: async () => [] });
      }
      `
    );
    const r4Fe041 = scanFrontendSecurityGates(r4Root, { rules: ["FE-041"] });
    expect(r4Fe041.some((v) => v.file === quotedKeyOk)).toBe(false);

    // #4913100393: FE-042 must exempt only event callback body, NOT sync factory args passed to addEventListener
    const listenerFactoryWrite = writeProjectFile(
      r4Root,
      "src/modules/crm/leads/ListenerFactoryWrite.tsx",
      `
      import { useEffect } from "react";
      export function ListenerFactoryWrite() {
        useEffect(() => {
          window.addEventListener("click", makeListener(setActiveWorkflow("pipeline")));
          window.addEventListener("keydown", () => setActiveWorkflow("deferred"));
        }, []);
        return <div />;
      }
      `
    );
    const r4Fe042 = scanFrontendSecurityGates(r4Root, { rules: ["FE-042"] }).filter(
      (v) => v.file === listenerFactoryWrite
    );
    expect(r4Fe042).toHaveLength(1);
    expect(r4Fe042[0].line).toBe(5);

    // #4913100404, #4913100414, #4913100430:
    // Rejected alias in module-registry attributes tsconfig.json; explicit re-export beats private const; 3-way contributor attribution includes C
    const permParent = createTempWorkspace("scripe-r4-perm-");
    const outsideTargetsDir = join(permParent, "outside-targets");
    writeProjectFile(outsideTargetsDir, "crm/locales/index.ts", `export {};`);
    writeProjectFile(
      outsideTargetsDir,
      "permissions.ts",
      `export const OUTSIDE_A = { K: "one" } as const;\nexport const OUTSIDE_B = { K: "two" } as const;\nexport const SYSTEM_PERMISSIONS = { ...OUTSIDE_A, ...OUTSIDE_B } as const;\nexport const EVIL = { K: "e" } as const;`
    );
    const rejectedAliasRoot = join(permParent, "frontend-rejected-alias");
    writeProjectFile(
      rejectedAliasRoot,
      "tsconfig.json",
      JSON.stringify({ compilerOptions: { paths: { "@modules/*": ["../outside-targets/*"] } } })
    );
    writeProjectFile(rejectedAliasRoot, "src/core/locales/module-registry.ts", `import "@modules/crm/locales";\nexport {};`);
    writeProjectFile(rejectedAliasRoot, "src/modules/crm/locales/index.ts", `export {};`);
    expect(runFrontendArchSecurityGate(rejectedAliasRoot, ["FE-047"], ["tsconfig.json"]).warningCount).toBe(1);

    const fePermRoot = join(permParent, "frontend");
    writeProjectFile(
      fePermRoot,
      "tsconfig.json",
      JSON.stringify({ compilerOptions: { paths: { "@modules/*": ["src/modules/*"] } } })
    );
    // Test #4913100414 + #4913100430 with canonical @modules/* alias
    const contributorA = writeProjectFile(
      fePermRoot,
      "src/modules/alpha/permissions.ts",
      `export const A_PERMS = { KEY_ONE: "val_x" } as const;`
    );
    const contributorC = writeProjectFile(
      fePermRoot,
      "src/modules/gamma/permissions.ts",
      `export const C_PERMS = { KEY_ONE: "val_x" } as const;`
    );
    writeProjectFile(
      fePermRoot,
      "src/modules/beta/permissions.ts",
      `export const B_PERMS = { KEY_ONE: "val_y" } as const;`
    );
    // Private local `CRM_REEXPORTED` has identical value, while explicit named re-export brings in conflicting value!
    const realExportedCrm = writeProjectFile(
      fePermRoot,
      "src/modules/crm/real-perms/crm.ts",
      `export const CRM_REEXPORTED = { KEY_TWO: "conflict_b" } as const;`
    );
    writeProjectFile(
      fePermRoot,
      "src/modules/crm/permissions/barrel.ts",
      `
      const CRM_REEXPORTED = { KEY_TWO: "same_as_venue" } as const;
      export { CRM_REEXPORTED } from "../real-perms/crm";
      `
    );
    writeProjectFile(
      fePermRoot,
      "src/modules/venue/permissions.ts",
      `export const VENUE_REEXPORTED = { KEY_TWO: "same_as_venue" } as const;`
    );
    writeProjectFile(
      fePermRoot,
      "src/core/common/types/permissions.ts",
      `
      import { A_PERMS } from "@modules/alpha/permissions";
      import { B_PERMS } from "@modules/beta/permissions";
      import { C_PERMS } from "@modules/gamma/permissions";
      import { CRM_REEXPORTED } from "@modules/crm/permissions/barrel";
      import { VENUE_REEXPORTED } from "@modules/venue/permissions";
      export const SYSTEM_PERMISSIONS = { ...A_PERMS, ...B_PERMS, ...C_PERMS, ...CRM_REEXPORTED, ...VENUE_REEXPORTED } as const;
      `
    );
    const r4Fe047Full = runFrontendArchSecurityGate(fePermRoot, ["FE-047"]);
    expect(r4Fe047Full.criticalCount).toBe(2);
    // Both contributor A and identical-value third contributor C are retained under --changed
    expect(runFrontendArchSecurityGate(fePermRoot, ["FE-047"], [contributorA]).criticalCount).toBe(1);
    expect(runFrontendArchSecurityGate(fePermRoot, ["FE-047"], [contributorC]).criticalCount).toBe(1);

    // Arch #2: In-root linked directory target retains --changed attribution when real target changes
    const inRootLink = join(fePermRoot, "src/modules/crm/linked-perms");
    const realPermsDir = join(fePermRoot, "src/modules/crm/real-perms");
    mkdirSync(join(inRootLink, ".."), { recursive: true });
    symlinkSync(realPermsDir, inRootLink, process.platform === "win32" ? "junction" : "dir");
    const linkedFeRoot = join(permParent, "frontend-inroot-link");
    const linkedAliasDir = join(linkedFeRoot, "src/modules/crm/linked-perms");
    const linkedRealDir = join(linkedFeRoot, "src/modules/crm/real-perms");
    const linkedRealFile = writeProjectFile(
      linkedFeRoot,
      "src/modules/crm/real-perms/crm.ts",
      `export const CRM_L = { K: "a" } as const;`
    );
    mkdirSync(join(linkedAliasDir, ".."), { recursive: true });
    symlinkSync(linkedRealDir, linkedAliasDir, process.platform === "win32" ? "junction" : "dir");
    writeProjectFile(
      linkedFeRoot,
      "src/modules/venue/permissions.ts",
      `export const VEN_L = { K: "b" } as const;`
    );
    writeProjectFile(
      linkedFeRoot,
      "src/core/common/types/permissions.ts",
      `
      import { CRM_L } from "../../../modules/crm/linked-perms/crm";
      import { VEN_L } from "../../../modules/venue/permissions";
      export const SYSTEM_PERMISSIONS = { ...CRM_L, ...VEN_L } as const;
      `
    );
    expect(runFrontendArchSecurityGate(linkedFeRoot, ["FE-047"], [linkedRealFile]).criticalCount).toBe(1);

    // Arch #1: Linked entry-point permissions.ts directory pointing outside frontend root must NOT be read (with in-root positive control)
    const positiveEntryRoot = join(permParent, "frontend-positive-entry");
    writeProjectFile(
      positiveEntryRoot,
      "src/core/common/types/permissions.ts",
      `export const OUTSIDE_A = { K: "one" } as const;\nexport const OUTSIDE_B = { K: "two" } as const;\nexport const SYSTEM_PERMISSIONS = { ...OUTSIDE_A, ...OUTSIDE_B } as const;`
    );
    expect(runFrontendArchSecurityGate(positiveEntryRoot, ["FE-047"]).criticalCount).toBe(1);
    const linkedEntryRoot = join(permParent, "frontend-linked-entry");
    const linkedTypesDir = join(linkedEntryRoot, "src/core/common/types");
    mkdirSync(join(linkedTypesDir, ".."), { recursive: true });
    symlinkSync(outsideTargetsDir, linkedTypesDir, process.platform === "win32" ? "junction" : "dir");
    expect(runFrontendArchSecurityGate(linkedEntryRoot, ["FE-047"]).criticalCount).toBe(0);
    expect(realExportedCrm).toBeTruthy();

    // #4913100439 & Arch #3: arch-check --exclude crm suppresses crm/leads/*/src, and --changed --export does not clobber full report
    const cliR4Repo = createTempWorkspace("scripe-r4-arch-cmd-");
    execSync("git init -b development", { cwd: cliR4Repo, stdio: "ignore" });
    execSync('git config user.email "test@example.com"', { cwd: cliR4Repo, stdio: "ignore" });
    execSync('git config user.name "Test"', { cwd: cliR4Repo, stdio: "ignore" });
    writeProjectFile(
      cliR4Repo,
      "scripe.config.json",
      JSON.stringify({
        backend: {
          root: "./SCRIPE-Backend",
          solutionFile: "SCRIPE.slnx",
          modulesDir: "src/Modules",
          hostDir: "src/Host",
          coreDir: "src/Core",
        },
        frontend: {
          root: "./SCRIPE-Frontend",
          modulesDir: "src/modules",
          appDir: "src/routes",
          coreDir: "src/core",
          localesDir: "src/core/locales",
        },
        defaults: { targetFramework: "net10.0", languages: ["en", "ar"] },
      })
    );
    writeProjectFile(cliR4Repo, "SCRIPE-Frontend/src/modules/crm/leads/src/Wave1Service.ts", `export class Wave1Service {}\n`);
    writeProjectFile(cliR4Repo, "SCRIPE-Frontend/src/core/ok.ts", `export const ok = 1;\n`);
    execSync("git add .", { cwd: cliR4Repo, stdio: "ignore" });
    execSync('git commit -m "base"', { cwd: cliR4Repo, stdio: "ignore" });

    const reportsDir = join(cliR4Repo, "reports");
    const dateStr = new Date().toISOString().slice(0, 10);
    const origCwd = process.cwd();
    const origLog = console.log;
    const origExitCode = process.exitCode;
    const outChunks: string[] = [];
    try {
      process.chdir(cliR4Repo);
      console.log = (...args: unknown[]) => {
        outChunks.push(args.map((a) => String(a)).join(" "));
      };

      await archCheckCommand({
        target: "frontend",
        exclude: ["crm"],
        rules: ["FE-034"],
        json: true,
      });
      const excludedReport = JSON.parse(outChunks.join("\n")) as { totalViolations: number };
      expect(excludedReport.totalViolations).toBe(0);

      outChunks.length = 0;
      await archCheckCommand({
        target: "frontend",
        depth: "quick",
        export: "json",
        output: reportsDir,
      });
      writeProjectFile(cliR4Repo, "SCRIPE-Frontend/src/core/ok.ts", `export const ok = 2;\n`);
      outChunks.length = 0;
      await archCheckCommand({
        target: "frontend",
        changed: true,
        depth: "quick",
        export: "json",
        output: reportsDir,
      });
      const devSavedMatch = outChunks.join("\n").match(/JSON report saved to:\s*(.+)/);
      const devSavedPath = devSavedMatch?.[1]?.trim() ?? "";
      expect(devSavedPath).toContain(`arch-report-changed-development-`);
      expect(devSavedPath.endsWith(`-${dateStr}.json`)).toBe(true);
      expect(existsSync(join(reportsDir, `arch-report-${dateStr}.json`))).toBe(true);
      expect(existsSync(devSavedPath)).toBe(true);

      outChunks.length = 0;
      await archCheckCommand({
        target: "frontend",
        changed: true,
        base: "HEAD",
        depth: "quick",
        export: "json",
        output: reportsDir,
      });
      const headSavedMatch = outChunks.join("\n").match(/JSON report saved to:\s*(.+)/);
      const headSavedPath = headSavedMatch?.[1]?.trim() ?? "";
      expect(headSavedPath).toContain(`arch-report-changed-HEAD-`);
      expect(headSavedPath).not.toBe(devSavedPath);
      expect(existsSync(devSavedPath)).toBe(true);
      expect(existsSync(headSavedPath)).toBe(true);
    } finally {
      console.log = origLog;
      process.chdir(origCwd);
      process.exitCode = origExitCode;
    }
  });

  it("enforces strict base-ref resolution, symlink containment, module exclusions, braced JSX iframe scanning, deleted tsconfig tracking, and changed-file boundary retention", async () => {
    // 1. FE-035 custom web components (<iframe-preview>) ignored, while braced JSX prop iframes inside opening tags are scanned
    const jsxRoot = createTempWorkspace("scripe-r5-jsx-");
    writeProjectFile(
      jsxRoot,
      "src/core/components/CustomPreview.tsx",
      `export function CustomPreview() { return <iframe-preview sandbox="allow-scripts allow-same-origin" />; }\n`
    );
    expect(runFrontendArchSecurityGate(jsxRoot, ["FE-035"]).criticalCount).toBe(0);

    writeProjectFile(
      jsxRoot,
      "src/core/components/BracedModal.tsx",
      `export function BracedModal() {\n  return (\n    <Modal config={{ keep: true }} body={<iframe sandbox="allow-scripts allow-same-origin" />} />\n  );\n}\n`
    );
    const bracedRes = runFrontendArchSecurityGate(jsxRoot, ["FE-035"]);
    expect(bracedRes.criticalCount).toBe(1);
    expect(bracedRes.violations[0].line).toBe(3);

    // 2. FE-047 symlinked outside-root tsconfig.json rejected cleanly; deleted tsconfig.json keeps FE-047(a) & FE-047(b) contributingFiles under --changed
    const tsParent = createTempWorkspace("scripe-r5-ts-");
    const evilTsTarget = join(tsParent, "outside-tsconfig.json");
    writeProjectFile(
      tsParent,
      "outside-tsconfig.json",
      JSON.stringify({ compilerOptions: { paths: { "@modules/*": ["./nonexistent-evil/*"] } } })
    );
    const symTsRoot = join(tsParent, "frontend-sym-tsconfig");
    writeProjectFile(symTsRoot, "src/core/locales/module-registry.ts", `import "@modules/crm/locales";\nexport {};`);
    writeProjectFile(symTsRoot, "src/modules/crm/locales/index.ts", `export {};`);
    try {
      symlinkSync(evilTsTarget, join(symTsRoot, "tsconfig.json"), "file");
    } catch {
      // On restricted Windows environments without Developer Mode file symlinks, junction dir test in R4 still protects dir containment
    }
    if (existsSync(join(symTsRoot, "tsconfig.json"))) {
      expect(runFrontendArchSecurityGate(symTsRoot, ["FE-047"]).warningCount).toBe(0);
    }

    const deletedTsRoot = join(tsParent, "frontend-deleted-tsconfig");
    const deletedTsPath = join(deletedTsRoot, "tsconfig.json");
    writeProjectFile(deletedTsRoot, "src/modules/sales/locales/index.ts", `export {};`);
    writeProjectFile(deletedTsRoot, "src/modules/crm/locales/index.ts", `export {};`);
    writeProjectFile(deletedTsRoot, "src/core/locales/module-registry.ts", `import "@modules/sales/locales";\nexport {};`);
    writeProjectFile(deletedTsRoot, "src/modules/alpha/perms.ts", `export const A_P = { K: "1" } as const;`);
    writeProjectFile(deletedTsRoot, "src/modules/beta/perms.ts", `export const B_P = { K: "2" } as const;`);
    writeProjectFile(
      deletedTsRoot,
      "src/core/common/types/permissions.ts",
      `import { A_P } from "@modules/alpha/perms";\nimport { B_P } from "@modules/beta/perms";\nexport const SYSTEM_PERMISSIONS = { ...A_P, ...B_P } as const;`
    );
    const deletedTsRes = runFrontendArchSecurityGate(deletedTsRoot, ["FE-047"], [deletedTsPath]);
    expect(deletedTsRes.warningCount).toBe(1);
    expect(deletedTsRes.criticalCount).toBe(1);

    // 3. FE-034 --exclude crm must NOT exclude src/modules/sales/Wave1CrmBridge.ts by filename substring
    const exclRepo = createTempWorkspace("scripe-r5-excl-");
    execSync("git init -b development", { cwd: exclRepo, stdio: "ignore" });
    execSync('git config user.email "test@example.com"', { cwd: exclRepo, stdio: "ignore" });
    execSync('git config user.name "Test"', { cwd: exclRepo, stdio: "ignore" });
    writeProjectFile(
      exclRepo,
      "scripe.config.json",
      JSON.stringify({
        backend: {
          root: "./SCRIPE-Backend",
          solutionFile: "SCRIPE.slnx",
          modulesDir: "src/Modules",
          hostDir: "src/Host",
          coreDir: "src/Core",
        },
        frontend: {
          root: "./SCRIPE-Frontend",
          modulesDir: "src/modules",
          appDir: "src/routes",
          coreDir: "src/core",
          localesDir: "src/core/locales",
        },
        defaults: { targetFramework: "net10.0", languages: ["en", "ar"] },
      })
    );
    writeProjectFile(exclRepo, "SCRIPE-Frontend/src/modules/sales/Wave1CrmBridge.ts", `export const bridge = 1;\n`);
    writeProjectFile(exclRepo, "SCRIPE-Frontend/src/modules/crm/leads/Wave1CrmLead.ts", `export const lead = 1;\n`);
    writeProjectFile(
      exclRepo,
      "SCRIPE-Frontend/tsconfig.json",
      JSON.stringify({ compilerOptions: { paths: { "@modules/*": ["src/modules/*"] } } })
    );
    writeProjectFile(exclRepo, "SCRIPE-Frontend/src/modules/crm/leads/di.ts", `export {};`);
    writeProjectFile(exclRepo, "SCRIPE-Frontend/src/modules/crm/leads/index.ts", `export {};`);
    writeProjectFile(exclRepo, "SCRIPE-Frontend/src/modules/crm/leads/src/LeadView.ts", `export const LeadView = 1;`);
    writeProjectFile(exclRepo, "SCRIPE-Frontend/src/routes/crm/leads/index.tsx", `import { LeadView } from "@modules/crm/leads/src/LeadView";\nexport default function P() { return LeadView; }`);
    writeProjectFile(exclRepo, "SCRIPE-Frontend/src/routes/sales/leads/index.tsx", `import { LeadView } from "@modules/crm/leads/src/LeadView";\nexport default function Q() { return LeadView; }`);
    // Boundary deletion coverage fixtures (FE-015, BE-006, BE-013, BE-014)
    writeProjectFile(exclRepo, "SCRIPE-Frontend/src/modules/sales/deals/di.ts", `export {};`);
    writeProjectFile(exclRepo, "SCRIPE-Frontend/src/modules/sales/deals/index.ts", `export {};`);
    writeProjectFile(exclRepo, "SCRIPE-Frontend/src/modules/sales/deals/src/DealView.ts", `export const d = 1;`);
    writeProjectFile(exclRepo, "SCRIPE-Backend/src/Modules/Sales/Sales.Domain/Sales.Domain.csproj", `<Project Sdk="Microsoft.NET.Sdk" />`);
    writeProjectFile(exclRepo, "SCRIPE-Backend/src/Modules/Sales/Sales.Application/DTOs/DealDto.cs", `namespace Sales.Application.DTOs; public record DealDto();`);
    writeProjectFile(exclRepo, "SCRIPE-Backend/src/Modules/Sales/Sales.Application/Commands/CreateDealCommand.cs", `namespace Sales.Application.Commands; public record CreateDealCommand();`);
    writeProjectFile(exclRepo, "SCRIPE-Backend/src/Modules/Sales/Sales.Application/Commands/CreateDealValidator.cs", `namespace Sales.Application.Commands; public class CreateDealValidator : AbstractValidator<CreateDealCommand> {}`);
    writeProjectFile(exclRepo, "SCRIPE-Backend/src/Modules/Sales/Sales.Infrastructure/Persistence/EntityConfigurations/DealConfig.cs", `namespace Sales.Infrastructure.Persistence; public class DealConfig {}`);
    execSync("git add .", { cwd: exclRepo, stdio: "ignore" });
    execSync('git commit -m "base"', { cwd: exclRepo, stdio: "ignore" });

    // Edit ONLY tsconfig.json and delete the 4 boundary artifacts cleanly
    writeProjectFile(
      exclRepo,
      "SCRIPE-Frontend/tsconfig.json",
      JSON.stringify({ compilerOptions: { paths: { "@modules/*": ["./src/modules/*"] } } })
    );
    execSync("git rm -f SCRIPE-Frontend/src/modules/sales/deals/index.ts", { cwd: exclRepo, stdio: "ignore" });
    execSync("git rm -f SCRIPE-Backend/src/Modules/Sales/Sales.Application/DTOs/DealDto.cs", { cwd: exclRepo, stdio: "ignore" });
    execSync("git rm -f SCRIPE-Backend/src/Modules/Sales/Sales.Application/Commands/CreateDealValidator.cs", { cwd: exclRepo, stdio: "ignore" });
    execSync("git rm -f SCRIPE-Backend/src/Modules/Sales/Sales.Infrastructure/Persistence/EntityConfigurations/DealConfig.cs", { cwd: exclRepo, stdio: "ignore" });

    const origCwd = process.cwd();
    const origLog = console.log;
    const origErr = console.error;
    const origExitCode = process.exitCode;
    const outChunks: string[] = [];
    const errChunks: string[] = [];
    try {
      process.chdir(exclRepo);
      console.log = (...args: unknown[]) => {
        outChunks.push(args.map((a) => String(a)).join(" "));
      };
      console.error = (...args: unknown[]) => {
        errChunks.push(args.map((a) => String(a)).join(" "));
      };

      // FE-034 exclude must flag sales/Wave1CrmBridge.ts while hiding crm/leads/Wave1CrmLead.ts
      await archCheckCommand({ target: "frontend", exclude: ["crm"], rules: ["FE-034"], json: true });
      const exclReport = JSON.parse(outChunks.join("\n")) as { violations: Array<{ file?: string }> };
      expect(exclReport.violations).toHaveLength(1);
      expect(exclReport.violations[0].file?.replace(/\\/g, "/")).toContain("modules/sales/Wave1CrmBridge.ts");

      // FE-032 retained when ONLY tsconfig.json changed
      outChunks.length = 0;
      await archCheckCommand({ target: "frontend", changed: true, rules: ["FE-032"], json: true });
      const fe032Report = JSON.parse(outChunks.join("\n")) as { violations: Array<{ rule: string; contributingFiles?: string[] }> };
      expect(fe032Report.violations).toHaveLength(1);
      expect(fe032Report.violations[0].contributingFiles?.some((f) => f.replace(/\\/g, "/").endsWith("tsconfig.json"))).toBe(true);

      // FE-015 retained when index.ts is deleted
      outChunks.length = 0;
      await archCheckCommand({ target: "frontend", changed: true, rules: ["FE-015"], json: true });
      const fe015Report = JSON.parse(outChunks.join("\n")) as { violations: Array<{ rule: string; file?: string }> };
      expect(fe015Report.violations).toHaveLength(1);
      expect(fe015Report.violations[0].file?.replace(/\\/g, "/")).toContain("modules/sales/deals/index.ts");

      // BE-006, BE-013, BE-014 retained when DTOs/Configs/Validators are deleted
      outChunks.length = 0;
      await archCheckCommand({ target: "backend", changed: true, rules: ["BE-006", "BE-013", "BE-014"], json: true });
      const beDeletedReport = JSON.parse(outChunks.join("\n")) as { violations: Array<{ rule: string }> };
      expect(beDeletedReport.violations.map((v) => v.rule.split(":")[0]).sort()).toEqual(["BE-006", "BE-013", "BE-014"]);

      // Non-default branch repo without development/main must fail loudly under bare --changed (no silent HEAD fallback)
      const noBaseRepo = createTempWorkspace("scripe-r5-nobase-");
      execSync("git init -b topic-only", { cwd: noBaseRepo, stdio: "ignore" });
      execSync('git config user.email "test@example.com"', { cwd: noBaseRepo, stdio: "ignore" });
      execSync('git config user.name "Test"', { cwd: noBaseRepo, stdio: "ignore" });
      writeProjectFile(
        noBaseRepo,
        "scripe.config.json",
        JSON.stringify({
          backend: { root: "./SCRIPE-Backend", solutionFile: "SCRIPE.slnx", modulesDir: "src/Modules", hostDir: "src/Host", coreDir: "src/Core" },
          frontend: { root: "./SCRIPE-Frontend", modulesDir: "src/modules", appDir: "src/routes", coreDir: "src/core", localesDir: "src/core/locales" },
          defaults: { targetFramework: "net10.0", languages: ["en", "ar"] },
        })
      );
      writeProjectFile(noBaseRepo, "SCRIPE-Frontend/src/core/Wave1Topic.ts", `export const t = 1;\n`);
      execSync("git add .", { cwd: noBaseRepo, stdio: "ignore" });
      execSync('git commit -m "topic commit"', { cwd: noBaseRepo, stdio: "ignore" });

      process.chdir(noBaseRepo);
      outChunks.length = 0;
      process.exitCode = 0;
      await archCheckCommand({ target: "frontend", changed: true, json: true });
      expect(process.exitCode).toBe(2);
      const errJson = JSON.parse(outChunks.join("\n")) as { error?: string };
      expect(errJson.error).toContain("HEAD fallback is disabled");

      outChunks.length = 0;
      process.exitCode = 0;
      await archCheckCommand({ target: "frontend", changed: true, base: "HEAD", rules: ["FE-034"], json: true });
      expect(process.exitCode).toBe(0);

      // 4. FE-035 JS regex literals with quotes/char-classes must NOT hide unsafe <iframe> tags
      const regexJsxRoot = createTempWorkspace("scripe-r6-regex-");
      writeProjectFile(
        regexJsxRoot,
        "src/core/components/RegexQuoteFrame.tsx",
        `export function RegexQuoteFrame() {\n  const p = /"/g;\n  const re = /[/"']/g;\n  return <iframe title={String(p.source + re.source)} sandbox="allow-scripts allow-same-origin" />;\n}\n`
      );
      expect(runFrontendArchSecurityGate(regexJsxRoot, ["FE-035"]).criticalCount).toBe(1);

      const regexInPropRoot = createTempWorkspace("scripe-r6-regex-prop-");
      writeProjectFile(
        regexInPropRoot,
        "src/core/components/RegexPropFrame.tsx",
        `export function RegexPropFrame() {\n  return <Modal check={/"/.test("x")} body={<iframe sandbox="allow-scripts allow-same-origin" />} />;\n}\n`
      );
      expect(runFrontendArchSecurityGate(regexInPropRoot, ["FE-035"]).criticalCount).toBe(1);

      // 5. FE-047 static template literals match quoted equivalents while non-static expressions remain distinct
      const permQuoteRoot = createTempWorkspace("scripe-r6-perm-");
      writeProjectFile(permQuoteRoot, "src/modules/a/p.ts", `export const A = { READ: "crm.read", DYN: \`\${MOD}.x\`, ID_VS_STR: CRM_READ } as const;`);
      writeProjectFile(permQuoteRoot, "src/modules/b/p.ts", `export const B = { READ: \`crm.read\`, DYN: "crm.x", ID_VS_STR: "CRM_READ" } as const;`);
      writeProjectFile(
        permQuoteRoot,
        "src/core/common/types/permissions.ts",
        `import { A } from "../../../modules/a/p";\nimport { B } from "../../../modules/b/p";\nexport const SYSTEM_PERMISSIONS = { ...A, ...B } as const;`
      );
      const r6Fe047 = runFrontendArchSecurityGate(permQuoteRoot, ["FE-047"]);
      expect(r6Fe047.criticalCount).toBe(2);
      expect(r6Fe047.violations.some((v) => v.message.includes("'READ'"))).toBe(false);

      // 6. normalizeComparisonPath keeps backslash distinct from slash on POSIX while normalizing on Windows
      expect(normalizeComparisonPath("src/core/a\\b.tsx", "/repo", "linux")).not.toBe(
        normalizeComparisonPath("src/core/a/b.tsx", "/repo", "linux")
      );
      expect(normalizeComparisonPath("src/core/a\\b.tsx", "C:\\repo", "win32")).toBe(
        normalizeComparisonPath("src/core/a/b.tsx", "C:\\repo", "win32")
      );

      // 7. FE-035 next.config.ts rejects symlinked config pointing outside frontend root
      const nextCfgParent = createTempWorkspace("scripe-r6-nextcfg-");
      const outsideCfg = writeProjectFile(
        nextCfgParent,
        "outside-next.config.ts",
        `export default { productionBrowserSourceMaps: true };\n`
      );
      const inRootCfgFe = join(nextCfgParent, "fe-inroot");
      writeProjectFile(inRootCfgFe, "next.config.ts", `export default { productionBrowserSourceMaps: true };\n`);
      expect(runFrontendArchSecurityGate(inRootCfgFe, ["FE-035"]).criticalCount).toBe(1);

      const symCfgFe = join(nextCfgParent, "fe-symlink");
      mkdirSync(symCfgFe, { recursive: true });
      try {
        symlinkSync(outsideCfg, join(symCfgFe, "next.config.ts"), "file");
      } catch {
        // Skip file symlink assertion if Windows environment lacks file-symlink privilege
      }
      if (existsSync(join(symCfgFe, "next.config.ts"))) {
        expect(runFrontendArchSecurityGate(symCfgFe, ["FE-035"]).criticalCount).toBe(0);
      }

      // 8. FE-035 distinguishes postfix non-null assertions (value! / 2) from prefix negation regexes (!/re/)
      const postfixBangRoot = createTempWorkspace("scripe-r7-bang-");
      writeProjectFile(
        postfixBangRoot,
        "src/core/components/PostfixBangFrame.tsx",
        `export function PostfixBangFrame(value: number | null) { const ratio = value! / 2; return <iframe width={ratio} sandbox="allow-scripts allow-same-origin" />; }\n`
      );
      expect(runFrontendArchSecurityGate(postfixBangRoot, ["FE-035"]).criticalCount).toBe(1);

      const postfixInPropRoot = createTempWorkspace("scripe-r7-bang-prop-");
      writeProjectFile(
        postfixInPropRoot,
        "src/core/components/PostfixPropFrame.tsx",
        `export function PostfixPropFrame(value: number | null) { return <Modal width={value! / 2} body={<iframe sandbox="allow-scripts allow-same-origin" />} />; }\n`
      );
      expect(runFrontendArchSecurityGate(postfixInPropRoot, ["FE-035"]).criticalCount).toBe(1);

      const prefixNegRegexRoot = createTempWorkspace("scripe-r7-prefix-neg-");
      writeProjectFile(
        prefixNegRegexRoot,
        "src/core/components/PrefixNegFrame.tsx",
        `export function PrefixNegFrame(s: string) { if (!/"/.test(s)) { return <iframe sandbox="allow-scripts allow-same-origin" />; } return null; }\n`
      );
      expect(runFrontendArchSecurityGate(prefixNegRegexRoot, ["FE-035"]).criticalCount).toBe(1);

      // 9. FE-047 decodes ECMAScript escape sequences (e.g. \u0063, \x63, \u{63}) before comparing values
      const escapePermRoot = createTempWorkspace("scripe-r7-esc-");
      writeProjectFile(
        escapePermRoot,
        "src/modules/a/p.ts",
        `export const A = { READ: "\\u0063rm.read", HEX: "\\x63rm.hex", CODE: "\\u{63}rm.cp", COLLIDE: "\\u0063rm.x" } as const;`
      );
      writeProjectFile(
        escapePermRoot,
        "src/modules/b/p.ts",
        `export const B = { READ: "crm.read", HEX: \`crm.hex\`, CODE: 'crm.cp', COLLIDE: "u0063rm.x" } as const;`
      );
      writeProjectFile(
        escapePermRoot,
        "src/core/common/types/permissions.ts",
        `import { A } from "../../../modules/a/p";\nimport { B } from "../../../modules/b/p";\nexport const SYSTEM_PERMISSIONS = { ...A, ...B } as const;`
      );
      const escapeRes = runFrontendArchSecurityGate(escapePermRoot, ["FE-047"]);
      expect(escapeRes.criticalCount).toBe(1);
      expect(escapeRes.violations[0].message).toContain("'COLLIDE'");

      // 10. Nested template literals containing comment-shaped waiver markers must NOT waive critical rules
      const nestedWaiverRoot = createTempWorkspace("scripe-r7-nested-waiver-");
      writeProjectFile(
        nestedWaiverRoot,
        "src/core/components/FakeWaiver.tsx",
        `export function FakeWaiver() {\n  const tpl = \`outer \${\`inner // ARCH-EXCEPTION FE-035\`}\`;\n  return <iframe data-tpl={tpl} sandbox="allow-scripts allow-same-origin" />;\n}\n`
      );
      expect(runFrontendArchSecurityGate(nestedWaiverRoot, ["FE-035"]).criticalCount).toBe(1);

      // 11. FE-046 treats native HTML5 <output aria-live="polite"> loading announcement without permanent aria-busy as compliant
      const fe046OutputRoot = createTempWorkspace("scripe-r7-fe046-output-");
      writeProjectFile(
        fe046OutputRoot,
        "src/shell/auth/Loading.tsx",
        `export default function AuthLoading() { return (<output aria-live="polite" aria-label="Loading"><span className="sr-only">Loading</span></output>); }\n`
      );
      expect(runFrontendArchSecurityGate(fe046OutputRoot, ["FE-046"]).warningCount).toBe(0);

      // 12. FE-035 reports unreadable accepted in-root next.config.ts and preserves FE-042/FE-018 containment + ..cache & deleted-link attribution
      const dirAsConfigRoot = createTempWorkspace("scripe-r7-eisdir-");
      mkdirSync(join(dirAsConfigRoot, "next.config.ts"), { recursive: true });
      const dirConfigRes = runFrontendArchSecurityGate(dirAsConfigRoot, ["FE-035"]);
      expect(dirConfigRes.criticalCount).toBe(1);
      expect(dirConfigRes.violations[0].message).toContain("Unable to read in-root next.config.ts");

      // Outside-root linked shell/ globals.css and module dir must NOT be read by FE-042 or FE-018
      const linkBoundsParent = createTempWorkspace("scripe-r7-link-bounds-");
      const outsideStyles = join(linkBoundsParent, "outside-styles");
      writeProjectFile(
        outsideStyles,
        "globals.css",
        `:root[data-animation="moderate"] .card { opacity: 0; animation-fill-mode: both; }\n`
      );
      const outsideModule = join(linkBoundsParent, "outside-evil-mod");
      writeProjectFile(
        outsideModule,
        "src/BadEvil.ts",
        `import { Foo } from "@modules/other/shared";\nexport const x = Foo;\n`
      );
      const containedFe = join(linkBoundsParent, "fe");
      mkdirSync(join(containedFe, "src", "modules"), { recursive: true });
      symlinkSync(outsideStyles, join(containedFe, "src", "shell"), process.platform === "win32" ? "junction" : "dir");
      symlinkSync(outsideModule, join(containedFe, "src", "modules", "evil"), process.platform === "win32" ? "junction" : "dir");
      const boundsRes = runFrontendArchSecurityGate(containedFe, ["FE-018", "FE-042"]);
      expect(boundsRes.criticalCount).toBe(0);
      expect(boundsRes.warningCount).toBe(0);

      // FE-047 retains collision when real target behind in-root directory link is deleted (fallback survives) OR under top-level `..cache/` directory
      const dotCacheParent = createTempWorkspace("scripe-r7-dotcache-");
      const dotCacheFile = writeProjectFile(
        dotCacheParent,
        "..cache/perms.ts",
        `export const DC = { K: "one" } as const;`
      );
      mkdirSync(join(dotCacheParent, "src", "modules"), { recursive: true });
      symlinkSync(join(dotCacheParent, "..cache"), join(dotCacheParent, "src", "modules", "linked-cache"), process.platform === "win32" ? "junction" : "dir");
      writeProjectFile(
        dotCacheParent,
        "src/modules/venue/perms.ts",
        `export const VEN = { K: "two" } as const;`
      );
      writeProjectFile(
        dotCacheParent,
        "src/core/common/types/permissions.ts",
        `import { DC } from "../../../modules/linked-cache/perms";\nimport { VEN } from "../../../modules/venue/perms";\nexport const SYSTEM_PERMISSIONS = { ...DC, ...VEN } as const;`
      );
      expect(runFrontendArchSecurityGate(dotCacheParent, ["FE-047"], [dotCacheFile]).criticalCount).toBe(1);

      const deletedTargetParent = createTempWorkspace("scripe-r7-deltarget-");
      const realDelDir = join(deletedTargetParent, "src", "modules", "crm", "real-perms");
      const realDelFile = writeProjectFile(
        deletedTargetParent,
        "src/modules/crm/real-perms/crm.ts",
        `export const CRM_DEL = { K: "two" } as const;`
      );
      writeProjectFile(
        deletedTargetParent,
        "src/modules/crm/real-perms/crm/index.ts",
        `export const CRM_DEL = { K: "one" } as const;`
      );
      symlinkSync(realDelDir, join(deletedTargetParent, "src", "modules", "crm", "linked-perms"), process.platform === "win32" ? "junction" : "dir");
      writeProjectFile(
        deletedTargetParent,
        "src/modules/venue/perms.ts",
        `export const VEN_D = { K: "two" } as const;`
      );
      writeProjectFile(
        deletedTargetParent,
        "src/core/common/types/permissions.ts",
        `import { CRM_DEL } from "../../../modules/crm/linked-perms/crm";\nimport { VEN_D } from "../../../modules/venue/perms";\nexport const SYSTEM_PERMISSIONS = { ...CRM_DEL, ...VEN_D } as const;`
      );
      rmSync(realDelFile);
      expect(runFrontendArchSecurityGate(deletedTargetParent, ["FE-047"], [realDelFile]).criticalCount).toBe(1);

      // Retained tracked `bin/` permission file attribution through archCheckCommand --changed
      const binRepo = createTempWorkspace("scripe-r7-binscope-");
      execSync("git init -b development", { cwd: binRepo, stdio: "ignore" });
      execSync('git config user.email "test@example.com"', { cwd: binRepo, stdio: "ignore" });
      execSync('git config user.name "Test"', { cwd: binRepo, stdio: "ignore" });
      writeProjectFile(
        binRepo,
        "scripe.config.json",
        JSON.stringify({
          backend: { root: "./SCRIPE-Backend", solutionFile: "SCRIPE.slnx", modulesDir: "src/Modules", hostDir: "src/Host", coreDir: "src/Core" },
          frontend: { root: "./SCRIPE-Frontend", modulesDir: "src/modules", appDir: "src/routes", coreDir: "src/core", localesDir: "src/core/locales" },
          defaults: { targetFramework: "net10.0", languages: ["en", "ar"] },
        })
      );
      writeProjectFile(binRepo, "SCRIPE-Frontend/src/modules/bin/perms.ts", `export const BIN_P = { KEY: "one" } as const;`);
      writeProjectFile(binRepo, "SCRIPE-Frontend/src/modules/sales/perms.ts", `export const SAL_P = { KEY: "one" } as const;`);
      writeProjectFile(
        binRepo,
        "SCRIPE-Frontend/src/core/common/types/permissions.ts",
        `import { BIN_P } from "../../../modules/bin/perms";\nimport { SAL_P } from "../../../modules/sales/perms";\nexport const SYSTEM_PERMISSIONS = { ...BIN_P, ...SAL_P } as const;`
      );
      execSync("git add .", { cwd: binRepo, stdio: "ignore" });
      execSync('git add -f -- "SCRIPE-Frontend/src/modules/bin/perms.ts"', { cwd: binRepo, stdio: "ignore" });
      execSync('git commit -m "base bin"', { cwd: binRepo, stdio: "ignore" });
      writeProjectFile(binRepo, "SCRIPE-Frontend/src/modules/bin/perms.ts", `export const BIN_P = { KEY: "conflict" } as const;`);

      process.chdir(binRepo);
      outChunks.length = 0;
      process.exitCode = 0;
      await archCheckCommand({ target: "frontend", changed: true, rules: ["FE-047"], json: true });
      const binReport = JSON.parse(outChunks.join("\n")) as { bySeverity: { critical: number }; totalViolations: number };
      expect(binReport.bySeverity.critical).toBe(1);

      // CRLF and LF single-backslash string line continuations must preserve trailing imports on the continued line
      const lfCont = 'const s = "a\\\n// keep"; import { LeadsView } from "@modules/crm/leads";\n';
      const crlfCont = 'const s = "a\\\r\n// keep"; import { LeadsView } from "@modules/crm/leads";\n';
      expect(stripTsComments(lfCont)).toContain("@modules/crm/leads");
      expect(stripTsComments(crlfCont)).toContain("@modules/crm/leads");

      // FE-046: string/generic "<output>" must NOT exempt, while actual JSX <output> is exempt;
      // uncalled helpers must NOT exempt the default component, rendered local helpers & static template-literal role="status" pass
      const fe046MixedRoot = createTempWorkspace("scripe-r8-fe046-");
      writeProjectFile(
        fe046MixedRoot,
        "src/shell/workspace-crm/Loading.tsx",
        `export default function Loading() {\n  const label = "<output>";\n  return <div>{label}</div>;\n}\n`
      );
      writeProjectFile(
        fe046MixedRoot,
        "src/shell/workspace-sales/Loading.tsx",
        `export default function SalesLoading() {\n  return <output aria-live="polite">Loading</output>;\n}\n`
      );
      writeProjectFile(
        fe046MixedRoot,
        "src/shell/workspace-uncalled/Loading.tsx",
        `function UncalledStatusHelper() {\n  return <output aria-live="polite">Hidden</output>;\n}\nexport default function UncalledLoading() {\n  return <div>Loading</div>;\n}\n`
      );
      writeProjectFile(
        fe046MixedRoot,
        "src/shell/workspace-called/Loading.tsx",
        `function RenderedStatusShell() {\n  return <output aria-live="polite">Loading</output>;\n}\nexport default function CalledLoading() {\n  return <RenderedStatusShell />;\n}\n`
      );
      writeProjectFile(
        fe046MixedRoot,
        "src/shell/workspace-tpl-static/Loading.tsx",
        "export default function TemplateStaticLoading() {\n  return <div role={`status`}>Loading</div>;\n}\n"
      );
      writeProjectFile(
        fe046MixedRoot,
        "src/shell/workspace-tpl-dyn/Loading.tsx",
        "export default function TemplateDynLoading({ roleName }: { roleName: string }) {\n  return <div role={`sta${roleName}`}>Loading</div>;\n}\n"
      );
      writeProjectFile(
        fe046MixedRoot,
        "src/shell/workspace-arrow-asi/Loading.tsx",
        "export default () => <div />\nconst UnusedArrowHelper = () => <output aria-live=\"polite\">Hidden</output>;\n"
      );
      writeProjectFile(
        fe046MixedRoot,
        "src/shell/workspace-as-default/Loading.tsx",
        "function RealLoading() {\n  return <output aria-live=\"polite\">Loading</output>;\n}\nexport function SecondaryBadge() {\n  return <span>Badge</span>;\n}\nexport { RealLoading as default };\n"
      );
      writeProjectFile(
        fe046MixedRoot,
        "src/shell/workspace-local-var/Loading.tsx",
        "export default function LocalBindingLoading() {\n  const status = <output aria-live=\"polite\">Loading</output>;\n  return <div>{status}</div>;\n}\n"
      );
      writeProjectFile(
        fe046MixedRoot,
        "src/shell/workspace-fragment-root/Loading.tsx",
        "export default function FragmentLoading() {\n  return (<><span aria-hidden=\"true\" /><output aria-live=\"polite\">Loading</output></>);\n}\n"
      );
      writeProjectFile(
        fe046MixedRoot,
        "src/shell/workspace-nested-helper/Loading.tsx",
        "export default function NestedHelperLoading() {\n  function InnerStatus() {\n    return <output aria-live=\"polite\">Loading</output>;\n  }\n  return <InnerStatus />;\n}\n"
      );
      writeProjectFile(
        fe046MixedRoot,
        "src/shell/workspace-nested-unused/Loading.tsx",
        "export default function NestedUnusedLoading() {\n  function UnusedInner() {\n    return <output aria-live=\"polite\">Hidden</output>;\n  }\n  const unreferencedStatus = <output aria-live=\"polite\">Unused</output>;\n  return <div>Loading</div>;\n}\n"
      );
      writeProjectFile(
        fe046MixedRoot,
        "src/shell/workspace-jsx-semicolon/Loading.tsx",
        "export default () => <div>\n  Loading; <output aria-live=\"polite\">Loading</output>\n</div>\n"
      );
      writeProjectFile(
        fe046MixedRoot,
        "src/shell/workspace-asi-no-semi/Loading.tsx",
        "function RealLoading() { return <output aria-live=\"polite\">Loading</output>; }\nexport default RealLoading\nexport function SecondaryBadge() { return <span />; }\n"
      );
      writeProjectFile(
        fe046MixedRoot,
        "src/shell/workspace-jsx-text-nonbinding/Loading.tsx",
        "export default function JsxTextNonbindingLoading() {\n  const status = <output aria-live=\"polite\">Unused</output>;\n  return <div data-status=\"status\">status</div>;\n}\n"
      );
      writeProjectFile(
        fe046MixedRoot,
        "src/shell/workspace-prop-access-nonbinding/Loading.tsx",
        "export default function PropAccessNonbindingLoading({ data }: { data: { status: string } }) {\n  const status = <output aria-live=\"polite\">Unused</output>;\n  return <div title={data?.status} data-meta={{ status: \"ok\" }}>{data.status}</div>;\n}\n"
      );
      writeProjectFile(
        fe046MixedRoot,
        "src/shell/workspace-ternary-shorthand-binding/Loading.tsx",
        "export default function TernaryBindingLoading({ ready }: { ready: boolean }) {\n  const status = <output aria-live=\"polite\">Loading</output>;\n  return <div>{ready ? status : null}</div>;\n}\n"
      );
      const fe046MixedGate = runFrontendArchSecurityGate(fe046MixedRoot, ["FE-046"]);
      const fe046WarnFiles = fe046MixedGate.violations.map((v) => v.file?.replace(/\\/g, "/"));
      expect(fe046WarnFiles).toContain(
        join(fe046MixedRoot, "src/shell/workspace-crm/Loading.tsx").replace(/\\/g, "/")
      );
      expect(fe046WarnFiles).toContain(
        join(fe046MixedRoot, "src/shell/workspace-uncalled/Loading.tsx").replace(/\\/g, "/")
      );
      expect(fe046WarnFiles).toContain(
        join(fe046MixedRoot, "src/shell/workspace-tpl-dyn/Loading.tsx").replace(/\\/g, "/")
      );
      expect(fe046WarnFiles).toContain(
        join(fe046MixedRoot, "src/shell/workspace-arrow-asi/Loading.tsx").replace(/\\/g, "/")
      );
      expect(fe046WarnFiles).toContain(
        join(fe046MixedRoot, "src/shell/workspace-nested-unused/Loading.tsx").replace(/\\/g, "/")
      );
      expect(fe046WarnFiles).toContain(
        join(fe046MixedRoot, "src/shell/workspace-jsx-text-nonbinding/Loading.tsx").replace(/\\/g, "/")
      );
      expect(fe046WarnFiles).toContain(
        join(fe046MixedRoot, "src/shell/workspace-prop-access-nonbinding/Loading.tsx").replace(/\\/g, "/")
      );
      expect(fe046WarnFiles).not.toContain(
        join(fe046MixedRoot, "src/shell/workspace-sales/Loading.tsx").replace(/\\/g, "/")
      );
      expect(fe046WarnFiles).not.toContain(
        join(fe046MixedRoot, "src/shell/workspace-called/Loading.tsx").replace(/\\/g, "/")
      );
      expect(fe046WarnFiles).not.toContain(
        join(fe046MixedRoot, "src/shell/workspace-tpl-static/Loading.tsx").replace(/\\/g, "/")
      );
      expect(fe046WarnFiles).not.toContain(
        join(fe046MixedRoot, "src/shell/workspace-as-default/Loading.tsx").replace(/\\/g, "/")
      );
      expect(fe046WarnFiles).not.toContain(
        join(fe046MixedRoot, "src/shell/workspace-local-var/Loading.tsx").replace(/\\/g, "/")
      );
      expect(fe046WarnFiles).not.toContain(
        join(fe046MixedRoot, "src/shell/workspace-fragment-root/Loading.tsx").replace(/\\/g, "/")
      );
      expect(fe046WarnFiles).not.toContain(
        join(fe046MixedRoot, "src/shell/workspace-nested-helper/Loading.tsx").replace(/\\/g, "/")
      );
      expect(fe046WarnFiles).not.toContain(
        join(fe046MixedRoot, "src/shell/workspace-ternary-shorthand-binding/Loading.tsx").replace(/\\/g, "/")
      );
      expect(fe046WarnFiles).not.toContain(
        join(fe046MixedRoot, "src/shell/workspace-jsx-semicolon/Loading.tsx").replace(/\\/g, "/")
      );
      expect(fe046WarnFiles).not.toContain(
        join(fe046MixedRoot, "src/shell/workspace-asi-no-semi/Loading.tsx").replace(/\\/g, "/")
      );

      // Ancestor directory symlink cycle must not loop or fail in walkPages / naming scans while non-cyclic in-root links remain covered
      const cycleRoot = createTempWorkspace("scripe-r8-dircycle-");
      writeProjectFile(
        cycleRoot,
        "src/modules/crm/leads/src/domain/entities/Lead.ts",
        `export interface Lead { id: string }\n`
      );
      writeProjectFile(
        cycleRoot,
        "src/routes/leads/index.tsx",
        `import { LeadsView } from "@modules/crm/leads/src/presentation/views/LeadsView";\nexport default function Page() { return <LeadsView />; }\n`
      );
      writeProjectFile(
        cycleRoot,
        "src/shared-dir/Wave1Helper.ts",
        `export const x = 1;\n`
      );
      const loopLink = join(cycleRoot, "src/routes/leads/back-to-app");
      const namingLoopLink = join(cycleRoot, "src/modules/crm/leads/src/back-to-src");
      const validSiblingLink = join(cycleRoot, "src/modules/crm/leads/src/linked-shared");
      let createdDirLinks = false;
      try {
        symlinkSync(join(cycleRoot, "src/routes"), loopLink, process.platform === "win32" ? "junction" : "dir");
        symlinkSync(join(cycleRoot, "src/modules/crm/leads/src"), namingLoopLink, process.platform === "win32" ? "junction" : "dir");
        symlinkSync(join(cycleRoot, "src/shared-dir"), validSiblingLink, process.platform === "win32" ? "junction" : "dir");
        createdDirLinks = true;
      } catch {
        createdDirLinks = false;
      }
      if (createdDirLinks) {
        const cycleOwnership = buildFrontendRouteOwnershipMap(cycleRoot);
        expect(cycleOwnership.get("crm/leads::leads")?.length ?? 0).toBe(1);
        const namingAfterCycle = scanFrontendNamingGovernance(cycleRoot, { includeModuleSrc: true });
        expect(
          namingAfterCycle.some((v) => v.file?.replace(/\\/g, "/").includes("/linked-shared/"))
        ).toBe(true);
      }

      // Page-only edit triggers FE-017 / FE-022 in arch-check --changed without emitting FE-032
      const pageOnlyRepo = createTempWorkspace("scripe-r8-pageonly-");
      execSync("git init -b development", { cwd: pageOnlyRepo, stdio: "ignore" });
      execSync('git config user.email "test@example.com"', { cwd: pageOnlyRepo, stdio: "ignore" });
      execSync('git config user.name "Test"', { cwd: pageOnlyRepo, stdio: "ignore" });
      writeProjectFile(
        pageOnlyRepo,
        "scripe.config.json",
        JSON.stringify({
          backend: { root: "./SCRIPE-Backend", solutionFile: "SCRIPE.slnx", modulesDir: "src/Modules", hostDir: "src/Host", coreDir: "src/Core" },
          frontend: { root: "./SCRIPE-Frontend", modulesDir: "src/modules", appDir: "src/routes", coreDir: "src/core", localesDir: "src/core/locales" },
          defaults: { targetFramework: "net10.0", languages: ["en", "ar"] },
        })
      );
      writeProjectFile(pageOnlyRepo, "SCRIPE-Frontend/src/modules/crm/leads/src/domain/entities/Lead.ts", `export interface Lead {}\n`);
      writeProjectFile(pageOnlyRepo, "SCRIPE-Frontend/src/modules/crm/leads/src/presentation/views/LeadsView.tsx", `export function LeadsView() { return null; }\n`);
      writeProjectFile(pageOnlyRepo, "SCRIPE-Frontend/src/routes/leads/index.tsx", `export default function LeadsPage() { return null; }\n`);
      execSync("git add . && git commit -m base", { cwd: pageOnlyRepo, stdio: "ignore" });
      writeProjectFile(
        pageOnlyRepo,
        "SCRIPE-Frontend/src/routes/leads/index.tsx",
        `import { LeadsView } from "@modules/crm/leads/src/presentation/views/LeadsView";\nimport { LeadRepo } from "@modules/crm/leads/src/data/repositories/LeadRepo";\nexport default function LeadsPage() { return LeadsRepo ? <LeadsView /> : null; }\n`
      );
      process.chdir(pageOnlyRepo);
      outChunks.length = 0;
      process.exitCode = 0;
      await archCheckCommand({ target: "frontend", changed: true, rules: ["FE-022", "FE-017"], json: true });
      const pageOnlyReport = JSON.parse(outChunks.join("\n")) as {
        violations: Array<{ rule: string }>;
        bySeverity: { critical: number; warning: number };
      };
      const reportedRules = pageOnlyReport.violations.map((v) => v.rule.split(":")[0]);
      expect(reportedRules).toContain("FE-022");
      expect(reportedRules).toContain("FE-017");
      expect(reportedRules).not.toContain("FE-032");
    } finally {
      console.log = origLog;
      console.error = origErr;
      process.chdir(origCwd);
      process.exitCode = origExitCode;
    }
  });

  it("enforces BE-008 exclusion SCCs, bounded symlink DAG traversal, relative and alias FE-017/FE-022 scoping, and FE-046 component landmarks", async () => {
    const origCwd = process.cwd();
    const origLog = console.log;
    const origErr = console.error;
    const origExitCode = process.exitCode;
    const outChunks: string[] = [];
    try {
      console.log = (...args: unknown[]) => {
        outChunks.push(args.map((a) => String(a)).join(" "));
      };
      console.error = (...args: unknown[]) => {
        outChunks.push(args.map((a) => String(a)).join(" "));
      };

      // Relative-import page-only edit on non-matching route folder still triggers FE-017 / FE-022 under --changed
      const pageOnlyRepo = createTempWorkspace("scripe-rel-pageonly-");
      execSync("git init -b development", { cwd: pageOnlyRepo, stdio: "ignore" });
      execSync('git config user.email "test@example.com"', { cwd: pageOnlyRepo, stdio: "ignore" });
      execSync('git config user.name "Test"', { cwd: pageOnlyRepo, stdio: "ignore" });
      writeProjectFile(
        pageOnlyRepo,
        "scripe.config.json",
        JSON.stringify({
          backend: { root: "./SCRIPE-Backend", solutionFile: "SCRIPE.slnx", modulesDir: "src/Modules", hostDir: "src/Host", coreDir: "src/Core" },
          frontend: { root: "./SCRIPE-Frontend", modulesDir: "src/modules", appDir: "src/routes", coreDir: "src/core", localesDir: "src/core/locales" },
          defaults: { targetFramework: "net10.0", languages: ["en", "ar"] },
        })
      );
      writeProjectFile(pageOnlyRepo, "SCRIPE-Frontend/src/modules/crm/leads/src/domain/entities/Lead.ts", `export interface Lead {}\n`);
      writeProjectFile(
        pageOnlyRepo,
        "SCRIPE-Frontend/src/routes/pipeline/index.tsx",
        `export default function PipelinePage() { return null; }\n`
      );
      execSync("git add . && git commit -m pipe-base", { cwd: pageOnlyRepo, stdio: "ignore" });
      writeProjectFile(
        pageOnlyRepo,
        "SCRIPE-Frontend/src/routes/pipeline/index.tsx",
        `import { LeadsView } from "../../modules/crm/leads/src/presentation/views/LeadsView";\nimport { LeadRepo } from "../../modules/crm/leads/src/data/repositories/LeadRepo";\nexport default function PipelinePage() { return LeadRepo ? <LeadsView /> : null; }\n`
      );
      process.chdir(pageOnlyRepo);
      outChunks.length = 0;
      process.exitCode = 0;
      await archCheckCommand({ target: "frontend", changed: true, rules: ["FE-017", "FE-022"], json: true });
      const relPageReport = JSON.parse(outChunks.join("\n")) as { violations: Array<{ rule: string; file?: string }> };
      const relRules = relPageReport.violations.map((v) => v.rule.split(":")[0]);
      expect(relRules).toContain("FE-017");
      expect(relRules).toContain("FE-022");

      // Standalone FE-017 / FE-022 / FE-032 execution in runFrontendArchSecurityGate + string-literal relative non-import guard
      const standalonePageRoot = createTempWorkspace("scripe-standalone-page-");
      writeProjectFile(standalonePageRoot, "src/modules/crm/leads/src/domain/entities/Lead.ts", `export interface Lead {}\n`);
      writeProjectFile(
        standalonePageRoot,
        "src/routes/leads/index.tsx",
        `import { LeadsView } from "../../modules/crm/leads/src/presentation/views/LeadsView";\nimport { LeadRepo } from "../../modules/crm/leads/src/data/repositories/LeadRepo";\nexport default function LeadsPage() { return LeadRepo ? <LeadsView /> : null; }\n`
      );
      writeProjectFile(
        standalonePageRoot,
        "src/routes/docs-example/index.tsx",
        `export default function DocsExamplePage() {\n  const snippet = 'from "../../modules/crm/leads/src/domain/entities/Lead"';\n  return <pre>{snippet}</pre>;\n}\n`
      );
      const ownershipWithoutDocs = buildFrontendRouteOwnershipMap(standalonePageRoot);
      const leadOwnedPaths = (ownershipWithoutDocs.get("crm/leads::leads") ?? []).flatMap((e) => e.pagePaths);
      expect(leadOwnedPaths.some((p) => p.replace(/\\/g, "/").endsWith("/docs-example/index.tsx"))).toBe(false);

      const fe017Only = runFrontendArchSecurityGate(standalonePageRoot, ["FE-017"]);
      expect(fe017Only.ok).toBe(false);
      expect(fe017Only.violations.map((v) => v.rule.split(":")[0])).toEqual(["FE-017"]);
      const fe022Only = runFrontendArchSecurityGate(standalonePageRoot, ["FE-022"]);
      expect(fe022Only.warningCount).toBe(1);
      expect(fe022Only.violations.map((v) => v.rule.split(":")[0])).toEqual(["FE-022"]);
      const fe032ControlOnly = runFrontendArchSecurityGate(standalonePageRoot, ["FE-032"]);
      expect(fe032ControlOnly.ok).toBe(true);
      expect(fe032ControlOnly.violations).toHaveLength(0);

      writeProjectFile(
        standalonePageRoot,
        "src/routes/accounts/index.tsx",
        `import { LeadsView } from "../../modules/crm/leads/src/presentation/views/LeadsView";\nexport default function AccountsPage() { return <LeadsView />; }\n`
      );
      const fe032MultiRoute = runFrontendArchSecurityGate(standalonePageRoot, ["FE-032"]);
      expect(fe032MultiRoute.warningCount).toBe(1);
      expect(fe032MultiRoute.violations.map((v) => v.rule.split(":")[0])).toEqual(["FE-032"]);

      // Alias-owned FE-017/FE-022 tracks aliasPagePaths per page (not per normalized route) while folder-matched preserves page-only attribution
      const aliasRepo = createTempWorkspace("scripe-tsconfig-alias-");
      execSync("git init -b development", { cwd: aliasRepo, stdio: "ignore" });
      execSync('git config user.email "test@example.com"', { cwd: aliasRepo, stdio: "ignore" });
      execSync('git config user.name "Test"', { cwd: aliasRepo, stdio: "ignore" });
      writeProjectFile(
        aliasRepo,
        "scripe.config.json",
        JSON.stringify({
          backend: { root: "./SCRIPE-Backend", solutionFile: "SCRIPE.slnx", modulesDir: "src/Modules", hostDir: "src/Host", coreDir: "src/Core" },
          frontend: { root: "./SCRIPE-Frontend", modulesDir: "src/modules", appDir: "src/routes", coreDir: "src/core", localesDir: "src/core/locales" },
          defaults: { targetFramework: "net10.0", languages: ["en", "ar"] },
        })
      );
      const aliasTsconfig = writeProjectFile(
        aliasRepo,
        "SCRIPE-Frontend/tsconfig.json",
        JSON.stringify({ compilerOptions: { paths: { "@modules/*": ["./src/modules/*"] } } })
      );
      writeProjectFile(aliasRepo, "SCRIPE-Frontend/src/modules/crm/leads/src/domain/entities/Lead.ts", `export interface Lead {}\n`);
      writeProjectFile(
        aliasRepo,
        "SCRIPE-Frontend/src/routes/leads/index.tsx",
        `import { LeadsView } from "@modules/crm/leads/src/presentation/views/LeadsView";\nimport { LeadRepo } from "@modules/crm/leads/src/data/repositories/LeadRepo";\nexport default function LeadsPage() { return LeadRepo ? <LeadsView /> : null; }\n`
      );
      writeProjectFile(
        aliasRepo,
        "SCRIPE-Frontend/src/routes/pipeline/index.tsx",
        `import { LeadsView } from "@modules/crm/leads/src/presentation/views/LeadsView";\nimport { LeadRepo } from "@modules/crm/leads/src/data/repositories/LeadRepo";\nexport default function PipelinePage() { return LeadRepo ? <LeadsView /> : null; }\n`
      );
      // Same normalized route /dashboard: dashboard/index.tsx uses relative import, dashboard/create/index.tsx uses @modules/* alias
      writeProjectFile(
        aliasRepo,
        "SCRIPE-Frontend/src/routes/dashboard/index.tsx",
        `import { LeadRepo } from "../../modules/crm/leads/src/data/repositories/LeadRepo";\nexport default function DashPage() { return LeadRepo ? null : null; }\n`
      );
      writeProjectFile(
        aliasRepo,
        "SCRIPE-Frontend/src/routes/dashboard/create/index.tsx",
        `import { LeadsView } from "@modules/crm/leads/src/presentation/views/LeadsView";\nexport default function DashCreatePage() { return <LeadsView />; }\n`
      );
      execSync("git add . && git commit -m base", { cwd: aliasRepo, stdio: "ignore" });
      writeProjectFile(
        aliasRepo,
        "SCRIPE-Frontend/tsconfig.json",
        JSON.stringify({ compilerOptions: { paths: { "@modules/*": ["./src/modules/*"] } }, include: ["src"] })
      );
      process.chdir(aliasRepo);
      outChunks.length = 0;
      process.exitCode = 0;
      await archCheckCommand({ target: "frontend", changed: true, rules: ["FE-017", "FE-022"], json: true });
      const aliasReport = JSON.parse(outChunks.join("\n")) as {
        violations: Array<{ rule: string; file?: string; contributingFiles?: string[] }>;
      };
      const pipelineHits = aliasReport.violations.filter((v) => v.file?.replace(/\\/g, "/").endsWith("/pipeline/index.tsx"));
      expect(pipelineHits.map((v) => v.rule.split(":")[0])).toEqual(["FE-017", "FE-022"]);
      expect(pipelineHits.every((v) => v.contributingFiles?.includes(aliasTsconfig))).toBe(true);
      const dashRelHit = aliasReport.violations.some((v) => v.file?.replace(/\\/g, "/").endsWith("/dashboard/index.tsx"));
      expect(dashRelHit).toBe(false);
      const dashCreateHits = aliasReport.violations.filter((v) => v.file?.replace(/\\/g, "/").endsWith("/dashboard/create/index.tsx"));
      expect(dashCreateHits.map((v) => v.rule.split(":")[0])).toEqual(["FE-022"]);
      expect(dashCreateHits.every((v) => v.contributingFiles?.includes(aliasTsconfig))).toBe(true);
      const leadsFullHits = runFrontendArchSecurityGate(join(aliasRepo, "SCRIPE-Frontend"), ["FE-017"]).violations.filter((v) =>
        v.file?.replace(/\\/g, "/").endsWith("/leads/index.tsx")
      );
      expect(leadsFullHits).toHaveLength(1);
      expect(leadsFullHits[0].contributingFiles).toBeUndefined();

      // BE-008 overlapping cycles retain surviving cycle when excluded module is stripped prior to Tarjan SCC
      const exclBeRepo = createTempWorkspace("scripe-be-exclude-");
      writeProjectFile(
        exclBeRepo,
        "scripe.config.json",
        JSON.stringify({
          backend: { root: "./SCRIPE-Backend", solutionFile: "SCRIPE.slnx", modulesDir: "src/Modules", hostDir: "src/Host", coreDir: "src/Core" },
          frontend: { root: "./SCRIPE-Frontend", modulesDir: "src/modules", appDir: "src/routes", coreDir: "src/core", localesDir: "src/core/locales" },
          defaults: { targetFramework: "net10.0", languages: ["en", "ar"] },
        })
      );
      writeProjectFile(
        exclBeRepo,
        "SCRIPE-Backend/src/Modules/Alpha/Alpha.Domain/Alpha.Domain.csproj",
        `<Project Sdk="Microsoft.NET.Sdk"><ItemGroup><ProjectReference Include="..\\..\\Beta\\Beta.Domain\\Beta.Domain.csproj" /><ProjectReference Include="..\\..\\Gamma\\Gamma.Domain\\Gamma.Domain.csproj" /></ItemGroup></Project>`
      );
      writeProjectFile(
        exclBeRepo,
        "SCRIPE-Backend/src/Modules/Beta/Beta.Domain/Beta.Domain.csproj",
        `<Project Sdk="Microsoft.NET.Sdk"><ItemGroup><ProjectReference Include="..\\..\\Alpha\\Alpha.Domain\\Alpha.Domain.csproj" /></ItemGroup></Project>`
      );
      writeProjectFile(
        exclBeRepo,
        "SCRIPE-Backend/src/Modules/Gamma/Gamma.Domain/Gamma.Domain.csproj",
        `<Project Sdk="Microsoft.NET.Sdk"><ItemGroup><ProjectReference Include="..\\..\\Alpha\\Alpha.Domain\\Alpha.Domain.csproj" /></ItemGroup></Project>`
      );
      const unscopedOverlap = scanBackendModularMonolithBoundaries(join(exclBeRepo, "SCRIPE-Backend")).filter(
        (v) => v.rule === "BE-008: Module Dependency Cycle"
      );
      expect(unscopedOverlap).toHaveLength(1);
      expect(unscopedOverlap[0].contributingFiles).toHaveLength(3);
      process.chdir(exclBeRepo);
      outChunks.length = 0;
      process.exitCode = 0;
      await archCheckCommand({ target: "backend", exclude: ["Gamma"], rules: ["BE-008"], json: true });
      const excludedBeReport = JSON.parse(outChunks.join("\n")) as {
        violations: Array<{ rule: string; message: string; contributingFiles?: string[] }>;
      };
      const survivingCycles = excludedBeReport.violations.filter((v) => v.rule === "BE-008: Module Dependency Cycle");
      expect(survivingCycles).toHaveLength(1);
      expect(survivingCycles[0].contributingFiles?.map((f) => f.replace(/\\/g, "/"))).toEqual([
        join(exclBeRepo, "SCRIPE-Backend/src/Modules/Alpha").replace(/\\/g, "/"),
        join(exclBeRepo, "SCRIPE-Backend/src/Modules/Beta").replace(/\\/g, "/"),
      ]);
    } finally {
      console.log = origLog;
      console.error = origErr;
      process.chdir(origCwd);
      process.exitCode = origExitCode;
    }
  });

  it("preserves distinct route attributions across bounded non-cyclic directory symlinks", ({ skip }) => {
    const dualAliasRoot = createTempWorkspace("scripe-dual-alias-");
    writeProjectFile(dualAliasRoot, "src/modules/crm/leads/src/domain/entities/Lead.ts", `export interface Lead {}\n`);
    const sharedRouteDir = join(dualAliasRoot, "src/shared-routes/crm-leads");
    writeProjectFile(
      dualAliasRoot,
      "src/shared-routes/crm-leads/index.tsx",
      `import { LeadsView } from "@modules/crm/leads/src/presentation/views/LeadsView";\nexport default function SharedLeads() { return <LeadsView />; }\n`
    );
    writeProjectFile(dualAliasRoot, "src/routes/.keep", "");
    try {
      const dirType = process.platform === "win32" ? "junction" : "dir";
      symlinkSync(sharedRouteDir, join(dualAliasRoot, "src/routes/leads-alias-a"), dirType);
      symlinkSync(sharedRouteDir, join(dualAliasRoot, "src/routes/leads-alias-b"), dirType);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | undefined)?.code;
      if (code === "EPERM" || code === "EACCES" || code === "ENOSYS") {
        skip();
        return;
      }
      throw err;
    }
    writeProjectFile(
      dualAliasRoot,
      "src/routes/leads-comma-dyn/index.tsx",
      `import { lazy as dynamic } from "react";\nconst LazyLeads = dynamic(() => import("@modules/crm/leads/src/presentation/views/LeadsView",));\nexport default function CommaDynLeads() { return <LazyLeads />; }\n`
    );
    const dualDiag: { truncatedDir?: string } = {};
    const dualOwnership = buildFrontendRouteOwnershipMap(dualAliasRoot, undefined, dualDiag);
    expect(dualDiag.truncatedDir).toBeUndefined();
    expect(dualOwnership.get("crm/leads::leads")?.map((r) => r.route).sort()).toEqual([
      "/leads-alias-a",
      "/leads-alias-b",
      "/leads-comma-dyn",
    ]);
  });

  it("bounds symlink diamond DAG traversal, skips excluded/unrequested naming trees, and fails closed when selected traversal truncates", async ({ skip }) => {
    const origCwd = process.cwd();
    const origLog = console.log;
    const origErr = console.error;
    const origExitCode = process.exitCode;
    const outChunks: string[] = [];
    const dagRepo = createTempWorkspace("scripe-symlink-dag-");
    writeProjectFile(
      dagRepo,
      "scripe.config.json",
      JSON.stringify({
        backend: { root: "./SCRIPE-Backend", solutionFile: "SCRIPE.slnx", modulesDir: "src/Modules", hostDir: "src/Host", coreDir: "src/Core" },
        frontend: { root: "./SCRIPE-Frontend", modulesDir: "src/modules", appDir: "src/routes", coreDir: "src/core", localesDir: "src/core/locales" },
        defaults: { targetFramework: "net10.0", languages: ["en", "ar"] },
      })
    );
    writeProjectFile(dagRepo, "SCRIPE-Frontend/src/modules/crm/leads/src/domain/entities/Lead.ts", `export interface Lead {}\n`);
    writeProjectFile(dagRepo, "SCRIPE-Frontend/src/routes/dag/node-0/leaf.ts", `export {};\n`);
    writeProjectFile(dagRepo, "SCRIPE-Backend/src/Archive/node-0/leaf.cs", `namespace Archive; public class Ok {}\n`);
    for (let lvl = 1; lvl <= 13; lvl++) {
      writeProjectFile(dagRepo, `SCRIPE-Frontend/src/routes/dag/node-${lvl}/.keep`, "");
      writeProjectFile(dagRepo, `SCRIPE-Backend/src/Archive/node-${lvl}/.keep`, "");
    }
    try {
      const dirType = process.platform === "win32" ? "junction" : "dir";
      for (let lvl = 0; lvl < 13; lvl++) {
        const feTarget = join(dagRepo, `SCRIPE-Frontend/src/routes/dag/node-${lvl + 1}`);
        symlinkSync(feTarget, join(dagRepo, `SCRIPE-Frontend/src/routes/dag/node-${lvl}/a`), dirType);
        symlinkSync(feTarget, join(dagRepo, `SCRIPE-Frontend/src/routes/dag/node-${lvl}/b`), dirType);
        const beTarget = join(dagRepo, `SCRIPE-Backend/src/Archive/node-${lvl + 1}`);
        symlinkSync(beTarget, join(dagRepo, `SCRIPE-Backend/src/Archive/node-${lvl}/a`), dirType);
        symlinkSync(beTarget, join(dagRepo, `SCRIPE-Backend/src/Archive/node-${lvl}/b`), dirType);
      }
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | undefined)?.code;
      if (code === "EPERM" || code === "EACCES" || code === "ENOSYS") {
        skip();
        return;
      }
      throw err;
    }

    const feRoot = join(dagRepo, "SCRIPE-Frontend");
    const dagOwnershipDiag: { truncatedDir?: string } = {};
    buildFrontendRouteOwnershipMap(feRoot, undefined, dagOwnershipDiag);
    expect(dagOwnershipDiag.truncatedDir).toBeTruthy();
    const dagGate = runFrontendArchSecurityGate(feRoot, ["FE-034"]);
    expect(dagGate.ok).toBe(false);
    expect(dagGate.criticalCount).toBeGreaterThanOrEqual(1);
    expect(dagGate.violations.some((v) => v.rule.startsWith("ARCH-INCOMPLETE:"))).toBe(true);

    const beDagGate = runBackendArchSecurityGate(join(dagRepo, "SCRIPE-Backend"), ["BE-036"]);
    expect(beDagGate.ok).toBe(false);
    expect(beDagGate.criticalCount).toBeGreaterThanOrEqual(1);
    expect(beDagGate.violations.some((v) => v.rule.startsWith("ARCH-INCOMPLETE:"))).toBe(true);

    try {
      console.log = (...args: unknown[]) => {
        outChunks.push(args.map((a) => String(a)).join(" "));
      };
      console.error = (...args: unknown[]) => {
        outChunks.push(args.map((a) => String(a)).join(" "));
      };
      process.chdir(dagRepo);

      // Quick depth skips route ownership traversal even when FE-032 is selected
      outChunks.length = 0;
      process.exitCode = 0;
      await archCheckCommand({ target: "frontend", depth: "quick", rules: ["FE-032"], json: true });
      const feQuickReport = JSON.parse(outChunks.join("\n")) as { bySeverity: { critical: number } };
      expect(feQuickReport.bySeverity.critical).toBe(0);

      // Selecting FE-035 must NOT fail with ARCH-INCOMPLETE from unrequested FE-034 naming traversal
      outChunks.length = 0;
      process.exitCode = 0;
      await archCheckCommand({ target: "frontend", rules: ["FE-035"], json: true });
      const fe035OnlyReport = JSON.parse(outChunks.join("\n")) as { bySeverity: { critical: number }; violations: Array<{ rule: string }> };
      expect(fe035OnlyReport.bySeverity.critical).toBe(0);

      // Selecting FE-034 while excluding `routes` skips `src/routes/dag` pre-traversal and avoids false ARCH-INCOMPLETE
      outChunks.length = 0;
      process.exitCode = 0;
      await archCheckCommand({ target: "frontend", exclude: ["routes"], rules: ["FE-034"], json: true });
      const fe034ExclReport = JSON.parse(outChunks.join("\n")) as { bySeverity: { critical: number } };
      expect(fe034ExclReport.bySeverity.critical).toBe(0);

      // Selecting FE-032 standalone skips FE-034 naming traversal even when a symlink DAG lives under modules/
      const modDagFeRoot = createTempWorkspace("scripe-mod-symlink-dag-");
      writeProjectFile(modDagFeRoot, "src/modules/crm/leads/src/domain/entities/Lead.ts", `export interface Lead {}\n`);
      writeProjectFile(modDagFeRoot, "src/modules/crm/leads/src/dag/node-0/leaf.ts", `export {};\n`);
      for (let lvl = 1; lvl <= 13; lvl++) {
        writeProjectFile(modDagFeRoot, `src/modules/crm/leads/src/dag/node-${lvl}/.keep`, "");
      }
      const modDagDirType = process.platform === "win32" ? "junction" : "dir";
      for (let lvl = 0; lvl < 13; lvl++) {
        const tgt = join(modDagFeRoot, `src/modules/crm/leads/src/dag/node-${lvl + 1}`);
        symlinkSync(tgt, join(modDagFeRoot, `src/modules/crm/leads/src/dag/node-${lvl}/a`), modDagDirType);
        symlinkSync(tgt, join(modDagFeRoot, `src/modules/crm/leads/src/dag/node-${lvl}/b`), modDagDirType);
      }
      const fe032OnlyModDag = runFrontendArchSecurityGate(modDagFeRoot, ["FE-032"]);
      expect(fe032OnlyModDag.violations.some((v) => v.rule.startsWith("ARCH-INCOMPLETE:"))).toBe(false);
      const fe034OnModDag = runFrontendArchSecurityGate(modDagFeRoot, ["FE-034"]);
      expect(fe034OnModDag.violations.some((v) => v.rule.startsWith("ARCH-INCOMPLETE:"))).toBe(true);

      // Selecting BE-036 while excluding `Archive` skips `src/Archive` pre-traversal and completes cleanly
      outChunks.length = 0;
      process.exitCode = 0;
      await archCheckCommand({ target: "backend", exclude: ["Archive"], rules: ["BE-036"], json: true });
      const be036CleanExclReport = JSON.parse(outChunks.join("\n")) as { bySeverity: { critical: number } };
      expect(be036CleanExclReport.bySeverity.critical).toBe(0);

      // Selecting BE-036 excludes matching owning topArea/module while preserving nested subdirs with the same name
      writeProjectFile(dagRepo, "SCRIPE-Backend/src/Orders/Orders.Domain/Archive/Wave1Bad.cs", `namespace Orders.Domain; public class NestedArchiveOk {}\n`);
      writeProjectFile(dagRepo, "SCRIPE-Backend/src/Modules/Inventory/Inventory.Domain/Wave1Bad.cs", `namespace Inventory.Domain; public class ExcludedInventoryOk {}\n`);
      writeProjectFile(dagRepo, "SCRIPE-Backend/src/Modules/Orders/Orders.Domain/Inventory/Wave1Bad.cs", `namespace Orders.Domain; public class NestedInventoryOk {}\n`);
      outChunks.length = 0;
      process.exitCode = 0;
      await archCheckCommand({ target: "backend", exclude: ["Archive", "Inventory"], rules: ["BE-036"], json: true });
      const be036ExclReport = JSON.parse(outChunks.join("\n")) as {
        bySeverity: { critical: number };
        violations: Array<{ rule: string; file?: string }>;
      };
      expect(be036ExclReport.violations.some((v) => v.rule.startsWith("ARCH-INCOMPLETE:"))).toBe(false);
      expect(be036ExclReport.bySeverity.critical).toBe(2);
      const be036Files = be036ExclReport.violations.map((v) => v.file?.replace(/\\/g, "/") ?? "");
      expect(be036Files.some((f) => f.endsWith("src/Orders/Orders.Domain/Archive/Wave1Bad.cs"))).toBe(true);
      expect(be036Files.some((f) => f.endsWith("src/Modules/Orders/Orders.Domain/Inventory/Wave1Bad.cs"))).toBe(true);
      expect(be036Files.some((f) => f.includes("src/Modules/Inventory/"))).toBe(false);

      // Partial module-name exclude (`Inv`) matches archCheckCommand module loop without touching nested subdirs
      outChunks.length = 0;
      process.exitCode = 0;
      await archCheckCommand({ target: "backend", exclude: ["Archive", "Inv"], rules: ["BE-036"], json: true });
      const be036PartialExcl = JSON.parse(outChunks.join("\n")) as {
        bySeverity: { critical: number };
        violations: Array<{ rule: string; file?: string }>;
      };
      expect(be036PartialExcl.violations.some((v) => v.rule.startsWith("ARCH-INCOMPLETE:"))).toBe(false);
      expect(be036PartialExcl.bySeverity.critical).toBe(2);

      // Partial FE module-name exclude (`cr`) skips `src/modules/crm/leads` DAG while keeping `sales/Wave1CrmBridge.ts`
      const fePartialRepo = createTempWorkspace("scripe-fe-partial-excl-");
      writeProjectFile(
        fePartialRepo,
        "scripe.config.json",
        JSON.stringify({
          backend: { root: "./SCRIPE-Backend", solutionFile: "SCRIPE.slnx", modulesDir: "src/Modules", hostDir: "src/Host", coreDir: "src/Core" },
          frontend: { root: "./SCRIPE-Frontend", modulesDir: "src/modules", appDir: "src/routes", coreDir: "src/core", localesDir: "src/core/locales" },
          defaults: { targetFramework: "net10.0", languages: ["en", "ar"] },
        })
      );
      writeProjectFile(fePartialRepo, "SCRIPE-Frontend/src/modules/crm/leads/src/domain/entities/Wave1CrmLead.ts", `export interface Wave1CrmLead {}\n`);
      writeProjectFile(fePartialRepo, "SCRIPE-Frontend/src/modules/sales/src/domain/entities/Wave1CrmBridge.ts", `export interface Wave1CrmBridge {}\n`);
      writeProjectFile(fePartialRepo, "SCRIPE-Frontend/src/modules/crm/leads/src/dag/node-0/leaf.ts", `export {};\n`);
      for (let lvl = 1; lvl <= 13; lvl++) {
        writeProjectFile(fePartialRepo, `SCRIPE-Frontend/src/modules/crm/leads/src/dag/node-${lvl}/.keep`, "");
      }
      for (let lvl = 0; lvl < 13; lvl++) {
        const tgt = join(fePartialRepo, `SCRIPE-Frontend/src/modules/crm/leads/src/dag/node-${lvl + 1}`);
        symlinkSync(tgt, join(fePartialRepo, `SCRIPE-Frontend/src/modules/crm/leads/src/dag/node-${lvl}/a`), modDagDirType);
        symlinkSync(tgt, join(fePartialRepo, `SCRIPE-Frontend/src/modules/crm/leads/src/dag/node-${lvl}/b`), modDagDirType);
      }
      process.chdir(fePartialRepo);
      outChunks.length = 0;
      process.exitCode = 0;
      await archCheckCommand({ target: "frontend", exclude: ["cr"], rules: ["FE-034"], json: true });
      const fePartialReport = JSON.parse(outChunks.join("\n")) as {
        bySeverity: { critical: number };
        violations: Array<{ rule: string; file?: string }>;
      };
      expect(fePartialReport.violations.some((v) => v.rule.startsWith("ARCH-INCOMPLETE:"))).toBe(false);
      expect(fePartialReport.violations.map((v) => v.file?.replace(/\\/g, "/"))).toEqual([
        join(fePartialRepo, "SCRIPE-Frontend/src/modules/sales/src/domain/entities/Wave1CrmBridge.ts").replace(/\\/g, "/"),
      ]);

      // Backend check gate and arch-check allocate independent per-module traversal budgets (>8,000 combined, <8,000 per module)
      const splitBeRepo = createTempWorkspace("scripe-be-permod-budget-");
      writeProjectFile(
        splitBeRepo,
        "scripe.config.json",
        JSON.stringify({
          backend: { root: "./SCRIPE-Backend", solutionFile: "SCRIPE.slnx", modulesDir: "src/Modules", hostDir: "src/Host", coreDir: "src/Core" },
          frontend: { root: "./SCRIPE-Frontend", modulesDir: "src/modules", appDir: "src/routes", coreDir: "src/core", localesDir: "src/core/locales" },
          defaults: { targetFramework: "net10.0", languages: ["en", "ar"] },
        })
      );
      for (const m of ["ModA", "ModB", "ModC", "ModD", "ModE"]) {
        writeProjectFile(splitBeRepo, `SCRIPE-Backend/src/Modules/${m}/${m}.Domain/${m}.Domain.csproj`, `<Project Sdk="Microsoft.NET.Sdk" />`);
        writeProjectFile(splitBeRepo, `SCRIPE-Backend/src/Modules/${m}/${m}.Application/${m}.Application.csproj`, `<Project Sdk="Microsoft.NET.Sdk" />`);
        writeProjectFile(splitBeRepo, `SCRIPE-Backend/src/Modules/${m}/${m}.Infrastructure/${m}.Infrastructure.csproj`, `<Project Sdk="Microsoft.NET.Sdk" />`);
        writeProjectFile(splitBeRepo, `SCRIPE-Backend/src/Modules/${m}/dag/node-0/leaf.cs`, `namespace ${m}; public class Ok {}\n`);
        for (let lvl = 1; lvl <= 9; lvl++) {
          writeProjectFile(splitBeRepo, `SCRIPE-Backend/src/Modules/${m}/dag/node-${lvl}/.keep`, "");
        }
        for (let lvl = 0; lvl < 9; lvl++) {
          const tgt = join(splitBeRepo, `SCRIPE-Backend/src/Modules/${m}/dag/node-${lvl + 1}`);
          symlinkSync(tgt, join(splitBeRepo, `SCRIPE-Backend/src/Modules/${m}/dag/node-${lvl}/a`), modDagDirType);
          symlinkSync(tgt, join(splitBeRepo, `SCRIPE-Backend/src/Modules/${m}/dag/node-${lvl}/b`), modDagDirType);
        }
      }
      const splitCheckGate = runBackendArchSecurityGate(join(splitBeRepo, "SCRIPE-Backend"), ["BE-036"]);
      expect(splitCheckGate.ok).toBe(true);
      expect(splitCheckGate.violations).toHaveLength(0);
      process.chdir(splitBeRepo);
      outChunks.length = 0;
      process.exitCode = 0;
      await archCheckCommand({ target: "backend", rules: ["BE-036"], json: true });
      const splitArchReport = JSON.parse(outChunks.join("\n")) as { bySeverity: { critical: number }; violations: Array<{ rule: string }> };
      expect(splitArchReport.bySeverity.critical).toBe(0);
      expect(splitArchReport.violations).toHaveLength(0);
    } finally {
      console.log = origLog;
      console.error = origErr;
      process.chdir(origCwd);
      process.exitCode = origExitCode;
    }
  });
});
