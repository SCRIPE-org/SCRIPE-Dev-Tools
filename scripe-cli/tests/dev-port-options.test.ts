import { describe, it, expect, vi } from "vitest";
import { validatePortNumber } from "../src/utils/runner.js";
import { Command } from "commander";
import {
  buildDevInvocation,
  registerBuildDevCommands,
  resolveDevCommandOptions,
} from "../src/registrars/build-dev.js";
import { buildDevAllLaunchSpecs } from "../src/commands/dev-all.js";
import {
  buildStartAllLaunchSpecs,
  buildStartInvocation,
  resolveFrontendPort,
} from "../src/commands/start.js";
import { applyGlobalProgramOptions } from "../src/utils/command-options.js";

function parseDevInvocation(argv: string[]): {
  target: string;
  resolved: { port?: string; browser?: boolean; env?: string; backendPort?: string; docsPort?: string };
} {
  let captured:
    | {
        target: string;
        resolved: { port?: string; browser?: boolean; env?: string; backendPort?: string; docsPort?: string };
      }
    | undefined;

  const program = new Command().exitOverride();
  applyGlobalProgramOptions(program);
  registerBuildDevCommands(program);

  const devCmd = program.commands.find((c) => c.name() === "dev")!;
  for (const sub of devCmd.commands) {
    sub.action((rawOpts: Record<string, unknown>, cmd: Command) => {
      captured = {
        target: sub.name(),
        resolved: resolveDevCommandOptions(rawOpts, cmd),
      };
    });
  }

  program.parse(["node", "scripe", ...argv]);
  if (!captured) {
    throw new Error(`No dev subcommand matched argv: ${argv.join(" ")}`);
  }
  return captured;
}

