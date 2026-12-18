import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Tests run against the sources of the packages the sync client uses, so they need no build.
export default defineConfig({
  resolve: {
    alias: {
      "@emf-sapwood/core": fileURLToPath(new URL("../core/src/index.ts", import.meta.url)),
      "@emf-sapwood/change": fileURLToPath(new URL("../change/src/index.ts", import.meta.url)),
      "@emf-sapwood/edit": fileURLToPath(new URL("../edit/src/index.ts", import.meta.url)),
    },
  },
  test: {
    // The end-to-end tests start the Java reference server.
    testTimeout: 60000,
    hookTimeout: 120000,
  },
});
