/**
 * Coverage for the input-validation guards that stand between user-supplied
 * CLI strings (module/entity names, route paths, package specs) and
 * shell/path construction. These are the highest-value functions to test in
 * this pass: assertSafeName/assertSafeRoutePath are wired into the module
 * generator's entry point (see naming.ts) and reused across db.ts/
 * db-extended.ts/packages.ts as the last line of defense against path
 * traversal and shell-command injection before a value is interpolated
 * into a path or a shell string.
 */
import { describe, it, expect } from "vitest";
import { assertSafeName, assertSafeRoutePath, assertSafePackageSpec } from "../src/utils/naming.js";

describe("assertSafeName", () => {
  it("accepts legitimate module/entity names", () => {
    for (const name of ["MyModule", "my-module", "my_module", "Widget2", "My Module Name"]) {
      expect(assertSafeName(name)).toBe(name);
    }
  });

  it("rejects path traversal sequences", () => {
    for (const name of ["../../etc", "..\\..\\Windows\\System32", "../secrets", "a/../../b"]) {
      expect(() => assertSafeName(name)).toThrow();
    }
  });

  it("rejects shell metacharacters", () => {
    for (const name of [
      "; rm -rf /",
      "$(whoami)",
      "`whoami`",
      "a && b",
      "a | b",
      "a; b",
      "name > file",
      "name < file",
      "name & background",
      "'quoted'",
      '"quoted"',
    ]) {
      expect(() => assertSafeName(name)).toThrow();
    }
  });

  it("rejects empty or whitespace-only names", () => {
    for (const name of ["", "   ", "\t", "\n"]) {
      expect(() => assertSafeName(name)).toThrow();
    }
  });

  it("rejects absolute paths and drive letters", () => {
    for (const name of ["/etc/passwd", "C:\\Windows", "C:/Windows"]) {
      expect(() => assertSafeName(name)).toThrow();
    }
  });

  it("includes the provided label in the error message", () => {
    expect(() => assertSafeName("bad;name", "module name")).toThrow(/module name/);
  });
});

describe("assertSafeRoutePath", () => {
  it("accepts legitimate multi-segment route paths, including dynamic segments", () => {
    for (const route of ["settings/billing", "invoices/[id]", "a/b/c", "dashboard"]) {
      expect(assertSafeRoutePath(route)).toBe(route);
    }
  });

  it("rejects path traversal", () => {
    for (const route of ["../etc/passwd", "settings/../../billing", ".."]) {
      expect(() => assertSafeRoutePath(route)).toThrow();
    }
  });

  it("rejects absolute paths and drive-letter injection", () => {
    for (const route of ["/etc/passwd", "\\Windows", "C:/Windows", "D:\\secrets"]) {
      expect(() => assertSafeRoutePath(route)).toThrow();
    }
  });

  it("rejects shell metacharacters", () => {
    for (const route of ["a;b", "a$(b)", "a`b`", "a&&b", "a|b"]) {
      expect(() => assertSafeRoutePath(route)).toThrow();
    }
  });

  it("rejects empty or whitespace-only routes", () => {
    for (const route of ["", "   "]) {
      expect(() => assertSafeRoutePath(route)).toThrow();
    }
  });
});

describe("assertSafePackageSpec", () => {
  it("accepts legitimate npm and NuGet package specifiers", () => {
    for (const spec of ["lodash", "@scope/name", "lodash@^4.17.21", "Newtonsoft.Json", "Serilog.Sinks.Console", "left-pad@~1.3.0"]) {
      expect(assertSafePackageSpec(spec)).toBe(spec);
    }
  });

  it("rejects shell metacharacters and spaces", () => {
    for (const spec of [
      "; rm -rf /",
      "lodash && calc",
      "package'; DROP TABLE",
      "a b",
      "$(whoami)",
      "`whoami`",
      "pkg|pipe",
      "pkg>redirect",
    ]) {
      expect(() => assertSafePackageSpec(spec)).toThrow();
    }
  });

  it("rejects empty or whitespace-only specs", () => {
    for (const spec of ["", "   "]) {
      expect(() => assertSafePackageSpec(spec)).toThrow();
    }
  });
});
