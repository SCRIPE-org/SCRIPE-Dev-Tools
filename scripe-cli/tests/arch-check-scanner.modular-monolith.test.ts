import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  scanBackendModule,
  scanFrontendFeature,
  scanMobileApp,
} from "../src/commands/arch-check-scanner.js";
import {
  scanBackendModularMonolithBoundaries,
  scanFrontendCoreBoundaryGates,
} from "../src/commands/arch-check-security-rules.js";
import { runBackendArchSecurityGate } from "../src/commands/check.js";

function scaffoldBackendModule(
  modulesDir: string,
  moduleName: string,
  opts?: { applicationXml?: string; domainXml?: string }
): {
  modDir: string;
  domain: string;
  application: string;
  infrastructure: string;
} {
  const modDir = join(modulesDir, moduleName);
  const domain = join(modDir, `${moduleName}.Domain`);
  const application = join(modDir, `${moduleName}.Application`);
  const infrastructure = join(modDir, `${moduleName}.Infrastructure`);
  mkdirSync(join(domain, "Entities"), { recursive: true });
  mkdirSync(join(application, "Commands"), { recursive: true });
  mkdirSync(join(application, "Queries"), { recursive: true });
  mkdirSync(join(application, "DTOs"), { recursive: true });
  mkdirSync(join(infrastructure, "Persistence", "Configurations"), { recursive: true });
  mkdirSync(join(infrastructure, "BackgroundJobs"), { recursive: true });

  writeFileSync(
    join(domain, `${moduleName}.Domain.csproj`),
    opts?.domainXml ?? `<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net10.0</TargetFramework></PropertyGroup></Project>`,
    "utf-8"
  );
  writeFileSync(
    join(application, `${moduleName}.Application.csproj`),
    opts?.applicationXml ?? `<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net10.0</TargetFramework></PropertyGroup></Project>`,
    "utf-8"
  );
  writeFileSync(
    join(infrastructure, `${moduleName}.Infrastructure.csproj`),
    `<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net10.0</TargetFramework></PropertyGroup></Project>`,
    "utf-8"
  );
  writeFileSync(join(application, "DTOs", "SampleDto.cs"), "namespace Sample; public record SampleDto(Guid Id);\n", "utf-8");

  return { modDir, domain, application, infrastructure };
}

