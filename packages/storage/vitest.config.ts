import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Tests run against the core's sources, so they need no build.
export default defineConfig({
  resolve: {
    alias: {
      "@emf-sapwood/core": fileURLToPath(new URL("../core/src/index.ts", import.meta.url)),
    },
  },
});
