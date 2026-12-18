import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Tests run against the sources of the core and the editing package, in a DOM of their own for the
// form rendered with JSON Forms' React renderers.
export default defineConfig({
  resolve: {
    alias: {
      "@emf-sapwood/core": fileURLToPath(new URL("../core/src/index.ts", import.meta.url)),
      "@emf-sapwood/edit": fileURLToPath(new URL("../edit/src/index.ts", import.meta.url)),
      "@emf-sapwood/change": fileURLToPath(new URL("../change/src/index.ts", import.meta.url)),
    },
  },
  test: {
    environment: "happy-dom",
  },
});
