import { describe, expect, it } from "vitest";
import { Command } from "commander";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "fs";
import { join } from "path";
import { tmpdir } from "os";
import { registerPrCommands } from "../src/registrars/pr.js";
import { buildTemplatePrBody, isValidConventionalPrTitle } from "../src/commands/pr.js";

describe("scripe pr command registration & template enforcement", () => {
  it("registers create and status subcommands", () => {
    const program = new Command();
    registerPrCommands(program);
    const prCmd = program.commands.find((c) => c.name() === "pr");
    expect(prCmd).toBeDefined();
    expect(prCmd!.commands.map((c) => c.name())).toEqual(["create", "status"]);
  });

  it("validates Conventional Commits PR titles", () => {
    expect(isValidConventionalPrTitle("feat(release): promote development to main")).toBe(true);
    expect(isValidConventionalPrTitle("fix(backend): reconcile catalog seeders")).toBe(true);
    expect(isValidConventionalPrTitle("random title without prefix")).toBe(false);
  });

  it("loads .github/pull_request_template.md and injects summary text", () => {
    const tmp = mkdtempSync(join(tmpdir(), "scripe-pr-test-"));
    try {
      mkdirSync(join(tmp, ".github"), { recursive: true });
      writeFileSync(
        join(tmp, ".github", "pull_request_template.md"),
        "## Summary\n\n<!-- Provide a brief summary -->\n\n## Checklist\n- [ ] Tested\n"
      );
      const res = buildTemplatePrBody(tmp, "Reconciles baseline catalog seeders.");
      expect(res.templateFound).toBe(true);
      expect(res.body).toContain("Reconciles baseline catalog seeders.");
      expect(res.body).toContain("- [ ] Tested");
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
