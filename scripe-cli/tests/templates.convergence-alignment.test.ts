import { describe, it, expect } from "vitest";
import { mkdtempSync, readFileSync, rmSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { renderTemplate } from "../src/utils/template-engine.js";
import { createNamingContext } from "../src/utils/naming.js";
import { newComponentCommand, newHookCommand } from "../src/commands/codegen.js";
import { scanFrontendTailwindContrastFile } from "../src/commands/arch-check-scanner.js";
import * as scripeConfig from "../src/config/scripe-config.js";
import { vi } from "vitest";

const templatesDir = resolve(dirname(fileURLToPath(import.meta.url)), "..", "templates");

describe("Template Convergence Alignment: Backend & Frontend Guardrails", () => {
  it("FeatureCommands.cs.hbs emits IRequireFeature and IIdempotentCommand on Create/Update/Delete", () => {
    const rendered = renderTemplate(templatesDir, "backend/feature/FeatureCommands.cs.hbs", {
      module: createNamingContext("Academy"),
      entity: createNamingContext("TrainingGroup"),
      properties: [{ name: "Title", csharpType: "string" }],
      cacheable: true,
    });

    expect(rendered.match(/\bIRequireFeature\b/g)?.length).toBe(3);
    expect(rendered.match(/RequiredFeatureName => "Academy\.Enabled";/g)?.length).toBe(3);
    expect(rendered.match(/\bIIdempotentCommand\b/g)?.length).toBe(3);
    expect(rendered).toContain("IdempotencyContext.ResolveAmbientKey(IdempotencyKey)");
  });

  it("FeatureController.cs.hbs emits [Resource], EncryptedGuidModelBinder, and IIdEncryptionService", () => {
    const rendered = renderTemplate(templatesDir, "backend/feature/FeatureController.cs.hbs", {
      module: createNamingContext("Academy"),
      entity: createNamingContext("TrainingGroup"),
      properties: [{ name: "Title", csharpType: "string" }],
      endpoints: [{ name: "Publish", method: "POST", route: "{id}/publish", hasIdParam: true }],
    });

    expect(rendered).toContain("using API.Extensions;");
    expect(rendered).toContain("using API.Filters;");
    expect(rendered).toContain("using Core.Application.Abstractions;");
    expect(rendered).toContain('[Resource("training-groups")]');
    expect(rendered).toContain("private readonly IIdEncryptionService _idEncryption;");
    expect(rendered).toContain("[ModelBinder(BinderType = typeof(EncryptedGuidModelBinder))] Guid id");
    expect(rendered).toContain("_idEncryption.Encrypt(id)");
    expect(rendered).toContain("id = _idEncryption.Encrypt(id)");
    expect(rendered).not.toMatch(/Ok\(new\s*\{\s*action\s*=[^}]*\bid\s*\}\)/);
  });

  it("FE ViewModel and Query templates emit useCurrentTenantId() and useEnhancedToast()", () => {
    const ctx = {
      module: createNamingContext("Academy"),
      entity: createNamingContext("TrainingGroup"),
    };

    for (const tpl of [
      "frontend/feature/FeatureViewModel.ts.hbs",
      "frontend/module/useEntityViewModel.ts.hbs",
    ]) {
      const vm = renderTemplate(templatesDir, tpl, ctx);
      expect(vm).toContain('import { useCurrentTenantId } from "@core/providers/tenant-context-provider";');
      expect(vm).toContain("const tenantId = useCurrentTenantId();");
      expect(vm).toContain('["trainingGroup", tenantId]');
    }

    for (const tpl of [
      "frontend/feature/FeatureQuery.ts.hbs",
      "frontend/module/useEntityQueries.ts.hbs",
    ]) {
      const q = renderTemplate(templatesDir, tpl, ctx);
      expect(q).toContain('import { useCurrentTenantId } from "@core/providers/tenant-context-provider";');
      expect(q).toContain('import { useEnhancedToast } from "@core/hooks/use-enhanced-toast";');
      expect(q).toContain("operationSuccess");
      expect(q).toContain("operationError");
    }
  });

  it("newHookCommand and newComponentCommand emit Tailwind 3.4.17 Nexus tokens, useEnhancedToast, and useCurrentTenantId and pass FE-037", async () => {
    const root = mkdtempSync(join(tmpdir(), "scripe-fe-codegen-"));
    try {
      const modulesDir = join(root, "SCRIPE-Frontend", "src", "modules");
      mkdirSync(join(modulesDir, "academy", "athletes", "src"), { recursive: true });
      vi.spyOn(scripeConfig, "loadConfig").mockReturnValue({
        rootDir: root,
        paths: {
          frontend: {
            root: join(root, "SCRIPE-Frontend"),
            modulesDir,
            appDir: join(root, "SCRIPE-Frontend", "src", "app"),
            coreDir: join(root, "SCRIPE-Frontend", "src", "core"),
            localesDir: join(root, "SCRIPE-Frontend", "src", "locales"),
          },
        },
      } as any);

      await newHookCommand("academy/athletes", "useAthleteSummary", {});
      const hookPath = join(modulesDir, "academy", "athletes", "src", "presentation", "viewmodels", "useAthleteSummary.ts");
      const hookCode = readFileSync(hookPath, "utf-8");
      expect(hookCode).toContain("useCurrentTenantId()");
      expect(hookCode).toContain("useEnhancedToast()");
      expect(scanFrontendTailwindContrastFile(hookPath, "academy", () => "FE-TW001")).toEqual([]);

      await newComponentCommand("academy/athletes", "AthleteFilterForm", { type: "form" });
      const compPath = join(modulesDir, "academy", "athletes", "src", "presentation", "components", "AthleteFilterForm.tsx");
      const compCode = readFileSync(compPath, "utf-8");
      expect(compCode).toContain("useEnhancedToast");
      expect(compCode).toContain("@core/ui/label");
      expect(compCode).toContain('variant="default"');
      expect(compCode).not.toContain('variant="primary"');
      expect(compCode).toContain("bg-nx-surface");
      expect(compCode).toContain("border-nx-line");
      expect(compCode).toContain("text-nx-ink");
      expect(compCode).not.toMatch(/text-white|-nx-[a-z0-9-]+\/\d+/);
      expect(scanFrontendTailwindContrastFile(compPath, "academy", () => "FE-TW001")).toEqual([]);
    } finally {
      vi.restoreAllMocks();
      rmSync(root, { recursive: true, force: true });
    }
  });
});
