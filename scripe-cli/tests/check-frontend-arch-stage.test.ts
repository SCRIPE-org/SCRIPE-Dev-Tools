import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

const tempDirs: string[] = [];

function createTempRoot(): string {
  const dir = mkdtempSync(join(tmpdir(), "scripe-check-stage-"));
  tempDirs.push(dir);
  mkdirSync(join(dir, "SCRIPE-Frontend", "src", "core"), { recursive: true });
  mkdirSync(join(dir, "SCRIPE-Backend", "src"), { recursive: true });
  mkdirSync(join(dir, "SCRIPE-Docs-Portal"), { recursive: true });
  writeFileSync(
    join(dir, "SCRIPE-Frontend", "src", "core", "stub.ts"),
    "export const ok = true;\n",
    "utf-8"
  );
  return dir;
}

const mockState = {
  rootDir: "",
};

vi.mock("../src/config/scripe-config.js", () => ({
  loadConfig: () => ({
    rootDir: mockState.rootDir,
    paths: {
      backend: {
        root: join(mockState.rootDir, "SCRIPE-Backend"),
        solutionFile: join(mockState.rootDir, "SCRIPE-Backend", "SCRIPE.slnx"),
      },
      frontend: {
        root: join(mockState.rootDir, "SCRIPE-Frontend"),
      },
      docs: {
        root: join(mockState.rootDir, "SCRIPE-Docs-Portal"),
      },
      mobile: {
        root: join(mockState.rootDir, "SCRIPE-Coach-App"),
      },
    },
  }),
}));

vi.mock("../src/utils/runner.js", () => ({
  tryRun: (cmd: string) => ({ ok: true, output: cmd.includes("pnpm run build 2>&1") ? "[PLUGIN_TIMINGS] Callback time 81%" : "" }),
  tryRunFile: () => ({ ok: true, output: "" }),
}));

vi.mock("../src/commands/validate-locales.js", () => ({
  validateLocalesCommand: vi.fn(async () => undefined),
}));

vi.mock("../src/commands/arch-check-security-rules.js", async () => {
  const actual = await vi.importActual<typeof import("../src/commands/arch-check-security-rules.js")>(
    "../src/commands/arch-check-security-rules.js"
  );
  return {
    ...actual,
    scanFrontendSecurityGates: () => {
      throw new Error("ENOENT: synthetic vanished file during Step 5c scan");
    },
  };
});

describe("checkCommand Step 5c FrontendArchCheck error handling", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    for (const d of tempDirs.splice(0)) {
      rmSync(d, { recursive: true, force: true });
    }
  });

  it("catches errors thrown by runFrontendArchSecurityGate and emits failed FrontendArchCheck JSON result", async () => {
    mockState.rootDir = createTempRoot();
    const { checkCommand } = await import("../src/commands/check.js");

    const logs: string[] = [];
    const exitCodes: Array<number | string | undefined> = [];
    vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => {
      logs.push(args.map((a) => String(a)).join(" "));
    });
    vi.spyOn(process, "exit").mockImplementation(((code?: number | string | null) => {
      exitCodes.push(code ?? undefined);
      return undefined as never;
    }) as never);

    await checkCommand({ quick: true, json: true, skipDbDiff: true });

    expect(exitCodes).toContain(1);
    const jsonLine = logs.find((entry) => entry.trim().startsWith("{"));
    expect(jsonLine).toBeDefined();
    const parsed = JSON.parse(jsonLine!) as {
      passed: boolean;
      frontendBuild: { warnings: { code: string }[] };
      results: Array<{ name: string; ok: boolean; error?: string }>;
    };
    expect(parsed.passed).toBe(false);
    expect(parsed.frontendBuild.warnings[0].code).toBe("PLUGIN_TIMINGS");
    const feStage = parsed.results.find((r) => r.name === "FrontendArchCheck");
    expect(feStage).toBeDefined();
    expect(feStage?.ok).toBe(false);
    expect(feStage?.error).toContain("ENOENT: synthetic vanished file during Step 5c scan");
  });
});