describe("arch-check Modular Monolith & Hardening Regression Suite", () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "scripe-arch-mm-"));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("BE-001 & BE-002 & BE-022: catches extra module csproj, ignores secondary partial entities, and accepts AddAutoJob<T>()", () => {
    const backendRoot = join(root, "backend");
    const modulesDir = join(backendRoot, "src", "Modules");
    const { modDir, domain, infrastructure } = scaffoldBackendModule(modulesDir, "Venue");

    // Extra forbidden 4th project
    writeFileSync(join(modDir, "Venue.SharedKernel.csproj"), "<Project />", "utf-8");

    // Partial entity split across two files
    writeFileSync(
      join(domain, "Entities", "Court.cs"),
      "namespace Venue.Domain.Entities;\npublic partial class Court : AuditableEntity {\n  public string Name { get; set; } = string.Empty;\n}\n",
      "utf-8"
    );
    writeFileSync(
      join(domain, "Entities", "Court.Audit.cs"),
      "namespace Venue.Domain.Entities;\npublic partial class Court {\n  public int MaintenanceCount { get; set; }\n}\n",
      "utf-8"
    );

    // AddAutoJob<T>() registration vs unregistered job
    writeFileSync(
      join(infrastructure, "BackgroundJobs", "SyncCourtsJob.cs"),
      "public class SyncCourtsJob : IAutoRegisteredJob {}\n",
      "utf-8"
    );
    writeFileSync(
      join(infrastructure, "BackgroundJobs", "OrphanJob.cs"),
      "public class OrphanJob : IAutoRegisteredJob {}\n",
      "utf-8"
    );
    writeFileSync(
      join(infrastructure, "DependencyInjection.cs"),
      "public static class DependencyInjection { public static void Add() { services.AddAutoJob<SyncCourtsJob>(); } }\n",
      "utf-8"
    );

    const violations = scanBackendModule(modulesDir, "Venue", "deep", root);
    expect(violations.some((v) => v.rule.startsWith("BE-001") && v.message.includes("Venue.SharedKernel.csproj"))).toBe(true);
    expect(violations.filter((v) => v.rule.startsWith("BE-002"))).toHaveLength(0);
    expect(violations.some((v) => v.rule.startsWith("BE-022") && v.message.includes("SyncCourtsJob"))).toBe(false);
    expect(violations.some((v) => v.rule.startsWith("BE-022") && v.message.includes("OrphanJob"))).toBe(true);
  });

  it("BE-007 & BE-008 & BE-050 & BE-051: catches primary-ctor host controller leaks, cycles, handler IServiceProvider, and non-exempt Application EF Core", () => {
    const backendRoot = join(root, "backend");
    const modulesDir = join(backendRoot, "src", "Modules");

    // Cycle: Alpha.Application -> Beta.Domain, Beta.Application -> Alpha.Domain + EF Core
    scaffoldBackendModule(modulesDir, "Alpha", {
      applicationXml: `<Project><ItemGroup><ProjectReference Include="../../../Modules/Beta/Beta.Domain/Beta.Domain.csproj" /></ItemGroup></Project>`,
    });
    scaffoldBackendModule(modulesDir, "Beta", {
      applicationXml: `<Project><ItemGroup>
        <ProjectReference Include="../../../Modules/Alpha/Alpha.Domain/Alpha.Domain.csproj" />
        <PackageReference Include="Microsoft.EntityFrameworkCore" Version="10.0.14" />
      </ItemGroup></Project>`,
    });
    // Tracked exception module Finance should be allowed for EF Core
    scaffoldBackendModule(modulesDir, "Finance", {
      applicationXml: `<Project><ItemGroup><PackageReference Include="Microsoft.EntityFrameworkCore" Version="10.0.14" /></ItemGroup></Project>`,
    });

    // Handler using IServiceProvider service locator
    writeFileSync(
      join(modulesDir, "Alpha", "Alpha.Application", "Commands", "DoWorkCommandHandler.cs"),
      `public sealed class DoWorkCommandHandler(IServiceProvider sp) { }\n`,
      "utf-8"
    );

    // Unmapped host controller directory (e.g. System/) with primary ctor repository injection
    const sysControllers = join(backendRoot, "src", "Host", "API", "Controllers", "System");
    mkdirSync(sysControllers, { recursive: true });
    writeFileSync(
      join(sysControllers, "SystemProbeController.cs"),
      `public sealed class SystemProbeController(IOrderRepository repo) : ControllerBase {}\n`,
      "utf-8"
    );

    const violations = scanBackendModularMonolithBoundaries(backendRoot);
    expect(violations.some((v) => v.rule.startsWith("BE-008") && v.message.includes("->"))).toBe(true);
    expect(violations.some((v) => v.rule.startsWith("BE-050") && v.file?.includes("DoWorkCommandHandler.cs"))).toBe(true);
    expect(violations.some((v) => v.rule.startsWith("BE-051") && v.module === "Beta")).toBe(true);
    expect(violations.some((v) => v.rule.startsWith("BE-051") && v.module === "Finance")).toBe(false);
    expect(violations.some((v) => v.rule.startsWith("BE-007") && v.file?.includes("SystemProbeController.cs"))).toBe(true);
  });

  it("FE-011 & FE-012 & FE-018: recursively catches nested component data/DI/multiline @/modules cross-imports without static data FP", () => {
    const feRoot = join(root, "frontend");
    const crmMod = join(feRoot, "src", "modules", "crm");
    const leadsSrc = join(crmMod, "leads", "src");
    const nestedStudio = join(leadsSrc, "presentation", "components", "studio");
    mkdirSync(nestedStudio, { recursive: true });
    mkdirSync(join(leadsSrc, "domain", "entities"), { recursive: true });
    mkdirSync(join(leadsSrc, "domain", "interfaces"), { recursive: true });
    mkdirSync(join(leadsSrc, "data", "models"), { recursive: true });
    mkdirSync(join(leadsSrc, "data", "mappers"), { recursive: true });
    mkdirSync(join(leadsSrc, "data", "services"), { recursive: true });
    mkdirSync(join(leadsSrc, "data", "repositories"), { recursive: true });
    mkdirSync(join(leadsSrc, "presentation", "viewmodels"), { recursive: true });
    mkdirSync(join(leadsSrc, "presentation", "views"), { recursive: true });
    writeFileSync(join(crmMod, "di.ts"), "export const crmContainer = {};\n", "utf-8");
    writeFileSync(join(crmMod, "index.ts"), "export {};\n", "utf-8");

    // Forbidden nested component import of concrete data model + @/modules/venue cross-import + concrete sibling import vs shared/types barrels
    writeFileSync(
      join(nestedStudio, "NestedPanel.tsx"),
      [
        `import {`,
        `  LeadDto,`,
        `} from "../../../data/models/LeadDto";`,
        `import { VenueCard } from "@/modules/venue/shared";`,
        `import { COUNTRIES } from "../data/worldMapData";`,
        `import { QuoteLine } from "../../domain/models/quote.types";`,
        `import { CrmWorkflowDef } from "@modules/crm/workflows";`,
        `import { SharedType } from "@modules/crm/types";`,
        `import { SharedBadge } from "@modules/crm/shared";`,
        `export function NestedPanel() { return null; }`,
      ].join("\n"),
      "utf-8"
    );

    const viewFile = join(leadsSrc, "presentation", "views", "LeadListView.tsx");
    writeFileSync(
      viewFile,
      `import { LeadDialogsContainer } from "./LeadDialogsContainer";\nexport function LeadListView() { return null; }\n`,
      "utf-8"
    );

    const violations = scanFrontendFeature(leadsSrc, "leads", "crm", "deep", crmMod);
    expect(violations.some((v) => v.rule.startsWith("FE-012") && v.file?.includes("NestedPanel.tsx") && v.actual?.includes("data/models"))).toBe(true);
    expect(violations.some((v) => v.rule.startsWith("FE-018") && v.file?.includes("NestedPanel.tsx") && v.actual?.includes("venue"))).toBe(true);
    expect(violations.some((v) => v.rule.startsWith("FE-018") && v.actual?.includes('"@modules/crm/workflows"'))).toBe(true);
    expect(violations.some((v) => v.rule.startsWith("FE-018") && (v.actual?.includes("@modules/crm/types") || v.actual?.includes("@modules/crm/shared")))).toBe(false);
    expect(violations.some((v) => v.rule === "FE-018: View→DI" && v.file?.includes("LeadListView.tsx"))).toBe(false);
    // Static UI data helper & domain/models must not trigger FE-012
    expect(violations.filter((v) => v.rule.startsWith("FE-012") && (v.actual?.includes("worldMapData") || v.actual?.includes("domain/models")))).toHaveLength(0);
  });

  it("FE-039 & FE-040 & FE-041: catches Core->Module static runtime imports, core/ui API leaks, and unscoped CRUD query hooks", () => {
    const feRoot = join(root, "frontend");
    const coreDir = join(feRoot, "src", "core");
    mkdirSync(join(coreDir, "hooks"), { recursive: true });
    mkdirSync(join(coreDir, "ui"), { recursive: true });
    mkdirSync(join(coreDir, "crud", "hooks"), { recursive: true });
    mkdirSync(join(coreDir, "services"), { recursive: true });

    writeFileSync(
      join(coreDir, "hooks", "useBadCoreHook.ts"),
      `import { crmContainer } from "@modules/crm/di";\nexport const x = crmContainer;\n`,
      "utf-8"
    );
    writeFileSync(
      join(coreDir, "services", "module-bridges.ts"),
      `import type { ITenantRepository } from "@modules/identity/tenants";\nexport async function getRepo() { const { identityContainer } = await import("@modules/identity/di"); return identityContainer; }\n`,
      "utf-8"
    );
    writeFileSync(
      join(coreDir, "ui", "leaky-button.tsx"),
      `import { getModuleApiService } from "@core/services/api-factory";\nexport const Leaky = () => { void getModuleApiService; return null; };\n`,
      "utf-8"
    );
    writeFileSync(
      join(coreDir, "crud", "hooks", "useUnscopedQuery.ts"),
      `import { useQuery } from "@tanstack/react-query";\nexport function useUnscoped() { return useQuery({ queryKey: ["items"], queryFn: async () => [] }); }\n`,
      "utf-8"
    );

    const violations = scanFrontendCoreBoundaryGates(feRoot);
    expect(violations.some((v) => v.rule.startsWith("FE-039") && v.file?.includes("useBadCoreHook.ts"))).toBe(true);
    expect(violations.some((v) => v.rule.startsWith("FE-039") && v.file?.includes("module-bridges.ts"))).toBe(false);
    expect(violations.some((v) => v.rule.startsWith("FE-040") && v.file?.includes("leaky-button.tsx"))).toBe(true);
    expect(violations.some((v) => v.rule.startsWith("FE-041") && v.file?.includes("useUnscopedQuery.ts"))).toBe(true);
  });

  it("MO-004: catches presentation -> data imports in Flutter mobile features", () => {
    const mobileRoot = join(root, "mobile");
    const presDir = join(mobileRoot, "lib", "features", "auth", "presentation", "views");
    mkdirSync(presDir, { recursive: true });
    writeFileSync(
      join(presDir, "login_view.dart"),
      `import 'package:coach_app/features/auth/data/models/login_dto.dart';\nclass LoginView {}\n`,
      "utf-8"
    );

    const violations = scanMobileApp(mobileRoot);
    expect(violations.some((v) => v.rule.startsWith("MO-004") && v.file?.includes("login_view.dart"))).toBe(true);
  });

  it("FE-018: permits flat module self-import via @/modules/<mod>/<feat>/src/... without classifying src as sibling", () => {
    const feRoot = join(root, "frontend-flat");
    const venueMod = join(feRoot, "src", "modules", "venue");
    const facSrc = join(venueMod, "facility", "src");
    mkdirSync(join(facSrc, "presentation", "views"), { recursive: true });
    mkdirSync(join(facSrc, "domain", "entities"), { recursive: true });
    writeFileSync(join(venueMod, "di.ts"), "export const venueContainer = {};\n", "utf-8");
    writeFileSync(join(venueMod, "index.ts"), "export {};\n", "utf-8");
    writeFileSync(
      join(facSrc, "presentation", "views", "CourtView.tsx"),
      `import type { Court } from "@/modules/venue/facility/src/domain/entities/Court";\nexport function CourtView() { return null; }\n`,
      "utf-8"
    );

    const violations = scanFrontendFeature(facSrc, "facility", "venue", "deep", join(venueMod, "facility"));
    expect(violations.filter((v) => v.rule.startsWith("FE-018"))).toHaveLength(0);
  });

  it("BE-022 & BE-008 & BE-021: strips DI comments, parses unordered ProjectReference attributes, resolves relative paths, and enforces BE-008 in check gate", () => {
    const backendRoot = join(root, "backend-edge");
    const modulesDir = join(backendRoot, "src", "Modules");
    const alpha = scaffoldBackendModule(modulesDir, "Alpha", {
      applicationXml: `<Project Sdk="Microsoft.NET.Sdk"><ItemGroup>
        <ProjectReference Condition="true" Include="../Alpha.Infrastructure/Alpha.Infrastructure.csproj" />
        <ProjectReference Condition="true" Include="../../Beta/Beta.Domain/Beta.Domain.csproj" />
      </ItemGroup></Project>`,
    });
    scaffoldBackendModule(modulesDir, "Beta", {
      applicationXml: `<Project Sdk="Microsoft.NET.Sdk"><ItemGroup>
        <ProjectReference Include="../../Alpha/Alpha.Domain/Alpha.Domain.csproj" />
      </ItemGroup></Project>`,
    });
    const bgDir = join(alpha.infrastructure, "BackgroundJobs");
    mkdirSync(bgDir, { recursive: true });
    writeFileSync(
      join(bgDir, "SyncCourtsJob.cs"),
      `public class SyncCourtsJob : IAutoRegisteredJob { public Task ExecuteAsync(CancellationToken ct) => Task.CompletedTask; }\n`,
      "utf-8"
    );
    writeFileSync(
      join(alpha.infrastructure, "DependencyInjection.cs"),
      `// services.AddAutoJob<SyncCourtsJob>();\n/* services.AddScoped<SyncCourtsJob>(); */\n`,
      "utf-8"
    );

    const modViolations = scanBackendModule(modulesDir, "Alpha", "deep", root);
    expect(modViolations.some((v) => v.rule.startsWith("BE-022"))).toBe(true);
    expect(modViolations.some((v) => v.rule === "BE-008: Dependency Direction")).toBe(true);
    expect(modViolations.some((v) => v.rule === "BE-008: Cross-Module Reference")).toBe(true);
    expect(modViolations.some((v) => v.rule === "BE-021: Cross-Module Reference")).toBe(true);

    const gate = runBackendArchSecurityGate(backendRoot, ["BE-008"]);
    expect(gate.ok).toBe(false);
    expect(gate.violations.some((v) => v.rule === "BE-008: Dependency Direction")).toBe(true);
    expect(gate.violations.some((v) => v.rule.startsWith("BE-008") && v.message.includes("->"))).toBe(true);
  });

  it("FE-039 & FE-041 & MO-004: enforces declaration boundaries, side-effect imports, generic per-query keys, and multiline/comment-stripped Dart imports", () => {
    const feRoot = join(root, "frontend-edge");
    const coreDir = join(feRoot, "src", "core");
    mkdirSync(join(coreDir, "hooks"), { recursive: true });
    mkdirSync(join(coreDir, "crud", "hooks"), { recursive: true });

    // Permitted: value import from react followed by import type from @modules
    writeFileSync(
      join(coreDir, "hooks", "useSafeTypeOnly.ts"),
      `import { useMemo } from "react";\nimport type { X } from "@modules/crm/types";\nexport const fn = () => useMemo(() => null as X | null, []);\n`,
      "utf-8"
    );
    // Forbidden: side-effect runtime import
    writeFileSync(
      join(coreDir, "hooks", "useSideEffect.ts"),
      `import "@modules/crm/init";\nexport const ok = true;\n`,
      "utf-8"
    );
    // Generic useQuery<Item[]> where tenantId is only in queryFn, NOT queryKey
    writeFileSync(
      join(coreDir, "crud", "hooks", "useGenericUnscoped.ts"),
      `import { useQuery } from "@tanstack/react-query";\nexport function useGenericUnscoped(tenantId: string) { return useQuery<string[]>({ queryKey: ["items"], queryFn: () => Promise.resolve([tenantId]) }); }\n`,
      "utf-8"
    );
    // Properly scoped generic useQuery<Item[]>
    writeFileSync(
      join(coreDir, "crud", "hooks", "useGenericScoped.ts"),
      `import { useQuery } from "@tanstack/react-query";\nexport function useGenericScoped(tenantId: string) { return useQuery<string[]>({ queryKey: ["items", tenantId], queryFn: () => Promise.resolve([]) }); }\n`,
      "utf-8"
    );

    const feViolations = scanFrontendCoreBoundaryGates(feRoot);
    expect(feViolations.some((v) => v.rule.startsWith("FE-039") && v.file?.includes("useSafeTypeOnly.ts"))).toBe(false);
    expect(feViolations.some((v) => v.rule.startsWith("FE-039") && v.file?.includes("useSideEffect.ts"))).toBe(true);
    expect(feViolations.some((v) => v.rule.startsWith("FE-041") && v.file?.includes("useGenericUnscoped.ts"))).toBe(true);
    expect(feViolations.some((v) => v.rule.startsWith("FE-041") && v.file?.includes("useGenericScoped.ts"))).toBe(false);

    // MO-004: multiline Dart import caught; block-commented Dart import ignored
    const mobileRoot = join(root, "mobile-edge");
    const presDir = join(mobileRoot, "lib", "features", "auth", "presentation", "views");
    mkdirSync(presDir, { recursive: true });
    writeFileSync(
      join(presDir, "multiline_view.dart"),
      `/* import 'package:coach_app/features/auth/data/models/commented_dto.dart'; */\nimport\n  'package:coach_app/features/auth/data/models/login_dto.dart';\nclass MultilineView {}\n`,
      "utf-8"
    );
    writeFileSync(
      join(presDir, "comment_only_view.dart"),
      `/*\nimport 'package:coach_app/features/auth/data/models/ignored_dto.dart';\n*/\nclass CleanView {}\n`,
      "utf-8"
    );

    const mobViolations = scanMobileApp(mobileRoot);
    expect(mobViolations.filter((v) => v.file?.includes("multiline_view.dart"))).toHaveLength(1);
    expect(mobViolations.filter((v) => v.file?.includes("comment_only_view.dart"))).toHaveLength(0);
  });

  it("CodeRabbit Round-2: strips XML comments, ignores template literals, parses string parens/keys in FE-041, aligns BE-008 identity, keeps exact MO-004 line, and enforces direct FE-012 data imports", () => {
    const backendRoot = join(root, "backend-cr2");
    const modulesDir = join(backendRoot, "src", "Modules");

    // 1. Commented-out cross-module ProjectReference and PackageReference must NOT trigger BE-008/BE-021/BE-051
    scaffoldBackendModule(modulesDir, "Alpha", {
      applicationXml: `<Project Sdk="Microsoft.NET.Sdk"><ItemGroup>
        <!-- <ProjectReference Include="../../../Modules/Beta/Beta.Domain/Beta.Domain.csproj" /> -->
        <!-- <PackageReference Include="Microsoft.EntityFrameworkCore" Version="10.0.15" /> -->
      </ItemGroup></Project>`,
    });
    // 2. Single-quoted attribute-reordered PackageReference triggers BE-051; Infra ref deduplicates cleanly in BE-008
    scaffoldBackendModule(modulesDir, "Beta", {
      applicationXml: `<Project Sdk="Microsoft.NET.Sdk"><ItemGroup>
        <ProjectReference Include='../Beta.Infrastructure/Beta.Infrastructure.csproj' />
        <PackageReference Version="10.0.15" Include='Microsoft.EntityFrameworkCore.SqlServer' />
      </ItemGroup></Project>`,
    });

    const alphaModViolations = scanBackendModule(modulesDir, "Alpha", "deep", root);
    expect(alphaModViolations.some((v) => v.rule.startsWith("BE-008") || v.rule.startsWith("BE-021"))).toBe(false);

    const mmViolations = scanBackendModularMonolithBoundaries(backendRoot);
    expect(mmViolations.some((v) => v.module === "Alpha" && v.rule.startsWith("BE-008"))).toBe(false);
    expect(mmViolations.some((v) => v.module === "Alpha" && v.rule.startsWith("BE-051"))).toBe(false);
    expect(mmViolations.some((v) => v.module === "Beta" && v.rule.startsWith("BE-051"))).toBe(true);

    const betaModDirViolation = scanBackendModule(modulesDir, "Beta", "deep", root).find(
      (v) => v.rule === "BE-008: Dependency Direction"
    );
    const betaMmDirViolation = mmViolations.find(
      (v) => v.module === "Beta" && v.rule === "BE-008: Dependency Direction"
    );
    expect(betaModDirViolation?.actual).toBe("../Beta.Infrastructure/Beta.Infrastructure.csproj");
    expect(betaMmDirViolation?.actual).toBe(betaModDirViolation?.actual);

    // 3. Frontend: FE-039 template literal ignored; FE-041 string ")" & string-literal "tenantId"; FE-012 same-feature ../../data/client
    const feRoot = join(root, "frontend-cr2");
    const coreDir = join(feRoot, "src", "core");
    mkdirSync(join(coreDir, "docs"), { recursive: true });
    mkdirSync(join(coreDir, "crud", "hooks"), { recursive: true });

    writeFileSync(
      join(coreDir, "docs", "snippet.ts"),
      "export const docExample = `\nimport { crmContainer } from \"@modules/crm/di\";\n`;\n",
      "utf-8"
    );
    writeFileSync(
      join(coreDir, "crud", "hooks", "useParensInFn.ts"),
      `import { useQuery } from "@tanstack/react-query";
function load(_s: string) { return Promise.resolve([]); }
export function useParensInFn(tenantId: string) {
  return useQuery({ queryFn: () => load(")"), queryKey: ["items", tenantId] });
}
`,
      "utf-8"
    );
    writeFileSync(
      join(coreDir, "crud", "hooks", "useStringLiteralTenantKey.ts"),
      `import { useQuery } from "@tanstack/react-query";
export function useStringLiteralTenantKey() {
  return useQuery({ queryKey: ["tenantId", "items"], queryFn: async () => [] });
}
`,
      "utf-8"
    );

    const feCoreViolations = scanFrontendCoreBoundaryGates(feRoot);
    expect(feCoreViolations.some((v) => v.rule.startsWith("FE-039") && v.file?.includes("snippet.ts"))).toBe(false);
    expect(feCoreViolations.some((v) => v.rule.startsWith("FE-041") && v.file?.includes("useParensInFn.ts"))).toBe(false);
    expect(feCoreViolations.some((v) => v.rule.startsWith("FE-041") && v.file?.includes("useStringLiteralTenantKey.ts"))).toBe(true);

    // FE-012 direct ../../data/<client> from presentation/views
    const crmDir = join(feRoot, "src", "modules", "crm");
    const leadsSrc = join(crmDir, "leads", "src");
    mkdirSync(join(leadsSrc, "presentation", "views"), { recursive: true });
    mkdirSync(join(leadsSrc, "data"), { recursive: true });
    writeFileSync(join(crmDir, "di.ts"), "export const crmContainer = {};\n", "utf-8");
    writeFileSync(
      join(leadsSrc, "presentation", "views", "DirectDataView.tsx"),
      `import { leadsHttpClient } from "../../data/leadsHttpClient";\nexport function DirectDataView() { void leadsHttpClient; return null; }\n`,
      "utf-8"
    );
    const leadsViolations = scanFrontendFeature(leadsSrc, "leads", "crm", "deep", crmDir);
    expect(leadsViolations.some((v) => v.rule === "FE-012: View→Data" && v.file?.includes("DirectDataView.tsx"))).toBe(true);

    // 4. MO-004 exact line calculation across multiple blank lines
    const mobileRoot = join(root, "mobile-cr2");
    const presDir = join(mobileRoot, "lib", "features", "auth", "presentation", "views");
    mkdirSync(presDir, { recursive: true });
    writeFileSync(
      join(presDir, "blank_lines_view.dart"),
      `\n\nimport '../data/model.dart';\nclass BlankLinesView {}\n`,
      "utf-8"
    );
    const mobViolations = scanMobileApp(mobileRoot);
    const hit = mobViolations.find((v) => v.file?.includes("blank_lines_view.dart"));
    expect(hit?.line).toBe(3);
  });
});
