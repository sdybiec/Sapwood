import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Tests run against the sources of the core and of the signals package, in a DOM of their own.
export default defineConfig({
  resolve: {
    alias: {
      "@emf-sapwood/core": fileURLToPath(new URL("../core/src/index.ts", import.meta.url)),
      "@emf-sapwood/signals": fileURLToPath(new URL("../signals/src/index.ts", import.meta.url)),
    },
  },
  test: {
    environment: "happy-dom",
  },
});
