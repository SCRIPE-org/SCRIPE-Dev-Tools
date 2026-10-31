import { describe, expect, it } from "vitest";
import { readStudioEngineToken } from "./docs-sync-studio-client";

describe("readStudioEngineToken", () => {
  it("prefers the explicit engine token from the environment", () => {
    expect(readStudioEngineToken("/unused", { STUDIO_ENGINE_TOKEN: "  local-token  " })).toBe("local-token");
  });

  it("returns null when the local Studio token file is absent", () => {
    expect(readStudioEngineToken("/path/that/does/not/exist", {})).toBeNull();
  });
});
