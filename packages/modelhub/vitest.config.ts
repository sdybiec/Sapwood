import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Tests run against the sources of the core and of the validation package, so they need no build.
export default defineConfig({
  resolve: {
    alias: {
      "@emf-sapwood/core": fileURLToPath(new URL("../core/src/index.ts", import.meta.url)),
      "@emf-sapwood/validation": fileURLToPath(new URL("../validation/src/index.ts", import.meta.url)),
    },
  },
});
