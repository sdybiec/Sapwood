import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Tests run against the sources of the core and of the XMI package, so they need no build and
// share one copy of the core's classes with the conformance runner they borrow from its tests.
export default defineConfig({
  resolve: {
    alias: {
      "@emf-sapwood/core": fileURLToPath(new URL("../core/src/index.ts", import.meta.url)),
      "@emf-sapwood/xmi": fileURLToPath(new URL("../xmi/src/index.ts", import.meta.url)),
    },
  },
});
