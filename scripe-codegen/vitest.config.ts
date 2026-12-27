import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// The CLI workspace tests Studio's blueprint adapter without installing Studio.
// Exercise the same codegen source as the rest of this suite.
export default defineConfig({
  resolve: {
    alias: [
      {
        find: /^@scripe\/codegen$/,
        replacement: fileURLToPath(new URL("./src/index.ts", import.meta.url)),
      },
    ],
  },
});
