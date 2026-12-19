import { CLI_VERSION } from "../src/version.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MAX_COBERTURA_FILE_BYTES, parseCoberturaFile } from "../src/utils/coverage-checker.js";
import { escapeTSqlStringLiteral } from "../src/commands/db-backup-restore.js";
import { validateRebrandInputs } from "../src/commands/rebrand.js";
import { applyUndo, assertSafeJournalId, type JournalManifest, type UndoPlanItem } from "../src/utils/journal.js";
import { outboxPurgeCommand } from "../src/commands/outbox.js";
import { e2eCommand, depsCommand, logsCommand, storybookCommand } from "../src/commands/advanced.js";
import { undoCommand } from "../src/commands/undo.js";
import { log } from "../src/utils/logger.js";

const CLI_ROOT = path.resolve(__dirname, "..");
const DIST_BIN = path.join(CLI_ROOT, "dist", "bin", "scripe.js");

function runCompiledCli(args: string[]): { status: number; stdout: string; stderr: string } {
  try {
    const stdout = execFileSync(process.execPath, [DIST_BIN, ...args], {
      cwd: CLI_ROOT,
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { status: 0, stdout, stderr: "" };
  } catch (err: any) {
    return {
      status: err.status ?? 1,
      stdout: err.stdout?.toString?.() ?? "",
      stderr: err.stderr?.toString?.() ?? "",
    };
  }
}

describe("CLI Architecture & Security Hardening Suite", () => {
  const tempDirs: string[] = [];
  const originalExitCode = process.exitCode;

  afterEach(() => {
    vi.restoreAllMocks();
    process.exitCode = originalExitCode;
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  describe("1. Compiled binary root -v / --version collision fixes", () => {
    it("prints the package version for root --version and -V", () => {
      const res = runCompiledCli(["--version"]);
      expect(res.status).toBe(0);
      expect(res.stdout.trim()).toBe(CLI_VERSION);
    });

    it("executes `crypto revoke -t acme -v 2 --confirm` without root -v/--version hijacking", () => {
      const res = runCompiledCli(["crypto", "revoke", "-t", "acme", "-v", "2", "--confirm"]);
      expect(res.status).toBe(0);
      expect(res.stdout).toContain("Version v2 revoked for tenant 'acme'");
      expect(res.stdout.trim()).not.toBe(CLI_VERSION);
    });

    it("executes `crypto revoke -t acme --key-version 3 --confirm` and `-k 4` cleanly", () => {
      const resLong = runCompiledCli(["crypto", "revoke", "-t", "acme", "--key-version", "3", "--confirm"]);
      expect(resLong.status).toBe(0);
      expect(resLong.stdout).toContain("Version v3 revoked for tenant 'acme'");

      const resShort = runCompiledCli(["crypto", "revoke", "-t", "acme", "-k", "4", "--confirm"]);
      expect(resShort.status).toBe(0);
      expect(resShort.stdout).toContain("Version v4 revoked for tenant 'acme'");
    });

    it("refuses `crypto revoke -t acme -v 2` when --confirm is omitted", () => {
      const res = runCompiledCli(["crypto", "revoke", "-t", "acme", "-v", "2"]);
      expect(res.status).not.toBe(0);
    });

    it("parses `docker down -v --dry-run` as --volumes rather than root --verbose", () => {
      const res = runCompiledCli(["docker", "down", "-v", "--dry-run"]);
      expect(res.status).toBe(0);
      expect(res.stdout).toContain("down -v");
    });

    it("enforces fail-closed --confirm gate on `db outbox purge` (Tier 4 DESTRUCTIVE)", () => {
      const denied = runCompiledCli(["db", "outbox", "purge", "-m", "Venue"]);
      expect(denied.status).not.toBe(0);

      const confirmed = runCompiledCli(["db", "outbox", "purge", "-m", "Venue", "--confirm"]);
      expect(confirmed.status).toBe(0);
      expect(confirmed.stdout).toContain("SIMULATION NOTICE");
    });
  });

  describe("2. Cobertura coverage-checker size cap & streaming boundary parsing", () => {
    it("rejects coverage XML files exceeding the 512 MB size cap before reading", () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "scripe-cov-cap-"));
      tempDirs.push(dir);
      const hugeFile = path.join(dir, "coverage.cobertura.xml");
      fs.writeFileSync(hugeFile, "", "utf-8");
      fs.truncateSync(hugeFile, MAX_COBERTURA_FILE_BYTES + 1);

      expect(MAX_COBERTURA_FILE_BYTES).toBe(512 * 1024 * 1024);
      expect(() => parseCoberturaFile(hugeFile)).toThrow(/512 MB/);
    });

    it("parses large multi-class Cobertura XML via </class> splitting without regex backtracking", () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "scripe-cov-split-"));
      tempDirs.push(dir);
      const xmlPath = path.join(dir, "coverage.cobertura.xml");

      const classes: string[] = [
        `<class name="Scripe.Module.Venue.Application.Commands.EmptyCommandHandler" filename="Empty.cs" />`,
      ];
      for (let i = 0; i < 200; i++) {
        classes.push(`
          <class name="Scripe.Module.Venue.Application.Commands.Batch${i}CommandHandler" filename="Batch${i}.cs">
            <lines>
              <line number="1" hits="1" />
              <line number="2" hits="${i % 2 === 0 ? 1 : 0}" />
            </lines>
          </class>
        `);
      }

      fs.writeFileSync(
        xmlPath,
        `<?xml version="1.0"?><coverage><packages><package name="P"><classes>${classes.join("\n")}</classes></package></packages></coverage>`,
        "utf-8"
      );

      const result = parseCoberturaFile(xmlPath);
      expect(result.classes).toHaveLength(200);
      expect(result.totalLines).toBe(400);
      expect(result.coveredLines).toBe(300);
    });
  });

  describe("3. T-SQL escaping & SQL Server password handling", () => {
    it("doubles single quotes in T-SQL DISK string literals", () => {
      expect(escapeTSqlStringLiteral("C:\\Users\\O'Brien\\db's.bak")).toBe(
        "C:\\Users\\O''Brien\\db''s.bak"
      );
    });

    it("uses SQLCMDPASSWORD env var instead of -P CLI flag in db-backup-restore.ts", () => {
      const src = fs.readFileSync(path.join(CLI_ROOT, "src", "commands", "db-backup-restore.ts"), "utf-8");
      expect(src).toContain("SQLCMDPASSWORD");
      expect(src).not.toMatch(/args\.push\([^)]*"-P"/);
    });
  });

  describe("4. Input validation in advanced.ts, outbox.ts, rebrand.ts, undo.ts & journal.ts", () => {
    it("validates --port in storybookCommand", async () => {
      const exitSpy = vi.spyOn(process, "exit").mockImplementation((() => {
        throw new Error("exit");
      }) as any);
      vi.spyOn(console, "error").mockImplementation(() => {});

      await expect(storybookCommand({ port: "6006; whoami" })).rejects.toThrow("exit");
      expect(exitSpy).toHaveBeenCalledWith(1);
    });

    it("rejects shell metacharacters in e2eCommand, depsCommand, and logsCommand", async () => {
      await expect(e2eCommand("smoke.spec.ts; whoami")).rejects.toThrow(/Invalid E2E suite/);
      await expect(e2eCommand("smoke.spec.ts", { project: "chromium && whoami" })).rejects.toThrow(/Invalid Playwright project/);
      await expect(depsCommand("backend", { module: "../evil" })).rejects.toThrow(/Invalid module name/);
      await expect(logsCommand("docker", "api; whoami")).rejects.toThrow(/Invalid docker service/);
      await expect(logsCommand("docker", "api", { since: "1h; whoami" })).rejects.toThrow(/Invalid --since/);
    });

    it("fails closed in outboxPurgeCommand when confirm is omitted", async () => {
      const errSpy = vi.spyOn(log, "error").mockImplementation(() => {});
      vi.spyOn(log, "header").mockImplementation(() => {});
      vi.spyOn(log, "info").mockImplementation(() => {});

      await outboxPurgeCommand({ module: "Venue" });
      expect(errSpy).toHaveBeenCalledWith(expect.stringContaining("--confirm"));
      expect(process.exitCode).toBe(1);
    });

    it("validates brand name, prefix, and domain in rebrand.ts", () => {
      expect(validateRebrandInputs({ name: "ACME", prefix: "acme_org", domain: "acme-sports.org" })).toEqual({
        name: "ACME",
        prefix: "acme_org",
        domain: "acme-sports.org",
      });
      expect(() => validateRebrandInputs({ name: "../evil" })).toThrow(/Invalid brand name/);
      expect(() => validateRebrandInputs({ name: "ACME", prefix: "bad prefix" })).toThrow(/Invalid brand prefix/);
      expect(() => validateRebrandInputs({ name: "ACME", domain: "http://evil.com/path" })).toThrow(/Invalid brand domain/);
    });

    it("validates journal id in undoCommand and enforces path confinement in applyUndo()", async () => {
      const errSpy = vi.spyOn(log, "error").mockImplementation(() => {});
      const exitSpy = vi.spyOn(process, "exit").mockImplementation((() => {
        throw new Error("exit");
      }) as any);

      await expect(undoCommand({ id: "../../etc/passwd" })).rejects.toThrow("exit");
      expect(errSpy).toHaveBeenCalledWith(expect.stringContaining("Invalid journal id"));
      expect(exitSpy).toHaveBeenCalledWith(1);

      expect(() => assertSafeJournalId("../escape")).toThrow(/Invalid journal id/);

      const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "scripe-undo-confine-")));
      const outside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "scripe-undo-outside-")));
      tempDirs.push(root, outside);
      const outsideFile = path.join(outside, "precious.txt");
      fs.writeFileSync(outsideFile, "keep-me", "utf-8");

      const tamperedManifest: JournalManifest = {
        id: "2026-11-19-abcd",
        command: "new-feature",
        cwd: root,
        startedAt: new Date().toISOString(),
        finishedAt: new Date().toISOString(),
        entries: [{ op: "create", path: outsideFile }],
      };
      const plan: UndoPlanItem[] = [{ entry: tamperedManifest.entries[0], action: "delete-file" }];

      expect(() => applyUndo(root, tamperedManifest, plan)).toThrow(/outside project root/);
      expect(fs.existsSync(outsideFile)).toBe(true);
      expect(fs.readFileSync(outsideFile, "utf-8")).toBe("keep-me");
    });
  });
});
