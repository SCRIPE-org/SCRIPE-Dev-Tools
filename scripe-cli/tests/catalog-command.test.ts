import { describe, expect, it } from "vitest";
import { Command } from "commander";
import { registerCatalogCommands } from "../src/registrars/catalog.js";
import { catalogSyncCommand } from "../src/commands/catalog.js";
import { readFileSync } from "fs";
import { join } from "path";

describe("scripe catalog CLI command registration & safety gates", () => {
  it("registers discover, diff, and sync subcommands with expected flags", () => {
    const program = new Command();
    registerCatalogCommands(program);
    const catalogCmd = program.commands.find((c) => c.name() === "catalog");
    expect(catalogCmd).toBeDefined();

    const subNames = catalogCmd!.commands.map((c) => c.name());
    expect(subNames).toEqual(["discover", "diff", "sync"]);

    const syncCmd = catalogCmd!.commands.find((c) => c.name() === "sync")!;
    const flags = syncCmd.options.map((o) => o.long);
    expect(flags).toContain("--env");
    expect(flags).toContain("--prune-orphans");
    expect(flags).toContain("--dry-run");
    expect(flags).toContain("--confirm");
    expect(flags).toContain("--no-build");
  });

  it("refuses production --prune-orphans when --confirm and --dry-run are omitted", async () => {
    const origExit = process.exit;
    const origErr = console.error;
    let exitedWith: number | undefined;
    const errors: string[] = [];
    process.exit = ((code?: number) => {
      exitedWith = code;
      throw new Error(`EXIT:${code}`);
    }) as never;
    console.error = (msg?: unknown) => errors.push(String(msg));

    try {
      await expect(
        catalogSyncCommand({ env: "production", pruneOrphans: true, dryRun: false, confirm: false })
      ).rejects.toThrow("EXIT:1");
      expect(exitedWith).toBe(1);
      expect(errors.join("\n")).toContain("--confirm");
    } finally {
      process.exit = origExit;
      console.error = origErr;
    }
  });

  it("never passes --seed-dev in catalog command implementation", () => {
    const src = readFileSync(join(process.cwd(), "src", "commands", "catalog.ts"), "utf-8");
    expect(src).not.toContain("--seed-dev");
  });
});
