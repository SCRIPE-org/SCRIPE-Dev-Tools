import { describe, expect, it, vi } from "vitest";
import type { Dirent } from "fs";

const mocks = vi.hoisted(() => ({ readdirSync: vi.fn() }));

vi.mock("fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("fs")>();
  return { ...actual, readdirSync: mocks.readdirSync };
});

import { findModuleQueryFilter } from "../src/generators/backend/feature-generator.js";

describe("lookup source inspection", () => {
  it("fails closed when Infrastructure contains a linked source path", () => {
    mocks.readdirSync.mockReturnValue([
      {
        name: "LinkedConfiguration.cs",
        isSymbolicLink: () => true,
        isDirectory: () => false,
        isFile: () => false,
      } as unknown as Dirent,
    ]);

    expect(() => findModuleQueryFilter("Infrastructure")).toThrow(
      "cannot inspect linked Infrastructure source",
    );
  });
});