describe("Port Option Configuration & Validation Suite", () => {
  describe("validatePortNumber", () => {
    it("accepts valid port strings within 1-65535", () => {
      expect(validatePortNumber("80")).toBe("80");
      expect(validatePortNumber("3000")).toBe("3000");
      expect(validatePortNumber("5000")).toBe("5000");
      expect(validatePortNumber("5050")).toBe("5050");
      expect(validatePortNumber("65535")).toBe("65535");
    });

    it("rejects non-numeric, 0, or out-of-range port strings", () => {
      const exitSpy = vi.spyOn(process, "exit").mockImplementation((() => {
        throw new Error("process.exit called");
      }) as any);
      const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

      try {
        expect(() => validatePortNumber("0")).toThrow("process.exit called");
        expect(() => validatePortNumber("70000")).toThrow("process.exit called");
        expect(() => validatePortNumber("not-a-port")).toThrow("process.exit called");
        expect(() => validatePortNumber("-5")).toThrow("process.exit called");
        expect(() => validatePortNumber("5050a")).toThrow("process.exit called");
      } finally {
        exitSpy.mockRestore();
        consoleSpy.mockRestore();
      }
    });
  });

  describe("registerBuildDevCommands options", () => {
    it("registers -p/--port and --no-browser options on dev parent and subcommands", () => {
      const program = new Command();
      registerBuildDevCommands(program);

      const devCmd = program.commands.find((c) => c.name() === "dev");
      expect(devCmd).toBeDefined();
      expect(devCmd?.options.some((o) => o.short === "-p" && o.long === "--port")).toBe(true);
      expect(devCmd?.options.some((o) => o.long === "--no-browser")).toBe(true);

      const backendCmd = devCmd?.commands.find((c) => c.name() === "backend");
      expect(backendCmd).toBeDefined();
      expect(backendCmd?.options.some((o) => o.short === "-p" && o.long === "--port")).toBe(true);
      expect(backendCmd?.options.some((o) => o.long === "--no-browser")).toBe(true);

      const feCmd = devCmd?.commands.find((c) => c.name() === "frontend");
      expect(feCmd?.options.some((o) => o.short === "-p" && o.long === "--port")).toBe(true);

      const docsCmd = devCmd?.commands.find((c) => c.name() === "docs");
      expect(docsCmd?.options.some((o) => o.short === "-p" && o.long === "--port")).toBe(true);
    });

    it("parses -p/--port and --no-browser both before and after target subcommands", () => {
      const feAfter = parseDevInvocation(["dev", "frontend", "-p", "3005", "--no-browser"]);
      expect(feAfter.target).toBe("frontend");
      expect(feAfter.resolved.port).toBe("3005");
      expect(feAfter.resolved.browser).toBe(false);

      const feBefore = parseDevInvocation(["dev", "-p", "3005", "--no-browser", "frontend"]);
      expect(feBefore.target).toBe("frontend");
      expect(feBefore.resolved.port).toBe("3005");
      expect(feBefore.resolved.browser).toBe(false);

      const beBefore = parseDevInvocation(["dev", "--port", "5035", "-e", "local", "backend"]);
      expect(beBefore.target).toBe("backend");
      expect(beBefore.resolved.port).toBe("5035");
      expect(beBefore.resolved.env).toBe("local");

      const docsBefore = parseDevInvocation(["dev", "-p", "3012", "docs"]);
      expect(docsBefore.target).toBe("docs");
      expect(docsBefore.resolved.port).toBe("3012");

      const allMixed = parseDevInvocation([
        "dev",
        "--no-browser",
        "all",
        "-p",
        "3001",
        "--backend-port",
        "5035",
        "--docs-port",
        "3009",
      ]);
      expect(allMixed.target).toBe("all");
      expect(allMixed.resolved.port).toBe("3001");
      expect(allMixed.resolved.backendPort).toBe("5035");
      expect(allMixed.resolved.docsPort).toBe("3009");
      expect(allMixed.resolved.browser).toBe(false);
    });

    it("registers port options on dev all and start commands", () => {
      const program = new Command();
      registerBuildDevCommands(program);

      const devCmd = program.commands.find((c) => c.name() === "dev");
      const allCmd = devCmd?.commands.find((c) => c.name() === "all");
      expect(allCmd?.options.some((o) => o.long === "--backend-port")).toBe(true);
      expect(allCmd?.options.some((o) => o.long === "--docs-port")).toBe(true);
      expect(allCmd?.options.some((o) => o.short === "-p")).toBe(true);

      const startCmd = program.commands.find((c) => c.name() === "start");
      expect(startCmd?.options.some((o) => o.short === "-p")).toBe(true);
      expect(startCmd?.options.some((o) => o.long === "--backend-port")).toBe(true);
      expect(startCmd?.options.some((o) => o.long === "--docs-port")).toBe(true);
    });
  });

  describe("startCommand port validation & Next.js start invocations", () => {
    it("validates resolveFrontendPort strictly within 1-65535", () => {
      expect(resolveFrontendPort("3005")).toBe("3005");
      expect(resolveFrontendPort("65535")).toBe("65535");

      const exitSpy = vi.spyOn(process, "exit").mockImplementation((() => {
        throw new Error("process.exit called");
      }) as any);
      const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

      try {
        expect(() => resolveFrontendPort("0")).toThrow("process.exit called");
        expect(() => resolveFrontendPort("99999")).toThrow("process.exit called");
        expect(() => resolveFrontendPort("abc")).toThrow("process.exit called");
      } finally {
        exitSpy.mockRestore();
        consoleSpy.mockRestore();
      }
    });

    it("uses pnpm exec next start -p <port> without duplicating package.json -p 3002", () => {
      const docsDefault = buildStartInvocation("docs", {});
      expect(docsDefault).toEqual({
        command: "pnpm exec next start -p 3002",
        port: "3002",
      });

      const docsCustom = buildStartInvocation("docs", { port: "3015" });
      expect(docsCustom).toEqual({
        command: "pnpm exec next start -p 3015",
        port: "3015",
      });

      const feCustom = buildStartInvocation("frontend", { port: "3008" });
      expect(feCustom).toEqual({
        command: "pnpm exec next start -p 3008",
        port: "3008",
      });

      const allSpecs = buildStartAllLaunchSpecs({
        port: "3008",
        backendPort: "5035",
        docsPort: "3015",
      });
      expect(allSpecs).toEqual({
        fePort: "3008",
        feArgs: ["exec", "next", "start", "-p", "3008"],
        docsPort: "3015",
        docsArgs: ["exec", "next", "start", "-p", "3015"],
        bePort: "5035",
      });
    });
  });

  describe("buildDevInvocation & buildDevAllLaunchSpecs", () => {
    it("builds valid frontend, docs, and backend dev commands without unsupported flags", () => {
      const fe = buildDevInvocation("frontend", { port: "3005" }, {});
      expect(fe.command).toBe("pnpm run dev -- -p 3005");
      expect(fe.env.PORT).toBe("3005");

      const docs = buildDevInvocation("docs", { port: "3012" }, {});
      expect(docs.command).toBe("pnpm exec next dev -p 3012");
      expect(docs.env.PORT).toBe("3012");

      const be = buildDevInvocation("backend", { port: "5035", browser: false }, {});
      expect(be.command).toBe("dotnet watch run --urls http://localhost:5035");
      expect(be.env.ASPNETCORE_URLS).toBe("http://localhost:5035");
      expect(be.env.ASPNETCORE_HTTP_PORTS).toBe("5035");
      expect(be.env.DOTNET_WATCH_SUPPRESS_LAUNCH_BROWSER).toBe("1");
    });

    it("never passes unsupported --no-open flag to Next.js in dev all", () => {
      const specs = buildDevAllLaunchSpecs({
        browser: false,
        port: "3005",
        backendPort: "5035",
        docsPort: "3012",
      });
      expect(specs.suppressBrowser).toBe(true);
      expect(specs.feArgs).toEqual(["run", "dev", "--", "-p", "3005"]);
      expect(specs.feArgs).not.toContain("--no-open");
      expect(specs.docsArgs).toEqual(["exec", "next", "dev", "-p", "3012"]);
      expect(specs.docsArgs).not.toContain("--no-open");
      expect(specs.beArgs).toEqual(["watch", "run", "--urls", "http://localhost:5035"]);
    });
  });
});
