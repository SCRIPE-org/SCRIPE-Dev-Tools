import { executeWithTelemetry } from "../src/ui/engine/interceptor.js";
import { frontendBuild } from "../src/commands/frontend-build.js";
import { describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { analyzeViteBuild } from "../src/ui/engine/vite-diagnostics.js";

describe("Vite build report", () => {
  it("groups native loader fixes while preserving locations and importer evidence", () => {
    const report = analyzeViteBuild([
      "(!) Your Vite config uses features unsupported by configLoader",
      ' - import "./x" without a file extension (server/x.ts:12:3). Add the file extension',
      ' - JSON import "./tsconfig.json" without import attributes (vite.config.ts:2:1). Add attributes',
      "[INEFFECTIVE_DYNAMIC_IMPORT] src/auth.ts is dynamically imported by a.ts but also statically imported by b.ts",
      '[MODULE_LEVEL_DIRECTIVE] The semantics of "use no memo" may not be preserved',
    ]);
    expect(report.warnings.map(w => w.code)).toEqual(["NATIVE_CONFIG","INEFFECTIVE_DYNAMIC_IMPORT","MODULE_LEVEL_DIRECTIVE"]);
    expect(report.warnings[0].details).toHaveLength(2);
    expect(report.warnings[1].details[0]).toContain("b.ts");
  });

  it("uses the reported limit and excludes static assets and gzip sizes", () => {
    const report = analyzeViteBuild([
      "dist/assets/worker.js   1,610.22 kB",
      "dist/assets/logo.svg   1,015.30 kB │ gzip: 250 kB",
      "dist/assets/app.js   1,015.30 kB │ gzip: 250 kB",
      "dist/assets/ok.js   800 kB │ gzip: 120 kB",
      "\x1b[33m(!) Some chunks are larger than 800 kB after minification. Consider:\x1b[0m",
    ]);
    expect(report.warnings[0].details).toEqual(["dist/assets/app.js  1015.3 kB"]);
  });

  it("keeps timing evidence separate for each build and ignores overlapping rows", () => {
    const lines = ["client", "ssr"].flatMap(stage => [
      "vite v8 building " + stage + " environment for production...",
      "✓ built in 1m 25s",
      "[PLUGIN_TIMINGS] JavaScript callbacks ran for 65s (81%).",
      " 15.5s   19%   251   62ms   362ms   plugin tanstack-router · transform",
      " -   -  10  -  -   plugin vite:css · transform",
    ]);
    const r = analyzeViteBuild(lines);
    expect(r.builds).toEqual(["client 1m 25s","ssr 1m 25s"]);
    expect(r.warnings.map(w => w.details.length)).toEqual([1,1]);
  });

  it("distinguishes errors, clean output and unknown input", () => {
    expect(analyzeViteBuild(["failed to load config from vite.config.ts", "Error: missing package"]).errors.length).toBeGreaterThan(0);
    expect(analyzeViteBuild(["✓ built in 10ms"]).warnings).toEqual([]);
    expect(analyzeViteBuild(["pnpm build"]).builds).toEqual([]);
    const missing = '[plugin:vite:import-analysis] Failed to resolve import "@core/routing/login-visit" from "src/main.tsx".';
    expect(analyzeViteBuild([missing]).errors).toEqual([missing]);
  });
});

describe("Build command diagnostics", () => {
  it("collects both streams, preserves the exit code and emits warning events", async () => {
    const output = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const result = await executeWithTelemetry({
        title: "Vite",
        command: process.execPath,
        args: ["-e", `console.log("dist/assets/app.js 905 kB │ gzip: 102 kB");
          console.error("(!) Some chunks are larger than 500 kB after minification. Consider:");
          console.error("Error: missing entry"); process.exitCode = 7;`],
        mode: "pnpm-build",
        captureOnly: true,
      });
      expect(result.exitCode).toBe(7);
      expect(result.buildReport?.warnings[0].details).toEqual(["dist/assets/app.js  905 kB"]);
      expect(result.buildReport?.errors).toContain("Error: missing entry");
      expect(result.events.some(e => e.type === "warning" && e.code === "LARGE_CHUNKS")).toBe(true);
      expect(output).not.toHaveBeenCalled();
    } finally {
      output.mockRestore();
    }
  });

  it("reads PowerShell logs, rejects incomplete builds and never executes log contents", async () => {
    const folder = mkdtempSync(join(tmpdir(), "scripe-log-"));
    const fromLog = join(folder, "build log.txt");
    const output = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      const options = { fromLog, json: true, strict: true };
      expect(await frontendBuild(options)).toBe(1);
      writeFileSync(fromLog, "\ufeff(!) test warning\r\n✓ built in 1s", "utf16le");
      expect(await frontendBuild(options)).toBe(2);
      expect(await frontendBuild({ ...options, strict: false })).toBe(0);
      writeFileSync(fromLog, "✓ built in 1s\nvite v8 building ssr environment for production...");
      expect(await frontendBuild(options)).toBe(1);
      writeFileSync(fromLog, "✓ built in 1s\nError: host failed");
      expect(await frontendBuild(options)).toBe(1);
      writeFileSync(fromLog, "✓ built in 1s");
      expect(await frontendBuild(options)).toBe(0);
      expect(output.mock.calls.map(([line]) => JSON.parse(line).exitCode)).toEqual([1,2,0,1,1,0]);
    } finally {
      output.mockRestore();
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
