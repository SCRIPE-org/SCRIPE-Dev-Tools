import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  select: vi.fn(),
  text: vi.fn(),
  confirm: vi.fn(),
  logInfo: vi.fn(),
  logSuccess: vi.fn(),
  note: vi.fn(),
  intro: vi.fn(),
  outro: vi.fn(),
  cancel: vi.fn(),
}));

vi.mock("@clack/prompts", () => ({
  select: mocks.select,
  text: mocks.text,
  confirm: mocks.confirm,
  isCancel: () => false,
  intro: mocks.intro,
  outro: mocks.outro,
  cancel: mocks.cancel,
  note: mocks.note,
  log: { info: mocks.logInfo, success: mocks.logSuccess },
}));

vi.mock("../src/config/scripe-config.js", () => ({ loadConfig: () => ({}) }));
vi.mock("../src/ui/index.js", () => {
  const identity = (value: string) => value;
  return {
    getActiveTheme: () => ({
      colors: {
        primary: identity,
        highlight: identity,
        accent: identity,
        text: identity,
        secondary: identity,
        muted: identity,
        success: identity,
      },
      glyphs: { diamond: "◆", bullet: "•", success: "✓" },
    }),
  };
});

import { runFeatureWizard } from "../src/prompts/feature-wizard.js";

describe("feature wizard Shared Foundations guidance", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    const selectValues = ["ddd", "backend", "Box", "string"];
    mocks.select.mockImplementation(async () => selectValues.shift());
    const textValues = ["DisplayName", "160"];
    mocks.text.mockImplementation(async () => textValues.shift());
    const confirmValues = [true, false, true, false, true];
    mocks.confirm.mockImplementation(async () => confirmValues.shift());
  });

  it("explains webhook emitter semantics in the interactive write-capability choice", async () => {
    await runFeatureWizard("WorkOrder", "WorkOrderLine");

    expect(mocks.logInfo.mock.calls.some(([message]) => String(message).includes("Host/Core supplies"))).toBe(true);
    const webhookChoice = mocks.confirm.mock.calls.find(([options]) =>
      String(options.message).includes("IWebhookEmitter"),
    );
    expect(webhookChoice).toBeDefined();
    expect(webhookChoice![0].message).toContain("webhooks only");
    expect(webhookChoice![0].message).toContain("does not add transactional Outbox capture");
    expect(webhookChoice![0].message).toContain("consequential-consumer Inbox deduplication");
    expect(webhookChoice![0].message).toContain("docs/shared-foundations-generation.md");
  });
});
