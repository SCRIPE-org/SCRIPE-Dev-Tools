import { describe, it, expect } from "vitest";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

describe("docs-sync generateCategoryReadme nested links", () => {
  const docsPortalNavPath = resolve(__dirname, "../../../SCRIPE-Docs-Portal/src/data/navigation.ts");

  it("emits nested relative folder paths and uses page.order instead of item.order", async () => {
    if (!existsSync(docsPortalNavPath)) {
      return;
    }

    const { generateCategoryReadme, buildSlugMap } = await import("../src/generators/docs-sync-helpers.js");
    const slugMap = buildSlugMap();

    const mockCat = {
      id: "dev-tools",
      order: 24,
      titleKey: "devTools.title",
      items: [
        {
          id: "dt-cli",
          titleKey: "devTools.cli.title",
          children: [
            {
              id: "dt-cli-codegen",
              titleKey: "devTools.cli.codegenGroup.title",
              children: [
                {
                  id: "cli-codegen-domain",
                  titleKey: "devTools.cli.codegenDomain.title",
                  slug: "dev-tools/cli/codegen-domain",
                  order: 1,
                },
              ],
            },
          ],
        },
        {
          id: "dt-studio",
          titleKey: "devTools.studio.title",
          children: [
            {
              id: "dt-studio-astraflow",
              titleKey: "devTools.studio.astraflowGroup.title",
              children: [
                {
                  id: "studio-astraflow",
                  titleKey: "devTools.studio.astraflow.title",
                  slug: "dev-tools/studio/astraflow",
                  order: 1,
                },
              ],
            },
          ],
        },
      ],
    } as any;

    const pages = [
      {
        slug: "dev-tools/cli/codegen-domain",
        order: 3,
        descriptionKey: "devTools.cli.codegenDomain.description",
      },
      {
        slug: "dev-tools/studio/astraflow",
        order: 21,
        descriptionKey: "devTools.studio.astraflow.description",
      },
    ] as any[];

    const dict: Record<string, string> = {
      "devTools.title": "Developer Tools & Studio",
      "devTools.cli.title": "CLI Tools",
      "devTools.cli.codegenGroup.title": "Code Generation",
      "devTools.cli.codegenDomain.title": "Code Domain",
      "devTools.cli.codegenDomain.description": "Generate domain entities, enums, and events.",
      "devTools.studio.title": "SCRIPE Studio",
      "devTools.studio.astraflowGroup.title": "AstraFlow",
      "devTools.studio.astraflow.title": "AstraFlow Studio",
      "devTools.studio.astraflow.description": "Visual AstraFlow workbench and baselines.",
    };

    const md = generateCategoryReadme(mockCat, (k) => (k ? dict[k] ?? `[${k}]` : ""), pages, slugMap);

    expect(md).toContain("[Code Domain](./dt-cli/dt-cli-codegen/03-codegen-domain.md)");
    expect(md).toContain("[AstraFlow Studio](./dt-studio/dt-studio-astraflow/21-astraflow.md)");
    expect(md).not.toContain("(./01-codegen-domain.md)");
  });
});
