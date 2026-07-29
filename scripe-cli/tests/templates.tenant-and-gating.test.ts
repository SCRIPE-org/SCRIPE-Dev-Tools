/**
 * Slice 0 / D-07 (closes CO-02): generator remediation tests.
 *
 * These tests render the three approved templates through the same
 * `renderTemplate` + `createNamingContext` path the real generator uses
 * (see `generateBackendModule` in `src/generators/backend/module-generator.ts`)
 * and assert on the emitted C# text. They must FAIL against the pre-fix
 * templates and PASS once Entity.cs.hbs, CreateEntityCommandHandler.cs.hbs,
 * and EntityCommands.cs.hbs are corrected.
 */
import { describe, it, expect } from "vitest";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { renderTemplate } from "../src/utils/template-engine.js";
import { createNamingContext } from "../src/utils/naming.js";

const templatesDir = join(dirname(fileURLToPath(import.meta.url)), "..", "templates");

const moduleNaming = createNamingContext("Widget");
const entityNaming = createNamingContext("WidgetItem");

function render(templatePath: string, overrides: Record<string, unknown> = {}): string {
  const context = {
    module: moduleNaming,
    entity: entityNaming,
    cacheable: true,
    withNoEntity: false,
    withWebhooks: true,
    ...overrides,
  };
  return renderTemplate(templatesDir, `backend/module/${templatePath}`, context);
}

describe("Entity.cs.hbs — tenant awareness (D-07, closes CO-02)", () => {
  it("emits ITenantAwareEntity and a nullable Guid TenantId on the generated entity", () => {
    const entity = render("Entity.cs.hbs");

    expect(entity).toMatch(/class\s+WidgetItem\s*:\s*AuditableEntity<Guid>\s*,\s*ITenantAwareEntity/);
    expect(entity).toContain("public Guid? TenantId { get; set; }");
  });
});

describe("CreateEntityCommandHandler.cs.hbs — trusted tenant stamping (D-07, closes CO-02)", () => {
  it("injects ICurrentUser and stamps EffectiveTenantId, never the raw TenantId claim", () => {
    const handler = render("CreateEntityCommandHandler.cs.hbs");

    expect(handler).toContain("ICurrentUser");
    expect(handler).toContain("_currentUser.EffectiveTenantId");
    // The raw claim (_currentUser.TenantId) ignores a system admin's X-Tenant-Context
    // override and would write to the admin's home tenant instead of the tenant they
    // are operating in. It must never appear as the stamped value.
    expect(handler).not.toContain("_currentUser.TenantId");
  });

  it("fails closed before any mutation when EffectiveTenantId is null", () => {
    const handler = render("CreateEntityCommandHandler.cs.hbs");

    expect(handler).toContain("if (!tenantId.HasValue)");
    expect(handler).toContain("Error.Unauthorized(ErrorCodes.NotAuthenticated");

    const guardIndex = handler.indexOf("if (!tenantId.HasValue)");
    const constructionIndex = handler.indexOf("new Entity");
    const persistIndex = handler.indexOf("_repository.AddAsync");

    expect(guardIndex).toBeGreaterThan(-1);
    expect(constructionIndex).toBeGreaterThan(-1);
    expect(persistIndex).toBeGreaterThan(-1);
    expect(guardIndex).toBeLessThan(constructionIndex);
    expect(guardIndex).toBeLessThan(persistIndex);
  });

  it("stamps the entity from the effective-tenant local, not a second, unguarded read", () => {
    // ICurrentUser.EffectiveTenantId's own switching semantics (ContextTenantId ?? TenantId)
    // are already unit-tested at the framework level (ICurrentUser.cs:74). This generator
    // test only proves the generated code stamps through that property and not the raw claim.
    const handler = render("CreateEntityCommandHandler.cs.hbs");

    expect(handler).toMatch(/var tenantId = _currentUser\.EffectiveTenantId;/);
    expect(handler).toMatch(/TenantId = tenantId\.Value,/);
  });
});

describe("Generated request DTOs and commands — no client-supplied TenantId", () => {
  it("CreateEntityRequest / UpdateEntityRequest expose no TenantId property", () => {
    const createRequest = render("CreateEntityRequest.cs.hbs");
    const updateRequest = render("UpdateEntityRequest.cs.hbs");

    expect(createRequest).not.toMatch(/TenantId/);
    expect(updateRequest).not.toMatch(/TenantId/);
  });

  it("Create/Update/Delete commands expose no TenantId property", () => {
    const commands = render("EntityCommands.cs.hbs");

    expect(commands).not.toMatch(/\bTenantId\b/);
  });
});

describe("EntityCommands.cs.hbs — Boolean feature gate (D-07, closes CO-02)", () => {
  it("declares IRequireFeature with the module's Boolean gate key on Create/Update/Delete", () => {
    for (const overrides of [
      { cacheable: true, withWebhooks: true },
      { cacheable: false, withWebhooks: false },
    ]) {
      const commands = render("EntityCommands.cs.hbs", overrides);

      for (const verb of ["Create", "Update", "Delete"]) {
        const recordStart = commands.indexOf(`${verb}WidgetItemCommand`);
        expect(recordStart, `${verb} command must exist`).toBeGreaterThan(-1);
      }

      expect(commands.match(/IRequireFeature/g)?.length).toBe(3);
      const gateOccurrences = commands.match(/RequiredFeatureName => "Widget\.Enabled";/g) ?? [];
      expect(gateOccurrences.length).toBe(3);
    }
  });
});

describe("Regression guards — unrelated generator behaviour must survive", () => {
  it("DbContext.cs.hbs still calls ApplyTenantFilters (2A tenant-filter fix)", () => {
    const dbContext = render("DbContext.cs.hbs", { withNoEntity: false });

    expect(dbContext).toContain("ApplyTenantFilters(modelBuilder)");
  });

  it("EntityController.cs.hbs still carries BelongsToModule and PermissionRequired", () => {
    const controller = render("EntityController.cs.hbs");

    expect(controller).toContain('[BelongsToModule("Widget")]');
    expect(controller).toMatch(/\[PermissionRequired\("widget-items\.(view|create|update|delete)"\)\]/);
  });
});
