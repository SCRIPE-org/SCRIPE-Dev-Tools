import { describe, expect, it } from "vitest";
import { renderArtifact } from "../src/renderers/render-artifact.js";

describe("Studio native page previews", () => {
  it("writes one route and converts CLI params to TanStack segments", () => {
    const { files } = renderArtifact("page", { route: "reports/[id]", permission: "Reports.View" });
    expect(files).toHaveLength(1);
    expect(files[0].path).toBe("SCRIPE-Frontend/src/routes/_modules/reports/$id/index.tsx");
    expect(files[0].content).toContain('createFileRoute("/_modules/reports/$id/")');
    expect(files[0].content).toContain('permission="Reports.View"');
  });

  it("rejects ignored, pathless and traversal segments", () => {
    for (const route of ["-internal", "reports/_internal", "reports_", "reports_/detail", "reports/../x", "reports//x"]) {
      expect(() => renderArtifact("page", { route })).toThrow(/non-reserved/);
    }
  });
});
