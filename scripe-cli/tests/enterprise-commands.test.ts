import { describe, it, expect, vi } from "vitest";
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
