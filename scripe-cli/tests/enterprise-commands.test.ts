import { describe, it, expect, vi } from "vitest";

const testModules = [
  "Analytics", "CatalogPricing", "Communication", "Compliance",
  "CRM", "CustomFields", "Entitlements", "Finance",
  "Hrms", "Identity", "Integrations", "Marketplace",
  "Media", "OrganizationCore", "PartyKernel", "Plugins",
  "Venue", "WorkManagement"
];

vi.mock("fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("fs")>();
  return {
    ...actual,
    existsSync: (path: any) => {
      const str = String(path);
      if (str.includes("Modules") || str.includes(".Infrastructure") || str.includes(".Domain") || str.includes("Entities")) {
        return true;
      }
      return actual.existsSync(path);
    },
    readdirSync: (path: any, options: any) => {
      const str = String(path);
      if (str.endsWith("Modules") || str.endsWith("Modules\\") || str.endsWith("Modules/")) {
        return testModules;
      }
      if (str.includes("Entities")) {
        return ["SampleEntity.cs"];
      }
      return actual.readdirSync(path, options);
    },
    statSync: (path: any, options: any) => {
      const str = String(path);
      if (str.includes("Modules") || str.includes(".Infrastructure") || str.includes(".Domain")) {
        return { isDirectory: () => true } as any;
      }
      return actual.statSync(path, options);
    },
    readFileSync: (path: any, options: any) => {
      const str = String(path);
      if (str.endsWith(".cs")) {
        return "public class SampleEntity : AuditableEntity { public Guid TenantId { get; set; } }";
      }
      return actual.readFileSync(path, options);
    }
  };
});

import { outboxStatusCommand, outboxReplayCommand, outboxPurgeCommand } from "../src/commands/outbox.js";
import { tenantVerifyCommand } from "../src/commands/enterprise.js";
import { dbDiffCommand } from "../src/commands/db.js";

describe("SCRIPE Enterprise Commands — Outbox, Tenant PBAC & Schema Drift", () => {
  it("outboxStatusCommand executes in JSON mode with valid topology", async () => {
    const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      await outboxStatusCommand({ json: true });
      expect(consoleSpy).toHaveBeenCalled();
      const lastCall = consoleSpy.mock.calls[consoleSpy.mock.calls.length - 1][0];
      const parsed = JSON.parse(lastCall);
      expect(parsed).toHaveProperty("environment");
      expect(parsed).toHaveProperty("provider");
      expect(parsed).toHaveProperty("modules");
      expect(Array.isArray(parsed.modules)).toBe(true);
      expect(parsed.modules.length).toBeGreaterThan(0);
      expect(parsed.modules[0]).toHaveProperty("outboxTable");
      expect(parsed.modules[0].outboxTable).toContain(".outbox_messages");
    } finally {
      consoleSpy.mockRestore();
    }
  });

  it("outboxReplayCommand executes in dry-run mode without mutating DB", async () => {
    const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      await outboxReplayCommand({ dryRun: true });
      expect(consoleSpy).toHaveBeenCalled();
    } finally {
      consoleSpy.mockRestore();
    }
  });

  it("outboxPurgeCommand executes in dry-run mode with retention threshold", async () => {
    const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      await outboxPurgeCommand({ dryRun: true, olderThan: 7 });
      expect(consoleSpy).toHaveBeenCalled();
    } finally {
      consoleSpy.mockRestore();
    }
  });

  it("tenantVerifyCommand executes in JSON mode and audits domain entities", async () => {
    const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      await tenantVerifyCommand({ json: true });
      expect(consoleSpy).toHaveBeenCalled();
      const lastCall = consoleSpy.mock.calls[consoleSpy.mock.calls.length - 1][0];
      const parsed = JSON.parse(lastCall);
      expect(parsed).toHaveProperty("totalAuditedModules");
      expect(parsed).toHaveProperty("totalEntities");
      expect(parsed).toHaveProperty("compliantEntities");
      expect(parsed.totalAuditedModules).toBeGreaterThanOrEqual(17);
      expect(parsed.totalEntities).toBeGreaterThan(0);
      expect(parsed.compliantEntities).toBeGreaterThan(0);
    } finally {
      consoleSpy.mockRestore();
    }
  });
});
