import { describe, it, expect } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "fs";
import { join } from "path";
import { tmpdir } from "os";
import {
  buildFrontendRouteOwnershipMap,
  calculateScore,
  discoverFrontendModules,
  scanFrontendFeature,
} from "../src/commands/arch-check-scanner.js";

function withTempFrontend(run: (root: string) => void): void {
  const root = mkdtempSync(join(tmpdir(), "scripe-arch-fe-"));
  try {
    run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function createValidFeature(root: string, modPath: string, featureName: string): {
  moduleRoot: string;
  srcPath: string;
} {
  const moduleRoot = join(root, "src", "modules", ...modPath.split("/"));
  const srcPath = join(moduleRoot, featureName, "src");
  const dirs = [
    "domain/entities",
    "domain/interfaces",
    "data/models",
    "data/mappers",
    "data/services",
    "data/repositories",
    "presentation/viewmodels",
    "presentation/views",
    "presentation/stores",
  ];
  for (const dir of dirs) {
    mkdirSync(join(srcPath, dir), { recursive: true });
  }
  writeFileSync(join(moduleRoot, "di.ts"), "/** DI container */\nexport const container = {};\n");
  writeFileSync(join(moduleRoot, "index.ts"), "/** Public barrel */\nexport {};\n");
  writeFileSync(
    join(srcPath, "domain", "entities", "CourtEntity.ts"),
    [
      "/** Court entity */",
      "export class CourtEntity {",
      "  constructor(private readonly data: { id: string }) {}",
      "  copyWith(updates: Partial<{ id: string }>) { return new CourtEntity({ ...this.data, ...updates }); }",
      "}",
    ].join("\n")
  );
  writeFileSync(
    join(srcPath, "domain", "interfaces", "ICourtService.ts"),
    "/** Service interface */\nexport interface ICourtService { list(): Promise<unknown[]>; }\n"
  );
  writeFileSync(
    join(srcPath, "domain", "interfaces", "ICourtRepository.ts"),
    "/** Repository interface */\nexport interface ICourtRepository { list(): Promise<unknown[]>; }\n"
  );
  writeFileSync(
    join(srcPath, "data", "models", "CourtModel.ts"),
    "/** Court DTO */\nexport interface CourtDto { id: string; }\n"
  );
  writeFileSync(
    join(srcPath, "data", "mappers", "CourtMapper.ts"),
    [
      'import { CourtEntity } from "../../domain/entities/CourtEntity";',
      'import type { CourtDto } from "../models/CourtModel";',
      "/** Court mapper */",
      "export class CourtMapper {",
      "  static toEntity(dto: CourtDto): CourtEntity { return new CourtEntity({ id: dto.id }); }",
      "}",
    ].join("\n")
  );
  writeFileSync(
    join(srcPath, "data", "services", "CourtService.ts"),
    [
      "/** Court service */",
      "export class CourtService { constructor(private readonly api: IApiService) {} }",
    ].join("\n")
  );
  writeFileSync(
    join(srcPath, "data", "repositories", "CourtRepository.ts"),
    [
      'import { CourtMapper } from "../mappers/CourtMapper";',
      "/** Court repo */",
      "export class CourtRepository {",
      "  mapOne(dto: { id: string }) { return CourtMapper.toEntity(dto); }",
      "}",
    ].join("\n")
  );
  writeFileSync(
    join(srcPath, "presentation", "viewmodels", "useCourtViewModel.ts"),
    [
      '"use client";',
      'import { useState } from "react";',
      "/** Court VM */",
      "export function useCourtViewModel() {",
      "  const [count, setCount] = useState(0);",
      "  return { count, setCount };",
      "}",
    ].join("\n")
  );
  writeFileSync(
    join(srcPath, "presentation", "views", "CourtView.tsx"),
    [
      '"use client";',
      "/** Court view */",
      "export function CourtView() { return null; }",
    ].join("\n")
  );
  return { moduleRoot, srcPath };
}

describe("arch-check-scanner frontend rules (FE-025, FE-030..FE-033)", () => {
  describe("FE-025: Hook Naming & Authenticity", () => {
    it("flags top-level non-use* file in presentation/viewmodels/", () => {
      withTempFrontend((root) => {
        const { moduleRoot, srcPath } = createValidFeature(root, "crm", "opportunities");
        writeFileSync(join(srcPath, "presentation", "viewmodels", "opportunityHelpers.ts"), "export const x = 1;\n");
        const violations = scanFrontendFeature(srcPath, "opportunities", "crm", "deep", moduleRoot);
        const hits = violations.filter((v) => v.rule.startsWith("FE-025"));
        expect(hits).toHaveLength(1);
        expect(hits[0].severity).toBe("warning");
      });
    });

    it("exempts helper subdirectories while flagging fake use* hooks recursively", () => {
      withTempFrontend((root) => {
        const { moduleRoot, srcPath } = createValidFeature(root, "crm", "opportunities");
        mkdirSync(join(srcPath, "presentation", "viewmodels", "sub"), { recursive: true });
        writeFileSync(join(srcPath, "presentation", "viewmodels", "sub", "helper.ts"), "export const h = 1;\n");
        writeFileSync(
          join(srcPath, "presentation", "viewmodels", "sub", "useFake.tsx"),
          "export function useFake() { return { ok: true }; }\n"
        );
        const violations = scanFrontendFeature(srcPath, "opportunities", "crm", "deep", moduleRoot);
        const hits = violations.filter((v) => v.rule.startsWith("FE-025"));
        expect(hits).toHaveLength(1);
        expect(hits[0].file).toContain("useFake.tsx");
        expect(hits[0].severity).toBe("warning");
      });
    });

    it("flags self-declaration bypass (useOpportunityViewModelHelpers pattern)", () => {
      withTempFrontend((root) => {
        const { moduleRoot, srcPath } = createValidFeature(root, "crm", "opportunities");
        writeFileSync(
          join(srcPath, "presentation", "viewmodels", "useOpportunityViewModelHelpers.ts"),
          "export function helperA() { return 1; }\nexport function useOpportunityViewModelHelpers() { return { a: helperA() }; }\n"
        );
        const violations = scanFrontendFeature(srcPath, "opportunities", "crm", "deep", moduleRoot);
        const hits = violations.filter((v) => v.rule.startsWith("FE-025"));
        expect(hits).toHaveLength(1);
        expect(hits[0].rule).toBe("FE-025: Hook Authenticity");
      });
    });

    it("accepts valid hooks, barrel re-exports, Zustand create stores, and ARCH-EXCEPTION", () => {
      withTempFrontend((root) => {
        const { moduleRoot, srcPath } = createValidFeature(root, "crm", "opportunities");
        writeFileSync(
          join(srcPath, "presentation", "viewmodels", "useBarrelHook.ts"),
          'export { useCourtViewModel } from "./useCourtViewModel";\n'
        );
        writeFileSync(
          join(srcPath, "presentation", "viewmodels", "useBuilderStore.ts"),
          'import { create } from "zustand";\nexport const useBuilderStore = create<{ open: boolean }>()(() => ({ open: false }));\n'
        );
        writeFileSync(
          join(srcPath, "presentation", "viewmodels", "useExemptHelper.ts"),
          "// ARCH-EXCEPTION\nexport function useExemptHelper() { return 1; }\n"
        );
        const violations = scanFrontendFeature(srcPath, "opportunities", "crm", "deep", moduleRoot);
        expect(violations.filter((v) => v.rule.startsWith("FE-025"))).toHaveLength(0);
      });
    });

    it("does not misclassify repository .create() calls as Zustand stores", () => {
      withTempFrontend((root) => {
        const { moduleRoot, srcPath } = createValidFeature(root, "venue", "facility");
        writeFileSync(
          join(srcPath, "presentation", "viewmodels", "useFacilityMutations.ts"),
          "export function useFacilityMutations(repo: { create: (x: unknown) => void }) { return { run: () => repo.create({}) }; }\n"
        );
        const violations = scanFrontendFeature(srcPath, "facility", "venue", "deep", moduleRoot);
        expect(violations.filter((v) => v.rule.startsWith("FE-025"))).toHaveLength(1);
      });
    });
  });

  describe("FE-030: Hollow Mappers & Dead Entities", () => {
    it("flags unreferenced mapper and pass-through stub mapper", () => {
      withTempFrontend((root) => {
        const { moduleRoot, srcPath } = createValidFeature(root, "venue", "booking");
        writeFileSync(
          join(srcPath, "data", "mappers", "UnusedMapper.ts"),
          "export class UnusedMapper { static toEntity(dto: { id: string }) { return dto; } }\n"
        );
        writeFileSync(
          join(srcPath, "data", "mappers", "StubMapper.ts"),
          "export class StubMapper { static toEntity(dto: unknown): unknown { return dto; // stub\n } }\n"
        );
        writeFileSync(
          join(srcPath, "data", "repositories", "StubUseRepo.ts"),
          'import { StubMapper } from "../mappers/StubMapper";\nexport class StubUseRepo { run(d: unknown) { return StubMapper.toEntity(d); } }\n'
        );
        const violations = scanFrontendFeature(srcPath, "booking", "venue", "deep", moduleRoot);
        const hits = violations.filter((v) => v.rule.startsWith("FE-030"));
        expect(hits).toHaveLength(2);
        expect(hits.every((h) => h.severity === "warning")).toBe(true);
      });
    });

    it("flags dead entity even when instantiated inside an unreferenced hollow mapper", () => {
      withTempFrontend((root) => {
        const { moduleRoot, srcPath } = createValidFeature(root, "crm", "accounts");
        writeFileSync(
          join(srcPath, "domain", "entities", "GhostEntity.ts"),
          "export class GhostEntity { constructor(private readonly d: { id: string }) {} copyWith() { return this; } }\n"
        );
        writeFileSync(
          join(srcPath, "data", "mappers", "GhostMapper.ts"),
          'import { GhostEntity } from "../../domain/entities/GhostEntity";\nexport class GhostMapper { static toEntity(d: { id: string }) { return new GhostEntity(d); } }\n'
        );
        const violations = scanFrontendFeature(srcPath, "accounts", "crm", "deep", moduleRoot);
        const hits = violations.filter((v) => v.rule.startsWith("FE-030"));
        expect(hits).toHaveLength(2);
        expect(hits.map((h) => h.rule).sort()).toEqual(["FE-030: Dead Entity", "FE-030: Hollow Mapper"]);
      });
    });

    it("accepts entities instantiated directly in repository/service, Request/Error/interface files, and ARCH-EXCEPTION", () => {
      withTempFrontend((root) => {
        const { moduleRoot, srcPath } = createValidFeature(root, "crm", "contacts");
        writeFileSync(
          join(srcPath, "domain", "entities", "DirectEntity.ts"),
          "export class DirectEntity { constructor(private readonly d: { id: string }) {} copyWith() { return this; } }\n"
        );
        writeFileSync(
          join(srcPath, "data", "repositories", "DirectRepo.ts"),
          'import { DirectEntity } from "../../domain/entities/DirectEntity";\nexport class DirectRepo { make() { return new DirectEntity({ id: "1" }); } }\n'
        );
        writeFileSync(join(srcPath, "domain", "entities", "ContactRequests.ts"), "export class ContactRequest {}\n");
        writeFileSync(join(srcPath, "domain", "entities", "ContactError.ts"), "export class ContactError extends Error {}\n");
        writeFileSync(join(srcPath, "domain", "entities", "ContactShape.ts"), "export interface ContactShape { id: string; }\n");
        writeFileSync(
          join(srcPath, "domain", "entities", "ExemptEntity.ts"),
          "// ARCH-EXCEPTION\nexport class ExemptEntity { constructor(private readonly d: unknown) {} copyWith() { return this; } }\n"
        );
        const violations = scanFrontendFeature(srcPath, "contacts", "crm", "deep", moduleRoot);
        expect(violations.filter((v) => v.rule.startsWith("FE-030"))).toHaveLength(0);
      });
    });
  });

  describe("FE-031: Zustand Persist Server State", () => {
    it("flags server-coupled persist() store from zustand/middleware as critical", () => {
      withTempFrontend((root) => {
        const { moduleRoot, srcPath } = createValidFeature(root, "crm", "overview");
        writeFileSync(
          join(srcPath, "presentation", "stores", "useWorkflowsStore.ts"),
          [
            'import { create } from "zustand";',
            'import { persist } from "zustand/middleware";',
            'import { getCrmContainer } from "@modules/crm/di";',
            "export const useWorkflowsStore = create()(persist(() => ({ workflows: [] }), { name: 'scripe-crm-workflows-v3' }));",
            "export function syncWorkflowsToBackend() { return getCrmContainer(); }",
          ].join("\n")
        );
        const violations = scanFrontendFeature(srcPath, "overview", "crm", "standard", moduleRoot);
        const hits = violations.filter((v) => v.rule.startsWith("FE-031"));
        expect(hits).toHaveLength(1);
        expect(hits[0].severity).toBe("critical");
      });
    });

    it("flags domain collection persist() store with static name even if file mentions tenant", () => {
      withTempFrontend((root) => {
        const { moduleRoot, srcPath } = createValidFeature(root, "crm", "settings");
        writeFileSync(
          join(srcPath, "presentation", "stores", "useSettingsStore.ts"),
          [
            'import { create } from "zustand";',
            'import { persist } from "zustand/middleware";',
            "// Sync endpoint: /v1/crm/settings/tenant",
            "interface SettingsState { customFields: CustomFieldDef[]; }",
            "export const useSettingsStore = create<SettingsState>()(persist(() => ({ customFields: [] }), { name: 'scripe-crm-settings' }));",
          ].join("\n")
        );
        const violations = scanFrontendFeature(srcPath, "settings", "crm", "standard", moduleRoot);
        const hits = violations.filter((v) => v.rule.startsWith("FE-031"));
        expect(hits).toHaveLength(1);
        expect(hits[0].severity).toBe("critical");
      });
    });

    it("allows UI-only boolean persist(), tenant-scoped persist(), and non-persisted create()", () => {
      withTempFrontend((root) => {
        const { moduleRoot, srcPath } = createValidFeature(root, "crm", "shared");
        writeFileSync(
          join(srcPath, "presentation", "stores", "usePresentationMode.ts"),
          [
            'import { create } from "zustand";',
            'import { persist } from "zustand/middleware";',
            "interface PresentationModeState { isPresentationMode: boolean; }",
            "export const usePresentationMode = create<PresentationModeState>()(persist(() => ({ isPresentationMode: false }), { name: 'scripe-presentation-mode' }));",
          ].join("\n")
        );
        writeFileSync(
          join(srcPath, "presentation", "stores", "useCrmClientPrefsStore.ts"),
          [
            'import { create } from "zustand";',
            'import { createJSONStorage, persist } from "zustand/middleware";',
            "interface PrefsState { pinnedItems: PinnedItem[]; }",
            "const tenantScopedStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };",
            "export const useCrmClientPrefsStore = create<PrefsState>()(persist(() => ({ pinnedItems: [] }), { name: 'scripe-prefs', storage: createJSONStorage(() => tenantScopedStorage) }));",
          ].join("\n")
        );
        writeFileSync(
          join(srcPath, "presentation", "stores", "useUiDraftStore.ts"),
          'import { create } from "zustand";\nexport const useUiDraftStore = create<{ items: DraftItem[] }>(() => ({ items: [] }));\n'
        );
        const violations = scanFrontendFeature(srcPath, "shared", "crm", "standard", moduleRoot);
        expect(violations.filter((v) => v.rule.startsWith("FE-031"))).toHaveLength(0);
      });
    });
  });

  describe("FE-032: Route-to-Submodule 1:1 Ownership", () => {
    it("flags sub-module directly imported by 2+ distinct normalized base routes", () => {
      withTempFrontend((root) => {
        const { moduleRoot, srcPath } = createValidFeature(root, "crm", "opportunities");
        mkdirSync(join(root, "src", "routes", "_modules", "_workspace-crm", "crm", "opportunities"), { recursive: true });
        mkdirSync(join(root, "src", "routes", "_modules", "_workspace-crm", "crm", "pipelines"), { recursive: true });
        writeFileSync(
          join(root, "src", "routes", "_modules", "_workspace-crm", "crm", "opportunities", "index.tsx"),
          'import { OpportunitiesView } from "@modules/crm/opportunities";\nexport default OpportunitiesView;\n'
        );
        writeFileSync(
          join(root, "src", "routes", "_modules", "_workspace-crm", "crm", "pipelines", "index.tsx"),
          'import { PipelineManagementView } from "@modules/crm/opportunities";\nexport default PipelineManagementView;\n'
        );
        const mods = discoverFrontendModules(root);
        const ctx = { routeOwnershipMap: buildFrontendRouteOwnershipMap(root, mods) };
        const violations = scanFrontendFeature(srcPath, "opportunities", "crm", "standard", moduleRoot, ctx);
        const hits = violations.filter((v) => v.rule.startsWith("FE-032"));
        expect(hits).toHaveLength(1);
        expect(hits[0].severity).toBe("warning");
        expect(hits[0].actual).toContain("/crm/opportunities");
        expect(hits[0].actual).toContain("/crm/pipelines");
      });
    });

    it("ignores CRUD sub-routes ([id], create, edit, new, overview) and 1-segment root barrels", () => {
      withTempFrontend((root) => {
        const { moduleRoot, srcPath } = createValidFeature(root, "crm", "leads");
        for (const sub of ["leads", "leads/[id]", "leads/create", "leads/[id]/edit", "leads/new", "leads/overview"]) {
          const dir = join(root, "src", "routes", "_modules", "_workspace-crm", "crm", sub);
          mkdirSync(dir, { recursive: true });
          writeFileSync(join(dir, "index.tsx"), 'import { LeadsView } from "@modules/crm/leads";\nexport default LeadsView;\n');
        }
        mkdirSync(join(root, "src", "routes", "extra"), { recursive: true });
        writeFileSync(join(root, "src", "routes", "extra", "index.tsx"), 'import { CrmShell } from "@modules/crm";\nexport default CrmShell;\n');
        const mods = discoverFrontendModules(root);
        const ctx = { routeOwnershipMap: buildFrontendRouteOwnershipMap(root, mods) };
        const violations = scanFrontendFeature(srcPath, "leads", "crm", "standard", moduleRoot, ctx);
        expect(violations.filter((v) => v.rule.startsWith("FE-032"))).toHaveLength(0);
      });
    });
  });

  describe("FE-033: React 19 Member Dependency Check", () => {
    it("flags member expressions inside dependency arrays including nested generics", () => {
      withTempFrontend((root) => {
        const { moduleRoot, srcPath } = createValidFeature(root, "crm", "opportunities");
        writeFileSync(
          join(srcPath, "presentation", "viewmodels", "useOpportunitiesCrudConfig.tsx"),
          [
            '"use client";',
            'import { useMemo } from "react";',
            "interface CrudConfig<T> { items: T[]; }",
            "export function useOpportunitiesCrudConfig(state: { items: string[] }) {",
            "  return useMemo<CrudConfig<string>>(",
            "    () => ({ items: state.items }),",
            "    [state.items,],",
            "  );",
            "}",
          ].join("\n")
        );
        const violations = scanFrontendFeature(srcPath, "opportunities", "crm", "deep", moduleRoot);
        const hits = violations.filter((v) => v.rule.startsWith("FE-033"));
        expect(hits).toHaveLength(1);
        expect(hits[0].severity).toBe("warning");
        expect(hits[0].line).toBe(7);
      });
    });

    it("ignores primitives, comments, strings, regexes, spreads, numbers, and ARCH-EXCEPTION", () => {
      withTempFrontend((root) => {
        const { moduleRoot, srcPath } = createValidFeature(root, "crm", "contacts");
        writeFileSync(
          join(srcPath, "presentation", "viewmodels", "useCleanDeps.ts"),
          [
            '"use client";',
            'import { useEffect, useMemo } from "react";',
            "export function useCleanDeps(obj: { id?: string; arr: string[] }) {",
            "  const id = obj?.id;",
            '  const re = /\\[obj\\.prop\\]/;',
            "  useEffect(() => {",
            '    const s = "state.items"; // [obj.prop]',
            "    void s; void re;",
            "  }, [id, ...obj.arr]);",
            "  // ARCH-EXCEPTION",
            "  return useMemo(() => id, [obj.id]);",
            "}",
          ].join("\n")
        );
        const violations = scanFrontendFeature(srcPath, "contacts", "crm", "deep", moduleRoot);
        expect(violations.filter((v) => v.rule.startsWith("FE-033"))).toHaveLength(0);
      });
    });
  });

  describe("Scoring & rule prefix contract", () => {
    it("maps FE-030..FE-033 into archRules and patternRules accurately", () => {
      const fe031 = calculateScore([{ id: "1", severity: "critical", module: "crm", rule: "FE-031: Zustand Persist Server State", message: "x" }]);
      const fe032 = calculateScore([{ id: "2", severity: "warning", module: "crm", rule: "FE-032: Route-to-Submodule 1:1 Ownership", message: "x" }]);
      const fe030 = calculateScore([{ id: "3", severity: "warning", module: "crm", rule: "FE-030: Hollow Mapper", message: "x" }]);
      const fe033 = calculateScore([{ id: "4", severity: "warning", module: "crm", rule: "FE-033: React 19 Member Dependency", message: "x" }]);
      expect(fe031).toBe(93); // 100 - 15*0.50 = 92.5 -> 93
      expect(fe032).toBe(98); // 100 - 5*0.50 = 97.5 -> 98
      expect(fe030).toBe(98); // 100 - 5*0.35 = 98.25 -> 98
      expect(fe033).toBe(98); // 100 - 5*0.35 = 98.25 -> 98
    });

    it("exempts @modules/<mod>/shared intra-module imports in FE-018 while still flagging concrete sibling sub-modules", () => {
      withTempFrontend((root) => {
        const { moduleRoot, srcPath } = createValidFeature(root, "crm", "contacts");
        writeFileSync(
          join(srcPath, "presentation", "viewmodels", "useContactsViewModel.ts"),
          [
            '"use client";',
            'import { useState } from "react";',
            'import { CrmShell } from "@modules/crm/shared";',
            'import type { CrmAccount } from "@modules/crm/accounts";',
            "export function useContactsViewModel() { const [x] = useState<CrmAccount | null>(null); return { CrmShell, x }; }",
          ].join("\n")
        );
        const violations = scanFrontendFeature(srcPath, "contacts", "crm", "standard", moduleRoot);
        const fe018 = violations.filter((v) => v.rule.startsWith("FE-018"));
        expect(fe018).toHaveLength(1);
        expect(fe018[0].actual).toContain("@modules/crm/accounts");
      });
    });
  });
});
