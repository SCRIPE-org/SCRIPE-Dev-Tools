import { afterEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { scanFrontendFeature, scanSharedFrontendLengths } from "../src/commands/arch-check-scanner.js";

const root = mkdtempSync(join(tmpdir(), "scripe-fe020-"));
function source(file: string, lines = 301, eol = "\n") {
  const target = join(root, "src", file);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, ("void 0;" + eol).repeat(lines));
  return target;
}

afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("FE-020", () => {
  it("counts logical lines, includes shared source and keeps builder folders", () => {
    source("core/Boundary.ts", 300);
    const file = source("core/crud/builder/View.tsx", 801, "\r\n");
    const issues = scanSharedFrontendLengths(root);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ file, actual: "801 lines", severity: "warning", module: "core" });
    expect(issues[0].fix).toContain("component");
  });

  it("respects source ownership, exclusions and the existing exception marker", () => {
    for (const path of ["modules/hr/src/Big.tsx", "routeTree.gen.ts", "core/large.d.ts", "core/build/Big.ts",
      "core/__tests__/Big.ts", "core/Big.test.tsx", "core/Big.spec.ts", "core/Big.stories.tsx",
      "core/generated/data.ts", "core/locales/en.ts", "core/widget.ar.ts"]) source(path);
    const exception = source("core/Allowed.ts");
    writeFileSync(exception, "// FILE-EXCEPTION\n" + "void 0;\n".repeat(400));
    source("shell/Layout.tsx");
    expect(scanSharedFrontendLengths(root, { modules: ["CORE"] })).toEqual([]);
    expect(scanSharedFrontendLengths(root, { exclude: ["shell"] })).toEqual([]);
    expect(scanSharedFrontendLengths(root)).toHaveLength(1);
  });

  it("applies the same threshold and file filters to feature source", () => {
    const src = join(root, "src/modules/hr/profile/src");
    const file = source("modules/hr/profile/src/presentation/builder/Edit.tsx");
    source("modules/hr/profile/src/presentation/Small.tsx", 300);
    source("modules/hr/profile/src/locales/titles.ts");
    const scan = (rule: string) => scanFrontendFeature(src, "profile", "hr", "deep", dirname(src), {
      rules: [rule], routeOwnershipMap: new Map(), skipPageRoutes: true, skipRouteOwnership: true,
    }).filter(v => v.rule.startsWith("FE-020"));
    expect(scan("FE-020").map(v => v.file)).toEqual([file]);
    expect(scan("FE-037")).toEqual([]);
  });

  it("covers shared module files outside feature src roots once and respects owner filters", () => {
    const repository = source("modules/shared/auth/core/data/AuthRepository.ts");
    const home = source("modules/shared/home/presentation/Home.tsx");
    source("modules/shared/auth/login/src/presentation/Login.tsx");
    source("modules/shared/_template/presentation/View.tsx");
    source("modules/_template/core/Model.ts");
    source("modules/shared/auth/locales/text.ts");
    const files = (opts = {}) => scanSharedFrontendLengths(root, opts).map(v => v.file).sort();
    expect(files()).toEqual([repository, home].sort());
    expect(files({ modules: ["shared/auth"] })).toEqual([repository]);
    expect(files({ exclude: ["auth"] })).toEqual([home]);
    expect(files({ modules: ["core"] })).toEqual([]);
  });
});
