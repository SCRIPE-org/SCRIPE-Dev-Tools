import { describe, it, expect } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  calculateScore,
  scanFrontendFeature,
  scanFrontendTailwindContrast,
  scanFrontendTailwindContrastFile,
} from "../src/commands/arch-check-scanner.js";

function withTempFrontend(run: (root: string) => void): void {
  const root = mkdtempSync(join(tmpdir(), "scripe-fe037-"));
  try {
    run(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe("arch-check-scanner: FE-037 Tailwind v4 & Light-Mode Contrast Guard", () => {
  it("GREEN: allows Tailwind CSS 4.3.5 nx-*/<alpha> opacity modifiers, backdrop-blur-xs, and dynamic fractional spacing", () => {
    withTempFrontend((root) => {
      const viewsDir = join(root, "src", "core", "crud", "table");
      mkdirSync(viewsDir, { recursive: true });
      const file = join(viewsDir, "SampleTable.tsx");
      writeFileSync(
        file,
        `"use client";
export function SampleTable() {
  return (
    <div className="border-b border-nx-line/60 bg-nx-accent-fill/15 text-nx-ink/80 backdrop-blur-xs h-8.5 py-0.2 h-3.5 py-0.5">
      Row
    </div>
  );
}
`,
        "utf-8"
      );

      const violations = scanFrontendTailwindContrast(root);
      const fe037 = violations.filter((v) => v.rule.startsWith("FE-037"));
      expect(fe037).toEqual([]);
    });
  });

  it("RED: flags removed Tailwind v3 opacity utilities (bg-opacity-*, text-opacity-*, border-opacity-*) incompatible with Tailwind CSS 4.3.5", () => {
    withTempFrontend((root) => {
      const compDir = join(root, "src", "components");
      mkdirSync(compDir, { recursive: true });
      const file = join(compDir, "GlassBar.tsx");
      writeFileSync(
        file,
        `"use client";
export function GlassBar() {
  return (
    <div>
      <div className="bg-black bg-opacity-50 text-nx-ink">Backdrop</div>
      <div className="border-nx-line border-opacity-60 text-opacity-80 bg-nx-surface">Border</div>
      <div className="bg-nx-surface/80 border-nx-line/60 backdrop-blur-xs h-8.5">Valid v4</div>
    </div>
  );
}
`,
        "utf-8"
      );

      const violations = scanFrontendTailwindContrastFile(file, "components", () => "FE-TW001");
      expect(violations.length).toBe(2);
      expect(violations.every((v) => v.rule === "FE-037: Tailwind v4 & Light-Mode Contrast" && v.severity === "critical")).toBe(true);
      expect(violations[0].message).toContain("Tailwind CSS 4.3.5");
      expect(violations.map((v) => v.actual).join("\n")).toContain("bg-opacity-50");
      expect(violations.map((v) => v.actual).join("\n")).toContain("border-opacity-60");
      expect(violations.map((v) => v.actual).join("\n")).not.toContain("bg-nx-surface/80");
      expect(calculateScore(violations)).toBeLessThan(100);
    });
  });

  it("RED: flags hardcoded text-white on light/theme-adaptive surfaces (including bg-nx-surface-subtle) and unbacked elements", () => {
    withTempFrontend((root) => {
      const viewsDir = join(root, "src", "modules", "academy", "athletes", "src", "presentation", "views");
      mkdirSync(viewsDir, { recursive: true });
      const file = join(viewsDir, "AthletesHeader.tsx");
      writeFileSync(
        file,
        `"use client";
export function AthletesHeader() {
  return (
    <div className="bg-nx-surface border border-nx-line">
      <h1 className="text-3xl font-bold text-white">Athletes</h1>
      <span className="bg-nx-accent text-white">Badge</span>
      <span className="bg-nx-surface-subtle text-white/80">Subtle</span>
    </div>
  );
}
`,
        "utf-8"
      );

      const violations = scanFrontendTailwindContrastFile(file, "academy", () => "FE-TW001", "athletes");
      const fe037 = violations.filter((v) => v.rule.startsWith("FE-037"));
      expect(fe037.length).toBe(3);
      expect(fe037.every((v) => v.severity === "critical")).toBe(true);
    });
  });

  it("GREEN: allows explicit dark-surface exclusions (bg-nx-obsidian, bg-slate-900, bg-emerald-600, dark:text-white) and Tailwind v4 Nexus tokens", () => {
    withTempFrontend((root) => {
      const featureSrc = join(root, "src", "modules", "venue", "courts", "src");
      for (const d of [
        "domain/entities",
        "domain/interfaces",
        "data/models",
        "data/mappers",
        "data/services",
        "data/repositories",
        "presentation/viewmodels",
        "presentation/views",
        "presentation/components",
      ]) {
        mkdirSync(join(featureSrc, d), { recursive: true });
      }
      const modRoot = join(root, "src", "modules", "venue");
      writeFileSync(join(modRoot, "di.ts"), "export const c = {};\n");
      writeFileSync(join(modRoot, "index.ts"), "export {};\n");
      // Comment mentioning bg-opacity-50 and text-white must be ignored
      writeFileSync(
        join(featureSrc, "presentation", "components", "CompliantCard.tsx"),
        `"use client";
import { Card } from "@core/ui/card";
import { Badge } from "@core/ui/badge";
import { Button } from "@core/ui/button";
// Legacy note: bg-opacity-50 and text-white are avoided below.
export function CompliantCard() {
  return (
    <Card className="border-nx-line/60 bg-nx-surface hover:border-nx-line-hi text-nx-ink p-4 backdrop-blur-xs h-8.5">
      <div className="bg-nx-accent-wash border border-primary/20 text-nx-accent">Active</div>
      <Button className="bg-nx-obsidian text-white">Dark Obsidian CTA</Button>
      <Badge className="bg-emerald-600 text-white">Verified</Badge>
      <span className="bg-slate-900 text-white">Dark Slate</span>
      <span className="text-nx-ink dark:text-white">Adaptive Ink</span>
      <div className="bg-nx-accent-fill text-nx-on-fill">Ink on Lime</div>
    </Card>
  );
}
`,
        "utf-8"
      );

      const violations = scanFrontendFeature(featureSrc, "courts", "venue", "standard", modRoot);
      const fe037 = violations.filter((v) => v.rule.startsWith("FE-037"));
      expect(fe037).toEqual([]);
    });
  });
});
